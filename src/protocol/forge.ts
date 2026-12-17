import type { ForgeData, ForgeKind, Pipeline, Review } from '../forge/models';
import type { Ref } from '../git/models';

export interface ForgeState extends ForgeData {
  kind: ForgeKind;
  host: string;
  /** Remote the data belongs to, e.g. `origin`. */
  remote: string;
  connected: boolean;
  /** Why the data is missing or out of date. */
  error?: string;
}

/** The open review whose source is this branch, local or remote. */
export function reviewOf(ref: Ref, forge: ForgeState | null | undefined): Review | undefined {
  const name = ref.kind === 'remote' ? ref.name : ref.kind === 'local' ? ref.upstream?.name : undefined;
  return name === undefined
    ? undefined
    : forge?.reviews.find((review) => review.sourceBranch !== undefined && `${forge.remote}/${review.sourceBranch}` === name);
}

/** Commit with the CI of the branch: its tip, or the last pushed one while there are unpushed commits. */
export function pipelineCommit(ref: Ref, refs: readonly Ref[], forge: ForgeState | null | undefined): string | undefined {
  const pipelines: Record<string, Pipeline> = forge?.pipelines ?? {};
  if (pipelines[ref.hash]) return ref.hash;
  const upstream = ref.upstream && refs.find((other) => other.kind === 'remote' && other.name === ref.upstream!.name);
  return upstream && pipelines[upstream.hash] ? upstream.hash : undefined;
}
