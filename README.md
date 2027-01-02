# Parmelä Bot

> “The most helpful bot you’ve ever seen on Telegram.”

A personal Telegram bot for AI conversations and tool calling. It uses Bun, TypeScript, LangChain/LangGraph, Telegraf, and Prisma with SQLite.

## Local development

Use the Bun version in [.bun-version](.bun-version). Prisma code generation also requires Node.js.

```fish
bun install --frozen-lockfile
cp .env.example .env
bunx prisma generate
```

Fill in `.env` using [.env.example](.env.example). [src/Config.ts](src/Config.ts) defines required values.

```fish
bun run migrate
bun run run-dev
```

## Validation

Run `bun run checks:fast` while editing for incremental type checking and type-aware linting of changed files. Run `bun run checks` before pushing. It checks source and Prisma formatting, types, lint rules, tests, and offline bot behavior without rewriting source files.

| Command                | Purpose                                                                                      |
| ---------------------- | -------------------------------------------------------------------------------------------- |
| `bun run format`       | Format the project and Prisma schema.                                                        |
| `bun run format:check` | Report formatting differences.                                                               |
| `bun run typecheck`    | Check the full TypeScript project.                                                           |
| `bun run lint:check`   | Run Bun's type-aware linter on `src`, `scripts`, and `prisma.config.ts`.                     |
| `bun run test`         | Run module-isolated tests and both offline bot checks.                                       |
| `bun run smoke:native` | Compile for this machine and test migrations, backups, and startup in a temporary directory. |

Pull requests run the full checks, build the Linux x64 executable, and verify its embedded Bun version. Only pushes and manual runs on `main` can deploy.

### Check OpenAI access

Set `OPENAI_API_KEY` and run `bun run check:openai` to look up the bot's image model on OpenAI. This optional command needs no Telegram credentials or database. It runs separately from `bun run checks` and CI.

Exit code 0 means OpenAI accepted the key and returned the expected model ID. The command exits with code 1 if the key is missing or the lookup fails. It sends no generation request, so it cannot verify image generation permissions, quota, or output.

## Dependencies

Run `bun run deps:versions` for all direct and development dependencies, or pass package names such as `bun run deps:versions @sentry/node prisma`. This reads public npm metadata without updating the lockfile.

- **Latest** is the npm `latest` tag.
- **Eligible** is the highest stable version allowed by the release age and exact exceptions in `bunfig.toml`, across all majors.
- **In range** also respects the version range in `package.json`. A value of `none` means no qualifying version was found.

[Release-age policy](docs/dependency-policy.md): urgent-update exceptions. [Validation benchmarks](docs/validation-benchmarks.md): rationale for the checker split.

## Architecture

Reply strategies choose the [conversation endpoint](GLOSSARY.md). A bare mention or `/comment@Bot` uses the quoted message. The triggering message determines who receives the reply and whose identity tools use.

[`GeneratedReplyDelivery`](src/GeneratedReplyDelivery.ts) starts typing and drafts, calls [`ReplyGenerator`](src/MessageGenerators/ReplyGenerator.ts), and links separate tool announcements to the final reply.

Tools extend the agent with search, images, scheduling, and other integrations.

[Web-search research](docs/openai-web-search-research.md): dated migration investigation, not an implementation contract.

## Operations

- [Deployment](docs/deployment.md): server prerequisites, release activation, and service commands.
- [Backup and restore](docs/backup-restore-procedures.md): backup verification and database recovery.
