import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAVE_VERSION, RECENT_MAX, RECENT_HEXES, cleanHome, cleanRecent, recentEntry, addRecent, XP_PER_HEX, COMPASS_LEVELS, defaultSave, loadSave, serializeSave, xpForSteps, backfillXP,
  compassDetail, nextCompassStage, emptyJournal, NEVER_LOAD_MAX, cleanNeverLoad,
  RECEIPTS_MAX, RECEIPT_FIELDS, cleanReceipt, cleanReceipts, addReceipt, payReceipt, receiptGp, shutReceipt, addToReceipt,
  capIncreaseModifications,
} from '../src/voyage-model.mjs';

/** The migration steps a save from version `from` runs, up to this build's SAVE_VERSION. */
const upTo = (from) => Array.from({ length: SAVE_VERSION - from }, (_, i) => from + i);

test('save round-trips through serialize and load', () => {
  const save = { ...defaultSave(), landHexes: 12, waterHexes: 3, backfilled: true };
  const { save: back, report } = loadSave(serializeSave(save));
  assert.deepEqual(back, save);
  assert.deepEqual(report, { applied: [], corrupt: false, future: false });
});

test('unreadable or shapeless save gives a fresh record marked corrupt', () => {
  for (const json of ['not json', 'null', '42', '{"landHexes":5}', '{"v":0}']) {
    const { save, report } = loadSave(json);
    assert.deepEqual(save, defaultSave(), json);
    assert.equal(report.corrupt, true, json);
  }
});

test('a save from a newer build is flagged, not downgraded', () => {
  const { save, report } = loadSave(JSON.stringify({ v: SAVE_VERSION + 1, landHexes: 99 }));
  assert.equal(report.future, true);
  assert.deepEqual(save, defaultSave());
});

test('bad counters are cleaned on load', () => {
  const { save } = loadSave(JSON.stringify({ v: SAVE_VERSION, landHexes: -4, waterHexes: 2.7, backfilled: 'yes', ship: 'boat' }));
  assert.deepEqual(save, { ...defaultSave(), waterHexes: 2, start: 'game' }); // a record without a start choice counts as started
});

test('free-unlock notice: kept through a reload, cleaned, and empty after the v5 migration', () => {
  const { save } = loadSave(JSON.stringify({ ...defaultSave(), unlockNotice: ['voyage', 'junk', 'cartography', 'voyage'] }));
  assert.deepEqual(save.unlockNotice, ['cartography', 'voyage']);
  const old = loadSave(JSON.stringify({ v: 5, landHexes: 1, waterHexes: 0, backfilled: false, ship: null, shipChecked: true,
    stores: { food: 0, fuel: 0 }, kitGiven: true, hold: [] }));
  assert.deepEqual(old.report.applied, upTo(5));
  assert.deepEqual(old.save.unlockNotice, []);
});

test('XP per hex: water worth more, fast-travel hops give nothing', () => {
  const r = xpForSteps([{ water: false }, { water: true }, { water: false, fastTravel: true }, { water: true }]);
  assert.deepEqual(r, { land: 1, water: 2, xp: XP_PER_HEX.land + 2 * XP_PER_HEX.water });
  assert.equal(xpForSteps([]).xp, 0);
});

test('backfill counts every travelled hex as land', () => {
  assert.equal(backfillXP(10), 10 * XP_PER_HEX.land);
  assert.equal(backfillXP(undefined), 0);
  assert.equal(backfillXP(-3), 0);
});

test('compass level 1 keeps today\'s reading; steps, name, the place never seen and the trip time unlock later', () => {
  const none = { steps: false, name: false, unknown: false, time: false };
  assert.deepEqual(compassDetail(1), none);
  assert.deepEqual(compassDetail(COMPASS_LEVELS.steps), { ...none, steps: true });
  assert.deepEqual(compassDetail(COMPASS_LEVELS.name), { ...none, steps: true, name: true });
  assert.deepEqual(compassDetail(COMPASS_LEVELS.unknown), { steps: true, name: true, unknown: true, time: false });
  assert.deepEqual(compassDetail(COMPASS_LEVELS.time), { steps: true, name: true, unknown: true, time: true });
  assert.deepEqual([COMPASS_LEVELS.unknown, COMPASS_LEVELS.time], [80, 110]);
  assert.equal(nextCompassStage(1).level, COMPASS_LEVELS.steps);
  assert.equal(nextCompassStage(COMPASS_LEVELS.steps).level, COMPASS_LEVELS.name);
  assert.equal(nextCompassStage(COMPASS_LEVELS.name).level, COMPASS_LEVELS.unknown);
  assert.equal(nextCompassStage(COMPASS_LEVELS.unknown).level, COMPASS_LEVELS.time);
  assert.equal(nextCompassStage(COMPASS_LEVELS.unknown, false), undefined, 'the 110 stage is Throne of the Herald\'s');
  assert.equal(nextCompassStage(COMPASS_LEVELS.time), undefined);
});

test('skill milestones in data/skill.json: the compass stages, then the free charts', async () => {
  const { readFile } = await import('node:fs/promises');
  const { COMPASS_STAGES, FREE_CHART_LEVELS, NAVIGATOR_LEVEL, PLAN_LEVEL, LATE_MILESTONES } = await import('../src/voyage-model.mjs');
  const { HOLD_ROW_LEVELS, UPGRADES, BIG_SHIPS } = await import('../src/ship-model.mjs');
  const { OUTPOST_LEVELS } = await import('../src/outpost-model.mjs');
  const pkg = JSON.parse(await readFile(new URL('../data/skill.json', import.meta.url), 'utf8'));
  const levels = pkg.data.skillData[0].data.customMilestones.map((m) => m.level);
  assert.deepEqual(levels, [...COMPASS_STAGES.map((s) => s.level), ...FREE_CHART_LEVELS, NAVIGATOR_LEVEL, PLAN_LEVEL, ...HOLD_ROW_LEVELS, ...Object.values(UPGRADES).map((u) => u.level), ...Object.values(BIG_SHIPS).map((u) => u.level), ...OUTPOST_LEVELS, ...LATE_MILESTONES.map((m) => m.level)].sort((a, b) => a - b));
  // The late ones (build .837): each matched in setup.mjs by level and English name, with its picture shipped.
  const all = pkg.data.skillData[0].data.customMilestones;
  const en = JSON.parse(await readFile(new URL('../languages/en.json', import.meta.url), 'utf8'));
  const { existsSync } = await import('node:fs');
  for (const m of LATE_MILESTONES) {
    assert.ok(all.some((x) => x.level === m.level && x.name === m.name && x.media === m.media), m.key);
    assert.equal(en[`MOD_VOY_MILESTONE_${m.key}`], m.name, m.key);
    assert.ok(existsSync(new URL(`../${m.media}`, import.meta.url)), m.media);
    assert.equal(m.toth === true, m.level > 99, `${m.key}: past 99 only with Throne of the Herald`);
  }
});

test('level perks (build .837): 65 cargo, 95 wear, and from 100 pace and tolls, summed by level', async () => {
  const { perkMods, LEVEL_PERKS } = await import('../src/voyage-model.mjs');
  const { readFile } = await import('node:fs/promises');
  assert.deepEqual(LEVEL_PERKS.map((p) => p.level), [65, 95, 100, 110]);
  assert.deepEqual(perkMods(64), {});
  assert.deepEqual(perkMods(65), { 'voyage:cargoPay': 10 });
  assert.deepEqual(perkMods(99), { 'voyage:cargoPay': 10, 'voyage:wearCut': 10 });
  assert.deepEqual(perkMods(120), { 'voyage:cargoPay': 10, 'voyage:wearCut': 10, 'voyage:paceCut': 5, 'voyage:pirateCut': 15 });
  // Each one of the mod's own modifiers (data/gear.json), so the game can apply it.
  const gear = await readFile(new URL('../data/gear.json', import.meta.url), 'utf8');
  for (const p of LEVEL_PERKS) for (const k of Object.keys(p.mods)) assert.ok(gear.includes(`"id": "${k.split(':')[1]}"`), k);
});

test('v2 saves gain empty stores and a starter kit still to come; stores are cleaned', () => {
  const { save, report } = loadSave(JSON.stringify({ v: 2, landHexes: 5, waterHexes: 1, backfilled: true, ship: null, shipChecked: true }));
  assert.deepEqual(report.applied, upTo(2));
  assert.deepEqual(save.stores, { food: 0, fuel: 0 });
  assert.equal(save.kitGiven, false);
  assert.equal(save.landHexes, 5);
  const bad = loadSave(JSON.stringify({ ...defaultSave(), stores: { food: 12.7, fuel: 3.4561 }, kitGiven: true })).save;
  assert.deepEqual(bad.stores, { food: 12, fuel: 3.456 });
  assert.deepEqual(loadSave(JSON.stringify({ ...defaultSave(), stores: { food: -1, fuel: 'x' } })).save.stores, { food: 0, fuel: 0 });
});

test('XP: a sailed hop counts its length in water hexes; hungry and free steps give nothing', () => {
  assert.deepEqual(xpForSteps([{ water: false, fastTravel: true, hop: 6 }]), { land: 0, water: 6, xp: 6 * XP_PER_HEX.water });
  assert.deepEqual(xpForSteps([{ water: false, hungry: true }, { water: true, free: true }, { water: false }]), { land: 1, water: 0, xp: XP_PER_HEX.land });
});

test('v3 saves: the ship gains a sound hull; condition is kept to 0..100', () => {
  const v3 = { ...defaultSave(), v: 3, boat: undefined, ship: { hull: 'dinghy', q: 2, r: 5 } };
  const { save, report } = loadSave(JSON.stringify(v3));
  assert.deepEqual(report.applied, upTo(3));
  assert.deepEqual(save.boat, { hull: 'dinghy', q: 2, r: 5, cond: 100, hold: [], fit: [null, null], aboard: false });
  assert.equal(save.ship, null);
  assert.equal(loadSave(JSON.stringify({ ...v3, v: 3, ship: null })).save.boat, null);
  const worn = (cond) => loadSave(JSON.stringify({ ...defaultSave(), boat: { hull: 'dinghy', q: 1, r: 1, cond } })).save.boat.cond;
  assert.equal(worn(37), 37);
  assert.equal(worn(-5), 0);
  assert.equal(worn(140), 100);
  assert.equal(worn('x'), 100);
});

test('XP: a hex lit at night gives 25% more', () => {
  assert.deepEqual(xpForSteps([{ water: false, lit: true }, { water: true, lit: true }, { water: false }]), { land: 2, water: 1, xp: 25 + 50 + 20 });
  assert.equal(xpForSteps([{ water: false, fastTravel: true, hop: 4, lit: true }]).xp, 4 * 50);
  assert.equal(xpForSteps([{ water: false, hungry: true, lit: true }]).xp, 0);
});

test('v4 saves gain an empty hold; hold entries are cleaned and merged', () => {
  const { save, report } = loadSave(JSON.stringify({ ...defaultSave(), v: 4, boat: undefined, ship: { hull: 'dinghy', q: 1, r: 1, cond: 90 } }));
  assert.deepEqual(report.applied, upTo(4));
  assert.deepEqual(save.boat.hold, []);
  const messy = [{ id: 'melvorD:Bones', qty: 5 }, { id: 'melvorD:Bones', qty: 2.7 }, { id: '', qty: 1 }, { id: 'x:Gone', qty: 3 }, { id: 'melvorD:Feathers', qty: 0 }, null];
  assert.deepEqual(loadSave(JSON.stringify({ ...defaultSave(), boat: { hull: 'dinghy', q: 1, r: 1, hold: messy } })).save.boat.hold, [{ id: 'melvorD:Bones', qty: 7 }, { id: 'x:Gone', qty: 3 }]);
});

test('v9 saves: the small boat and its hold become `boat`; no big ship; the boat aboard rides on its hex', () => {
  const v9 = { v: 9, landHexes: 3, waterHexes: 1, backfilled: true, ship: { hull: 'longboat', q: 4, r: 8, cond: 61 }, shipChecked: true,
    stores: { food: 10, fuel: 2 }, kitGiven: true, hold: [{ id: 'melvorD:Bones', qty: 4 }], unlockNotice: [], journal: {}, navigator: true };
  const { save, report } = loadSave(JSON.stringify(v9));
  assert.deepEqual(report.applied, upTo(9));
  assert.deepEqual(save.boat, { hull: 'longboat', q: 4, r: 8, cond: 61, hold: [{ id: 'melvorD:Bones', qty: 4 }], fit: [null, null, null], aboard: false });
  assert.equal(save.ship, null);
  assert.equal(save.hold, undefined);
  assert.equal(save.navigator, true);
  const none = loadSave(JSON.stringify({ ...v9, ship: null })).save;
  assert.equal(none.boat, null);
  // v10: a brig is a ship, never a boat; the boat aboard sits on the brig's hex; aboard with no brig is not aboard
  const brig = { hull: 'brig', q: 10, r: 2, cond: 100, hold: [], fit: [null, null, null] };
  const both = loadSave(JSON.stringify({ ...defaultSave(), boat: { hull: 'dinghy', q: 0, r: 0, aboard: true }, ship: brig })).save;
  assert.deepEqual(both.ship, brig);
  assert.deepEqual([both.boat.q, both.boat.r, both.boat.aboard], [10, 2, true]);
  assert.equal(loadSave(JSON.stringify({ ...defaultSave(), boat: { hull: 'dinghy', q: 0, r: 0, aboard: true } })).save.boat.aboard, false);
  assert.equal(loadSave(JSON.stringify({ ...defaultSave(), boat: brig })).save.boat, null);
  assert.equal(loadSave(JSON.stringify({ ...defaultSave(), ship: { hull: 'dinghy', q: 1, r: 1 } })).save.ship, null);
});

test('the balance pass: visited hexes as bits, one per hex of the map, cleaned on load', async () => {
  const { readFile } = await import('node:fs/promises');
  const { visitedBit, markVisited, isVisited, visitedCount, VISITED_BYTES } = await import('../src/voyage-model.mjs');
  const table = JSON.parse(await readFile(new URL('../data/hex_terrain.json', import.meta.url), 'utf8'));
  const bits = table.hexes.map((h) => visitedBit(h.q, h.r));
  assert.ok(bits.every((b) => b >= 0 && b < VISITED_BYTES * 8), 'every map hex has a bit');
  assert.equal(new Set(bits).size, table.hexes.length, 'no two hexes share one');
  assert.equal(visitedBit(-1, 0), -1);
  assert.equal(visitedBit(0, 40), -1);
  let r = markVisited('', [{ q: 12, r: 13 }, { q: 12, r: 13 }, { q: 2, r: 27 }, { q: 99, r: 0 }]);
  assert.equal(r.added, 2, 'repeats and off-map hexes are not new');
  assert.ok(isVisited(r.visited, 12, 13) && isVisited(r.visited, 2, 27) && !isVisited(r.visited, 12, 14));
  assert.equal(markVisited(r.visited, [{ q: 12, r: 13 }]).added, 0);
  assert.equal(visitedCount(r.visited), 2);
  const all = markVisited('', table.hexes).visited;
  assert.equal(visitedCount(all), table.hexes.length);
  assert.ok(all.length <= 160);
  const { save } = loadSave(JSON.stringify({ ...defaultSave(), visited: r.visited }));
  assert.equal(visitedCount(save.visited), 2, 'kept through a reload');
  for (const junk of [5, 'not base64!', 'A'.repeat(400), null]) assert.equal(loadSave(JSON.stringify({ ...defaultSave(), visited: junk })).save.visited, '');
});

test('save v10 -> v11: visited filled from the journal\'s finds, misses and places', async () => {
  const { isVisited, visitedCount } = await import('../src/voyage-model.mjs');
  const journal = { found: { 'melvorD:Iron': ['3,4', '5,6'] }, missed: { 'melvorD:Gold': ['7,8'] }, places: { 'combat|melvorD:Farmlands': '3,4', 'trade|x': '10,2' } };
  const { save, report } = loadSave(JSON.stringify({ ...defaultSave(), v: 10, journal }));
  assert.deepEqual(report.applied, upTo(10));
  assert.equal(visitedCount(save.visited), 4);
  assert.ok(isVisited(save.visited, 3, 4) && isVisited(save.visited, 10, 2) && isVisited(save.visited, 7, 8) && !isVisited(save.visited, 0, 0));
});

test('the balance pass: travel discount 0.5% a level, discovery 100 XP', async () => {
  const { travelDiscount, DISCOVERY_XP } = await import('../src/voyage-model.mjs');
  assert.equal(travelDiscount(1), 0.5);
  assert.equal(travelDiscount(30), 15);
  assert.equal(travelDiscount(60), 30);
  assert.equal(travelDiscount(99), 49.5);
  assert.equal(travelDiscount(120), 60, 'up to 120 since build .837');
  assert.equal(travelDiscount(150), 60, 'capped at 120');
  assert.equal(travelDiscount(NaN), 0);
  assert.equal(DISCOVERY_XP, 100);
});

test('save v12: the Crossroads Sign field, migrated empty and cleaned', async () => {
  const { loadSave, serializeSave, defaultSave } = await import('../src/voyage-model.mjs');
  assert.equal(defaultSave().sign, '');
  const v11 = { ...JSON.parse(serializeSave(defaultSave())), v: 11 };
  delete v11.sign;
  const { save, report } = loadSave(JSON.stringify(v11));
  assert.deepEqual(report.applied, upTo(11));
  assert.equal(save.sign, '');
  assert.equal(loadSave(serializeSave({ ...defaultSave(), sign: 'melvorAoD:Monolith' })).save.sign, 'melvorAoD:Monolith');
  assert.equal(loadSave(serializeSave({ ...defaultSave(), sign: '<b>' })).save.sign, '');
});

test('save v13: cargo runs, migrated empty; packed cargo in a hold stays one entry a container', () => {
  assert.deepEqual(defaultSave().cargo, { boards: {}, runs: [] });
  const v12 = { ...JSON.parse(serializeSave(defaultSave())), v: 12 };
  delete v12.cargo;
  const { save, report } = loadSave(JSON.stringify(v12));
  assert.deepEqual(report.applied, upTo(12));
  assert.deepEqual(save.cargo, { boards: {}, runs: [] });
  const boat = { hull: 'dinghy', q: 1, r: 2, cond: 100, aboard: false, hold: [
    { id: 'melvorD:Ash', qty: 50, cargo: 'q1', c: 'sack' }, { id: 'melvorD:Ash', qty: 50, cargo: 'q1', c: 'sack' },
    { id: 'melvorD:Ash', qty: 7 }, { id: 'melvorD:Ash', qty: 3 }, { id: 'melvorD:Ash', qty: 50, cargo: 'q2', c: 'barrel' },
  ] };
  const hold = loadSave(serializeSave({ ...defaultSave(), boat })).save.boat.hold;
  assert.deepEqual(hold, [
    { id: 'melvorD:Ash', qty: 50, cargo: 'q1', c: 'sack' }, { id: 'melvorD:Ash', qty: 50, cargo: 'q1', c: 'sack' }, { id: 'melvorD:Ash', qty: 60 }, // a malformed container falls back to loose goods: nothing is lost
  ]);
});

test('save v14: nothing charted, no task, an older character counts as started (never asked)', () => {
  const fresh = defaultSave();
  assert.equal(fresh.charted, '');
  assert.deepEqual(fresh.tasks, { boards: {}, cur: null, wait: 0 });
  assert.equal(fresh.start, '');
  const v13 = { ...JSON.parse(serializeSave(defaultSave())), v: 13 };
  delete v13.charted; delete v13.tasks; delete v13.start;
  const { save, report } = loadSave(JSON.stringify(v13));
  assert.deepEqual(report.applied, upTo(13));
  assert.equal(save.charted, '');
  assert.equal(save.start, 'game');
  assert.equal(loadSave(serializeSave({ ...defaultSave(), start: 'random' })).save.start, 'random');
  assert.equal(loadSave(serializeSave({ ...defaultSave(), start: '' })).save.start, '');
  assert.equal(loadSave(serializeSave({ ...defaultSave(), start: 'moon' })).save.start, 'game');
  assert.equal(loadSave(serializeSave({ ...defaultSave(), charted: '!!' })).save.charted, '');
});

test('save v15: no voyage under way and no ending; a voyage and an ending round-trip; junk reads as none', () => {
  const fresh = defaultSave();
  assert.equal(fresh.voyage, null);
  assert.equal(fresh.ending, null);
  const v14 = { ...JSON.parse(serializeSave(defaultSave())), v: 14 };
  delete v14.voyage; delete v14.ending;
  const { save, report } = loadSave(JSON.stringify(v14));
  assert.deepEqual(report.applied, upTo(14));
  assert.equal(save.voyage, null);
  assert.equal(save.ending, null);
  const voyage = { walk: [{ q: 0, r: 0 }, { q: 1, r: 0 }], at: 0, left: 10, total: 20, name: 'Port', chain: [], loads: [], began: 5, xp: 0, gp: 0 };
  const ending = { name: 'Port', hexes: 1, ms: 9, xp: 3, at: 7, how: 'arrived', started: '', failed: [], seen: false };
  const back = loadSave(serializeSave({ ...defaultSave(), voyage, ending })).save;
  assert.deepEqual(back.voyage, voyage);
  assert.deepEqual(back.ending, ending);
  assert.equal(loadSave(serializeSave({ ...defaultSave(), voyage: [1], ending: 'x' })).save.voyage, null);
});

test('save v16: not adrift; an adrift state round-trips; junk reads as none', () => {
  const fresh = defaultSave();
  assert.equal(fresh.adrift, null);
  assert.equal(fresh.adriftEnd, null);
  const v15 = { ...JSON.parse(serializeSave(defaultSave())), v: 15 };
  delete v15.adrift; delete v15.adriftEnd;
  const { save, report } = loadSave(JSON.stringify(v15));
  assert.deepEqual(report.applied, upTo(15));
  assert.equal(save.adrift, null);
  assert.equal(save.adriftEnd, null);
  const adrift = { q: 3, r: 4, why: 'food', since: 5, left: 9, of: 36000, drifted: 1, fishMs: 0, caught: {}, name: '', pending: '' };
  assert.deepEqual(loadSave(serializeSave({ ...defaultSave(), adrift })).save.adrift, adrift);
  assert.equal(loadSave(serializeSave({ ...defaultSave(), adrift: 'x', adriftEnd: [1] })).save.adrift, null);
});

test('save v17: no wind seed yet; a seed round-trips; junk reads as none', () => {
  assert.equal(defaultSave().wind, 0);
  const v16 = { ...JSON.parse(serializeSave(defaultSave())), v: 16 };
  delete v16.wind;
  const { save, report } = loadSave(JSON.stringify(v16));
  assert.deepEqual(report.applied, upTo(16));
  assert.equal(save.wind, 0);
  assert.equal(loadSave(serializeSave({ ...defaultSave(), wind: 123456789 })).save.wind, 123456789);
  for (const junk of [-3, 1.5, 'x', 2 ** 31, null]) assert.equal(loadSave(serializeSave({ ...defaultSave(), wind: junk })).save.wind, 0);
});

test('save v18: no kept jobs yet; jobs round-trip; junk dropped', () => {
  assert.deepEqual(defaultSave().jobs, {});
  const v17 = { ...JSON.parse(serializeSave(defaultSave())), v: 17 };
  delete v17.jobs;
  const { save, report } = loadSave(JSON.stringify(v17));
  assert.deepEqual(report.applied, upTo(17));
  assert.deepEqual(save.jobs, {});
  const jobs = { f1: 'melvorD:Woodcutting', f2: 'voyage:Voyage' };
  assert.deepEqual(loadSave(serializeSave({ ...defaultSave(), jobs })).save.jobs, jobs);
  assert.deepEqual(loadSave(serializeSave({ ...defaultSave(), jobs: { a: 3, b: 'Woodcutting', c: 'x:y z', d: 'melvorD:Mining' } })).save.jobs, { d: 'melvorD:Mining' });
  for (const junk of [null, [1], 'x']) assert.deepEqual(loadSave(serializeSave({ ...defaultSave(), jobs: junk })).save.jobs, {});
});

test('save v19: a new character has not opened its journal; an older one has', () => {
  assert.equal(defaultSave().journal.opened, false);
  const v18 = { ...JSON.parse(serializeSave(defaultSave())), v: 18 };
  delete v18.journal.opened;
  const { save, report } = loadSave(JSON.stringify(v18));
  assert.deepEqual(report.applied, upTo(18));
  assert.equal(save.journal.opened, true);
  const opened = defaultSave();
  opened.journal.opened = true;
  assert.equal(loadSave(serializeSave(opened)).save.journal.opened, true);
  for (const junk of [1, 'yes', null]) assert.equal(loadSave(serializeSave({ ...defaultSave(), journal: { ...emptyJournal(), opened: junk } })).save.journal.opened, false);
});

test('save v21: no tent pitched yet; outposts round-trip; junk reads as none', () => {
  assert.deepEqual(defaultSave().outposts, {});
  const v20 = { ...JSON.parse(serializeSave(defaultSave())), v: 20 };
  delete v20.outposts;
  const { save, report } = loadSave(JSON.stringify(v20));
  assert.deepEqual(report.applied, upTo(20));
  assert.deepEqual(save.outposts, {});
  const outposts = { '12,3': { food: 400, fuel: 2.5, at: 1700000000000 } };
  assert.deepEqual(loadSave(serializeSave({ ...defaultSave(), outposts })).save.outposts, outposts);
  for (const junk of [null, [1], 'x']) assert.deepEqual(loadSave(serializeSave({ ...defaultSave(), outposts: junk })).save.outposts, {});
});

test('save v21 to v22: no travel trait counted yet; folkTraits kept for its model to check', () => {
  const { save, report } = loadSave(JSON.stringify({ ...defaultSave(), v: 21, folkTraits: undefined }));
  assert.deepEqual(report.applied, upTo(21));
  assert.equal(save.v, SAVE_VERSION);
  assert.deepEqual(save.folkTraits, {});
  const kept = loadSave(serializeSave({ ...defaultSave(), folkTraits: { f1: { counts: { Seafarer: 3 }, home: '' } } })).save;
  assert.deepEqual(kept.folkTraits, { f1: { counts: { Seafarer: 3 }, home: '' } });
  assert.deepEqual(loadSave(serializeSave({ ...defaultSave(), folkTraits: [1] })).save.folkTraits, {});
});

test('save v22 to v23: no stowaway aboard yet; events kept for its model to check', () => {
  const { save, report } = loadSave(JSON.stringify({ ...defaultSave(), v: 22, events: undefined }));
  assert.deepEqual(report.applied, upTo(22));
  assert.equal(save.v, SAVE_VERSION);
  assert.deepEqual(save.events, {});
  assert.deepEqual(loadSave(serializeSave({ ...defaultSave(), events: { stow: { name: 'Pip' } } })).save.events, { stow: { name: 'Pip' } });
  assert.deepEqual(loadSave(serializeSave({ ...defaultSave(), events: 'x' })).save.events, {});
});

test('save v23 to v24: the game clock not started yet; a reading kept, junk dropped', () => {
  const { save, report } = loadSave(JSON.stringify({ ...defaultSave(), v: 23, gameMs: undefined }));
  assert.deepEqual(report.applied, upTo(23));
  assert.equal(save.v, SAVE_VERSION);
  assert.equal(save.gameMs, 0);
  assert.equal(loadSave(serializeSave({ ...defaultSave(), gameMs: 1761600000123.6 })).save.gameMs, 1761600000123);
  for (const junk of [-5, 'x', null, Infinity]) assert.equal(loadSave(serializeSave({ ...defaultSave(), gameMs: junk })).save.gameMs, 0);
});

test('save v24 to v25: no band met yet; enc kept for its model to check', () => {
  const { save, report } = loadSave(JSON.stringify({ ...defaultSave(), v: 24, enc: undefined }));
  assert.deepEqual(report.applied, upTo(24));
  assert.equal(save.v, SAVE_VERSION);
  assert.deepEqual(save.enc, {});
  assert.deepEqual(loadSave(serializeSave({ ...defaultSave(), enc: { battered: 2 } })).save.enc, { battered: 2 });
  assert.deepEqual(loadSave(serializeSave({ ...defaultSave(), enc: [1] })).save.enc, {});
});

test('save v25 to v26: every place full (no supply drawn); supply kept for its model to check', () => {
  const { save, report } = loadSave(JSON.stringify({ ...defaultSave(), v: 25, supply: undefined }));
  assert.deepEqual(report.applied, upTo(25));
  assert.equal(save.v, SAVE_VERSION);
  assert.deepEqual(save.supply, {});
  assert.deepEqual(loadSave(serializeSave({ ...defaultSave(), supply: { '1,2': { f: 0.5, u: 1, at: 9 } } })).save.supply, { '1,2': { f: 0.5, u: 1, at: 9 } });
  assert.deepEqual(loadSave(serializeSave({ ...defaultSave(), supply: 'x' })).save.supply, {});
});

test('save v26 to v27: nothing settled yet, so spoilage starts with no back charge; spoil kept for its model to check', () => {
  const { save, report } = loadSave(JSON.stringify({ ...defaultSave(), v: 26, spoil: undefined, stores: { food: 900, fuel: 22 } }));
  assert.deepEqual(report.applied, upTo(26));
  assert.equal(save.v, SAVE_VERSION);
  assert.deepEqual(save.spoil, {});
  assert.deepEqual(save.stores, { food: 900, fuel: 22 });
  assert.deepEqual(loadSave(serializeSave({ ...defaultSave(), spoil: { at: 9, cure: 5 } })).save.spoil, { at: 9, cure: 5 });
  assert.deepEqual(loadSave(serializeSave({ ...defaultSave(), spoil: 'x' })).save.spoil, {});
});

test('save v27 to v28: no food marked Never load yet; the list kept in order, each id once, junk dropped', () => {
  const { save, report } = loadSave(JSON.stringify({ ...defaultSave(), v: 27, neverLoad: undefined, stores: { food: 900, fuel: 22 } }));
  assert.deepEqual(report.applied, upTo(27));
  assert.equal(save.v, SAVE_VERSION);
  assert.deepEqual(save.neverLoad, []);
  assert.deepEqual(save.stores, { food: 900, fuel: 22 });
  const kept = loadSave(serializeSave({ ...defaultSave(), neverLoad: ['melvorD:Shark', 'melvorD:Lobster', 'melvorD:Shark'] })).save;
  assert.deepEqual(kept.neverLoad, ['melvorD:Shark', 'melvorD:Lobster']);
  for (const junk of ['x', null, { a: 1 }]) assert.deepEqual(loadSave(serializeSave({ ...defaultSave(), neverLoad: junk })).save.neverLoad, []);
  assert.deepEqual(cleanNeverLoad(['melvorD:Shark', 5, '', 'no id', 'melvorD:Crab<b>']), ['melvorD:Shark']);
  const many = Array.from({ length: NEVER_LOAD_MAX + 5 }, (_, i) => `mod:Food_${i}`);
  assert.equal(cleanNeverLoad(many).length, NEVER_LOAD_MAX);
  assert.equal(cleanNeverLoad(many)[0], 'mod:Food_0');
  // Every food of the game and its expansions fits.
  assert.equal(cleanNeverLoad(many.slice(0, 208)).length, 208);
});

test('save v28 to v29: no home and no recent place yet; both kept through a save and checked', () => {
  const { save, report } = loadSave(JSON.stringify({ ...defaultSave(), v: 28, home: undefined, recent: undefined, neverLoad: ['melvorD:Shark'] }));
  assert.deepEqual(report.applied, upTo(28));
  assert.equal(save.v, SAVE_VERSION);
  assert.equal(save.home, null);
  assert.deepEqual(save.recent, []);
  assert.deepEqual(save.neverLoad, ['melvorD:Shark']);
  const recent = [{ name: 'Farmlands', hexes: [{ q: 3, r: 4 }], arrival: { kind: 'area', areaId: 'melvorD:Farmlands' }, pick: 'm:melvorD:Plant' }];
  const kept = loadSave(serializeSave({ ...defaultSave(), home: { q: 17, r: 9 }, recent })).save;
  assert.deepEqual(kept.home, { q: 17, r: 9 });
  assert.deepEqual(kept.recent, recent);
  for (const junk of ['x', { q: 1.5, r: 2 }, { q: 1 }, [1, 2]]) assert.equal(cleanHome(junk), null);
  assert.deepEqual(cleanHome({ q: -3, r: 0, extra: 1 }), { q: -3, r: 0 });
  assert.deepEqual(loadSave(serializeSave({ ...defaultSave(), recent: 'x' })).save.recent, []);
});

test('home port: the recent list keeps each destination once, newest first, at most RECENT_MAX, junk dropped', () => {
  const area = { id: 'melvorD:Farmlands' };
  const action = { id: 'melvorD:Normal' };
  // From the planner's live targets: the action or area as ids, the pick kept, the home never listed.
  const fromArea = recentEntry({ name: 'Farmlands', media: 'x.png', hexes: [{ q: 1, r: 2 }, { q: 1, r: 2 }, { q: 5, r: 6 }], arrival: { kind: 'area', area }, pick: 'm:melvorD:Plant' });
  assert.deepEqual(fromArea, { name: 'Farmlands', hexes: [{ q: 1, r: 2 }, { q: 5, r: 6 }], arrival: { kind: 'area', areaId: 'melvorD:Farmlands' }, pick: 'm:melvorD:Plant' });
  const fromAction = recentEntry({ name: 'Normal Tree', hexes: [{ q: 0, r: 0 }], arrival: { kind: 'action', skillId: 'melvorD:Woodcutting', action } });
  assert.deepEqual(fromAction.arrival, { kind: 'action', skillId: 'melvorD:Woodcutting', actionId: 'melvorD:Normal' });
  assert.deepEqual(recentEntry({ name: 'Hex (3, 4)', hexes: [{ q: 3, r: 2 }] }), { name: 'Hex (3, 4)', hexes: [{ q: 3, r: 2 }] });
  assert.equal(recentEntry({ name: 'Port', hexes: [{ q: 1, r: 1 }], home: true }), undefined);
  assert.equal(recentEntry({ name: '', hexes: [{ q: 1, r: 1 }] }), undefined);
  assert.equal(recentEntry({ name: 'Nowhere', hexes: [] }), undefined);
  assert.equal(recentEntry(undefined), undefined);
  // Put first; the same place again moves up instead of showing twice.
  let list = addRecent([], fromArea);
  list = addRecent(list, fromAction);
  assert.deepEqual(list.map((e) => e.name), ['Normal Tree', 'Farmlands']);
  list = addRecent(list, { ...fromArea, hexes: [{ q: 9, r: 9 }] });
  assert.deepEqual(list.map((e) => e.name), ['Farmlands', 'Normal Tree']);
  assert.deepEqual(list[0].hexes, [{ q: 9, r: 9 }], 'the newest copy is kept');
  assert.deepEqual(addRecent(list, { name: 'x', hexes: 'no' }), list, 'an unusable entry changes nothing');
  // The same place saved under another language's name is still one entry.
  const twice = addRecent([{ name: 'The Vibrant Port', hexes: [{ q: 28, r: 7 }] }], { name: 'Der lebhafte Hafen', hexes: [{ q: 28, r: 7 }] });
  assert.deepEqual(twice.map((e) => e.name), ['Der lebhafte Hafen']);
  for (let i = 0; i < RECENT_MAX + 3; i++) list = addRecent(list, { name: `Place ${i}`, hexes: [{ q: i, r: 0 }] });
  assert.equal(list.length, RECENT_MAX);
  assert.equal(list[0].name, `Place ${RECENT_MAX + 2}`);
  // Checked on load: bad hexes, arrivals and picks dropped; the hex count capped; duplicates taken out.
  const many = Array.from({ length: RECENT_HEXES + 4 }, (_, i) => ({ q: i, r: -i }));
  const clean = cleanRecent([
    { name: ' Port ', hexes: [{ q: 1, r: 1 }, { q: 'a', r: 2 }], arrival: { kind: 'area', areaId: '<b>' }, pick: 'evil' },
    { name: 'Port', hexes: [{ q: 2, r: 2 }] },
    { name: 'Big', hexes: many, arrival: { kind: 'action', skillId: 'melvorD:Fishing', actionId: 'melvorD:Shrimp' }, pick: 'go' },
    { name: 'No hexes', hexes: [] }, null, 7,
  ]);
  assert.deepEqual(clean.map((e) => e.name), ['Port', 'Big']);
  assert.deepEqual(clean[0], { name: 'Port', hexes: [{ q: 1, r: 1 }] });
  assert.equal(clean[1].hexes.length, RECENT_HEXES);
  assert.equal(clean[1].pick, 'go');
});

test('save v29 to v30: no receipt yet; receipts kept through a save', () => {
  const { save, report } = loadSave(JSON.stringify({ ...defaultSave(), v: 29, receipts: undefined, home: { q: 17, r: 9 } }));
  assert.deepEqual(report.applied, upTo(29));
  assert.equal(save.v, SAVE_VERSION);
  assert.deepEqual(save.receipts, []);
  assert.deepEqual(save.home, { q: 17, r: 9 });
  const r = { name: 'Castle of Kings', how: 'arrived', hexes: 12, ms: 3840000, at: 1762600000000, q: 20, r: 3, shut: false, ...Object.fromEntries(RECEIPT_FIELDS.map((k, i) => [k, i + 0.5])) };
  assert.deepEqual(loadSave(serializeSave({ ...defaultSave(), receipts: [r] })).save.receipts, [r]);
});

test('save v30 to v31: Near you off, no contract taken; slayer kept for its model to check', () => {
  const { save, report } = loadSave(JSON.stringify({ ...defaultSave(), v: 30, slayer: undefined }));
  assert.deepEqual(report.applied, upTo(30));
  assert.equal(save.v, SAVE_VERSION);
  assert.deepEqual(save.slayer, { near: false, taken: {} });
  const slayer = { near: true, taken: { BeginningPort: 3 } };
  assert.deepEqual(loadSave(serializeSave({ ...defaultSave(), slayer })).save.slayer, slayer);
  assert.deepEqual(loadSave(serializeSave({ ...defaultSave(), slayer: 'x' })).save.slayer, { near: false, taken: {} });
});

test('receipts: cleaned, newest first, at most RECEIPTS_MAX; cargo pay joins the voyage that ended there', () => {
  const base = { name: 'Holy Isles', how: 'stopped', hexes: 3, ms: 60000, at: 5, q: 17, r: 9 };
  const r = cleanReceipt({ ...base, gp: 12.3456, food: -4, fuel: 'x', extra: 1 });
  assert.equal(r.gp, 12.346, 'three decimals, as the stores keep fuel');
  assert.equal(r.food, 0, 'nothing under 0');
  assert.equal(r.fuel, 0);
  assert.equal(r.extra, undefined);
  for (const k of RECEIPT_FIELDS) assert.equal(typeof r[k], 'number');
  for (const junk of [null, [], 'x', { ...base, how: 'towed' }, { ...base, hexes: 0 }, { ...base, q: 1.5 }, { ...base, name: 3 }]) assert.equal(cleanReceipt(junk), undefined);
  let list = [];
  for (let i = 1; i <= RECEIPTS_MAX + 2; i++) list = addReceipt(list, { ...base, name: `V${i}` });
  assert.equal(list.length, RECEIPTS_MAX);
  assert.equal(list[0].name, `V${RECEIPTS_MAX + 2}`);
  assert.deepEqual(addReceipt(list, { how: 'nope' }), list, 'a bad receipt changes nothing');
  assert.equal(cleanReceipts([null, { ...base }, 'x']).length, 1);
  const paid = payReceipt(list, { q: 17, r: 9 }, 300, 40);
  assert.equal(paid[0].pay, 300);
  assert.equal(paid[0].xp, 40);
  assert.equal(paid[1].pay, 0, 'only the newest');
  assert.deepEqual(payReceipt(list, { q: 1, r: 1 }, 300), list, 'elsewhere: no change');
  assert.deepEqual(payReceipt([], { q: 17, r: 9 }, 300), []);
  assert.deepEqual(receiptGp({ gp: 100, toll: 20, purse: 50, loot: 30, pay: 300 }), { spent: 120, earned: 380, net: 260 });
  assert.deepEqual(receiptGp({ gp: 100 }), { spent: 100, earned: 0, net: -100 });
});

test('receipts: the hex of a name kept as its own (build .703), so it is said in the language of the day it is read', () => {
  const base = { name: 'Secret Mines', how: 'arrived', hexes: 2, ms: 1, at: 1, q: 3, r: 4 };
  assert.deepEqual(cleanReceipt({ ...base, nameAt: { q: 3, r: 4, x: 1 } }).nameAt, { q: 3, r: 4 });
  assert.equal('nameAt' in cleanReceipt(base), false, 'a receipt from before keeps its text alone');
  for (const junk of [null, 'x', [], { q: 1 }, { q: 1.5, r: 2 }, { q: '1', r: 2 }]) assert.equal('nameAt' in cleanReceipt({ ...base, nameAt: junk }), false);
  const kept = { ...cleanReceipt(base), nameAt: { q: -7, r: 12 } };
  assert.deepEqual(loadSave(serializeSave({ ...defaultSave(), receipts: [kept] })).save.receipts[0].nameAt, { q: -7, r: 12 }, 'kept through a save');
  assert.deepEqual(payReceipt([kept], { q: 3, r: 4 }, 10)[0].nameAt, { q: -7, r: 12 }, 'pay keeps it');
  assert.deepEqual(shutReceipt([kept])[0].nameAt, { q: -7, r: 12 }, 'moving on keeps it');
});

test('receipts: odd data never makes a NaN or a throw', () => {
  const base = { name: 'X', how: 'arrived', hexes: 2, ms: 1, at: 1, q: 0, r: 0 };
  const r = cleanReceipt({ ...base, gp: Infinity, food: NaN, fuel: '3', toll: -Infinity, pay: null, ms: NaN, at: -5 });
  for (const k of [...RECEIPT_FIELDS, 'ms', 'at']) assert.ok(Number.isFinite(r[k]) && r[k] >= 0, k);
  assert.equal(cleanReceipt({ ...base, hexes: 1.5 }), undefined);
  assert.equal(cleanReceipt({ ...base, name: 'x'.repeat(500) }).name.length, 200);
  assert.deepEqual(receiptGp(undefined), { spent: 0, earned: 0, net: 0 });
  assert.deepEqual(receiptGp({}), { spent: 0, earned: 0, net: 0 });
  const list = [cleanReceipt(base)];
  assert.deepEqual(payReceipt(list, undefined, 5), list);
  assert.deepEqual(payReceipt(list, null, 5), list);
  assert.deepEqual(payReceipt(list, { q: 0, r: 0 }, 0, 0), list, 'nothing paid: unchanged');
  assert.deepEqual(payReceipt(list, { q: 0, r: 0 }, NaN), list);
  assert.equal(payReceipt('junk', { q: 0, r: 0 }, 5).length, 0);
  assert.deepEqual(cleanReceipts({ length: 2 }), []);
});

test('receipts: moving on shuts the newest to pay; bands answered after their voyage join it', () => {
  const base = { name: 'Port', how: 'arrived', hexes: 3, ms: 1, at: 1, q: 4, r: 5 };
  const list = [cleanReceipt(base), cleanReceipt({ ...base, name: 'Older' })];
  assert.equal(list[0].shut, false);
  const shut = shutReceipt(list);
  assert.equal(shut[0].shut, true);
  assert.equal(shut[1].shut, false, 'only the newest');
  assert.deepEqual(payReceipt(shut, { q: 4, r: 5 }, 300), shut, 'back at the port after moving on: no pay joins');
  assert.equal(loadSave(serializeSave({ ...defaultSave(), receipts: shut })).save.receipts[0].shut, true, 'kept through a save');
  assert.deepEqual(shutReceipt([]), []);
  const added = addToReceipt(list, { toll: 1200, purse: 50, junk: 9, food: -3 });
  assert.equal(added[0].toll, 1200);
  assert.equal(added[0].purse, 50);
  assert.equal(added[0].food, 0);
  assert.equal(added[1].toll, 0);
  assert.deepEqual(addToReceipt(list, {}), list);
  assert.deepEqual(addToReceipt([], { toll: 5 }), []);
});

test('the Abyss keeps its own visited bitmap, and its coordinates keep their map through a save', async () => {
  const M = await import('../src/voyage-model.mjs');
  const old = { ...M.defaultSave(), v: 36 };
  delete old.visitedBy;
  const { save, report } = M.loadSave(JSON.stringify(old));
  assert.deepEqual(report.applied, upTo(36));
  assert.deepEqual(save.visitedBy, {});
  assert.equal(M.visitedOn(save, 'abyss'), '');
  const marked = M.withVisited(M.withVisited(save, undefined, 'AQ'), 'abyss', 'Ag');
  assert.equal(M.visitedOn(marked, undefined), 'AQ');
  assert.equal(M.visitedOn(marked, 'abyss'), 'Ag');
  assert.deepEqual(M.withVisited(marked, 'abyss', '').visitedBy, {});
  const home = { q: 3, r: 4, m: 'abyss' };
  const back = M.loadSave(M.serializeSave({ ...marked, home })).save;
  assert.ok(M.visitedOn(back, 'abyss').startsWith('Ag'));
  assert.ok(M.visitedOn(back, undefined).startsWith('AQ'));
  assert.deepEqual(back.home, home);
  assert.deepEqual(M.cleanHome({ q: 3, r: 4 }), { q: 3, r: 4 });
  assert.deepEqual(M.cleanHome({ q: 3, r: 4, m: 'elsewhere' }), { q: 3, r: 4 });
  const e = M.cleanRecentEntry({ name: 'Rift', hexes: [{ q: 1, r: 1, m: 'abyss' }, { q: 2, r: 1 }, { q: 2, r: 2, m: 'abyss' }] });
  assert.deepEqual(e.hexes, [{ q: 1, r: 1, m: 'abyss' }, { q: 2, r: 2, m: 'abyss' }]);
});

test('Ancient Relics cap raises name Voyage in each expansion\'s tables, as Woodcutting is', () => {
  assert.equal(capIncreaseModifications(), undefined);
  const aod = capIncreaseModifications({ hasAoD: true }).skillLevelCapIncreases;
  assert.deepEqual(aod.map((m) => m.id), ['melvorAoD:Pre99Dungeons', 'melvorAoD:ImpendingDarknessSet100']);
  assert.deepEqual(aod[0].randomIncreases.add, [{ skillID: 'voyage:Voyage', increase: 15, maximum: 99 }]);
  assert.deepEqual(aod[1].setIncreases.add, [{ skillID: 'voyage:Voyage', value: 100 }]);
  const all = capIncreaseModifications({ hasAoD: true, hasTotH: true, abyssal: true }).skillLevelCapIncreases;
  assert.deepEqual(all.map((m) => m.id), ['melvorAoD:Pre99Dungeons', 'melvorAoD:ImpendingDarknessSet100', 'melvorTotH:Post99Dungeons',
    'melvorTotH:ThroneOfTheHeraldSet120', 'melvorItA:TheAbyss', 'melvorItA:FinalDepthSetAbyssal60']);
  assert.deepEqual(all[2].randomIncreases.add, [{ skillID: 'voyage:Voyage', increase: 8, maximum: 120 }]);
  assert.deepEqual(all[3].setIncreases.add, [{ skillID: 'voyage:Voyage', value: 120 }]);
  assert.deepEqual(all[4].randomIncreases.add, [{ skillID: 'voyage:Voyage', increase: 15, maximum: 60 }]);
  assert.deepEqual(all[5].setIncreases.add, [{ skillID: 'voyage:Voyage', value: 60 }]);
  // Abyssal raises only with abyssal levels (the skill tree registered).
  assert.equal(capIncreaseModifications({ hasAoD: true, hasTotH: true }).skillLevelCapIncreases.length, 4);
});

test('XP factor: Fishing\'s best catch an hour over travel\'s own, never falling, capped at 120', async () => {
  const { xpFactor, levelXP, XP_CURVE_TOP, XP_CURVE_BASE, XP_CURVE_BASE_LATE, XP_CURVE_LATE_FROM } = await import('../src/voyage-model.mjs');
  // The game's table, as the game shows it.
  assert.equal(levelXP(60), 273742);
  assert.equal(levelXP(99), 13034431);
  assert.equal(levelXP(120), 104273167);
  // Shrimp at level 1 (3,000 an hour), Raw Whale from 95, the late base from 100.
  assert.equal(xpFactor(1), Math.round((3000 / XP_CURVE_BASE) * 10) / 10);
  assert.equal(xpFactor(99), Math.round(118286 / XP_CURVE_BASE));
  assert.equal(xpFactor(XP_CURVE_LATE_FROM), Math.round(150218 / XP_CURVE_BASE_LATE));
  let prev = 0;
  for (let L = 1; L <= XP_CURVE_TOP; L++) {
    const f = xpFactor(L);
    assert.ok(f >= prev && f > 1, `level ${L}: ${f} after ${prev}`);
    prev = f;
  }
  assert.equal(xpFactor(150), xpFactor(XP_CURVE_TOP));
  assert.equal(xpFactor(NaN), xpFactor(1));
  assert.equal(xpFactor(undefined), xpFactor(1));
  assert.equal(xpFactor(0), xpFactor(1));
  // One decimal under 10, whole above.
  assert.equal(xpFactor(5), Math.round(xpFactor(5) * 10) / 10);
  assert.ok(Number.isInteger(xpFactor(99)));
});

test('part of a point of hull wear is kept through a save; junk is not', () => {
  const ship = (worn) => loadSave(serializeSave({ ...defaultSave(), ship: { hull: 'brig', q: 1, r: 1, cond: 78, hold: [], worn } })).save.ship.worn;
  assert.deepEqual([ship(0.5), ship(0), ship(1.5), ship('x'), ship(undefined)], [0.5, undefined, undefined, undefined, undefined]);
});

test('a delivery on the Abyss after the voyage: its abyssal XP joins the receipt on its own row', () => {
  const list = addReceipt([], { name: 'x', how: 'arrived', hexes: 3, ms: 5, at: 1, q: 0, r: 0, xp: 10, ax: 7 });
  const r = payReceipt(list, { q: 0, r: 0 }, 0, 0, 40)[0];
  assert.deepEqual([r.xp, r.ax, r.pay], [10, 47, 0]);
});
