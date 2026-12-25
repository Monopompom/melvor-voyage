// Couriers in the game (src/courier.mjs) against a fake Worker Folks and stores: a hurt courier heals only on the food
// its way leaves over (worked out once a leg), the Abyss's roads are priced and spoiled on the Abyss, and a deleted route
// lets a courier that stood waiting go at once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/courier-model.mjs';
import * as W from '../src/walk-model.mjs';
import * as H from '../src/haul-model.mjs';
import { install } from '../src/courier.mjs';

globalThis.getLangString = (k) => k;
globalThis.templateLangString = (k, v) => `${k} ${JSON.stringify(v)}`;
globalThis.numberWithCommas = (n) => `${n}`;
globalThis.HexCoords = class { constructor(q, r) { this.q = q; this.r = r; } };
globalThis.OfflineProgressElement = class {};

const FOOD = 10;
/** A row of grass along r = 0, on both maps, with places to load only at `load`. `bankFood` is what the bank holds. */
function setup({ m, hp = 100, stops = [0, 6], at = 0, load = [0], bankFood = Infinity, short = { place: false } } = {}) {
  globalThis.game = { gp: { amount: 0 }, shop: { purchases: { getObjectByID: (id) => ({ id, name: id }) }, getPurchaseCount: () => 1 }, items: { getObjectByID: () => undefined }, bank: { getQty: () => 0 }, skills: { getObjectByID: () => undefined } };
  const hex = (q) => ({ q, r: 0, ...(m === undefined ? {} : { m }) });
  const folk = { id: 'c', name: 'Cora', travel: 'walking', place: hex(at), job: M.COURIER_JOB, hp, maxHp: 100, tier: 'Trainee' };
  const s = { folk, packs: 0, maps: new Set(), bankFood, healed: 0, clock: 1000 };
  let job;
  const api = {
    version: 17, folks: () => [folk], folkById: (id) => (id === 'c' ? folk : undefined), carryTake: () => ({}), carryGive: () => ({}), carryToBank: () => ({ items: [] }), carryInputsPlan: () => undefined,
    room: () => null, registerJob: (j) => { job = j; }, on: () => {}, setPlace: (_id, p) => { folk.place = p; }, setTravel: (_id, x) => { folk.travel = x; }, setJob: () => {},
    heal: (_id, n) => { folk.hp = Math.min(folk.maxHp, folk.hp + n); s.healed += n; return folk.hp; },
  };
  const see = (x) => { s.maps.add(x.m ?? 'world'); };
  const state = {
    folksGuarded: true, folksApi: () => api, folksMapOk: () => true, active: () => true, settings: {}, abyss: {}, onAbyss: () => m === 'abyss', mapM: () => m, mOf: (h) => (h?.m === 'abyss' ? 'abyss' : undefined),
    gameNow: () => s.clock, voyageSkill: () => ({ record: s.record }), terrain: { for: () => undefined, get: () => undefined }, position: () => hex(at),
    outposts: { list: () => [] },
    walks: {
      groundOn: () => (q, r) => (r === 0 && q >= -9 && q <= 9 ? 'grasslands' : undefined),
      stepCost: () => ({ food: FOOD, fuel: 0 }),
      packFor: (steps) => { s.packs += 1; (steps ?? []).forEach(see); return { food: (steps ?? []).length * FOOD, fuel: 0 }; },
    },
    stores: {
      enabled: () => true,
      sourcesAt: (h) => { see(h); return load.includes(h.q) ? [{}] : []; },
      packRoad: (h, need, have, min) => {
        see(h);
        const was = have?.food ?? 0;
        const add = Math.min(s.bankFood, Math.max(0, need.food - was));
        if (was + add < (min ?? need).food) return undefined;
        s.bankFood -= add;
        return { food: was + add, fuel: 0 };
      },
      packAfter: (p, step, cost) => { see(step); return { food: Math.max(0, p.food - cost.food), fuel: 0 }; },
      shortAmounts: (food) => `${food}`, roadShort: () => short,
    },
  };
  s.state = state;
  s.record = { couriers: { c: M.newCourier(stops.map((q) => ({ kind: 'bank', q, r: 0, ...(m === undefined ? {} : { m }) })), { q: at, r: 0 }, m) } };
  let ready;
  s.courier = install({ patch: () => ({ after: () => {} }), getResourceUrl: (x) => x, onCharacterSelectionLoaded: (fn) => { ready = fn; }, onCharacterLoaded: () => {} }, { state, M, W, H, N: { shortNumber: (n) => `${n}` }, rules: {}, log: (...a) => { const e = a.find((x) => x instanceof Error); if (e !== undefined) throw e; } });
  ready();
  s.mine = () => s.record.couriers.c;
  s.look = (ms = M.LOOK_MS) => { s.clock += ms; return job.work(folk, ms, { offline: true }); };
  return s;
}

test('a deleted route on the other map does not bind the courier: its next route is where it stands', () => {
  const s = setup();
  s.record.couriers.c = { ...M.newCourier([{ kind: 'bank', q: 4, r: 0, m: 'abyss' }, { kind: 'bank', q: 6, r: 0, m: 'abyss' }], { q: 4, r: 0 }, 'abyss'), retired: true };
  assert.equal(s.courier.courierMap('c'), undefined);
  s.record.couriers.c.retired = undefined;
  assert.equal(s.courier.courierMap('c'), 'abyss');
});

test('healing on the road never eats the food the rest of the way needs', () => {
  const s = setup({ hp: 50, stops: [-1, 9], load: [] });
  // Seven hexes to walk (the stop is done from a hex away), with food for eight.
  Object.assign(s.mine(), { from: { q: 1, r: 0 }, next: 1, pack: { food: 8 * FOOD, fuel: 0 } });
  delete s.mine().topping;
  s.look(1);
  const { road } = s.mine();
  assert.equal(road.length, 7);
  const before = s.packs;
  s.look(road[0].ms - 1);
  assert.equal(s.mine().pack.food, 6 * FOOD, 'the spare hex\'s food healed on the first');
  assert.ok(s.healed > 0);
  const healed = s.healed;
  for (let i = 1; i < 6; i += 1) s.look(road[i].ms);
  assert.equal(s.mine().reached, 6);
  assert.equal(s.mine().pack.food, FOOD, 'the last hex still has its food');
  assert.equal(s.healed, healed);
  assert.ok(s.packs - before <= 1, `the way was priced ${s.packs - before} times`);
});

test('the Abyss: its road is packed, eaten and spoiled as Abyss hexes', () => {
  for (const m of ['abyss', undefined]) {
    const s = setup({ m, hp: 50 });
    for (let i = 0; i < 40; i += 1) s.look(600000);
    assert.deepEqual([...s.maps], [m ?? 'world']);
  }
});

test('the Crew row says what a stuck courier waits for, and where it is going again once it leaves', () => {
  const s = setup({ bankFood: 0 });
  s.look();
  assert.match(s.courier.rows()[0].line, /MOD_VOY_COURIER_NO_FOOD/);
  assert.equal(s.courier.rows()[0].warn, true);
  s.bankFood = Infinity;
  s.look(60000);
  assert.match(s.courier.rows()[0].line, /MOD_VOY_COURIER_NEXT/);
  assert.equal(s.courier.rows()[0].warn, false);
});

test('a courier on foot whose only stop besides its bank is out in a boat says so, in its row and in the editor', () => {
  const s = setup();
  const api = s.state.folksApi();
  const boyd = { id: 'b', name: 'Boyd', travel: 'idle', place: { q: 3, r: 1 }, job: null };
  const own = api.folkById;
  api.folkById = (id) => (id === 'b' ? boyd : own(id));
  const stops = [{ kind: 'bank', q: 0, r: 0 }, { kind: 'folk', id: 'b' }];
  s.record.couriers.c = M.newCourier(stops, { q: 0, r: 0 });
  let afloat = true;
  let tender;
  s.state.fleet = { afloat: (f) => afloat && f.id === 'b', tenderOf: () => tender, tenderStand: (h) => h, tenderRoad: () => undefined, tenderHold: () => undefined, tenderMoved: () => {} };
  assert.match(s.courier.rows()[0].line, /MOD_VOY_COURIER_AFLOAT/);
  assert.equal(s.courier.rows()[0].warn, true);
  assert.deepEqual(s.courier.preview('c', stops).legs.map((l) => [l.state, l.afloat === true]), [['away', true], ['ok', false]],
    'the leg out to the boat; the way back starts where it never left');
  assert.equal(s.courier.preview('c', stops).legs[1].unreached, true, 'so the editor gives that leg no line');
  // In a tender it reaches the boat: no such line. Ashore again, the Folk is a stop like any other.
  tender = { id: 't1' };
  assert.doesNotMatch(s.courier.rows()[0].line, /MOD_VOY_COURIER_AFLOAT/);
  tender = undefined;
  afloat = false;
  boyd.place = { q: 3, r: 0 };
  assert.match(s.courier.rows()[0].line, /MOD_VOY_COURIER_NEXT/);
  assert.equal(s.courier.preview('c', stops).legs.some((l) => l.afloat === true || l.unreached === true), false);
});

test('waiting on the places here, the line names what they lack, not all the way needs', () => {
  const s = setup({ bankFood: 0, short: { place: true, ms: 60000, short: { food: 7, fuel: 0 } } });
  assert.match(s.look(), /MOD_VOY_COURIER_NO_FOOD_PLACE \{"amounts":"7"/);
});

test('a new courier with nothing in the bank stands where it can load, and a deleted route lets it go', () => {
  const s = setup({ bankFood: 0, stops: [6, -5] });
  assert.match(s.look(), /MOD_VOY_COURIER_NO_FOOD/);
  assert.deepEqual(M.hexOf(s.mine()), { q: 0, r: 0 });
  assert.match(s.look(), /MOD_VOY_COURIER_NO_FOOD/, 'it looks again in a while');
  s.courier.deleteRoute('c');
  assert.equal(s.mine().retired, true);
  assert.equal(s.mine().next, 1, 'the nearer bank stop');
  assert.equal(s.look(), '', 'on its way at once');
  for (let i = 0; i < 50 && s.mine() !== undefined; i += 1) s.look(600000);
  assert.equal(s.mine(), undefined, 'unloaded, the route is gone');
  assert.ok(s.folk.place.q <= -4);
});

test('a courier a band holds stays held through a deleted route and a new one, until the fight is answered', () => {
  const s = setup();
  s.state.encounters = { courierMet: () => ({ id: 'c' }) };
  Object.assign(s.mine(), { held: 500, lent: 'jab', pack: { food: 100, fuel: 0 } });
  s.courier.deleteRoute('c');
  assert.equal(s.courier.setRoute('c', [{ kind: 'bank', q: 0, r: 0 }, { kind: 'bank', q: 6, r: 0 }]), undefined);
  assert.deepEqual([s.mine().held, s.mine().lent, s.mine().retired], [500, 'jab', undefined]);
  s.look(3600000);
  assert.deepEqual(M.hexOf(s.mine()), { q: 0, r: 0 }, 'it has not moved');
  s.courier.bandDone('c', 'run');
  assert.equal(s.mine().held, undefined);
  assert.equal(s.mine().lag, M.PACKET_HEX_MS, 'Run still costs a hex of time');
  // A route set anew with no band about brings no card and no hold along.
  s.courier.deleteRoute('c');
  s.courier.setRoute('c', [{ kind: 'bank', q: 0, r: 0 }, { kind: 'bank', q: 6, r: 0 }]);
  assert.deepEqual([s.mine().held, s.mine().lent, s.mine().lag], [undefined, undefined, M.PACKET_HEX_MS]);
});

test('a courier whose full load finds no bank slot waits at the bank and says so, and goes on once there is room', () => {
  const s = setup({ stops: [0, 6] });
  const api = s.state.folksApi();
  const told = [];
  s.state.haul = { tellLeft: (id, name, left) => told.push(left.length), leftLine: (left) => `left ${left.length}` };
  let slot = false;
  const haul = [{ itemId: 'gem', qty: 5, ms: 100 }];
  api.room = () => (slot ? { sizeMs: 100, usedMs: 0, haul: [], stock: [] } : { sizeMs: 100, usedMs: 100, haul, stock: [] });
  api.carryToBank = () => ({ items: [], left: slot ? [] : haul });
  assert.equal(s.look(600000), 'left 1');
  const at = M.hexOf(s.mine());
  assert.equal(s.look(600000), 'left 1');
  assert.deepEqual(M.hexOf(s.mine()), at, 'it stands at the bank');
  assert.ok(told.length >= 2 && told.every((n) => n === 1));
  slot = true;
  s.look(600000);
  s.look(600000);
  assert.notDeepEqual(M.hexOf(s.mine()), at, 'on its way again');
  assert.ok(!told.slice(-1)[0], 'the load went in');
});

test('a line is fetched only by a courier on the job; off it the line stays carried', () => {
  const s = setup();
  game.skills = { getObjectByID: () => ({ level: M.CARRIED_LINK_HIRING }) };
  s.record.couriers.c.stops = [{ kind: 'bank', q: 0, r: 0 }, { kind: 'folk', id: 'x' }, { kind: 'folk', id: 'y' }];
  assert.deepEqual([s.courier.carries('x', 'y'), s.courier.fetches('x', 'y')], [true, true]);
  s.folk.job = null;
  assert.deepEqual([s.courier.carries('x', 'y'), s.courier.fetches('x', 'y')], [true, false]);
});
