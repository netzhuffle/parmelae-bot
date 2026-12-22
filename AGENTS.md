# Repository guidance

- **Commit announcements:** End internal-only commit messages with a blank line followed by `no_announcement`; otherwise the bot announces the commit in Telegram on its next restart.
- **Deployment or database recovery:** Follow the corresponding [operations guide](README.md#operations).

## Agent skills

### Issue tracker

Use GitHub Issues and triage external PRs as described in [the tracker guide](docs/agents/issue-tracker.md). Write PR and MR descriptions with the `pr` skill.

### Triage labels

Use the [GitHub label mapping](docs/agents/triage-labels.md) for issues and external PRs.

### Domain docs

This project uses a single context. Before exploration, implementation and review, read [the domain guide](docs/agents/domain.md), the glossary and relevant ADRs when present.
