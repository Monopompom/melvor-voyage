// Folks walking alone on two maps (src/walks.mjs) against a fake Worker Folks: with an API that keeps a place's map
// (v17) a Folk with you on the Abyss is sent along the Abyss's own roads, below it the old refusal stands; a walk on the
// map you are not on goes on unseen, and its news waits for your way back through the portal, in one box.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as W from '../src/walk-model.mjs';
import * as S from '../src/stores-model.mjs';
import * as C from '../src/clock-model.mjs';
import { mapOf } from '../src/terrain.mjs';
import { folksMapOk } from '../src/folks-link.mjs';
import { install, ABYSS_PURCHASE_ID } from '../src/walks.mjs';

globalThis.getLangString = (k) => k;
globalThis.templateLangString = (k, v) => `${k} ${JSON.stringify(v)}`;
globalThis.numberWithCommas = (n) => `${n}`;
globalThis.HexCoords = class { constructor(q, r) { this.q = q; this.r = r; } to_oddq() { return { col: this.q, row: this.r }; } };
globalThis.Shop = class {};
globalThis.OfflineProgressElement = class {};
const notes = [];
const boxes = [];
globalThis.SwalLocale = { fire: (o) => { boxes.push(o); return Promise.resolve({ isConfirmed: false }); } };
globalThis.game = {
  skills: { getObjectByID: () => undefined },
  shop: { purchases: { getObjectByID: () => ({ id: W.PURCHASE_ID }) }, getPurchaseCount: () => 1 },
  notifications: { createInfoNotification: (k, text) => notes.push(text), createSuccessNotification: (k, text) => notes.push(text), createErrorNotification: (k, text) => notes.push(text) },
};

/** A row of land on each map along r = 0 (q 0 to 3): the Abyss's, and the world map's, which is sea past q 0. */
const table = (land) => ({ get: (q, r) => (r === 0 && q >= 0 && q <= 3 ? { q, r, t: land(q) ? 'grasslands' : 'water' } : undefined) });
const abyssTable = table(() => true);
const worldTable = table((q) => q === 0);

function setup({ version = 17, onAbyss = true } = {}) {
  const ctx = { patch: () => ({ after() {}, replace() {}, before() {} }), getResourceUrl: (p) => p };
  const folks = new Map();
  const api = {
    version,
    folks: () => [...folks.values()],
    folkById: (id) => folks.get(id),
    skills: () => [{ id: 'sk', holder: null }],
    setPlace: (id, place) => { folks.set(id, { ...folks.get(id), place }); return true; },
    setTravel: (id, travel) => { folks.set(id, { ...folks.get(id), travel }); return true; },
    refresh() {},
    hurt: () => ({ dead: false }),
  };
  const skill = { record: { walks: {} }, renderQueue: {} };
  let now = 0;
  const hooks = [];
  const pos = onAbyss ? { q: 0, r: 0, map: { id: 'voyage:Abyss' } } : { q: 0, r: 0, map: { id: 'melvorAoD:Melvor' } };
  const state = {
    folksGuarded: true,
    folksApi: () => api,
    folksMapOk: () => folksMapOk(api),
    voyageSkill: () => skill,
    gameNow: () => now,
    active: () => true,
    position: () => pos,
    mOf: (h) => mapOf(h),
    mapM: () => (onAbyss ? 'abyss' : undefined),
    onAbyss: () => onAbyss,
    abyss: { names: () => ({ home: 'Melvor' }) },
    terrain: { for: (m) => (m === 'abyss' ? abyssTable : worldTable) },
    journal: { finds: () => [{ id: 'act', skillId: 'sk', action: { name: 'Ore' }, found: [{ q: 2, r: 0, m: 'abyss' }, { q: 2, r: 0 }] }] },
    mapSwitchHooks: hooks,
  };
  // The box's rows as the picture-row layout gets them: a picture and the line.
  const helpLayout = { picRowsHtml: (rows) => rows.map((r) => `[${r.media}] ${r.html}`).join('\n'), HELP_WIDTH: 'min(38rem, 96vw)' };
  const out = install(ctx, { state, W, S, C, helpLayout, log: () => {} });
  return { out, api, folks, skill, state, hooks, at: (t) => { now = t; } };
}

test('with a Worker Folks that keeps maps, a Folk with you on the Abyss walks the Abyss\'s roads; below it, refused', () => {
  const { out, folks } = setup();
  folks.set('f1', { id: 'f1', name: 'Rolf', tier: 'Newbie', travel: 'with', place: null });
  assert.equal(out.sendRefusal(folks.get('f1')), undefined);
  const places = out.places(folks.get('f1'), 'act');
  assert.equal(places.length, 1, 'only the find on the Abyss: the world map\'s twin hex is another map');
  assert.deepEqual({ q: places[0].q, r: places[0].r, m: places[0].m }, { q: 2, r: 0, m: 'abyss' });
  assert.equal(places[0].road.length, 2, 'read on the Abyss\'s table (the world map is sea there)');
  assert.equal(out.send('f1', 'act', { q: 2, r: 0 }), true);
  assert.equal(out.walks().f1.m, 'abyss');
  assert.deepEqual(folks.get('f1').place, { q: 0, r: 0, m: 'abyss' });

  const old = setup({ version: 16 });
  old.folks.set('f1', { id: 'f1', name: 'Rolf', tier: 'Newbie', travel: 'with', place: null });
  assert.match(old.out.sendRefusal(old.folks.get('f1')), /MOD_VOY_WALK_ABYSS/);
  assert.deepEqual(old.out.places(old.folks.get('f1'), 'act'), []);
});

test('a pack for a walk on the Abyss is worked out on the Abyss\'s own hexes', () => {
  const { out, folks, state } = setup();
  folks.set('f1', { id: 'f1', name: 'Rex', tier: 'Newbie', travel: 'with', place: { q: 0, r: 0, m: 'abyss' } });
  let road;
  state.stores = { enabled: () => true, stores: () => ({ food: 1e6, fuel: 1e6 }), packWith: (r) => { road = r; return { food: 1, fuel: 0 }; }, amounts: () => '' };
  assert.ok(out.places(folks.get('f1'), 'act').length > 0);
  assert.ok(road.length > 0 && road.every((s) => s.m === 'abyss'));
});

test('a world walk ends while you are on the Abyss: no toast, one box on your way back through the portal', () => {
  const { out, folks, skill, hooks, at, state } = setup();
  folks.set('f2', { id: 'f2', name: 'Mira', tier: 'Newbie', travel: 'walking', place: { q: 0, r: 0 } });
  skill.record.walks = { f2: { from: { q: 0, r: 0 }, road: [{ q: 1, r: 0, cls: 'grasslands', ms: 1000 }], start: 0, skillId: null, seen: 0 } };
  // The couriers hand their lines over once, as courier.mjs does.
  let courierLines = [{ media: 'mira.webp', html: 'courier line' }];
  state.couriers = { elsewhereLines: (to) => { if (to !== undefined) return []; const x = courierLines; courierLines = []; return x; } };
  notes.length = 0;
  boxes.length = 0;
  at(5000);
  out.tick();
  assert.deepEqual(folks.get('f2').place, { q: 1, r: 0 }, 'it arrived on its world hex');
  assert.equal(folks.get('f2').travel, 'idle');
  assert.equal(notes.length, 0, 'nothing shown while you are on the other map');
  // Arriving on the Abyss (a load, say) shows nothing: the news is the world map's.
  for (const h of hooks) h(undefined, 'abyss');
  assert.equal(boxes.length, 0);
  for (const h of hooks) h('abyss', undefined);
  assert.equal(boxes.length, 1);
  assert.equal(boxes[0].title, 'MOD_VOY_MAP_AWAY_TITLE');
  assert.match(boxes[0].html, /MOD_VOY_WALK_ARRIVED_IDLE/);
  assert.match(boxes[0].html, /\[mira\.webp\] courier line/);
  assert.match(boxes[0].html, /\[assets\/walking_orders\.webp\] MOD_VOY_WALK_ARRIVED_IDLE/, 'a Folk with no portrait gets the walking orders');
  assert.match(boxes[0].html, /<b>Mira<\/b>/, 'the name bold');
  // Told once.
  for (const h of hooks) h('abyss', undefined);
  assert.equal(boxes.length, 1);
});

test('on the walk\'s own map the notice is a toast, as before', () => {
  const { out, folks, skill, at } = setup({ onAbyss: false });
  folks.set('f3', { id: 'f3', name: 'Ada', tier: 'Newbie', travel: 'walking', place: { q: 0, r: 0 } });
  skill.record.walks = { f3: { from: { q: 0, r: 0 }, road: [{ q: 1, r: 0, cls: 'grasslands', ms: 1000 }], start: 0, skillId: null, seen: 0 } };
  notes.length = 0;
  at(5000);
  out.tick();
  assert.equal(notes.length, 1);
  assert.match(notes[0], /MOD_VOY_WALK_ARRIVED_IDLE/);
});

test('on the Abyss sending needs Abyssal Walking Orders, named in the reason; the world map and a walk on its way don\'t', () => {
  const was = game.shop;
  // Walking Orders bought, Abyssal Walking Orders not.
  game.shop = {
    purchases: { getObjectByID: (id) => ({ id, name: id === ABYSS_PURCHASE_ID ? 'Abyssal Walking Orders' : 'Walking Orders' }) },
    getPurchaseCount: (p) => (p.id === ABYSS_PURCHASE_ID ? 0 : 1),
  };
  try {
    const { out, folks, skill, at } = setup();
    folks.set('f1', { id: 'f1', name: 'Rolf', tier: 'Newbie', travel: 'with', place: null });
    assert.equal(out.ownedOn('abyss'), false);
    assert.equal(out.ownedOn(undefined), true);
    assert.match(out.sendRefusal(folks.get('f1')), /MOD_VOY_WALK_ABYSS_ORDERS .*Abyssal Walking Orders/);
    notes.length = 0;
    assert.equal(out.send('f1', 'act', { q: 2, r: 0 }), false);
    assert.match(notes[0], /MOD_VOY_WALK_ABYSS_ORDERS/);
    assert.equal(folks.get('f1').travel, 'with', 'not sent');
    // A walk on the Abyss from before goes on to its end.
    folks.set('f2', { id: 'f2', name: 'Mira', tier: 'Newbie', travel: 'walking', place: { q: 0, r: 0, m: 'abyss' } });
    skill.record.walks = { f2: { from: { q: 0, r: 0 }, road: [{ q: 1, r: 0, cls: 'grasslands', ms: 1000 }], start: 0, skillId: null, seen: 0, m: 'abyss' } };
    at(5000);
    out.tick();
    assert.deepEqual(folks.get('f2').place, { q: 1, r: 0, m: 'abyss' });
    assert.equal(folks.get('f2').travel, 'idle');

    // On the world map the world's orders are enough.
    const home = setup({ onAbyss: false });
    home.folks.set('f3', { id: 'f3', name: 'Ada', tier: 'Newbie', travel: 'with', place: null });
    assert.equal(home.out.sendRefusal(home.folks.get('f3')), undefined);
  } finally { game.shop = was; }
});

test('a Folk that dies of hunger lies on the hex it went hungry on', () => {
  const { out, folks, skill, at, api } = setup();
  folks.set('f1', { id: 'f1', name: 'Rolf', tier: 'Newbie', travel: 'walking', maxHp: 10, place: { q: 0, r: 0, m: 'abyss' } });
  let hits = 0;
  let where;
  api.hurt = (id) => { hits += 1; if (hits < 2) return { dead: false }; where = folks.get(id).place; return { dead: true }; };
  const step = (q) => ({ q, r: 0, cls: 'grasslands', ms: 1000 });
  skill.record.walks = { f1: { from: { q: 0, r: 0 }, road: [step(1), step(2), step(3)], start: 0, skillId: null, seen: 0, hungry: 3, m: 'abyss' } };
  at(3500);
  out.tick();
  assert.deepEqual(where, { q: 2, r: 0, m: 'abyss' });
});
