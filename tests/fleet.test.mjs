// The Folk fleet in the game, against a small Worker Folks that tells of every change at once, as the real one does:
// a place set, a way of travelling set and a skill given each reach the fleet's own listeners before the call returns.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as F from '../src/fleet-model.mjs';
import { careenOf, repairPlan } from '../src/ship-model.mjs';
import { install } from '../src/fleet.mjs';

const FISHING = 'melvorD:Fishing';
const COURIER = 'voyage:Courier';
const same = (a, b) => a != null && b != null && a.q === b.q && a.r === b.r;
const NB = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, -1], [-1, 1]];
const fish = { id: 'melvorD:Raw_Shrimp', name: 'Shrimp', level: 1, realm: undefined, media: '' };

/** A straight coast (land on r <= 0, sea below), one Folk on the landing at (0, 0), and the fleet installed over them. */
function world({ storm, courier } = {}) {
  let ice = false;
  const listeners = new Map();
  const emit = (name, payload) => { for (const fn of [...(listeners.get(name) ?? [])]) fn(payload); };
  const folks = [{ id: 'folk1', name: 'Ann', place: { q: 0, r: 0 }, travel: 'idle', skillId: null, job: null }];
  const view = (f) => Object.freeze({ id: f.id, name: f.name, place: f.place === null ? null : { ...f.place }, travel: f.travel, skillId: f.skillId, job: f.job });
  const rec = (id) => folks.find((f) => f.id === id);
  const assign = (id, skillId) => {
    const f = rec(id);
    let tell = () => {};
    if (skillId !== null && f.travel !== 'idle') { f.travel = 'idle'; tell = () => emit('folkMoved', { folk: view(f) }); }
    const previous = f.skillId;
    if (previous !== skillId) { f.skillId = skillId; emit('folkAssigned', { folk: view(f), previous, skillId }); }
    tell();
    return true;
  };
  const api = {
    folks: () => folks.map(view),
    folkById: (id) => { const f = rec(id); return f === undefined ? undefined : view(f); },
    setPlace: (id, hex) => { const f = rec(id); if (f === undefined) return false; if (same(f.place, hex)) return true; f.place = { q: hex.q, r: hex.r }; emit('folkMoved', { folk: view(f) }); return true; },
    // Set walking, a Folk loses its skill first, and both are told before this returns.
    setTravel: (id, travel) => { const f = rec(id); if (f === undefined) return false; if (f.travel === travel) return true; if (travel !== 'idle' && f.skillId !== null) assign(id, null); f.travel = travel; emit('folkMoved', { folk: view(f) }); return true; },
    assign,
    skills: () => [{ id: FISHING, holder: folks.find((f) => f.skillId === FISHING)?.id ?? null }],
    on: (name, fn) => { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name).add(fn); },
    refresh: () => {},
  };
  globalThis.getLangString = (k) => k;
  globalThis.templateLangString = (k) => k;
  globalThis.game = {
    _isInOnlineLoop: true,
    fishing: { level: 99, isActive: false, activeFish: undefined, name: 'Fishing', stop() { this.isActive = false; return true; }, actions: { allObjects: [fish], getObjectByID: (id) => (id === fish.id ? fish : undefined) } },
    notifications: { createErrorNotification: () => {}, createSuccessNotification: () => {}, createInfoNotification: () => {} },
  };
  // A port's own hex is water with a quay, at (20, 1).
  const terr = (q, r) => (Math.abs(q) > 200 || Math.abs(r) > 30 ? undefined : r <= 0 ? { q, r, t: 'grasslands' } : ice ? { q, r, t: 'snowlands', ice: true, was: 'water' } : { q, r, t: 'water', shore: r, ...(q === 20 && r === 1 ? { f: ['port'] } : {}) });
  const t = { clock: 1000000 };
  const record = { fleet: [] };
  const relocated = [];
  const refusals = [];
  let canStart = true;
  const stormAsk = [];
  const state = {
    active: () => true, folksGuarded: true, folksApi: () => api,
    voyageSkill: () => ({ record, renderQueue: {}, level: 99 }),
    gameNow: () => t.clock,
    terrain: { get: terr, neighbours: (q, r) => NB.map(([dq, dr]) => terr(q + dq, r + dr)).filter((x) => x !== undefined) },
    position: () => ({ q: 0, r: 0 }),
    folkWorkAt: (_f, _s, _a, hex) => (hex.r >= 2 ? undefined : 'not here'),
    planner: { startable: () => true, startAction: (_s, what) => { if (!canStart) return false; globalThis.game.fishing.isActive = true; globalThis.game.fishing.activeFish = what; return true; } },
    couriers: { relocate: (id, hex) => relocated.push({ id, q: hex.q, r: hex.r }), hasRoute: () => courier?.route === true, holds: () => courier?.job === true },
    weather: { stormAt: (q, r, ms, m) => { stormAsk.push(m); return storm?.(q, r); } },
    refused: (text) => { refusals.push(text); },
  };
  const loaded = [];
  const ctx = { getResourceUrl: (x) => x, onCharacterSelectionLoaded: (fn) => loaded.push(fn), onCharacterLoaded: (fn) => loaded.push(fn) };
  const terrainMod = { mapDist: (a, b) => (Math.abs(a.q - b.q) + Math.abs(a.r - b.r) + Math.abs(a.q - b.q + a.r - b.r)) / 2 };
  const fleet = install(ctx, { state, F, shipModel: { careenOf, repairPlan, isSea: (r) => r?.t === 'water', isPort: (r) => r?.f?.includes('port') === true }, terrainMod, helpLayout: {}, menuPlace: () => {}, shortNumber: String, log: () => {} });
  const load = () => loaded.forEach((fn) => fn());
  load();
  /** Lets `ms` pass, a look of the fleet's every 20 ticks as in the game. */
  const run = (ms, step = 5000) => { for (let i = 0; i < ms / step; i += 1) { t.clock += step; fleet.tick(); } };
  return { fleet, api, state, folks, record, run, load, relocated, refusals, freeze: (on) => { ice = on; }, allowStart: (on) => { canStart = on; }, stormAsk, boat: () => fleet.list()[0], folk: () => api.folkById('folk1') };
}

test('rowed out, the boat stays on its water with its Folk fishing from it', () => {
  const w = world();
  w.fleet.dev.give('fishing');
  assert.equal(w.fleet.putOut('f1', 'folk1', fish.id), true);
  assert.equal(w.folk().travel, 'walking');
  assert.equal(w.boat().row.to, 'out');
  w.run(F.ROW_MS * 1.5);
  assert.deepEqual({ q: w.boat().q, r: w.boat().r }, w.folk().place, 'mid row the Folk is where its boat is');
  assert.ok(w.boat().row !== undefined);
  w.run(F.ROW_MS * 3);
  const b = w.boat();
  assert.equal(b.row, undefined);
  assert.equal(b.crew, 'folk1', 'its own arrival does not empty the boat');
  assert.equal(F.isBeached(b), false);
  assert.deepEqual(w.folk().place, { q: b.q, r: b.r });
  assert.equal(w.folk().travel, 'idle');
  assert.equal(w.folk().skillId, FISHING);
  assert.equal(w.fleet.afloat(w.folk()), true);
});

test('a route kept from a Courier job it no longer holds keeps no Folk out of the fishing boat', () => {
  const kept = world({ courier: { route: true, job: false } });
  kept.fleet.dev.give('fishing');
  assert.equal(kept.fleet.putOut('f1', 'folk1', fish.id), true);
  const onJob = world({ courier: { route: true, job: true } });
  onJob.fleet.dev.give('fishing');
  assert.equal(onJob.fleet.putOut('f1', 'folk1', fish.id), false, 'a courier with a route to walk takes no fishing boat');
  assert.equal(onJob.boat().crew, null);
});

test('with the sea frozen by the landing, Put out says it is the ice', () => {
  const w = world();
  w.fleet.dev.give('fishing');
  w.freeze(true);
  w.fleet.askOut('f1');
  assert.deepEqual(w.refusals, ['MOD_VOY_FLEET_ICE_SHORE']);
  assert.equal(w.boat().crew, null);
});

test('called in, the boat rows home hex by hex and only then is its Folk ashore', () => {
  const w = world();
  w.fleet.dev.give('fishing');
  w.fleet.putOut('f1', 'folk1', fish.id);
  w.run(F.ROW_MS * 5);
  const out = { q: w.boat().q, r: w.boat().r };
  assert.equal(w.fleet.callIn('f1', { auto: true }), true);
  assert.equal(w.boat().row.to, 'home', 'the work it loses and its move are the row\'s own');
  assert.equal(w.boat().crew, 'folk1');
  assert.deepEqual(w.folk().place, out, 'not set ashore at once');
  assert.equal(w.folk().travel, 'walking');
  assert.equal(w.folk().skillId, null);
  assert.match(String(w.fleet.whereText(w.folk())), /MOD_VOY_FLEET_FOLK_ROWING_HOME/, 'its own card does not repeat its name');
  assert.match(String(w.fleet.rowingText(w.folk())), /MOD_VOY_FLEET_ROW_BUSY/, 'a refused order says why, without its name');
  w.run(F.ROW_MS * 0.5);
  assert.ok(w.boat().row !== undefined && !F.isBeached(w.boat()));
  w.run(F.ROW_MS * 4);
  assert.equal(w.boat().row, undefined);
  assert.equal(w.boat().crew, null);
  assert.equal(F.isBeached(w.boat()), true);
  assert.deepEqual(w.folk().place, { q: 0, r: 0 });
  assert.equal(w.folk().travel, 'idle');
});

test('Fishing taken from the Folk in the boat rows it home, once', () => {
  const w = world();
  w.fleet.dev.give('fishing');
  w.fleet.putOut('f1', 'folk1', fish.id);
  w.run(F.ROW_MS * 5);
  w.api.assign('folk1', null);
  assert.equal(w.boat().row.to, 'home');
  assert.equal(w.boat().crew, 'folk1');
  assert.equal(w.folk().travel, 'walking');
});

test('a Folk that walks away from a tender on its landing leaves it, and is not pulled back', () => {
  const w = world();
  w.fleet.dev.give('tender');
  assert.equal(w.fleet.takeTender('f1', 'folk1'), true);
  assert.equal(w.boat().crew, 'folk1');
  // Sent on a walk: set walking, then told to the fleet.
  w.api.setTravel('folk1', 'walking');
  w.fleet.steppedOut('folk1');
  assert.equal(w.boat().crew, null);
  w.api.setPlace('folk1', { q: 4, r: -3 });
  assert.equal(w.fleet.callIn('f1'), false, 'nobody in it: nothing to call in');
  assert.deepEqual(w.folk().place, { q: 4, r: -3 });
  assert.equal(w.folk().travel, 'walking');
});

test('a boat emptied while its Folk is elsewhere leaves that Folk where it walks', () => {
  const w = world();
  w.fleet.dev.give('tender');
  w.fleet.takeTender('f1', 'folk1');
  // Walked away by another hand, the fleet not told.
  w.folks[0].travel = 'walking';
  w.folks[0].place = { q: 6, r: -2 };
  assert.equal(w.fleet.callIn('f1'), true);
  assert.equal(w.boat().crew, null);
  assert.deepEqual(w.folk().place, { q: 6, r: -2 });
  assert.equal(w.folk().travel, 'walking');
  assert.deepEqual(w.relocated.filter((x) => x.q === 0 && x.r === 0).length, 1, 'only the handover moved its route');
});

test('a tender far along the coast rows the whole way home, in legs a save can keep', () => {
  const w = world();
  w.fleet.dev.give('tender');
  w.fleet.takeTender('f1', 'folk1');
  w.folks[0].travel = 'walking';
  w.folks[0].job = COURIER;
  w.folks[0].place = { q: 100, r: 1 };
  w.fleet.tenderMoved('folk1', { q: 100, r: 1 }, 0);
  assert.equal(w.fleet.callIn('f1', { auto: true }), true);
  const first = w.boat().row;
  assert.equal(first.road.length, F.ROW_ROAD_MAX);
  assert.ok(first.rest > 30, 'the hexes after this leg are counted');
  assert.deepEqual(F.cleanFleet(w.record.fleet)[0].row, first, 'the save keeps the leg');
  w.run(F.ROW_MS * 70, 60000);
  assert.equal(w.boat().row.to, 'home', 'the next leg began where the first ended');
  assert.equal(w.boat().row.rest, undefined);
  assert.ok(w.boat().q < 40 && w.boat().q > 0, `still on the water, at q ${w.boat().q}`);
  assert.equal(F.isBeached(w.boat()), false);
  w.run(F.ROW_MS * 40, 60000);
  assert.equal(F.isBeached(w.boat()), true);
  assert.equal(w.boat().crew, null);
  assert.deepEqual(w.folk().place, { q: 0, r: 0 });
});

test('a storm takes its toll once, through a reload too, and is asked of the world map', () => {
  let on = true;
  const w = world({ storm: () => (on ? { k: 7, born: 123456 } : undefined) });
  w.fleet.dev.give('fishing');
  w.fleet.putOut('f1', 'folk1', fish.id);
  on = false;
  w.run(F.ROW_MS * 5);
  assert.equal(w.boat().cond, 100);
  on = true;
  w.run(200000);
  assert.equal(w.boat().cond, 100 - F.STORM_WEAR);
  assert.equal(w.boat().storm, '7:123456');
  // A reload: the save is read again, and the same storm is still overhead.
  w.record.fleet = JSON.parse(JSON.stringify(w.record.fleet));
  w.load();
  w.run(200000);
  assert.equal(w.boat().cond, 100 - F.STORM_WEAR, 'charged once');
  assert.ok(w.stormAsk.length > 0 && w.stormAsk.every((m) => m === 'world'));
  // Home again, the mark goes with the row.
  w.fleet.callIn('f1', { auto: true });
  w.run(F.ROW_MS * 5);
  assert.equal(w.boat().storm, undefined);
});

test('a Folk found on the water with no boat is set ashore when the character loads', () => {
  // No boat at all: a save put back without its fleet is the very case.
  const w = world();
  w.folks.push({ id: 'folk2', name: 'Bo', place: { q: 9, r: 3 }, travel: 'idle', skillId: FISHING, job: null });
  w.folks.push({ id: 'folk3', name: 'Cy', place: { q: -4, r: 2 }, travel: 'with', skillId: null, job: null });
  w.folks.push({ id: 'folk4', name: 'Di', place: { q: 20, r: 1 }, travel: 'idle', skillId: null, job: null });
  w.load();
  w.run(200000);
  assert.deepEqual(w.api.folkById('folk4').place, { q: 20, r: 1 }, 'a port\'s hex is water with a quay: it stays');
  const bo = w.api.folkById('folk2').place;
  assert.ok(bo.r <= 0, 'on land');
  assert.ok(Math.abs(bo.q - 9) + Math.abs(bo.r - 3) <= 6, 'the nearest coast');
  assert.deepEqual(w.api.folkById('folk3').place, { q: -4, r: 2 }, 'one that is with you is yours to carry');
  assert.deepEqual(w.folk().place, { q: 0, r: 0 });
});

test('a storm stops the fishing where the boat lies, and it starts again when the storm has passed', () => {
  let on = false;
  const w = world({ storm: () => (on ? { k: 9, born: 5000 } : undefined) });
  w.fleet.dev.give('fishing');
  w.fleet.putOut('f1', 'folk1', fish.id);
  w.run(F.ROW_MS * 5);
  assert.equal(globalThis.game.fishing.isActive, true);
  on = true;
  w.run(200000);
  assert.equal(globalThis.game.fishing.isActive, false, 'stopped, as the Stop button does');
  assert.equal(w.boat().held, fish.id);
  assert.equal(w.folk().skillId, FISHING, 'it keeps Fishing');
  assert.equal(w.boat().crew, 'folk1');
  assert.deepEqual(w.fleet.workRefusal(w.folk()), { reason: 'MOD_VOY_FLEET_STORM_HOLD' }, 'and a start is refused meanwhile');
  assert.equal(F.cleanFleet(w.record.fleet)[0].held, fish.id, 'the save keeps what it fished');
  on = false;
  w.run(200000);
  assert.equal(globalThis.game.fishing.isActive, true);
  assert.equal(globalThis.game.fishing.activeFish, fish);
  assert.equal(w.boat().held, undefined);
});

test('a start refused after the storm is tried again, and the boat keeps what it fished until one takes', () => {
  let on = false;
  const w = world({ storm: () => (on ? { k: 9, born: 5000 } : undefined) });
  w.fleet.dev.give('fishing');
  w.fleet.putOut('f1', 'folk1', fish.id);
  w.run(F.ROW_MS * 5);
  on = true;
  w.run(200000);
  assert.equal(w.boat().held, fish.id);
  on = false;
  w.allowStart(false);
  w.run(200000);
  assert.equal(globalThis.game.fishing.isActive, false);
  assert.equal(w.boat().held, fish.id, 'still knows what to start');
  w.allowStart(true);
  w.run(60000);
  assert.equal(globalThis.game.fishing.isActive, false, 'not tried every look');
  w.run(5 * 60000);
  assert.equal(globalThis.game.fishing.isActive, true);
  assert.equal(w.boat().held, undefined);
});

test('without Worker Folks the page lists no boat, and the save keeps them as they were', () => {
  const w = world();
  w.fleet.dev.give('fishing');
  w.fleet.putOut('f1', 'folk1', fish.id);
  w.run(F.ROW_MS * 5);
  assert.notEqual(w.fleet.html(), '');
  const before = JSON.stringify(w.record.fleet);
  const sign = w.fleet.signature();
  w.state.folksGuarded = false;
  assert.equal(w.fleet.html(), '');
  assert.notEqual(w.fleet.signature(), sign, 'the page draws itself again');
  w.run(F.ROW_MS * 5);
  assert.equal(JSON.stringify(w.record.fleet), before);
  w.state.folksGuarded = true;
  assert.notEqual(w.fleet.html(), '');
});
