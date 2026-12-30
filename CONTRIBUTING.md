# Contributing

Check existing issues and PRs, then branch from `main`. See the [development guide](docs/development.md) for setup and run its [CI checks](docs/development.md#continuous-integration) before opening a PR.

## Commits and PR titles

Use Conventional Commits for both: `<type>: <subject>` or `<type>(<scope>): <subject>`. Choose the narrowest accurate type and optional scope, and write a lowercase, imperative subject without a trailing period. Good titles include `docs: clarify catch-all setup` and `fix: reject invalid inbox limits`. Add `!` only for a breaking change to an external contract, as in `feat(api)!: change inbox response shape`.

Allowed types: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`.

## Pull requests

- **Review the full branch diff.** Compare against the PR's actual base branch, or the repository's default branch for a new PR. Title the dominant change across the whole diff, not just the latest commit. Open new PRs as drafts.
- **Write a cover note for reviewers, not a changelog.** Lead with what changes for users or maintainers. Add motivation, risk, or review guidance only when useful. For small changes, one paragraph is enough; skip boilerplate headings, routine check output, and file lists.
- **Keep sensitive information out of PRs.** Never include secrets, customer data, or personal information in titles, descriptions, or examples.
- **Make breaking changes actionable.** Name the affected contract and explain what users need to change. Include a short before/after example if it helps.
- **Refresh the title and body when the diff changes materially.** Describe the PR as it stands, not the sequence of revisions.
