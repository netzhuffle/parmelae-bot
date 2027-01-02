# Ask for an external service

Parmelae can look up information, read pages, generate pictures and relay Minecraft results. The available actions depend on the active identity.

## Sub-features

- `service-search` Find information by query.
- `service-page` Read a page or answer a question about it.
- `service-image` Generate and discuss a picture.
- `service-server` Control the Minecraft server.
- `service-access` Check identity restrictions.

## How to get to it (user POV)

- Mention Parmelae with a search query, a URL to summarize or a question about a page.
- Request a drawing or a Minecraft operation as Schi Parmelä. Switch to Emulator to check its available actions.

## Driving it with Bun

Preconditions:

- Use the [baseline chats](README.md) and Schi Parmelä. The journeys script search, page, image and server responses. No live credentials or server access are needed.

- **service-search.** Ask `@TestBot When is the race?` and try an empty search result. Run `bun test scripts/verification/web.test.ts`. Check the encoded query `Aare & Bern`, parsed results and next model turn. Empty results produce no invented matches.
- **service-page.** Ask for a URL summary, ask a specific question about a page and try a rejected page. Run `bun test scripts/verification/web.test.ts`. A summary uses visible text directly. The question uses embeddings. Rejection skips both summarization and embeddings.
- **service-image.** Request a drawing, ask about it later and try a rejected image request. Run `bun test scripts/verification/images.test.ts`. Match the expanded prompt and Flare request to the decoded upload and caption in the requesting chat. Inspect the stored photo, its later model context and the Requester's recorded spend. A rejection produces a failure reply and no photo.
- **service-server.** Ask for status, start, a failed stop and a successful stop. Run `bun test scripts/verification/minecraft.test.ts`. Check the recorded action and world, stored tool output and targeted answer for each request. For the failed stop, history and the model receive `Error: busy`. Telegram says `The server could not stop`. Unexpected commands fail verification.
- **service-access.** Switch to Emulator and ask `@TestBot which identity and model?`. Run `bun test scripts/verification/conversation.test.ts`. Inspect the tools offered on that turn. Search and browsing remain available. The model receives neither image generation nor Minecraft tools.

## Gotchas

Plan provider replies and commands in order. The image fixture returns a synthetic base64 PNG with a token receipt. Minecraft records the intended command without executing it. An unexpected request fails even if a tool catches the error.
