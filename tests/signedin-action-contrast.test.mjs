import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const surface = readFileSync(new URL('../components/signedin-surface.module.css', import.meta.url), 'utf8');
const globals = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');

function declarations(css, name) {
  return Array.from(css.matchAll(new RegExp(`--${name}\\s*:\\s*([^;{}]+)`, 'g')), match => match[1].trim());
}
function rgb(hex) {
  assert.match(hex, /^#[\da-f]{3}$|^#[\da-f]{6}$/i);
  const value = hex.length === 4 ? [...hex.slice(1)].map(x => x + x).join('') : hex.slice(1);
  return value.match(/../g).map(x => parseInt(x, 16) / 255);
}
function luminance(hex) {
  return rgb(hex).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)
    .reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
}
function contrast(left, right) {
  const l = luminance(left), r = luminance(right);
  return (Math.max(l, r) + .05) / (Math.min(l, r) + .05);
}

test('signed-in primary action fill and normal-size label satisfy 4.5:1 contrast', () => {
  function resolveToken(name) {
    const values = declarations(surface, name);
    assert.equal(values.length, 1, `expected one local ${name} declaration`);
    const alias = /^var\(--([\w-]+),\s*(#[\da-f]{3,6})\)$/i.exec(values[0]);
    assert.ok(alias, `local ${name} should reference the canonical brand token with a fallback`);
    const brand = declarations(globals, alias[1]);
    assert.equal(brand.length, 1, `expected one canonical ${alias[1]} declaration`);
    return { brand: brand[0], fallback: alias[2] };
  }
  const fill = resolveToken('app-saffron');
  const label = resolveToken('app-on-saffron');
  for (const mode of ['brand', 'fallback']) {
    assert.ok(contrast(fill[mode], label[mode]) >= 4.5,
      `${mode}: ${label[mode]} on ${fill[mode]} fails normal-text contrast`);
  }
});
