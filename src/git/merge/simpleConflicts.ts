/**
 * Resolves conflicts git gives up on although the sides do not contradict each other: changes on neighbouring
 * lines, or in different words of one line. Like IntelliJ's "Resolve Simple Conflicts".
 */
export interface ConflictHunk {
  ours: string;
  base: string;
  theirs: string;
}

export type Segment = string | ConflictHunk;

export interface ConflictedText {
  /** Plain text and conflicts, in file order. */
  segments: Segment[];
  oursLabel: string;
  theirsLabel: string;
}

const MARKER = /^(<{7}|\|{7}|={7}|>{7})(?: (.*?))?\r?\n?$/;

/** Splits a file with conflict markers; undefined when the markers are not well-formed. */
export function parseConflicts(text: string): ConflictedText | undefined {
  const result: ConflictedText = { segments: [], oursLabel: '', theirsLabel: '' };
  let plain = '';
  let hunk: ConflictHunk | undefined;
  let side: keyof ConflictHunk = 'ours';
  for (const line of splitLines(text)) {
    const marker = MARKER.exec(line);
    const kind = marker?.[1][0];
    if (kind === '<') {
      if (hunk) return undefined;
      result.segments.push(plain);
      plain = '';
      hunk = { ours: '', base: '', theirs: '' };
      side = 'ours';
      result.oursLabel ||= marker![2] ?? '';
    } else if (hunk && kind === '|') {
      if (side !== 'ours') return undefined;
      side = 'base';
    } else if (hunk && kind === '=') {
      if (side === 'theirs') return undefined;
      side = 'theirs';
    } else if (hunk && kind === '>') {
      if (side !== 'theirs') return undefined;
      result.segments.push(hunk);
      hunk = undefined;
      result.theirsLabel ||= marker![2] ?? '';
    } else if (hunk) {
      hunk[side] += line;
    } else {
      plain += line;
    }
  }
  if (hunk) return undefined;
  result.segments.push(plain);
  return result;
}

/** The text with labels removed from conflict markers, to compare files that differ only in them. */
export function withoutLabels(text: string): string {
  return text.replace(/^(<{7}|\|{7}|>{7}) .*?(\r?)$/gm, '$1$2');
}

export interface SimpleResolution {
  text: string;
  resolved: number;
  remaining: number;
}

/**
 * Resolves what is safe in a file with diff3-style markers and writes the other conflicts back
 * with the given labels, with the base section only when `keepBase` is set.
 */
export function resolveSimpleConflicts(
  conflicted: ConflictedText,
  labels: { ours: string; theirs: string },
  keepBase: boolean,
): SimpleResolution {
  let text = '';
  let resolved = 0;
  let remaining = 0;
  for (const segment of conflicted.segments) {
    if (typeof segment === 'string') {
      text += segment;
      continue;
    }
    const merged = mergeWords(segment);
    if (merged === undefined) {
      remaining++;
      text += renderConflict(segment, labels, keepBase);
    } else {
      resolved++;
      text += merged;
    }
  }
  return { text, resolved, remaining };
}

function renderConflict(hunk: ConflictHunk, labels: { ours: string; theirs: string }, keepBase: boolean): string {
  let { ours, theirs } = hunk;
  let before = '';
  let after = '';
  if (!keepBase) {
    // diff3 hunks include lines both sides share; the plain style shows them outside of the markers.
    const a = splitLines(ours);
    const b = splitLines(theirs);
    let start = 0;
    while (start < a.length && start < b.length && a[start] === b[start]) start++;
    let end = 0;
    while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
    before = a.slice(0, start).join('');
    after = a.slice(a.length - end).join('');
    ours = a.slice(start, a.length - end).join('');
    theirs = b.slice(start, b.length - end).join('');
  }
  const eol = /\r\n/.test(hunk.ours + hunk.theirs) ? '\r\n' : '\n';
  const closed = (side: string) => (side && !side.endsWith('\n') ? side + eol : side);
  const marker = (sign: string, label = '') => sign.repeat(7) + (label && ` ${label}`) + eol;
  const base = keepBase ? marker('|', 'base') + closed(hunk.base) : '';
  return before + marker('<', labels.ours) + closed(ours) + base + marker('=') + closed(theirs) + marker('>', labels.theirs) + after;
}

/** A replacement of base tokens `[start, end)`. */
interface Edit {
  start: number;
  end: number;
  text: string;
}

/** Combines both sides word by word; undefined when they touch the same place. */
export function mergeWords({ ours, base, theirs }: ConflictHunk): string | undefined {
  if (ours === theirs) return ours;
  if (ours === base) return theirs;
  if (theirs === base) return ours;

  const tokens = tokenize(base);
  const left = diff(tokens, tokenize(ours));
  const right = diff(tokens, tokenize(theirs));
  if (!left || !right) return undefined;

  // Lines added by one side would keep the old indentation if the other side indented the code around them.
  if (reindents(left, tokens) && addsLines(right)) return undefined;
  if (reindents(right, tokens) && addsLines(left)) return undefined;

  const edits: Edit[] = [...left];
  for (const edit of right) {
    if (left.some((other) => other.start === edit.start && other.end === edit.end && other.text === edit.text)) continue;
    if (left.some((other) => !independent(other, edit, tokens))) return undefined;
    edits.push(edit);
  }
  edits.sort((a, b) => a.start - b.start);

  let text = '';
  let position = 0;
  for (const edit of edits) {
    text += tokens.slice(position, edit.start).join('') + edit.text;
    position = edit.end;
  }
  return text + tokens.slice(position).join('');
}

/** Whitespace has to separate the edits: the parts of `10.5` or `a.b` mean something only together. */
function independent(a: Edit, b: Edit, tokens: readonly string[]): boolean {
  const [first, second] = a.start <= b.start ? [a, b] : [b, a];
  if (first.end >= second.start) return false;
  return isSpacing(a, tokens) || isSpacing(b, tokens) || tokens.slice(first.end, second.start).some((token) => /\s/.test(token));
}

/** Only the amount of whitespace changes. */
const isSpacing = (edit: Edit, tokens: readonly string[]) => !(tokens.slice(edit.start, edit.end).join('') + edit.text).trim();
const reindents = (edits: readonly Edit[], tokens: readonly string[]) => edits.some((edit) => isSpacing(edit, tokens));
const addsLines = (edits: readonly Edit[]) => edits.some((edit) => edit.text.includes('\n'));

const isWord = (token: string) => /[\p{L}\p{N}_]/u.test(token);

function tokenize(text: string): string[] {
  return text.match(/[\p{L}\p{N}_]+|\r?\n|[^\S\r\n]+|[^\p{L}\p{N}_]/gu) ?? [];
}

function splitLines(text: string): string[] {
  return text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
}

/** Larger hunks are not simple, and the table below would take too much memory. */
const MAX_CELLS = 4_000_000;

/** Longest common subsequence diff; undefined when the texts are too large. */
function diff(from: readonly string[], to: readonly string[]): Edit[] | undefined {
  let prefix = 0;
  while (prefix < from.length && prefix < to.length && from[prefix] === to[prefix]) prefix++;
  let suffix = 0;
  while (suffix < from.length - prefix && suffix < to.length - prefix && from[from.length - 1 - suffix] === to[to.length - 1 - suffix]) {
    suffix++;
  }
  const rows = from.length - prefix - suffix;
  const columns = to.length - prefix - suffix;
  if ((rows + 1) * (columns + 1) > MAX_CELLS) return undefined;

  const width = columns + 1;
  const lengths = new Uint32Array((rows + 1) * width);
  for (let i = rows - 1; i >= 0; i--) {
    for (let j = columns - 1; j >= 0; j--) {
      lengths[i * width + j] =
        from[prefix + i] === to[prefix + j]
          ? lengths[(i + 1) * width + j + 1] + 1
          : Math.max(lengths[(i + 1) * width + j], lengths[i * width + j + 1]);
    }
  }

  const edits: Edit[] = [];
  let i = 0;
  let j = 0;
  while (i < rows || j < columns) {
    if (i < rows && j < columns && from[prefix + i] === to[prefix + j]) {
      i++;
      j++;
      continue;
    }
    const start = i;
    const textStart = j;
    while ((i < rows || j < columns) && !(i < rows && j < columns && from[prefix + i] === to[prefix + j])) {
      if (j >= columns || (i < rows && lengths[(i + 1) * width + j] >= lengths[i * width + j + 1])) i++;
      else j++;
    }
    const edit = { start: prefix + start, end: prefix + i, text: to.slice(prefix + textStart, prefix + j).join('') };
    const previous = edits[edits.length - 1];
    const gap = previous && from.slice(previous.end, edit.start);
    // Spaces and punctuation in common are a coincidence, not an unchanged part: treat it as one rewrite.
    if (previous && !gap!.some(isWord)) {
      previous.text += gap!.join('') + edit.text;
      previous.end = edit.end;
    } else {
      edits.push(edit);
    }
  }
  return edits;
}
