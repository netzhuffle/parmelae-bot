#!/usr/bin/env bun

import assert from 'node:assert/strict';

import * as cheerio from 'cheerio';

const PROMO_BOOSTERS = null;
const NO_RARITY = '';
const MIN_WIKITEXT_LENGTH = 500;

const POKEWIKI_BASE_URL = 'https://www.pokewiki.de';

const YAML_SPECIAL_CHARACTERS = [
  ':',
  '#',
  '@',
  '`',
  '|',
  '>',
  '[',
  ']',
  '{',
  '}',
  '&',
  '*',
  '!',
  '?',
  '%',
  "'",
  '"',
] as const;

const RARITY_MAP: Record<string, string> = {
  'C Pocket': '♢',
  'U Pocket': '♢♢',
  'R Pocket': '♢♢♢',
  'RR Pocket': '♢♢♢♢',
  'SA Pocket': '☆',
  'SSASR Pocket': '☆☆',
  Immersion: '☆☆☆',
  'S Pocket': '✸',
  'SSR Pocket': '✸✸',
  'UR Pocket': '♛',
} as const;

/**
 * Regex pattern for matching Setzeile templates.
 * Captures all fields, then we'll extract number, name, and find rarity (last field that matches known rarities)
 * Format: {{Setzeile|number|name|...|rarity}}
 * Handles variable number of fields (type, link, etc. may be present)
 */
const SETZEILE_REGEX = /\{\{Setzeile\|([^}]+)\}\}/g;

/**
 * Regex pattern for matching booster section headers.
 * Format: === BoosterName-Booster ===
 * Note: Booster names can contain hyphens (e.g., "Mega-Garados"),
 * so we match everything up to "-Booster" rather than stopping at the first hyphen.
 */
const BOOSTER_HEADER_REGEX = /=== (.+?)-Booster ===/g;

const SETRATE_ZEILE_REGEX = /\{\{Setrate\/Zeile\|(\d+)\|/g;

const SETNAME_REGEX = /\{\{Setname\|([^}]+)\}\}/;

const PAGE_TITLE_REGEX = /^=\s*([^=]+?)\s*=/m;

export interface CardEntry {
  number: number;
  name: string;
  rarity: string;
  boosters: string[];
  isSixPackOnly?: boolean;
  godPackBooster?: string;
}

export interface ParsedSet {
  setId: string;
  name: string;
  boosters: string[] | null;
  cards: CardEntry[];
}

function validatePokewikiUrl(url: string): void {
  try {
    const urlObj = new URL(url);
    if (urlObj.origin !== POKEWIKI_BASE_URL) {
      throw new Error(`URL must be from ${POKEWIKI_BASE_URL}, got: ${urlObj.origin}`);
    }
  } catch (error) {
    if (error instanceof TypeError) {
      throw new Error(`Invalid URL format: ${url}`, { cause: error });
    }
    throw error;
  }
}

function buildEditUrl(url: string): string {
  const urlObj = new URL(url);
  const pageName = urlObj.pathname.slice(1);
  return `${POKEWIKI_BASE_URL}/index.php?title=${encodeURIComponent(pageName)}&action=edit`;
}

/**
 * Fetches the edit source wikitext from a Pokewiki page.
 *
 * @param url - The Pokewiki page URL
 * @returns The raw wikitext content
 * @throws {Error} If the URL is invalid, edit source cannot be fetched, or content is invalid
 */
export async function fetchWikitext(url: string): Promise<string> {
  validatePokewikiUrl(url);
  const editUrl = buildEditUrl(url);

  const response = await fetch(editUrl);
  if (!response.ok) {
    throw new Error(`Failed to fetch edit source: ${response.status} ${response.statusText}`);
  }

  const html = await response.text();
  const $ = cheerio.load(html);
  const textarea = $('#wpTextbox1').val();

  if (typeof textarea !== 'string') {
    throw new Error('Edit source page did not contain expected textarea element (#wpTextbox1).');
  }

  if (textarea.length < MIN_WIKITEXT_LENGTH) {
    throw new Error(
      `Edit source content is too short (${textarea.length} characters, expected at least ${MIN_WIKITEXT_LENGTH}).`,
    );
  }

  return textarea;
}

/**
 * Extract all matches of a regex into an array of capture groups.
 *
 * @param text - The text to search
 * @param regex - The regex pattern to match (must have global flag)
 * @returns Array of capture group arrays
 */
export function matchAll(text: string, regex: RegExp): string[][] {
  const out: string[][] = [];
  let match: RegExpExecArray | null;

  regex.lastIndex = 0;

  while ((match = regex.exec(text)) !== null) {
    out.push(match.slice(1));
  }

  return out;
}

function extractBoosterHeaders(source: string): string[] {
  const boosterHeaders: string[] = [];
  let headerMatch: RegExpExecArray | null;

  BOOSTER_HEADER_REGEX.lastIndex = 0;
  while ((headerMatch = BOOSTER_HEADER_REGEX.exec(source)) !== null) {
    const headerName = headerMatch[1];
    if (headerName) {
      boosterHeaders.push(headerName.trim());
    }
  }

  return boosterHeaders;
}

function extractBoosterBlock(
  source: string,
  booster: string,
  allBoosters: string[],
): string | null {
  const boosterHeaderPattern = `=== ${booster}-Booster ===`;
  const otherBoosters = allBoosters.filter((b) => b !== booster);

  const escapedHeader = boosterHeaderPattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  let boosterBlockRegex: RegExp;
  if (otherBoosters.length > 0) {
    const nextBoosterPattern = otherBoosters
      .map((b) => `=== ${b}-Booster ===`)
      .map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('|');
    boosterBlockRegex = new RegExp(`${escapedHeader}([\\s\\S]*?)(?=${nextBoosterPattern}|$)`);
  } else {
    boosterBlockRegex = new RegExp(`${escapedHeader}([\\s\\S]*?)$`);
  }

  const boosterMatch = boosterBlockRegex.exec(source);
  return boosterMatch?.[1] ?? null;
}

function assignBoostersToCards(
  source: string,
  cards: Record<number, CardEntry>,
  boosterHeaders: string[],
): void {
  for (const booster of boosterHeaders) {
    const boosterBlock = extractBoosterBlock(source, booster, boosterHeaders);
    if (!boosterBlock) {
      throw new Error(`Booster section missing: ${booster}`);
    }

    const boosterEntries = matchAll(boosterBlock, SETRATE_ZEILE_REGEX);

    for (const [numStr] of boosterEntries) {
      const cardNumber = parseInt(numStr, 10);
      const card = cards[cardNumber];
      if (card) {
        card.boosters.push(booster);
      }
    }
  }
}

function extractSetName(source: string): string {
  const setNameMatch = SETNAME_REGEX.exec(source);
  if (setNameMatch) {
    const nameValue = setNameMatch[1];
    if (nameValue) {
      return nameValue.trim();
    }
  }

  const pageTitleMatch = PAGE_TITLE_REGEX.exec(source);
  if (pageTitleMatch) {
    const titleValue = pageTitleMatch[1];
    if (titleValue) {
      const trimmed = titleValue.trim();
      const cleaned = trimmed.replace(/\s*\(TCG\s+Pocket\)\s*$/i, '').trim();
      return cleaned || trimmed;
    }
  }

  const skipHeadings = new Set([
    'Kartenliste',
    'Erscheinungsraten',
    'Boosterpacks',
    'In anderen Sprachen',
    'Inhaltsverzeichnis',
  ]);
  const allHeadings = source.matchAll(/^==\s*([^=]+?)\s*==/gm);

  for (const headingMatch of allHeadings) {
    const heading = headingMatch[1]?.trim();
    if (heading && !skipHeadings.has(heading)) {
      return heading;
    }
  }

  return 'Unknown Set';
}

/**
 * Escapes special YAML characters in a string.
 *
 * @param str - The string to escape
 * @returns The escaped string
 */
export function escapeYamlString(str: string): string {
  if (YAML_SPECIAL_CHARACTERS.some((character) => str.includes(character)) || str.includes('\n')) {
    return `"${str.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  }
  return str;
}

/**
 * Formats parsed set data as YAML matching the project structure.
 *
 * @param setId - The set ID (e.g., "A1", "B1")
 * @param setName - The set name
 * @param boosters - Array of booster names
 * @param cards - Array of card entries
 * @returns The formatted YAML string
 */
export function formatYaml(
  setId: string,
  setName: string,
  boosters: string[] | null,
  cards: CardEntry[],
): string {
  const lines: string[] = [`${setId}:`];

  lines.push(`  name: ${escapeYamlString(setName)}`);

  const multipleBoosters = boosters !== PROMO_BOOSTERS && boosters.length > 1;
  if (boosters === PROMO_BOOSTERS) {
    lines.push('  boosters: ~');
  } else if (multipleBoosters) {
    lines.push('  boosters:');
    for (const booster of boosters) {
      lines.push(`    - ${escapeYamlString(booster)}`);
    }
  }

  lines.push('  cards:');
  for (const card of cards) {
    lines.push(`    ${card.number}:`);
    lines.push(`      name: ${escapeYamlString(card.name)}`);
    if (card.rarity) {
      lines.push(`      rarity: ${card.rarity}`);
    }

    if (multipleBoosters) {
      if (card.boosters.length === 1) {
        const booster = card.boosters[0];
        if (booster) {
          lines.push(`      boosters: ${escapeYamlString(booster)}`);
        }
      } else if (card.boosters.length > 1) {
        lines.push('      boosters:');
        for (const booster of card.boosters) {
          lines.push(`        - ${escapeYamlString(booster)}`);
        }
      }
    }

    if (card.isSixPackOnly === true) {
      lines.push('      isSixPackOnly: true');
    }

    if (card.rarity === '♛' && card.godPackBooster) {
      lines.push(`      godPackBooster: ${escapeYamlString(card.godPackBooster)}`);
    }
  }

  return lines.join('\n');
}

function extractSetInfoFromInfobox(source: string): {
  setId: string;
  setName: string;
} | null {
  if (!source.includes('{{Erweiterung Infobox')) {
    return null;
  }

  const nameRegex = /\|Name=([^\n|}]+)/;
  const nameMatch = nameRegex.exec(source);

  const kuerzelRegex = /\|kürzel=([^\n|}]+)/;
  const kuerzelMatch = kuerzelRegex.exec(source);

  if (nameMatch && kuerzelMatch) {
    const setName = nameMatch[1]?.trim();
    const setId = kuerzelMatch[1]?.trim();

    if (setName && setId) {
      return { setId, setName };
    }
  }

  return null;
}

function extractSetInfo(
  source: string,
  url: string,
): {
  setId: string;
  setName: string;
} {
  const infoboxInfo = extractSetInfoFromInfobox(source);
  if (infoboxInfo) {
    return infoboxInfo;
  }

  let setName = extractSetName(source);
  if (setName === 'Unknown Set') {
    const urlSetName = extractSetNameFromUrl(url);
    if (urlSetName) {
      setName = urlSetName;
    }
  }

  return {
    setId: 'NEW_SET',
    setName,
  };
}

function extractSetNameFromUrl(url: string): string | null {
  try {
    const urlObj = new URL(url);
    const pathname = urlObj.pathname;
    const urlRegex = /^\/(.+?)(?:_\(TCG[^)]*\))?$/;
    const match = urlRegex.exec(pathname);
    if (match) {
      const namePart = match[1];
      if (namePart) {
        return decodeURIComponent(namePart.replace(/_/g, ' '));
      }
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Parses a Pokewiki set page and extracts card data.
 *
 * @param url - The Pokewiki page URL
 * @returns Parsed set data
 * @throws {Error} If parsing fails or validation errors occur
 */
export async function parseSet(url: string): Promise<ParsedSet> {
  const source = await fetchWikitext(url);

  const { setId, setName } = extractSetInfo(source, url);
  const isPromoSet = setId.startsWith('PROMO-') || url.includes('PROMO-');

  const setLines = matchAll(source, SETZEILE_REGEX);

  assert(setLines.length > 0, 'No Setzeile entries found.');

  const cards: Record<number, CardEntry> = {};

  for (const match of setLines) {
    const allFields = match[0].split('|');

    const numStr = allFields[0];
    const number = parseInt(numStr, 10);

    const name = allFields[1]?.trim() ?? '';

    let rarity: string | undefined;
    for (let i = allFields.length - 1; i >= 2; i--) {
      const field = allFields[i]?.trim();
      if (field && RARITY_MAP[field] !== undefined) {
        rarity = field;
        break;
      }
    }

    if (!isPromoSet) {
      assert(rarity !== undefined, `Could not find rarity in Setzeile: ${match[0]}`);
    }

    const mappedRarity = rarity ? RARITY_MAP[rarity] : undefined;
    if (!isPromoSet) {
      assert(mappedRarity !== undefined, `Rarity mapping failed for: ${rarity}`);
    }

    const cardEntry: CardEntry = {
      number,
      name: name.trim(),
      rarity: mappedRarity ?? NO_RARITY,
      boosters: [],
    };
    assert(!Object.hasOwn(cards, number), `Duplicate card number: ${number}`);
    cards[number] = cardEntry;
  }

  const boosterHeaders = extractBoosterHeaders(source);
  const boosters = boosterHeaders.length || !isPromoSet ? boosterHeaders : PROMO_BOOSTERS;

  if (boosterHeaders.length > 0) {
    assignBoostersToCards(source, cards, boosterHeaders);

    for (const card of Object.values(cards)) {
      assert(card.boosters.length >= 1, `Card ${card.number} has no booster.`);
    }
  }

  const sortedCards = Object.values(cards).toSorted((a, b) => a.number - b.number);

  return {
    setId,
    name: setName,
    boosters,
    cards: sortedCards,
  };
}

async function main(): Promise<void> {
  const url = Bun.argv[2];

  if (!url) {
    console.error('Usage: bun scripts/pokewiki-scraper.ts <URL>');
    console.error(
      'Example: bun scripts/pokewiki-scraper.ts https://www.pokewiki.de/Mega-Aufstieg_(TCG_Pocket)',
    );
    process.exit(1);
  }

  try {
    const parsedSet = await parseSet(url);
    const yaml = formatYaml(parsedSet.setId, parsedSet.name, parsedSet.boosters, parsedSet.cards);
    console.log(yaml);
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    console.error('ERROR:', errorMessage);
    process.exit(1);
  }
}

if (import.meta.url === `file://${Bun.argv[1]}`) {
  void main();
}
