// Treasure maps live, against stubs of the game: the wrecks that give one, and the guards left on prizes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from '../src/treasure-model.mjs';
import * as CM from '../src/charts-model.mjs';
import { install } from '../src/treasure.mjs';

const { hexes } = JSON.parse(readFileSync(new URL('../data/hex_terrain.json', import.meta.url), 'utf8'));
const seas = CM.seas(hexes, ['FakePort']);
const facts = [{ k: 'class', t: 'grasslands' }];
const map = (id, over = {}) => ({ id, grade: 3, q: 4, r: -1, facts, dug: [], at: 0, ...over });

function setup(maps) {
  const g = { banked: [], pos: { q: 4, r: -1 }, guards: [] };
  globalThis.getLangString = (key) => key;
  globalThis.templateLangString = (key) => key;
  globalThis.numberWithCommas = String;
  globalThis.setInterval = () => 0;
  globalThis.WorldMapDisplayElement = class {};
  globalThis.BankSelectedItemMenuElement = class {};
  globalThis.HexCoords = class { constructor(q, r) { this.q = q; this.r = r; } };
  globalThis.SwalLocale = { fire() {} };
  globalThis.game = {
    _isInOnlineLoop: true, gp: { add() {}, media: '' }, items: { getObjectByID: (id) => ({ id, name: id, media: '' }) },
    bank: { addItem: (item) => { g.banked.push(item.id); return true; } }, notifications: { createInfoNotification() {} },
  };
  const skill = { record: { maps }, renderQueue: {}, level: 1 };
  const state = g.state = {
    voyageSkill: () => skill, charts: { seaOf: (poi) => seas[poi] }, position: () => g.pos, gameNow: () => 1e9,
    encounters: { E: { bandsOf: () => ['smugglers'] }, guardFight: (c) => { g.guards.push(c.id); return true; } },
  };
  g.api = install({ patch: () => ({ after() {} }), onInterfaceReady() {}, getResourceUrl: (x) => x }, { state, T, hexes, terrainMod: {}, helpLayout: { shortDuration: String, bandHead: () => '', helpHtml: () => '' }, shortNumber: String, log() {} });
  g.maps = () => { g.api.held(); return skill.record.maps; };
  return g;
}
const rolled = (value, fn) => { const was = Math.random; Math.random = () => value; try { return fn(); } finally { Math.random = was; } };

test('a port on a sea with a wreck gives a map, one without never does', () => {
  const g = setup({});
  const at = new Map(hexes.map((h) => [`${h.q},${h.r}`, h]));
  const wrecked = (poi) => seas[poi].some((h) => at.get(`${h.q},${h.r}`).f?.includes('wreckage'));
  const ports = Object.keys(seas);
  assert.ok(ports.some(wrecked) && !ports.every(wrecked));
  for (const poi of ports) assert.equal(rolled(0, () => g.api.rollWreck(poi)) !== undefined, wrecked(poi), poi);
  assert.equal(rolled(0.99, () => g.api.rollWreck(ports.find(wrecked))), undefined, 'now and then only');
});

test('two maps to one hex: throwing one away leaves the other its guard', () => {
  const g = setup({ held: [map('m5'), map('m37')], left: [{ id: 'm5', q: 4, r: -1, grade: 3, band: 'smugglers' }] });
  assert.equal(g.api.throwAway('m37'), true);
  assert.deepEqual(g.api.left().map((x) => x.id), ['m5']);
  g.api.throwAway('m5');
  assert.deepEqual(g.api.left(), []);
});

test('a map that falls apart takes the guard on its prize with it', () => {
  const g = setup({ held: [map('m5', { dug: [[1, 1], [2, 2]] })], left: [{ q: 4, r: -1, grade: 3, band: 'smugglers' }], dig: { id: 'm5', q: 9, r: 9, start: 0, end: 1 } });
  assert.equal(g.api.left().length, 1);
  g.api.finish();
  assert.deepEqual(g.maps().held, []);
  assert.deepEqual(g.api.left(), []);
});

test('a guard left waits for its own map, not for the next one to the same hex', () => {
  const g = setup({ held: [map('m5'), map('m37')], left: [{ id: 'm5', q: 4, r: -1, grade: 3, band: 'smugglers' }], dig: { id: 'm37', q: 4, r: -1, start: 0, end: 1 } });
  assert.equal(g.api.busyHere(), true);
  rolled(0.99, () => g.api.finish());
  assert.deepEqual(g.guards, [], 'm37 is not guarded');
  assert.deepEqual(g.maps().held.map((m) => m.id), ['m5']);
  g.maps().dig = { id: 'm5', q: 4, r: -1, start: 0, end: 1 };
  rolled(0.99, () => g.api.finish());
  assert.deepEqual(g.guards, ['treasure:m5']);
  assert.equal(g.api.left().length, 1, 'until it is beaten');
  rolled(0.99, () => g.api.guardDone('m5', true));
  assert.deepEqual(g.api.left(), []);
});

test('a dig done while you were away is read on your return, though a voyage has taken you on', () => {
  for (const [left, guarded] of [[0, 0.99], [2, 0.99], [2, 0]]) {
    const g = setup({ held: [map('m5')], dig: { id: 'm5', q: 4, r: -1, start: 0, end: 5e8 } });
    game._isInOnlineLoop = false;
    for (let i = 0; i < 200; i++) g.api.passiveTick();
    assert.equal(g.maps().dig.done, true);
    g.pos = { q: 4 + left, r: -1 };
    for (let i = 0; i < 200; i++) g.api.passiveTick();
    game._isInOnlineLoop = true;
    rolled(guarded, () => { for (let i = 0; i < 20; i++) g.api.passiveTick(); });
    assert.equal(g.maps().dig, undefined);
    // Unguarded it is paid; guarded, the guard stays on the hex and no fight opens on one you have left.
    assert.deepEqual([g.maps().held.length, g.api.left().length, g.guards.length], guarded === 0 ? [1, 1, 0] : [0, 0, 0]);
  }
  // Left before it was done: stopped, as before.
  const g = setup({ held: [map('m5')], dig: { id: 'm5', q: 4, r: -1, start: 0, end: 2e9 } });
  g.pos = { q: 6, r: -1 };
  for (let i = 0; i < 20; i++) g.api.passiveTick();
  assert.deepEqual([g.maps().dig, g.maps().held.length], [undefined, 1]);
});

test('what a dig brought waits for the popup that is open: Welcome Back is not replaced', () => {
  const g = setup({ held: [map('m5', { dug: [[1, 1], [2, 2]] })], dig: { id: 'm5', q: 9, r: 9, start: 0, end: 1 } });
  const shown = [];
  const waiting = [];
  globalThis.SwalLocale = { fire: (o) => { shown.push(o); } };
  g.state.whenNoModal = (fn, forever) => { waiting.push([fn, forever]); };
  g.api.finish();
  assert.equal(shown.length, 0, 'not over the open popup');
  assert.equal(waiting.length, 1);
  assert.equal(waiting[0][1], true, 'however long that one stays open');
  waiting[0][0]();
  assert.equal(shown.length, 1);
});
