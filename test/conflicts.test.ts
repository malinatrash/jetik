import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { GitExecutor } from '../src/git/executor';
import { mergeWords, parseConflicts } from '../src/git/merge/simpleConflicts';
import { Repository } from '../src/git/repository';

type Files = Record<string, string>;

/** `main` and `side` both changed the files of their common parent; `main` is checked out. */
function diverged(base: Files, main: Files, side: Files) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'gitjet-test-')));
  const sh = (...args: string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  const commit = (files: Files, message: string) => {
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
    sh('add', '.');
    sh('commit', '-q', '-m', message);
  };
  sh('init', '-q', '-b', 'main');
  for (const [key, value] of [['user.name', 'Test'], ['user.email', 't@example.com'], ['commit.gpgsign', 'false'], ['merge.conflictStyle', 'merge'], ['core.autocrlf', 'false']]) sh('config', key, value);
  commit(base, 'base');
  sh('checkout', '-q', '-b', 'side');
  commit(side, 'side');
  sh('checkout', '-q', 'main');
  commit(main, 'main');
  const merge = () => assert.throws(() => sh('merge', 'side'));
  const read = (name: string) => readFileSync(join(dir, name), 'utf8');
  return { dir, sh, merge, read, repo: new Repository(dir, new GitExecutor(dir)) };
}

test('words: independent edits are combined', () => {
  assert.equal(mergeWords({ base: 'f(a, b)\n', ours: 'f(x, b)\n', theirs: 'f(a, y)\n' }), 'f(x, y)\n');
  assert.equal(mergeWords({ base: 'one\ntwo\n', ours: 'ONE\ntwo\n', theirs: 'one\nTWO\n' }), 'ONE\nTWO\n');
  assert.equal(mergeWords({ base: '  call(a);\n', ours: '    call(a);\n', theirs: '  call(b);\n' }), '    call(b);\n');
  assert.equal(mergeWords({ base: 'a b\n', ours: 'x b\n', theirs: 'x b\n' }), 'x b\n');
});

test('words: contradicting edits stay conflicts', () => {
  assert.equal(mergeWords({ base: 'a = 1\n', ours: 'a = 2\n', theirs: 'a = 3\n' }), undefined);
  assert.equal(mergeWords({ base: '', ours: 'import a\n', theirs: 'import b\n' }), undefined);
  assert.equal(mergeWords({ base: 'x = 1\n', ours: '', theirs: 'x = 2\n' }), undefined);
  assert.equal(mergeWords({ base: 'v = 10.5\n', ours: 'v = 11.5\n', theirs: 'v = 10.7\n' }), undefined);
  assert.equal(mergeWords({ base: 'a()\nb()\n', ours: '  a()\n  b()\n', theirs: 'a()\nb()\nc()\n' }), undefined);
  assert.equal(mergeWords({ base: 'foo(a, b)\n', ours: 'bar[x, y]\n', theirs: 'foo(a, c)\n' }), undefined);
});

test('malformed markers are not parsed', () => {
  assert.equal(parseConflicts('<<<<<<< a\nx\n'), undefined);
  assert.equal(parseConflicts('Title\n=======\ntext\n')?.segments.length, 1);
});

test('simple conflicts are resolved and staged, others stay', async () => {
  const gap = '\n1\n2\n3\n4\n5\n';
  const { repo, merge, read, sh } = diverged(
    { 'easy.txt': 'f(a, b)\n', 'hard.txt': 'x = 1\n', 'mixed.txt': `f(a, b)${gap}x = 1\n`, 'файл [1].txt': 'f(a, b)\r\n' },
    { 'easy.txt': 'f(x, b)\n', 'hard.txt': 'x = 2\n', 'mixed.txt': `f(x, b)${gap}x = 2\n`, 'файл [1].txt': 'f(x, b)\r\n' },
    { 'easy.txt': 'f(a, y)\n', 'hard.txt': 'x = 3\n', 'mixed.txt': `f(a, y)${gap}x = 3\n`, 'файл [1].txt': 'f(a, y)\r\n' },
  );
  merge();
  const hard = read('hard.txt');
  const report = await repo.conflicts.resolveSimple();
  assert.deepEqual(report, { resolved: 3, finished: ['easy.txt', 'файл [1].txt'], remaining: ['hard.txt', 'mixed.txt'] });
  assert.equal(read('easy.txt'), 'f(x, y)\n');
  assert.equal(read('файл [1].txt'), 'f(x, y)\r\n');
  assert.equal(read('hard.txt'), hard);
  assert.equal(read('mixed.txt'), `f(x, y)${gap}<<<<<<< HEAD\nx = 2\n=======\nx = 3\n>>>>>>> side\n`);
  assert.deepEqual(await repo.sequencer.unresolvedFiles(), ['hard.txt', 'mixed.txt']);
  // The way back.
  sh('checkout', '--merge', '--', 'easy.txt');
  assert.match(read('easy.txt'), /^<<<<<<< /);
});

test('files edited by hand and deleted files are left alone', async () => {
  const { repo, merge, read, dir, sh } = diverged({ 'a.txt': 'f(a, b)\n', 'b.txt': 'b\n' }, { 'a.txt': 'f(x, b)\n', 'b.txt': 'bb\n' }, { 'a.txt': 'f(a, y)\n' });
  sh('checkout', '-q', 'side');
  sh('rm', '-q', 'b.txt');
  sh('commit', '-qm', 'rm');
  sh('checkout', '-q', 'main');
  merge();
  const edited = `my note\n${read('a.txt')}`;
  writeFileSync(join(dir, 'a.txt'), edited);
  assert.deepEqual(await repo.conflicts.resolveSimple(), { resolved: 0, finished: [], remaining: ['a.txt', 'b.txt'] });
  assert.equal(read('a.txt'), edited);
});

test('conflicts are predicted without touching the repository', async () => {
  const { repo, sh } = diverged({ 'a.txt': 'x = 1\n' }, { 'a.txt': 'x = 2\n' }, { 'a.txt': 'x = 3\n' });
  sh('branch', 'clean', 'main~1');
  const before = sh('status', '--porcelain') + sh('for-each-ref');
  const { refs } = await repo.snapshot();
  const base = await repo.conflicts.baseBranch(refs, '', ['main', 'master']);
  assert.equal(base?.name, 'main');
  assert.deepEqual(await repo.conflicts.predict(refs, base), { 'refs/heads/side': [{ against: 'main', files: ['a.txt'] }] });
  assert.equal(sh('status', '--porcelain') + sh('for-each-ref'), before);
});

test('a diverged branch is checked against its upstream', async () => {
  const { repo, sh } = diverged({ 'a.txt': 'x = 1\n' }, { 'a.txt': 'x = 2\n' }, { 'a.txt': 'x = 3\n' });
  sh('remote', 'add', 'origin', '.');
  sh('update-ref', 'refs/remotes/origin/main', 'side');
  sh('branch', '-q', '--set-upstream-to=origin/main', 'main');
  sh('branch', '-q', '-D', 'side');
  const { refs } = await repo.snapshot();
  const base = await repo.conflicts.baseBranch(refs, '', ['main']);
  assert.equal(base?.name, 'origin/main');
  assert.deepEqual(await repo.conflicts.predict(refs, base), { 'refs/heads/main': [{ against: 'origin/main', files: ['a.txt'] }] });
});
