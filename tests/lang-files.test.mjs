// Every language the loader offers carries every English key, no other keys, and the same placeholders and tags, so a
// translation never shows a raw ${name} or drops a <b>. Japanese has its own marks: the list separator 、 and no bare
// "HP", which the page would turn into the Hitpoints skill's icon.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (lang) => JSON.parse(readFileSync(new URL(`languages/${lang}.json`, root), 'utf8'));
const en = read('en');
const SUPPORTED = JSON.parse(/const SUPPORTED = (\[[^\]]*\])/.exec(readFileSync(new URL('src/lang.mjs', root), 'utf8'))[1].replaceAll("'", '"'));
const placeholders = (s) => [...new Set(s.match(/\$\{[^}]*\}/g) ?? [])].sort();
const tags = (s) => (s.match(/<\/?[a-z][^>]*>/gi) ?? []).sort();

test('the loader offers English and the translations on disk', () => {
  assert.equal(SUPPORTED[0], 'en');
  assert.ok(SUPPORTED.includes('ja'));
});

for (const lang of SUPPORTED.filter((l) => l !== 'en')) {
  test(`${lang}: every English key, no extra key, the same placeholders and tags`, () => {
    const t = read(lang);
    assert.deepEqual(Object.keys(en).filter((k) => !(k in t)), [], 'missing keys');
    assert.deepEqual(Object.keys(t).filter((k) => !(k in en)), [], 'extra keys');
    for (const k of Object.keys(en)) {
      assert.equal(typeof t[k], 'string', k);
      assert.notEqual(t[k].trim(), '', k);
      assert.deepEqual(placeholders(t[k]), placeholders(en[k]), `${lang} ${k}: placeholders`);
      assert.deepEqual(tags(t[k]), tags(en[k]), `${lang} ${k}: tags`);
    }
  });
}

test('ja: the list separator is 、 and no HP stands alone', () => {
  const ja = read('ja');
  assert.equal(ja.MOD_VOY_GATE_LIST_SEP, '、');
  assert.equal(ja.MOD_VOY_COLON, '：');
  const bare = Object.keys(ja).filter((k) => !/Hitpoints/.test(en[k])
    && /(?<![\p{L}\p{N}])HP(?![\p{L}\p{N}])/u.test(ja[k].replace(/\$\{[^}]*\}/g, '0').replaceAll('​', '')));
  assert.deepEqual(bare, []);
});

test('fr: no plain space before : ; ? ! or inside « », so a line never breaks there', () => {
  const fr = read('fr');
  const plain = Object.keys(fr).filter((k) => /(?<=\S) [:;?!»]|« /.test(fr[k]));
  assert.deepEqual(plain, []);
});

test('a dot between two parts is tied to one of them, so no line breaks on both its sides', () => {
  for (const code of ['en', 'de', 'fr', 'ja', 'zh-CN', 'zh-TW']) {
    const tr = read(code);
    assert.deepEqual(Object.keys(tr).filter((k) => / · /.test(tr[k])), [], code);
  }
});

test('en: quoted words use curly quotes, straight ones only inside markup', () => {
  const en = read('en');
  const straight = Object.keys(en).filter((k) => /"/.test(en[k].replace(/<[^>]*>/g, '')));
  assert.deepEqual(straight, []);
});
