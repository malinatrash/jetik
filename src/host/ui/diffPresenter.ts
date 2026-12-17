import { join } from 'node:path';
import * as vscode from 'vscode';
import { matchLine } from '../../core/lines';
import type { Repository } from '../../git/repository';

export const DIFF_SCHEME = 'gitjet';
/** Pseudo-revision meaning "the file on disk". */
export const WORKING_TREE = ':working-tree';

/** Pseudo-revision that resolves to empty content (the file does not exist on that side). */
export const NOTHING = '0000000000000000000000000000000000000000';

export interface DiffEntry {
  path: string;
  oldPath?: string;
  left: string;
  right: string;
}

/** Serves file contents at a revision for the `gitjet:` scheme. */
export class RevisionContentProvider implements vscode.TextDocumentContentProvider {
  constructor(private readonly findRepository: (root: string) => Repository | undefined) {}

  async provideTextDocumentContent(uri: vscode.Uri): Promise<string> {
    const { root, revision, path } = JSON.parse(uri.query) as { root: string; revision: string; path: string };
    const repo = this.findRepository(root);
    return repo ? repo.diff.content(revision, path) : '';
  }
}

/** Opens VS Code diff editors for revisions of a repository. */
export class DiffPresenter {
  async showFile(repo: Repository, entry: DiffEntry, title: string): Promise<void> {
    await vscode.commands.executeCommand(
      'vscode.diff',
      this.uri(repo, entry.left, entry.oldPath ?? entry.path),
      this.uri(repo, entry.right, entry.path),
      `${entry.path.split('/').pop()} (${title})`,
      { preview: true },
    );
  }

  /** Opens all entries in one multi-file diff editor. */
  async showAll(repo: Repository, entries: DiffEntry[], title: string): Promise<void> {
    if (entries.length === 0) {
      void vscode.window.showInformationMessage('No differences.');
      return;
    }
    await vscode.commands.executeCommand(
      'vscode.changes',
      title,
      entries.map((entry) => [
        vscode.Uri.file(join(repo.root, entry.path)),
        this.uri(repo, entry.left, entry.oldPath ?? entry.path),
        this.uri(repo, entry.right, entry.path),
      ]),
    );
  }

  /** Opens the file on disk behind the active diff, at the line under the cursor. */
  async openFile(): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
    // The right side has the current name of a renamed file.
    const source = input instanceof vscode.TabInputTextDiff ? input.modified : editor?.document.uri;
    if (source?.scheme !== DIFF_SCHEME) return;

    const { root, path } = JSON.parse(source.query) as { root: string; path: string };
    let document: vscode.TextDocument;
    try {
      document = await vscode.workspace.openTextDocument(vscode.Uri.file(join(root, path)));
    } catch {
      void vscode.window.showWarningMessage(`Cannot open ${path}: it is not in the working tree.`);
      return;
    }

    let selection: vscode.Range | undefined;
    if (editor?.document.uri.scheme === DIFF_SCHEME) {
      const { line, character } = editor.selection.active;
      const target = matchLine(linesOf(editor.document), line, linesOf(document));
      selection = new vscode.Range(target, character, target, character);
    }
    // Not a preview, so the diff tab stays open.
    await vscode.window.showTextDocument(document, { preview: false, selection });
  }

  private uri(repo: Repository, revision: string, path: string): vscode.Uri {
    if (revision === WORKING_TREE) return vscode.Uri.file(join(repo.root, path));
    return vscode.Uri.from({
      scheme: DIFF_SCHEME,
      path: `/${path}`,
      query: JSON.stringify({ root: repo.root, revision, path }),
    });
  }
}

function linesOf(document: vscode.TextDocument): string[] {
  return document.getText().split(/\r?\n/);
}
