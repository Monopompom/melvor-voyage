// The sale price in the game (src/market.mjs) with the real pressure and shortage rules: what a shortage still wants
// does not press the price of the rest, and the trader's coming and going shows in the very next price.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as MM from '../src/market-model.mjs';
import * as PM from '../src/market-pressure-model.mjs';
import * as H from '../src/happenings-model.mjs';
import { isTradePlace } from '../src/rules.mjs';
import { install } from '../src/market.mjs';

globalThis.getLangString = (k) => k;
globalThis.templateLangString = (k, v) => `${k} ${JSON.stringify(v)}`;
for (const name of ['Bank', 'Currency', 'WorldMap', 'BankSelectedItemMenuElement']) globalThis[name] = class {};

function setup() {
  const gp = { id: 'melvorD:GP' };
  // No market lists it, so it sells at its usual price and presses the "other goods".
  const item = { id: 'a:Sword', name: 'Sword', namespace: 'a', sellsFor: { currency: gp, quantity: 1000 } };
  globalThis.game = { gp, items: { getObjectByID: () => undefined, forEach: () => {} }, skills: { getObjectByID: () => undefined }, bank: { items: new Map() } };
  const patches = {};
  const ctx = {
    patch: (_c, m) => { const at = (k) => (fn) => { (patches[`${m} ${k}`] ??= []).push(fn); }; return { before: at('before'), after: at('after'), replace: at('replace') }; },
    onCharacterLoaded: (fn) => { s.loaded = fn; },
  };
  const port = { q: 0, r: 0, t: 'grasslands', f: ['port'], poi: 'SomePort' };
  const s = { item, trader: false, shortage: undefined };
  const state = {
    position: () => ({ q: 0, r: 0 }), recordAt: () => port, knownNeighbours: () => [], terrain: {}, gameNow: () => 1000,
    voyageSkill: () => ({ level: 1, record: s.record }), listeners: [],
    trader: { present: () => s.trader, HALF: 0.5 },
    happenings: {
      H, shortageAt: () => s.shortage,
      adjust: (m, it, qty, pct) => (s.shortage === undefined ? undefined : { pct: H.shortageMix(s.shortage, it.sellsFor.quantity * qty, pct), kind: 'shortage' }),
    },
  };
  s.record = { market: { p: {} } };
  s.state = state;
  install(ctx, { state, MM, PM, C: {}, rules: { isTradePlace }, hexes: [port], helpLayout: { pctOf: (p) => `${p}%`, pctDown: (p) => `-${p}%` }, shortNumber: (n) => `${n}`, log: (...a) => { throw new Error(a.join(' ')); } });
  s.price = (n) => { const base = item.sellsFor.quantity * n; return patches['getItemSalePrice after'][0](base, item, n) ?? base; };
  return s;
}

test('a stack that fills a shortage is pressed only by what the shortage does not want', () => {
  const s = setup();
  // The port takes 24,000 GP of goods before its price is at the floor; the shortage wants 48,000 of the 72,000.
  assert.equal(s.state.market.depth(s.state.market.all()[0]), 24000);
  s.shortage = { kind: 'shortage', want: 48000, sold: 0 };
  const wanted = Math.floor((48000 * H.SHORTAGE_PCT) / 100);
  assert.equal(s.price(72), wanted + 24000 * 0.75);
  // As two sales, the shortage first and then the rest, it comes to the same.
  const first = s.price(48);
  s.shortage = undefined;
  assert.equal(first + s.price(24), wanted + 24000 * 0.75);
});

test('the trader\'s half shows in the next price, not half a second later', () => {
  const s = setup();
  const full = s.price(1);
  s.trader = true;
  s.state.market.dropSaleTerms();
  assert.equal(s.price(1), Math.floor(full / 2));
  // A setting changed, or another character loaded: read anew as well.
  s.trader = false;
  s.state.listeners.forEach((f) => f());
  assert.equal(s.price(1), full);
  s.trader = true;
  s.loaded();
  assert.equal(s.price(1), Math.floor(full / 2));
});
