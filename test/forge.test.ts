import assert from 'node:assert/strict';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { GitHubClient } from '../src/forge/github';
import { GitLabClient } from '../src/forge/gitlab';
import { HttpError } from '../src/forge/http';
import { cleanLog, errorLine } from '../src/forge/jobLog';
import { parseRemoteUrl } from '../src/forge/remoteUrl';
import type { Ref } from '../src/git/models';
import { pipelineCommit, reviewOf, type ForgeState } from '../src/protocol/forge';

type Answer = { status?: number; body?: unknown; location?: string };

/** A local server; `routes` are matched by the start of the path. */
async function withServer(routes: Record<string, Answer>, run: (origin: string, requests: IncomingMessage[]) => Promise<void>) {
  const requests: IncomingMessage[] = [];
  const server = createServer((request, response) => {
    requests.push(request);
    const route = Object.keys(routes).find((path) => request.url!.startsWith(path));
    const { status = 200, body = '', location } = route ? routes[route] : { status: 404 };
    response.writeHead(status, location ? { location } : {});
    response.end(typeof body === 'string' ? body : JSON.stringify(body));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, requests);
  } finally {
    server.close();
  }
}

test('remote URLs', () => {
  const of = (url: string, hosts = {}) => {
    const project = parseRemoteUrl(url, hosts);
    return project && `${project.kind} ${project.origin} ${project.path}`;
  };
  assert.equal(of('git@gitlab.com:group/sub/app.git'), 'gitlab https://gitlab.com group/sub/app');
  assert.equal(of('ssh://git@gitlab.corp.kz:2222/group/app.git'), 'gitlab https://gitlab.corp.kz group/app');
  assert.equal(of('https://user:secret@ktp-gitlab.corp.kz:8443/group/app'), 'gitlab https://ktp-gitlab.corp.kz:8443 group/app');
  assert.equal(of('https://github.com/me/app.git'), 'github https://github.com me/app');
  assert.equal(of('https://github.com.evil.com/me/app.git'), undefined);
  assert.equal(of('git@git.corp:group/app.git'), undefined);
  assert.equal(of('git@git.corp:group/app.git', { 'git.corp': 'gitlab' }), 'gitlab https://git.corp group/app');
  assert.equal(of('git@gitlab.com:group/app.git', { 'gitlab.com': 'none' }), undefined);
  for (const local of ['/srv/gitlab/app.git', '../app', 'C:\\gitlab\\app', 'file:///gitlab/app']) assert.equal(of(local), undefined);
});

test('GitLab: merge requests, pipelines, failed jobs and logs', async () => {
  const project = '/api/v4/projects/group%2Fapp';
  const request = { title: 'T', web_url: 'u', draft: true, target_branch: 'main', target_project_id: 1 };
  await withServer(
    {
      [`${project}/merge_requests`]: {
        body: [
          { ...request, iid: 7, sha: 'aaa', source_branch: 'feature', source_project_id: 1 },
          { ...request, iid: 8, sha: 'bbb', source_branch: 'main', source_project_id: 2 },
        ],
      },
      [`${project}/pipelines?`]: {
        body: [
          { id: 3, status: 'failed', ref: 'refs/merge-requests/7/merge', sha: 'temporary', web_url: 'p3' },
          { id: 2, status: 'success', ref: 'feature', sha: 'aaa', web_url: 'p2' },
          { id: 1, status: 'created', ref: 'main', sha: 'ccc', web_url: 'p1' },
        ],
      },
      [`${project}/pipelines/3/jobs`]: {
        body: [{ id: 30, name: 'lint', stage: 'test', web_url: 'j', failure_reason: 'script_failure', allow_failure: false }],
      },
      [`${project}/jobs/30/trace`]: { body: 'log' },
    },
    async (origin, requests) => {
      const client = new GitLabClient(origin, 'group/app', 'token');
      const { reviews, pipelines } = await client.load();
      assert.deepEqual(reviews.map(({ label, sourceBranch }) => [label, sourceBranch]), [['!7', 'feature'], ['!8', undefined]]);
      assert.deepEqual(pipelines, {
        aaa: { status: 'failed', url: 'p3', runs: [3] },
        ccc: { status: 'pending', url: 'p1', runs: [1] },
      });
      const [job] = await client.failedJobs({ status: 'failed', url: 'p3', runs: [3] });
      assert.equal(job.description, 'test · script failure');
      assert.equal(await client.jobLog(job), 'log');
      assert.ok(requests.every(({ headers }) => headers['private-token'] === 'token'));
    },
  );
});

test('GitHub: workflows of a commit are combined, the token does not follow redirects', async () => {
  const run = { head_sha: 'aaa', status: 'completed', html_url: '' };
  await withServer({ '/storage': { body: 'log' } }, async (storage, storageRequests) => {
    await withServer(
      {
        '/repos/me/app/pulls': {
          body: [{ number: 5, title: 'T', html_url: 'u', head: { ref: 'feature', sha: 'aaa', repo: { id: 1 } }, base: { ref: 'main', repo: { id: 1 } } }],
        },
        '/repos/me/app/actions/runs?': {
          body: {
            workflow_runs: [
              { ...run, id: 4, workflow_id: 1, conclusion: 'success' },
              { ...run, id: 3, workflow_id: 2, conclusion: 'failure', html_url: 'bad' },
              { ...run, id: 2, workflow_id: 1, conclusion: 'failure' },
              { ...run, id: 1, workflow_id: 1, head_sha: 'bbb', status: 'in_progress', conclusion: null },
            ],
          },
        },
        '/repos/me/app/actions/jobs/9/logs': { status: 302, location: `${storage}/storage` },
      },
      async (api) => {
        const client = new GitHubClient(api, 'me/app', 'token');
        const data = await client.load();
        assert.equal(data.reviews[0].sourceBranch, 'feature');
        assert.deepEqual(data.pipelines.aaa, { status: 'failed', url: 'bad', runs: [4, 3] });
        assert.equal(data.pipelines.bbb.status, 'running');
        assert.equal(await client.jobLog({ id: 9, name: '', description: '', url: '', allowed: false }), 'log');
        assert.equal(storageRequests[0].headers.authorization, undefined);
      },
    );
  });
});

test('HTTP failures keep the status; API redirects are not followed', async () => {
  await withServer({ '/api/v4/projects/a%2Fb/': { status: 401 } }, async (origin) => {
    await assert.rejects(new GitLabClient(origin, 'a/b', 't').load(), (error) => error instanceof HttpError && error.status === 401);
  });
  await withServer({ '/api': { status: 302, location: '/login' } }, async (origin, requests) => {
    await assert.rejects(new GitLabClient(origin, 'a/b', 't').load(), (error) => error instanceof HttpError && error.status === 302);
    assert.ok(requests.every(({ url }) => url !== '/login'));
  });
});

test('job logs become plain text', () => {
  const raw = [
    'section_start:1700000000:build[collapsed=true]\r\x1b[0K\x1b[36;1mBuild\x1b[0;m',
    '10%\r100%',
    '2024-05-01T10:00:00.1234567Z test failed: x',
    '2024-05-01T10:00:00.123456Z 01O fine\r',
    'ERROR: Job failed: exit code 1',
    '',
  ].join('\n');
  const log = cleanLog(raw);
  assert.equal(log, 'Build\n100%\ntest failed: x\nfine\nERROR: Job failed: exit code 1\n');
  assert.equal(errorLine(log), 2);
  assert.equal(errorLine('a\nb\n'), 1);
});

test('branches find their review and CI', () => {
  const forge: ForgeState = {
    kind: 'gitlab', host: 'h', remote: 'origin', connected: true,
    reviews: [{ number: 7, label: '!7', title: '', url: '', draft: false, sha: 'aaa', sourceBranch: 'feature', targetBranch: 'main' }],
    pipelines: { aaa: { status: 'failed', url: '', runs: [1] } },
  };
  const remote: Ref = { kind: 'remote', name: 'origin/feature', fullName: '', hash: 'aaa', current: false };
  const upstream = { name: 'origin/feature', ahead: 1, behind: 0, gone: false };
  const local: Ref = { kind: 'local', name: 'renamed', fullName: '', hash: 'unpushed', upstream, current: true };
  assert.equal(reviewOf(remote, forge)?.number, 7);
  assert.equal(reviewOf(local, forge)?.number, 7);
  assert.equal(reviewOf({ ...local, upstream: undefined }, forge), undefined);
  assert.equal(pipelineCommit(local, [local, remote], forge), 'aaa');
  assert.equal(pipelineCommit(local, [local, remote], null), undefined);
});
