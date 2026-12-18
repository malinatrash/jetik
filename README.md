<p align="center">
  <img src="media/icon.png" width="96" alt="Jetik">
</p>
<h1 align="center">Jetik</h1>
<p align="center">
  The IntelliJ IDEA Git workflow, in VS Code.<br>
  Graph log · Commit and push windows · Squash, reword, drop · Conflicts seen before you merge · GitLab and GitHub CI
</p>
<p align="center">
  <a href="https://github.com/malinatrash/jetik/actions/workflows/ci.yml"><img src="https://github.com/malinatrash/jetik/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/malinatrash/jetik/releases"><img src="https://img.shields.io/github/v/release/malinatrash/jetik?label=release" alt="Release"></a>
  <img src="https://img.shields.io/badge/VS%20Code-%5E1.90-007ACC" alt="VS Code ^1.90">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-green" alt="MIT"></a>
</p>

![Git log with a multi-commit selection and its context menu](docs/screenshots/log.png)

If your hands know `⌘K`, `⇧⌘K`, `⌘T` and "select a few commits → Squash", Jetik brings that muscle memory to VS Code:
the same tool windows, the same menus in the same order, the same shortcuts.

**More than the familiar windows:**

- ⚠️ **See conflicts before you merge**: branches that will conflict with the main branch are marked in the log.
- 🧩 **Resolve Simple Conflicts**: one click combines the changes that do not contradict each other.
- 🚦 **Merge requests and CI in the log**, for GitLab (self-hosted too) and GitHub; the log of a failed job opens in the editor, at the error.
- ✨ **Commit messages written for you**, in the style of your repository's history.
- ↩️ **Undo Last Git Operation**: one shortcut takes back a wrong squash, rebase, reset or merge.

If Jetik gives you your `⌘K` back, [a star on GitHub](https://github.com/malinatrash/jetik) helps others find it. ⭐

> Jetik is an independent project and is not affiliated with or endorsed by JetBrains.

## Features

### Git log — `⌘9` / `Alt+9`

Branches on the left, commit graph in the middle, changed files and the commit message on the right.

- Select one commit, a range (`Shift`) or scattered commits (`⌘`/`Ctrl`); `Enter` opens the diff, `F2` edits the message.
- Filter by text or hash, by author, or by branch (click a branch).
- **Open File** in a revision diff (title button, `⌘↓` / `F4`) goes to the same line of the file on disk.
- Right-click commits: **Cherry-Pick**, Checkout Revision, Show Diff, Compare with Local, Reset Current Branch to Here…,
  Revert, Undo Commit…, **Edit Commit Message…**, **Fixup with Local Changes**, **Squash Commits…**, **Drop Commits**,
  Interactively Rebase from Here…, Push All up to Here…, New Branch…, New Tag….

| Commit menu | Squash |
| --- | --- |
| ![Commit context menu](docs/screenshots/commit-menu.png) | ![Squash dialog](docs/screenshots/squash.png) |

Squash works on non-adjacent commits too. History edits run as scripted `git rebase -i` with autostash,
so uncommitted changes survive.

### Branch actions

Click a branch to filter the log, double-click to check it out, right-click for everything else:
Checkout, New Branch from…, **Checkout and Rebase onto**, Compare with, Show Diff with Working Tree,
**Rebase current onto**, **Merge into current**, Pull using Rebase / Merge, Update, Push…, Rename…, Delete.

The same actions are in the Branches popup: `` ⌃⇧` `` / `` Ctrl+Shift+` `` or the branch widget in the status bar.

![Branch context menu](docs/screenshots/branch-menu.png)

### Merge requests and CI

Press **Connect GitLab** / **Connect GitHub** in the log toolbar.

- Commits show their CI status; branches show their open merge request and CI. The status bar has the current branch.
- Click a failed status to pick a failed job and read its log in the editor, at the error.
- GitLab, including self-hosted, needs a personal access token with the `read_api` scope; it is kept in VS Code's secret storage.
  GitHub uses your VS Code account and shows GitHub Actions.

### Conflicts

- **Seen in advance**: a warning next to a branch means that it will conflict with the main branch, or with its own diverged upstream;
  hover to see the files. Jetik tries the merge without touching your files. Needs Git 2.38+.
- **Resolve Simple**: when a merge, rebase or cherry-pick stops, one click combines changes of neighbouring lines and of different
  words in a line, and stages the files that are done. Real contradictions and files you already edited are left to you.
  `git checkout --merge <file>` brings the conflicts of a file back.

### Commit tool window — `⌘K` or `⌘0` / `Ctrl+K` or `Alt+0`

<img src="docs/screenshots/commit.png" width="380" align="right" alt="Commit tool window">

- Changes and Unversioned Files with checkboxes.
- Commits exactly the checked files — whatever happens to be in the index stays as it was.
- **Amend**, **Commit** (`⌘Enter`), **Commit and Push…** (`⌥⌘Enter`), Rollback.
- Click a file to see its diff.
- Right-click a file: Show Diff, Open File, Rollback; for unversioned files Add to .gitignore and Delete (to the trash). `Delete` does the same from the keyboard.
- **Generate Commit Message** (the sparkle button) describes the checked files in the language and style of your recent commits.
  It uses a language model available in VS Code, such as GitHub Copilot; the diff and recent messages go to that model, and only when you press the button.
- The message starts with the issue key from the branch name: `feature/SHOP-142-retry` → `SHOP-142: `.
- Stash / Unstash in the view's `…` menu.

<br clear="right">

### Push — `⇧⌘K` / `Ctrl+Shift+K`

See what is about to leave your machine: outgoing commits, their files, the target remote and branch.

- Commits that a force push would remove from the remote are listed before you confirm.
- Force push uses `--force-with-lease` and is disabled for protected branches.
- Rejected push? Choose Rebase or Merge and Jetik updates and pushes again.
- When the remote prints a merge/pull request link, the notification gets a **Create Merge Request** button.

![Push dialog](docs/screenshots/push.png)

### Automation

| | |
| --- | --- |
| **Undo Last Git Operation** (`⌥⇧⌘Z`) | Puts the branch back where it was before the last commit, amend, squash, rebase, reset or merge. Run it again to redo. |
| **Smart Checkout** | Local changes block a checkout? Stash → checkout → unstash in one click. |
| **Update Project** (`⌘T` / `Ctrl+T`) | Pull with merge or rebase, autostashing local changes. |
| **Delete Merged and Orphaned Branches…** | Bulk-delete local branches that are merged or whose remote branch is gone. |
| **Background fetch** | Every 10 minutes while the window is focused. |
| **Conflict flow** | A stopped rebase, merge or cherry-pick shows Resolve Simple / Resolve / Continue / Abort and a status bar indicator. |

### Multi-repository workspaces

All repositories in the workspace are discovered (workspace folders and repositories nested up to two levels deep).
Pick the one to work with from the switcher in the log toolbar, the Commit view, the status bar or the Branches popup;
the choice is remembered per workspace.

## Keymap

| Action | macOS | Windows / Linux | Replaces in VS Code |
| --- | --- | --- | --- |
| Commit | `⌘K`, `⌘0` | `Ctrl+K`, `Alt+0` | all `⌘K` chords, Focus Side Bar |
| Push… | `⇧⌘K` | `Ctrl+Shift+K` | Delete Line |
| Update Project | `⌘T` | `Ctrl+T` | Go to Symbol in Workspace |
| Git log | `⌘9` | `Alt+9` | Last Editor in Group |
| Branches… | `` ⌃⇧` `` | `` Ctrl+Shift+` `` | New Terminal |
| Open File (from a revision diff) | `⌘↓` | `F4` | Cursor to End of File, Next Search Result (in these diffs only) |
| Undo Last Git Operation | `⌥⇧⌘Z` | `Ctrl+Alt+Shift+Z` | — |

`⌘9` and `⌘0` toggle: pressing them again hides the tool window.
These are the IntelliJ defaults and they deliberately take over the VS Code ones;
rebind anything in **Keyboard Shortcuts** (search for `gitjet`).

## Settings

| Setting | Default | |
| --- | --- | --- |
| `gitjet.updateMethod` | `merge` | How Update Project integrates incoming changes (`merge` / `rebase`). |
| `gitjet.protectedBranches` | `["main", "master"]` | Branches where force push is not allowed. |
| `gitjet.autoFetchMinutes` | `10` | Background fetch period; `0` disables it. |
| `gitjet.commit.issuePattern` | `[A-Z][A-Z0-9]+-\d+` | Finds the issue key in the branch name; empty disables the prefix. |
| `gitjet.commit.messageTemplate` | `{issue}: ` | Start of the commit message when an issue key is found. |
| `gitjet.commit.generate.model` | | Model for generated messages: part of its name, for example `claude`; empty uses the first available. |
| `gitjet.commit.generate.instructions` | | Extra instructions for generated messages, for example `Use Conventional Commits`. |
| `gitjet.followActiveEditor` | `false` | Switch the active repository to the one containing the active file. |
| `gitjet.conflicts.predict` | `true` | Mark branches that would conflict. |
| `gitjet.conflicts.baseBranch` | | Branch to check against; empty uses the default branch of `origin`. |
| `gitjet.forge.enabled` | `true` | Show merge requests and CI from GitLab or GitHub. |
| `gitjet.forge.hosts` | `{}` | Self-hosted servers without `gitlab` in the name: `{"git.company.com": "gitlab"}`. |
| `gitjet.log.pageSize` | `500` | Commits loaded per page. |

## Install

Search for **Jetik** in the Extensions view, or run:

```sh
code --install-extension malinatrash.jetik
```

It is in the [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=malinatrash.jetik) and in
[Open VSX](https://open-vsx.org/extension/malinatrash/jetik) for Cursor, Windsurf and VSCodium.
The `.vsix` files are in [Releases](https://github.com/malinatrash/jetik/releases).

Requires Git 2.31+ and VS Code 1.90+.

## Not there yet

- Shelf and changelists, partial (per-hunk) commits.
- File history and Annotate.
- A dedicated interactive rebase editor — "Interactively Rebase from Here" opens `git rebase -i` in the terminal.
- History edits across merge commits are refused rather than attempted.
- Git runs without a terminal: authentication must work through an SSH agent or a credential helper.
  If git needs a prompt, Jetik offers to rerun the command in the integrated terminal.

## Architecture

```
src/git        domain layer with no vscode imports: executor, parsers, graph layout, rebase todo builder, services
src/forge      GitLab and GitHub clients, no vscode imports either
src/protocol   typed RPC between the extension host and the webviews
src/host       VS Code layer: actions (one set of objects behind menus, popups and shortcuts), views, composition root
webview        Preact UI: log, commit and push
test           unit tests and integration tests against real temporary repositories
```

## Development

```sh
npm install
npm run watch      # then press F5 to launch the Extension Development Host
npm test
npm run package    # builds jetik-<version>.vsix
```

## License

[MIT](LICENSE)
