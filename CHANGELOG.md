# Changelog

## 0.1.7

- Branch and tag labels in the log look like IntelliJ's: at the right of the subject, one label icon per kind (HEAD, local, remote, tag) and one name, with long names shortened to `../last-part`. Hover for every ref of the commit.
- The Commit view has a context menu for files: Show Diff, Open File, Rollback, and for unversioned files Add to .gitignore and Delete (to the trash). `Delete` works from the keyboard.

## 0.1.6

- The description covers the features added in 0.1.4 and 0.1.5.
- Jetik is also published in Open VSX, for Cursor, Windsurf and VSCodium.

## 0.1.5

- Open File in a revision diff (title button, `⌘↓` / `F4`) goes to the same line of the file on disk.
- Branches that will conflict with the main branch, or with their own diverged upstream, are marked in the log and the status bar.
- Resolve Simple Conflicts: combines changes of neighbouring lines and of different words in a line, and stages the finished files.
- Merge requests and CI status from GitLab and GitHub in the log, with the logs of failed jobs in the editor.
- Branch and tag labels in the log shrink, down to an icon, instead of squeezing out the commit subject.
- Fix the log staying on "Loading…" when the first answer came before the view was drawn.

## 0.1.4

- Generate Commit Message: a language model available in VS Code describes the checked files in the style of recent commits.
- The Push dialog lists the remote commits that a force push would remove.

## 0.1.3

- File lists in the Commit view, the log and the Push dialog show icons from the active file icon theme.
- Fix the graph drawing the main line as a fork of a feature branch whose tip is newer.

## 0.1.2

- Renamed to Jetik. Command and setting ids keep the `gitjet.` prefix.
- New single-tone icons for the extension and the Git tool window.

## 0.1.1

- Fix a crash (`write EPIPE`) on Linux when git exits before reading its input.

## 0.1.0

First release.

- Git log tool window: branches tree, commit graph, commit details, filters by text, author and branch.
- Commit actions: cherry-pick, squash, edit message, fixup with local changes, drop, revert, reset, undo commit,
  checkout revision, compare with local, push up to here, new branch, new tag.
- Branch actions: checkout, rebase current onto, merge into current, checkout and rebase onto, compare,
  pull using rebase or merge, update, push, rename, delete.
- Commit tool window: per-file commit, amend, commit and push, rollback, issue key prefix, stash and unstash.
- Push dialog with outgoing commits preview, force with lease, rejected-push recovery, merge request link.
- Undo Last Git Operation, Smart Checkout, branch cleanup, background fetch.
- Conflict flow for stopped rebase, merge and cherry-pick.
- Multi-repository workspaces with a repository switcher.
- IntelliJ keymap.
