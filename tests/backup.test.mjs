import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as model from '../src/voyage-model.mjs';
import * as B from '../src/backup-model.mjs';
import * as shipModel from '../src/ship-model.mjs';
import * as helpLayout from '../src/help-layout.mjs';
import { install } from '../src/backup.mjs';

// A game with a bank, one item of its own, and a Voyage skill with a small tree: what the safety copies write to.
const COAL = 'melvorD:Coal_Ore';
function world({ ita = true } = {}) {
  const bank = new Map();
  const items = new Map([COAL, 'voyage:Pitch'].map((id) => [id, { id, namespace: id.split(':')[0], name: id }]));
  const tree = { _points: 0, unlockedNodes: [], nodes: new Map() };
  for (const [id, points, parents] of [['voyage:a', 1, []], ['voyage:b', 2, ['voyage:a']]]) tree.nodes.set(id, { id, isUnlocked: false, costs: { points }, parents: parents.map((p) => tree.nodes.get(p)) });
  tree.nodes.getObjectByID = (id) => tree.nodes.get(id);
  const skill = {
    record: model.defaultSave(), futureRaw: undefined, blockLost: true, xp: 0, abyssalXP: 0, abyssalLevel: 1, hasAbyssalLevels: ita,
    skillTrees: { getObjectByID: () => tree },
    blockKept() { this.blockLost = false; },
    setXP(v) { this.xp = v; },
    // As the game does it: the levels gained give points.
    setAbyssalXP(v) { const old = this.abyssalLevel; this.abyssalXP = v; this.abyssalLevel = 1 + Math.floor(v / 100); tree._points += this.abyssalLevel - old; },
    computeProvidedStats() {},
  };
  globalThis.game = {
    characterName: 'Ada', currentGamemode: { id: 'std' },
    items: { getObjectByID: (id) => items.get(id) },
    bank: {
      get items() { return new Map([...bank].map(([id, quantity]) => [items.get(id), { quantity }])); },
      getQty: (it) => bank.get(it.id) ?? 0,
      addItemByID: (id, n) => bank.set(id, (bank.get(id) ?? 0) + n),
      removeItemQuantity: (it, n) => bank.set(it.id, bank.get(it.id) - n),
    },
    stats: { itemFindCount: () => 0 },
    shop: { upgradesPurchased: new Map(), purchases: { getObjectByID: () => undefined } },
  };
  const state = { voyageSkill: () => skill };
  const api = install({ version: '1', characterStorage: { getItem() {}, setItem() {} } }, { state, model, B, shipModel, helpLayout, BUILD: 't', log: () => {} });
  return { bank, skill, tree, state, safety: api.safety, restore: api.restore };
}

test('a safety copy brings back the abyssal level, the tree and the hold, with no point doubled', async () => {
  const w = world();
  w.skill.blockLost = false;
  w.skill.setXP(5000);
  w.skill.setAbyssalXP(900);
  w.skill.record = { ...w.skill.record, landHexes: 5, boat: { hull: 'dinghy', q: 0, r: 0, cond: 100, hold: [{ id: COAL, qty: 40 }], fit: [null, null], aboard: false } };
  for (const id of ['voyage:a', 'voyage:b']) { const n = w.tree.nodes.get(id); n.isUnlocked = true; w.tree.unlockedNodes.push(n); }
  w.tree._points = 6;
  w.bank.set(COAL, 7);
  const code = await w.safety.encode(w.safety.take());
  const back = world();
  back.bank.set(COAL, 7);
  back.safety.writeBack((await back.safety.decode(code)).backup);
  assert.deepEqual([back.skill.xp, back.skill.abyssalXP, back.skill.abyssalLevel, back.skill.blockLost], [5000, 900, 10, false]);
  assert.deepEqual(back.tree.unlockedNodes.map((n) => n.id), ['voyage:a', 'voyage:b']);
  assert.equal(back.tree._points, 6);
  assert.deepEqual(B.looseIn(back.skill.record), { [COAL]: 40 });
  assert.equal(back.bank.get(COAL), 7);
});

test('a save with a Voyage of its own, a newer one too, is never written over by a safety copy', async () => {
  const w = world();
  w.skill.setXP(5000);
  const { backup } = await w.safety.decode(await w.safety.encode(w.safety.take()));
  const own = world();
  own.skill.blockLost = false;
  own.safety.writeBack(backup);
  assert.equal(own.skill.xp, 0);
  const newer = world();
  newer.skill.futureRaw = '{"v":999}';
  newer.safety.writeBack(backup);
  assert.equal(newer.skill.futureRaw, '{"v":999}');
});

test('a code restored by hand over a stand-in for a lost Voyage brings the whole hold back, played on or not', async () => {
  const boat = (hold) => ({ hull: 'dinghy', q: 0, r: 0, cond: 100, hold, fit: [null, null], aboard: false });
  const w = world();
  w.skill.blockLost = false;
  w.skill.setXP(5000);
  w.skill.record = { ...w.skill.record, landHexes: 5, boat: boat([{ id: COAL, qty: 40 }]) };
  const { backup } = await w.safety.decode(await w.safety.encode(w.safety.take()));
  const restored = async (standIn) => {
    const back = world();
    back.skill.blockLost = standIn;
    back.skill.record = { ...back.skill.record, landHexes: 9, boat: boat([]) };
    globalThis.saveData = () => {};
    globalThis.location = { reload() {} };
    globalThis.getLangString = (key) => key;
    globalThis.templateLangString = (key) => key;
    globalThis.SwalLocale = { fire: async () => ({ isConfirmed: true, value: backup }) };
    back.restore();
    await new Promise((r) => { setTimeout(r, 20); });
    assert.equal(back.skill.xp, 5000);
    return B.looseIn(back.skill.record)[COAL] ?? 0;
  };
  assert.equal(await restored(true), 40, 'the hold was lost with the block');
  assert.equal(await restored(false), 0, 'used up since: not made anew');
});

test('a restore stops work that no longer fits before it saves, with the restored record in place', async () => {
  const w = world();
  w.skill.blockLost = false;
  w.skill.setXP(5000);
  const { backup } = await w.safety.decode(await w.safety.encode(w.safety.take()));
  const back = world();
  const steps = [];
  back.state.stopUnfit = (cause) => { steps.push(`${cause} at ${back.skill.xp}`); throw new Error('a stop that fails'); };
  globalThis.saveData = () => { steps.push('save'); };
  globalThis.location = { reload() {} };
  globalThis.getLangString = (key) => key;
  globalThis.templateLangString = (key) => key;
  globalThis.SwalLocale = { fire: async () => ({ isConfirmed: true, value: backup }) };
  back.restore();
  await new Promise((r) => { setTimeout(r, 20); });
  assert.deepEqual(steps, ['restore at 5000', 'save'], 'stopped first, and a failed stop never holds the save back');
});

test('a block from before it could say so is known by the mark and a Voyage that never set out', () => {
  const w = world();
  w.skill.blockLost = false;
  assert.equal(w.safety.placeholder(false), false);
  assert.equal(w.safety.placeholder(true), true);
  const sailed = world();
  sailed.skill.blockLost = false;
  sailed.skill.record.landHexes = 3;
  assert.equal(sailed.safety.placeholder(true), false);
});
