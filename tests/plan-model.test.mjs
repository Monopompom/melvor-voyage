import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../src/stores-model.mjs';
import { NAVIGATOR, navigatorBlocker, simulateLoad, splitLegs, legPath, worthLoading, travelHandover, addDrawn, routeChoices, routeByNow, pickRoute,
  portalRing, crossingFor, vesselsAt, addQuantities, addCounts, crossNext } from '../src/plan-model.mjs';
import { planLoad } from '../src/supply-model.mjs';

test('Navigator\'s Charts: owned, level, port, cost, then buyable', () => {
  const ok = { owned: false, level: NAVIGATOR.level, atPort: true, gp: NAVIGATOR.gp, items: Object.fromEntries(NAVIGATOR.items.map((x) => [x.id, x.quantity])) };
  assert.equal(navigatorBlocker(ok), undefined);
  assert.equal(navigatorBlocker({ ...ok, owned: true }), 'owned');
  assert.equal(navigatorBlocker({ ...ok, level: NAVIGATOR.level - 1 }), 'level');
  assert.equal(navigatorBlocker({ ...ok, atPort: false }), 'port');
  assert.equal(navigatorBlocker({ ...ok, gp: NAVIGATOR.gp - 1 }), 'cost');
  assert.equal(navigatorBlocker({ ...ok, items: {} }), 'cost');
});

test('loading at a stop: best food first up to the limit, then fuel, at the place\'s rate', () => {
  const bank = [{ id: 'shark', kind: 'food', unit: 200, qty: 10 }, { id: 'bread', kind: 'food', unit: 50, qty: 100 }, { id: 'logs', kind: 'fuel', unit: 1, qty: 100 }];
  const r = simulateLoad(S, { food: 100, fuel: 2 }, { food: 1000, fuel: 10 }, { food: 1, fuel: 0.5 }, bank);
  assert.deepEqual(r.stores, { food: 1000, fuel: 10 });
  assert.deepEqual(r.used.map((u) => [u.id, u.n]), [['shark', 5], ['logs', 16]]);
  assert.equal(r.bank[0].qty, 5);
  assert.equal(bank[0].qty, 10, 'the bank list handed in is not changed');
  assert.deepEqual(simulateLoad(S, { food: 0, fuel: 0 }, { food: 100, fuel: 10 }, { food: 0, fuel: 0 }, bank).used, []);
});

test('loading at a stop with local supply: the stocks in reach cap it, drawn item by item, best rate first', () => {
  const bank = [{ id: 'shark', kind: 'food', unit: 200, qty: 10 }, { id: 'bread', kind: 'food', unit: 50, qty: 100 }, { id: 'logs', kind: 'fuel', unit: 1, qty: 100 }];
  const places = [
    { key: '1,1', place: 'farm', food: 0.5, fuel: 0.5, stock: { food: 100, fuel: 1 } },
    { key: '1,2', place: 'market', food: 0.75, fuel: 0.5, stock: { food: 300, fuel: 2 } },
  ];
  const r = simulateLoad(S, { food: 0, fuel: 0 }, { food: 1000, fuel: 10 }, places, bank, planLoad);
  // sharks: 2 at the market (300 HP, stock 300), then 1 at the farm (100 HP runs to 100 past nothing left); bread: none
  assert.deepEqual(r.used.map((u) => [u.id, u.n, u.added]), [['shark', 3, 400], ['logs', 6, 3]]);
  assert.deepEqual(r.stores, { food: 400, fuel: 3 });
  assert.equal(places[1].stock.food, 300, 'the stocks handed in are not changed');
  // without planLoad an array is no rates: nothing loads (the old callers hand in rates)
  assert.deepEqual(simulateLoad(S, { food: 0, fuel: 0 }, { food: 1000, fuel: 10 }, places, bank).used, []);
  // what each place gave, for the stops after it
  assert.deepEqual(r.drawn, { '1,2': { food: 300, fuel: 2 }, '1,1': { food: 100, fuel: 1 } });
  assert.deepEqual(addDrawn(r.drawn, { '1,2': { food: 5 } }), { '1,2': { food: 305, fuel: 2 }, '1,1': { food: 100, fuel: 1 } });
});

test('legs: two stops in reach of one place share its stock (build .520: the second counted all of it again)', () => {
  // Steps cost 100 food; one port (key "p") in reach of hexes 2 and 4 holds 300 HP; the stores hold 200.
  const price = (have, from, to) => (have.food >= (to - from) * 100 ? { ok: true, food: have.food - (to - from) * 100, fuel: have.fuel } : { ok: false, why: 'food', at: 0 });
  const seen = [];
  const loadAt = (i, have, bank, taken) => {
    if (i !== 2 && i !== 4) return undefined;
    seen.push([i, taken?.p?.food ?? 0]);
    const port = [{ key: 'p', place: 'port', food: 1, fuel: 1, stock: { food: 300 - (taken?.p?.food ?? 0), fuel: 0 } }];
    return { ...simulateLoad(S, have, { food: 1000, fuel: 10 }, port, bank, planLoad), place: 'port' };
  };
  const r = splitLegs(6, { food: 200, fuel: 0 }, [{ id: 'fish', kind: 'food', unit: 100, qty: 50 }], price, loadAt);
  // hex 2 takes the port's 300; hex 4 finds nothing left, so the trip can't be paid
  assert.equal(r.ok, false);
  assert.deepEqual(r.legs.map((l) => [l.to, l.load?.stores.food]), [[2, 300]]);
  assert.deepEqual(seen.at(-1), [4, 300]);
});

// A toy route: each step costs 1 food; loading places refill to 5.
const toy = (places) => ({
  price: (have, from, to) => (have.food >= to - from ? { ok: true, food: have.food - (to - from), fuel: have.fuel } : { ok: false, why: 'food', at: have.food }),
  loadAt: (i, have, bank) => (places.includes(i) && bank > 0 && have.food < 5 ? { stores: { food: 5, fuel: have.fuel }, bank: bank - 1, used: [{ id: 'x', n: 1 }], place: 'port' } : undefined),
});

test('legs: a stop that would load under one unit is no stop', () => {
  assert.equal(worthLoading(undefined), false);
  assert.equal(worthLoading({ used: [] }), false);
  assert.equal(worthLoading({ used: [{ id: 'x', n: 1, kind: 'fuel', added: 0.06 }] }), false);
  assert.equal(worthLoading({ used: [{ id: 'x', n: 1, kind: 'fuel', added: 0.06 }, { id: 'y', n: 1, kind: 'food', added: 20 }] }), true);
  // A place with a near-full tank is passed by: the one leg goes on to the next place.
  const price = (have, from, to) => (have.food >= to - from ? { ok: true, food: have.food - (to - from), fuel: have.fuel } : { ok: false, why: 'food', at: have.food });
  const loadAt = (i, have, bank) => (i === 2 ? { stores: { food: have.food, fuel: have.fuel + 0.06 }, bank, used: [{ id: 'x', n: 1, kind: 'fuel', added: 0.06 }], place: 'port' }
    : i === 3 && have.food < 5 ? { stores: { food: 5, fuel: have.fuel }, bank: bank - 1, used: [{ id: 'y', n: 1, kind: 'food', added: 5 }], place: 'port' } : undefined);
  const r = splitLegs(6, { food: 4, fuel: 0 }, 9, price, loadAt);
  assert.equal(r.ok, true);
  assert.deepEqual(r.legs.map((l) => [l.from, l.to]), [[0, 3], [3, 6]]);
});

test('legs: one leg when the stores pay the whole way', () => {
  const { price, loadAt } = toy([2]);
  const r = splitLegs(4, { food: 5, fuel: 0 }, 9, price, loadAt);
  assert.equal(r.ok, true);
  assert.deepEqual(r.legs, [{ from: 0, to: 4 }]);
  assert.equal(r.have.food, 1);
});

test('legs: cut at the farthest loading place reached, refilled there', () => {
  const { price, loadAt } = toy([2, 4, 7]);
  const r = splitLegs(10, { food: 5, fuel: 0 }, 9, price, loadAt);
  assert.equal(r.ok, true);
  assert.deepEqual(r.legs.map((l) => [l.from, l.to]), [[0, 4], [4, 7], [7, 10]]);
  assert.equal(r.have.food, 2);
});

test('legs: a nearly empty far place is passed for a nearer full one (build .792)', () => {
  // Each step costs 1 food. Hex 3 refills to 9; hex 6 has only 1 left. Starting with 7 food, the far place is
  // reached first and leaves too little for the last 5 steps: the nearer place gives the way.
  const price = (have, from, to) => (have.food >= to - from ? { ok: true, food: have.food - (to - from), fuel: 0 } : { ok: false, why: 'food', at: have.food });
  const loadAt = (i, have, bank) => (i === 3 && have.food < 9 ? { stores: { food: 9, fuel: 0 }, bank, used: [{ id: 'x', n: 1, added: 9 - have.food }], place: 'farm' }
    : i === 6 ? { stores: { food: have.food + 1, fuel: 0 }, bank, used: [{ id: 'x', n: 1, added: 1 }], place: 'farm' } : undefined);
  const r = splitLegs(11, { food: 7, fuel: 0 }, 9, price, loadAt);
  assert.equal(r.ok, true);
  assert.deepEqual(r.legs.map((l) => [l.from, l.to]), [[0, 3], [3, 11]]);
  assert.equal(r.have.food, 1);
  // With no way at all, the refusal is the farthest-first one: its stop and where it ran short.
  const bad = splitLegs(14, { food: 7, fuel: 0 }, 9, price, loadAt);
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.legs.map((l) => [l.from, l.to]), [[0, 6]]);
  assert.equal(bad.why, 'food');
});

test('legs: loading where you stand first; refused with no place to load', () => {
  const { price, loadAt } = toy([0, 5]);
  const r = splitLegs(8, { food: 1, fuel: 0 }, 9, price, loadAt);
  assert.equal(r.ok, true);
  assert.ok(r.depart !== undefined);
  assert.deepEqual(r.legs.map((l) => [l.from, l.to]), [[0, 5], [5, 8]]);
  const bad = splitLegs(8, { food: 3, fuel: 0 }, 9, toy([]).price, toy([]).loadAt);
  assert.equal(bad.ok, false);
  assert.equal(bad.why, 'food');
  assert.equal(bad.legs.length, 0);
  const empty = splitLegs(8, { food: 3, fuel: 0 }, 0, toy([2]).price, toy([2]).loadAt);
  assert.equal(empty.ok, false, 'a loading place with nothing in the bank is no stop');
});

test('save v9: Navigator\'s Charts start unbought and stay bought', async () => {
  const { loadSave, serializeSave, defaultSave, SAVE_VERSION } = await import('../src/voyage-model.mjs');
  const old = { ...defaultSave(), v: 8 };
  delete old.navigator;
  const { save, report } = loadSave(JSON.stringify(old));
  assert.deepEqual(report.applied, Array.from({ length: SAVE_VERSION - 8 }, (_, i) => 8 + i));
  assert.equal(save.navigator, false);
  const bought = loadSave(serializeSave({ ...save, navigator: true })).save;
  assert.equal(bought.navigator, true);
  assert.equal(loadSave(JSON.stringify({ ...save, navigator: 'yes' })).save.navigator, false);
});

test('the Navigator milestone level is the unlock level', async () => {
  const { NAVIGATOR_LEVEL } = await import('../src/voyage-model.mjs');
  assert.equal(NAVIGATOR.level, NAVIGATOR_LEVEL);
});

test('a leg keeps its share of the route\'s vessel modes (build .313)', () => {
  // walk start first: hexes a..e; the game path is destination first, its modes one per step (into path[i]).
  const walk = ['a', 'b', 'c', 'd', 'e'];
  const modes = [{ m: 'ship' }, { m: 'ship' }, { m: 'boat' }, undefined]; // into e, d, c, b
  const whole = legPath(walk, 0, 4, modes);
  assert.deepEqual([...whole], ['e', 'd', 'c', 'b', 'a']);
  assert.deepEqual(whole.voyageModes, modes);
  const first = legPath(walk, 0, 2, modes); // a -> c: steps into b, c
  assert.deepEqual([...first], ['c', 'b', 'a']);
  assert.deepEqual(first.voyageModes, [{ m: 'boat' }, undefined]);
  const second = legPath(walk, 2, 4, modes); // c -> e: steps into d, e
  assert.deepEqual([...second], ['e', 'd', 'c']);
  assert.deepEqual(second.voyageModes, [{ m: 'ship' }, { m: 'ship' }]);
  assert.equal(legPath(walk, 0, 4, undefined).voyageModes, undefined);
});

test('the map\'s Travel keeps the plan: the route on the plan\'s own way, the pick on another way, nothing elsewhere', () => {
  const hex = (q, r) => ({ q, r });
  const planHexes = [hex(5, 5), hex(9, 2)];
  const planPath = [hex(5, 5), hex(4, 5), hex(3, 5), hex(2, 5)];
  // The same hexes, other objects (the map's selection and the plan each compute their own path).
  assert.equal(travelHandover(planHexes, planPath.map((h) => hex(h.q, h.r)), planPath), 'route');
  assert.equal(travelHandover(planHexes, [hex(5, 5), hex(4, 6), hex(3, 5), hex(2, 5)], planPath), 'pick');
  assert.equal(travelHandover(planHexes, [hex(5, 5), hex(4, 5), hex(3, 5), hex(2, 5), hex(1, 5)], planPath), 'pick');
  // Another of the plan's places, which the plan's route doesn't go to: the pick only.
  assert.equal(travelHandover(planHexes, [hex(9, 2), hex(8, 3), hex(2, 5)], planPath), 'pick');
  // A plan with no route of its own (uncharted, no way) still hands over its pick.
  assert.equal(travelHandover(planHexes, planPath, undefined), 'pick');
  // Anywhere else, or no path: untouched.
  assert.equal(travelHandover(planHexes, [hex(4, 5), hex(3, 5), hex(2, 5)], planPath), 'none');
  assert.equal(travelHandover(planHexes, [], planPath), 'none');
  assert.equal(travelHandover(planHexes, undefined, planPath), 'none');
});

test('route choices: none with the rules off, no fastest without Timed travel', () => {
  assert.deepEqual(routeChoices({ rules: false, timed: true }), []);
  assert.deepEqual(routeChoices({ rules: true, timed: false }), ['cheap', 'hexes']);
  assert.deepEqual(routeChoices({ rules: true, timed: true }), ['cheap', 'fast', 'hexes']);
});
test('a saved route choice not on offer falls back to the cheapest', () => {
  assert.equal(routeByNow('fast', { rules: true, timed: true }), 'fast');
  assert.equal(routeByNow('fast', { rules: true, timed: false }), 'cheap');
  assert.equal(routeByNow('hexes', { rules: false, timed: true }), 'cheap');
  assert.equal(routeByNow(undefined, { rules: true, timed: true }), 'cheap');
});
test('the chosen route replaces the cheapest only when it really beats it', () => {
  const cheap = { dest: 'a', path: [1, 2, 3], ms: 100 };
  const faster = { dest: 'b', path: [1, 2, 3, 4], ms: 90 };
  const tied = { dest: 'c', path: [1, 2], ms: 100 };
  const slower = { dest: 'd', path: [1], ms: 120 };
  const byMs = (r) => r.ms;
  assert.deepEqual(pickRoute(cheap, faster, byMs), { ...faster, same: false });
  assert.deepEqual(pickRoute(cheap, tied, byMs), { ...cheap, same: true });
  assert.deepEqual(pickRoute(cheap, slower, byMs), { ...cheap, same: true });
  assert.deepEqual(pickRoute(cheap, undefined, byMs), { ...cheap, same: true });
});

test('the map\'s Travel takes the plan only on the plan\'s own map', () => {
  const path = [{ q: 2, r: 2 }, { q: 1, r: 2 }];
  assert.equal(travelHandover([{ q: 2, r: 2 }], path, path), 'route');
  assert.equal(travelHandover([{ q: 2, r: 2, m: 'abyss' }], path, path), 'none');
  assert.equal(travelHandover([{ q: 2, r: 2, m: 'abyss' }], path, path, 'abyss'), 'route');
  assert.equal(travelHandover([{ q: 2, r: 2 }], path, path, 'abyss'), 'none');
});

test('the portal is used from its hex and the six around it, on its own map', () => {
  const world = portalRing({ q: 2, r: 26 });
  assert.equal(world.length, 7);
  assert.deepEqual(world[0], { q: 2, r: 26 });
  assert.ok(world.every((h) => h.m === undefined && Math.max(Math.abs(h.q - 2), Math.abs(h.r - 26), Math.abs(h.q - 2 + h.r - 26)) <= 1));
  const abyss = portalRing({ q: 3, r: 0 }, 'abyss');
  assert.ok(abyss.every((h) => h.m === 'abyss'));
  assert.equal(new Set(abyss.map((h) => `${h.q},${h.r}`)).size, 7);
});

test('a crossing only for a target wholly on the other map, and only with the portal there', () => {
  const abyssHex = { q: 5, r: 2, m: 'abyss' };
  const worldHex = { q: 10, r: 10 };
  assert.deepEqual(crossingFor([abyssHex], undefined, true), { dir: 'in', to: 'abyss', hexes: [abyssHex] });
  assert.deepEqual(crossingFor([worldHex], 'abyss', true), { dir: 'out', to: undefined, hexes: [worldHex] });
  assert.equal(crossingFor([abyssHex, worldHex], undefined, true), undefined, 'a hex on this map: the plan stays here');
  assert.equal(crossingFor([abyssHex], 'abyss', true), undefined);
  assert.equal(crossingFor([abyssHex], undefined, false), undefined, 'no Into the Abyss: no crossing');
  assert.equal(crossingFor([], undefined, true), undefined);
});

test('the vessels on the far side: the ship on the spot with the boat on deck, or the boat alone', () => {
  const spot = { q: 4, r: 0, m: 'abyss' };
  const boat = { q: 1, r: 25, hull: 2, cond: 80 };
  const ship = { q: 3, r: 24, hull: 1, cond: 60 };
  const both = vesselsAt(boat, ship, spot);
  assert.deepEqual(both.ship, { q: 4, r: 0, m: 'abyss', hull: 1, cond: 60 });
  assert.deepEqual(both.boat, { q: 4, r: 0, m: 'abyss', hull: 2, cond: 80, aboard: true });
  assert.deepEqual(boat, { q: 1, r: 25, hull: 2, cond: 80 }, 'the saved boat is not changed');
  assert.deepEqual(vesselsAt(boat, null, spot), { boat: { q: 4, r: 0, m: 'abyss', hull: 2, cond: 80, aboard: false }, ship: null });
  const home = vesselsAt({ ...boat, m: 'abyss', aboard: true }, { ...ship, m: 'abyss' }, { q: 2, r: 27 });
  assert.equal(home.ship.m, undefined, 'back on the world map the map mark goes');
  assert.equal(home.boat.aboard, true);
  assert.deepEqual(vesselsAt(undefined, undefined, spot), { boat: undefined, ship: undefined });
});

test('two legs add up: costs by currency or item, counts and wear by vessel', () => {
  const gp = { id: 'gp' };
  const ap = { id: 'ap' };
  const a = [{ currency: gp, quantity: 100 }];
  const b = [{ currency: ap, quantity: 750 }, { currency: gp, quantity: 50 }];
  const sum = addQuantities(a, b, 'currency');
  assert.deepEqual(sum.map((x) => [x.currency.id, x.quantity]), [['gp', 150], ['ap', 750]]);
  assert.equal(a[0].quantity, 100, 'the lists handed in are not changed');
  assert.deepEqual(addQuantities(undefined, [], 'item'), []);
  const c = addCounts({ land: 2, sea: 3, hops: 0, wear: 4, wears: { boat: 4, ship: 0 } }, { land: 1, sea: 0, hops: 1, wear: 2, wears: { boat: 0, ship: 2 } });
  assert.deepEqual(c, { land: 3, sea: 3, hops: 1, wear: 6, wears: { boat: 4, ship: 2 } });
  assert.deepEqual(addCounts(undefined, { land: 1, sea: 0, hops: 0, wear: 0, wears: { boat: 0, ship: 0 } }).land, 1);
});

test('a crossing under way: wait while sailing, step at the portal, plan on once across, else give up', () => {
  const pending = { dir: 'in', to: 'abyss' };
  assert.equal(crossNext({ pending, running: true, m: undefined, near: true }), 'wait');
  assert.equal(crossNext({ pending, offline: true, m: undefined, near: true }), 'wait');
  assert.equal(crossNext({ pending, m: undefined, near: true }), 'step');
  assert.equal(crossNext({ pending, m: undefined, near: false }), 'drop', 'stopped short of the portal');
  assert.equal(crossNext({ pending, m: 'abyss', near: false }), 'on');
  assert.equal(crossNext({ pending: { dir: 'out', to: undefined }, m: 'abyss', near: true }), 'step');
  assert.equal(crossNext({ pending: undefined, m: undefined, near: true }), 'drop');
});
