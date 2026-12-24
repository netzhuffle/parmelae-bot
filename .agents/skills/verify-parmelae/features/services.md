# Ask for an external service

## Sub-features

Search, page browsing, image generation and Minecraft status, start and stop.

## How to get to it (user POV)

Mention Parmelae with a search question, a URL to summarize or a question about the page. Ask for a drawing or request a Minecraft server action as Schi Parmelä. Emulator can search and browse but lacks image and Minecraft tools.

## Driving it with Bun

```sh
bun test scripts/verification/{web,images,minecraft}.test.ts
```

Check the encoded query and requested page. Compare a direct summary with a question that needs embeddings. Inspect the expanded image prompt and provider request, then match the photo to its chat and later context. Check the exact Minecraft argument vector and the tool result after success and failure.

## Gotchas

Provider replies and commands must be planned in order. A rejected provider must not invent a photo. The image fixture delivers a synthetic URL. Minecraft records the intended command without executing it. An unexpected request fails even if a tool catches the error.
