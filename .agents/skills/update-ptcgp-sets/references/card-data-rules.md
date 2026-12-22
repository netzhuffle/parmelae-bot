# Card-data rules

## Source hierarchy

- Use the PokéWiki set page passed to the scraper as the working source for the complete card list, numbering, rarities, and booster membership.
- Verify German card and set names against the German-language Pokémon TCG Pocket client or a primary capture supplied from it. When that evidence is unavailable or conflicts with PokéWiki, identify the affected names and leave verification explicitly unresolved.

## Authoritative representation

- Preserve official German card and set names exactly, including regional-form hyphenation.
- The intended card-name spelling uses a space before `ex`, not a hyphen. Existing data and validation still contain the older `-ex` spelling; surface that migration conflict rather than silently changing official input to match it.
