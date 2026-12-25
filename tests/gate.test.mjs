import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as terrainMod from '../src/terrain.mjs';
import * as zones from '../src/zones.mjs';
import * as rules from '../src/rules.mjs';

for (const k of ['Skill', 'CombatManager', 'Game', 'Cartography', 'Bank', 'Shop', 'WorldMap', 'Tutorial', 'SlayerTask', 'Mining']) globalThis[k] = class {};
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
  let zoned; // the game's own "can this be mined", which asks the same lock as a click on any zoned action
  const patch = (cls, name) => ({ before: noop, after: (fn) => { if (name === 'canMineOre') zoned = fn; }, replace: noop });
  install({ patch, onModsLoaded: noop, onInterfaceReady: noop, onCharacterLoaded: noop }, { state, rules, terrainMod, zones, helpLayout: {}, log: noop });
  console.warn = warn;
  return { state, skill, locked: (action) => zoned(true, action) === false };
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
  // Picked in a Worker box: put on your hex by Put ashore's rules, never on the water.
  const pick = (travel) => { game.skills.getObjectByID = () => ({ ...smithing, currentRealm: 'abyss' }); return guards.staff({ action: 'assign', skillId: smithing.id, folk: { id: 'f2', name: 'Bo', travel, place: terrain.get(6, 15) } })?.reason; };
  state.crew = { ashoreRefusal: () => 'under way', waterRefusal: () => undefined };
  assert.equal(pick('with'), 'under way');
  assert.notEqual(pick('idle'), 'under way', 'a Folk ashore beside you is not the crew');
  state.crew = { ashoreRefusal: () => 'water', waterRefusal: () => 'water' };
  assert.equal(pick('idle'), 'water');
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

test('a Folk given its work where it stands is judged by that work, whatever realm the skill page shows', () => {
  const fishing = { id: 'melvorD:Fishing', name: 'Fishing', getRealmOptions: () => ['world', 'abyss'], currentRealm: 'abyss' };
  globalThis.game = { skills: { getObjectByID: () => fishing } };
  globalThis.getLangString = (k) => k;
  globalThis.templateLangString = (k) => k;
  const folk = { id: 'f1', name: 'Ada', travel: 'idle', skillId: fishing.id, place: terrain.get(6, 15) };
  let arriving;
  const noop = () => {};
  const state = {
    zoneTable, terrain, abyssActionIds: new Set(), active: () => true, settings: { zones: () => true }, listeners: [],
    position: () => terrain.get(6, 15), mOf: () => undefined, recordAt: (h) => h, folksMapOk: () => true, folksGuarded: true,
    folksApi: () => ({ registerGuard: noop, workerOf: () => folk }),
    abyss: { here: () => 'abyss', names: () => ({ home: 'Melvor' }), abyssRealm: (r) => r === 'abyss', mapOfAction: (a) => a.realm, mapOfSkill: (x) => x.currentRealm },
    ruleOpts: () => ({ strictness: 'strict', neighbours: (r) => terrain.neighbours(r.q, r.r) }),
    walks: { arriving: () => arriving?.id, arrivingAction: () => arriving?.action },
  };
  const { warn, error } = console;
  console.warn = noop;
  console.error = noop;
  try {
    install({ patch: () => ({ before: noop, after: noop, replace: noop }), onModsLoaded: (f) => { try { f(); } catch {} }, onInterfaceReady: noop, onCharacterLoaded: noop }, { state, rules: { ...rules, isGated: () => false }, terrainMod, zones, helpLayout: {}, log: noop });
  } finally { console.warn = warn; console.error = error; }
  // You stand on the Abyss, so the Fishing page shows the Abyss; the Folk stands on the world map.
  assert.equal(state.skillLockedAtWork(fishing.id), true, 'a start with nothing named is the page realm\'s');
  arriving = { id: 'f1', action: { id: 'fish', realm: 'world' } };
  assert.equal(state.skillLockedAtWork(fishing.id), false, 'a world fish started for it on its own water is world work');
  arriving = { id: 'someone-else', action: { id: 'fish', realm: 'world' } };
  assert.equal(state.skillLockedAtWork(fishing.id), true);
});

test('actionReach names the level still short, the ordinary one first', () => {
  const skill = { level: 50, abyssalLevel: 10 };
  assert.deepEqual(actionReach({ level: 60, abyssalLevel: 20 }, skill), { ok: false, level: 60, abyssal: false });
  assert.deepEqual(actionReach({ level: 1, abyssalLevel: 20 }, skill), { ok: false, level: 20, abyssal: true });
  assert.deepEqual(actionReach({ level: 1, abyssalLevel: 10 }, skill), { ok: true, level: 10, abyssal: true });
  assert.deepEqual(actionReach({ level: 50 }, skill), { ok: true, level: 50, abyssal: false });
  assert.deepEqual(actionReach({ level: 1, abyssalLevel: 1 }, skill, false), { ok: false, level: 1, abyssal: true });
});

test('a Folk picked for a tree is judged where it would cut it: your hex when it moves to you, its own while it works', () => {
  const zoned = (state) => state.zoneActionsHere(ID).length > 0;
  const good = terrain.get(6, 15);
  const at = (you, folk) => {
    const { state, locked } = gate({ abyssalLevel: 1 });
    state.position = () => you;
    state.locked = () => locked({ id: 'melvorItA:Abyssia', name: 'Abyssia' });
    state.folksGuarded = true;
    state.folksApi = () => ({ workerOf: () => folk });
    return state;
  };
  const bad = terrain.all().find((h) => { const s = at(h); s.folksApi = () => ({ workerOf: () => undefined }); return !zoned(s); });
  const folk = (over) => ({ id: 'f1', name: 'Ada', travel: 'stay', skillId: ID, place: bad, ...over });
  assert.ok(at(good, folk()).locked(), 'at work on a hex without it');
  assert.equal(at(good, folk({ skillId: 'melvorD:Mining' })).locked(), false, 'busy elsewhere: it moves to you');
  assert.equal(at(good, folk({ travel: 'with' })).locked(), false, 'with you');
  assert.equal(at(bad, folk({ place: good })).locked(), false, 'at work on its own good hex');
  assert.deepEqual([at(good, folk()).workHex(ID), at(good, folk({ travel: 'with' })).workHex(ID)], [bad, good]);
});

test('fights placed at the portal but fought behind it are not offered in front of it', () => {
  const { state } = gate({ abyssalLevel: 1 });
  const world = terrainMod.createTerrain(data('hex_terrain'));
  const at = world.get(2, 26);
  const farm = { id: 'melvorItA:AbyssalFarmlands', name: 'Farmlands', monsters: [], entryRequirements: [] };
  const near = { id: 'melvorF:Near', name: 'Near', monsters: [], entryRequirements: [] };
  Object.assign(game, { tutorial: { complete: true }, checkRequirements: () => true, combatAreas: { forEach: (f) => [farm, near].forEach((a) => f(a)) } });
  let onAbyss = false;
  Object.assign(state, { terrain: { ...world, placesFor: () => [at] }, position: () => at, abyss: { onAbyss: () => onAbyss, isAbyssArea: (id) => id === farm.id, abyssRealm: () => false } });
  state.settings.combat = () => true;
  assert.equal(state.combatLocked(farm), true);
  assert.deepEqual(state.combatHere(), [near]);
  onAbyss = true;
  assert.deepEqual(state.combatHere(), [farm]);
});

test('a dig site is dug at its place on the world map only: never in the Abyss, whatever the numbers', () => {
  const home = terrainMod.createTerrain(data('hex_terrain'));
  const pois = [...home.all()].filter((h) => h.poi).slice(0, 5);
  const sites = pois.map((p) => ({ id: `melvorAoD:${p.poi}`, name: p.poi, level: 1, isDiscovered: true, poi: { localID: p.poi } }));
  const { state } = gate({ abyssalLevel: 1 });
  game.archaeology = { name: 'Archaeology', isUnlocked: true, level: 99, actions: { allObjects: sites } };
  let onAbyss = false;
  let pos = pois[0];
  Object.assign(state, { terrain: terrainMod.createSwitch(home, () => (onAbyss ? terrain : home), { abyss: terrain }), position: () => pos, abyss: { onAbyss: () => onAbyss, names: () => ({ home: 'Melvor', portal: 'P', gate: 'G' }), GATE: { q: 6, r: 15 }, PORTAL: { q: 2, r: 26 } } });
  assert.deepEqual(state.digSitesHere().filter((s) => s === sites[0]), [sites[0]]);
  assert.equal(state.digAwayText(pos), undefined);
  onAbyss = true;
  pos = { ...terrain.get(6, 15), m: 'abyss' };
  assert.deepEqual(state.digSitesHere(), []);
  assert.equal(state.digLockedHere(), true);
  assert.equal(state.digLocked(sites[0]), true);
  assert.equal(state.digNearest(pos), undefined);
  // The world hex's own numbers, but in the Abyss.
  pos = { q: pois[0].q, r: pois[0].r, m: 'abyss' };
  assert.equal(state.digLocked(sites[0]), true);
});

test('a refusal names a place that is the ground itself once', () => {
  const EN = JSON.parse(readFileSync(new URL('../languages/en.json', import.meta.url), 'utf8'));
  const before = { document: globalThis.document, Farming: globalThis.Farming, game: globalThis.game, get: globalThis.getLangString, tpl: globalThis.templateLangString };
  const said = [];
  let plant;
  globalThis.document = { body: { className: '', classList: { contains: () => false } }, documentElement: { className: '', classList: { contains: () => false } } };
  globalThis.Farming = class { plantRecipe() {} };
  globalThis.getLangString = (k) => EN[k] ?? k;
  globalThis.templateLangString = (k, v = {}) => (EN[k] ?? k).replace(/\$\{(\w+)\}/g, (_, n) => v[n] ?? '');
  globalThis.game = { skills: { getObjectByID: () => ({ name: 'Farming' }) }, notifications: { createErrorNotification: (id, text) => said.push(text) } };
  const opts = { strictness: 'strict', neighbours: (r) => terrain.neighbours(r.q, r.r) };
  let near = terrain.get(10, 4);
  const state = {
    zoneTable, terrain, active: () => true, settings: { zones: () => false }, listeners: [], position: () => terrain.get(11, 4), mOf: () => 'abyss', recordAt: (h) => h,
    ruleOpts: () => opts, nearestFor: () => ({ hex: near, distance: 1 }),
  };
  const noop = () => {};
  const { warn, error } = console;
  console.warn = noop;
  console.error = noop;
  try {
    install({ patch: (cls, name) => ({ before: noop, after: noop, replace: (fn) => { if (name === 'plantRecipe') plant ??= fn; } }), onModsLoaded: noop, onInterfaceReady: noop, onCharacterLoaded: noop },
      { state, rules, terrainMod, zones, helpLayout: {}, log: noop });
    plant.call({ isActive: false }, noop, {});
    near = { ...terrain.get(10, 4), t: 'grasslands' };
    plant.call({ isActive: false }, noop, {});
  } finally {
    console.warn = warn; console.error = error;
    globalThis.document = before.document; globalThis.Farming = before.Farming; globalThis.game = before.game; globalThis.getLangString = before.get; globalThis.templateLangString = before.tpl;
  }
  assert.equal(said.length, 2);
  assert.equal(said[0].split('Void Enclave').length - 1, 2, said[0]); // once in what Farming needs, once in the nearest
  assert.match(said[0], /Nearest\sVoid\sEnclave:\s1\shex\s[A-Z]+\.$/);
  assert.match(said[1], /Nearest\sGrasslands:\s1\shex\s[A-Z]+\s\(Void\sEnclave\)\.$/);
});
