import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as model from '../src/voyage-model.mjs';

// The game's Skill, as far as the save block needs it.
globalThis.Skill = class { constructor(ns, id, game) { this.game = game; } encode(w) { return w; } decode() {} };
globalThis.SkillRenderQueue = class {};
const { createVoyageClass } = await import('../src/voyage-skill.mjs');
const { Voyage } = createVoyageClass({ model, log: () => {} });

const write = (skill) => { const out = []; skill.encode({ writeUint32: (n) => out.push(n), writeString: (s) => out.push(s) }); return out; };
const read = (block) => {
  const s = new Voyage('voyage', {});
  s.decode({ dataView: { byteLength: 99, getUint32: () => block[0] }, byteOffset: 0, getUint32: () => block[0], getString: () => block[1] });
  return s;
};

test('a Voyage standing in for a lost one says so in the save until it is the save\'s own', () => {
  const fresh = new Voyage('voyage', {});
  assert.equal(fresh.blockLost, true, 'no block was read');
  const again = read(write(fresh));
  assert.deepEqual([again.saveBlockRead, again.blockLost], [true, true]);
  again.blockKept();
  assert.equal(read(write(again)).blockLost, false);
});

test('a save from a newer build is the save\'s own and is written back byte for byte', () => {
  const json = JSON.stringify({ v: model.SAVE_VERSION + 1, odd: true });
  const s = read([model.SAVE_MAGIC, json]);
  assert.equal(s.blockLost, false);
  assert.equal(write(s)[1], json);
});
