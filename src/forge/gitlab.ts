import { get, getJson } from './http';
import type { CiStatus, FailedJob, ForgeClient, ForgeData, Pipeline } from './models';

interface MergeRequestDto {
  iid: number;
  title: string;
  web_url: string;
  draft?: boolean;
  sha: string | null;
  source_branch: string;
  target_branch: string;
  source_project_id: number | null;
  target_project_id: number;
}

interface PipelineDto {
  id: number;
  status: string;
  ref: string;
  sha: string;
  web_url: string;
}

interface JobDto {
  id: number;
  name: string;
  stage: string;
  web_url: string;
  failure_reason?: string;
  allow_failure: boolean;
}

/** GitLab REST API v4; needs a token with the `read_api` scope. */
export class GitLabClient implements ForgeClient {
  private readonly base: string;
  private readonly headers: Record<string, string>;

  constructor(origin: string, project: string, token: string) {
    this.base = `${origin}/api/v4/projects/${encodeURIComponent(project)}`;
    this.headers = { 'PRIVATE-TOKEN': token };
  }

  async load(): Promise<ForgeData> {
    const [requests, pipelines] = await Promise.all([
      this.json<MergeRequestDto[]>('/merge_requests?state=opened&order_by=updated_at&per_page=100'),
      // Projects with CI turned off answer 403.
      this.json<PipelineDto[]>('/pipelines?order_by=id&sort=desc&per_page=100').catch((error) => {
        if (error?.status === 403) return [];
        throw error;
      }),
    ]);
    const data: ForgeData = { reviews: [], pipelines: {} };
    const heads = new Map<number, string>();
    for (const request of requests) {
      if (!request.sha) continue;
      heads.set(request.iid, request.sha);
      data.reviews.push({
        number: request.iid,
        label: `!${request.iid}`,
        title: request.title,
        url: request.web_url,
        draft: request.draft ?? false,
        sha: request.sha,
        sourceBranch: request.source_project_id === request.target_project_id ? request.source_branch : undefined,
        targetBranch: request.target_branch,
      });
    }
    for (const pipeline of pipelines) {
      // Merged results pipelines run on a temporary merge commit; show them on the head of the merge request.
      const merged = /^refs\/merge-requests\/(\d+)\/(?:merge|train)$/.exec(pipeline.ref);
      const sha = (merged && heads.get(Number(merged[1]))) || pipeline.sha;
      // Newest first: a later pipeline replaces earlier ones of the commit.
      data.pipelines[sha] ??= { status: statusOf(pipeline.status), url: pipeline.web_url, runs: [pipeline.id] };
    }
    return data;
  }

  async failedJobs(pipeline: Pipeline): Promise<FailedJob[]> {
    const jobs = await Promise.all(
      pipeline.runs.map((run) => this.json<JobDto[]>(`/pipelines/${run}/jobs?scope[]=failed&per_page=100`)),
    );
    return jobs.flat().map((job) => ({
      id: job.id,
      name: job.name,
      description: [job.stage, job.failure_reason?.replace(/_/g, ' ')].filter(Boolean).join(' · '),
      url: job.web_url,
      allowed: job.allow_failure,
    }));
  }

  jobLog(job: FailedJob): Promise<string> {
    return get(`${this.base}/jobs/${job.id}/trace`, { headers: this.headers, redirect: true });
  }

  private json<T>(path: string): Promise<T> {
    return getJson<T>(this.base + path, { headers: this.headers });
  }
}

function statusOf(status: string): CiStatus {
  switch (status) {
    case 'success':
    case 'failed':
    case 'running':
    case 'manual':
    case 'skipped':
      return status;
    case 'canceled':
    case 'canceling':
      return 'canceled';
    default:
      return 'pending';
  }
}
