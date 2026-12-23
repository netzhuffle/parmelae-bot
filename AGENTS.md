# Repository guidance

- Before exploration, implementation or review, read the [domain guide](docs/agents/domain.md).
- Follow the [operations guides](README.md#operations) for deployment and database recovery.
- Follow the [GitHub tracker guide](docs/agents/issue-tracker.md) for issues and external PRs. Use the `pr` skill for PR and MR descriptions.
- In each new shell, run `export PATH="$HOME/.bun/bin:$PATH"` before Bun commands. The Codex setup script only sets PATH for its own process.

## Project commands

| Rule                                                                    | Enforcement                                                                                           |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Verify local builds with `bun run smoke:native`.                        | Local and release builds share compiler flags and the executable smoke test.                          |
| Compare dependency releases with `bun run deps:versions [package ...]`. | The report reads `bunfig.toml` and the declared ranges. Bun enforces release age during installation. |
