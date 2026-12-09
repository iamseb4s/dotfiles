# Run git from inside the repository

When working in a repository, `cd` into it (or into its worktree) first and
then run plain `git <subcommand>` (e.g. `git diff`, `git status`, `git log`).

Avoid `git -C <dir>`, `git --git-dir`, and `git --work-tree`: they bypass the
read-only command allowlist, so every invocation triggers a permission prompt.
Only use remote-directory flags when explicitly asked to.
