import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as model from '../src/voyage-model.mjs';
import * as planModel from '../src/plan-model.mjs';
import * as storesModel from '../src/stores-model.mjs';
import * as terrainMod from '../src/terrain.mjs';

const noop = () => {};
class El { constructor(what) { this.dataset = { voyagePlan: what }; } closest() { return this; } }
Object.assign(globalThis, { Element: El, document: { querySelector: () => null }, HexCoords: class { constructor(q, r) { Object.assign(this, { q, r }); } } });
globalThis.getLangString = (k) => k;
globalThis.templateLangString = (k, v) => `${k} ${JSON.stringify(v)}`;
const { install } = await import('../src/planner.mjs');

/** The planner on a row of three hexes: the beach you stand on, water, grassland. `food` in the stores. */
function rig({ food = 100, saved } = {}) {
  const hexes = [0, 1, 2].map((q) => ({ q, r: 0, isFullySurveyed: true }));
  const map = { playerPosition: hexes[0], getHex: (h) => hexes[h.q], computePath: () => [hexes[2], hexes[1], hexes[0]] };
  const notes = [];
  const setOffs = [];
  const seen = [];
  const skill = { level: 99, record: saved ?? { ...model.defaultSave(), navigator: true }, renderQueue: {} };
  globalThis.game = {
    pages: { getObjectByID: noop }, items: { getObjectByID: noop }, skills: { getObjectByID: noop }, bank: { getQty: () => 0 }, gp: { amount: 1e9 },
    cartography: { activeMap: map, worldMaps: { getObjectByID: () => map }, render: noop, getTravelCosts: () => ({ checkIfOwned: () => true, getCurrencyQuantityArray: () => [], getItemQuantityArray: () => [] }) },
    notifications: { createErrorNotification: (_, x) => notes.push(x), createSuccessNotification: (_, x) => notes.push(x) },
  };
  const steps = [{ sea: true, water: true, cls: 'water' }, { cls: 'grasslands' }];
  // Every sea hex must keep a ration's food for the way back ashore.
  const priceSteps = (h, list) => storesModel.planMove(h, list, { reserve: list.at(-1).sea ? 40 : 0 });
  let began;
  const state = {
    listeners: [], settings: {}, voyageSkill: () => skill, mOf: terrainMod.mapOf, openPage: noop, abyss: { portalHere: () => undefined },
    ship: { stepsOf: () => steps, centreOn: (h) => seen.push(h.q) },
    stores: { enabled: () => true, stores: () => ({ food, fuel: 9 }), capacity: () => ({ food: 1000, fuel: 50 }), loadable: () => [], priceSteps, loadingAtHex: () => undefined },
    clock: {
      on: () => true, routeInfo: () => ({ ms: 1, stepMs: [1, 1] }), stepsAhead: () => steps, running: () => began !== undefined, began: () => began,
      hexRefusal: (list, _, have) => { let h = have; for (const [i, s] of list.entries()) { const p = priceSteps(h, [s]); if (!p.ok) return { ...p, at: i }; h = { ...h, food: p.food, fuel: p.fuel }; } return undefined; },
      confirmSetOff: (path, original, fog, extra) => setOffs.push(extra),
    },
  };
  const hooks = {};
  const ctx = { getResourceUrl: (x) => x, onCharacterLoaded: (f) => { hooks.character = f; }, onInterfaceReady: (f) => { hooks.ready = f; } };
  const planner = install(ctx, { state, model, planModel, storesModel, terrainMod, helpLayout: {}, shortNumber: String, log: noop });
  return { planner, state, notes, setOffs, seen, skill, hooks, press: (what) => planner.onClick({ target: new El(what) }), sails: (n) => { began = n; for (const f of state.listeners) f(); } };
}
const isle = () => ({ name: 'Isle', hexes: [{ q: 2, r: 0 }] });
const later = () => new Promise((r) => { setTimeout(r, 5); });

test('a timed route is planned hex by hex: too little food for the way ashore from its sea hex refuses it', () => {
  const short = rig({ food: 40 });
  short.planner.planTo(isle());
  short.press('sail');
  assert.equal(short.setOffs.length, 0);
  const fed = rig({ food: 80 });
  fed.planner.planTo(isle());
  fed.press('sail');
  assert.equal(fed.setOffs.length, 1);
});

test('Show on map picks the place, but only moves the map there while a route is being set', async () => {
  const taps = [];
  const { planner, state, press, seen } = rig();
  game.cartography.onHexTap = (h) => taps.push(h.q);
  planner.planTo(isle());
  let busy = true;
  state.routePanel = { busy: () => busy };
  press('map');
  await new Promise((r) => { setTimeout(r, 200); });
  assert.deepEqual([taps, seen], [[], [2]]);
  busy = false;
  press('map');
  await new Promise((r) => { setTimeout(r, 200); });
  assert.deepEqual([taps, seen], [[2], [2, 2]]);
});

test('Set off hands over what the trip still has to do, in a form the save keeps', () => {
  const { planner, setOffs, press } = rig();
  planner.planTo(isle());
  press('sail');
  assert.deepEqual(JSON.parse(JSON.stringify(setOffs[0].depart)), { to: { name: 'Isle', hexes: [{ q: 2, r: 0 }] } });
});

test('a trip that waited out a storm clears its plan as it sets off; another plan made meanwhile stays', () => {
  const { planner, skill } = rig();
  planner.planTo(isle());
  planner.departed({ to: isle() });
  assert.equal(planner.summary(), undefined);
  assert.equal(skill.record.recent[0].name, 'Isle');
  planner.planTo({ name: 'Cove', hexes: [{ q: 1, r: 0 }] });
  planner.departed({ to: isle() });
  assert.equal(planner.summary().name, 'Cove');
});

test('a voyage that stops short of the portal gives the crossing\'s plan back, and says so', async () => {
  const { planner, notes, sails } = rig();
  sails(5);
  planner.departed({ to: isle(), cross: { dir: 'in', to: 'abyss' } });
  assert.equal(planner.summary(), undefined);
  sails(undefined);
  await later();
  assert.equal(planner.summary().name, 'Isle');
  assert.match(notes.at(-1), /CROSS_SHORT/);
});

test('another course set gives the crossing up without a word at the new voyage\'s end', async () => {
  const { planner, notes, sails } = rig();
  sails(5);
  planner.departed({ to: isle(), cross: { dir: 'in', to: 'abyss' } });
  sails(9);
  sails(undefined);
  await later();
  assert.equal(planner.summary(), undefined);
  assert.deepEqual(notes, []);
});

/** The save as a reload brings it back. */
const reloaded = (record) => model.loadSave(model.serializeSave(record)).save;

test('a reload on the way to the portal keeps the plan beyond it', async () => {
  const before = rig();
  before.sails(5);
  before.planner.departed({ to: isle(), cross: { dir: 'in', to: 'abyss' } });
  const r = rig({ saved: reloaded(before.skill.record) });
  let stepped = 0;
  r.state.abyss = { portalHere: () => 'in', step: async (dir) => { stepped += 1; assert.equal(dir, 'in'); r.state.mapM = () => 'abyss'; return true; } };
  r.sails(5);
  r.hooks.character();
  r.hooks.ready();
  await later();
  assert.equal(stepped, 0, 'still under way');
  r.sails(undefined);
  await later();
  assert.equal(stepped, 1);
  assert.equal(r.skill.record.crossing, null, 'through the portal: done with');
});

test('the voyage to the portal ended while you were away: the crossing goes on once the game is ready', async () => {
  const before = rig();
  before.sails(5);
  before.planner.departed({ to: isle(), cross: { dir: 'in', to: 'abyss' } });
  const r = rig({ saved: reloaded(before.skill.record) });
  let stepped = 0;
  r.state.abyss = { portalHere: () => 'in', step: async () => { stepped += 1; return false; } };
  r.hooks.character();
  r.hooks.ready();
  await later();
  assert.equal(stepped, 1);
  assert.equal(r.planner.summary().name, 'Isle', 'refused at the portal: the plan waits in the block');
});

test('a crossing given up leaves nothing in the save, and junk there is dropped', async () => {
  const { planner, skill, sails } = rig();
  sails(5);
  planner.departed({ to: isle(), cross: { dir: 'in', to: 'abyss' } });
  assert.deepEqual(skill.record.crossing, { to: { name: 'Isle', hexes: [{ q: 2, r: 0 }] }, dir: 'in', began: 5, m: 'abyss' });
  planner.planTo(isle());
  assert.equal(skill.record.crossing, null);
  for (const junk of [7, {}, { to: isle(), dir: 'up', began: 1 }, { to: isle(), dir: 'in' }, { to: { name: '', hexes: [] }, dir: 'in', began: 1 }]) assert.equal(model.cleanCrossing(junk), null);
});

test('Show on map opens the map on an uncharted place too, though no way there is known', async () => {
  const { planner, press, seen } = rig();
  game.cartography.onHexTap = () => {};
  game.cartography.activeMap.getHex({ q: 2 }).isFullySurveyed = false;
  planner.planTo(isle());
  press('map');
  await new Promise((r) => { setTimeout(r, 200); });
  assert.deepEqual(seen, [2]);
});
