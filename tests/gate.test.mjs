import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as terrainMod from '../src/terrain.mjs';
import * as zones from '../src/zones.mjs';
import * as rules from '../src/rules.mjs';

for (const k of ['Skill', 'CombatManager', 'Game', 'Cartography', 'Bank', 'Shop', 'WorldMap', 'Tutorial', 'SlayerTask']) globalThis[k] = class {};
globalThis.window = {};
const { install, actionReach } = await import('../src/gate.mjs');

const data = (n) => JSON.parse(readFileSync(new URL(`../data/${n}.json`, import.meta.url), 'utf8'));
const ID = 'melvorD:Woodcutting';
// The hex (6,15) of the Abyss: ground of the Abyssia trees.
const terrain = terrainMod.createTerrain(data('abyss_terrain'));
const zoneTable = data('abyss_zones');

function gate({ level = 99, abyssalLevel }) {
  const actions = [['Abyssia', 1], ['Twisted', 5]].map(([n, deep]) => ({ id: `melvorItA:${n}`, name: n, level: 1, abyssalLevel: deep, realm: { isUnlocked: true } }));
  const skill = { level, abyssalLevel, actions: { allObjects: actions, getObjectByID: (id) => actions.find((a) => a.id === id) } };
  globalThis.game = { skills: { getObjectByID: () => skill } };
  const state = {
    zoneTable, terrain, abyssActionIds: new Set(actions.map((a) => a.id)), active: () => true, settings: { zones: () => true }, listeners: [],
    position: () => terrain.get(6, 15), mOf: terrainMod.mapOf, recordAt: (h) => h, abyss: { here: () => 'abyss', mapOfAction: () => 'abyss' },
    ruleOpts: () => ({ strictness: 'strict', neighbours: (r) => terrain.neighbours(r.q, r.r) }),
  };
  const noop = () => {};
  const warn = console.warn;
  console.warn = noop;
  install({ patch: () => ({ before: noop, after: noop, replace: noop }), onModsLoaded: noop, onInterfaceReady: noop, onCharacterLoaded: noop }, { state, rules, terrainMod, zones, helpLayout: {}, log: noop });
  console.warn = warn;
  return { state, skill };
}

test('an Abyss tree at your abyssal level works on its hex; above it, it comes later', () => {
  const { state } = gate({ abyssalLevel: 1 });
  assert.deepEqual(state.zoneActionsHere(ID).map((a) => a.name), ['Abyssia']);
  assert.deepEqual(state.zoneActionsHere(ID, { later: true }).filter((a) => a.name === 'Abyssia'), []);
  const none = gate({ abyssalLevel: 0 });
  assert.deepEqual(none.state.zoneActionsHere(ID), []);
  assert.equal(none.state.zoneActionsHere(ID, { later: true })[0].name, 'Abyssia');
});

test('an abyssal level gained adds its trees to the places the compass looks for', () => {
  const { state, skill } = gate({ abyssalLevel: 1 });
  const before = state.skillTargets(ID).length;
  skill.abyssalLevel = 5;
  assert.ok(state.skillTargets(ID).length > before);
});

test('a Folk is let work by the realm of what is picked, not the realm its skill page shows', () => {
  const guards = {};
  const smithing = { id: 'melvorD:Smithing', name: 'Smithing', getRealmOptions: () => ['world', 'abyss'] };
  globalThis.game = { skills: { getObjectByID: () => smithing } };
  globalThis.getLangString = (k) => k;
  globalThis.templateLangString = (k) => k;
  const state = {
    zoneTable, terrain, abyssActionIds: new Set(), active: () => true, settings: { zones: () => true }, listeners: [],
    position: () => terrain.get(6, 15), mOf: () => 'abyss', recordAt: (h) => h, folksMapOk: () => true,
    folksApi: () => ({ registerGuard: (what, fn) => { guards[what] = fn; } }),
    abyss: { here: () => 'abyss', names: () => ({ home: 'Melvor' }), abyssRealm: (r) => r === 'abyss', mapOfAction: (a) => a.realm, mapOfSkill: (s) => s.currentRealm },
    ruleOpts: () => ({ strictness: 'strict', neighbours: (r) => terrain.neighbours(r.q, r.r) }),
  };
  const noop = () => {};
  const { warn, error } = console;
  console.warn = noop;
  console.error = noop; // the other mods-loaded steps want the game's own classes
  try {
    install({ patch: () => ({ before: noop, after: noop, replace: noop }), onModsLoaded: (f) => { try { f(); } catch {} }, onInterfaceReady: noop, onCharacterLoaded: noop }, { state, rules: { ...rules, isGated: () => false }, terrainMod, zones, helpLayout: {}, log: noop });
  } finally { console.warn = warn; console.error = error; }
  const folk = { id: 'f1', name: 'Ada', travel: 'stay', place: terrain.get(6, 15) };
  const ask = (page, picked) => {
    const skill = { ...smithing, currentRealm: page, activeRecipe: picked === undefined ? undefined : { id: 'x', realm: picked } };
    game.skills.getObjectByID = () => skill;
    return guards.work({ folk, skillId: skill.id, skill })?.reason;
  };
  assert.match(ask('abyss', 'world') ?? 'let through', /FOLK_AWAY_WORLD/);
  assert.equal(ask('world', 'abyss'), undefined);
  assert.equal(ask('abyss', 'abyss'), undefined);
  // Nothing picked yet: the page's realm speaks.
  assert.match(ask('world') ?? 'let through', /FOLK_AWAY_WORLD/);
});

test('actionReach names the level still short, the ordinary one first', () => {
  const skill = { level: 50, abyssalLevel: 10 };
  assert.deepEqual(actionReach({ level: 60, abyssalLevel: 20 }, skill), { ok: false, level: 60, abyssal: false });
  assert.deepEqual(actionReach({ level: 1, abyssalLevel: 20 }, skill), { ok: false, level: 20, abyssal: true });
  assert.deepEqual(actionReach({ level: 1, abyssalLevel: 10 }, skill), { ok: true, level: 10, abyssal: true });
  assert.deepEqual(actionReach({ level: 50 }, skill), { ok: true, level: 50, abyssal: false });
  assert.deepEqual(actionReach({ level: 1, abyssalLevel: 1 }, skill, false), { ok: false, level: 1, abyssal: true });
});
