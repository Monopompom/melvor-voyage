import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SLOTS, slotsOf, PERK_SLOT_LEVEL, hullLadder, slotOpener, FITTINGS, FITTING_IDS, itemIdOf, fittingOfItem, fitsHull, cleanFit, fittedOf, cratesTaken, cleanSwap, swapRefusal,
  fitAfterSwap, fitAfterUpgrade, makeTerms, cleanTerms, termsWithout, effectsOf, windWith, stepFx, smugglerSplit, patchPlan, STOVE, COOK, LOCKER,
} from '../src/fittings-model.mjs';
import { FIT_SLOTS, loadSave, serializeSave, defaultSave, SAVE_VERSION } from '../src/voyage-model.mjs';
import { HULLS } from '../src/ship-model.mjs';
import { cleanVoyage } from '../src/clock-model.mjs';

test('fittings: slots 1 / 2 / 2 / 3 / 4, the save keeps the same table', () => {
  assert.deepEqual(SLOTS, { dinghy: 1, longboat: 2, brig: 2, galleon: 3, clipper: 4 });
  assert.deepEqual(FIT_SLOTS, SLOTS);
  for (const h of Object.keys(HULLS)) assert.ok(slotsOf(h) > 0, h);
  assert.equal(slotsOf('raft'), 0);
});

test('fittings: Voyage 80 opens one more slot on every vessel; the save keeps room for it from the start', () => {
  for (const h of Object.keys(HULLS)) {
    assert.equal(slotsOf(h, PERK_SLOT_LEVEL - 1), SLOTS[h], h);
    assert.equal(slotsOf(h, PERK_SLOT_LEVEL), SLOTS[h] + 1, h);
    assert.equal(cleanFit(undefined, h).length, SLOTS[h] + 1, h);
  }
  const v = { hull: 'brig', fit: ['stove', 'copper', null] };
  const ok = { v, slot: 2, id: 'cannons', here: true, owned: 1 };
  assert.equal(swapRefusal({ ...ok, level: PERK_SLOT_LEVEL - 1 }), 'slot', 'locked below 80');
  assert.equal(swapRefusal({ ...ok, level: PERK_SLOT_LEVEL }), '');
  assert.equal(swapRefusal({ ...ok, slot: 3, level: 120 }), 'slot', 'never more than one');
  assert.deepEqual(fitAfterSwap(v, 2, 'cannons'), ['stove', 'copper', 'cannons']);
  assert.equal(swapRefusal({ v: { hull: 'brig', fit: ['stove', 'copper', 'cannons'] }, slot: 2, id: null, here: true, level: 1 }), '', 'what is in it can always come out');
});

test('fittings: six, each an item, small-boat and big-ship ones where they belong', () => {
  assert.deepEqual(FITTING_IDS, ['stove', 'sweeps', 'copper', 'cannons', 'locker', 'smuggler']);
  for (const id of FITTING_IDS) { assert.equal(fittingOfItem(itemIdOf(id)), id); assert.ok(FITTINGS[id].hulls.length > 0); }
  assert.ok(fitsHull('sweeps', 'dinghy') && !fitsHull('sweeps', 'brig'));
  for (const id of ['cannons', 'locker', 'smuggler']) assert.ok(!fitsHull(id, 'longboat') && fitsHull(id, 'galleon'), id);
  assert.ok(fitsHull('stove', 'dinghy') && fitsHull('copper', 'galleon'));
});

test('fittings: a vessel keeps one entry a slot, fitting ids for its hull, each once', () => {
  assert.deepEqual(cleanFit(undefined, 'brig'), [null, null, null]);
  assert.deepEqual(cleanFit(['sweeps', 'stove'], 'brig'), [null, 'stove', null], 'sweeps do not fit a brig');
  assert.deepEqual(cleanFit(['stove', 'stove', 'copper', 'x'], 'galleon'), ['stove', null, 'copper', null]);
  assert.deepEqual(cleanFit(['stove', 'copper', 'cannons'], 'dinghy'), ['stove', 'copper'], 'one slot and the level 80 one');
  assert.deepEqual(fittedOf({ hull: 'galleon', fit: [null, 'locker', 'cannons'] }), ['locker', 'cannons']);
  assert.equal(cratesTaken(['locker']), LOCKER.crates);
  assert.equal(cratesTaken([]), 0);
});

test('fittings: a change is done at a port, not under way, one at a time, with the item in the bank', () => {
  const v = { hull: 'brig', fit: ['stove', null, null] };
  const ok = { v, slot: 1, id: 'copper', here: true, owned: 1 };
  assert.equal(swapRefusal(ok), '');
  assert.equal(swapRefusal({ ...ok, underWay: true }), 'underway');
  assert.equal(swapRefusal({ ...ok, here: false }), 'notHere');
  assert.equal(swapRefusal({ ...ok, swap: { slot: 0 } }), 'busy');
  assert.equal(swapRefusal({ ...ok, careening: true }), 'careening');
  assert.equal(swapRefusal({ ...ok, owned: 0 }), 'none');
  assert.equal(swapRefusal({ ...ok, id: 'sweeps' }), 'hull');
  assert.equal(swapRefusal({ ...ok, id: 'stove' }), 'twice');
  assert.equal(swapRefusal({ ...ok, slot: 2 }), 'slot');
  assert.equal(swapRefusal({ ...ok, slot: 1, id: null }), 'empty');
  assert.equal(swapRefusal({ ...ok, slot: 0, id: null }), '', 'taking one off needs no item');
  assert.deepEqual(fitAfterSwap(v, 1, 'copper'), ['stove', 'copper', null]);
  assert.deepEqual(fitAfterSwap(v, 0, null), [null, null, null]);
  assert.deepEqual(fitAfterUpgrade(['stove', 'copper'], 'galleon'), ['stove', 'copper', null, null], 'an upgrade keeps them');
  assert.deepEqual(fitAfterUpgrade(['sweeps'], 'longboat'), ['sweeps', null, null]);
  assert.deepEqual(fitAfterUpgrade(['stove', 'copper', 'cannons', 'locker'], 'clipper'), ['stove', 'copper', 'cannons', 'locker', null]);
});

test('fittings: a saved change is checked', () => {
  assert.equal(cleanSwap(null), null);
  assert.equal(cleanSwap({ vessel: 'raft', slot: 0, end: 1 }), null);
  assert.deepEqual(cleanSwap({ vessel: 'ship', slot: 1, id: 'copper', end: 1.4, junk: 1 }), { vessel: 'ship', slot: 1, id: 'copper', end: 1 });
  assert.deepEqual(cleanSwap({ vessel: 'boat', slot: 0, id: 'nope', out: 'stove', end: 5 }), { vessel: 'boat', slot: 0, id: null, end: 5, out: 'stove' });
});

test('fittings: the save v36 gives every vessel its slots and keeps a change', () => {
  const rec = { ...defaultSave(), v: 35, ship: { hull: 'brig', q: 1, r: 2, cond: 90, hold: [] }, boat: { hull: 'dinghy', q: 1, r: 2, cond: 100, hold: [], aboard: true } };
  delete rec.swap;
  const { save } = loadSave(JSON.stringify(rec));
  assert.equal(save.v, SAVE_VERSION);
  assert.ok(SAVE_VERSION >= 36, 'the slots came with save v36');
  assert.deepEqual(save.ship.fit, [null, null, null]);
  assert.deepEqual(save.boat.fit, [null, null]);
  assert.equal(save.swap, null);
  const again = loadSave(serializeSave({ ...save, ship: { ...save.ship, fit: ['stove', 'copper', 'cannons', 'locker'] }, swap: { vessel: 'ship', slot: 0, id: 'stove', end: 9 } })).save;
  assert.deepEqual(again.ship.fit, ['stove', 'copper', 'cannons'], 'trimmed to the brig\'s two slots and the level 80 one');
  assert.deepEqual(again.swap, { vessel: 'ship', slot: 0, id: 'stove', end: 9 });
});

test('fittings: terms are fixed at set-off and read back', () => {
  const t = makeTerms({ hull: 'galleon', fit: ['stove', null, 'cannons'], duties: { cook: 2, gunner: 1, bad: 5 }, names: { cook: 'Ingrid' }, ids: { cook: 'f1', gunner: 'f2' } });
  assert.deepEqual(t, { hull: 'galleon', fit: ['stove', 'cannons'], duties: { cook: 2, gunner: 1 }, names: { cook: 'Ingrid' }, ids: { cook: 'f1', gunner: 'f2' } });
  assert.deepEqual(termsWithout({ ship: t }, 'f1').ship.duties, { gunner: 1 }, 'a Folk that dies takes its duty out');
  assert.deepEqual(cleanTerms({ ship: t, boat: { hull: 'raft' } }), { ship: t });
  assert.equal(cleanTerms(null), undefined);
  const v = cleanVoyage({ walk: [{ q: 0, r: 0 }, { q: 1, r: 0 }], at: 0, terms: { ship: t } });
  assert.deepEqual(cleanTerms(v.terms), { ship: t }, 'a voyage keeps its terms');
});

test('fittings: what the terms do', () => {
  const none = effectsOf(undefined);
  assert.equal(none.food, 1);
  assert.equal(none.time, 1);
  assert.equal(none.hit, 9);
  assert.equal(none.wearCut, 0);
  const stove = effectsOf(makeTerms({ hull: 'dinghy', fit: ['stove'] }));
  assert.equal(stove.food, 1, 'unlit: no saving');
  assert.equal(stove.foodLit, STOVE.food);
  assert.equal(stove.stoveFuel, STOVE.fuel);
  const cook = effectsOf(makeTerms({ hull: 'brig', fit: ['stove'], duties: { cook: 1 } }));
  assert.equal(cook.food, COOK[1]);
  assert.equal(cook.foodLit, STOVE.food * COOK[2], 'a lit stove takes the Cook one rank up');
  const small = effectsOf(makeTerms({ hull: 'longboat', fit: ['sweeps', 'copper'], duties: { gunner: 4, lookout: 4, bosun: 4 } }));
  assert.equal(small.sweeps, true);
  assert.equal(small.hit, 9, 'no Gunner in the small boat');
  assert.equal(small.lookout, 1);
  assert.equal(small.wearCut, 25 + 15);
  assert.equal(small.time, 1.08);
  const big = effectsOf(makeTerms({ hull: 'galleon', fit: ['cannons', 'locker', 'smuggler'], duties: { gunner: 4, lookout: 4, bosun: 4 } }));
  assert.deepEqual([big.broadsides, big.hit, big.firstHand, big.lookout, big.peek], [2, 14, 1, 0.8, true]);
  const master = effectsOf(makeTerms({ hull: 'galleon', fit: ['locker'], duties: { gunner: 3, lookout: 3, bosun: 3 } }));
  assert.deepEqual([master.hit, master.firstHand, master.peek, master.patchUnderWay], [13, 0, false, false], 'only a Foreman gets the extras');
  assert.equal(big.time, 1.1);
  assert.ok(big.locker && big.patchUnderWay && big.smuggler);
});

test('fittings: the wind with sweeps and a Navigator; never below calm', () => {
  assert.equal(windWith(1.2, 3, { sweeps: true }), 1);
  assert.equal(windWith(1.075, 2, { sweeps: true }), 1);
  assert.equal(windWith(0.85, 1, { sweeps: true }), 0.85, 'a fair wind stays');
  assert.equal(windWith(1.4, 3, { windCut: 0.15 }), 1.25);
  assert.equal(windWith(1.075, 2, { windCut: 0.15 }), 1);
  assert.equal(windWith(1.4, 3, undefined), 1.4);
});

test('fittings: a step carries only what changes it', () => {
  assert.equal(stepFx(effectsOf(undefined)), undefined);
  const e = effectsOf(makeTerms({ hull: 'dinghy', fit: ['sweeps'] }));
  assert.deepEqual(stepFx(e, { gap: 3 }), { row: 0.5, sweeps: true });
  assert.deepEqual(stepFx(e, { gap: 1 }), { sweeps: true }, 'no rowing in a fair wind');
  const s = stepFx(effectsOf(makeTerms({ hull: 'brig', fit: ['stove', 'copper'] })), {});
  assert.deepEqual(s, { lit: 0.85, stoveFuel: 0.25, time: 1.08 });
});

test('fittings: the smuggler hides the four best crates; the locker patches to 50% only', () => {
  assert.deepEqual(smugglerSplit([5, 50, 10, 40, 30, 20]), { hidden: 50 + 40 + 30 + 20, counted: 15 });
  assert.deepEqual(smugglerSplit([]), { hidden: 0, counted: 0 });
  assert.deepEqual(patchPlan(13), { from: 13, to: 50 });
  assert.deepEqual(patchPlan(42), { from: 42, to: 50 });
  assert.equal(patchPlan(50), undefined);
  assert.equal(patchPlan(80), undefined);
});

test('fittings: the hold loses the locker\'s crates, the model and the hold agree', async () => {
  const { holdSlots, LOCKER_CRATES } = await import('../src/ship-model.mjs');
  assert.equal(LOCKER_CRATES, LOCKER.crates);
  assert.equal(holdSlots({ hull: 'brig', fit: ['locker', null] }, 1), 18 - 3);
  assert.equal(holdSlots({ hull: 'brig', fit: ['stove', null] }, 1), 18);
  assert.equal(holdSlots({ hull: 'brig' }, 1), 18);
});

test('fittings: the stores pay the terms: a Cook, a lit stove by day, rowing', async () => {
  const { stepCost, planMove, RATION_HP } = await import('../src/stores-model.mjs');
  const sea = { cls: 'water', sea: true, vessel: 'boat' };
  const bare = stepCost(sea, 1, 0);
  const cook = stepCost({ ...sea, fx: { food: 0.9 } }, 1, 0);
  assert.equal(cook.food, Math.round(bare.food * 0.9));
  const stoveFx = { lit: 0.85, stoveFuel: 0.25 };
  assert.deepEqual(stepCost({ ...sea, fx: stoveFx }, 1, 0), bare, 'unlit: nothing changes');
  const lit = stepCost({ ...sea, fx: stoveFx }, 1, 0, undefined, true);
  assert.equal(lit.food, Math.round(bare.food * 0.85));
  assert.equal(lit.fuel, bare.fuel + 0.25);
  assert.equal(stepCost({ ...sea, fx: { row: 0.5 } }, 1, 0).food, bare.food + 0.5 * RATION_HP);
  // By day with fuel the stove is lit; at night or with no fuel it stays out, never a refusal.
  const steps = [{ ...sea, fx: stoveFx }, { ...sea, fx: stoveFx }];
  const day = planMove({ food: 1000, fuel: 5 }, steps, {});
  assert.equal(day.spent.food, 2 * Math.round(bare.food * 0.85));
  assert.equal(day.spent.fuel, 0.5);
  const night = planMove({ food: 1000, fuel: 5 }, steps, { dark: true });
  assert.deepEqual(night.spent, { food: 2 * bare.food, fuel: 0 });
  const noFuel = planMove({ food: 1000, fuel: 0 }, steps, {});
  assert.equal(noFuel.ok, true);
  assert.deepEqual(noFuel.spent, { food: 2 * bare.food, fuel: 0 });
});

test('fittings: the plan counts the food the Cook and a lit stove saved, for the receipt; rowing saves nothing', async () => {
  const { stepCost, planMove } = await import('../src/stores-model.mjs');
  const sea = { cls: 'water', sea: true, vessel: 'boat' };
  const bare = stepCost(sea, 1, 0);
  assert.equal(bare.saved, undefined, 'no terms: nothing saved');
  assert.equal(stepCost({ ...sea, fx: { food: 0.9 } }, 1, 0).saved, bare.food - Math.round(bare.food * 0.9));
  assert.equal(stepCost({ ...sea, fx: { row: 0.5 } }, 1, 0).saved, undefined, 'rowing costs, it saves nothing');
  const stoveFx = { lit: 0.85, stoveFuel: 0.25 };
  const steps = [{ ...sea, fx: stoveFx }, { ...sea, fx: stoveFx }];
  assert.equal(planMove({ food: 1000, fuel: 5 }, steps, {}).saved, 2 * (bare.food - Math.round(bare.food * 0.85)));
  assert.equal(planMove({ food: 1000, fuel: 5 }, steps, { dark: true }).saved, undefined, 'out at night: none');
  assert.equal(planMove({ food: 1000, fuel: 5 }, [sea, sea], {}).saved, undefined, 'no terms: the plan has no figure');
});

test('fittings: the receipt keeps the crew and fittings figures, the tally adds them', async () => {
  const { cleanTally, addTally } = await import('../src/clock-model.mjs');
  const { cleanReceipt } = await import('../src/voyage-model.mjs');
  const t = addTally(addTally(cleanTally({}), { saved: 30, wearBack: 1.5, kept: 1 }), { saved: 15, kept: 1, gunned: 1 });
  assert.deepEqual([t.saved, t.wearBack, t.kept, t.gunned], [45, 1.5, 2, 1]);
  const r = cleanReceipt({ name: 'X', how: 'arrived', hexes: 3, ms: 1, at: 1, q: 0, r: 0, ...t });
  assert.deepEqual([r.saved, r.wearBack, r.kept, r.gunned], [45, 1.5, 2, 1]);
  assert.equal(cleanReceipt({ name: 'X', how: 'arrived', hexes: 3, ms: 1, at: 1, q: 0, r: 0 }).kept, 0, 'an older receipt reads 0');
});

test('fittings: copper and a cannon deck slow a sailed step, never a land one', async () => {
  const { stepMs } = await import('../src/clock-model.mjs');
  const o = { hullOf: () => 'brig' };
  const sea = { cls: 'water', sea: true, vessel: 'ship' };
  assert.equal(stepMs({ ...sea, fx: { time: 1.1 } }, o), Math.round(stepMs(sea, o) * 1.1));
  assert.equal(stepMs({ fastTravel: true, hop: 3, vessel: 'ship', fx: { time: 1.08 } }, o), Math.round(stepMs({ fastTravel: true, hop: 3, vessel: 'ship' }, o) * 1.08));
  assert.equal(stepMs({ cls: 'grasslands', fx: { time: 2 } }, o), stepMs({ cls: 'grasslands' }, o));
});

test('fittings: a Gunner\'s Broadside and opening draw, a seasoned Lookout\'s first look', async () => {
  const E = await import('../src/encounter-model.mjs');
  const opt = { band: Object.keys(E.BANDS).find((b) => E.BANDS[b].hidden) ?? Object.keys(E.BANDS)[0], tier: 2, seed: 7, deck: E.STARTER.slice(), where: 'sea', cannons: 2, hull: true, charms: [], tilt: {} };
  const plain = E.newFight(opt);
  const gun = E.newFight({ ...opt, broadsideN: 12, firstHand: 1, peek: true });
  assert.equal(E.cardN(plain, { id: 'broadside' }), 9);
  assert.equal(E.cardN(gun, { id: 'broadside' }), 12);
  assert.equal(gun.hand.length, plain.hand.length + 1);
  assert.equal(gun.revealed, true);
  assert.equal(E.newFight({ ...opt, cannons: 4 }).drawPile.length + E.HAND, plain.drawPile.length + E.HAND + 2, 'a cannon deck: two more Broadsides');
});

test('fittings: a locked slot names the first hull that opens it', () => {
  // A brig below the perk: slots 0-1 its own, 2 the perk's, 3 the galleon's, 4 the clipper's.
  assert.equal(slotOpener('brig', 3, 79), 'galleon');
  assert.equal(slotOpener('brig', 4, 79), 'clipper');
  assert.equal(slotOpener('brig', 3, 80), 'galleon');
  assert.equal(slotOpener('galleon', 4, 104), 'clipper');
  assert.equal(slotOpener('dinghy', 2, 79), 'longboat');
  // Without Throne of the Herald the galleon is the top: no clipper named.
  assert.deepEqual(hullLadder('brig', false), ['brig', 'galleon']);
  assert.equal(slotOpener('brig', 4, 79, false), 'galleon');
  assert.deepEqual(hullLadder('longboat'), ['dinghy', 'longboat']);
});

test('a change in progress reads back for every slot of every hull, the slot from level 80 too', async () => {
  const { SLOTS, SLOTS_MAX } = await import('../src/fittings-model.mjs');
  for (const hull of Object.keys(SLOTS)) {
    const n = slotsOf(hull, 120);
    assert.ok(n <= SLOTS_MAX, hull);
    const s = { vessel: 'ship', slot: n - 1, id: 'stove', end: 1000 };
    assert.deepEqual(cleanSwap(s), s, `${hull}, slot ${n - 1}`);
  }
  assert.equal(cleanSwap({ vessel: 'ship', slot: SLOTS_MAX, id: 'stove', end: 1000 }), null);
});
