/** What the hosting service of a repository (GitLab, GitHub) knows about its branches and commits. */
export type ForgeKind = 'gitlab' | 'github';

export type CiStatus = 'failed' | 'running' | 'pending' | 'manual' | 'canceled' | 'success' | 'skipped';

/** All CI of one commit. */
export interface Pipeline {
  status: CiStatus;
  url: string;
  /** Pipelines (GitLab) or workflow runs (GitHub) behind it. */
  runs: number[];
}

/** An open merge request or pull request. */
export interface Review {
  number: number;
  /** `!12` on GitLab, `#12` on GitHub. */
  label: string;
  title: string;
  url: string;
  draft: boolean;
  /** Last commit of the source branch on the server. */
  sha: string;
  /** Undefined when the source branch is in a fork. */
  sourceBranch?: string;
  targetBranch: string;
}

export interface ForgeData {
  reviews: Review[];
  /** By commit hash. */
  pipelines: Record<string, Pipeline>;
}

export interface FailedJob {
  id: number;
  name: string;
  /** Stage (GitLab) or workflow (GitHub), and the reason if the server gives one. */
  description: string;
  url: string;
  /** Failed, but the pipeline does not depend on it. */
  allowed: boolean;
}

export interface ForgeClient {
  load(): Promise<ForgeData>;
  failedJobs(pipeline: Pipeline): Promise<FailedJob[]>;
  jobLog(job: FailedJob): Promise<string>;
}

/** CI is as good as its worst part: the first status present wins. */
const SEVERITY: readonly CiStatus[] = ['failed', 'running', 'pending', 'manual', 'canceled', 'success', 'skipped'];

export function worstStatus(statuses: readonly CiStatus[]): CiStatus {
  return SEVERITY.find((status) => statuses.includes(status)) ?? 'skipped';
}
