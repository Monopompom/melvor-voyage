// Spoilage and the Fall harvest on two maps in the game (src/stores.mjs): a tent, a pack and a place on the Abyss are read
// on the Abyss, though a world hex has the same numbers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as storesModel from '../src/stores-model.mjs';
import * as supplyModel from '../src/supply-model.mjs';
import * as spoilModel from '../src/spoil-model.mjs';
import * as shipModel from '../src/ship-model.mjs';
import * as terrainMod from '../src/terrain.mjs';
import { install } from '../src/stores.mjs';

globalThis.getLangString = (k) => k;
globalThis.templateLangString = (k) => k;
globalThis.setInterval = () => 0;
for (const name of ['HexOverviewElement', 'Shop', 'Game', 'OfflineProgressElement', 'WorldMap']) globalThis[name] = class {};

const HOUR = 3600000;
function setup(helpLayout = {}) {
  globalThis.game = { _isInOnlineLoop: true, firemaking: { level: 1 }, bank: { getQty: () => 0, items: new Map() }, items: { getObjectByID: () => undefined }, shop: { purchases: { getObjectByID: () => undefined } } };
  const s = { clock: 1000, tents: { '3,4': { food: 10000, fuel: 0 }, '3,4,abyss': { food: 10000, fuel: 0 } }, harvested: [], after: {} };
  s.record = { stores: { food: 0, fuel: 0 }, supply: {}, spoil: { at: 1000, cure: 0, debt: {}, tents: {} } };
  const rec = (h) => ({ q: h.q, r: h.r, t: 'grasslands', f: ['farm'], ...(h.m === 'abyss' ? { m: 'abyss' } : {}) });
  const terrain = { neighbours: () => [], for: () => terrain };
  s.state = {
    terrain, active: () => true, settings: { provisions: () => true }, listeners: [], onSettingsChange: () => {}, position: () => ({ q: 0, r: 0 }), recordAt: rec, mOf: (h) => h?.m,
    voyageSkill: () => ({ level: 1, record: s.record, renderQueue: {} }), gameNow: () => s.clock,
    ship: { recOf: rec },
    // Food keeps on the world map's hexes here, and spoils eight times as fast in the Abyss's.
    weather: { effectsAt: (r) => ({ band: r.m === 'abyss' ? 'scorching' : 'bitter' }), harvest: (rates, r) => { s.harvested.push(r); return rates; } },
    outposts: { mapStores: (fn) => { for (const [k, v] of Object.entries(s.tents)) { const next = fn(k, v); if (next !== undefined) s.tents[k] = next; } } },
  };
  const ctx = { getResourceUrl: (x) => x, patch: (_c, name) => ({ after: (f) => { (s.after[name] ??= []).push(f); }, before: () => {}, replace: () => {} }), onCharacterLoaded: () => {}, onInterfaceReady: () => {} };
  s.api = install(ctx, { state: s.state, model: {}, storesModel, supplyModel, spoilModel, forageModel: {}, shipModel, terrainMod, stranded: {}, helpLayout, shortNumber: (n) => `${n}`, decimal: (n) => `${n}`, log: (...a) => { const e = a.find((x) => x instanceof Error); if (e !== undefined) throw e; } }) ?? s.state.stores;
  return s;
}

test('a tent on the Abyss spoils in the Abyss\'s weather, not that of the world hex with its numbers', () => {
  const s = setup();
  const { tentRate, settleSpoil, spoilTick } = s.api;
  assert.ok(tentRate({ q: 3, r: 4, m: 'abyss', food: 1000, fuel: 0 }).food > tentRate({ q: 3, r: 4, food: 1000, fuel: 0 }).food);
  s.clock += 10 * HOUR;
  if (settleSpoil !== undefined) settleSpoil(); else for (let i = 0; i < 20; i += 1) spoilTick();
  assert.ok(s.tents['3,4,abyss'].food < s.tents['3,4'].food, `${s.tents['3,4,abyss'].food} there, ${s.tents['3,4'].food} here`);
});

test('a pack for the Abyss\'s road, and what is left of it, count the Abyss\'s weather', () => {
  const s = setup();
  const cost = { food: 100, fuel: 0 };
  const road = (m) => [1, 2, 3].map((q) => ({ q, r: 0, cls: 'grasslands', ms: 5 * HOUR, ...(m === undefined ? {} : { m }) }));
  assert.ok(s.api.packWith(road('abyss'), () => cost).food > s.api.packWith(road(), () => cost).food);
  const have = { food: 1000, fuel: 0 };
  assert.ok(s.api.packAfter(have, road('abyss')[0], cost).food < s.api.packAfter(have, road()[0], cost).food);
});

test('the harvest is asked with the place\'s own record', () => {
  const s = setup();
  s.api.sourcesAt({ q: 3, r: 4, m: 'abyss' });
  assert.ok(s.harvested.length > 0 && s.harvested.every((r) => r?.m === 'abyss'));
});

test('a voyage stopped while you are away raises no popup in front of Welcome Back', () => {
  const s = setup({ msgHtml: (l) => l.join(' '), MSG_IMAGE: {} });
  const fired = [];
  globalThis.SwalLocale = { fire: (o) => { fired.push(o.title); return Promise.resolve({}); } };
  const planned = { steps: [{}], plan: { at: 0, why: 'deep', cond: 10, vessel: 'boat' } };
  const path = [{ q: 1, r: 0 }, { q: 0, r: 0 }];
  s.api.refuse(planned, path);
  assert.deepEqual(fired, ['MOD_VOY_STORES_REFUSE_HULL_TITLE']);
  game._isInOnlineLoop = false;
  s.api.refuse(planned, path);
  assert.equal(fired.length, 1);
});

test('Welcome Back tells what spoiled from one whole unit on, not a crumb', () => {
  const told = (fuel) => {
    const s = setup();
    s.record.stores.fuel = fuel;
    globalThis.document = { createElement: () => ({}) };
    game._isInOnlineLoop = false;
    s.after.enterOfflineLoop.forEach((f) => f());
    s.clock += 10 * HOUR;
    s.api.settleSpoil();
    const out = [];
    const box = { messageContainer: { append: (h) => out.push(h.innerHTML) } };
    s.after.setMessages.forEach((f) => f.call(box));
    return { out, lost: fuel - s.record.stores.fuel };
  };
  const much = told(1000);
  assert.ok(much.lost >= 1);
  assert.equal(much.out.length, 1);
  const crumb = told(1000 * 0.6 / much.lost);
  assert.ok(crumb.lost > 0.5 && crumb.lost < 1, `${crumb.lost}`);
  assert.deepEqual(crumb.out, []);
});
