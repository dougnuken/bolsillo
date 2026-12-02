import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { APP_VERSION, BUILD } from '../js/version.js';

test('BUILD coincide con CACHE de sw.js y con los ?v= de index.html', () => {
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  assert.equal(sw.match(/CACHE = 'olbo-shell-v(\d+)'/)[1], String(BUILD));
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  for (const m of html.matchAll(/\?v=(\d+)/g)) assert.equal(m[1], String(BUILD));
});

test('APP_VERSION es semver', () => assert.match(APP_VERSION, /^\d+\.\d+\.\d+$/));
