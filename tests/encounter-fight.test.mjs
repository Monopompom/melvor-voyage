// The band popup's card texts (src/encounter-fight.mjs), with the mod's own words.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as E from '../src/encounter-model.mjs';
import { install } from '../src/encounter-fight.mjs';

test('the marks on the cards follow a language change without a reload', () => {
  const words = (l) => JSON.parse(readFileSync(new URL(`../languages/${l}.json`, import.meta.url), 'utf8'));
  let now = words('en');
  globalThis.getLangString = (k) => now[k] ?? k;
  globalThis.templateLangString = (k, v) => getLangString(k).replace(/\$\{(\w+)\}/g, (_, x) => v[x]);
  globalThis.window = { addEventListener() {}, matchMedia: () => ({ matches: false }) };
  globalThis.game = { skills: { allObjects: [] }, items: { getObjectByID() {} } };
  globalThis.document = { getElementById: () => null };
  let switched;
  const F = install({ getResourceUrl: (x) => x }, { state: { onLanguage: (fn) => { switched = fn; fn(); } }, decimal: String, log() {} });
  const api = { E, tilt: () => ({}), text: String };
  const marks = () => Object.keys(E.CARDS).reduce((n, id) => n + (F.cardFace(api, id).match(/voyage-enc-mark/g) ?? []).length, 0);
  const english = marks();
  assert.ok(english > 0);
  for (const l of ['de', 'fr', 'ja', 'zh-CN', 'zh-TW']) { now = words(l); switched(); assert.ok(marks() >= english * 0.8, `${l}: ${marks()} of ${english}`); }
});
