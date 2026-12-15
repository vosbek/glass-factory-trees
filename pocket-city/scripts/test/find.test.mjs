// Tests for the find-the-place script. fetch is stubbed: nothing here reaches the network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findPlace, looksLikeAddress, ADDRESS_REFUSAL, TIMEOUT_REFUSAL } from '../../workers/cartographer/skills/find-the-place/scripts/find.mjs';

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
