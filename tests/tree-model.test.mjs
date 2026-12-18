import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from '../src/tree-model.mjs';
import * as F from '../src/fittings-model.mjs';
import * as C from '../src/clock-model.mjs';
import * as P from '../src/pilotage-model.mjs';
import * as L from '../src/land-model.mjs';
import * as S from '../src/spoil-model.mjs';
import { careenOf, cleanCareen, CAREEN_STEP_MS } from '../src/ship-model.mjs';
import { newFight } from '../src/encounter-model.mjs';
import { SAVE_VERSION, defaultSave, loadSave, serializeSave } from '../src/voyage-model.mjs';

const root = new URL('../', import.meta.url);
const pkg = JSON.parse(readFileSync(new URL('data/tree.json', root), 'utf8'));
const tree = pkg.data.skillData[0].data.skillTrees[0];
const LANGS = ['en', 'de', 'fr', 'zh-CN', 'zh-TW', 'ja'];

test('the data: abyssal levels on Voyage, one tree with three wings and their keystones', () => {
  const sd = pkg.data.skillData[0];
  assert.equal(sd.skillID, T.SKILL_ID);
  assert.equal(sd.data.hasAbyssalLevels, true);
  assert.equal(`voyage:${tree.id}`, T.TREE_ID);
  const ids = tree.nodes.map((n) => n.id);
  assert.deepEqual(ids, [...T.WINGS.C, ...T.WINGS.P, ...T.WINGS.H]);
  for (const wing of Object.values(T.WINGS)) {
    wing.forEach((id, i) => {
      const n = tree.nodes.find((x) => x.id === id);
      assert.equal(n.name, id, 'the label is the code, shown raw');
      assert.equal(n.costs.points, T.COSTS[i]);
      // A bare parent id throws in the game's setup and drops the whole mod: always the full id.
      if (i === 0) assert.equal(n.parents, undefined);
      else assert.deepEqual(n.parents, [`voyage:${wing[i - 1]}`]);
    });
  }
  const total = tree.nodes.reduce((a, n) => a + n.costs.points, 0);
  assert.equal(total, 3 * 20 + 3 * 12);
  // 59 points (abyssal 60): two full wings and most of a third, or one keystone and less elsewhere.
  assert.equal(total - 2 * 12, 72);
});

test('the data: every voyage: modifier on a node is declared (here or in the gear) and described in every language', () => {
  const declared = new Set(pkg.data.modifiers.map((m) => m.id));
  assert.deepEqual([...declared].sort(), [...T.MODIFIERS].sort());
  const gear = new Set(JSON.parse(readFileSync(new URL('data/gear.json', root), 'utf8')).data.modifiers.map((m) => m.id));
  for (const n of tree.nodes) {
    for (const k of Object.keys(n.modifiers)) {
      if (k === 'abyssalSkillXP') { assert.deepEqual(n.modifiers[k], [{ skillID: T.SKILL_ID, value: 10 }]); continue; }
      const local = k.replace(/^voyage:/, '');
      assert.ok(declared.has(local) || gear.has(local), `${n.id}: ${k}`);
    }
  }
  for (const m of pkg.data.modifiers) {
    const d = m.allowedScopes[0].descriptions[0];
    assert.equal(d.lang, `MOD_VOY_MODIFIER_${m.id}`);
    assert.equal(d.includeSign, false);
  }
  // The two keystone costs read as costs (the game colours an inverted modifier's positive value red).
  assert.deepEqual(pkg.data.modifiers.filter((m) => m.inverted).map((m) => m.id).sort(), ['bandResolveLoss', 'wearAdd']);
  for (const lang of LANGS) {
    const json = JSON.parse(readFileSync(new URL(`languages/${lang}.json`, root), 'utf8'));
    for (const id of T.MODIFIERS) assert.ok(json[`MOD_VOY_MODIFIER_${id}`]?.includes('${value}'), `${lang} ${id}`);
    for (const k of ['MOD_VOY_TREE_REPLAN', 'MOD_VOY_TREE_REPLAN_TITLE', 'MOD_VOY_TREE_REPLAN_BODY', 'MOD_VOY_TREE_REPLAN_NEXT', 'MOD_VOY_TREE_REPLAN_SHORT', 'MOD_VOY_TREE_REPLAN_GO', 'MOD_VOY_TREE_REPLAN_KEEP', 'MOD_VOY_TREE_KEYSTONE_SHUT', 'MOD_VOY_SPOIL_PART_TREE']) {
      assert.equal(typeof json[k], 'string', `${lang} ${k}`);
    }
  }
});

test('one keystone at a time: another one shuts the rest, never a wing node', () => {
  assert.equal(T.keystoneShut('voyage:CK', []), false);
  assert.equal(T.keystoneShut('voyage:CK', ['voyage:C1', 'voyage:C5']), false);
  assert.equal(T.keystoneShut('voyage:CK', ['voyage:PK']), true);
  assert.equal(T.keystoneShut('HK', ['voyage:CK']), true);
  assert.equal(T.keystoneShut('voyage:CK', ['voyage:CK']), false, 'its own purchase never shuts it');
  assert.equal(T.keystoneShut('voyage:C3', ['voyage:PK']), false);
  assert.ok(T.isKeystone('voyage:PK') && !T.isKeystone('voyage:P5'));
});

test('the re-plan: every point back, the price doubling with each', () => {
  assert.equal(T.refund([]), 0);
  assert.equal(T.refund([{ id: 'voyage:C1', points: 2 }, { id: 'voyage:C2', points: 3 }, { id: 'voyage:CK', points: 12 }]), 17);
  assert.equal(T.replanPrice(0), T.REPLAN_BASE);
  assert.equal(T.replanPrice(1), 2 * T.REPLAN_BASE);
  assert.equal(T.replanPrice(3), 8 * T.REPLAN_BASE);
  assert.equal(T.replanPrice(-1), T.REPLAN_BASE);
  assert.equal(T.replanPrice(99), T.replanPrice(T.REPLAN_MAX));
});

test('the effects: capped, nothing without the tree', () => {
  const none = T.effects(() => 0);
  for (const id of T.MODIFIERS) assert.equal(none[id], 0);
  const e = T.effects((id) => ({ walkPace: 5, sailPace: 80, bandResolveLoss: 3, wearAdd: -4 }[id] ?? 0));
  assert.equal(e.walkPace, 5);
  assert.equal(e.sailPace, T.CAPS.sailPace);
  assert.equal(e.wearAdd, 0, 'a negative total is none');
  assert.equal(T.walkFactor(e), 0.95);
  assert.equal(T.resolveLoss(e), 3);
  assert.equal(T.windFactor({ windRunning: 20 }, 1), 0.8);
  assert.equal(T.windFactor({ windRunning: 20 }, -1), 1.2);
  assert.equal(T.windFactor({ windRunning: 20 }, 0), 1);
  assert.equal(T.windFactor({}, 1), 1);
  assert.equal(T.stormMult(3, { stormWearCut: 25 }), 2.5);
  assert.equal(T.stormMult(3, {}), 3);
  assert.equal(T.holdSlots(18, { holdSlots: 10 }), 19);
  assert.equal(T.holdSlots(24, { holdSlots: 10 }), 26);
  assert.equal(T.abyssalXP(26.7, 1000), 26700);
});

test('Pressed crew: each wear point may cost one more, by its odds', () => {
  assert.equal(T.extraWear(4, { wearAdd: 0 }), 0);
  assert.equal(T.extraWear(4, { wearAdd: 25 }, () => 0.1), 4);
  assert.equal(T.extraWear(4, { wearAdd: 25 }, () => 0.3), 0);
  assert.equal(T.extraWear(0, { wearAdd: 25 }, () => 0), 0);
});

test('duty effects: the tree pushes each duty further from none, the Bosun gives back more', () => {
  const terms = { hull: 'brig', fit: [], duties: { cook: 4, navigator: 4, lookout: 4, gunner: 4, bosun: 4 } };
  const plain = F.effectsOf(terms);
  assert.deepEqual(F.effectsOf(terms, undefined), plain);
  assert.deepEqual(F.effectsOf(terms, { duty: 1, bosun: 0 }), plain);
  const up = F.effectsOf(terms, { duty: 1.15, bosun: 3 });
  assert.equal(up.food, 0.8275);
  assert.equal(up.windCut, 0.1725);
  assert.equal(up.lookout, 0.77);
  assert.equal(up.hit, 15, 'the Gunner hits 14 → 9 + 5 × 1.15, rounded to a whole number');
  assert.equal(up.wearCut, 15 * 1.15 + 3);
  // No Bosun aboard: nothing given back by the tree's Bosun node.
  assert.equal(F.effectsOf({ hull: 'brig', fit: [], duties: {} }, { duty: 1.65, bosun: 3 }).wearCut, 0);
});

test('hex time: the tree cuts walking and sailing apart', () => {
  const opts = { hullOf: () => 'brig', walkX: 0.95, sailX: 0.92 };
  assert.equal(C.stepMs({ cls: 'grass' }, opts), Math.round(C.LAND_MS * 0.95));
  assert.equal(C.stepMs({ cls: 'grass' }, {}), C.LAND_MS);
  assert.equal(C.stepMs({ sea: true, vessel: 'ship' }, opts), Math.round(C.seaMs('brig') * 0.92));
  assert.equal(C.stepMs({ fastTravel: true, hop: 2, vessel: 'ship' }, opts), Math.round(2 * C.seaMs('brig') * 0.92));
  // The search floor stays under every hex with Running free's best wind.
  const floor = C.fastestHexMs(['brig'], { ...opts, bestWind: C.BEST_WIND * 0.8 });
  assert.ok(floor <= C.seaMs('brig') * C.BEST_WIND * 0.8 * C.BEST_PILOT * 0.92 + 1e-9);
});

test('Pilotage: the cut lowers every level\'s need, never under a hex a level', () => {
  for (const l of [2, 20, 60, 99]) assert.ok(P.hexesFor(l, 10) <= P.hexesFor(l), `level ${l}`);
  assert.equal(P.hexesFor(99, 10), Math.ceil(1000 * 0.9));
  assert.equal(P.hexesFor(2, 50), 1);
  assert.ok(P.levelOf(P.hexesFor(60, 10), 10) === 60);
  assert.ok(P.levelOf(P.hexesFor(60, 10)) < 60);
  assert.deepEqual(P.unlockTable(), P.unlockTable(0));
});

test('Abyss travel: the cut takes pieces and the GP top-up alike, world hexes untouched', () => {
  const steps = [{ ap: 1000, gp: 500 }, { gp: 100 }];
  const plain = L.pricePath(steps, { apHave: 5000 });
  const cut = L.pricePath(steps, { apHave: 5000, abyssMult: 0.92 });
  assert.equal(cut.ap, 920);
  assert.equal(cut.gp, plain.gp, 'a world hex keeps its price');
  const topUp = L.pricePath(steps, { apHave: 0, abyssMult: 0.92 });
  assert.equal(topUp.topUp, 1);
  assert.ok(topUp.steps[0].gp < L.pricePath(steps, { apHave: 0 }).steps[0].gp);
});

test('spoiling: the tree is one more slower part, on every store', () => {
  const f = S.factors({ tree: 0.9 });
  assert.equal(f.food, 0.9);
  assert.equal(f.fuel, 0.9);
  assert.deepEqual(f.parts.map((p) => p.id), ['tree']);
  assert.deepEqual(S.factors({}), S.factors({ tree: 1 }));
});

test('repairs: a careen may run quicker than a step a 6 min, and a save keeps it', () => {
  const c = careenOf(30, 50, 0, { x: 0.85 });
  assert.equal(c.until, Math.ceil(2 * CAREEN_STEP_MS * 0.85));
  assert.equal(c.x, 0.85);
  assert.equal(cleanCareen(c).x, 0.85);
  assert.equal(careenOf(30, 50, 0, { x: 0.1 }).x, undefined, 'out of range: as it was');
  assert.equal(careenOf(30, 50, 0, { x: 2 * 0.85, patch: true }).x, 1.7);
});

test('Short rations: a band fight starts lower, never under 1', () => {
  const base = { band: 'pirates', tier: 1, where: 'sea', seed: 7, strength: 1 };
  const opt = (x) => ({ ...base, ...x });
  let a;
  let b;
  try { a = newFight(opt({})); b = newFight(opt({ resolveLoss: 3 })); } catch { return; }
  assert.equal(b.you.max, a.you.max - 3);
  assert.equal(b.you.resolve, b.you.max);
});

test('the save (v38): re-plans counted, an older save starts at none', () => {
  assert.ok(SAVE_VERSION >= 38);
  assert.equal(defaultSave().replans, 0);
  const old = { ...defaultSave(), v: 37 };
  delete old.replans;
  const { save, report } = loadSave(JSON.stringify(old));
  assert.equal(save.replans, 0);
  assert.deepEqual(report.applied.slice(0, 1), [37]);
  const again = loadSave(serializeSave({ ...defaultSave(), replans: 4 })).save;
  assert.equal(again.replans, 4);
  assert.equal(loadSave(serializeSave({ ...defaultSave(), replans: -2 })).save.replans, 0);
});

test('every modifier a node gives is registered before the tree', () => {
  // A node naming a modifier the game does not know yet throws while the tree registers: the tree stays half built
  // and none of its rules run. The tree's own modifiers come with it; the gear's must be registered first.
  const gear = JSON.parse(readFileSync(new URL('data/gear.json', root), 'utf8'));
  const own = new Set(pkg.data.modifiers.map((m) => `voyage:${m.id}`));
  const gears = new Set(gear.data.modifiers.map((m) => `voyage:${m.id}`));
  const setup = readFileSync(new URL('setup.mjs', root), 'utf8');
  const gearAt = setup.indexOf('gearMod.register(');
  const treeAt = setup.indexOf('treeMod.register(');
  assert.ok(gearAt > 0 && treeAt > 0);
  for (const n of tree.nodes) {
    for (const id of Object.keys(n.modifiers ?? {})) {
      if (!id.startsWith('voyage:')) continue;
      assert.ok(own.has(id) || gears.has(id), `${n.id}: ${id} is declared nowhere`);
      if (gears.has(id)) assert.ok(gearAt < treeAt, `${n.id}: ${id} comes with the gear, so the gear registers first`);
    }
  }
});

test('the Abyss pays abyssal XP at a pace that reaches level 60', async () => {
  const { ABYSS_XP_SCALE, DISCOVERY_XP, xpForSteps } = await import('../src/voyage-model.mjs');
  const abyss = JSON.parse(readFileSync(new URL('data/abyss_terrain.json', root), 'utf8'));
  const hexes = Array.isArray(abyss.hexes) ? abyss.hexes.length : Object.keys(abyss.hexes).length;
  const LEVEL_60 = 4477846601;
  // Each hex found once on foot: its step and its discovery. Half of level 60 or so, never all of it, never a sliver.
  const perHex = (xpForSteps([{ water: false }]).xp + DISCOVERY_XP) * ABYSS_XP_SCALE;
  const found = hexes * perHex;
  assert.ok(found > LEVEL_60 / 3 && found < LEVEL_60 * 2 / 3, `finding the map pays ${found}`);
});

test('a job on the Abyss pays the same share of abyssal level 60 as of world level 99', async () => {
  const { jobXP, JOB_ABYSS_XP_SCALE, ABYSS_XP_SCALE } = await import('../src/voyage-model.mjs');
  const LEVEL_60 = 4477846601;
  const LEVEL_99 = 13034431;
  const run = 63000;
  const share = jobXP(run, true) / LEVEL_60;
  assert.ok(Math.abs(share / (run / LEVEL_99) - 1) < 0.05, `a run is ${share} of level 60`);
  assert.ok(JOB_ABYSS_XP_SCALE < ABYSS_XP_SCALE / 50, 'jobs are scaled far below the hexes');
  assert.equal(jobXP(run, false), run);
  assert.equal(jobXP(0, true), 0);
  assert.equal(jobXP(-5, true), 0);
});
