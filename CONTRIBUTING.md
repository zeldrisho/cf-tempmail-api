# Contributing

Thanks for helping improve `cf-tempmail-api`. This guide covers local checks, commit conventions, and how to open a pull request that is easy to review.

## Before you start

- Read [docs/development.md](docs/development.md) for local setup and commands.
- Check existing issues and PRs to avoid duplicate work.
- Create a feature branch from `main`; do not commit directly to `main`.
- Run `vp check`, `vp test`, and `vp exec cf build` before opening a PR.
- Never invoke `wrangler` directly; use `vp exec cf ...`.

## Commits and PR titles

Use Conventional Commit prefixes for both commits and PR titles:

```text
<type>(<optional scope>): <subject>
```

Allowed types: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`.

- Describe the dominant change with the narrowest accurate type and scope.
- Use a lowercase, imperative subject without a trailing period.
- Add `!` only for a breaking change to an external contract (API, schema, configuration, storage, or CLI surface), and explain the impact in the PR body.
- Avoid vague subjects such as `update`, `cleanup`, `misc`, `fix stuff`, or `address feedback`.

Examples:

```text
feat: add wait parameter to latest message endpoint
fix: reject invalid limit values
docs: document Email Routing catch-all setup
ci: pin GitHub Actions to commit SHAs
```

## Writing pull requests

Write the PR description as a concise note for reviewers, not a changelog, template, validation log, or file-by-file summary.

### Review the whole change

Before opening or updating a PR, inspect the full branch diff rather than only the latest commit:

```sh
git branch --show-current
git status --porcelain
git log <base>..HEAD --oneline
git diff <base>...HEAD
```

If you are updating an existing PR, use its base branch; otherwise use the repository default branch. When follow-up commits change the scope, rewrite the description around the current diff instead of narrating review history.

### What to include

- Start with the concrete behavior or user-facing effect that changed.
- Explain motivation, tradeoffs, migration needs, or review focus only when they are not obvious.
- Use the smallest structure that makes the change easy to review.
- For small changes, one paragraph without headings is enough.
- For breaking changes, describe the affected API, schema, config, payload, storage, or CLI surface and include a before/after example when helpful.
- Use a short diagram or rollout note only when it reduces the effort needed to understand the change.

### What to avoid

- Do not add default `Summary`, `Changes`, or `Test Plan` sections.
- Do not paste commands, CI logs, validation output, commit logs, placeholders, or exhaustive file lists. Mention validation only when it affects risk or explains regression coverage.
- Do not include secrets, customer data, emails, support ticket contents, or other PII.
- Use issue references only when verified from branches, commits, discussion, or tracker output. `Fixes <issue>` closes; `Refs <issue>` only links.

## Creating and updating PRs

Create pull requests as drafts. Write the body to a temporary Markdown file, then run:

```sh
gh pr create --draft --title '<type>(<scope>): <subject>' --body-file /tmp/pr-body.md
```

Update an existing PR with:

```sh
gh api -X PATCH repos/{owner}/{repo}/pulls/<number> \
  -f title='<type>(<scope>): <subject>' \
  -F body=@/tmp/pr-body.md
```

Update the title and body when follow-up commits materially change scope, approach, breaking behavior, risk, or migration needs. Typo-only, formatting-only, and rename-only follow-ups usually do not need a rewrite.

## Example PR descriptions

Small change:

```markdown
The latest-message endpoint now waits up to 25 seconds for a new email when
`?wait=` is supplied, returning 404 if none arrives before the deadline. The
existing immediate response behavior is unchanged when `wait` is omitted or
zero.
```

Breaking change:

````markdown
The inbox listing response now returns `{ address, count, messages }` instead
of a bare message array. Consumers that read the top-level array must read
`messages`; `count` reflects the number of messages after the `limit` is
applied.

Before:

```json
[{ "id": "..." }]
```

After:

```json
{ "address": "test@example.com", "count": 1, "messages": [{ "id": "..." }] }
```
````
