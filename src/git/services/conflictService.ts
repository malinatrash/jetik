import { copyFile, lstat, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BoundedCache } from '../../core/async';
import { parseConflicts, resolveSimpleConflicts, withoutLabels } from '../merge/simpleConflicts';
import type { ConflictPrediction, Ref } from '../models';
import type { GitRunner } from '../runner';

/** Branches checked for conflicts at most; a merge takes git tens of milliseconds in a big repository. */
const MAX_BRANCHES = 100;
const PARALLEL_MERGES = 4;

export interface ResolveReport {
  /** Conflicts resolved, over all files. */
  resolved: number;
  /** Files without conflicts now; they are staged. */
  finished: string[];
  /** Files that still need the user. */
  remaining: string[];
}

/** Foresees merge conflicts and resolves the ones that need no decision. */
export class ConflictService {
  /** Merge results by the two commits; they never change. `null` is a clean merge. */
  private readonly merges = new BoundedCache<string, string[] | null>(2000);
  private supported = true;

  constructor(
    private readonly git: GitRunner,
    private readonly root: string,
  ) {}

  /** The branch work ends up in: the configured one, the default branch of `origin`, or a protected branch. */
  async baseBranch(refs: readonly Ref[], configured: string, fallbacks: readonly string[]): Promise<Ref | undefined> {
    const branches = refs.filter((ref) => ref.kind !== 'tag');
    const find = (name: string) =>
      branches.find((ref) => ref.kind === 'remote' && ref.name === `origin/${name}`) ?? branches.find((ref) => ref.name === name);
    if (configured) return find(configured);
    const head = await this.git.probe(['symbolic-ref', '-q', 'refs/remotes/origin/HEAD'], { allowExitCodes: [1, 128] });
    const byRemote = branches.find((ref) => ref.fullName === head.stdout.trim());
    return byRemote ?? fallbacks.map(find).find(Boolean);
  }

  /**
   * Tries merging local branches with `base`, and with their upstream when they diverged, touching neither files nor refs.
   * The result has only branches with conflicts, by full ref name. Empty when git is older than 2.38.
   */
  async predict(refs: readonly Ref[], base: Ref | undefined, only?: Ref): Promise<Record<string, ConflictPrediction[]>> {
    const branches = (only ? [only] : refs.filter((ref) => ref.kind === 'local' && !ref.upstream?.gone))
      .sort((a, b) => Number(b.current) - Number(a.current))
      .slice(0, MAX_BRANCHES);
    const pairs = branches.flatMap((branch) => {
      const { upstream } = branch;
      const diverged = upstream && upstream.ahead > 0 && upstream.behind > 0;
      const targets = [
        branch.fullName !== base?.fullName && upstream?.name !== base?.name ? base : undefined,
        diverged ? refs.find((ref) => ref.kind !== 'tag' && ref.name === upstream.name) : undefined,
      ];
      return targets.filter((target) => target !== undefined).map((target) => ({ branch, target }));
    });

    const result: Record<string, ConflictPrediction[]> = {};
    const found: (ConflictPrediction | undefined)[] = [];
    let next = 0;
    const worker = async () => {
      while (next < pairs.length && this.supported) {
        const index = next++;
        const { branch, target } = pairs[index];
        const files = await this.tryMerge(branch.hash, target.hash);
        if (files) found[index] = { against: target.name, files };
      }
    };
    await Promise.all(Array.from({ length: PARALLEL_MERGES }, worker));
    pairs.forEach(({ branch }, index) => {
      const prediction = found[index];
      if (prediction) (result[branch.fullName] ??= []).push(prediction);
    });
    return result;
  }

  /** Files that would conflict, or null when the merge is clean or cannot be tried. */
  private async tryMerge(a: string, b: string): Promise<string[] | null> {
    const key = `${a} ${b}`;
    const known = this.merges.get(key);
    if (known !== undefined) return known;
    const result = await this.git.probe(['merge-tree', '--write-tree', '--name-only', '--no-messages', '-z', a, b], {
      allowExitCodes: [1, 128, 129],
    });
    if (result.exitCode === 129) this.supported = false;
    if (result.exitCode > 1) return null;
    const files = result.exitCode === 1 ? [...new Set(result.stdout.split('\0').slice(1).filter(Boolean))] : null;
    this.merges.set(key, files);
    return files;
  }

  /**
   * Resolves conflicts where the sides changed different words or lines, and stages files that have none left.
   * Files already edited by hand are left alone. `git checkout --merge <file>` brings the conflicts back.
   */
  async resolveSimple(): Promise<ResolveReport> {
    const report: ResolveReport = { resolved: 0, finished: [], remaining: [] };
    const files = parseUnmerged(await this.git.read(['ls-files', '--unmerged', '-z']));
    if (files.size === 0) return report;
    const keepBase = /diff3/.test((await this.git.probe(['config', 'merge.conflictStyle'], { allowExitCodes: [1] })).stdout);

    const temp = await mkdtemp(join(tmpdir(), 'gitjet-merge-'));
    try {
      for (const [path, mergeable] of files) {
        const outcome = mergeable ? await this.resolveFile(path, temp, keepBase) : undefined;
        report.resolved += outcome?.resolved ?? 0;
        (outcome?.remaining === 0 ? report.finished : report.remaining).push(path);
      }
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
    if (report.finished.length > 0) await this.git.write(['--literal-pathspecs', 'add', '--', ...report.finished]);
    return report;
  }

  private async resolveFile(path: string, temp: string, keepBase: boolean) {
    const file = join(this.root, path);
    const current = await readText(file);
    if (current === undefined) return undefined;
    const conflicted = parseConflicts(current);
    if (!conflicted || conflicted.segments.length === 1) return undefined;

    // The file is replaced only if it is exactly what git left there.
    const original = await this.recreate(path, temp);
    if (original === undefined || withoutLabels(original) !== withoutLabels(current)) return undefined;
    const detailed = await this.recreate(path, temp, 'diff3');
    const withBase = detailed === undefined ? undefined : parseConflicts(detailed);
    if (!withBase) return undefined;

    const result = resolveSimpleConflicts(withBase, { ours: conflicted.oursLabel, theirs: conflicted.theirsLabel }, keepBase);
    if (result.resolved > 0) await writeFile(file, result.text);
    return result;
  }

  /** The file with conflict markers as git writes it, made in a scratch directory with a copy of the index. */
  private async recreate(path: string, temp: string, style?: string): Promise<string | undefined> {
    const gitDir = await this.git.gitDir();
    const index = join(temp, 'index');
    const worktree = join(temp, 'files');
    await rm(worktree, { recursive: true, force: true });
    await mkdir(worktree);
    await copyFile(join(gitDir, 'index'), index);
    const result = await this.git.probe(
      [
        // Hooks and the file system monitor must not see this checkout.
        '-c', 'core.hooksPath=/dev/null',
        '-c', 'core.fsmonitor=false',
        '--literal-pathspecs',
        'checkout', style ? `--conflict=${style}` : '--merge', '--', path,
      ],
      { env: { GIT_DIR: gitDir, GIT_WORK_TREE: worktree, GIT_INDEX_FILE: index }, allowExitCodes: [1, 128, 129] },
    );
    return result.exitCode === 0 ? readText(join(worktree, path)) : undefined;
  }
}

/** Unmerged paths from `ls-files -u -z`, and whether both sides are regular files that can be merged. */
function parseUnmerged(stdout: string): Map<string, boolean> {
  const sides = new Map<string, number>();
  for (const entry of stdout.split('\0').filter(Boolean)) {
    const tab = entry.indexOf('\t');
    const [mode, , stage] = entry.slice(0, tab).split(' ');
    const path = entry.slice(tab + 1);
    const regular = mode.startsWith('100') && stage !== '1';
    sides.set(path, (sides.get(path) ?? 0) + Number(regular));
  }
  return new Map([...sides].map(([path, count]) => [path, count === 2]));
}

/** Undefined for missing, binary and non-UTF-8 files: writing them back would damage them. */
async function readText(file: string): Promise<string | undefined> {
  try {
    if (!(await lstat(file)).isFile()) return undefined;
    const bytes = await readFile(file);
    const text = bytes.toString('utf8');
    return !text.includes('\0') && Buffer.from(text, 'utf8').equals(bytes) ? text : undefined;
  } catch {
    return undefined;
  }
}
