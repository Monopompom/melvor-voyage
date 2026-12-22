// The weather in the game (src/weather.mjs) on two small seas: storms are the character's own (two played in one sitting
// never share them), and the Fall harvest follows the place that is loaded at, not the map shown.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as W from '../src/weather-model.mjs';
import * as shipModel from '../src/ship-model.mjs';
import * as terrainMod from '../src/terrain.mjs';
import { install } from '../src/weather.mjs';

globalThis.getLangString = (k) => k;
globalThis.templateLangString = (k) => k;
for (const name of ['Game', 'OfflineProgressElement']) globalThis[name] = class {};

const sea = [];
for (let q = 0; q < 30; q += 1) for (let r = 0; r < 30; r += 1) sea.push({ q, r, t: 'water', f: [], shore: 9 });
const table = { all: () => sea, get: (q, r) => sea[q * 30 + r], neighbours: () => [], setLayer: () => {}, for() { return this; } };

/** Fall: storms more often, and the harvest. */
const FALL = Array.from({ length: 20 }, (_, i) => i).find((o) => W.harvestRates({ food: 0.5, fuel: 0.5 }, o).food > 0.5);

function setup({ order = W.SPRING, onAbyss = false } = {}) {
  globalThis.game = { township: { townData: { townCreated: true, season: { order } } }, notifications: {} };
  const s = { record: { wind: 1234 }, onAbyss };
  const ctx = { getResourceUrl: (x) => x, patch: () => ({ before: () => {}, after: () => {} }) };
  const state = { listeners: [], terrain: table, abyss: {}, settings: {}, onAbyss: () => s.onAbyss, voyageSkill: () => ({ record: s.record }), gameNow: () => 0, timed: () => true };
  install(ctx, { state, W, shipModel, terrainMod, helpLayout: {}, decimal: (n) => `${n}`, log: () => {} });
  s.weather = state.weather;
  return s;
}

test('another character\'s storms are its own at the same hour', () => {
  const s = setup({ order: FALL });
  const start = W.nextWindTurnAt(1.7e12);
  const day = (seed) => {
    s.record = { wind: seed };
    return Array.from({ length: 48 }, (_, i) => s.weather.stormsAt(start + i * W.STORM_STEP_MS).map((x) => [x.q, x.r]));
  };
  // Two seeds with a storm in the same six hours.
  const [a, b] = Array.from({ length: 200 }, (_, i) => 1000 + i).filter((seed) => W.stormOfTurn(seed, W.windTurn(start), FALL, sea) !== undefined);
  const first = day(a);
  const second = day(b);
  assert.ok(first.flat().length > 0);
  assert.notDeepEqual(second, first);
  assert.deepEqual(day(a), first);
});

test('the Fall harvest is the place\'s own: a farm at home while you are on the Abyss, never a place there', () => {
  const rates = { food: 0.5, fuel: 0.5 };
  const home = { q: 1, r: 1 };
  const there = { q: 1, r: 1, m: 'abyss' };
  for (const onAbyss of [false, true]) {
    const { weather } = setup({ order: FALL, onAbyss });
    assert.equal(weather.harvest(rates, home).food, 0.75);
    assert.equal(weather.harvest(rates, there).food, 0.5);
  }
});
