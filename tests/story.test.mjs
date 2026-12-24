// The storyline live, against stubs of the game: places passed in a catch-up, the place you already stand on, rewards
// that wait or fail, and the line that says Kit is aboard.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as S from '../src/story-model.mjs';
import * as CM from '../src/charts-model.mjs';
import * as D from '../src/deck-model.mjs';
import * as storesModel from '../src/stores-model.mjs';
import * as shipModel from '../src/ship-model.mjs';
import * as helpLayout from '../src/help-layout.mjs';
import { install } from '../src/story.mjs';

const { hexes } = JSON.parse(readFileSync(new URL('../data/hex_terrain.json', import.meta.url), 'utf8'));
const at = (poi) => hexes.find((h) => h.poi === poi);
const wait = () => new Promise((r) => setTimeout(r, 15));

/** `st`: the steps already closed; `level` your Voyage level; `room`: whether the bank takes a new item. */
function setup({ st = {}, level = 15, pos = { q: 0, r: 0 }, ...more } = {}) {
  const g = { pos, room: true, items: {}, task: null, timers: [] };
  const week = Object.fromEntries(S.WEEK.map((id) => [id, 'skip']));
  const record = { story: { ...S.defaultStory(), seeded: true, skip: true, seed: 7, st: { ...week, ...st }, ...more }, boat: { hull: 'longboat' }, ship: null, enc: {} };
  let moved;
  let loaded;
  globalThis.HexCoords = class { constructor(q, r) { this.q = q; this.r = r; } };
  globalThis.WorldMap = class {};
  globalThis.getLangString = (key) => key;
  globalThis.templateLangString = (key) => key;
  globalThis.numberWithCommas = String;
  globalThis.setInterval = (fn) => { g.timers.push(fn); return 0; };
  const map = { getHex: ({ q, r }) => { const h = hexes.find((x) => x.q === q && x.r === r); return h === undefined ? undefined : { q, r, pointOfInterest: h.poi === undefined ? undefined : { name: h.poi, isDiscovered: true } }; } };
  globalThis.game = {
    _isInOnlineLoop: true, gp: { amount: 0, add(n) { this.amount += n; }, media: '' },
    items: { getObjectByID: (id) => ({ id, name: id, media: '' }) },
    bank: {
      getQty: (item) => g.items[item.id] ?? 0,
      addItem: (item, n) => { if (g.fail !== undefined) g.fail(item, n); if (!g.room) return false; g.items[item.id] = (g.items[item.id] ?? 0) + n; return true; },
    },
    cartography: { activeMap: undefined, worldMaps: { getObjectByID: () => map } },
    notifications: { createSuccessNotification() {} },
  };
  const skill = { record, level, renderQueue: {}, media: '' };
  const state = { voyageSkill: () => skill, onSettingsChange() {}, position: () => g.pos, recordAt: () => undefined, cargo: { portHere: () => undefined }, tasks: { cur: () => g.task }, whenNoModal() {} };
  const ctx = { patch: (_, name) => ({ after: (fn) => { if (name === 'setPlayerPosition') moved = fn; } }), onCharacterLoaded: (fn) => { loaded = fn; }, getResourceUrl: (x) => x };
  g.api = install(ctx, { state, S, CM, D, storesModel, shipModel, rules: { tradeAllowedAt: () => false }, helpLayout, hexes, log() {} });
  g.load = async () => { loaded(); await wait(); };
  g.move = (p) => { g.pos = { q: p.q, r: p.r }; moved.call(undefined); };
  g.tick = () => g.timers.forEach((fn) => fn());
  g.story = () => record.story;
  g.skill = skill;
  return g;
}

test('a story place a catch-up only passed is credited', async () => {
  const g = setup({ st: { i1: 'paid', i2: 'paid' }, open1: true });
  await g.load();
  g.move(at('BeaconPort'));
  g.move({ q: 0, r: 0 });
  await wait();
  assert.equal(g.story().st.i3, 'paid');
});

test('a step whose place you already stand on is credited as it opens', async () => {
  const g = setup({ level: S.ACT1_LEVEL - 1, pos: { q: at('BeginningPort').q, r: at('BeginningPort').r } });
  await g.load();
  assert.equal(g.story().st.i1, undefined, 'the door is shut');
  g.skill.level = S.ACT1_LEVEL;
  g.api.note({ k: 'steps', land: 1, sea: 0 });
  await wait();
  assert.equal(g.story().st.i1, 'paid');
});

test('a reward waiting on a full bank is paid as soon as there is room', async () => {
  const g = setup({ st: { i1: 'paid', i2: 'paid' }, open1: true });
  await g.load();
  g.room = false;
  g.move(at('BeaconPort'));
  await wait();
  assert.equal(g.story().pend.length, 1);
  g.tick();
  assert.equal(g.story().pend.length, 1, 'still full');
  g.room = true;
  g.tick();
  assert.equal(g.story().pend.length, 0);
  const n = g.items['melvorD:Iron_Bar'];
  assert.ok(n >= 13 && n <= 25);
  g.tick();
  assert.equal(g.items['melvorD:Iron_Bar'], n, 'once');
});

test('a reward that failed is kept for the next loads, never paid twice, and let go after its tries', async () => {
  const g = setup({ st: { i1: 'paid', i2: 'paid' }, open1: true });
  await g.load();
  g.fail = () => { throw new Error('refused'); };
  g.move(at('BeaconPort'));
  await wait();
  assert.equal(g.story().pend[0]?.tries, 1);
  g.tick();
  assert.equal(g.story().pend[0].tries, 1, 'not tried again before a load');
  g.fail = undefined;
  await g.load();
  assert.equal(g.story().pend.length, 0);
  assert.ok(g.items['melvorD:Iron_Bar'] > 0);

  const after = setup({ st: { i1: 'paid', i2: 'paid' }, open1: true });
  await after.load();
  after.fail = (item, n) => { after.items[item.id] = n; throw new Error('after it went in'); };
  after.move(at('BeaconPort'));
  await wait();
  assert.equal(after.story().pend.length, 0, 'it went in: not owed');

  assert.equal(S.queue(S.defaultStory(), [{ item: 'melvorD:Iron_Bar', n: 5, tries: S.TRIES_MAX }]).pend.length, 0);
  assert.equal(S.queue(S.defaultStory(), [{ card: 'hardport', tries: 1 }, { chart: 'BeaconPort', tries: 1 }]).pend.length, 2);
});

test('the card says Kit is aboard only while he is', async () => {
  const g = setup({ st: { i1: 'paid', i2: 'paid', i3: 'paid' }, open1: true, pass: S.KIT.id });
  assert.ok(!g.api.cardHtml().includes('MOD_VOY_STORY_KIT_ABOARD'), 'dropped on the way');
  g.task = { id: S.KIT.id, k: 'pass' };
  assert.ok(g.api.cardHtml().includes('MOD_VOY_STORY_KIT_ABOARD'));
});

test('day 5 pays Pitch in place of a card the captain owns twice already, and says so before', async () => {
  const week = { p1: 'paid', p2: 'paid', p3: 'paid', p4: 'paid', p5: undefined, p6: undefined, p7: undefined };
  const spare = setup({ st: week });
  await spare.load();
  spare.skill.record.enc.owned = { hardport: 1 };
  assert.ok(spare.api.cardHtml().includes('MOD_VOY_STORY_REWARD_CARD'), 'room for a second copy');
  spare.skill.record.enc.owned = { hardport: D.COPIES.shop };
  assert.ok(spare.api.cardHtml().includes('5 voyage:Pitch'));
  assert.ok(!spare.api.cardHtml().includes('MOD_VOY_STORY_REWARD_CARD'));
  // A full bank holds it back, and it comes once there is room.
  spare.room = false;
  spare.api.note({ k: 'fight' });
  await wait();
  assert.equal(spare.story().st.p5, 'paid');
  assert.equal(spare.story().pend.length, 1);
  spare.room = true;
  spare.tick();
  spare.tick();
  assert.equal(spare.items['voyage:Pitch'], 5);
  assert.equal(spare.story().pend.length, 0);
  assert.equal(spare.skill.record.enc.owned.hardport, D.COPIES.shop);

  const second = setup({ st: week });
  await second.load();
  second.skill.record.enc.owned = { hardport: 1 };
  second.api.note({ k: 'fight' });
  await wait();
  assert.equal(second.skill.record.enc.owned.hardport, 2);
  assert.equal(second.items['voyage:Pitch'], undefined);
});
