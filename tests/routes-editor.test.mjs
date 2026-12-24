// Opening the standing route editor: a saved route is shown on the map, a new one leaves the map where it is.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/routes-model.mjs';
import { install } from '../src/routes-editor.mjs';

const rig = (mapM) => {
  const seen = [];
  globalThis.getLangString = (k) => k;
  globalThis.templateLangString = (k) => k;
  globalThis.game = { pages: { getObjectByID: (id) => id } };
  const state = { mapM: () => mapM, openPage: () => {}, routes: { hexOnMap: (s) => ({ q: s.q, r: s.r }) }, ship: { centreOn: (h) => seen.push(`${h.q},${h.r}`) } };
  const P = { open: () => {}, close: () => {}, unfold: () => {}, render: () => {} };
  const api = install({}, { state, M, P, S: {}, helpLayout: {}, menuPlace: {}, shortNumber: String, log: (...a) => { throw new Error(a.join(' ')); } });
  return { api, seen };
};
const route = { id: 1, laps: 0, stops: [{ q: 13, r: 13 }, { q: 12, r: 12 }] };

test('a saved route opens with the map on its first stop', () => {
  const { api, seen } = rig();
  api.open(route);
  assert.deepEqual(seen, ['13,13']);
});
test('a new route, or one of the other map, leaves the map where it is', () => {
  const one = rig();
  one.api.open();
  assert.deepEqual(one.seen, []);
  const other = rig('abyss');
  other.api.open(route);
  assert.deepEqual(other.seen, []);
});
