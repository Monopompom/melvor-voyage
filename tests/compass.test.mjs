import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as model from '../src/voyage-model.mjs';
import * as terrainMod from '../src/terrain.mjs';

const noop = () => {};
globalThis.getLangString = (k) => k;
globalThis.templateLangString = (k, v) => (k === 'MOD_VOY_COMPASS_READING' ? `Compass: ${v.word}, pointing <${v.dir}>${v.time}.` : `${k} ${Object.values(v)}`);
globalThis.HexCoords = class { constructor(q, r) { Object.assign(this, { q, r }); } };
const { install } = await import('../src/compass.mjs');

function rig() {
  let ms = 1;
  let turn = 'a';
  const map = { id: 'm', playerPosition: { q: 0, r: 0 }, getHex: (h) => h, computePath: (a, b) => [b, a] };
  globalThis.game = { skills: { getObjectByID: () => ({ level: 110 }) }, cartography: { activeMap: map, worldMaps: { getObjectByID: () => map } } };
  const state = {
    listeners: [], settings: {}, mOf: () => undefined, terrain: { version: 1 }, weather: { key: () => turn, windKey: () => '' },
    clock: { on: () => true, routeMs: () => ms, duration: String },
  };
  install({ patch: () => ({ before: noop, after: noop, replace: noop }), characterStorage: { getItem: noop, setItem: noop }, onCharacterLoaded: noop, onInterfaceReady: noop, onModsLoaded: noop, onCharacterSelectionLoaded: noop },
    { state, rules: {}, terrainMod, model, helpLayout: {}, shortNumber: String, log: noop });
  return { state, say: () => state.compass.describe({ word: 'hot', dir: 'N', distance: 1, target: { q: 1, r: 0, t: 'water' } }), sails: (x) => { ms = x; }, turns: (x) => { turn = x; } };
}

test('the trip time follows the weather and a change of what you travel with', () => {
  const { state, say, sails, turns } = rig();
  assert.match(say().text, /TIME 1/);
  sails(2);
  turns('b');
  assert.match(say().text, /TIME 2/, 'the weather turned');
  sails(3);
  for (const f of state.listeners) f();
  assert.match(say().text, /TIME 3/, 'something changed');
});

test('`bare` is the reading without its label, the rest escaped as before', () => {
  const { say } = rig();
  const { html, bare } = say();
  assert.match(html, /^<span class="voyage-compass-line">Compass: <b class="voyage-compass-hot">/);
  assert.match(bare, /^<span class="voyage-compass-line"><b class="voyage-compass-hot">.*<\/b>, pointing &lt;/);
});
