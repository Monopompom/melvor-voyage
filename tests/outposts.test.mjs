// Tents in the game (src/outposts.mjs): one going up under a Folk comes back when Worker Folks is gone (and waits while
// it is still coming up), and striking camp gives the store back with Provisions off too.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as O from '../src/outpost-model.mjs';
import * as terrainMod from '../src/terrain.mjs';
import { install } from '../src/outposts.mjs';

globalThis.getLangString = (k) => k;
globalThis.templateLangString = (k, v) => `${k} ${JSON.stringify(v)}`;
globalThis.setInterval = () => 0;
globalThis.HexCoords = class { constructor(q, r) { this.q = q; this.r = r; } to_oddq() { return { col: this.q, row: this.r }; } };
for (const name of ['WorldMapDisplayElement', 'Shop']) globalThis[name] = class {};

function setup(outposts, { api, guarded = false, provisions = false } = {}) {
  const s = { tents: 0, notes: [], stores: { food: 10, fuel: 1 }, record: { outposts } };
  const note = (_k, text) => s.notes.push(text);
  globalThis.game = {
    items: { getObjectByID: (id) => ({ id }) }, bank: { getQty: () => s.tents, addItem: () => { s.tents += 1; return true; } },
    notifications: { createErrorNotification: note, createSuccessNotification: note }, skills: { getObjectByID: () => undefined },
  };
  const table = { base: () => ({ q: 0, r: 0, t: 'grasslands', f: [] }), setAdditions: () => {}, for: () => undefined };
  s.state = {
    terrain: table, position: () => ({ q: 0, r: 0 }), mOf: () => undefined, gameNow: () => 5000, onSettingsChange: () => {},
    voyageSkill: () => ({ level: 50, record: s.record, renderQueue: {} }), folksGuarded: guarded, folksApi: () => api,
    stores: { enabled: () => provisions, stores: () => s.stores, set: (food, fuel) => { s.stores = { food, fuel }; }, capacity: () => ({ food: 100, fuel: 5 }), icons: (food, fuel) => `${food}/${fuel}` },
  };
  s.out = install({ getResourceUrl: (x) => x, patch: () => ({ after: () => {} }), onInterfaceReady: () => {} }, { state: s.state, O, terrainMod, helpLayout: { msgHtml: (l) => l.join('|') }, log: () => {} });
  return s;
}

test('a tent under a Folk: it waits while Worker Folks comes up, and comes back to the bank once it is gone', () => {
  const tent = () => ({ '0,0': O.newOutpost(1000, 'folk1', null) });
  const coming = setup(tent(), { api: { folks: () => [] } });
  coming.out.buildTick();
  assert.equal(Object.keys(coming.record.outposts).length, 1);
  assert.equal(coming.tents, 0);
  const gone = setup(tent());
  gone.out.buildTick();
  assert.deepEqual(gone.record.outposts, {});
  assert.equal(gone.tents, 1);
  gone.out.buildTick();
  assert.equal(gone.tents, 1, 'once');
});

test('striking camp gives the store back with Provisions off, and says what has no room', async () => {
  for (const provisions of [true, false]) {
    const s = setup({ '0,0': { food: 95, fuel: 2, at: 1 } }, { provisions });
    let asked;
    globalThis.SwalLocale = { fire: (o) => { asked = o; return Promise.resolve({ isConfirmed: true }); } };
    s.out.askStrike('0,0');
    assert.match(asked.html, /MOD_VOY_OUTPOST_STRIKE_BACK .*90\/2/);
    assert.match(asked.html, /MOD_VOY_OUTPOST_STRIKE_LOST .*5\/0/);
    await new Promise((r) => { setTimeout(r, 0); });
    assert.deepEqual(s.stores, { food: 100, fuel: 3 });
    assert.equal(s.tents, 1);
  }
});
