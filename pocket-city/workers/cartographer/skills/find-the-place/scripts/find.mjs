#!/usr/bin/env node
// Find the place to draw, or refuse it.
//
//   node find.mjs --place-file <path>
//
// The place text is read from the file (the find skill writes it there with a quoted heredoc), so it never stands in a
// shell argument where `$(…)` or backticks would run. `node find.mjs <place text...>` still works for a person's own
// shell, but the skill never uses it.
//
// Prints one line of JSON: {"verdict":"ok","label":…,"lat":…,"lon":…} or {"verdict":"refused","reason":…}.
// A text that looks like a street address or coordinates is refused before anything is sent. Otherwise the text goes
// to Nominatim (OpenStreetMap's geocoder) once, and a result that is a single building or house is refused too, so a
// home is never drawn even when the typed text did not look like an address.

import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const ADDRESS_REFUSAL = 'Pocket City draws places, not homes. Try a neighbourhood, a landmark or a town.';
export const TIMEOUT_REFUSAL = 'The map service did not answer. Try again in a minute.';
export const RATE_LIMIT_REFUSAL = 'The map service refused or rate-limited the lookup; try again in a minute.';
export const NOT_FOUND_REFUSAL = 'No place called that on OpenStreetMap. Try a neighbourhood, a landmark or a town.';
export const EMPTY_REFUSAL = 'Name a place to draw: a neighbourhood, a landmark or a town.';
/** A place is one line (ruling FW-3, as the room refuses): a line of its own could end the skill's heredoc. */
export const MULTILINE_REFUSAL = 'Put the place on one line.';

const NOMINATIM = 'https://nominatim.openstreetmap.org/search';
const USER_AGENT = 'glass-factory-demo';
const TIMEOUT_MS = 20_000;

// ---------------------------------------------------------------------------------------------------------------------
// The address detector.
//
// This is a copy. It mirrors `looksLikeAddress` in glass-factory's `packages/surface/src/privacy.ts` (as of commit
// 7bf1070), the check the room runs on every command before it stores anything, and it must stay in step with it: the
// same folding, the same street words and endings, the same distances, the same three rules, the same linear-time
// checks (GAP_MAX, trimMarks) and the same test cases (plan 5 ruling PF-1). The copy is here so the find stage refuses
// again even when the text reached it some other way than the room. Change both together. No regex here has nested or
// adjacent quantifiers over the same characters.
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Words that name a street, folded as `looksLikeAddress` folds (lower case, accents dropped, `ß` as `ss`): English,
 * Portuguese, Spanish, French, German and Italian, with their common short forms. `route` is left out on purpose:
 * "Route 66 diner" is a place.
 */
export const STREET_WORDS = Object.freeze([
  // English
  'street', 'st', 'road', 'rd', 'avenue', 'ave', 'av', 'lane', 'ln', 'drive', 'dr', 'boulevard', 'blvd', 'way', 'close',
  'court', 'ct', 'crescent', 'cres', 'terrace', 'place', 'pl', 'square', 'sq', 'row', 'mews', 'gardens', 'grove',
  'parkway', 'pkwy', 'highway', 'hwy', 'alley', 'circle', 'cir', 'wharf',
  // Portuguese
  'rua', 'avenida', 'avda', 'travessa', 'largo', 'praca', 'praceta', 'alameda', 'estrada', 'beco', 'calcada', 'rodovia',
  'viela', 'ladeira',
  // Spanish
  'calle', 'paseo', 'plaza', 'camino', 'carretera', 'ronda', 'travesia', 'glorieta', 'pasaje', 'callejon',
  // French
  'rue', 'bd', 'chemin', 'allee', 'impasse', 'quai', 'cours', 'passage', 'ruelle',
  // German (a street is often one word ending in one of these: see STREET_ENDINGS)
  'strasse', 'str', 'gasse', 'weg', 'platz', 'damm', 'ufer', 'chaussee',
  // Italian
  'via', 'viale', 'piazza', 'piazzale', 'corso', 'vicolo', 'strada', 'lungomare', 'contrada',
]);
/** Endings of a German street written as one word: Hauptstrasse, Hauptstr, Lindenweg, Marktplatz, Karl-Marx-Allee. */
const STREET_ENDINGS = Object.freeze(['strasse', 'str', 'gasse', 'weg', 'platz', 'allee', 'damm']);
/** Words that, followed by a number, name a home inside a building. */
const UNIT_WORDS = Object.freeze(['apt', 'apartment', 'flat', 'unit', 'suite']);
/** A house number: `12`, `221b`, `12-14`, `12/3`. An ordinal (`5th`) is not one. */
const HOUSE_NUMBER = /^\d{1,5}[a-z]?(?:[/-]\d{1,5}[a-z]?)?$/;
/** At most this many words between a house number and its street word. */
const NEAR = 4;
/** A decimal degree with at least 3 places (about 100 m); a coarser one cannot point at a home. */
const DEGREE = /(?<![\d.])-?\d{1,3}\.\d{3,}(?![\d.])/g;
/** The longest gap between the two degrees of one pair; a longer one is not a pair, and is never matched. */
const GAP_MAX = 16;
/**
 * What may stand between two degrees of one pair, once its whitespace is removed: a degree sign, a hemisphere letter,
 * a comma or semicolon (folded). No quantifier is next to another over the same characters, so it runs in linear time.
 */
const BETWEEN_DEGREES = /^°?[nsew]?[,;]?[nsew]?$/;
/** Marks dropped from the start (`#`, `.`, `-`) and the end (`.`, `-`) of a word: `#12`, `St.`, `-8`. */
const LEAD_MARKS = '#.-';
const TRAIL_MARKS = '.-';

/** `w` without its leading and trailing marks, by index: a regex here (`[.-]+$`) is quadratic on a run of dots. */
function trimMarks(w) {
  let a = 0;
  let b = w.length;
  while (a < b && LEAD_MARKS.includes(w[a])) a++;
  while (b > a && TRAIL_MARKS.includes(w[b - 1])) b--;
  return w.slice(a, b);
}

/**
 * Does `text` look like a home: a street address or coordinates? True for any of:
 * - a house number and a street word (STREET_WORDS, STREET_ENDINGS) with at most NEAR words between, in either order
 *   ("12 Rua das Flores", "Rua das Flores 12", "Hauptstraße 12");
 * - two decimal degrees side by side, each of 3 places or more, in range as latitude and longitude in either order,
 *   with or without degree signs and hemisphere letters ("41.1496° N, 8.6110° W");
 * - `apt`, `flat`, `unit` or `suite` followed by a number.
 * Case and accents are ignored (NFKD, combining marks dropped, `ß` as `ss`). Linear in the length of `text`: every
 * regex here has a single quantifier per run of characters, and the gap between degrees is bounded (GAP_MAX).
 */
export function looksLikeAddress(text) {
  const folded = String(text ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/ß/g, 'ss');

  const degrees = [...folded.matchAll(DEGREE)];
  for (let k = 0; k + 1 < degrees.length; k++) {
    const a = degrees[k];
    const b = degrees[k + 1];
    const gap = folded.slice(a.index + a[0].length, b.index);
    if (gap.length > GAP_MAX || !BETWEEN_DEGREES.test(gap.replace(/\s+/g, ''))) continue;
    const x = Math.abs(Number(a[0]));
    const y = Math.abs(Number(b[0]));
    if ((x <= 90 && y <= 180) || (x <= 180 && y <= 90)) return true;
  }

  const words = folded
    .split(/[^\p{L}\p{N}./#-]+/u)
    .map(trimMarks)
    .filter((w) => w !== '');
  const isStreet = (w) => STREET_WORDS.includes(w) || STREET_ENDINGS.some((e) => w.length >= e.length + 3 && w.endsWith(e));
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (UNIT_WORDS.includes(w) && HOUSE_NUMBER.test(words[i + 1] ?? '')) return true;
    if (!HOUSE_NUMBER.test(w)) continue;
    for (let j = Math.max(0, i - NEAR - 1); j <= Math.min(words.length - 1, i + NEAR + 1); j++) {
      if (j !== i && isStreet(words[j])) return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------------------------------------------------------------
// The lookup.
// ---------------------------------------------------------------------------------------------------------------------

/** `place=*` types that are one home: a house, a lone dwelling, a farm. */
const HOME_PLACE_TYPES = Object.freeze(['house', 'isolated_dwelling', 'farm']);
/** jsonv2 `addresstype` values that mean the result is one building. */
const HOME_ADDRESS_TYPES = Object.freeze(['building', 'house']);

/** A single building, a house, a lone dwelling or farm, or anything with a house number: never drawn. */
function isHome(result) {
  if (result.category === 'building' || result.type === 'building') return true;
  if (result.category === 'place' && HOME_PLACE_TYPES.includes(result.type)) return true;
  if (HOME_ADDRESS_TYPES.includes(result.addresstype)) return true;
  return Boolean(result.address && result.address.house_number);
}

function labelOf(result, text) {
  const name = String(result.display_name ?? '').trim();
  if (!name) return text;
  return name.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 3).join(', ');
}

/**
 * Finds the place, or refuses it.
 * @param {string} text what was asked for
 * @param {{ fetch?: typeof fetch, timeoutMs?: number }} [options]
 * @returns {Promise<{verdict:'ok',label:string,lat:number,lon:number}|{verdict:'refused',reason:string}>}
 */
export async function findPlace(text, { fetch = globalThis.fetch, timeoutMs = TIMEOUT_MS } = {}) {
  const place = String(text ?? '').trim();
  if (!place) return { verdict: 'refused', reason: EMPTY_REFUSAL };
  if (/[\r\n]/.test(place)) return { verdict: 'refused', reason: MULTILINE_REFUSAL };
  if (looksLikeAddress(place)) return { verdict: 'refused', reason: ADDRESS_REFUSAL };

  const url = new URL(NOMINATIM);
  url.searchParams.set('format', 'jsonv2');
  url.searchParams.set('limit', '1');
  url.searchParams.set('addressdetails', '1'); // so a house number shows up in `address`
  url.searchParams.set('accept-language', 'en'); // labels in English where OpenStreetMap has them
  url.searchParams.set('q', place);

  let results;
  try {
    const signal = AbortSignal.timeout(timeoutMs);
    const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' }, signal });
    // Nominatim answers a blocked or rate-limited client with 403 or 429: say so, it is not a service that is down.
    if (res.status === 403 || res.status === 429) return { verdict: 'refused', reason: RATE_LIMIT_REFUSAL };
    if (!res.ok) return { verdict: 'refused', reason: TIMEOUT_REFUSAL };
    results = await res.json();
  } catch {
    return { verdict: 'refused', reason: TIMEOUT_REFUSAL };
  }

  const result = Array.isArray(results) ? results[0] : undefined;
  if (!result) return { verdict: 'refused', reason: NOT_FOUND_REFUSAL };
  if (isHome(result)) return { verdict: 'refused', reason: ADDRESS_REFUSAL };

  const lat = Number(result.lat);
  const lon = Number(result.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return { verdict: 'refused', reason: NOT_FOUND_REFUSAL };
  return { verdict: 'ok', label: labelOf(result, place), lat, lon };
}

/**
 * The command line: `--place-file <path>` reads the place from that file (a missing path or an unreadable file is no
 * place, refused as empty); otherwise the arguments joined by spaces are the place.
 * @param {string[]} argv the arguments after the script's path
 * @param {{ fetch?: typeof fetch, timeoutMs?: number }} [options]
 */
export async function main(argv, options = {}) {
  if (argv[0] === '--place-file') {
    let text = '';
    try {
      text = argv[1] ? readFileSync(argv[1], 'utf8') : '';
    } catch {
      text = '';
    }
    return findPlace(text, options);
  }
  return findPlace(argv.join(' '), options);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const answer = await main(process.argv.slice(2));
  process.stdout.write(JSON.stringify(answer) + '\n');
}
