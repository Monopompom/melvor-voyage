import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/routes-model.mjs';
import { cleanChoice } from '../src/clock-model.mjs';
import { SAVE_VERSION, defaultSave, loadSave, serializeSave } from '../src/voyage-model.mjs';

const H = M.HOUR_MS;
const mine = { k: 'skill', skill: 'melvorD:Mining', action: 'melvorD:Coal_Ore' };
const smith = { k: 'skill', skill: 'melvorD:Smithing', action: 'melvorD:Steel_Bar' };
const stop = (q, r, c, h = 4) => ({ q, r, h, ...(c ? { c } : {}) });
const route = (over = {}) => ({ id: 1, stops: [stop(0, 0, mine), stop(3, 0, smith, 2)], laps: 0, mend: true, ...over });

test('the Route Book asks for its level, the charts, a port and the price, in that order', () => {
  const have = { owned: false, level: 85, charts: true, atPort: true, gp: 75e6, items: { 'voyage:Pitch': 200 } };
  assert.equal(M.bookBlocker(have), undefined);
  assert.equal(M.bookBlocker({ ...have, owned: true }), 'owned');
  assert.equal(M.bookBlocker({ ...have, level: 84, charts: false }), 'level');
  assert.equal(M.bookBlocker({ ...have, charts: false, atPort: false }), 'charts');
  assert.equal(M.bookBlocker({ ...have, atPort: false, gp: 0 }), 'port');
  assert.equal(M.bookBlocker({ ...have, gp: 75e6 - 1 }), 'cost');
  assert.equal(M.bookBlocker({ ...have, items: {} }), 'cost');
});

test('a route needs two stops, work at one of them, and no stop next to itself round the loop', () => {
  assert.equal(M.routeProblem([stop(0, 0, mine)]), 'few');
  assert.equal(M.routeProblem([stop(0, 0, mine), stop(0, 0, smith)]), 'twice');
  assert.equal(M.routeProblem([stop(0, 0, mine), stop(1, 0), stop(0, 0, smith)]), 'twice', 'the last stop sails to the first');
  assert.equal(M.routeProblem([stop(0, 0), stop(1, 0)]), 'nowork');
  assert.equal(M.routeProblem([stop(0, 0, mine), stop(1, 0), stop(0, 0, smith), stop(1, 0)]), undefined, 'a place may come twice');
});

test('stops are added, moved, changed and removed; six at the most', () => {
  let s = M.addStop([], { q: 1, r: 1 });
  assert.deepEqual(s, [{ q: 1, r: 1, h: 4 }]);
  assert.equal(M.addStop(s, { q: 1, r: 1 }), s);
  for (let q = 2; q < 9; q++) s = M.addStop(s, { q, r: 1 });
  assert.equal(s.length, M.STOPS_MAX);
  assert.deepEqual(M.moveStop(s, 0, 1).slice(0, 2).map((x) => x.q), [2, 1]);
  assert.equal(M.moveStop(s, 0, -1), s);
  assert.equal(M.removeStop(s, 0)[0].q, 2);
  s = M.setStop(s, 0, { c: mine, h: 8 });
  assert.deepEqual(s[0], stop(1, 1, mine, 8));
  assert.deepEqual(M.setStop(s, 0, { c: undefined })[0], { q: 1, r: 1, h: 8 });
});

test('five routes are kept; saving one of the same id replaces it', () => {
  let list = [];
  for (let k = 0; k < 7; k++) list = M.saveRoute(list, route({ id: M.freeId(list) }));
  assert.deepEqual(list.map((r) => r.id), [1, 2, 3, 4, 5]);
  assert.equal(M.saveRoute(list, route({ id: 3, laps: 2 }))[2].laps, 2);
  assert.equal(M.freeId(list.filter((r) => r.id !== 2)), 2);
});

test('it starts at the stop you stand on, else at the first, and a lap is counted from there', () => {
  const mid = M.startRun(route(), { q: 3, r: 0 }, 5);
  assert.deepEqual([mid.i, mid.lap, mid.stops.map((s) => s.q)], [0, 1, [3, 0]]);
  const run = M.startRun(route(), { q: 9, r: 9 }, 5);
  assert.deepEqual([run.i, run.lap, run.st, run.at], [0, 1, 'go', 5]);
});

test('a stop lasts its hours, or as long as its work', () => {
  const run = M.reachStop(M.startRun(route(), { q: 0, r: 0 }, 0), { now: 100, started: true });
  assert.equal(run.until, 100 + 4 * H);
  assert.equal(M.stayOver(run, { now: 200, running: true }), false);
  assert.equal(M.stayOver(run, { now: 200, running: false }), true, 'out of materials');
  assert.equal(M.stayOver(run, { now: 100 + 4 * H, running: true }), true);
  const pass = M.reachStop(M.startRun(route(), { q: 0, r: 0 }, 0), { now: 100 });
  assert.equal(M.stayOver(pass, { now: 100, running: true }), true, 'nothing to do there');
});

test('a fight is left between monsters or ten minutes late, a dungeon only between runs', () => {
  const run = M.reachStop(M.startRun(route(), { q: 0, r: 0 }, 0), { now: 0, started: true });
  const now = 4 * H;
  assert.equal(M.stayOver(run, { now, running: true, fight: true }), false);
  assert.equal(M.stayOver(run, { now, running: true, fight: true, between: true }), true);
  assert.equal(M.stayOver(run, { now: now + M.FIGHT_GRACE_MS, running: true, fight: true }), true);
  assert.equal(M.stayOver(run, { now: now + 9 * H, running: true, fight: true, dungeon: true }), false);
  assert.equal(M.stayOver(run, { now, running: true, fight: true, dungeon: true, between: true }), true);
});

test('laps count round the loop; the last one ends the route', () => {
  let run = M.startRun(route({ laps: 2 }), { q: 0, r: 0 }, 0);
  const seen = [];
  for (let k = 0; k < 4; k++) {
    run = M.reachStop(run, { now: k * H, started: true });
    seen.push(M.nextStop(run).over);
    run = M.leaveStop(run, (k + 1) * H);
  }
  assert.deepEqual(seen, [false, false, false, true]);
  assert.equal(run.tot.work, 4 * H);
  assert.equal(run.tot.laps, 2);
  assert.equal(run.tot.worked, 4);
  const endless = { ...M.startRun(route(), { q: 3, r: 0 }, 0), lap: 999 };
  assert.equal(M.nextStop(endless).over, false);
});

test('from the second lap the steps pay half their Voyage XP', () => {
  const run = M.startRun(route(), { q: 0, r: 0 }, 0);
  assert.equal(M.xpShare(run), 1);
  assert.equal(M.xpShare({ ...run, lap: 2 }), 1, 'the way back closes the first lap');
  assert.equal(M.xpShare({ ...run, i: 1, lap: 2 }), M.LAP_XP_SHARE);
  assert.equal(M.xpShare({ ...run, lap: 3 }), M.LAP_XP_SHARE);
  assert.equal(M.xpShare({ ...run, i: 1, lap: 2, st: 'held' }), 1, 'your own voyage pays in full');
  assert.equal(M.xpShare(null), 1);
});

test('stops that can\'t start are passed by, until none of a whole lap could', () => {
  let run = M.startRun(route(), { q: 0, r: 0 }, 0);
  run = M.reachStop(run, { now: 0, missed: true });
  assert.equal(M.nothingWorks(run), false);
  run = M.reachStop(M.leaveStop(run, 0), { now: 1, missed: true });
  assert.equal(M.nothingWorks(run), true);
  assert.equal(run.tot.missed, 2);
  assert.equal(M.reachStop(run, { now: 2, started: true }).idle, 0);
});

test('held, it says why and keeps its lap; resuming goes on from where you stand', () => {
  let run = { ...M.reachStop(M.startRun(route(), { q: 3, r: 0 }, 0), { now: 0, started: true }), lap: 4 };
  run = M.hold(run, 'player', H);
  assert.deepEqual([run.st, run.why, run.tot.work, run.on], ['held', 'player', H, undefined]);
  assert.equal(M.resumeRun(run, { q: 3, r: 0 }, H).i, 0);
  const far = M.resumeRun(run, { q: 9, r: 9 }, H);
  assert.deepEqual([far.i, far.lap, far.st, far.why], [0, 4, 'go', undefined]);
});

test('resumed at the stop just done it sails on; at any other stop it goes on from there', () => {
  const r = route({ stops: [stop(0, 0, mine), stop(1, 0), stop(2, 0, smith)] });
  const run = M.hold({ ...M.startRun(r, { q: 9, r: 9 }, 0), i: 1 }, 'gp', 0);
  assert.equal(M.resumeRun(run, { q: 0, r: 0 }, 0).i, 1);
  assert.equal(M.resumeRun(run, { q: 2, r: 0 }, 0).i, 2);
});

test('resuming on a place the route calls at twice goes on from the later call', () => {
  const r = route({ stops: [stop(0, 0, mine), stop(1, 0), stop(0, 0, smith), stop(2, 0)] });
  const run = M.hold({ ...M.startRun(r, { q: 9, r: 9 }, 0), i: 2 }, 'gp', 0);
  assert.equal(M.resumeRun(run, { q: 0, r: 0 }, 0).i, 2);
});

test('a wait keeps when it began over every look', () => {
  let run = M.reachStop(M.startRun(route(), { q: 0, r: 0 }, 0), { now: 0, started: true });
  run = M.waitAt(run, 'storm', 100, 5000);
  run = M.waitAt(run, 'storm', 5000);
  assert.deepEqual([run.since, run.until, run.on], [100, 5000 + M.RETRY_MS, true], 'the work goes on meanwhile');
  assert.equal(M.leaveStop(run, 6000).since, undefined);
});

test('the storms and a refusal without a reason are timed apart; the yard gives the storms their time anew', () => {
  let run = M.reachStop(M.startRun(route(), { q: 0, r: 0 }, 0), { now: 0, started: true });
  run = M.waitAt(run, 'storm', 100);
  run = M.waitAt(run, 'busy', 500);
  assert.deepEqual([run.since, run.tried], [100, 500]);
  run = M.waitAt(run, 'busy', 900);
  assert.equal(run.tried, 500);
  assert.equal(M.cleanRun(run, cleanChoice).tried, 500);
  run = M.waitAt(run, 'storm', 1000);
  assert.deepEqual([run.since, run.tried], [100, undefined], 'the storms never start over for a refusal between them');
  run = M.waitAt(M.waitAt(run, 'yard', 2000), 'storm', 9000);
  assert.equal(run.since, 9000);
  assert.deepEqual([M.setSail(M.waitAt(run, 'busy', 9500)).tried, M.setSail(run).since], [undefined, undefined]);
});

test('legs add to the totals, and an earlier look gives what came since', () => {
  const run = M.addLeg(M.startRun(route(), { q: 0, r: 0 }, 0), { hexes: 5, ms: 1000, gp: 300, xp: NaN });
  const more = M.addLeg(run, { hexes: 2, gp: 10 });
  assert.deepEqual([more.tot.hexes, more.tot.gp, more.tot.xp], [7, 310, 0]);
  assert.equal(M.totalsSince(more, run.tot).hexes, 2);
});

test('a lap adds its legs and its stays, and its fares over a day', () => {
  const sum = M.lapSum(route().stops, [{ ms: H, gp: 100, food: 5, wear: 3 }, { ms: H, gp: 100, fuel: 2, wear: 3 }]);
  assert.deepEqual([sum.sail, sum.stay, sum.gp, sum.wear, sum.whole], [2 * H, 6 * H, 200, 6, true]);
  assert.equal(sum.day, 600);
  assert.equal(M.lapSum(route().stops, [undefined, { ms: H }]).whole, false);
  assert.equal(M.lapSum([], []).day, 0);
});

test('the save keeps routes and the one under way, and drops what makes no sense', () => {
  const run = M.reachStop(M.startRun(route(), { q: 0, r: 0 }, 7), { now: 9, started: true });
  const rec = { ...defaultSave(), routes: { owned: true, list: [route(), route({ id: 2, m: 'abyss' })], run } };
  const back = loadSave(serializeSave(rec));
  const clean = M.cleanRoutes(back.save.routes, cleanChoice);
  assert.deepEqual(clean, rec.routes);
  assert.deepEqual(M.cleanRoutes(undefined, cleanChoice), { owned: false, list: [], run: null });
  const odd = M.cleanRoutes({ owned: 1, list: [null, route(), route(), { id: 3, stops: [{ q: 'x' }] }, route({ id: 4, laps: 7, stops: [stop(0, 0, { k: 'junk' }, 99)] })], run: { ...run, i: 9 } }, cleanChoice);
  assert.deepEqual(odd, { owned: false, list: [route(), { id: 4, stops: [{ q: 0, r: 0, h: 4 }], laps: 0, mend: true }], run: null });
  assert.equal(M.cleanRoutes({ run: { ...run, st: 'held', why: 'nonsense' } }, cleanChoice).run.why, 'refused');
});

test('a save from before routes has none', () => {
  const { routes, ...old } = { ...defaultSave(), v: 40 };
  const back = loadSave(JSON.stringify(old));
  const rec = back.save;
  assert.equal(rec.v, SAVE_VERSION);
  assert.deepEqual(M.cleanRoutes(rec.routes, cleanChoice), { owned: false, list: [], run: null });
});

test('each stop keeps its own note until it works again', () => {
  let notes = M.noteStop([], 3, { wk: 'MOD_VOY_B' });
  notes = M.noteStop(notes, 1, { wk: 'MOD_VOY_A', wl: 40 });
  assert.deepEqual(notes, [{ i: 1, wk: 'MOD_VOY_A', wl: 40 }, { i: 3, wk: 'MOD_VOY_B' }]);
  assert.deepEqual(M.noteStop(notes, 1), [{ i: 3, wk: 'MOD_VOY_B' }]);
  assert.deepEqual(M.noteStop(undefined, 0), []);
});

test('a lap sums the Abyssal Pieces of its fares, and an older save has none', () => {
  const stop = { q: 0, r: 0, h: 1 };
  assert.equal(M.lapSum([stop, stop], [{ ap: 75, gp: 0 }, { ap: 25, gp: 0 }]).ap, 100);
  const old = { tot: { work: 1, sail: 1, hexes: 1, gp: 1, xp: 1, laps: 0, worked: 0, missed: 0 } };
  const { tot } = M.addLeg(old, { hexes: 2, ap: 7, ax: 3 });
  assert.deepEqual([tot.hexes, tot.gp, tot.ap, tot.ax], [3, 1, 7, 3]);
});
