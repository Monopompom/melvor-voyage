import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/routes-model.mjs';
import * as C from '../src/clock-model.mjs';
import * as model from '../src/voyage-model.mjs';
import { mapOf } from '../src/terrain.mjs';

const noop = () => {};
const patches = {};
Object.assign(globalThis, {
  Game: class Game {}, CombatManager: class CombatManager {}, window: {}, HexCoords: class { constructor(q, r) { Object.assign(this, { q, r }); } },
  getLangString: (k) => k, templateLangString: (k, v) => `${k} ${JSON.stringify(v)}`,
});
const { install } = await import('../src/routes.mjs');

const mine = { k: 'skill', skill: 'melvorD:Mining', action: 'melvorD:Coal_Ore' };
const smith = { k: 'skill', skill: 'melvorD:Smithing', action: 'melvorD:Steel_Bar' };
const H = M.HOUR_MS;
const SEC = 1000;

/** A route on a row of hexes, with a clock whose legs take `legMs` and whose work runs until `stopWork`. */
function rig({ legMs = 60 * SEC, stops, laps = 0, mend = false, at = 0, storms } = {}) {
  const hexes = [0, 1, 2, 3, 4].map((q) => ({ q, r: 0, isFullySurveyed: true }));
  const map = { playerPosition: hexes[at], getHex: (h) => hexes[h.q] };
  const skill = { level: 99, record: { ...model.defaultSave(), navigator: true, routes: { owned: true, run: null, list: [{ id: 1, laps, mend, stops: stops ?? [{ q: 0, r: 0, h: 1, c: mine }, { q: 3, r: 0, h: 2, c: smith }] }] } }, renderQueue: {} };
  const seen = { started: [], notes: [], away: [], legs: [], loads: 0, repairs: [] };
  const w = { ms: 1, waiting: undefined, leg: null, on: true, free: undefined, legWhy: undefined, cannot: {}, fight: false, between: false, foreign: false, canLeave: true };
  globalThis.game = {
    _isInOnlineLoop: true, activeAction: undefined, scheduleSave: noop, gp: { amount: 1e9 },
    cartography: { activeMap: map, worldMaps: { getObjectByID: () => map } }, items: { getObjectByID: (id) => ({ id }) }, bank: { getQty: () => 1e6 },
    notifications: { createErrorNotification: (_, x) => seen.notes.push(x), createSuccessNotification: (_, x) => seen.notes.push(x) },
  };
  const clock = {
    on: () => w.on, onLeg: () => w.leg !== null, running: () => w.leg !== null || w.foreign, towing: () => false, cancelWait: noop, waitingStorm: () => w.waiting, nameOfHex: (h) => `hex ${h.q}`, labelOf: (c) => c.action, reasonText: (n) => n.wk,
    loadHere: () => { seen.loads += 1; }, routeInfo: () => ({ storms: storms?.(w.ms) ?? [] }), stormWait: () => ({ at: w.ms + 30 * 60 * SEC }), canLeave: () => w.canLeave,
    startWork: (c) => { if (w.cannot[c.action] !== undefined) return { wk: w.cannot[c.action] }; seen.started.push(c.action); game.activeAction = { id: c.skill, c }; return undefined; },
    workNow: (c) => ({ running: game.activeAction?.c === c, fight: w.fight, dungeon: false, between: w.between }),
    setOff: ({ path, rt, name }) => { assert.equal(rt, true); game.activeAction = skill; w.leg = { to: path[0], until: w.ms + legMs }; seen.legs.push(name); return true; },
    stopHere: () => end('stopped'),
  };
  const end = (how, extra = {}) => { const l = w.leg; w.leg = null; if (how === 'arrived') map.playerPosition = l.to; game.activeAction = undefined; state.routes.legEnded({ how, hexes: 3, ms: legMs, xp: 10, gp: 5, ...extra }); };
  const state = {
    voyageSkill: () => skill, gameNow: () => w.ms, clock, mOf: mapOf, mapM: () => undefined,
    planner: { legTo: (hex) => w.legWhy ?? { path: [hex, map.playerPosition], loads: [], depart: false } },
    tasks: { settle: () => { seen.settled = (seen.settled ?? 0) + 1; seen.loadsAtSettle = seen.loads; } },
    weather: { tellAway: (x) => seen.away.push(x) },
    ship: { repairInfo: (k) => (k === 'boat' ? { cond: 60, plan: { steps: 4 } } : undefined), repair: (k) => seen.repairs.push(k) },
  };
  const ctx = { getResourceUrl: String, patch: (cls, name) => ({ before: (f) => { patches[`${cls.name}.${name}.before`] = f; }, after: (f) => { patches[`${cls.name}.${name}.after`] = f; } }) };
  const routes = install(ctx, { state, M, C, helpLayout: {}, shortNumber: String, log: noop });
  /** Lets `ms` pass, a second a step of twenty ticks. */
  const pass = (ms) => { for (let k = 0; k < ms / SEC; k++) { w.ms += SEC; for (let i = 0; i < 20; i++) routes.tick(); if (w.leg !== null && w.ms >= w.leg.until) end('arrived'); } };
  return { routes, w, seen, skill, map, hexes, pass, end, run: () => routes.run() };
}

test('it works, sails and works again, lap after lap', () => {
  const g = rig();
  assert.equal(g.routes.start(1), true);
  assert.deepEqual(g.seen.started, ['melvorD:Coal_Ore'], 'standing on its first stop, it starts there');
  g.pass(H + 10 * SEC);
  assert.deepEqual(g.seen.legs, ['hex 3']);
  g.pass(24 * H);
  const { tot, lap } = g.run();
  // A lap is 3 h of work and two minutes sailed.
  assert.equal(lap, 8 + 1);
  assert.equal(tot.laps, 8);
  assert.ok(Math.abs(tot.work - 24 * H) < H, `${tot.work / H} h worked`);
  assert.ok(g.seen.loads >= 16);
});

test('away from its stops it sails to the first one', () => {
  const g = rig({ at: 4 });
  g.routes.start(1);
  assert.deepEqual(g.seen.legs, ['hex 0']);
  assert.deepEqual(g.seen.started, []);
  g.pass(70 * SEC);
  assert.deepEqual(g.seen.started, ['melvorD:Coal_Ore']);
});

test('the last lap done, the route is over and the work goes on', () => {
  const g = rig({ laps: 2 });
  g.routes.start(1);
  g.pass(7 * H);
  assert.equal(g.run(), null);
  assert.deepEqual(g.seen.started.length, 4);
  assert.equal(game.activeAction.id, 'melvorD:Smithing');
  assert.match(g.seen.notes.at(-1), /DONE_TOAST/);
});

test('work that ends by itself moves the route on; stopped by the player\'s own click, it is held', () => {
  const g = rig();
  g.routes.start(1);
  g.pass(10 * SEC);
  game.activeAction = undefined;
  g.pass(2 * SEC);
  assert.deepEqual(g.seen.legs, ['hex 3']);
  const p = rig();
  p.routes.start(1);
  p.pass(10 * SEC);
  window.event = { isTrusted: true, type: 'click' };
  patches['Game.clearActiveAction.before']();
  window.event = undefined;
  game.activeAction = undefined;
  p.pass(2 * SEC);
  assert.deepEqual([p.run().st, p.run().why, p.seen.legs.length], ['held', 'player', 0]);
});

test('another action, another course, a death or Timed travel off holds it', () => {
  const cases = {
    player: (g) => { game.activeAction = { id: 'melvorD:Fishing' }; },
    course: (g) => { g.w.foreign = true; },
    died: () => { patches['CombatManager.onPlayerDeath.after'](); game.activeAction = undefined; },
    untimed: (g) => { g.w.on = false; },
  };
  for (const [why, act] of Object.entries(cases)) {
    const g = rig();
    g.routes.start(1);
    g.pass(5 * SEC);
    act(g);
    g.pass(2 * SEC);
    assert.deepEqual([g.run().st, g.run().why], ['held', why]);
  }
  const moved = rig();
  moved.routes.start(1);
  moved.map.playerPosition = moved.hexes[2];
  moved.pass(2 * SEC);
  assert.equal(moved.run().why, 'course');
});

test('a leg stopped or refused on the way holds it; Resume sails on to the same stop', () => {
  for (const [how, why, extra] of [['stopped', 'course'], ['refused', 'refused'], ['adrift', 'adrift'], ['refused', 'noway', { wk: 'MOD_VOY_WX_WHY_ICE' }]]) {
    const g = rig();
    g.routes.start(1);
    g.pass(H + 5 * SEC);
    g.end(how, extra);
    g.pass(SEC);
    assert.deepEqual([g.run().why, g.run().i], [why, 1]);
    g.w.leg = null;
    assert.equal(g.routes.resume(), true);
    assert.deepEqual(g.seen.legs, ['hex 3', 'hex 3']);
    assert.equal(g.run().st, 'go');
  }
});

test('a next leg it can\'t sail holds it at the stop, its work going on', () => {
  const g = rig();
  g.routes.start(1);
  g.w.legWhy = { why: 'gp' };
  g.pass(H + 5 * SEC);
  assert.deepEqual([g.run().st, g.run().why, g.run().i], ['held', 'gp', 1]);
  assert.equal(game.activeAction.id, 'melvorD:Mining');
});

test('a hull in the yard is waited for, a storm too, three hours at the most', () => {
  const g = rig({ mend: true });
  g.routes.start(1);
  assert.deepEqual(g.seen.repairs, ['boat']);
  g.w.legWhy = { wait: 'yard', ms: 9e9 };
  g.pass(H + 5 * SEC);
  assert.deepEqual([g.run().st, g.run().why], ['wait', 'yard']);
  g.w.legWhy = undefined;
  g.pass(61 * SEC);
  assert.equal(g.run().st, 'go');
  const s = rig({ storms: () => [{}] });
  s.routes.start(1);
  s.pass(3.9 * H);
  assert.equal(s.run().why, 'storm');
  assert.equal(game.activeAction.id, 'melvorD:Mining', 'it works on while it waits');
  s.pass(0.2 * H);
  assert.equal(s.seen.legs.length, 1);
});

test('hours in the yard leave a storm its full wait, and a storm\'s wait leaves a refusal its ten minutes', () => {
  const g = rig({ storms: () => [{}] });
  g.routes.start(1);
  g.w.legWhy = { wait: 'yard', ms: 9e9 };
  g.pass(5 * H);
  g.w.legWhy = undefined;
  g.pass(2 * H);
  assert.deepEqual([g.run().why, g.seen.legs.length], ['storm', 0]);
  g.w.canLeave = false;
  g.pass(H + 5 * 60 * SEC);
  assert.deepEqual([g.run().st, g.run().why], ['wait', 'busy']);
  g.pass(11 * 60 * SEC);
  assert.deepEqual([g.run().st, g.run().why], ['held', 'refused']);
});

test('a leg that waited to sail begins with nothing left of the wait', () => {
  const g = rig({ at: 4 });
  g.w.legWhy = { wait: 'yard', ms: 5000 };
  g.routes.start(1);
  assert.equal(g.run().st, 'wait');
  g.w.legWhy = undefined;
  g.pass(7 * SEC);
  assert.deepEqual([g.run().st, g.run().why, g.run().since, g.run().i], ['go', undefined, undefined, 0]);
});

test('a leg refused without a reason is tried for ten minutes, then the route is held', () => {
  const g = rig();
  g.routes.start(1);
  g.w.canLeave = false;
  g.pass(H + 9 * 60 * SEC);
  assert.deepEqual([g.run().st, g.run().why], ['wait', 'busy']);
  g.pass(3 * 60 * SEC);
  assert.deepEqual([g.run().st, g.run().why], ['held', 'refused']);
});

test('a stop whose work can\'t start is noted and passed by; a lap of them holds the route', () => {
  const g = rig();
  g.w.cannot['melvorD:Steel_Bar'] = 'MOD_VOY_ROUTE_WHY_MATERIALS';
  g.routes.start(1);
  g.pass(H + 2 * 60 * SEC);
  assert.deepEqual(g.run().notes, [{ i: 1, wk: 'MOD_VOY_ROUTE_WHY_MATERIALS' }]);
  assert.match(g.routes.noteTexts(g.run())[0], /hex 3.*Steel_Bar.*MATERIALS/);
  assert.deepEqual(g.seen.legs, ['hex 3', 'hex 0']);
  g.w.cannot['melvorD:Coal_Ore'] = 'MOD_VOY_CLOCK_WHY_REFUSED';
  g.pass(5 * 60 * SEC);
  assert.deepEqual([g.run().st, g.run().why], ['held', 'idle']);
});

test('a fight is left between two monsters', () => {
  const g = rig();
  g.w.fight = true;
  g.routes.start(1);
  g.pass(H + 60 * SEC);
  assert.equal(g.seen.legs.length, 0);
  g.w.between = true;
  g.pass(SEC);
  assert.equal(g.seen.legs.length, 1);
});

test('a stop with no work is passed through', () => {
  const g = rig({ stops: [{ q: 0, r: 0, h: 1, c: mine }, { q: 2, r: 0, h: 4 }, { q: 3, r: 0, h: 2, c: smith }] });
  g.routes.start(1);
  g.pass(H + 3 * 60 * SEC);
  assert.deepEqual(g.seen.legs, ['hex 2', 'hex 3']);
});

test('from the second lap its own legs pay half, and nothing else does', () => {
  const g = rig({ laps: 0 });
  g.routes.start(1);
  assert.equal(g.routes.xpShare(), 1);
  g.pass(H + 5 * SEC);
  assert.deepEqual([g.run().lap, g.routes.xpShare()], [1, 1]);
  while (g.run().lap < 2 || g.run().st !== 'go') g.pass(SEC);
  assert.equal(g.routes.xpShare(), 1, 'the way back to the first stop closes the first lap');
  while (g.run().i !== 1 || g.run().st !== 'go') g.pass(SEC);
  assert.deepEqual([g.run().lap, g.routes.xpShare()], [2, 0.5]);
  g.w.leg = null;
  assert.equal(g.routes.xpShare(), 1);
});

test('back from away it says in one line what it did, and why it is held', () => {
  const g = rig();
  g.routes.start(1);
  game._isInOnlineLoop = false;
  patches['Game.enterOfflineLoop.before']();
  g.pass(7 * H);
  g.w.legWhy = { why: 'food' };
  g.pass(3 * H);
  patches['Game.exitOfflineLoop.before']();
  assert.equal(g.seen.away.length, 1);
  assert.match(g.seen.away[0], /MOD_VOY_ROUTE_AWAY_HELD/);
  assert.match(g.seen.away[0], /HELD_FOOD/);
  // Nothing under way: nothing said.
  g.routes.stop();
  patches['Game.enterOfflineLoop.before']();
  g.pass(H);
  patches['Game.exitOfflineLoop.before']();
  assert.equal(g.seen.away.length, 1);
});

test('back from away: laps alone, idle stops counted, a finished route said, and nothing said for nothing', () => {
  const away = (g, ms) => { game._isInOnlineLoop = false; patches['Game.enterOfflineLoop.before'](); g.pass(ms); patches['Game.exitOfflineLoop.before'](); game._isInOnlineLoop = true; return g.seen.away.at(-1); };
  const g = rig();
  g.routes.start(1);
  assert.equal(away(g, H / 2), undefined);
  assert.match(away(g, 7 * H), /MOD_VOY_ROUTE_AWAY_LAPS/);
  g.w.cannot['melvorD:Steel_Bar'] = 'MOD_VOY_ROUTE_WHY_MATERIALS';
  assert.match(away(g, 7 * H), /MOD_VOY_ROUTE_AWAY_IDLE/);
  // An idle stop it left before the player went away is on the page, not in Welcome Back.
  const said = g.seen.away.length;
  away(g, 10 * SEC);
  assert.equal(g.seen.away.length, said);
  g.routes.stop();
  g.routes.save({ ...g.routes.list()[0], laps: 1 });
  g.w.cannot = {};
  g.routes.start(1);
  assert.match(away(g, 12 * H), /MOD_VOY_ROUTE_AWAY_DONE/);
});

test('stopping the route on the way stops the leg where it is', () => {
  const g = rig();
  g.routes.start(1);
  g.pass(H + 5 * SEC);
  g.routes.stop();
  assert.deepEqual([g.run(), g.w.leg], [null, null]);
});

test('an unfinished or unknown route says why it can\'t start', () => {
  const g = rig({ stops: [{ q: 0, r: 0, h: 1, c: mine }] });
  assert.equal(g.routes.start(1), false);
  assert.match(g.seen.notes[0], /BLOCK_FEW/);
  assert.equal(g.routes.start(7), false);
  const far = rig();
  far.hexes[3].isFullySurveyed = false;
  assert.equal(far.routes.start(1), false);
});

test('routes are saved from the editor, five at the most, and removed', () => {
  const g = rig();
  const route = { stops: [{ q: 1, r: 0, h: 1, c: mine }, { q: 2, r: 0, h: 1 }], laps: 3, mend: true };
  assert.deepEqual([1, 2, 3, 4, 5].map(() => g.routes.save(route)), [2, 3, 4, 5, undefined]);
  g.routes.remove(3);
  assert.deepEqual(g.routes.list().map((r) => r.id), [1, 2, 4, 5]);
  assert.deepEqual(model.loadSave(model.serializeSave(g.skill.record)).save.routes, g.skill.record.routes);
});

test('a voyage of the player\'s waiting out a storm holds the route, and the route never takes its place', () => {
  const g = rig();
  g.routes.start(1);
  g.pass(5 * SEC);
  g.w.waiting = { name: 'Lakes End', left: H };
  g.pass(2 * SEC);
  assert.deepEqual([g.run().st, g.run().why, g.seen.legs.length], ['held', 'course', 0]);
});

test('work begun in the first second of a wait is the player\'s', () => {
  const g = rig({ at: 4 });
  g.w.legWhy = { wait: 'yard', ms: 10 * 60 * SEC };
  g.routes.start(1);
  assert.equal(g.run().st, 'wait');
  game.activeAction = { id: 'melvorD:Fishing' };
  g.pass(2 * SEC);
  assert.deepEqual([g.run().st, g.run().why], ['held', 'player']);
  // What ran before the route waited goes on until it sails.
  const b = rig({ at: 4 });
  b.w.legWhy = { wait: 'yard', ms: 10 * 60 * SEC };
  game.activeAction = { id: 'melvorD:Fishing' };
  b.routes.start(1);
  b.pass(30 * SEC);
  assert.equal(b.run().st, 'wait');
});

test('a passenger set down at a stop is settled before the stores are loaded and the next leg planned', () => {
  const g = rig();
  g.routes.start(1);
  assert.deepEqual([g.seen.settled, g.seen.loadsAtSettle], [1, 0]);
});

test('on the Abyss the pieces its fares took and the abyssal XP are in the totals, and the fare shows both coins', () => {
  const g = rig();
  g.routes.start(1);
  g.pass(H + 5 * SEC);
  g.end('arrived', { ap: 75, ax: 40, gp: 0 });
  assert.deepEqual([g.run().tot.ap, g.run().tot.ax, g.run().tot.gp], [75, 40, 0]);
  game.gp.media = 'gp.png';
  assert.doesNotMatch(g.routes.fareHtml({ gp: 5, ap: 0 }), /undefined.*undefined/);
  assert.equal(g.routes.fareHtml({ gp: 0, ap: 0 }), '');
});

test('work that ends in the middle of a wait is counted to its end, not through the wait', () => {
  const g = rig();
  g.routes.start(1);
  g.w.legWhy = { wait: 'yard', ms: 9e9 };
  g.pass(H + 5 * SEC);
  assert.equal(g.run().st, 'wait');
  game.activeAction = undefined;
  g.pass(2 * SEC);
  const work = g.run().tot.work;
  assert.ok(work >= H && work <= H + 10 * SEC, `${work}`);
  g.pass(9 * 60 * SEC);
  assert.equal(g.run().tot.work, work);
  g.w.legWhy = undefined;
  g.pass(2 * 60 * SEC);
  assert.equal(g.seen.legs.length, 1);
  assert.equal(g.run().tot.work - work < 60 * SEC, true);
});
