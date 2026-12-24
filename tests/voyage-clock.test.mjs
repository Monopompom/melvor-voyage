import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../src/clock-model.mjs';
import * as model from '../src/voyage-model.mjs';
import * as terrainMod from '../src/terrain.mjs';
import * as S from '../src/stores-model.mjs';

const noop = () => {};
class Fake {}
Object.assign(globalThis, {
  document: { addEventListener: noop, querySelector: () => null, getElementById: () => null }, window: {}, Game: Fake, Cartography: class {}, CombatManager: class {},
  HexCoords: class { constructor(q, r) { Object.assign(this, { q, r }); } }, numberWithCommas: String,
});
globalThis.getLangString = (k) => k;
globalThis.templateLangString = (k, v) => `${k} ${JSON.stringify(v)}`;
const { install } = await import('../src/voyage-clock.mjs');

const STEP = C.LAND_MS / C.TICK_MS;
/** A row of hexes (q 0 to 5) with the clock over them. `sea`: the hexes that are water; `storm(step, ms)`: the weather's. */
function rig({ sea = [], storm, stores, moves = 1 } = {}) {
  const hexes = [0, 1, 2, 3, 4, 5].map((q) => ({ q, r: 0, isFullySurveyed: true }));
  const map = { playerPosition: hexes[0], getHex: (h) => hexes[h.q] };
  const buff = { movesLeft: moves };
  const skill = { xp: 0, record: model.defaultSave(), renderQueue: {} };
  const seen = { moves: [], notes: [], popups: [], storms: [], tow: 0, loads: 0, refused: 0, departed: [] };
  const cart = {
    activeMap: map, xp: 0, activeDiscoveryModifiers: new Set([buff]), computeProvidedStats: noop, render: noop,
    getTravelCosts: () => ({ getCurrencyQuantityArray: () => [] }),
    movePlayer(path) {
      seen.moves.push({ to: path[0].q, storm: path.voyageStorm });
      map.playerPosition = path[0];
      for (const d of [...this.activeDiscoveryModifiers]) if (--d.movesLeft <= 0) this.activeDiscoveryModifiers.delete(d);
    },
  };
  let stopped = false;
  globalThis.game = {
    cartography: cart, gp: { amount: 1000 }, isGolbinRaid: false, idleChecker: () => stopped, renderQueue: {}, scheduleSave: noop,
    clearActiveAction() { this.activeAction = undefined; }, skills: { getObjectByID: (id) => game.skillsById?.[id] },
    notifications: { createErrorNotification: (_, x) => seen.notes.push(x), createSuccessNotification: (_, x) => seen.notes.push(x), createInfoNotification: (_, x) => seen.notes.push(x) },
  };
  // The popup is answered by the test.
  globalThis.SwalLocale = { fire: (o) => new Promise((done) => seen.popups.push({ ...o, done })) };
  const state = {
    listeners: [], settings: {}, voyageSkill: () => skill, onSettingsChange: noop, mOf: terrainMod.mapOf, planner: { departed: (d) => seen.departed.push(d) },
    adrift: { refuseUnderTow: () => { seen.tow += 1; }, towMs: () => 60000 },
    ship: { stepsOf: (p) => p.slice(0, -1).map((h, i) => ({ h, prev: p[i + 1] })).reverse().map(({ h }) => (sea.includes(h.q)
      ? { sea: true, water: true, cls: 'water', vessel: 'boat', q: h.q, r: 0, ...('voyageStorm' in p && p.voyageStorm !== undefined ? { storm: p.voyageStorm } : {}) } : { cls: 'grasslands' })) },
    stores: stores ?? { loadable: () => { seen.loads += 1; return []; } },
  };
  if (storm !== undefined) state.weather = { stormsOn: () => true, stormStep: (s, ms) => (s.sea ? storm(ms) : undefined), sailedStorm: (x) => seen.storms.push(x) };
  const ctx = { patch: () => ({ replace: noop }), onCharacterLoaded: noop, getResourceUrl: (x) => x };
  const helpLayout = { mark: { name: String, time: String }, marked: (_, k) => k, msgHtml: (l) => l.join('\n'), titleName: String, bandHead: String, dropdownHtml: () => '', timeHtml: String };
  const clock = install(ctx, { state, C, model, terrainMod, storesModel: S, helpLayout, shortNumber: String, log: noop });
  const run = (n) => { for (let i = 0; i < n; i++) { clock.gameTick(); clock.tick(); } };
  return { clock, state, skill, map, hexes, cart, buff, seen, run, refuse: (x) => { stopped = x; }, path: (...qs) => qs.map((q) => hexes[q]) };
}
/** The record as the save brings it back. */
const reload = (skill) => { skill.record = model.loadSave(model.serializeSave(skill.record)).save; };
const settle = () => new Promise((r) => { setTimeout(r, 0); });

test('the schedule is fixed at departure: a faster pace, before or after a reload, changes nothing', () => {
  const { clock, state, skill, path, run } = rig();
  let pace = 1;
  state.gear = { pace: () => pace };
  assert.ok(clock.setOff({ path: path(3, 2, 1, 0), name: 'x' }));
  run(STEP);
  const left = clock.msLeft();
  pace = 0.5;
  assert.equal(clock.msLeft(), left);
  reload(skill);
  assert.equal(clock.msLeft(), left);
  run(STEP * 2);
  assert.equal(skill.record.ending.how, 'arrived');
});

test('a voyage saved before the schedule was kept gets it once, and keeps it from then on', () => {
  const { clock, state, skill, path } = rig();
  clock.setOff({ path: path(3, 2, 1, 0), name: 'x' });
  delete skill.record.voyage.st;
  delete skill.record.voyage.sm;
  reload(skill);
  assert.equal(clock.msLeft(), 3 * C.LAND_MS);
  state.gear = { pace: () => 0.5 };
  reload(skill);
  assert.equal(clock.msLeft(), 3 * C.LAND_MS);
});

test('a storm that takes the time of a hex wears the hull there, though it has drifted off by the arrival', () => {
  // Gone from 5.5 minutes in; the calm step takes 5, the stormy one 7.5 and 5 more to sail back from the push.
  const { clock, seen, skill, path, run } = rig({ sea: [1], storm: (ms) => (ms < 330000 ? { x: 1.5, push: true, storm: { toward: 2 } } : undefined) });
  skill.record.gameMs = 1;
  clock.setOff({ path: path(2, 1, 0), name: 'x' });
  run(2.5 * C.SEA_MS.dinghy / C.TICK_MS);
  assert.deepEqual(seen.moves, [{ to: 1, storm: 3 }]);
  assert.deepEqual(seen.storms, [{ wear: 3, push: 2 }]);
});

test('a storm that comes up only as you arrive, with no time taken, wears nothing', () => {
  let now = false;
  const { clock, seen, path, run } = rig({ sea: [1], storm: () => (now ? { x: 1.5, push: false, storm: { toward: 2 } } : undefined) });
  clock.setOff({ path: path(2, 1, 0), name: 'x' });
  now = true;
  run(C.SEA_MS.dinghy / C.TICK_MS);
  assert.deepEqual(seen.moves, [{ to: 1, storm: undefined }]);
  assert.deepEqual(seen.storms, []);
});

test('a voyage stopped on the way uses one move of the discovery buffs, one that never moved none', () => {
  const a = rig({ moves: 2 });
  a.clock.setOff({ path: a.path(3, 2, 1, 0), name: 'x' });
  a.clock.stopHere();
  assert.equal(a.buff.movesLeft, 2);
  a.clock.setOff({ path: a.path(3, 2, 1, 0), name: 'x' });
  a.run(STEP * 2);
  assert.equal(a.buff.movesLeft, 2, 'one move for the whole voyage');
  a.clock.stopHere();
  assert.equal(a.buff.movesLeft, 1);
  a.clock.setOff({ path: a.path(5, 4, 3, 2), name: 'x' });
  a.run(STEP);
  assert.ok(a.clock.setOff({ path: a.path(2, 3), name: 'y' }), 'a change of course');
  assert.equal(a.buff.movesLeft, 0);
  assert.equal(a.cart.activeDiscoveryModifiers.size, 0);
});

test('a change of course files the voyage broken off as a receipt, its hexes counted; a route\'s leg hands them to the route', () => {
  const a = rig();
  a.clock.setOff({ path: a.path(5, 4, 3, 2, 1, 0), name: 'x' });
  a.run(STEP * 2);
  assert.ok(a.clock.setOff({ path: a.path(1, 2), name: 'y' }));
  assert.deepEqual(a.clock.receipts().map((r) => [r.name, r.how, r.hexes]), [['x', 'stopped', 2]]);
  const b = rig();
  const legs = [];
  b.state.routes = { legEnded: (e) => legs.push([e.how, e.hexes]) };
  b.clock.setOff({ path: b.path(5, 4, 3, 2, 1, 0), name: 'x', rt: true });
  b.run(STEP * 2);
  b.clock.setOff({ path: b.path(1, 2), name: 'y' });
  assert.deepEqual(legs, [['stopped', 2]]);
  assert.deepEqual(b.clock.receipts(), []);
});

test('a voyage that arrives uses its one move once', () => {
  const { clock, buff, path, run } = rig({ moves: 3 });
  clock.setOff({ path: path(2, 1, 0), name: 'x' });
  run(STEP * 2);
  assert.equal(buff.movesLeft, 2);
});

test('a route that starts elsewhere is refused and leaves the voyage under way alone', () => {
  const { clock, skill, path, run } = rig();
  clock.setOff({ path: path(3, 2, 1, 0), name: 'x' });
  run(STEP);
  assert.equal(clock.setOff({ path: path(1, 0), name: 'y' }), false);
  assert.equal(skill.record.voyage.name, 'x');
});

test('Set off under tow is refused before its popup', () => {
  const { clock, seen, path } = rig();
  clock.setOff({ path: path(1, 0), name: 'Port', tow: { kind: 'pay', port: 'p' } });
  clock.confirmSetOff(path(2, 1, 0), () => { seen.moves.push('instant'); });
  assert.equal(seen.tow, 1);
  assert.equal(seen.popups.length, 0);
  assert.deepEqual(seen.moves, []);
});

test('a popup answered after the voyage under way sailed on changes nothing and says so', async () => {
  const { clock, seen, skill, path, run } = rig();
  clock.setOff({ path: path(3, 2, 1, 0), name: 'x' });
  clock.confirmSetOff(path(4, 0), noop);
  run(STEP);
  seen.popups[0].done({ isConfirmed: true, value: { picks: [] } });
  await settle();
  assert.equal(skill.record.voyage.name, 'x');
  assert.match(seen.notes.at(-1), /MOVED_ON/);
});

test('a refused start is never a move at once, but in a Golbin Raid', async () => {
  const { clock, seen, path, refuse } = rig();
  refuse(true);
  clock.confirmSetOff(path(2, 1, 0), noop);
  seen.popups[0].done({ isConfirmed: true, value: { picks: [] } });
  await settle();
  assert.deepEqual(seen.moves, []);
  assert.equal(seen.notes.length, 1);
  clock.confirmSetOff(path(2, 1, 0), noop);
  game.isGolbinRaid = true;
  seen.popups[1].done({ isConfirmed: true, value: { picks: [] } });
  await settle();
  assert.equal(seen.moves[0].to, 2);
});

/** The stores as stores.mjs prices them, over the hexes of rig: `ashore` food to keep at sea. */
const fed = (food, ashore = 0) => {
  const have = { food, fuel: 0 };
  return {
    have, refusals: [], loadable: () => (have.bank > 0 ? [{ item: 'bread', qty: have.bank }] : []), load: () => { have.food += have.bank; have.bank = 0; },
    enabled: () => true, stores: () => have, priceSteps: (h, steps) => S.planMove(h, steps, { reserve: steps.at(-1).sea ? ashore : 0 }),
    refuse(p) { this.refusals.push(p.plan.why); },
  };
};

test('a crossing one hex of sea cannot feed is refused at Set off, hex by hex as it will sail', () => {
  const stores = fed(40, 40);
  const { clock, seen, path } = rig({ sea: [1], stores });
  const p = path(2, 1, 0);
  assert.equal(clock.routeInfo(p).plan.plan.ok, true, 'one instant move could');
  const bad = clock.hexRefusal(clock.stepsAhead(p), [...p].reverse(), stores.have);
  assert.equal(bad.why, 'ashore');
  assert.equal(bad.at, 0);
  clock.confirmSetOff(p, noop);
  assert.equal(seen.popups.length, 1);
  assert.match(seen.popups[0].html, /SHORT_FOOD/);
  stores.have.food = 80;
  clock.confirmSetOff(p, noop);
  assert.match(seen.popups[1].title, /SETOFF_TITLE/);
});

test('Set off shows the food of a route that loads before leaving or on the way', () => {
  const stores = fed(0);
  const { clock, seen, path } = rig({ sea: [1, 2], stores });
  const p = path(3, 2, 1, 0);
  assert.equal(clock.routeInfo(p).plan.plan.ok, false, 'nothing aboard now');
  const need = S.planMove({ food: 9999, fuel: 0 }, clock.stepsAhead(p)).spent.food;
  assert.ok(need > 0);
  const one = { ok: true, legs: [{ from: 0, to: 3 }], depart: { stores: { food: 500 } } };
  clock.confirmSetOff(p, noop, undefined, { loads: [], split: one });
  assert.match(seen.popups[0].html, /PLAN_ROW_FOOD/);
  assert.equal(clock.routeInfo(p, one).plan.plan.spent.food, need);
  const two = { ok: true, legs: [{ from: 0, to: 2, load: { stores: { food: 300 } } }, { from: 2, to: 3 }], depart: { stores: { food: 400 } } };
  assert.equal(clock.routeInfo(p, two).plan.plan.spent.food, need, 'both legs together');
});

test('a wait for a storm keeps what the plan still has to do, over a reload: it loads, sets off, hands the plan back', () => {
  const stores = fed(0);
  stores.have.bank = 100;
  const depart = { load: true, to: { name: 'Isle', hexes: [{ q: 2, r: 0 }] }, cross: { dir: 'in', to: 'abyss' } };
  const { clock, seen, skill, state } = rig({ sea: [1], stores });
  skill.record.waiting = { walk: [{ q: 2, r: 0 }, { q: 1, r: 0 }, { q: 0, r: 0 }], name: 'Isle', chain: [], loads: [], until: 1, from: { q: 0, r: 0 }, depart };
  reload(skill);
  skill.record.gameMs = 5;
  clock.waitTick();
  assert.equal(clock.running(), true);
  assert.equal(stores.have.food, 100);
  assert.deepEqual(seen.departed, [depart]);
  assert.equal(state.clock.waitingStorm(), undefined);
});

test('the wait over with nothing left to eat, the voyage stays and says so', () => {
  const { clock, seen, skill } = rig({ sea: [1], stores: fed(0) });
  skill.record.waiting = { walk: [{ q: 2, r: 0 }, { q: 1, r: 0 }, { q: 0, r: 0 }], name: 'Isle', chain: [], loads: [], until: 1, from: { q: 0, r: 0 } };
  skill.record.gameMs = 5;
  clock.waitTick();
  assert.equal(clock.running(), false);
  assert.match(seen.notes.at(-1), /WAIT_FAILED/);
  assert.equal(skill.record.waiting, null);
});

test('held back past the clear moment, the wait goes on to the next one', () => {
  const clear = 40 * 60000;
  const { clock, seen, skill } = rig({ sea: [1], storm: (ms) => (ms < clear ? { x: 1.5, push: false, storm: {} } : undefined) });
  skill.record.waiting = { walk: [{ q: 2, r: 0 }, { q: 1, r: 0 }, { q: 0, r: 0 }], name: 'Isle', chain: [], loads: [], until: 1, from: { q: 0, r: 0 } };
  skill.record.gameMs = 5;
  clock.waitTick();
  assert.equal(clock.running(), false);
  assert.ok(skill.record.waiting.until > 5);
  assert.match(seen.notes.at(-1), /STORM_WAITING/);
});

test('back from away a leg of a standing route has no line of its own: the route has one', () => {
  const { clock, run, path } = rig();
  game._offlineInfo = { startTime: 0 };
  assert.ok(clock.setOff({ path: path(3, 2, 1, 0), name: 'x' }));
  run(1);
  assert.match(clock.offlineMessages().join('\n'), /OFFLINE_UNDERWAY/);
  const leg = rig();
  assert.ok(leg.clock.setOff({ path: leg.path(3, 2, 1, 0), name: 'x', rt: true }));
  leg.run(1);
  assert.equal(leg.clock.running(), true);
  assert.deepEqual(leg.clock.offlineMessages(), []);
});

test('a run from port to port counts its whole length, not one hex', () => {
  const { clock, state, skill, run, path } = rig();
  // From hex 0 to hex 4 in one fast-travel step, then a hex on foot.
  state.ship.stepsOf = (p) => p.slice(0, -1).map((h, i) => (Math.abs(h.q - p[i + 1].q) > 1 ? { sea: true, vessel: 'ship', fastTravel: true, hop: 4 } : { cls: 'grasslands' })).reverse();
  const way = path(5, 4, 0);
  assert.equal(clock.routeInfo(way).hexes, 5);
  assert.ok(clock.setOff({ path: way, name: 'x' }));
  for (let i = 0; i < 60000 && clock.running(); i++) run(1);
  assert.equal(skill.record.ending.hexes, 5);
  assert.equal(skill.record.receipts[0].hexes, 5);
});

test("the last voyage's ending is said again in the language of now", () => {
  const { clock, state, skill } = rig();
  const oak = { id: 'g:Oak', name: 'Oak', level: 50 };
  game.skillsById = { 'melvorD:Woodcutting': { name: 'Woodcutting', isUnlocked: true, level: 1, actions: { getObjectByID: () => oak } } };
  const c = { k: 'skill', skill: 'melvorD:Woodcutting', action: 'g:Oak' };
  skill.record.ending = { how: 'arrived', name: 'x', hexes: 1, started: 'old words', go: c, failed: [{ name: 'old words', why: 'old words', c, wk: 'MOD_VOY_PLAN_REFUSE_LEVEL', wl: 50 }, { name: 'kept', why: 'kept' }] };
  reload(skill);
  state.adrift = undefined;
  game._offlineInfo = { startTime: 0 };
  const said = clock.offlineMessages().join('\n');
  assert.doesNotMatch(said, /old words/);
  assert.match(said, /REFUSE_LEVEL/);
  assert.match(said, /Oak/);
  assert.match(said, /kept/);
});

test('nothing is loaded at a stop with Provisions off', () => {
  let on = false;
  const loaded = [];
  const { clock } = rig({ stores: { enabled: () => on, loadable: () => [{ item: 'bread', qty: 5 }], load: (item, qty) => loaded.push([item, qty]) } });
  clock.loadHere();
  assert.deepEqual(loaded, []);
  on = true;
  clock.loadHere();
  assert.deepEqual(loaded, [['bread', 5]]);
});

test('a voyage on the Abyss keeps the pieces its fares took and its abyssal XP on the receipt', () => {
  const { state, cart, clock, skill, path, run } = rig();
  skill.abyssalXP = 100;
  const move = cart.movePlayer;
  cart.movePlayer = function (p) { move.call(this, p); state.moveGp = 0; state.moveAp = 25; skill.abyssalXP += 4; };
  clock.setOff({ path: path(2, 1, 0), name: 'x' });
  run(STEP * 2);
  const [r] = clock.receipts();
  assert.deepEqual([r.ap, r.ax, r.gp, r.xp], [50, 8, 0, 0]);
  reload(skill);
  assert.equal(clock.receipts()[0].ap, 50);
});

test('a storm waited out while away is told in Welcome Back: the voyage it set off, what it stopped, or why not', () => {
  const { clock, seen, skill, state } = rig({ sea: [1], stores: fed(500) });
  const wait = { walk: [{ q: 2, r: 0 }, { q: 1, r: 0 }, { q: 0, r: 0 }], name: 'Isle', chain: [], loads: [], until: 1, from: { q: 0, r: 0 } };
  const told = () => state.awayTellers.flatMap((f) => f());
  skill.record.waiting = { ...wait };
  skill.record.gameMs = 5;
  game._isInOnlineLoop = false;
  game._offlineInfo = { startTime: 0 };
  game.activeAction = { name: 'Fishing' };
  clock.waitTick();
  assert.equal(clock.running(), true);
  const lines = told().join('\n');
  assert.match(lines, /WAIT_STOPPED .*Fishing/);
  assert.match(lines, /OFFLINE_UNDERWAY/);
  assert.deepEqual(told(), [], 'once');
  assert.deepEqual(seen.notes.filter((x) => /WAIT_/.test(x)), [], 'no notice nobody sees');
  const no = rig({ sea: [1], stores: fed(0) });
  no.skill.record.waiting = { ...wait };
  no.skill.record.gameMs = 5;
  game._isInOnlineLoop = false;
  no.clock.waitTick();
  assert.match(no.state.awayTellers.flatMap((f) => f()).join('\n'), /text-danger.*WAIT_FAILED/);
});
