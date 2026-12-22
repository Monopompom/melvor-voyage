// The hold's sale and its packed cargo in the game (src/hold.mjs, src/cargo.mjs) against a fake bank: the popup's count
// and price are the least you get, the trade is asked for again on the answer, and a run whose crates went overboard can
// load them again.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as shipModel from '../src/ship-model.mjs';
import * as M from '../src/cargo-model.mjs';
import { install as installHold } from '../src/hold.mjs';
import { install as installCargo } from '../src/cargo.mjs';

globalThis.getLangString = (k) => k;
globalThis.templateLangString = (k, v) => `${k} ${JSON.stringify(v)}`;
globalThis.numberWithCommas = (n) => `${n}`;
globalThis.notifyPlayer = () => {};
globalThis.WorldMap = class {};
globalThis.BankSelectedItemMenuElement = class {};
globalThis.GeneralStats = {};
globalThis.ItemStats = {};

function setup({ hold = [], runs = [] } = {}) {
  const gp = { amount: 0, media: '', add(n) { this.amount += n; }, formatAmount: (x) => x };
  const bar = { id: 'a:Bar', name: 'Bar', media: '', sellsFor: { currency: gp, quantity: 10 } };
  const s = { rate: 1, asked: [], gates: 0, open: true, gp, bar };
  globalThis.game = {
    gp, tutorial: { complete: true }, settings: { showSaleConfirmations: true },
    items: { getObjectByID: (id) => (id === bar.id ? bar : undefined) },
    bank: { getItemSalePrice: (item, n) => Math.floor(item.sellsFor.quantity * n * s.rate), getQty: () => 0, items: new Map() },
    stats: { General: { add: () => {} }, Items: { add: () => {} } },
  };
  globalThis.SwalLocale = { fire: (o) => new Promise((done) => { s.asked.push({ html: o.html, answer: (yes) => done({ value: yes }) }); }) };
  s.v = { ship: { hull: 'brig', fit: [], hold, cond: 100, q: 0, r: 0 } };
  const record = { get ship() { return s.v.ship; }, cargo: { boards: {}, runs } };
  s.skill = { level: 50, record, renderQueue: {} };
  const state = {
    voyageSkill: () => s.skill, onSettingsChange: () => {}, position: () => ({ q: 0, r: 0 }),
    ship: { vessel: (k) => s.v[k] ?? null, hullName: () => 'Brig', recOf: (h) => h, whereIs: () => '', setVessel: (k, n) => { s.v[k] = n; } },
    guardTrade: (what, run) => { s.gates += 1; if (s.open) run(); },
  };
  const ctx = { getResourceUrl: (x) => x, patch: () => ({ after: () => {} }), onCharacterLoaded: () => {}, onInterfaceReady: () => {} };
  const mark = { name: (x) => x, gp: (_m, x) => x };
  s.hold = installHold(ctx, { state, shipModel, helpLayout: { mark, msgHtml: (l) => l.join('|'), MSG_IMAGE: {} }, log: () => {} });
  s.withCargo = () => { installCargo(ctx, { state, M, shipModel, hexes: [], dungeonIds: {}, shortNumber: (n) => `${n}`, log: () => {} }); return state.cargo; };
  s.state = state;
  return s;
}
const settle = () => new Promise((r) => { setTimeout(r, 0); });
const bars = (n) => [{ id: 'a:Bar', qty: n }];

test('a sale from the hold is what the popup said', async () => {
  const s = setup({ hold: bars(50) });
  s.hold.sell(s.bar, 50, 'ship');
  s.asked[0].answer(true);
  await settle();
  assert.equal(s.gp.amount, 500);
  assert.deepEqual(s.v.ship.hold, []);
  assert.equal(s.gates, 2, 'the trade is asked for on the click and on the answer');
});

test('a lower price or fewer aboard by the answer is asked again, a higher price is not', async () => {
  const s = setup({ hold: bars(50) });
  s.hold.sell(s.bar, 50, 'ship');
  s.rate = 0.5;
  s.asked[0].answer(true);
  await settle();
  assert.equal(s.gp.amount, 0, 'not at the lower price');
  assert.equal(s.asked.length, 2);
  assert.match(s.asked[1].html, /250/);
  s.v.ship.hold = bars(20);
  s.asked[1].answer(true);
  await settle();
  assert.equal(s.gp.amount, 0);
  assert.match(s.asked[2].html, /20 × Bar\|100/);
  s.rate = 0.6;
  s.asked[2].answer(true);
  await settle();
  assert.equal(s.gp.amount, 120);
  assert.equal(s.asked.length, 3);
});

test('the market left while the popup stood open: nothing is sold', async () => {
  const s = setup({ hold: bars(50) });
  s.hold.sell(s.bar, 50, 'ship');
  s.open = false;
  s.asked[0].answer(true);
  await settle();
  assert.equal(s.gp.amount, 0);
  assert.equal(s.v.ship.hold[0].qty, 50);
});

const run = (over = {}) => ({ id: 'r', item: 'a:Bar', c: 'crate', from: 'A', to: 'B', n: 3, hexes: 14, gp: 3000, xp: 1, packed: 3, done: 0, due: 0, ...over });

test('crates overboard are the run\'s to load again', () => {
  const s = setup({ hold: M.load([], run(), 3), runs: [run()] });
  const cargo = s.withCargo();
  assert.equal(cargo.count(), 1);
  s.hold.jettison(1, 'ship');
  const mine = s.skill.record.cargo.runs[0];
  assert.equal(mine.packed, 2);
  assert.equal(M.loadable(mine, 1000, 9, 9), 1);
});

test('a save whose run counts a lost crate as packed is put right on load', () => {
  // One delivered, one aboard, one lost: from before the hold and the runs were kept in step. A lone lost crate as well.
  const s = setup({ hold: M.load([], run(), 1), runs: [run({ done: 1 }), run({ id: 'one', n: 1, packed: 1 })] });
  const cargo = s.withCargo();
  assert.equal(cargo.count(), 2);
  const [a, one] = s.skill.record.cargo.runs;
  assert.deepEqual([a.packed, a.done], [2, 1]);
  assert.equal(M.loadable(a, 1000, 9, 9), 1);
  assert.equal(one.packed, 0);
  assert.equal(M.loadable(one, 1000, 9, 9), 1);
});
