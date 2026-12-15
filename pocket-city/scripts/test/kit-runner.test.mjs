// Checks on runners/kit.yaml's setup commands, read as text (this repo has no YAML parser; the runtime's check-tree
// validates the file itself). Each setup command is one single-quoted YAML scalar on its own `  - '…'` line.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const yaml = readFileSync(new URL('../../runners/kit.yaml', import.meta.url), 'utf8');
const commands = yaml
  .split('\n')
  .filter((l) => l.startsWith("  - '"))
  .map((l) => l.slice(5, -1).replaceAll("''", "'"));

const PIN = 'de9665b98d108c536b262c2f6ddd8e1bb2e41f82db99e25c6f0fe3280d9ecc59';
const CHANGED = 'pocket-city kit changed upstream: update the pin in runners/kit.yaml after reviewing it';

const index = (re) => {
  const i = commands.findIndex((c) => re.test(c));
  assert.notEqual(i, -1, `no setup command matches ${re}`);
  return i;
};

test('the kit download and its hash check are separate commands, each with its own failure message', () => {
  const download = commands[index(/curl .*pocket-city\.tar\.gz/)];
  assert.equal(download, 'curl -fsSL -o /tmp/kit.tgz https://april-zhu.com/pocketcity/skill/pocket-city.tar.gz || { echo "pocket-city kit download failed"; exit 1; }');
  assert.ok(!download.includes('changed upstream'), 'a download failure must not say the kit changed');
  const hash = commands[index(/sha256sum -c/)];
  assert.equal(hash, `echo "${PIN}  /tmp/kit.tgz" | sha256sum -c - || { echo "${CHANGED}"; exit 1; }`);
  assert.ok(index(/^curl /) < index(/sha256sum -c/), 'download before the hash check');
});

test('the kit is extracted root-owned, after the hash check', () => {
  const extract = commands[index(/tar xzf \/tmp\/kit\.tgz/)];
  assert.match(extract, /--no-same-owner/);
  assert.match(extract, /--no-same-permissions/);
  assert.match(extract, /chmod -R a\+rX \/opt\/pocket-city/);
  assert.ok(index(/sha256sum -c/) < index(/tar xzf/), 'hash check before extraction');
});

test('Chromium runs without its own sandbox, through the Debian wrapper', () => {
  const i = index(/\/etc\/chromium\.d\/gf-sandbox/);
  assert.match(commands[i], /export CHROMIUM_FLAGS="\$CHROMIUM_FLAGS --no-sandbox --disable-dev-shm-usage"/);
  assert.ok(index(/apt-get install .*chromium/) < i, 'after chromium is installed');
});

test('the setup commands come in order: packages, Chromium flags, Python, download, hash, extract', () => {
  const order = [/apt-get install/, /chromium\.d\/gf-sandbox/, /python3 -m venv/, /^curl /, /sha256sum -c/, /tar xzf/].map(index);
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.equal(commands.length, 6);
});
