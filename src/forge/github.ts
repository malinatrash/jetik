import { get, getJson } from './http';
import { worstStatus, type CiStatus, type FailedJob, type ForgeClient, type ForgeData, type Pipeline } from './models';

interface PullDto {
  number: number;
  title: string;
  html_url: string;
  draft?: boolean;
  head: { ref: string; sha: string; repo: { id: number } | null };
  base: { ref: string; repo: { id: number } };
}

interface RunDto {
  id: number;
  workflow_id: number;
  head_sha: string;
  status: string;
  conclusion: string | null;
  html_url: string;
}

interface JobDto {
  id: number;
  name: string;
  workflow_name?: string | null;
  conclusion: string | null;
  html_url: string;
}

const FAILURES = new Set(['failure', 'timed_out', 'startup_failure']);

/** GitHub REST API: pull requests and GitHub Actions. */
export class GitHubClient implements ForgeClient {
  private readonly base: string;
  private readonly headers: Record<string, string>;

  constructor(api: string, project: string, token: string) {
    this.base = `${api}/repos/${project.split('/').map(encodeURIComponent).join('/')}`;
    this.headers = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
  }

  async load(): Promise<ForgeData> {
    const [pulls, { workflow_runs: runs }] = await Promise.all([
      this.json<PullDto[]>('/pulls?state=open&sort=updated&direction=desc&per_page=100'),
      this.json<{ workflow_runs: RunDto[] }>('/actions/runs?per_page=100'),
    ]);
    const reviews = pulls.map((pull) => ({
      number: pull.number,
      label: `#${pull.number}`,
      title: pull.title,
      url: pull.html_url,
      draft: pull.draft ?? false,
      sha: pull.head.sha,
      sourceBranch: pull.head.repo?.id === pull.base.repo.id ? pull.head.ref : undefined,
      targetBranch: pull.base.ref,
    }));

    // Several workflows run on one commit; of each only the newest run counts (they come newest first).
    const bySha = new Map<string, Map<number, RunDto>>();
    for (const run of runs) {
      const workflows = bySha.get(run.head_sha) ?? new Map<number, RunDto>();
      if (!workflows.has(run.workflow_id)) workflows.set(run.workflow_id, run);
      bySha.set(run.head_sha, workflows);
    }
    const pipelines: Record<string, Pipeline> = {};
    for (const [sha, workflows] of bySha) {
      const latest = [...workflows.values()];
      const status = worstStatus(latest.map(statusOf));
      const worst = latest.find((run) => statusOf(run) === status)!;
      pipelines[sha] = { status, url: worst.html_url, runs: latest.map((run) => run.id) };
    }
    return { reviews, pipelines };
  }

  async failedJobs(pipeline: Pipeline): Promise<FailedJob[]> {
    const pages = await Promise.all(pipeline.runs.map((run) => this.json<{ jobs: JobDto[] }>(`/actions/runs/${run}/jobs?per_page=100`)));
    return pages
      .flatMap((page) => page.jobs)
      .filter((job) => FAILURES.has(job.conclusion ?? ''))
      .map((job) => ({ id: job.id, name: job.name, description: job.workflow_name ?? '', url: job.html_url, allowed: false }));
  }

  jobLog(job: FailedJob): Promise<string> {
    return get(`${this.base}/actions/jobs/${job.id}/logs`, { headers: this.headers, redirect: true });
  }

  private json<T>(path: string): Promise<T> {
    return getJson<T>(this.base + path, { headers: this.headers });
  }
}

function statusOf(run: RunDto): CiStatus {
  if (run.status !== 'completed') return run.status === 'in_progress' ? 'running' : 'pending';
  if (FAILURES.has(run.conclusion ?? '')) return 'failed';
  if (run.conclusion === 'action_required') return 'manual';
  if (run.conclusion === 'cancelled') return 'canceled';
  return run.conclusion === 'success' ? 'success' : 'skipped';
}
