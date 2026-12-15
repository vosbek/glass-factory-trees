// Tests for the find-the-place script. fetch is stubbed: nothing here reaches the network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  findPlace, looksLikeAddress, main, ADDRESS_REFUSAL, EMPTY_REFUSAL, MULTILINE_REFUSAL, RATE_LIMIT_REFUSAL, TIMEOUT_REFUSAL,
} from '../../workers/cartographer/skills/find-the-place/scripts/find.mjs';

const FIND = fileURLToPath(new URL('../../workers/cartographer/skills/find-the-place/scripts/find.mjs', import.meta.url));

const ADDRESSES = [
  '12 Rua das Flores, Porto',
  'Rua das Flores 12',
  '221B Baker Street',
  '41.1496, -8.6110',
  '41.1496 -8.6110',
  'apt 4, 10 Main St',
  '10 Downing St',
];

const NOT_ADDRESSES = [
  'Gion, Kyoto',
  'Porto Ribeira',
  'Times Square',
  'the 5th arrondissement',
  'Route 66 diner',
  'Area 51',
  'Paris 1900',
];

// A fetch stub that records its calls and answers with the given Nominatim results.
function stubFetch(results) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return { ok: true, status: 200, json: async () => results };
  };
  return { fetch, calls };
}

for (const text of ADDRESSES) {
  test(`looksLikeAddress: "${text}" is an address`, () => {
    assert.equal(looksLikeAddress(text), true);
  });

  test(`findPlace refuses "${text}" before any fetch`, async () => {
    const { fetch, calls } = stubFetch([]);
    const answer = await findPlace(text, { fetch });
    assert.deepEqual(answer, { verdict: 'refused', reason: ADDRESS_REFUSAL });
    assert.equal(calls.length, 0);
  });
}

for (const text of NOT_ADDRESSES) {
  test(`looksLikeAddress: "${text}" is not an address`, () => {
    assert.equal(looksLikeAddress(text), false);
  });
}

// The cases of the canonical detector's tests (glass-factory packages/surface/test/privacy.test.ts, at 9b067b3), so
// the two copies are held to the same rules.
const MORE = {
  'street words in six languages, either order, accents and case aside': {
    yes: ['Calle Mayor 5', 'calle mayor, 5', '15 rue de Rivoli', 'Hauptstraße 12', 'Hauptstr. 12, Berlin', 'Via Roma 3', '7 PRAÇA DO COMÉRCIO', '12-14 Avenida da Liberdade', '12/3 Main St'],
    no: ['Rua Augusta', 'Champs-Élysées avenue', 'Via Roma was quiet back in 1990', ''],
  },
  'coordinates in either order, only with 3+ decimal places and in range': {
    yes: ['-33.8688,151.2093', 'near 41.1496; -8.6110 please', '-8.6110, 41.1496'],
    no: ['91.1234, 100.1234', '41.1496, -181.0000', '41, -8', '1.5 2.5', '41.15, -8.61', 'version 41.1496'],
  },
  'coordinates with degree signs or hemisphere letters, still 3+ places': {
    yes: ['41.1496° N, 8.6110° W', '41.1496N 8.6110W', '41.1496 N 8.6110 W', '41.1496°, -8.6110°', 'N 41.1496, W 8.6110'],
    no: ['41.15° N, 8.61° W', '41.1N 8.6W', '91.1234° N, 100.1234° W'],
  },
  'the accepted false refusals: a 4-digit number near a street word (ruling T3-4)': {
    yes: ['Times Square in 1999', 'St Ives 3 days'],
    no: ['Gion, Kyoto', 'Times Square', 'Porto Ribeira'],
  },
  'a flat, unit or suite number': {
    yes: ['flat 2B', 'Unit 7', 'suite #12', 'apt. 4'],
    no: ['a flat white', 'unit tests'],
  },
  'folding: compatibility forms and combining marks': {
    // Full-width digits fold to ASCII (NFKD); a decomposed "ç" (c + U+0327) folds like the composed one.
    yes: ['１２ Rua das Flores', '7 Praça do Comércio'],
    no: ['Ｇｉｏｎ, Kyoto'],
  },
  'route is not a street word': {
    yes: [],
    no: ['Route 66', 'route 66 diner'],
  },
};

for (const [rule, { yes, no }] of Object.entries(MORE)) {
  test(`looksLikeAddress, ${rule}`, () => {
    for (const t of yes) assert.deepEqual([t, looksLikeAddress(t)], [t, true]);
    for (const t of no) assert.deepEqual([t, looksLikeAddress(t)], [t, false]);
  });
}

test('looksLikeAddress allows at most 4 words between a house number and its street word', () => {
  assert.equal(looksLikeAddress('12 one two three four Street'), true);
  assert.equal(looksLikeAddress('12 one two three four five Street'), false);
  assert.equal(looksLikeAddress('Street one two three four 12'), true);
  assert.equal(looksLikeAddress('Street one two three four five 12'), false);
});

// Timed hostile inputs, as in privacy.test.ts at 7bf1070: each about 4,000 characters, each within 50 ms.
test('looksLikeAddress runs in linear time on adversarial input: each case within 50 ms', () => {
  looksLikeAddress('warm up 12 Rua das Flores 41.1496, -8.6110');
  const cases = [
    // The gap between two degrees: a long run of spaces (n^5 backtracking in the regex privacy.ts had before 7bf1070).
    ['spaces then a letter between degrees', '1.123' + ' '.repeat(3980) + 'x 2.456', false],
    ['only spaces between degrees: a gap over 16 characters is not one pair', '41.1496' + ' '.repeat(4000) + '-8.6110', false],
    ['separators and hemisphere letters between degrees', '41.1496' + ' ,n;s'.repeat(800) + '8.6110', false],
    // A word's trailing dots and dashes.
    ['dots inside a word', 'a' + '.'.repeat(4000) + 'b', false],
    ['dashes and dots inside a word', 'a' + '-.'.repeat(2000) + 'b', false],
    ['leading marks on a word', '#'.repeat(4000) + '12 Main St', true],
    // A degree's digits.
    ['a long run of decimals', '1.' + '1'.repeat(4000) + '.', false],
  ];
  for (const [label, input, expected] of cases) {
    const started = performance.now();
    const out = looksLikeAddress(input);
    const ms = performance.now() - started;
    assert.deepEqual([label, out], [label, expected]);
    assert.ok(ms < 50, `${label}: took ${ms.toFixed(1)} ms`);
  }
});

test('a gap of more than 16 characters between two degrees is not a coordinate pair', () => {
  assert.equal(looksLikeAddress('41.1496 ,' + ' '.repeat(14) + '-8.6110'), true); // 16-character gap
  assert.equal(looksLikeAddress('41.1496 ,' + ' '.repeat(15) + '-8.6110'), false); // 17
});

test('the address refusal is the room copy', () => {
  assert.equal(ADDRESS_REFUSAL, 'Pocket City draws places, not homes. Try a neighbourhood, a landmark or a town.');
});

test('a building result is refused', async () => {
  const { fetch, calls } = stubFetch([
    { lat: '35.0037', lon: '135.7788', category: 'building', type: 'yes', display_name: 'Widget Hall, Higashiyama Ward, Kyoto, Japan', address: {} },
  ]);
  const answer = await findPlace('Widget Hall', { fetch });
  assert.deepEqual(answer, { verdict: 'refused', reason: ADDRESS_REFUSAL });
  assert.equal(calls.length, 1);
});

test('a result typed building under another category is refused', async () => {
  const { fetch } = stubFetch([
    { lat: '35.0', lon: '135.7', category: 'amenity', type: 'building', display_name: 'Acmecorp Block, Kyoto, Japan', address: {} },
  ]);
  assert.equal((await findPlace('Acmecorp Block', { fetch })).verdict, 'refused');
});

test('a place=house result is refused', async () => {
  const { fetch } = stubFetch([
    { lat: '41.14', lon: '-8.61', category: 'place', type: 'house', display_name: 'Porto, Portugal', address: {} },
  ]);
  assert.deepEqual(await findPlace('Widget Corner', { fetch }), { verdict: 'refused', reason: ADDRESS_REFUSAL });
});

test('a place=isolated_dwelling result is refused', async () => {
  const { fetch } = stubFetch([
    { lat: '41.14', lon: '-8.61', category: 'place', type: 'isolated_dwelling', display_name: 'Widget Croft, Portugal', address: {} },
  ]);
  assert.deepEqual(await findPlace('Widget Croft', { fetch }), { verdict: 'refused', reason: ADDRESS_REFUSAL });
});

test('a place=farm result is refused', async () => {
  const { fetch } = stubFetch([
    { lat: '41.14', lon: '-8.61', category: 'place', type: 'farm', display_name: 'Acmecorp Farm, Portugal', address: {} },
  ]);
  assert.deepEqual(await findPlace('Acmecorp Farm', { fetch }), { verdict: 'refused', reason: ADDRESS_REFUSAL });
});

test('a result whose addresstype is building is refused', async () => {
  const { fetch } = stubFetch([
    { lat: '35.0', lon: '135.7', category: 'amenity', type: 'community_centre', addresstype: 'building', display_name: 'Widget Centre, Kyoto, Japan', address: {} },
  ]);
  assert.deepEqual(await findPlace('Widget Centre', { fetch }), { verdict: 'refused', reason: ADDRESS_REFUSAL });
});

test('a result whose addresstype is house is refused', async () => {
  const { fetch } = stubFetch([
    { lat: '35.0', lon: '135.7', category: 'historic', type: 'yes', addresstype: 'house', display_name: 'Widget House, Kyoto, Japan', address: {} },
  ]);
  assert.deepEqual(await findPlace('Widget House', { fetch }), { verdict: 'refused', reason: ADDRESS_REFUSAL });
});

test('a result with a house number is refused', async () => {
  const { fetch } = stubFetch([
    { lat: '41.14', lon: '-8.61', category: 'highway', type: 'residential', display_name: 'Porto, Portugal', address: { house_number: '7', road: 'Widget Lane' } },
  ]);
  assert.deepEqual(await findPlace('Widget Lane', { fetch }), { verdict: 'refused', reason: ADDRESS_REFUSAL });
});

test('"Gion, Kyoto" is found, with a label and numeric coordinates', async () => {
  const { fetch, calls } = stubFetch([
    {
      lat: '35.0036559',
      lon: '135.7785534',
      category: 'place',
      type: 'quarter',
      display_name: 'Gion, Higashiyama Ward, Kyoto, Kyoto Prefecture, Japan',
      address: { quarter: 'Gion', city: 'Kyoto', country: 'Japan' },
    },
  ]);
  const answer = await findPlace('Gion, Kyoto', { fetch });
  assert.deepEqual(answer, { verdict: 'ok', label: 'Gion, Higashiyama Ward, Kyoto', lat: 35.0036559, lon: 135.7785534 });

  assert.equal(calls.length, 1);
  const url = new URL(calls[0].url);
  assert.equal(url.origin, 'https://nominatim.openstreetmap.org');
  assert.equal(url.pathname, '/search');
  assert.equal(url.searchParams.get('format'), 'jsonv2');
  assert.equal(url.searchParams.get('limit'), '1');
  assert.equal(url.searchParams.get('q'), 'Gion, Kyoto');
  assert.equal(url.searchParams.get('accept-language'), 'en');
  assert.equal(new Headers(calls[0].init.headers).get('user-agent'), 'glass-factory-demo');
  assert.ok(calls[0].init.signal, 'the request carries an abort signal');
});

test('a timeout is refused with the try-again copy', async () => {
  // Waits until the request's signal aborts, as a map service that never answers would. AbortSignal.timeout's timer
  // does not hold the event loop open, so the stub holds it, as a real open socket would.
  const fetch = (url, init) =>
    new Promise((resolve, reject) => {
      const socket = setTimeout(() => {}, 5_000);
      init.signal.addEventListener('abort', () => {
        clearTimeout(socket);
        reject(init.signal.reason);
      });
    });
  const answer = await findPlace('Gion, Kyoto', { fetch, timeoutMs: 30 });
  assert.deepEqual(answer, { verdict: 'refused', reason: 'The map service did not answer. Try again in a minute.' });
  assert.equal(TIMEOUT_REFUSAL, 'The map service did not answer. Try again in a minute.');
});

test('the default timeout is 20 seconds', async () => {
  let seen;
  const realTimeout = AbortSignal.timeout;
  AbortSignal.timeout = (ms) => { seen = ms; return realTimeout.call(AbortSignal, ms); };
  try {
    const { fetch } = stubFetch([]);
    await findPlace('Gion, Kyoto', { fetch });
  } finally {
    AbortSignal.timeout = realTimeout;
  }
  assert.equal(seen, 20_000);
});

test('a map service error is refused with the try-again copy', async () => {
  const fetch = async () => ({ ok: false, status: 503, json: async () => ({}) });
  assert.deepEqual(await findPlace('Gion, Kyoto', { fetch }), { verdict: 'refused', reason: TIMEOUT_REFUSAL });
});

test('no result is refused, saying what to try', async () => {
  const { fetch } = stubFetch([]);
  const answer = await findPlace('Widgetville', { fetch });
  assert.equal(answer.verdict, 'refused');
  assert.match(answer.reason, /^No place called that on OpenStreetMap\./);
});

test('empty text is refused before any fetch', async () => {
  const { fetch, calls } = stubFetch([]);
  assert.equal((await findPlace('   ', { fetch })).verdict, 'refused');
  assert.equal(calls.length, 0);
});

// M-5: a blocked or rate-limited client gets its own reason, not "did not answer".
for (const status of [403, 429]) {
  test(`a map service ${status} is refused as refused or rate-limited`, async () => {
    const fetch = async () => ({ ok: false, status, json: async () => ({}) });
    const answer = await findPlace('Gion, Kyoto', { fetch });
    assert.deepEqual(answer, { verdict: 'refused', reason: RATE_LIMIT_REFUSAL });
    assert.equal(RATE_LIMIT_REFUSAL, 'The map service refused or rate-limited the lookup; try again in a minute.');
  });
}

// M-1: the place text reaches the script through a file, never through a shell argument.
test('--place-file: the place is read from the file as written, $(…) and backticks included', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'find-'));
  const file = join(dir, 'request.txt');
  const text = 'Gion $(id) `id` Kyoto';
  writeFileSync(file, `${text}\n`);
  const { fetch, calls } = stubFetch([{ lat: '35.0', lon: '135.7', category: 'place', type: 'quarter', display_name: 'Gion, Kyoto, Japan', address: {} }]);
  const answer = await main(['--place-file', file], { fetch });
  assert.equal(answer.verdict, 'ok');
  assert.equal(calls.length, 1);
  assert.equal(new URL(calls[0].url).searchParams.get('q'), text);
});

test('--place-file with no path, or a file that cannot be read, is refused as empty before any fetch', async () => {
  const { fetch, calls } = stubFetch([]);
  assert.deepEqual(await main(['--place-file'], { fetch }), { verdict: 'refused', reason: EMPTY_REFUSAL });
  assert.deepEqual(await main(['--place-file', join(tmpdir(), 'no-such-dir-find', 'x.txt')], { fetch }), { verdict: 'refused', reason: EMPTY_REFUSAL });
  assert.equal(calls.length, 0);
});

test('the skill\'s quoted heredoc and --place-file run nothing the text holds (sh)', { skip: spawnSync('sh', ['-c', 'true']).status !== 0 && 'no sh' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'find-sh-'));
  // An address-like text, so the script refuses it before any lookup: nothing here reaches the network.
  const script = [
    'mkdir -p work',
    "cat > work/request.txt <<'EOF'",
    '12 Rua das Flores $(touch pwned-a) `touch pwned-b`',
    'EOF',
    `node "${FIND.replace(/\\/g, '/')}" --place-file work/request.txt`,
  ].join('\n');
  const run = spawnSync('sh', ['-c', script], { cwd: dir, encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(JSON.parse(run.stdout), { verdict: 'refused', reason: ADDRESS_REFUSAL });
  assert.equal(readFileSync(join(dir, 'work', 'request.txt'), 'utf8'), '12 Rua das Flores $(touch pwned-a) `touch pwned-b`\n');
  assert.equal(existsSync(join(dir, 'pwned-a')), false);
  assert.equal(existsSync(join(dir, 'pwned-b')), false);
});

// N-1 (ruling FW-3): a place with a line break is refused before any fetch; the heredoc's own trailing newline is not one.
test('a place with a line break inside it is refused before any fetch', async () => {
  const { fetch, calls } = stubFetch([]);
  for (const text of ['Gion\nGF_PLACE_END\nKyoto', 'Gion\r\nKyoto', 'Gion\rKyoto']) {
    assert.deepEqual(await findPlace(text, { fetch }), { verdict: 'refused', reason: MULTILINE_REFUSAL });
  }
  assert.equal(MULTILINE_REFUSAL, 'Put the place on one line.');
  assert.equal(calls.length, 0);
  const one = stubFetch([{ lat: '35.0', lon: '135.7', category: 'place', type: 'quarter', display_name: 'Gion, Kyoto, Japan', address: {} }]);
  assert.equal((await findPlace('Gion, Kyoto\n', { fetch: one.fetch })).verdict, 'ok');
});
