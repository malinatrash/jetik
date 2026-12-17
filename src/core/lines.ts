/** Finds where `lines[line]` is in another version of the file: the closest identical line, or the same number. */
export function matchLine(lines: readonly string[], line: number, target: readonly string[]): number {
  const text = lines[line];
  if (text?.trim()) {
    for (let offset = 0; offset < Math.max(line + 1, target.length); offset++) {
      if (target[line - offset] === text) return line - offset;
      if (target[line + offset] === text) return line + offset;
    }
  }
  return Math.max(0, Math.min(line, target.length - 1));
}
