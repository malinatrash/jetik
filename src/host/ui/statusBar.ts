import * as vscode from 'vscode';
import type { CiStatus } from '../../forge/models';
import type { Ref } from '../../git/models';
import type { Repository } from '../../git/repository';
import { pipelineCommit, reviewOf } from '../../protocol/forge';
import { forgeName, type ForgeManager } from '../forgeManager';
import type { RepositoryManager } from '../repositoryManager';
import { settings } from '../settings';

const CI_ICONS: Record<CiStatus, string> = {
  failed: 'error',
  running: 'sync~spin',
  pending: 'clock',
  manual: 'debug-pause',
  canceled: 'circle-slash',
  success: 'pass',
  skipped: 'debug-step-over',
};

const BRANCH_TOOLTIP = 'Git Branches (Jetik)';

/** Branch widget (opens the Branches popup) and an indicator for a paused rebase/merge/cherry-pick. */
export class StatusBar implements vscode.Disposable {
  private readonly branch = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  private readonly repository = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 99);
  private readonly ci = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 98);
  private readonly operation = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 101);
  private readonly subscriptions: vscode.Disposable[];
  private generation = 0;

  constructor(
    private readonly repos: RepositoryManager,
    private readonly forges: ForgeManager,
  ) {
    this.branch.command = 'gitjet.branches';
    this.branch.tooltip = BRANCH_TOOLTIP;
    this.repository.command = 'gitjet.selectRepository';
    this.repository.tooltip = 'Git Repository (Jetik): click to switch';
    this.operation.command = 'gitjet.continueOperation';
    this.operation.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground');
    this.subscriptions = [
      repos.onDidChangeRepository((repo) => repo === repos.active && void this.update()),
      repos.onDidChangeActive(() => void this.update()),
      forges.onDidChangeState(() => void this.update()),
    ];
    void this.update();
  }

  private async update(): Promise<void> {
    const generation = ++this.generation;
    const repo = this.repos.active;
    if (!repo) {
      this.branch.hide();
      this.repository.hide();
      this.operation.hide();
      this.ci.hide();
      return;
    }
    const [head, refs, operation] = await Promise.all([repo.refs.head(), repo.refs.list(), repo.sequencer.state()]);
    if (generation !== this.generation) return;
    const upstream = refs.find((ref) => ref.current)?.upstream;
    const sync = upstream && !upstream.gone ? [upstream.ahead && `↑${upstream.ahead}`, upstream.behind && `↓${upstream.behind}`].filter(Boolean).join(' ') : '';
    const text = `$(git-branch) ${head.branch ?? head.hash?.slice(0, 8) ?? 'no commits'}${sync ? ` ${sync}` : ''}`;
    this.branch.text = text;
    this.branch.tooltip = BRANCH_TOOLTIP;
    this.branch.show();
    this.showCi(refs);
    if (this.repos.repositories.length > 1) {
      this.repository.text = `$(repo) ${repo.name}`;
      this.repository.show();
    } else {
      this.repository.hide();
    }

    if (operation) {
      this.operation.text = `$(warning) ${operation} in progress`;
      this.operation.tooltip = 'Click to continue; use "Jetik: Abort…" to abort';
      this.operation.show();
    } else {
      this.operation.hide();
    }

    const warning = operation ? undefined : await this.conflictWarning(repo, refs).catch(() => undefined);
    if (warning && generation === this.generation) {
      this.branch.text = `${text} $(warning)`;
      this.branch.tooltip = `${BRANCH_TOOLTIP}\n${warning}`;
    }
  }

  private async conflictWarning(repo: Repository, refs: Ref[]): Promise<string | undefined> {
    const current = refs.find((ref) => ref.current);
    if (!current || !settings.predictConflicts()) return undefined;
    const base = await repo.conflicts.baseBranch(refs, settings.baseBranch(), settings.protectedBranches());
    const predictions = (await repo.conflicts.predict(refs, base, current))[current.fullName];
    return predictions?.map(({ against, files }) => `Conflicts with ${against}: ${files.join(', ')}`).join('\n');
  }

  private showCi(refs: Ref[]): void {
    const { state } = this.forges;
    const current = refs.find((ref) => ref.current);
    const sha = current && pipelineCommit(current, refs, state);
    if (!state || !current || !sha) {
      this.ci.hide();
      return;
    }
    const { status } = state.pipelines[sha];
    const review = reviewOf(current, state);
    this.ci.text = `$(${CI_ICONS[status]}) ${review?.label ?? 'CI'}`;
    this.ci.tooltip = `${forgeName(state)} CI: ${status}${review ? `\n${review.label} ${review.title}` : ''}`;
    this.ci.command = { command: 'gitjet.showPipeline', title: 'Show CI', arguments: [sha] };
    this.ci.show();
  }

  dispose(): void {
    this.branch.dispose();
    this.repository.dispose();
    this.operation.dispose();
    this.ci.dispose();
    this.subscriptions.forEach((d) => d.dispose());
  }
}
