/** Turns a raw CI log into plain text: no colors, section markers, timestamps or overwritten progress lines. */
export function cleanLog(raw: string): string {
  return raw
    .replace(/^\uFEFF/, '')
    .split('\n')
    .map((line) =>
      line
        .replace(/section_(?:start|end):\d+:[^\r]*\r/g, '')
        // eslint-disable-next-line no-control-regex
        .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')
        .replace(/\r$/, '')
        .replace(/^.*\r/, '')
        .replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z (?:\d\d[OE][ +]?)?/, ''),
    )
    .join('\n');
}

/** Line to show first: the last one that reports an error, or the end of the log. */
export function errorLine(log: string): number {
  const lines = log.trimEnd().split('\n');
  // Runners end the log with their own "job failed" line, which says nothing about the cause.
  const own = /^(?:ERROR: Job failed|##\[error\]Process completed with exit code)/;
  const isError = /\b(?:error|fatal|panic|exception|traceback|failed|failure)\b|--- FAIL|✖|✗/i;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (isError.test(lines[i]) && !own.test(lines[i])) return i;
  }
  return lines.length - 1;
}
