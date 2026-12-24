// A hull upgrade in the game (src/ship.mjs): the new hull leaves the yard sound, so a careen of the old one ends with it,
// while its hold, its fittings and its berth stay.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as shipModel from '../src/ship-model.mjs';
import * as terrainMod from '../src/terrain.mjs';
import { install } from '../src/ship.mjs';

globalThis.getLangString = (k) => k;
globalThis.templateLangString = (k) => k;
globalThis.setInterval = () => 0;
globalThis.notifyPlayer = (_s, text) => { throw new Error(text); };
for (const name of ['WorldMap', 'HexOverviewElement']) globalThis[name] = class {};
globalThis.Costs = class { addCurrency() {} addItem() {} checkIfOwned() { return true; } consumeCosts() {} };

test('an upgrade ends the careen of the old hull and keeps the hold and the fittings', () => {
  globalThis.game = { gp: {}, items: { getObjectByID: () => undefined }, notifications: { createSuccessNotification: () => {} }, cartography: { renderQueue: {} }, tutorial: { complete: true } };
  const hold = [{ id: 'a:Bar', qty: 5 }];
  const record = { boat: { hull: 'dinghy', q: 0, r: 0, cond: 40, hold, fit: ['copper'], careen: { end: 9e9, to: 90 } }, ship: null };
  const state = {
    voyageSkill: () => ({ level: 120, record, renderQueue: {} }), active: () => true, position: () => ({ q: 0, r: 0 }), recordAt: (h) => ({ q: h.q, r: h.r, t: 'beach', f: ['port'] }),
    stores: { loadingHere: () => ({ place: 'port' }) }, onSettingsChange: () => {}, listeners: [],
  };
  const ctx = { getResourceUrl: (x) => x, patch: () => ({ before: () => {}, after: () => {}, replace: () => {} }), onInterfaceReady: () => {}, onCharacterLoaded: () => {} };
  const api = install(ctx, { state, model: {}, shipModel, terrainMod, helpLayout: {}, log: () => {} }) ?? state.ship;
  assert.equal(api.upgrade('boat'), true);
  assert.equal(record.boat.hull, 'longboat');
  assert.equal(record.boat.cond, 100);
  assert.equal(record.boat.careen, undefined);
  assert.deepEqual(record.boat.hold, hold);
  assert.deepEqual(record.boat.fit, ['copper']);
});

/** The big ship alone at sea, on a clock of the test's own. */
function atSea(over) {
  globalThis.game = { gp: {}, items: { getObjectByID: () => undefined }, notifications: { createSuccessNotification: () => {} }, cartography: { renderQueue: {} }, tutorial: { complete: true } };
  const record = { boat: null, ship: { hull: 'galleon', q: 0, r: 0, cond: 100, hold: [], fit: [], ...over } };
  const clock = { now: 0 };
  const state = {
    voyageSkill: () => ({ level: 120, record, renderQueue: {} }), active: () => true, position: () => ({ q: 0, r: 0 }), recordAt: (h) => ({ q: h.q, r: h.r, t: 'water' }), gameNow: () => clock.now,
    stores: { loadingHere: () => undefined }, onSettingsChange: () => {}, listeners: [],
  };
  const ctx = { getResourceUrl: (x) => x, patch: () => ({ before: () => {}, after: () => {}, replace: () => {} }), onInterfaceReady: () => {}, onCharacterLoaded: () => {} };
  const api = install(ctx, { state, model: {}, shipModel, terrainMod, helpLayout: {}, log: () => {} }) ?? state.ship;
  return { api, record, clock };
}

test('wear of half points, hex by hex, adds up to what the whole way was said to take', () => {
  const { api, record } = atSea();
  for (let i = 0; i < 8; i++) { api.setCond(api.cond('ship') - 2.5, 'ship'); assert.ok(Number.isInteger(record.ship.cond)); }
  assert.equal(record.ship.cond, 80);
  api.setCond(77.5, 'ship');
  assert.deepEqual([record.ship.cond, record.ship.worn], [78, 0.5]);
  api.setCond(100, 'ship');
  assert.deepEqual([record.ship.cond, record.ship.worn], [100, undefined], 'mended: nothing waits');
  api.setCond(98, 'ship');
  assert.equal(record.ship.cond, 98);
});

test('a patch at sea adds what it mends and leaves the wear taken meanwhile', () => {
  const { api, record, clock } = atSea({ cond: 30, careen: shipModel.careenOf(30, 50, 0, { x: 2, patch: true }) });
  api.setCond(10, 'ship');
  clock.now = 1e9;
  for (let i = 0; i < 20; i++) api.careenTick();
  assert.deepEqual([record.ship.cond, record.ship.careen], [30, undefined]);
});

test('the map is centred on a hex only once it is ready: the first time after a load it still sets itself up', async () => {
  const { api } = atSea();
  const moves = [];
  const active = {};
  game.cartography.activeMap = active;
  globalThis.cartographyMap = { viewport: { scaled: 0.5, center: { x: 1, y: 2 } }, animateMoveToHex: (h, z) => moves.push([h.q, z]), moveToHex: (h, z) => moves.push(['jump', h.q, z]) };
  api.centreOn({ q: 4 });
  await new Promise((r) => { setTimeout(r, 150); });
  assert.deepEqual(moves, [], 'the game would put its camera back on the player');
  Object.assign(cartographyMap, { _initialized: true, lastDrawnMap: active });
  Object.assign(cartographyMap.viewport, { screenWidth: 800, screenHeight: 600 });
  await new Promise((r) => { setTimeout(r, 250); });
  assert.deepEqual(moves, [[4, 0.5]]);
  api.centreOn({ q: 5 });
  assert.deepEqual(moves.at(-1), [5, 0.5], 'ready: at once');
  cartographyMap.viewport.center = { x: NaN, y: NaN };
  api.centreOn({ q: 6 });
  assert.deepEqual(moves.at(-1), ['jump', 6, 1], 'no place to move from');
  delete globalThis.cartographyMap;
});

test('on a phone the hex goes to the middle of the open part of the map; a panel kept but hidden covers nothing', () => {
  const { api } = atSea();
  const active = {};
  game.cartography.activeMap = active;
  const box = (top, bottom) => ({ top, bottom, height: bottom - top, width: 360 });
  const el = (rect, visibility = 'visible') => ({ getBoundingClientRect: () => rect, visibility });
  const seen = [];
  const at = (here, dock) => {
    globalThis.window = { matchMedia: () => ({ matches: true }), innerHeight: 800, getComputedStyle: (e) => ({ visibility: e.visibility }) };
    globalThis.document = { querySelector: () => here, getElementById: () => dock };
    globalThis.cartographyMap = {
      _initialized: true, lastDrawnMap: active, bottomLeftOverlay: { parentElement: el(box(200, 800)) },
      viewport: { scaled: 1, screenWidth: 360, screenHeight: 600, center: { x: 0, y: 0 }, animate: (o) => seen.push(o.position.y) },
      animateMoveToHex: () => seen.push('middle'),
    };
    api.centreOn({ q: 4, map: { getHexOrigin: () => ({ x: 0, y: 1000 }) } });
    return seen.at(-1);
  };
  const kept = globalThis.window;
  const doc = globalThis.document;
  try {
    assert.equal(at(el(box(200, 400)), null), 900, 'the Here panel over the top');
    assert.equal(at(null, el(box(500, 800))), 1150, 'the editor docked at the foot');
    assert.equal(at(el(box(300, 480), 'hidden'), el(box(500, 800))), 1150, 'the hidden Here panel does not count');
    assert.equal(at(el(box(300, 480)), el(box(500, 800))), 'middle', 'nothing open left: the game’s own middle');
  } finally {
    globalThis.window = kept; globalThis.document = doc;
    delete globalThis.cartographyMap;
  }
});
