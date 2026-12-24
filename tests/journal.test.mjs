// The Captain's Journal's recording (src/journal.mjs): what the game's own calls write into it, with a stand-in game.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as model from '../src/voyage-model.mjs';
import * as journalModel from '../src/journal-model.mjs';
import * as shipModel from '../src/ship-model.mjs';
import * as rules from '../src/rules.mjs';
import * as terrainMod from '../src/terrain.mjs';
import { install } from '../src/journal.mjs';

/** A game with one crop, one ore and one Abyss ore, two islands of one hex each at (5, 5) and (7, 5), the sea between. */
function rig({ zones = true, abyssal = 1 } = {}) {
  const patches = {};
  for (const c of ['GatheringSkill', 'Farming', 'Skill', 'CombatManager', 'Bank', 'Shop', 'WorldMap']) globalThis[c] = c;
  const after = (key) => (fn) => { (patches[key] ??= []).push(fn); };
  const ctx = {
    getResourceUrl: (x) => x,
    patch: (cls, name) => ({ after: after(`${cls}.${name}`), before: after(`${cls}.${name}`), replace: after(`${cls}.${name}`) }),
    onCharacterLoaded() {}, onInterfaceReady() {},
  };
  const added = [];
  const actions = {
    'melvorD:Farming': [{ id: 'melvorD:Carrot', name: 'Carrot', level: 1 }],
    'melvorD:Mining': [{ id: 'melvorD:Copper_Ore', name: 'Copper', level: 1 }, { id: 'melvorItA:Abyssium_Ore', name: 'Abyssium', level: 1, abyssalLevel: 20 }],
  };
  const skills = Object.fromEntries(Object.entries(actions).map(([id, list]) => [id, { id, name: id, level: 50, abyssalLevel: abyssal, isUnlocked: true, actions: { getObjectByID: (a) => list.find((x) => x.id === a) } }]));
  const map = {};
  globalThis.document = { addEventListener() {} };
  globalThis.window = { matchMedia: () => ({ matches: false }) };
  globalThis.getLangString = (k) => k;
  globalThis.templateLangString = (k) => k;
  globalThis.game = {
    items: { getObjectByID: (id) => ({ id, name: id, media: '' }) }, skills: { getObjectByID: (id) => skills[id] },
    bank: { addItem: (item) => { added.push(item.id); return true; }, getQty: () => 0 }, notifications: { createInfoNotification() {} }, cartography: { activeMap: map },
  };
  const record = model.defaultSave();
  const at = { q: 0, r: 0 };
  const land = { '5,5': 1, '7,5': 2, '15,9': 3 }; // the last: the game's start, on the mainland
  const recAt = (h) => ({ q: h.q, r: h.r, terrain: land[`${h.q},${h.r}`] === undefined ? 'water' : 'grasslands', features: [] });
  const terrain = { get: (q, r) => recAt({ q, r }), landmass: (q, r) => land[`${q},${r}`], placesFor: () => [], neighbours: () => [], all: () => [] };
  const state = {
    zoneTable: { skills: Object.fromEntries(Object.entries(actions).map(([id, list]) => [id, { actions: Object.fromEntries(list.map((a) => [a.id, {}])) }])) },
    zonesOn: () => zones, zoneCandidates: () => [], voyageSkill: () => ({ level: 1, record }), active: () => true, settings: {}, terrain, homeTerrain: terrain,
    position: () => ({ ...at }), recordAt: recAt, mOf: () => undefined, mapM: () => undefined, listeners: [], ruleOpts: () => ({}),
    ship: { geo: () => ({ islandOf: (r) => ({ '5,5': { id: 'western' }, '7,5': { id: 'golden' } })[`${r.q},${r.r}`] }) },
  };
  const api = install(ctx, { state, model, journalModel, courierModel: {}, figures: {}, shipModel, storesModel: {}, rules, terrainMod, helpLayout: { pctOf: String }, shortNumber: String, decimal: String, log() {} });
  const moveTo = (q, r) => { at.q = q; at.r = r; for (const fn of patches['WorldMap.setPlayerPosition'] ?? []) fn.call(map); };
  return { api, state, record, patches, added, moveTo };
}
const settle = () => new Promise((done) => { setTimeout(done, 5); });

test('a harvest rolls for the Farmer’s Almanac by the time the crop took', () => {
  const g = rig();
  const crop = { id: 'melvorD:Carrot' };
  const plot = { plantedRecipe: crop, growthTime: journalModel.REVEAL_HOURS * 3600000 };
  const harvest = g.patches['Farming.harvestPlot'][0];
  const real = Math.random;
  Math.random = () => 0.5;
  try {
    // The game clears the plot as it harvests it.
    harvest.call({ id: 'melvorD:Farming' }, (p) => { p.plantedRecipe = undefined; p.growthTime = 0; return true; }, plot);
    assert.equal(g.added.length, 1);
    // A crop left in the ground (a full bank) rolls nothing.
    harvest.call({ id: 'melvorD:Farming' }, () => false, { plantedRecipe: crop, growthTime: 1e12 });
    assert.equal(g.added.length, 1);
  } finally { Math.random = real; }
});

test('islands passed in one burst of moves are all noted, each at the hex landed on', async () => {
  const g = rig();
  for (const [q, r] of [[4, 5], [5, 5], [6, 5], [7, 5], [8, 5]]) g.moveTo(q, r);
  await settle();
  assert.deepEqual(journalModel.placesOf(g.record.journal, 'island').map((p) => [p.id, p.q, p.r]), [['western', 5, 5], ['golden', 7, 5]]);
});

test('a rumour charts nothing with zones off', () => {
  const off = rig({ zones: false });
  assert.equal(off.api.canChartAny(), false);
  assert.equal(off.api.chartAny(), undefined);
  assert.deepEqual(off.record.journal.charted, []);
  assert.equal(rig().api.canChartAny(), true);
});

test('a rumour never charts what your abyssal level is short of', () => {
  const low = rig();
  while (low.api.chartAny(() => 0) !== undefined);
  assert.deepEqual([...low.record.journal.charted].sort(), ['melvorD:Carrot', 'melvorD:Copper_Ore']);
  const high = rig({ abyssal: 20 });
  while (high.api.chartAny(() => 0) !== undefined);
  assert.ok(high.record.journal.charted.includes('melvorItA:Abyssium_Ore'));
});

test('using a port takes the mark of a trade noted there with it', () => {
  const g = rig();
  const j = g.record.journal;
  journalModel.addPlace(j, 'trade', '5,5', 5, 5);
  journalModel.markUnread(j, 'p:trade|5,5', 'new', 100);
  g.api.portUsed('BeginningPort', model.PORT_DEEDS[0], { q: 5, r: 5 });
  assert.deepEqual(Object.keys(j.unread), ['p:port|BeginningPort']);
});

test('a Folk at work finds its own hex, not yours, and leaves your miss alone', () => {
  const g = rig();
  const ore = { id: 'melvorD:Copper_Ore', name: 'Copper' };
  const dig = () => { for (const f of g.patches['GatheringSkill.action']) f.call({ id: 'melvorD:Mining', selectedRock: ore, currentActionInterval: 3000 }, () => {}); };
  g.moveTo(7, 5);
  g.api.miss(ore, { q: 7, r: 5 });
  g.state.workHex = () => ({ q: 5, r: 5 });
  dig();
  assert.deepEqual([g.record.journal.found[ore.id], g.record.journal.missed[ore.id]], [['5,5'], ['7,5']]);
  g.state.workHex = () => ({ q: 7, r: 5 });
  dig();
  assert.deepEqual([g.record.journal.found[ore.id], g.record.journal.missed[ore.id]], [['5,5', '7,5'], undefined]);
});
