import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../src/stores-model.mjs';
import { NAVIGATOR, navigatorBlocker, simulateLoad, splitLegs, legPath, worthLoading, travelHandover, addDrawn, routeChoices, routeByNow, pickRoute } from '../src/plan-model.mjs';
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
  const { loadSave, serializeSave, defaultSave } = await import('../src/voyage-model.mjs');
  const old = { ...defaultSave(), v: 8 };
  delete old.navigator;
  const { save, report } = loadSave(JSON.stringify(old));
  assert.deepEqual(report.applied, [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35]);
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
