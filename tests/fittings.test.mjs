// Fitting changes in the game (src/fittings.mjs) with the real hold (src/hold.mjs) against a fake bank: every slot of
// every hull changes and is given back, a change that can't be read never takes its fittings with it, and the hold keeps
// room for a locker that is on its way in or out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as F from '../src/fittings-model.mjs';
import * as shipModel from '../src/ship-model.mjs';
import { install } from '../src/fittings.mjs';
import { install as installHold } from '../src/hold.mjs';

globalThis.getLangString = (k) => k;
globalThis.templateLangString = (k, v) => `${k} ${JSON.stringify(v)}`;
globalThis.notifyPlayer = () => {};
globalThis.WorldMap = class {};
globalThis.BankSelectedItemMenuElement = class {};

const HALF_DAY = F.SWAP_MS + 1000;
function setup({ hull = 'galleon', level = 110, fit = [], hold = [], more = 0 } = {}) {
  const items = new Map(F.FITTING_IDS.map((id) => [F.itemIdOf(id), { id: F.itemIdOf(id), name: id }]));
  items.set('a:Logs', { id: 'a:Logs', name: 'Logs' });
  const bank = new Map([...items.keys()].map((id) => [id, 1]));
  globalThis.game = {
    items: { getObjectByID: (id) => items.get(id) },
    notifications: { createErrorNotification: () => {}, createSuccessNotification: () => {} },
    bank: {
      getQty: (it) => bank.get(it.id) ?? 0,
      removeItemQuantity: (it, n) => bank.set(it.id, bank.get(it.id) - n),
      addItem: (it, n) => { bank.set(it.id, (bank.get(it.id) ?? 0) + n); return true; },
    },
  };
  let clock = 1000;
  const v = { ship: { hull, fit: F.cleanFit(fit, hull), hold, cond: 100, q: 0, r: 0 } };
  const skill = { level, record: { swap: null }, renderQueue: {} };
  const state = {
    gameNow: () => clock, voyageSkill: () => skill, onSettingsChange: () => {}, position: () => ({ q: 0, r: 0 }),
    ship: { vessel: (k) => v[k] ?? null, workPlace: () => '', hullName: () => hull, recOf: (h) => h, setVessel: (k, n) => { v[k] = n; } },
    // A skill tree that gives crates of its own.
    tree: { effects: () => ({}), T: { holdSlots: (n) => n + more, fitFactor: () => 1 } },
  };
  const ctx = { getResourceUrl: (x) => x, patch: () => ({ after: () => {} }) };
  installHold(ctx, { state, shipModel, helpLayout: {}, log: () => {} });
  const api = install(ctx, { state, F, log: () => {} });
  const pass = (ms) => { clock += ms; for (let i = 0; i < 20; i += 1) api.tick(); };
  return { api, state, skill, v, bank, pass, qty: (id) => bank.get(F.itemIdOf(id)) };
}

test('a change begun on any slot of any hull is done, and taken out again it is back in the bank', () => {
  for (const hull of Object.keys(F.SLOTS)) {
    for (let slot = 0; slot < F.slotsOf(hull, 110); slot += 1) {
      const id = F.FITTING_IDS.find((x) => F.fitsHull(x, hull));
      const s = setup({ hull });
      assert.equal(s.api.begin('ship', slot, id), true, `${hull}, slot ${slot}`);
      assert.equal(s.qty(id), 0);
      s.pass(HALF_DAY);
      assert.equal(s.v.ship.fit[slot], id, `${hull}, slot ${slot}: fitted`);
      assert.equal(s.api.begin('ship', slot, null), true);
      s.pass(HALF_DAY);
      assert.equal(s.v.ship.fit[slot], null);
      assert.equal(s.qty(id), 1, `${hull}, slot ${slot}: back in the bank`);
    }
  }
});

test('a saved change that can not be read is dropped, its fittings go back to the bank', () => {
  const s = setup();
  s.bank.set(F.itemIdOf('stove'), 0);
  s.bank.set(F.itemIdOf('copper'), 0);
  s.skill.record.swap = { vessel: 'ship', slot: 99, id: 'stove', out: 'copper', end: 5000 };
  assert.equal(s.api.swap(), null);
  assert.equal(s.skill.record.swap, null);
  assert.equal(s.qty('stove'), 1);
  assert.equal(s.qty('copper'), 1);
  s.api.swap();
  assert.equal(s.qty('stove'), 1, 'given back once');
});

test('a locker going in holds its crates back from the start, and one coming out until it is out', () => {
  const s = setup({ hull: 'brig' });
  const full = s.state.hold.slots('ship');
  s.api.begin('ship', 0, 'locker');
  assert.equal(s.state.hold.slots('ship'), full - F.LOCKER.crates, 'on its way in');
  s.pass(HALF_DAY);
  assert.equal(s.state.hold.slots('ship'), full - F.LOCKER.crates, 'in');
  s.api.begin('ship', 0, null);
  assert.equal(s.state.hold.slots('ship'), full - F.LOCKER.crates, 'the change may still be stopped');
  s.pass(HALF_DAY);
  assert.equal(s.state.hold.slots('ship'), full);
});

test('the locker is refused by the crates the hold really has, the skill tree\'s included', () => {
  const plain = setup({ hull: 'brig' }).state.hold.slots('ship');
  const hold = (n) => Array.from({ length: n }, (_, i) => ({ id: `x${i}`, qty: 1 }));
  assert.equal(setup({ hull: 'brig', more: 4, hold: hold(plain) }).api.refusal('ship', 0, 'locker'), '', 'one crate to spare after it');
  assert.match(setup({ hull: 'brig', more: 4, hold: hold(plain + 2) }).api.refusal('ship', 0, 'locker'), /MOD_VOY_FIT_WHY_HOLD/);
  // Put back in the slot it is in, or taken out for another, it is never counted twice.
  const s = setup({ hull: 'brig', fit: ['locker', null], hold: hold(plain - F.LOCKER.crates) });
  assert.equal(s.state.hold.slotsWith('ship', ['locker', null]), plain - F.LOCKER.crates);
});

test('the time left in a refusal never breaks over two lines', () => {
  const s = setup({ hull: 'galleon' });
  s.state.clock = { duration: () => '8h 58m', running: () => false };
  s.api.begin('ship', 0, F.FITTING_IDS.find((x) => F.fitsHull(x, 'galleon')));
  assert.match(s.api.placeWhy('ship', 1), /FIT_WHY_BUSY.*"left":"8h\u00a058m"/);
});
