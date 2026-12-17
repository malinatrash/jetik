import * as vscode from 'vscode';
import { debounce } from '../core/async';
import { GitHubClient } from '../forge/github';
import { GitLabClient } from '../forge/gitlab';
import { HttpError } from '../forge/http';
import { cleanLog, errorLine } from '../forge/jobLog';
import type { ForgeClient, ForgeData } from '../forge/models';
import { parseRemoteUrl, type ForgeProject } from '../forge/remoteUrl';
import { shortHash } from '../git/models';
import type { Repository } from '../git/repository';
import type { ForgeState } from '../protocol/forge';
import type { RepositoryManager } from './repositoryManager';
import { settings } from './settings';

export const CI_LOG_SCHEME = 'gitjet-ci';

const IDLE_REFRESH_MS = 120_000;
const RUNNING_REFRESH_MS = 20_000;
const MAX_LOGS = 20;
const NO_DATA: ForgeData = { reviews: [], pipelines: {} };
const NAMES = { gitlab: 'GitLab', github: 'GitHub' };
const tokenKey = (host: string) => `gitjet.gitlabToken:${host}`;

/** Merge requests and CI of the active repository, kept up to date while the window is focused. */
export class ForgeManager implements vscode.Disposable, vscode.TextDocumentContentProvider {
  private current: ForgeState | null = null;
  private client?: ForgeClient;
  /** Identifies the project `current` was loaded from. */
  private projectKey = '';
  private generation = 0;
  private lastRefresh = 0;
  private readonly logs = new Map<string, string>();
  private readonly changed = new vscode.EventEmitter<ForgeState | null>();
  private readonly subscriptions: vscode.Disposable[];

  readonly onDidChangeState = this.changed.event;

  constructor(
    private readonly repos: RepositoryManager,
    private readonly secrets: vscode.SecretStorage,
  ) {
    const soon = debounce(() => void this.refresh(), 3000);
    const timer = setInterval(() => {
      const running = Object.values(this.current?.pipelines ?? {}).some(({ status }) => status === 'running' || status === 'pending');
      const period = running ? RUNNING_REFRESH_MS : IDLE_REFRESH_MS;
      if (vscode.window.state.focused && this.current?.connected && Date.now() - this.lastRefresh >= period) void this.refresh();
    }, 5000);
    this.subscriptions = [
      this.changed,
      { dispose: () => clearInterval(timer) },
      { dispose: () => soon.cancel() },
      repos.onDidChangeActive(() => void this.refresh()),
      repos.onDidChangeRepository((repo) => repo === repos.active && soon()),
      vscode.authentication.onDidChangeSessions((event) => event.provider.id === 'github' && void this.refresh()),
      vscode.workspace.onDidChangeConfiguration((event) => event.affectsConfiguration('gitjet.forge') && void this.refresh()),
    ];
  }

  /** Null when the repository is not on a known hosting service. */
  get state(): ForgeState | null {
    return this.current;
  }

  async refresh(): Promise<void> {
    const generation = ++this.generation;
    this.lastRefresh = Date.now();
    const located = settings.forgeEnabled() ? await this.locate().catch(() => undefined) : undefined;
    if (generation !== this.generation) return;
    if (!located) {
      this.projectKey = '';
      this.client = undefined;
      this.set(null);
      return;
    }

    const { project, remote } = located;
    const key = `${remote} ${project.origin}/${project.path}`;
    const common = { kind: project.kind, host: project.host, remote };
    if (key !== this.projectKey) {
      // Data of another repository must not stay on screen while this one loads.
      this.projectKey = key;
      this.client = undefined;
      if (this.current) this.set(null);
    }
    const known: ForgeData = this.current ? { reviews: this.current.reviews, pipelines: this.current.pipelines } : NO_DATA;

    try {
      const token = await this.token(project);
      if (generation !== this.generation) return;
      if (!token) {
        this.client = undefined;
        this.set({ ...common, ...NO_DATA, connected: false });
        return;
      }
      const client = createClient(project, token);
      const data = await client.load();
      if (generation !== this.generation) return;
      this.client = client;
      this.set({ ...common, ...data, connected: true });
    } catch (error) {
      if (generation !== this.generation) return;
      const denied = isDenied(error);
      this.set({ ...common, ...(denied ? NO_DATA : known), connected: !denied, error: explain(error) });
    }
  }

  /** Signs in to the service of the active repository. */
  async connect(): Promise<void> {
    const located = await this.locate();
    if (!located) {
      void vscode.window.showWarningMessage(
        'Jetik: no GitLab or GitHub remote in this repository. For a self-hosted server on its own domain, set "gitjet.forge.hosts".',
      );
      return;
    }
    const { project } = located;
    if (project.kind === 'github') {
      try {
        await vscode.authentication.getSession('github', ['repo'], { createIfNone: true });
      } catch {
        return; // Declined.
      }
    } else if (!(await this.connectGitLab(project))) {
      return;
    }
    await this.refresh();
    if (this.current?.error) void vscode.window.showErrorMessage(`Jetik: ${this.current.error}`);
    else vscode.window.setStatusBarMessage(`$(check) Connected to ${project.host}`, 5000);
  }

  async disconnect(): Promise<void> {
    const project = (await this.locate())?.project;
    if (project?.kind === 'github') {
      void vscode.window.showInformationMessage('GitHub uses your VS Code account: sign out or manage extension access in the Accounts menu.');
    } else if (project) {
      await this.secrets.delete(tokenKey(project.host));
      await this.refresh();
      vscode.window.setStatusBarMessage(`$(check) Token for ${project.host} removed`, 5000);
    }
  }

  async openReview(number: number): Promise<void> {
    const review = this.current?.reviews.find((candidate) => candidate.number === number);
    if (review) await openUrl(review.url);
  }

  /** Failed jobs of the commit to pick a log from; the web page when nothing failed. */
  async showPipeline(sha: string): Promise<void> {
    const { client } = this;
    const pipeline = this.current?.pipelines[sha];
    if (!client || !pipeline) return;
    if (pipeline.status !== 'failed') {
      await openUrl(pipeline.url);
      return;
    }
    try {
      const jobs = await progress('Loading failed jobs', () => client.failedJobs(pipeline));
      const items = [
        ...jobs
          .sort((a, b) => Number(a.allowed) - Number(b.allowed))
          .map((job) => ({
            label: `$(${job.allowed ? 'warning' : 'error'}) ${job.name}`,
            description: job.description + (job.allowed ? ' · allowed to fail' : ''),
            job,
          })),
        { label: '$(link-external) Open in Browser', description: '', job: undefined },
      ];
      const picked = await vscode.window.showQuickPick(items, {
        title: `CI of ${shortHash(sha)}`,
        placeHolder: jobs.length > 0 ? 'Failed job to show the log of' : 'The server reports no failed jobs',
      });
      if (!picked) return;
      const { job } = picked;
      if (!job) return await openUrl(pipeline.url);

      const log = cleanLog(await progress(`Loading log of ${job.name}`, () => client.jobLog(job)));
      const uri = vscode.Uri.from({
        scheme: CI_LOG_SCHEME,
        path: `/${job.name.replace(/[\\/]/g, '-')}.log`,
        query: `${this.projectKey} ${job.id}`,
      });
      this.logs.set(uri.toString(), log);
      if (this.logs.size > MAX_LOGS) this.logs.delete(this.logs.keys().next().value!);
      const document = await vscode.workspace.openTextDocument(uri);
      const line = errorLine(log);
      const editor = await vscode.window.showTextDocument(document, { preview: true });
      const position = new vscode.Position(line, 0);
      editor.selection = new vscode.Selection(position, position);
      editor.revealRange(new vscode.Range(position, position), vscode.TextEditorRevealType.InCenter);
    } catch (error) {
      void vscode.window.showErrorMessage(`Jetik: cannot load CI details: ${explain(error)}`);
    }
  }

  // TextDocumentContentProvider

  provideTextDocumentContent(uri: vscode.Uri): string {
    return this.logs.get(uri.toString()) ?? 'This log is no longer loaded. Open it again from the Git log.';
  }

  dispose(): void {
    this.generation++;
    this.subscriptions.forEach((d) => d.dispose());
  }

  private set(state: ForgeState | null): void {
    if (JSON.stringify(state) === JSON.stringify(this.current)) return;
    this.current = state;
    this.changed.fire(state);
  }

  /** The remote of the current branch if it has one, else `origin`, else the first. */
  private async locate(): Promise<{ project: ForgeProject; remote: string } | undefined> {
    const repo: Repository | undefined = this.repos.active;
    if (!repo) return undefined;
    const [refs, remotes] = await Promise.all([repo.refs.list(), repo.refs.remotes()]);
    const tracked = refs.find((ref) => ref.current)?.upstream?.name;
    const own = remotes.filter((name) => tracked?.startsWith(`${name}/`)).sort((a, b) => b.length - a.length)[0];
    for (const remote of new Set([own, 'origin', ...remotes])) {
      if (!remote || !remotes.includes(remote)) continue;
      const url = await repo.remotes.url(remote);
      const project = url && parseRemoteUrl(url, settings.forgeHosts());
      if (project) return { project, remote };
    }
    return undefined;
  }

  private async token(project: ForgeProject): Promise<string | undefined> {
    if (project.kind === 'gitlab') return this.secrets.get(tokenKey(project.host));
    // The VS Code account is for github.com only and must not be sent elsewhere.
    if (project.host !== 'github.com') return undefined;
    return (await vscode.authentication.getSession('github', ['repo'], { silent: true }))?.accessToken;
  }

  private async connectGitLab(project: ForgeProject): Promise<boolean> {
    const create = { label: '$(link-external) Create a token in the browser', detail: 'Opens GitLab with the read_api scope filled in, then asks for the token' };
    const paste = { label: '$(key) I have a token', detail: 'A personal access token with the read_api scope' };
    const choice = await vscode.window.showQuickPick([create, paste], { title: `Connect to ${project.host}`, ignoreFocusOut: true });
    if (!choice) return false;
    if (choice === create) await openUrl(`${project.origin}/-/user_settings/personal_access_tokens?name=Jetik&scopes=read_api`);

    const token = await vscode.window.showInputBox({
      title: `Connect to ${project.host}`,
      prompt: `Personal access token for ${project.origin} (read_api). It is kept in the system's secret storage.`,
      password: true,
      ignoreFocusOut: true,
      validateInput: (value) => (/[^\x21-\x7e]/.test(value.trim()) ? 'A token has no spaces or special characters' : undefined),
    });
    if (!token?.trim()) return false;
    try {
      await progress(`Connecting to ${project.host}`, () => createClient(project, token.trim()).load());
    } catch (error) {
      void vscode.window.showErrorMessage(`Jetik: could not connect to ${project.host}: ${explain(error)}`);
      return false;
    }
    await this.secrets.store(tokenKey(project.host), token.trim());
    return true;
  }
}

function createClient(project: ForgeProject, token: string): ForgeClient {
  return project.kind === 'gitlab'
    ? new GitLabClient(project.origin, project.path, token)
    : new GitHubClient('https://api.github.com', project.path, token);
}

const isRateLimit = (error: HttpError) => error.status === 429 || (error.status === 403 && /rate limit/i.test(error.body));

/** The server refused the account; waiting and retrying does not help. */
function isDenied(error: unknown): boolean {
  return error instanceof HttpError && [401, 403, 404].includes(error.status) && !isRateLimit(error);
}

function explain(error: unknown): string {
  if (!(error instanceof HttpError)) return error instanceof Error ? error.message : String(error);
  if (isRateLimit(error)) return 'too many requests, the server asks to wait';
  if (error.status === 401) return 'the token is invalid or expired';
  if (error.status === 403) return 'the token has no access (the read_api scope is needed on GitLab)';
  if (error.status === 404) return 'not found, or your account has no access to it';
  return error.message;
}

function progress<T>(title: string, task: () => Promise<T>): Thenable<T> {
  return vscode.window.withProgress({ location: vscode.ProgressLocation.Window, title: `Jetik: ${title}…` }, task);
}

/** URLs come from a server: only web pages may be opened. */
async function openUrl(url: string): Promise<void> {
  if (/^https?:\/\//i.test(url)) await vscode.env.openExternal(vscode.Uri.parse(url));
}

export const forgeName = (state: ForgeState) => NAMES[state.kind];
