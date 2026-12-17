import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  NOTICES, REACH_MIN, REACH_MAX, BRING_MIN, REACH_PAY, REACH_SHARE, reachGp, BRING_PAY, GOODS_PAY, bringCount, makeReach, makeBring, makeNotices,
  takeTask, progressOf, canHandIn, waitLeft, WAIT_MS, cleanTasks, hexDist,
  DUE_SHARE, WORK_MS, plainTripMs, dueAt, isLate, lateGp,
  PASS_SHARE, PASS_PAY, PASS_LATE, PASS_NAMES, passGp, makePassenger, lateFare, CROSS_PAY,
} from '../src/tasks-model.mjs';

const rng = (seed) => { let a = seed >>> 0; return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; }; };
const post = { poi: 'BeginningPort', q: 12, r: 13 };
const far = { poi: 'FrostDriftPort', q: 20, r: 16 };

test('a Bring task asks for about 20 minutes of work, in round numbers', () => {
  assert.equal(bringCount(3000), 400);
  assert.equal(bringCount(10000), 120);
  assert.equal(bringCount(60000), 20);
  assert.equal(bringCount(1000), 500); // capped
  assert.equal(bringCount(600000), 10); // at least 10
  assert.equal(bringCount(undefined), 10);
});

test('reach: a place 10 to 30 hexes off, paid by the hex', () => {
  const places = [{ poi: 'Near', q: 13, r: 13 }, { poi: 'Mid', q: 12, r: 25 }, { poi: 'Edge', q: 12, r: 60 }];
  const t = makeReach(post, places, rng(1), 'x');
  assert.equal(t.poi, 'Mid');
  assert.equal(t.hexes, 12);
  assert.equal(t.gp, 12 * REACH_PAY.gp);
  assert.equal(t.xp, 12 * REACH_PAY.xp);
  assert.ok(REACH_MIN === 10 && REACH_MAX === 30);
  assert.equal(makeReach(post, [places[0]], rng(1), 'x'), undefined);
});

test('reach pays 150% of the trip by the game\'s travel prices, rounded up to 100; the hex floor when there is no way', () => {
  assert.equal(REACH_SHARE, 1.5);
  assert.equal(reachGp(1_350_000, 18), 2_025_000);
  assert.equal(reachGp(1_000_001, 18), 1_500_100);
  assert.equal(reachGp(undefined, 18), 18 * REACH_PAY.gp);
  assert.equal(reachGp(0, 18), 18 * REACH_PAY.gp);
  assert.equal(reachGp(100, 18), 18 * REACH_PAY.gp, 'never below the floor');
  const places = [{ poi: 'Mid', q: 12, r: 25 }];
  const seen = [];
  const t = makeReach(post, places, rng(1), 'x', (p) => { seen.push(p.poi); return 400_000; });
  assert.deepEqual(seen, ['Mid']);
  assert.equal(t.gp, 600_000);
  assert.equal(t.xp, 12 * REACH_PAY.xp);
  const n = makeNotices(post, 1, { places, costOf: () => 400_000 }, rng(1));
  assert.equal(n.find((x) => x.k === 'reach').gp, 600_000);
});

test('reach: a place with no way for your hulls today is not posted; an unknown cost pays the floor', () => {
  const places = [{ poi: 'Sea', q: 12, r: 25 }, { poi: 'Land', q: 12, r: 26 }];
  for (let i = 1; i <= 20; i++) assert.equal(makeReach(post, places, rng(i), 'x', (p) => (p.poi === 'Sea' ? null : 9_000)).poi, 'Land');
  assert.equal(makeReach(post, places, rng(1), 'x', () => null), undefined);
  assert.equal(makeReach(post, [places[1]], rng(1), 'x', () => undefined).gp, reachGp(undefined, hexDist(post, places[1])));
});

test('bring: never next door; handed in here when the goods are far from here, else at a port they are far from', () => {
  const farOre = { id: 'ore', price: 10, interval: 3000, zone: [{ q: 12, r: 25 }] }; // 12 from the post
  const t = makeBring(post, [farOre], [post, far], rng(2), 'b');
  assert.equal(t.to, 'BeginningPort');
  assert.equal(t.hexes, 12);
  assert.equal(t.n, 400);
  assert.equal(t.gp, 400 * 10 * GOODS_PAY + 12 * BRING_PAY.gp);
  const nearFish = { id: 'fish', price: 2, interval: 6000, zone: [{ q: 12, r: 14 }] }; // next door to the post
  const u = makeBring(post, [nearFish], [post, far], rng(2), 'b');
  assert.equal(u.to, 'FrostDriftPort');
  assert.ok(u.hexes >= BRING_MIN);
  assert.equal(makeBring(post, [nearFish], [post], rng(2), 'b'), undefined);
  assert.equal(makeBring(post, [{ ...farOre, zone: [] }], [post], rng(2), 'b'), undefined);
});

test('a board: one Reach and the rest Bring, never the same goods twice, NOTICES at most', () => {
  const goods = ['a', 'b', 'c', 'd'].map((id, i) => ({ id, price: 5, interval: 3000, zone: [{ q: 12, r: 25 + i }] }));
  const list = makeNotices(post, 7, { places: [{ poi: 'Mid', q: 12, r: 25 }], goods, ports: [post] }, rng(3));
  assert.equal(list.length, NOTICES);
  assert.equal(list[0].k, 'reach');
  const items = list.filter((x) => x.k === 'bring').map((x) => x.item);
  assert.equal(new Set(items).size, items.length);
  assert.equal(list[0].id, 'BeginningPort.7.t0');
  assert.deepEqual(makeNotices(post, 7, {}, rng(3)), []);
});

test('progress counts only goods found after taking; hand in at its port with enough in the bank', () => {
  const t = takeTask({ id: 'b', k: 'bring', item: 'ore', n: 100, to: 'BeginningPort', hexes: 9, gp: 1, xp: 1 }, 'BeginningPort', 5000, 1);
  assert.equal(progressOf(t, 5000), 0);
  assert.equal(progressOf(t, 5060), 60);
  assert.equal(progressOf(t, 9999), 100);
  assert.equal(canHandIn(t, 5100, 100, 'BeginningPort'), true);
  assert.equal(canHandIn(t, 5100, 99, 'BeginningPort'), false);
  assert.equal(canHandIn(t, 5099, 500, 'BeginningPort'), false);
  assert.equal(canHandIn(t, 5100, 100, 'FrostDriftPort'), false);
  assert.equal(waitLeft(WAIT_MS + 10, 10), WAIT_MS);
  assert.equal(waitLeft(5, 10), 0);
});

test('the save: unreadable notices and tasks are dropped', () => {
  const clean = cleanTasks({
    boards: { BeginningPort: { s: 3, list: [{ id: 'a', k: 'reach', poi: 'X', q: 1, r: 2, hexes: 11, gp: 5, xp: 5 }, { id: 'b', k: 'bring', item: 'ore', n: 0, to: 'P' }, 'junk'] }, Bad: { s: 'x', list: [] } },
    cur: { id: 'c', k: 'bring', item: 'ore', n: 10, to: 'P', hexes: 9, gp: 1, xp: 1, from: 'P', base: 4.7, at: 3 },
    wait: -4,
  });
  assert.deepEqual(Object.keys(clean.boards), ['BeginningPort']);
  assert.equal(clean.boards.BeginningPort.list.length, 1);
  assert.equal(clean.cur.base, 4);
  assert.equal(clean.wait, 0);
  assert.deepEqual(cleanTasks(null), { boards: {}, cur: null, wait: 0 });
  assert.equal(cleanTasks({ cur: { id: 'c', k: 'bring', item: 'ore', n: 10, to: 'P' } }).cur, null); // no `from`
});

test('a Bring task is due one and a half plain trips after it is taken; Reach has no deadline; late pays the goods once', () => {
  const MIN = 60000;
  const bring = { id: 'b', k: 'bring', item: 'ore', n: 100, to: 'P', hexes: 9, gp: Math.round(100 * 3 * GOODS_PAY) + 9 * BRING_PAY.gp, xp: 9 * BRING_PAY.xp };
  assert.equal(plainTripMs(bring, 6 * MIN), 2 * 9 * 6 * MIN + WORK_MS);
  assert.equal(dueAt(bring, 6 * MIN, 500), 500 + DUE_SHARE * (108 * MIN + WORK_MS));
  assert.equal(dueAt({ ...bring, k: 'reach' }, 6 * MIN, 500), 0);
  assert.equal(dueAt(bring, undefined, 500), 0);
  const t = takeTask(bring, 'P', 0, 500, dueAt(bring, 6 * MIN, 500));
  assert.equal(isLate(t, t.due), false);
  assert.equal(isLate(t, t.due + 1), true);
  assert.equal(isLate(takeTask(bring, 'P', 0, 500), 1e15), false);
  assert.equal(lateGp(t), 300);
  const clean = cleanTasks({ cur: { ...t, due: 77.5 } });
  assert.equal(clean.cur.due, 77);
});

test('a notice across the maps keeps its map, its crossing and its pieces; a world notice saves as before', () => {
  const reach = { id: 'a', k: 'reach', poi: 'Abyss_5_m2', q: 5, r: -2, m: 'abyss', x: true, ap: 40, hexes: 30, gp: 3000, xp: 90 };
  const bring = { id: 'b', k: 'bring', item: 'melvorD:Oak_Logs', n: 10, to: 'CrimsonVillage', x: true, hexes: 30, gp: 900, xp: 40 };
  const world = { id: 'c', k: 'reach', poi: 'Isle', q: 1, r: 2, hexes: 5, gp: 500, xp: 20 };
  const out = cleanTasks({ boards: { P: { s: 1, list: [reach, bring, world, { ...world, id: 'd', m: 'moon', x: 'yes', ap: -3 }] } } }).boards.P.list;
  assert.deepEqual(out[0], reach);
  assert.deepEqual(out[1], bring);
  assert.deepEqual(out[2], world);
  assert.deepEqual(Object.keys(out[3]).sort(), Object.keys(world).sort());
});

test('passengers: a found place 10 to 30 hexes off, named, paid a quarter over the trip; never the posting port', () => {
  const found = [{ poi: 'Near', q: 13, r: 13 }, { poi: 'Mid', q: 12, r: 25 }, { poi: 'Edge', q: 12, r: 60 }, { ...post }];
  const t = makePassenger(post, found, rng(1), 'p', () => 400_000);
  assert.equal(t.k, 'pass');
  assert.equal(t.poi, 'Mid');
  assert.equal(t.hexes, 12);
  assert.equal(PASS_SHARE, 1.25);
  assert.equal(t.gp, 500_000);
  assert.equal(t.xp, 12 * PASS_PAY.xp);
  assert.ok(PASS_NAMES.includes(t.name));
  assert.equal(t.m, undefined);
  assert.equal(makePassenger(post, [found[0], post], rng(1), 'p'), undefined);
  assert.equal(makePassenger(post, [found[1]], rng(1), 'p', () => null), undefined, 'no way for your hulls today');
  assert.equal(passGp(undefined, 12), 12 * PASS_PAY.gp);
  assert.equal(passGp(10, 12), 12 * PASS_PAY.gp, 'never below the floor');
  assert.equal(passGp(1_000_001, 12), 1_250_100);
});

test('passengers: across the maps and on the Abyss, the way pays more and the Abyss hexes pay pieces', () => {
  const abyss = { poi: 'Abyss_5_m2', q: 5, r: -2, m: 'abyss' };
  const cross = (a, b) => ((a.m === 'abyss') === (b.m === 'abyss') ? hexDist(a, b) : 40);
  const t = makePassenger(post, [abyss], rng(2), 'p', () => ({ gp: 100_000, ap: 1000 }), cross);
  assert.equal(t.m, 'abyss');
  assert.equal(t.x, true);
  assert.equal(t.hexes, 40);
  assert.equal(t.gp, Math.ceil((passGp(100_000, 40) * CROSS_PAY) / 100) * 100);
  assert.equal(t.xp, Math.round(40 * PASS_PAY.xp * CROSS_PAY));
  assert.equal(t.ap, Math.ceil((Math.ceil((1000 * PASS_SHARE) / 10) * 10 * CROSS_PAY) / 10) * 10);
});

test('a board posts a passenger first only when no place is left to find', () => {
  const found = [{ poi: 'Mid', q: 12, r: 25 }];
  const charted = makeNotices(post, 4, { places: [], foundPlaces: found }, rng(5));
  assert.equal(charted.length, 1);
  assert.equal(charted[0].k, 'pass');
  assert.equal(charted[0].id, 'BeginningPort.4.t0');
  const fog = makeNotices(post, 4, { places: [{ poi: 'Far', q: 12, r: 26 }], foundPlaces: found }, rng(5));
  assert.equal(fog[0].k, 'reach');
  assert.equal(makeNotices(post, 4, { foundPlaces: [{ poi: 'Near', q: 13, r: 13 }] }, rng(5)).length, 0);
});

test('a passenger is due on its road, late pays half the fare, and the save keeps it', () => {
  const MIN = 60000;
  const p = { id: 'p', k: 'pass', name: 'Vera', poi: 'Mid', q: 12, r: 25, hexes: 12, gp: 3000, xp: 240, ap: 70 };
  // Timed on the calm road when it is known, the plain trip when not; goods keep the plain trip; no pace, no deadline.
  assert.equal(dueAt(p, 6 * MIN, 100, 95 * MIN), 100 + DUE_SHARE * 95 * MIN);
  assert.equal(dueAt(p, 6 * MIN, 0), Math.round(DUE_SHARE * plainTripMs(p, 6 * MIN)));
  assert.equal(dueAt(p, 6 * MIN, 0, 0), Math.round(DUE_SHARE * plainTripMs(p, 6 * MIN)));
  assert.equal(dueAt({ ...p, k: 'bring' }, 6 * MIN, 0, 95 * MIN), Math.round(DUE_SHARE * plainTripMs(p, 6 * MIN)));
  assert.equal(dueAt(p, undefined, 0, 95 * MIN), 0);
  assert.equal(PASS_LATE, 0.5);
  assert.deepEqual(lateFare(p), { gp: 1500, ap: 40 });
  assert.deepEqual(lateFare({ ...p, gp: 1250, ap: 0 }), { gp: 700, ap: 0 });
  const t = takeTask(p, 'BeginningPort', 0, 9, 99);
  const back = cleanTasks({ boards: { X: { s: 1, list: [p, { ...p, id: 'q', name: '' }] } }, cur: t });
  assert.deepEqual(back.boards.X.list, [p]);
  assert.deepEqual(back.cur, { ...p, from: 'BeginningPort', base: 0, at: 9, due: 99 });
  assert.deepEqual(cleanTasks({ cur: { ...t, m: 'abyss' } }).cur.m, 'abyss');
});
