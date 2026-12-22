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
