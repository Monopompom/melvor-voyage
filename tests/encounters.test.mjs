// The live encounter against stubs of the game: a real fight, its settling, Press on, and a reload in the middle.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/encounter-model.mjs';
import * as R from '../src/encounter-rules-model.mjs';
import * as L from '../src/encounter-loot-model.mjs';
import * as D from '../src/deck-model.mjs';
import * as V from '../src/rival-model.mjs';
import * as M from '../src/encounter-practice-model.mjs';
import * as FM from '../src/fittings-model.mjs';
import { CAPS } from '../src/tree-model.mjs';
import { install } from '../src/encounters.mjs';
import { install as practice } from '../src/encounter-practice.mjs';

const deck = [...E.STARTER, 'keg', 'keg'];
const strength = 0.7896447329490649; // these fights end in a win at it
const optOf = (band, over = {}) => ({ tier: 1, where: 'land', deck, tilt: {}, charms: [], cannons: 0, hull: false, band, seed: 1, learn: true, strength, gp: 200000, toll: 10000, ...over });

function setup({ clock = {}, routes, isUp, ship } = {}) {
  const banked = [];
  const receipt = [];
  globalThis.getLangString = (key) => key;
  globalThis.templateLangString = (key) => key;
  globalThis.numberWithCommas = (n) => `${n}`;
  globalThis.Swal = { close() {} };
  globalThis.game = {
    _isInOnlineLoop: true,
    skills: { allObjects: [] },
    items: { getObjectByID: (id) => ({ id }) },
    gp: { amount: 200000, add(n) { this.amount += n; }, remove(n) { this.amount -= n; } },
    // A full bank: only a gain told to ignore the space goes in.
    bank: {
      getQty: () => 0, removeItemQuantity() {}, getItemSalePrice: () => 0,
      addItemByID: (id, qty, logLost, found, ignoreSpace = false) => { if (ignoreSpace) banked.push(id); return ignoreSpace; },
    },
    notifications: { createInfoNotification() {}, createErrorNotification() {} },
  };
  const skill = { record: {}, renderQueue: {} };
  const load = () => {
    const state = { voyageSkill: () => skill, onSettingsChange() {}, clock: { tally: (part) => receipt.push(part), ...clock }, routes, ship };
    return install({ onCharacterLoaded() {}, getResourceUrl: (x) => x }, { state, E, R, D, L, V, F: { popup() {}, render() {}, isUp }, EM: {}, S: {}, terrainMod: {}, shortNumber: String, log() {} });
  };
  const begin = (opt) => {
    const api = load();
    api.enc().fight = { stage: 'fight', opt, actions: [], purse: 2000, ground: 'desert', roll: 1, rule: 'gp', debt: 0 };
    return api;
  };
  const toWin = (api) => {
    for (let i = 0; i < 12 && api.fight().f.stage === 'fight'; i++) api.autoRound();
    assert.equal(api.fight().s.over, 'win');
  };
  const reload = () => { skill.record = JSON.parse(JSON.stringify(skill.record)); return load(); };
  return { begin, toWin, reload, banked, receipt, skill };
}

test('a Broadside bound: the most a Gunner, the fitting and the tree give together', () => {
  const tree = { duty: 1 + CAPS.dutyStrength / 100, bosun: 0 };
  const fx = FM.effectsOf({ hull: 'galleon', fit: ['cannons'], duties: { gunner: 4, lookout: 4 } }, tree);
  assert.equal(R.BROADSIDE_MAX, fx.hit);
  assert.equal(fx.firstHand, 1);
});

test('a keg that breaks the captain as Press on starts settles the fight at once', () => {
  const { begin, toWin } = setup();
  const api = begin(optOf('cultists'));
  toWin(api);
  const before = game.gp.amount;
  api.pressOn();
  assert.equal(api.fight().s.over, 'presswin');
  assert.equal(api.fight().f.stage, 'result');
  assert.equal(api.fight().f.res.banked, true);
  assert.equal(game.gp.amount - before, api.fight().f.res.purse * 2);
  api.close();
  assert.equal(api.fight(), undefined);
});

test('a save stuck in a fight already over is settled when it opens', () => {
  const { begin, toWin, reload } = setup();
  const api = begin(optOf('cultists'));
  toWin(api);
  // What the save held before Press on settled itself: pressed on, over, still under way.
  const { f } = api.fight();
  f.actions.push(['o']);
  f.stage = 'fight';
  f.res.press = false;
  const before = game.gp.amount;
  const again = reload();
  assert.equal(again.fight().s.over, 'presswin');
  again.open();
  assert.equal(again.fight().f.stage, 'result');
  assert.equal(game.gp.amount - before, again.fight().f.res.purse * 2);
  again.close();
  assert.equal(again.fight(), undefined, 'and it closes');
});

test('Coin cards in Press on cost their GP once, on the result and the receipt', () => {
  const { begin, toWin, receipt } = setup();
  let seen = 0;
  for (let seed = 1; seed < 200 && seen < 3; seed++) {
    receipt.length = 0;
    game.gp.amount = 200000;
    const api = begin(optOf('highwaymen', { seed, deck: [...E.STARTER, 'purse', 'purse', 'purse'] }));
    for (let i = 0; i < 12 && api.fight().f.stage === 'fight'; i++) api.autoRound();
    if (api.fight().s.over !== 'win') continue;
    api.pressOn();
    const i = api.fight().s.hand.findIndex((c) => c.id === 'purse');
    if (i < 0 || api.fight().s.over) continue;
    const settled = api.fight().s.spent;
    const atWin = game.gp.amount;
    api.act('p', i);
    const { s, f } = api.fight();
    if (!s.over) api.act('e');
    assert.ok(s.spent > settled, 'the card cost GP');
    const purse = Math.round(f.res.purse * (s.over === 'presswin' ? 2 : 0.5));
    assert.equal(game.gp.amount, atWin - (s.spent - settled) + purse, `seed ${seed}`);
    assert.deepEqual(f.res.lines.filter((l) => l.key === 'MOD_VOY_ENC_RES_SPENT').map((l) => l.gp), [-s.spent]);
    const net = receipt.reduce((a, p) => a + (p.purse ?? 0) - (p.toll ?? 0), 0);
    assert.equal(net, game.gp.amount - 200000, 'the receipt adds up to the GP moved');
    seen += 1;
  }
  assert.equal(seen, 3);
});

test('loot won goes in past a full bank', () => {
  const { begin, toWin, banked } = setup();
  const api = begin(optOf('cultists'));
  toWin(api);
  const items = api.fight().f.res.loot.filter((x) => x.id !== undefined);
  assert.ok(items.length > 0);
  api.take();
  assert.deepEqual(banked, items.map((x) => x.id));
});

test('a practice fight too ends when a keg breaks the captain as Press on starts', () => {
  setup();
  let api;
  const real = {
    E, R, enc: () => ({}), fightOpen: () => false, notify() {},
    practiceCost: () => ({ gp: 200000, toll: 10000, purse: 2000, stake: 0 }),
    practiceKit: () => ({ kit: { deck, cannons: 0, hull: false, charms: [], tilt: {} }, strength, roll: 1, seed: 1, know: [] }),
  };
  const p = practice({}, { state: { encounters: real }, F: { popup: (x) => { api = x.api; }, render() {} }, M, log(m, e) { throw e ?? new Error(m); } });
  p.open();
  api.practiceAct('pr-band', 'cultists');
  api.practiceAct('pr-start');
  for (let i = 0; i < 12 && api.fight().f.stage === 'fight'; i++) api.autoRound();
  assert.equal(api.fight().s.over, 'win');
  api.pressOn();
  assert.equal(api.fight().s.over, 'presswin');
  assert.equal(api.fight().f.stage, 'result');
  assert.equal(api.fight().f.res.banked, true);
});

test('a band nobody answers on a route\'s leg goes to wait; only its own popup is closed, never one before it', () => {
  const real = performance.now;
  try {
    for (const up of [false, true]) {
      let at = 0;
      performance.now = () => at + real.call(performance);
      const done = [];
      const { begin } = setup({ clock: { onLeg: () => true, encDone: (how) => done.push(how) }, routes: { running: () => true }, isUp: () => up });
      let closed = 0;
      globalThis.Swal = { close() { closed += 1; } };
      const api = begin(optOf('cultists'));
      api.enc().fight.stage = 'meet';
      const second = () => { for (let i = 0; i < 20; i++) api.tick(); };
      second();
      at += 4 * 60000;
      second();
      assert.notEqual(api.enc().fight, null);
      at += 2 * 60000;
      second();
      assert.deepEqual([api.enc().fight, api.enc().away.length, done, closed], [null, 1, ['away'], up ? 1 : 0]);
    }
  } finally { performance.now = real; }
});

test('a band left unanswered as the game goes away: the route sails on after five minutes of the time replayed', () => {
  const done = [];
  const { begin } = setup({ clock: { onLeg: () => true, encDone: (how) => done.push(how) }, routes: { running: () => true }, isUp: () => false });
  const api = begin(optOf('cultists'));
  api.enc().fight.stage = 'meet';
  game._isInOnlineLoop = false;
  const seconds = (n) => { for (let i = 0; i < n * 20; i++) api.tick(); };
  seconds(299);
  assert.notEqual(api.enc().fight, null);
  seconds(2);
  assert.deepEqual([api.enc().fight, api.enc().away.length, done], [null, 1, ['away']]);
  // A fight already under way is the player's to finish.
  const mid = setup({ clock: { onLeg: () => true, encDone: () => done.push('mid') }, routes: { running: () => true } }).begin(optOf('cultists'));
  game._isInOnlineLoop = false;
  for (let i = 0; i < 20 * 400; i++) mid.tick();
  assert.notEqual(mid.enc().fight, null);
});

test('a guard on a sea hex is fought at sea only from aboard the big ship', () => {
  const sea = Object.keys(R.SEA_TIER)[0];
  for (const [inVessel, where] of [['ship', 'sea'], ['boat', 'land'], [undefined, 'land']]) {
    const api = setup({ ship: { inVessel: () => inVessel } }).reload();
    assert.equal(api.guardFight({ id: 'treasure:m1', name: 'x', guard: { band: E.bandsOf('sea')[0], tier: 2, ground: sea } }), true);
    assert.equal(api.enc().fight.opt.where, where, `${inVessel}`);
  }
});
