import type { CiStatus, Pipeline, Review } from '../../src/forge/models';
import type { ForgeState } from '../../src/protocol/forge';
import { Icon } from '../shared/Icon';
import { classes } from '../shared/format';
import type { LogStore } from './logStore';

const CI: Record<CiStatus, { icon: string; title: string }> = {
  failed: { icon: 'error', title: 'CI failed: click for the failed jobs' },
  running: { icon: 'loading codicon-modifier-spin', title: 'CI is running' },
  pending: { icon: 'clock', title: 'CI is waiting to start' },
  manual: { icon: 'debug-pause', title: 'CI waits for a manual action' },
  canceled: { icon: 'circle-slash', title: 'CI was canceled' },
  success: { icon: 'pass', title: 'CI passed' },
  skipped: { icon: 'debug-step-over', title: 'CI was skipped' },
};

/** Badges sit in clickable rows: their clicks must not select, filter or check out. */
const own = (action?: () => void) => (event: MouseEvent) => {
  event.stopPropagation();
  action?.();
};

export function CiBadge({ sha, pipeline, store }: { sha: string; pipeline: Pipeline; store: LogStore }) {
  const { icon, title } = CI[pipeline.status];
  return (
    <span class={`ci-badge ci-${pipeline.status}`} title={title} onClick={own(() => void store.host.showPipeline(sha))} onDblClick={own()}>
      <Icon name={icon} />
    </span>
  );
}

export function ReviewBadge({ review, store }: { review: Review; store: LogStore }) {
  const title = `${review.label} ${review.title}\n→ ${review.targetBranch}${review.draft ? ' · draft' : ''}\nClick to open in the browser`;
  return (
    <span class={classes('review-badge', review.draft && 'draft')} title={title} onClick={own(() => void store.host.openReview(review.number))} onDblClick={own()}>
      <Icon name="git-pull-request" />
      <span class="review-label">{review.label}</span>
    </span>
  );
}

/** Toolbar item: offers to connect, or tells why merge requests and CI are missing. */
export function ForgeStatus({ forge, store }: { forge: ForgeState | null; store: LogStore }) {
  if (!forge || (forge.connected && !forge.error)) return null;
  const name = forge.kind === 'gitlab' ? 'GitLab' : 'GitHub';
  if (forge.connected) {
    return (
      <span class="icon-button" title={`${forge.host}: ${forge.error}\nClick to try again`} onClick={() => void store.host.refreshForge()}>
        <Icon name="warning" />
      </span>
    );
  }
  return (
    <button class="secondary connect" title={forge.error ?? `Show merge requests and CI from ${forge.host} in the log`} onClick={() => void store.host.connectForge()}>
      {forge.error && <Icon name="warning" />}
      Connect {name}
    </button>
  );
}
