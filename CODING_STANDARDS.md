# Coding standards

Repository-specific standards for the Standards axis of `/code-review`. Untouched legacy violations are migration debt.

## Application boundaries

- Services own business logic. Repositories own persistence CRUD, queries, and mapping.
- Dependencies typed as interfaces remain narrow. When Inversify resolves such a dependency, supply an explicit runtime token such as `@inject(Config)` without widening the parameter type to the concrete class.

## Code organization

- Name service files `*Service.ts` and tool files `*Tool.ts` where those suffixes describe the exported role.
- Keep service-owned types in the service file.

## Tests and diagnostics

- Prefer simple fakes to mocks at external boundaries.
- Every handwritten lint suppression states why the suppressed behavior is required.

## LangChain tools

- Obtain tool dependencies through `ToolContext` and `getToolContext(config)`.
- Return readable tool results for recoverable user or domain failures. Let unexpected technical failures throw into the normal error-handling path.

## User-facing copy

- Use typographical apostrophes and quotation marks in user-facing text.

## Tool composition

Match tool lifetime to the state it captures. Share global tools across identities only when independent of the current message. Keep identity tools reusable and free of invocation state. Build tools that capture chat, sender or message context per request.

## Tool-call history

Require a complete, chronological call and response sequence across graph iterations. Propagate storage and final linkage failures through the visible error path.
