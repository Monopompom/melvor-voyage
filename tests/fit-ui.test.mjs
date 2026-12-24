import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as F from '../src/fittings-model.mjs';
import * as D from '../src/duties-model.mjs';
import * as shipModel from '../src/ship-model.mjs';
import * as helpLayout from '../src/help-layout.mjs';
import { install } from '../src/fit-ui.mjs';

const NAMES = { cannons: 'Cannon Deck', locker: "Carpenter's Locker", stove: 'Galley "Stove"' };

/** The Aboard band for a clipper with these fittings, in a language whose list mark is `sep`. */
const band = (fit, sep = ', ') => {
  globalThis.getLangString = (key) => (key === 'MOD_VOY_LIST_SEP' ? sep : key === 'MOD_VOY_COLON' ? ': ' : key);
  globalThis.templateLangString = (key) => key;
  const state = {
    fittings: { liveTerms: () => ({ ship: { hull: 'clipper', fit, duties: {}, names: {} } }), itemOf: (id) => ({ name: NAMES[id], media: `${id}.webp` }) },
    clock: { duration: () => '1 min' },
  };
  const ui = install({ getResourceUrl: (s) => s }, { state, F, D, shipModel, helpLayout, menuPlace: undefined, decimal: (x) => `${x}`, log: () => {} });
  return ui.setOffHtml(['ship']);
};
const part = (html, cls) => (cls === 'voyage-wide' ? html.split('voyage-aboard-row voyage-wide')[1]?.split('voyage-phone')[0] : html.split('voyage-aboard-short voyage-phone')[1]) ?? '';

test('Set off, Aboard: names where there is room, each comma inside its name\'s box', () => {
  const wide = part(band(['cannons', null, 'locker']), 'voyage-wide');
  assert.match(wide, /Cannon Deck,<\/span> <span class="voyage-keep">/);
  assert.match(wide, /Carpenter's Locker<\/span>/);
  assert.match(part(band(['cannons', 'locker'], '、'), 'voyage-wide'), /Cannon Deck、<\/span><span/);
});

test('Set off, Aboard: on a phone the icons right after the name of the vessel, named for a screen reader and in its tooltip with what it does', () => {
  const phone = part(band(['cannons', null, 'stove']), 'voyage-phone');
  const chips = phone.match(/class="voyage-aboard-fit"/g) ?? [];
  assert.equal(chips.length, 2, 'an empty slot has no icon');
  assert.match(phone, /aria-label="Galley &quot;Stove&quot;"/);
  assert.match(phone, /<\/b>:<\/span><span class="voyage-aboard-fits"><span class="voyage-aboard-fit" role="img" tabindex="0"/);
  const tip = JSON.parse(phone.match(/class="voyage-aboard-fit" [^>]*data-tip-lines="([^"]*)"/)[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
  assert.equal(tip[0].text, 'Cannon Deck');
  assert.equal(tip[1].text, 'MOD_VOY_FIT_CANNONS_EFFECT');
  assert.equal(tip.length, 3);
  assert.doesNotMatch(phone.replace(/(aria-label|data-tip-lines)="[^"]*"/g, ''), /Cannon Deck/, 'no name on the screen');
});

test('Set off, Aboard: nothing fitted, no band', () => {
  assert.equal(band([null, null]), '');
});

test('The Fittings help says which hulls a fitting fits only when it does not fit every one', () => {
  globalThis.getLangString = (key) => key;
  globalThis.templateLangString = (key) => key;
  globalThis.game = { skills: { getObjectByID: (id) => ({ name: id }) } };
  const state = {
    fittings: { liveTerms: () => ({}), itemOf: (id) => ({ name: id, media: '' }) },
    clock: { duration: () => '1 min' },
  };
  const ui = install({ getResourceUrl: (s) => s }, { state, F, D, shipModel, helpLayout, menuPlace: undefined, decimal: (x) => `${x}`, log: () => {} });
  const rows = JSON.stringify(ui.helpFit()).split('"cells":').filter((r) => F.FITTING_IDS.some((id) => r.startsWith(`["${id}"`)));
  assert.equal(rows.length, F.FITTING_IDS.length);
  const where = Object.fromEntries(F.FITTING_IDS.map((id, i) => [id, /BIG_ONLY/.test(rows[i]) ? 'big' : /SMALL_ONLY/.test(rows[i]) ? 'small' : 'all']));
  assert.deepEqual(where, { stove: 'all', sweeps: 'small', copper: 'all', cannons: 'big', locker: 'big', smuggler: 'big' });
});
