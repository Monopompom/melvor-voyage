// Deleting a courier's route: asked first when road food goes with it, done at once when none does.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/courier-model.mjs';
import * as helpLayout from '../src/help-layout.mjs';
import { install } from '../src/route-editor.mjs';

const settled = () => new Promise((r) => setTimeout(r, 0));

function setup({ pack, holds = true, provisions = true, answer = true } = {}) {
  globalThis.getLangString = (key) => key;
  globalThis.templateLangString = (key, vars) => `${key} ${JSON.stringify(vars ?? {})}`;
  globalThis.numberWithCommas = String;
  globalThis.document ??= { addEventListener() {}, getElementById: () => null };
  const g = { asked: [], deleted: [], shut: 0 };
  globalThis.SwalLocale = { fire: (o) => { g.asked.push(o); return Promise.resolve({ isConfirmed: answer }); } };
  const routes = { f1: { stops: [], next: 0, pack } };
  let owner;
  const state = {
    folksApi: () => ({ folkById: (id) => ({ id, name: 'Ada' }) }),
    stores: { enabled: () => provisions, shortAmounts: (food, fuel) => `${food} food ${fuel} fuel` },
    couriers: { all: () => routes, holds: () => holds, deleteRoute: (id) => { g.deleted.push(id); delete routes[id]; return true; }, editRefusal: () => undefined, preview: () => undefined, stopName: () => '', forgetRoads() {} },
  };
  const P = { open: (o) => { owner = o; }, close: () => { g.shut += 1; owner?.closed?.(); }, render() {}, isOpen: () => owner !== undefined, foldedNow: () => false, unfold() {} };
  const editor = install({ patch: () => ({ before() {}, after() {}, replace() {} }) }, { state, M, N: {}, P, helpLayout, log() {} });
  editor.open('f1');
  g.press = async () => { owner.click('delete', {}); await settled(); };
  return g;
}

test('a route whose pack holds road food is deleted only after the question', async () => {
  const yes = setup({ pack: { food: 50, fuel: 2 } });
  await yes.press();
  assert.equal(yes.asked.length, 1);
  assert.match(yes.asked[0].html, /MOD_VOY_ROUTE_DELETE_FOOD .*50 food 2 fuel/);
  assert.deepEqual(yes.deleted, ['f1']);
  assert.equal(yes.shut, 1);

  const no = setup({ pack: { food: 50, fuel: 0 }, answer: false });
  await no.press();
  assert.equal(no.asked.length, 1);
  assert.deepEqual(no.deleted, []);
  assert.equal(no.shut, 0, 'the route stays open for editing');
});

test('off the job the question says the food goes now', async () => {
  const g = setup({ pack: { food: 50, fuel: 0 }, holds: false });
  await g.press();
  assert.match(g.asked[0].html, /MOD_VOY_ROUTE_DELETE_FOOD_OFF/);
});

test('nothing to lose, nothing asked', async () => {
  for (const o of [{ pack: { food: 0, fuel: 0 } }, {}, { pack: { food: 50, fuel: 0 }, provisions: false }]) {
    const g = setup(o);
    await g.press();
    assert.equal(g.asked.length, 0);
    assert.deepEqual(g.deleted, ['f1']);
  }
});
