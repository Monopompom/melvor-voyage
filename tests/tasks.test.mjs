// Harbour tasks live, against stubs of the game: places passed in a catch-up, lateness, stale notices, the pay told.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as TM from '../src/tasks-model.mjs';
import * as CM from '../src/charts-model.mjs';
import * as M from '../src/cargo-model.mjs';
import * as terrainMod from '../src/terrain.mjs';
import * as shipModel from '../src/ship-model.mjs';
import { install } from '../src/tasks.mjs';

const { hexes } = JSON.parse(readFileSync(new URL('../data/hex_terrain.json', import.meta.url), 'utf8'));
const at = (poi) => hexes.find((h) => h.poi === poi);
const wait = () => new Promise((r) => setTimeout(r, 5));

function setup() {
  const g = { pos: { q: 0, r: 0 }, now: undefined, gp: 0, xp: 0, ap: 0, said: [], found: new Set(), here: undefined };
  let moved;
  globalThis.HexCoords = class { constructor(q, r) { this.q = q; this.r = r; } };
  globalThis.WorldMap = class {};
  globalThis.GatheringSkill = class {};
  globalThis.getLangString = (key) => key;
  globalThis.templateLangString = (key, vars) => `${key} ${JSON.stringify(vars)}`;
  globalThis.numberWithCommas = String;
  globalThis.notifyPlayer = (_, text) => g.said.push(text);
  const map = { getHex: ({ q, r }) => { const h = hexes.find((x) => x.q === q && x.r === r); return h?.poi === undefined ? { q, r } : { q, r, pointOfInterest: { name: h.poi, isDiscovered: g.found.has(h.poi) } }; } };
  globalThis.game = {
    characterName: 'Ada', gp: { add: (n) => { g.gp += n; }, amount: 1e6, media: '' },
    cartography: { activeMap: map, worldMaps: { getObjectByID: () => map }, travelCostMultiplier: 1 },
    skills: { getObjectByID: () => undefined }, items: { getObjectByID: (id) => ({ id, name: id }) }, stats: { itemFindCount: () => 0 }, bank: { getQty: () => 0 },
  };
  const record = { tasks: {} };
  const skill = { record, renderQueue: {}, payXP: (n) => { g.xp += n; return { xp: n, abyssal: false }; }, jobXP: (n) => ({ xp: n, abyssal: false }) };
  const state = {
    voyageSkill: () => skill, onSettingsChange() {}, position: () => g.pos, cargo: { portHere: () => g.here },
    gear: { payOf: (n) => Math.round(n * 1.15) }, apCurrency: () => ({ add: (n) => { g.ap += n; }, media: '' }),
    clockNow: () => g.now ?? Date.now(),
  };
  const ctx = { patch: (_, name) => ({ after: (fn) => { if (name === 'setPlayerPosition') moved = fn; } }), onCharacterLoaded() {}, getResourceUrl: (x) => x };
  g.api = install(ctx, { state, TM, CM, M, shipModel, terrainMod, stranded: undefined, hexes, shortNumber: String, log() {} });
  g.move = (q, r) => { g.pos = { q, r }; moved(); };
  g.take = (cur) => { g.api.cur(); record.tasks.cur = cur; };
  g.record = record;
  return g;
}
const pass = (over = {}) => { const p = at('BeginningPort'); return { k: 'pass', id: 'x', poi: 'BeginningPort', from: 'BeaconPort', q: p.q, r: p.r, gp: 10000, xp: 300, hexes: 15, name: 'Cora', base: 0, at: 0, due: 0, ...over }; };

test('a passenger is set down at a place a catch-up only passed, and pays once', async () => {
  const g = setup();
  g.take(pass());
  const p = at('BeginningPort');
  g.move(p.q, p.r);
  g.move(p.q + 1, p.r);
  g.move(p.q, p.r);
  g.move(p.q + 2, p.r);
  await wait();
  assert.equal(g.api.has(), false);
  assert.equal(g.gp, 11500);
  assert.equal(g.said.length, 1);
});

test('lateness is judged by the time the place was reached, not by when you came back', async () => {
  const hour = 3600000;
  const due = Date.now() - 5 * hour;
  const p = at('BeginningPort');
  const inTime = setup();
  inTime.take(pass({ due }));
  inTime.now = due - hour;
  inTime.move(p.q, p.r);
  inTime.now = due + hour;
  inTime.move(p.q + 1, p.r);
  await wait();
  assert.equal(inTime.xp, 300, 'full pay');
  const late = setup();
  late.take(pass({ due }));
  late.now = due + hour;
  late.move(p.q, p.r);
  await wait();
  assert.equal(late.xp, 0);
  assert.equal(late.gp, 5750, 'half the fare');
});

test('a place with the same numbers on the other map is not the place', async () => {
  const g = setup();
  g.take(pass({ m: 'abyss' }));
  const p = at('BeginningPort');
  g.move(p.q, p.r);
  await wait();
  assert.equal(g.api.has(), true);
});

test('the notice says the GP really paid, gear and all, and the Abyssal Pieces', async () => {
  const g = setup();
  g.take(pass({ ap: 40 }));
  const p = at('BeginningPort');
  g.move(p.q, p.r);
  await wait();
  assert.equal(g.gp, 11500);
  assert.equal(g.ap, 40);
  assert.match(g.said[0], /"gp":"11500"/);
  assert.match(g.said[0], /MOD_VOY_TASK_AND_AP \{"ap":"40"\}/);
});

test('a place found leaves every board and cannot be taken; the task already taken for it still pays', async () => {
  const g = setup();
  const target = at('BanditHideout');
  const season = M.seasonOf(Date.now());
  g.api.cur();
  for (const poi of ['BeginningPort', 'BustlingPort']) {
    const list = TM.makeNotices(at(poi), season, { places: [target], costOf: () => 10000 }, () => 0);
    assert.ok(list.some((n) => n.k === 'reach'));
    g.record.tasks.boards[poi] = { s: season, list };
  }
  const reachAt = (poi) => g.record.tasks.boards[poi].list.find((n) => n.k === 'reach')?.id;
  const second = reachAt('BustlingPort');
  g.here = at('BeginningPort');
  g.api.onClick({ dataset: { task: 'take', id: reachAt('BeginningPort') } }, 'BeginningPort');
  assert.equal(g.api.has(), true);
  g.found.add('BanditHideout');
  g.move(target.q, target.r);
  await wait();
  assert.equal(g.api.has(), false, 'done');
  assert.ok(g.gp > 0);
  const paid = g.gp;
  g.move(0, 0);
  g.here = at('BustlingPort');
  g.api.onClick({ dataset: { task: 'take', id: second } }, 'BustlingPort');
  assert.equal(g.api.has(), false, 'the second one is not there to take');
  assert.equal(reachAt('BustlingPort'), undefined);
  assert.equal(g.gp, paid);
});

test('a route can settle a passenger at once, before the moves are over, and she pays only once', async () => {
  const g = setup();
  g.take(pass());
  const p = at('BeginningPort');
  g.move(p.q, p.r);
  assert.equal(g.api.passenger()?.name, 'Cora');
  g.api.settle();
  assert.equal(g.api.passenger(), undefined);
  await wait();
  g.api.settle();
  assert.equal(g.gp, 11500);
});
