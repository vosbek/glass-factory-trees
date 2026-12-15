#!/usr/bin/env node
// Find the place to draw, or refuse it.
//
//   node find.mjs <place text...>
//
// Prints one line of JSON: {"verdict":"ok","label":…,"lat":…,"lon":…} or {"verdict":"refused","reason":…}.
// A text that looks like a street address or coordinates is refused before anything is sent. Otherwise the text goes
// to Nominatim (OpenStreetMap's geocoder) once, and a result that is a single building or house is refused too, so a
// home is never drawn even when the typed text did not look like an address.

import { pathToFileURL } from 'node:url';

export const ADDRESS_REFUSAL = 'Pocket City draws places, not homes. Try a neighbourhood, a landmark or a town.';
export const TIMEOUT_REFUSAL = 'The map service did not answer. Try again in a minute.';
export const NOT_FOUND_REFUSAL = 'No place called that on OpenStreetMap. Try a neighbourhood, a landmark or a town.';
export const EMPTY_REFUSAL = 'Name a place to draw: a neighbourhood, a landmark or a town.';

const NOMINATIM = 'https://nominatim.openstreetmap.org/search';
const USER_AGENT = 'glass-factory-demo';
const TIMEOUT_MS = 20_000;

// ---------------------------------------------------------------------------------------------------------------------
// The address detector.
//
// This is a copy. It mirrors `looksLikeAddress` in glass-factory's `packages/surface/src/privacy.ts`, the check the room
// runs on every command before it stores anything, and it must stay in step with it: the same street words, the same
// three rules, the same cases in the tests. The copy is here so the find stage refuses again even when the text
// reached it some other way than the room.
//
// A text looks like an address when it has:
//   1. a house number next to a street word, in either order, within one comma-separated part
//      ("12 Rua das Flores", "Rua das Flores 12", "221B Baker Street");
//   2. or two decimal coordinates in range ("41.1496, -8.6110");
//   3. or apt / flat / unit / suite with a number ("apt 4").
// ---------------------------------------------------------------------------------------------------------------------

/** Street words in English, Portuguese, Spanish, French, German and Italian, lower case, without a trailing dot. */
export const STREET_WORDS = Object.freeze([
  // English
  'street', 'st', 'road', 'rd', 'avenue', 'ave', 'av', 'lane', 'ln', 'drive', 'dr', 'boulevard', 'blvd', 'court', 'ct',
  'crescent', 'close', 'terrace', 'way', 'highway', 'hwy', 'parkway', 'place', 'pl', 'square', 'sq', 'row', 'mews',
  // Portuguese
  'rua', 'avenida', 'travessa', 'largo', 'praça', 'praca', 'estrada', 'alameda', 'beco', 'calçada', 'calcada',
  // Spanish
  'calle', 'avda', 'paseo', 'plaza', 'carrera', 'camino', 'ronda',
  // French
  'rue', 'chemin', 'impasse', 'allée', 'allee', 'quai', 'cours', 'bd',
  // German (also matched as the end of a compound: "Hauptstraße")
  'straße', 'strasse', 'str', 'gasse', 'platz', 'weg', 'damm', 'ring',
  // Italian
  'via', 'viale', 'piazza', 'piazzale', 'corso', 'vicolo', 'strada',
]);

/** German street words that end a compound street name ("Hauptstraße", "Lindenweg"). */
const STREET_SUFFIXES = Object.freeze(['straße', 'strasse', 'str', 'gasse', 'platz', 'weg', 'allee', 'damm']);

const STREET_SET = new Set(STREET_WORDS);
/** A house number: digits, an optional letter, an optional "/n" or "-n" part ("12", "221B", "12/3"). Not "5th". */
const HOUSE_NUMBER = /^#?\d{1,5}[a-z]?(?:[/-]\d{1,4}[a-z]?)?$/u;
/** How far apart, in words, a house number and a street word may be: "Rua das Flores 12" is 3. */
const NEAR = 3;
const COORDINATES = /(?<![\d.])(-?\d{1,3}\.\d+)\s*[,;\s]\s*(-?\d{1,3}\.\d+)(?![\d.])/u;
const UNIT = /(?<!\p{L})(?:apt|flat|unit|suite)\.?\s*#?\s*\d+/iu;

function isStreetWord(token) {
  if (STREET_SET.has(token)) return true;
  return STREET_SUFFIXES.some((s) => token.length > s.length + 2 && token.endsWith(s));
}

function words(part) {
  return part
    .toLowerCase()
    .split(/\s+/u)
    .map((w) => w.replace(/^[("'«“]+|[)"'»”.:]+$/gu, ''))
    .filter(Boolean);
}

function numberNextToStreet(part) {
  const ws = words(part);
  const numbers = [];
  const streets = [];
  ws.forEach((w, i) => {
    if (HOUSE_NUMBER.test(w)) numbers.push(i);
    else if (isStreetWord(w)) streets.push(i);
  });
  return numbers.some((n) => streets.some((s) => Math.abs(n - s) <= NEAR));
}

function coordinatesInRange(text) {
  const m = COORDINATES.exec(text);
  if (!m) return false;
  const lat = Number(m[1]);
  const lon = Number(m[2]);
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
}

/** True when the text looks like a street address or coordinates. Mirrors glass-factory's `looksLikeAddress`. */
export function looksLikeAddress(text) {
  const t = String(text ?? '');
  if (coordinatesInRange(t)) return true;
  if (UNIT.test(t)) return true;
  return t.split(/[,;\n]/u).some(numberNextToStreet);
}

// ---------------------------------------------------------------------------------------------------------------------
// The lookup.
// ---------------------------------------------------------------------------------------------------------------------

/** A single building, a house, or anything with a house number: never drawn. */
function isHome(result) {
  if (result.category === 'building' || result.type === 'building') return true;
  if (result.category === 'place' && result.type === 'house') return true;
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
  if (looksLikeAddress(place)) return { verdict: 'refused', reason: ADDRESS_REFUSAL };

  const url = new URL(NOMINATIM);
  url.searchParams.set('format', 'jsonv2');
  url.searchParams.set('limit', '1');
  url.searchParams.set('addressdetails', '1'); // so a house number shows up in `address`
  url.searchParams.set('q', place);

  let results;
  try {
    const signal = AbortSignal.timeout(timeoutMs);
    const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' }, signal });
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

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const answer = await findPlace(process.argv.slice(2).join(' '));
  process.stdout.write(JSON.stringify(answer) + '\n');
}
