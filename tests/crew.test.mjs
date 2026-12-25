import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as CM from '../src/crew-model.mjs';
import * as shipModel from '../src/ship-model.mjs';
import * as terrainMod from '../src/terrain.mjs';
import * as W from '../src/walk-model.mjs';
import { install } from '../src/crew.mjs';

const terrain = terrainMod.createTerrain(JSON.parse(readFileSync(new URL('../data/hex_terrain.json', import.meta.url), 'utf8')));
globalThis.getLangString = (key) => key;
globalThis.templateLangString = (key) => key;

function crewAt(hex) {
  const folk = { id: 'f1', name: 'Ada', travel: 'with', place: null, slot: 0 };
  const assigned = [];
  const api = {
    folks: () => [folk], folkById: () => folk, skills: () => [],
    setTravel: (id, travel) => { folk.travel = travel; return true; },
    setPlace: (id, place) => { folk.place = place; },
    assign: (id, skillId) => { assigned.push(skillId); return true; },
  };
  const state = { folksGuarded: true, folksApi: () => api, active: () => true, position: () => hex, recordAt: (h) => terrain.get(h.q, h.r), mOf: () => undefined };
  return { folk, assigned, crew: install({}, { state, CM, shipModel, terrainMod, helpLayout: {}, menuPlace: {}, log: () => {} }) };
}

test('a Folk is put ashore at a port whose own hex is water, and can walk off it to land', () => {
  const ports = [...terrain.all()].filter((rec) => shipModel.isPort(rec) && shipModel.isSea(rec));
  assert.ok(ports.some((rec) => rec.poi === 'BeginningPort'));
  const ground = (q, r) => { const rec = terrain.get(q, r); return rec === undefined || shipModel.isSea(rec) || rec.cloud === true ? undefined : rec.t; };
  for (const rec of ports) {
    const { folk, assigned, crew } = crewAt({ q: rec.q, r: rec.r });
    assert.equal(crew.waterRefusal(), undefined, rec.poi);
    assert.equal(crew.putAshore('f1', 'melvorD:Fishing'), true, rec.poi);
    assert.deepEqual([folk.travel, folk.place, assigned], ['idle', { q: rec.q, r: rec.r }, ['melvorD:Fishing']]);
    const beside = terrain.neighbours(rec.q, rec.r).find((n) => ground(n.q, n.r) !== undefined);
    assert.equal(W.findRoad(folk.place, beside, ground)?.length, 1, `${rec.poi}: a way to land`);
  }
});

test('no Folk is put on open water', () => {
  const rec = [...terrain.all()].find((x) => shipModel.isSea(x) && !shipModel.isPort(x) && x.cloud !== true);
  const { folk, crew } = crewAt({ q: rec.q, r: rec.r });
  assert.equal(crew.waterRefusal(), 'MOD_VOY_CREW_ASHORE_SEA');
  assert.equal(crew.putAshore('f1', null), false);
  assert.deepEqual([folk.travel, folk.place], ['with', null]);
});
