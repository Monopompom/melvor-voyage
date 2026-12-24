import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as S from '../src/ship-model.mjs';
import {
  HULLS, PLANNED_HULLS, DINGHY_BUILD, ISLANDS, canStep, isFreeStep, shipAfterPath, launchSpot, dockSpot, freeBoatSpot, isAboard, seaIndex, isSea, beyondReach, isPlace,
  canHop, shipAfterHops, laneTier, hexDist, condOf, repairPlan, canRepair, pitchChance, REPAIR,
  holdSlots, atShip, stow, takeOut, UPGRADES, upgradeFor, upgradeBlocker, HOLD_SLOTS, BIG_SHIPS, shipBill, dinghyBuild, OLD_HAT,
  CAREEN_STEP_MS, careenOf, careenLeft, careenDone, cleanCareen, WORN_COND, WORN_TIME, wornTime,
} from '../src/ship-model.mjs';
import { HULL_IDS, loadSave, serializeSave, defaultSave, xpForSteps, SAVE_VERSION } from '../src/voyage-model.mjs';
import { createTerrain, hexDistance, NEIGHBOURS } from '../src/terrain.mjs';

const land = (q, r) => ({ q, r, t: 'grasslands' });
const sea = (q, r, shore) => ({ q, r, t: 'water', shore });
const dinghy = (q, r) => ({ hull: 'dinghy', q, r });

test('hull ids in the save model match the hull table', () => {
  assert.deepEqual(HULL_IDS, Object.keys(HULLS));
  assert.equal(HULLS.dinghy.reach, 2);
  assert.ok(DINGHY_BUILD.gp > 0 && DINGHY_BUILD.items.length > 0);
});

test('the longboat (build .142): the dinghy\'s upgrade, at Voyage 30, at a port with the dinghy at the quay', () => {
  assert.equal(HULLS.longboat.reach, 4);
  assert.equal(HULLS.longboat.tier, 2);
  assert.equal(PLANNED_HULLS.longboat, undefined, 'built now, not planned');
  assert.equal(HOLD_SLOTS.longboat, 12);
  assert.equal(upgradeFor(dinghy(0, 0))?.[0], 'longboat');
  assert.equal(upgradeFor({ hull: 'longboat', q: 0, r: 0 }), undefined, 'the brig is a second vessel, not an upgrade');
  assert.equal(upgradeFor(null), undefined);
  for (const [id, u] of Object.entries(UPGRADES)) assert.ok(HULLS[u.from] && HULLS[id] && HULLS[id].tier === HULLS[u.from].tier + 1, id);
  const u = UPGRADES.longboat;
  assert.equal(u.level, 30);
  const ok = { level: 30, atPort: true, playerRec: land(0, 0), owned: true };
  assert.equal(upgradeBlocker(dinghy(1, 0), u, ok), undefined);
  assert.equal(upgradeBlocker(dinghy(0, 0), u, ok), undefined, 'aboard at the quay');
  assert.equal(upgradeBlocker(dinghy(1, 0), u, { ...ok, level: 29 }), 'level');
  assert.equal(upgradeBlocker(dinghy(1, 0), u, { ...ok, atPort: false }), 'port');
  assert.equal(upgradeBlocker(dinghy(2, 0), u, ok), 'quay');
  assert.equal(upgradeBlocker(dinghy(1, 0), u, { ...ok, playerRec: undefined }), 'quay');
  assert.equal(upgradeBlocker(dinghy(1, 0), u, { ...ok, owned: false }), 'cost');
});

test('the galleon (build .152): the brig\'s upgrade, at Voyage 70 (60 before build .837), at a port with the brig at the quay', () => {
  const brig = (q, r) => ({ hull: 'brig', q, r });
  assert.equal(HULLS.galleon.tier, 4);
  assert.equal(HULLS.galleon.reach, Infinity);
  assert.equal(PLANNED_HULLS.galleon, undefined, 'built now, not planned');
  assert.equal(HOLD_SLOTS.galleon, 24);
  assert.equal(holdSlots(brig(0, 0), 60) + 6, holdSlots({ hull: 'galleon', q: 0, r: 0 }, 60), 'one row of six more than the brig');
  assert.equal(upgradeFor(brig(0, 0))?.[0], 'galleon');
  assert.equal(upgradeFor({ hull: 'galleon', q: 0, r: 0 })?.[0], 'clipper', 'the clipper after her (Throne of the Herald)');
  const u = UPGRADES.galleon;
  assert.equal(u.level, 70);
  assert.ok(u.gp > 150000 && u.items.length === 4, 'dearer than the brig');
  const bones = (items) => items.find((x) => x.id === 'melvorD:Big_Bones')?.quantity;
  assert.deepEqual([UPGRADES.longboat, BIG_SHIPS.brig, u].map((x) => bones(x.items)), [50, 250, 550], 'Big Bones grow with the hull (build .177)');
  const ok = { level: 70, atPort: true, playerRec: land(0, 0), owned: true };
  assert.equal(upgradeBlocker(brig(1, 0), u, ok), undefined, 'the brig at the quay beside you');
  assert.equal(upgradeBlocker(brig(0, 0), u, ok), undefined, 'aboard at the quay');
  assert.equal(upgradeBlocker(brig(1, 0), u, { ...ok, level: 69 }), 'level');
  assert.equal(upgradeBlocker(brig(1, 0), u, { ...ok, atPort: false }), 'port');
  assert.equal(upgradeBlocker(brig(2, 0), u, ok), 'quay');
  assert.equal(upgradeBlocker(brig(1, 0), u, { ...ok, owned: false }), 'cost');
});

test('the clipper (build .837): the galleon\'s upgrade at Voyage 105, Throne of the Herald only, the last hull', () => {
  const galleon = (q, r) => ({ hull: 'galleon', q, r });
  assert.equal(HULLS.clipper.tier, 5);
  assert.equal(HULLS.clipper.reach, Infinity);
  assert.equal(HULLS.clipper.toth, true);
  assert.deepEqual(S.TOTH_HULLS, ['clipper']);
  assert.equal(HOLD_SLOTS.clipper, 30);
  assert.equal(upgradeFor({ hull: 'clipper', q: 0, r: 0 }), undefined, 'the last hull');
  const u = UPGRADES.clipper;
  assert.equal(u.from, 'galleon');
  assert.equal(u.level, 105);
  assert.ok(u.gp > UPGRADES.galleon.gp, 'dearer than the galleon');
  assert.ok(u.items.some((x) => x.id.startsWith('melvorTotH:')), 'Throne of the Herald materials');
  const ok = { level: 105, atPort: true, playerRec: land(0, 0), owned: true };
  assert.equal(upgradeBlocker(galleon(1, 0), u, ok), undefined);
  assert.equal(upgradeBlocker(galleon(1, 0), u, { ...ok, level: 104 }), 'level');
  assert.deepEqual(shipBill(true, false).map((b) => b.id), ['dinghy', 'longboat', 'brig', 'galleon'], 'no clipper without the expansion');
});

test('a saved galleon loads as one, the boat aboard kept', () => {
  const { save } = loadSave(JSON.stringify({ ...defaultSave(), boat: { hull: 'dinghy', q: 3, r: -2, cond: 80, aboard: true }, ship: { hull: 'galleon', q: 3, r: -2, cond: 90, hold: [{ id: 'melvorD:Potatoes', qty: 4 }] } }));
  assert.equal(save.ship.hull, 'galleon');
  assert.deepEqual(save.ship.hold, [{ id: 'melvorD:Potatoes', qty: 4 }]);
  assert.equal(save.boat.aboard, true);
});

test('a saved longboat loads as one', () => {
  const { save } = loadSave(JSON.stringify({ ...defaultSave(), boat: { hull: 'longboat', q: 3, r: -2, cond: 80 } }));
  assert.deepEqual(save.boat, { hull: 'longboat', q: 3, r: -2, cond: 80, hold: [], fit: [null, null, null], aboard: false });
  assert.equal(holdSlots(save.boat, 1), 12);
});

test('off the ship, land only: the one sea hex you may enter from land is the ship\'s', () => {
  assert.equal(canStep(land(0, 0), land(1, 0), null), true);
  assert.equal(canStep(land(0, 0), sea(1, 0, 1), null), false);
  assert.equal(canStep(land(0, 0), sea(1, 0, 1), dinghy(5, 5)), false);
  assert.equal(canStep(land(0, 0), sea(1, 0, 1), dinghy(1, 0)), true);
});

test('aboard: sail within reach, land on any coast, the homeward rule beyond reach', () => {
  const ship = dinghy(1, 0);
  assert.equal(canStep(sea(1, 0, 1), sea(2, 0, 2), ship), true);
  assert.equal(canStep(sea(2, 0, 2), sea(3, 0, 3), ship), false, 'reach is 2');
  assert.equal(canStep(sea(1, 0, 1), land(0, 0), ship), true);
  // out of reach (an old save): only moves that never take it farther from land
  assert.equal(canStep(sea(9, 0, 5), sea(8, 0, 4), ship), true);
  assert.equal(canStep(sea(9, 0, 5), sea(9, 1, 5), ship), true);
  assert.equal(canStep(sea(9, 0, 5), sea(10, 0, 6), ship), false);
  // on the sea with no ship: only closer to land
  assert.equal(canStep(sea(9, 0, 5), sea(9, 1, 5), null), false);
  assert.equal(canStep(sea(9, 0, 5), sea(8, 0, 4), null), true);
});

test('homeward moves never end on a place; within reach they may (3b check)', () => {
  const ship = dinghy(9, 0);
  const wreck = { ...sea(9, 1, 5), poi: 'IllFatedVessel', dungeon: 'DeepSeaShip' };
  assert.equal(isPlace(wreck), true);
  assert.equal(isPlace(sea(9, 1, 5)), false);
  assert.equal(canStep(sea(9, 0, 5), wreck, ship), false, 'sideways onto a place beyond reach');
  assert.equal(canStep(sea(9, 0, 6), { ...wreck, shore: 5 }, ship), false, 'closer, but still a place beyond reach');
  assert.equal(canStep(sea(1, 0, 1), { ...sea(2, 0, 2), poi: 'NewHorizon' }, ship), true, 'a place within reach');
});

test('nothing sails into cloud; under cloud only closer to a coast (3b check)', () => {
  const ship = dinghy(9, 0);
  const cloud = (q, r, shore) => ({ ...sea(q, r, shore), cloud: true });
  assert.equal(canStep(sea(1, 0, 1), cloud(2, 0, 2), ship), false);
  assert.equal(canStep(sea(9, 0, 5), cloud(9, 1, 5), ship), false, 'not even sideways beyond reach');
  assert.equal(canStep(cloud(9, 0, 5), cloud(9, 1, 5), ship), false, 'sideways inside the cloud');
  assert.equal(canStep(cloud(9, 0, 5), cloud(8, 0, 4), ship), true);
  assert.equal(canStep(cloud(9, 0, 3), sea(8, 0, 2), ship), true, 'out of the cloud');
  assert.equal(canStep(cloud(9, 0, 1), sea(8, 0, 1), ship), false, 'out, but not closer');
  assert.equal(beyondReach(cloud(9, 0, 1), ship), true, 'under cloud the moves are free');
});

test('the sailing ships sail under cloud within their reach; the small boats never do (user decision, 16 Oct 2026)', () => {
  const cloud = (q, r, shore) => ({ ...sea(q, r, shore), cloud: true });
  const brig = { hull: 'brig', q: 9, r: 0 };
  const galleon = { hull: 'galleon', q: 9, r: 0 };
  const longboat = { hull: 'longboat', q: 9, r: 0 };
  assert.equal(HULLS.brig.reach, 5);
  assert.equal(canStep(sea(1, 0, 3), cloud(2, 0, 4), longboat), false);
  assert.equal(canStep(sea(1, 0, 3), cloud(2, 0, 4), brig), true);
  assert.equal(canStep(cloud(1, 0, 4), cloud(2, 0, 5), brig), true, 'deeper, still within reach');
  assert.equal(canStep(cloud(1, 0, 5), { ...cloud(2, 0, 6), poi: 'SwirlingAbyss' }, brig), false, 'a place beyond reach waits');
  assert.equal(canStep(cloud(1, 0, 5), { ...cloud(2, 0, 6), poi: 'SwirlingAbyss' }, galleon), true);
  assert.equal(beyondReach(cloud(1, 0, 4), brig), false, 'under cloud within reach is sailing, with XP');
  assert.equal(beyondReach(cloud(1, 0, 4), dinghy(1, 0)), true);
});

test('free steps: beyond the reach and without a ship', () => {
  assert.equal(isFreeStep(sea(0, 0, 2), dinghy(0, 0)), false);
  assert.equal(isFreeStep(sea(0, 0, 3), dinghy(0, 0)), true);
  assert.equal(isFreeStep(sea(0, 0, 1), null), true);
  assert.equal(isFreeStep(land(0, 0), null), false);
  assert.deepEqual(xpForSteps([{ water: true, free: true }, { water: true }]).water, 1);
});

test('the ship follows you across the sea and waits where you step ashore', () => {
  const ship = dinghy(1, 0);
  // board from land, sail two hexes, land
  const path = [land(0, 0), sea(1, 0, 1), sea(2, 0, 2), sea(3, 0, 1), land(4, 0)];
  assert.deepEqual(shipAfterPath(path, ship), dinghy(3, 0));
  assert.equal(isAboard(land(4, 0), shipAfterPath(path, ship)), false);
  // end on the water: still aboard
  assert.deepEqual(shipAfterPath(path.slice(0, 3), ship), dinghy(2, 0));
  assert.equal(isAboard(sea(2, 0, 2), dinghy(2, 0)), true);
  // a walk on land leaves it alone (same object)
  assert.equal(shipAfterPath([land(0, 0), land(0, 1)], ship), ship);
  // rules off: crossing the sea elsewhere does not move it
  assert.equal(shipAfterPath([land(0, 0), sea(0, 1, 1), land(0, 2)], ship), ship);
  assert.equal(shipAfterPath(path, null), null);
});

test('a dinghy is launched next to the coast you stand on', () => {
  assert.deepEqual(launchSpot(land(0, 0), [land(1, 0), { ...sea(0, 1, 1), t: 'shoal' }, sea(1, -1, 1)]), sea(1, -1, 1));
  assert.deepEqual(launchSpot(land(0, 0), [land(1, 0), { ...sea(0, 1, 1), t: 'shoal' }]).t, 'shoal');
  assert.equal(launchSpot(land(0, 0), [land(1, 0)]), undefined);
  assert.equal(launchSpot(sea(0, 0, 1), [land(1, 0)]), undefined);
});

test('a hop docks on the port hex for a port on the water, next to it for a port on land', () => {
  const port = { ...sea(0, 0, 1), f: ['port'] };
  assert.deepEqual(dockSpot(port, [land(1, 0)]), { q: 0, r: 0 });
  assert.equal(dockSpot({ ...port, cloud: true }, [sea(1, 0, 1)]), undefined);
  assert.deepEqual(dockSpot({ ...land(0, 0), f: ['port'] }, [land(1, 0), sea(0, 1, 1)]), sea(0, 1, 1));
  assert.equal(dockSpot({ ...land(0, 0), f: ['port'] }, [land(1, 0)]), undefined);
});

test('every port on the real map has a dock (piers too, but Moonlit Pier is inland on a river)', async () => {
  const terrain = await loadTerrain();
  const ports = [...terrain.all()].filter((r) => r.f?.includes('port') && r.poi !== 'MoonlitPier');
  assert.ok(ports.length >= 12);
  for (const p of ports) assert.ok(dockSpot(p, terrain.neighbours(p.q, p.r)) !== undefined, `port at ${p.q},${p.r}`);
});

test('free dinghy: under a player on the water, next to their island away from the start, none at home', async () => {
  const table = JSON.parse(await readFile(new URL('../data/hex_terrain.json', import.meta.url), 'utf8'));
  const terrain = createTerrain(table);
  const all = [...terrain.all()];
  const start = all.find((h) => h.t === 'grasslands' && terrain.landmass(h.q, h.r) !== undefined);
  const home = terrain.landmass(start.q, start.r);
  const water = all.find((h) => h.t === 'water' && h.shore === 3);
  assert.deepEqual(freeBoatSpot(water, start, terrain, hexDistance), { q: water.q, r: water.r });
  assert.equal(freeBoatSpot(start, start, terrain, hexDistance), undefined);
  const island = all.find((h) => h.t !== 'water' && h.t !== 'shoal' && h.cloud !== true && terrain.landmass(h.q, h.r) !== undefined && terrain.landmass(h.q, h.r) !== home);
  const spot = freeBoatSpot(island, start, terrain, hexDistance);
  assert.ok(spot !== undefined);
  const rec = terrain.get(spot.q, spot.r);
  assert.equal(rec.shore, 1);
  assert.ok(terrain.neighbours(spot.q, spot.r).some((n) => terrain.landmass(n.q, n.r) === terrain.landmass(island.q, island.r)));
});

test('every water and shoal hex has a shore distance; land has none', async () => {
  const table = JSON.parse(await readFile(new URL('../data/hex_terrain.json', import.meta.url), 'utf8'));
  for (const h of table.hexes) {
    if (h.t === 'water' || h.t === 'shoal') assert.ok(Number.isInteger(h.shore) && h.shore >= 1, `${h.q},${h.r}`);
    else assert.equal(h.shore, undefined, `${h.q},${h.r}`);
  }
  assert.equal(table.hexes.filter((h) => h.shore !== undefined && h.shore <= 2).length, 352);
});

test('save v1 migrates up with no ship; a ship round-trips; a bad ship is dropped', () => {
  const { save, report } = loadSave(JSON.stringify({ v: 1, landHexes: 4, waterHexes: 0, backfilled: true }));
  assert.deepEqual(report.applied, Array.from({ length: SAVE_VERSION - 1 }, (_, i) => i + 1));
  // An old character has long since started, and has opened its journal.
  assert.deepEqual(save, { ...defaultSave(), landHexes: 4, backfilled: true, start: 'game', journal: { ...defaultSave().journal, opened: true } });
  const withShip = { ...defaultSave(), boat: { ...dinghy(3, 7), cond: 64, hold: [], fit: ['stove', null], aboard: false }, ship: { hull: 'brig', q: 9, r: 1, cond: 70, hold: [], fit: [null, 'copper', null] }, shipChecked: true };
  assert.deepEqual(loadSave(serializeSave(withShip)).save, withShip);
  assert.equal(loadSave(JSON.stringify({ ...withShip, boat: { hull: 'raft', q: 1, r: 1 } })).save.boat, null);
  assert.equal(loadSave(JSON.stringify({ ...withShip, boat: { hull: 'dinghy', q: 1.5, r: 1 } })).save.boat, null);
});

const loadTerrain = async () => createTerrain(JSON.parse(await readFile(new URL('../data/hex_terrain.json', import.meta.url), 'utf8')));

test('island tiers: a small hull can\'t land on a bigger hull\'s island, but may leave it and walk on it', () => {
  const geo = { islandTier: (rec) => (rec.q === 9 ? 2 : 1), home: (rec) => rec.shore ?? 0 };
  const ship = dinghy(8, 0);
  assert.equal(canStep(sea(8, 0, 1), land(9, 0), ship, geo), false);
  assert.equal(canStep(sea(8, 0, 1), land(7, 0), ship, geo), true);
  assert.equal(canStep(land(9, 0), land(9, 1), ship, geo), true);
  assert.equal(canStep(sea(8, 0, 1), land(9, 0), null, geo), true, 'swimming home lands anywhere');
});

test('every island anchor is on its own landmass, off the mainland', async () => {
  const terrain = await loadTerrain();
  const lms = ISLANDS.map((i) => { const rec = terrain.poi(i.anchor); assert.ok(rec, i.anchor); return terrain.landmass(rec.q, rec.r); });
  assert.equal(new Set(lms).size, ISLANDS.length);
  const start = terrain.get(15, 9);
  assert.ok(!lms.includes(terrain.landmass(start.q, start.r)));
  const idx = seaIndex(terrain);
  assert.equal(idx.islandTier(terrain.poi('OminousPort')), 3);
  assert.equal(idx.islandTier(start), 1);
  assert.equal(idx.islandOf(start), undefined);
});

test('laneTier (phase 4 wrap-up): the smallest hull for a cargo lane on the real map', async () => {
  const { laneDistances } = await import('../src/cargo-model.mjs');
  const table = JSON.parse(await readFile(new URL('../data/hex_terrain.json', import.meta.url), 'utf8'));
  const terrain = createTerrain(table);
  const idx = seaIndex(terrain);
  const tier = (a, b) => laneTier(terrain.poi(a), terrain.poi(b), terrain, idx);
  assert.equal(tier('BeginningPort', 'FrostDriftPort'), 1);
  assert.equal(tier('BeginningPort', 'OminousPort'), 3, 'the Ominous Isle wants a brig');
  assert.equal(tier('OminousPort', 'BeginningPort'), 3, 'and its waters too');
  assert.equal(tier('BustlingPort', 'FakePort'), 2, 'the Cursed Isle wants a longboat');
  for (const [a, to] of Object.entries(laneDistances(table.hexes))) for (const b of Object.keys(to)) assert.ok(tier(a, b) !== undefined, `${a} -> ${b}`);
  assert.equal(laneTier(undefined, terrain.poi('BeginningPort'), terrain, idx), undefined);
});

/** Hexes a dinghy launched at `from` can reach (clouds excluded, like the game's unsurveyable corners). */
const sailFrom = (terrain, idx, from) => {
  const ship = { hull: 'dinghy', q: from.q, r: from.r };
  const seen = new Set([from]);
  const queue = [from];
  while (queue.length > 0) {
    const cur = queue.shift();
    for (const [dq, dr] of NEIGHBOURS) {
      const n = terrain.get(cur.q + dq, cur.r + dr);
      if (n === undefined || n.cloud === true || seen.has(n) || !canStep(cur, n, ship, idx)) continue;
      seen.add(n);
      if (isSea(n)) queue.push(n); // stepping ashore ends this crossing
    }
  }
  return seen;
};

test('dinghy on the real map: lands on tier 1 islands, never on the Cursed or Ominous Isle, reaches Deep Sea Ship', async () => {
  const terrain = await loadTerrain();
  const idx = seaIndex(terrain);
  const start = terrain.get(15, 9);
  const launch = launchSpot(start, terrain.neighbours(start.q, start.r));
  // island hopping: sail from every coast reached so far
  const landed = new Set();
  let frontier = [launch];
  const done = new Set();
  while (frontier.length > 0) {
    const next = [];
    for (const from of frontier) {
      for (const h of sailFrom(terrain, idx, from)) {
        if (isSea(h)) continue;
        const name = idx.islandOf(h)?.id ?? 'mainland';
        if (!landed.has(name)) landed.add(name);
        for (const n of terrain.neighbours(h.q, h.r)) if (isSea(n) && n.cloud !== true && !done.has(n)) { done.add(n); next.push(n); }
      }
    }
    frontier = next;
  }
  assert.deepEqual([...landed].sort(), ['frost', 'golden', 'mainland', 'western']);
  // Deep Sea Ship (3 hexes out) is fought from the next hex, which a dinghy reaches
  const dss = terrain.dungeon('DeepSeaShip') ?? [...terrain.all()].find((h) => h.dungeon === 'DeepSeaShip');
  assert.ok(dss !== undefined && dss.shore === 3);
  assert.ok(terrain.neighbours(dss.q, dss.r).some((n) => isSea(n) && idx.home(n, 1) <= HULLS.dinghy.reach));
});

test('no trap: from every sea hex a dinghy can reach a shore it may land on', async () => {
  const terrain = await loadTerrain();
  const idx = seaIndex(terrain);
  const stuck = [];
  for (const h of terrain.all()) {
    if (!isSea(h) || h.cloud === true) continue;
    const reached = sailFrom(terrain, idx, h);
    if (![...reached].some((r) => !isSea(r))) stuck.push(`${h.q},${h.r} shore ${h.shore}`);
  }
  assert.deepEqual(stuck, []);
});

test('no trap under cloud: from every cloud sea hex a dinghy gets out, and no open sea hex leads in', async () => {
  const terrain = await loadTerrain();
  const idx = seaIndex(terrain);
  const stuck = [];
  const leadsIn = [];
  for (const h of terrain.all()) {
    if (!isSea(h)) continue;
    const ship = dinghy(h.q, h.r);
    const steps = terrain.neighbours(h.q, h.r).filter((n) => canStep(h, n, ship, idx));
    if (h.cloud !== true) {
      if (steps.some((n) => n.cloud === true)) leadsIn.push(`${h.q},${h.r}`);
      continue;
    }
    assert.ok(Number.isFinite(idx.home(h, 1)), `${h.q},${h.r} has a way home`);
    // follow any allowed step: each is strictly closer, so this ends out of the cloud
    let cur = h;
    for (let i = 0; i < 50 && cur.cloud === true && isSea(cur); i++) {
      const next = terrain.neighbours(cur.q, cur.r).find((n) => canStep(cur, n, dinghy(cur.q, cur.r), idx));
      if (next === undefined) break;
      cur = next;
    }
    if (cur.cloud === true) stuck.push(`${h.q},${h.r}`);
  }
  assert.deepEqual(stuck, []);
  assert.deepEqual(leadsIn, []);
});

test('the places under cloud: none for the boats; the brig fights at Into the Mist and the Abyss; the galleon reaches all', async () => {
  const terrain = await loadTerrain();
  const idx = seaIndex(terrain);
  const places = [...terrain.all()].filter((r) => r.cloud === true && isPlace(r) && terrain.neighbours(r.q, r.r).every((n) => n === undefined || n.cloud === true));
  const name = (r) => r.dungeon ?? r.area ?? r.poi;
  const sail = (hull) => {
    const ship = { hull, q: 0, r: 0 }; // sea to sea, where the ship is doesn't matter
    const start = [...terrain.all()].filter((r) => isSea(r) && r.cloud !== true && idx.home(r, PLANNED_HULLS[hull]?.tier ?? HULLS[hull].tier) <= 1);
    const seen = new Set(start);
    const queue = [...start];
    while (queue.length > 0) {
      const cur = queue.shift();
      for (const n of terrain.neighbours(cur.q, cur.r)) {
        if (n === undefined || !isSea(n) || seen.has(n) || !canStep(cur, n, ship, idx)) continue;
        seen.add(n);
        queue.push(n);
      }
    }
    const on = places.filter((p) => seen.has(p)).map(name).sort();
    const fights = places.filter((p) => seen.has(p) || terrain.neighbours(p.q, p.r).some((n) => seen.has(n))).map(name).sort();
    return { on, fights };
  };
  assert.equal(places.length, 6, places.map(name).join(', '));
  assert.deepEqual(sail('dinghy'), { on: [], fights: [] });
  assert.deepEqual(sail('longboat'), { on: [], fights: [] });
  const brig = sail('brig');
  assert.ok(brig.fights.includes('IntoTheAbyss') && brig.fights.includes('IntoTheMist'), brig.fights.join(', '));
  assert.ok(!brig.on.includes('IntoTheAbyss'), 'the Abyss hex itself is 6 out');
  assert.deepEqual(sail('galleon').on, places.map(name).sort());
});

test('no sea hex lets a dinghy onto the Deep Sea Ship\'s hex (3b check)', async () => {
  const terrain = await loadTerrain();
  const idx = seaIndex(terrain);
  const dss = [...terrain.all()].find((h) => h.dungeon === 'DeepSeaShip');
  for (const n of terrain.neighbours(dss.q, dss.r)) {
    if (isSea(n)) assert.equal(canStep(n, dss, dinghy(n.q, n.r), idx), false, `from ${n.q},${n.r}`);
  }
});

test('water bodies: the lake at display (16, 29) is not the sea the start launches into (3b check)', async () => {
  const terrain = await loadTerrain();
  const idx = seaIndex(terrain);
  const start = terrain.get(15, 9);
  const launch = launchSpot(start, terrain.neighbours(start.q, start.r));
  const lake = terrain.get(16, 21); // display (16, 29)
  assert.ok(isSea(lake) && lake.cloud !== true);
  assert.notEqual(idx.waterBody(lake), idx.waterBody(launch));
  assert.equal(idx.waterBody(terrain.poi('IllFatedVessel')), idx.waterBody(launch));
  assert.equal(idx.waterBody(start), undefined);
});

test('the corner pocket (0,9): 2 hexes from land behind cloud, so a dinghy there is beyond reach and heads out', async () => {
  const terrain = await loadTerrain();
  const idx = seaIndex(terrain);
  const pocket = terrain.get(0, 9);
  assert.equal(pocket.shore, 2);
  const ship = dinghy(0, 9);
  assert.ok(idx.home(pocket, 1) > HULLS.dinghy.reach);
  assert.equal(beyondReach(pocket, ship, idx), true);
  assert.equal(canStep(pocket, terrain.get(0, 8), ship, idx), true);
  assert.equal(isFreeStep(terrain.get(0, 8), ship, idx), true);
});

test('next to a higher-tier island counts as beyond a dinghy\'s reach unless a landable coast is near', async () => {
  const terrain = await loadTerrain();
  const idx = seaIndex(terrain);
  const port = terrain.poi('OminousPort');
  const off = terrain.neighbours(port.q, port.r).filter(isSea);
  assert.ok(off.length > 0);
  for (const h of off) assert.ok(idx.home(h, 3) === 1 && idx.home(h, 1) >= 1);
  // the brig may land at Ominous Port: its distance is 1 there
  assert.ok(off.some((h) => idx.home(h, 1) > idx.home(h, 3)));
});

test('fast travel is sailing: the ship must wait at the departure quay, may land there, and docks at the other end', () => {
  const portA = { ...land(0, 0), f: ['port'] };
  const portB = { ...land(10, 0), f: ['port'] };
  const dock = sea(11, 0, 1);
  assert.equal(hexDist(portA, portB), 10);
  assert.equal(canHop(portA, portB, dinghy(1, 0), dock), true);
  assert.equal(canHop(portA, portB, dinghy(3, 0), dock), false); // the ship is elsewhere
  assert.equal(canHop(portA, portB, null, dock), false);
  assert.equal(canHop(portA, portB, dinghy(1, 0), undefined), false); // nowhere to dock
  assert.equal(canHop(portA, portB, dinghy(1, 0), dock, { islandTier: () => 3, home: () => 0 }), false); // a brig's island
  // walk to the port, hop, walk on: the ship docks next to B and stays there
  const path = [land(-1, 0), portA, { ...portB, hop: true }, land(10, 1)];
  assert.deepEqual(shipAfterHops(path, dinghy(1, 0), () => dock), dinghy(11, 0));
  // the ship was not at A: it stays where it was
  const left = dinghy(5, 5);
  assert.equal(shipAfterHops(path, left, () => dock), left);
  assert.equal(shipAfterHops([land(0, 1), land(0, 2)], left, () => dock), left);
});

test('the rules off: a hop takes the vessels at the quay to the other port, the boat on the big ship\'s deck when both go', () => {
  const portA = { ...land(0, 0), f: ['port'] };
  const portB = { ...land(10, 0), f: ['port'] };
  const dock = sea(11, 0, 1);
  const brig = (q, r) => ({ hull: 'brig', q, r });
  const hop = [portA, { ...portB, hop: true }];
  // the boat alone at the quay: it docks beside the pier you reach
  assert.deepEqual(S.vesselsAfterLooseMove(hop, dinghy(1, 0), null, () => dock), { boat: dinghy(11, 0), ship: null });
  // both at the quay: the brig docks, the dinghy rides on her deck
  const both = S.vesselsAfterLooseMove(hop, dinghy(0, 1), brig(1, 0), () => dock);
  assert.deepEqual(both.ship, brig(11, 0));
  assert.deepEqual(both.boat, { ...dinghy(11, 0), aboard: true });
  // the boat already aboard goes with the brig and stays aboard
  const aboard = { ...dinghy(1, 0), aboard: true };
  assert.equal(S.vesselsAfterLooseMove(hop, aboard, brig(1, 0), () => dock).boat, aboard);
  // a vessel away from the port left stays where it was (the same object)
  const far = dinghy(5, 5);
  const out = S.vesselsAfterLooseMove(hop, far, null, () => dock);
  assert.equal(out.boat, far);
  // the brig goes, the boat away from the quay stays; the boat lying on the brig's new dock goes aboard
  const onDock = S.vesselsAfterLooseMove(hop, dinghy(11, 0), brig(1, 0), () => dock);
  assert.deepEqual(onDock.boat, { ...dinghy(11, 0), aboard: true });
  // nowhere to dock (no sea beside the port): nothing moves
  const stay = dinghy(1, 0);
  assert.equal(S.vesselsAfterLooseMove(hop, stay, null, () => undefined).boat, stay);
  // a port on the water is its own quay: the boat ties up on the port hex, under you
  const water = { ...sea(20, 0, 1), f: ['port'] };
  assert.deepEqual(S.vesselsAfterLooseMove([portA, { ...water, hop: true }], dinghy(1, 0), null, (rec) => S.dockSpot(rec, [])).boat, dinghy(20, 0));
  // no hop: a crossing boarded on the way, as before
  const walk = [land(0, 0), sea(1, 0, 1), sea(2, 0, 1)];
  assert.deepEqual(S.vesselsAfterLooseMove(walk, dinghy(1, 0), null, () => dock).boat, dinghy(2, 0));
  assert.deepEqual(S.vesselsAfterLooseMove([], null, null, () => dock), { boat: null, ship: null });
});

test('a port is iced in when the ice lies beside it and no open sea does', () => {
  const pier = { ...land(9, 21), t: 'snowlands', f: ['snow', 'port'] };
  const ice = (q, r) => ({ q, r, t: 'snowlands', ice: true });
  assert.equal(S.frozenQuay(pier, [ice(10, 21), land(10, 20), ice(9, 20)]), true);
  assert.equal(S.frozenQuay(pier, [ice(10, 21), sea(9, 20, 1)]), false, 'open water beside it: a vessel docks there');
  assert.equal(S.frozenQuay(pier, [land(10, 20), sea(9, 20, 1)]), false);
  assert.equal(S.frozenQuay(pier, [land(10, 20)]), false, 'a port with no sea at all is not iced in');
  assert.equal(S.frozenQuay({ ...pier, ice: true }, []), true);
  assert.equal(S.frozenQuay(undefined, []), false);
});

test('hull condition: a ship without one is sound; repairs go in 10% steps of 5 logs and 1 Pitch', () => {
  assert.equal(condOf(dinghy(1, 1)), 100);
  assert.equal(condOf({ ...dinghy(1, 1), cond: 42 }), 42);
  assert.equal(condOf(null), 100);
  assert.deepEqual(repairPlan(100, 999, 999), { steps: 0, want: 0, to: 100, logs: 0, pitch: 0, full: { logs: 0, pitch: 0 } });
  assert.deepEqual(repairPlan(0, 999, 999), { steps: 10, want: 10, to: 100, logs: 50, pitch: 10, full: { logs: 50, pitch: 10 } });
  assert.equal(repairPlan(95, 999, 999).to, 100); // the last step tops it up
  assert.equal(repairPlan(95, 999, 999).logs, REPAIR.logs);
  const short = repairPlan(40, 12, 9);
  assert.equal(short.steps, 2); // 12 logs pay for two steps
  assert.equal(short.to, 60);
  assert.equal(repairPlan(40, 999, 0).steps, 0);
});

test('a small boat is repaired beached on a coast, with you on it or next to it', () => {
  const boat = dinghy(5, 5);
  assert.equal(canRepair(land(5, 4), boat, sea(5, 5, 1)), true); // on the shore next to it
  assert.equal(canRepair(sea(5, 5, 1), boat, sea(5, 5, 1)), true); // aboard at the coast
  assert.equal(canRepair(sea(5, 5, 2), boat, sea(5, 5, 2)), false); // afloat away from land
  assert.equal(canRepair(land(5, 2), boat, sea(5, 5, 1)), false); // too far from it
  assert.equal(canRepair(land(5, 4), null, undefined), false);
});

test('Pitch: better logs give more', () => {
  assert.equal(pitchChance(1), 10.25);
  assert.equal(pitchChance(99), 34.75);
  assert.ok(pitchChance(60) > pitchChance(30));
});

test('the hold: 6 slots on a dinghy, a row of six more at Voyage 35 and 55 (the balance pass); reached at the ship', () => {
  assert.equal(holdSlots(dinghy(1, 1), 1), 6);
  assert.equal(holdSlots(dinghy(1, 1), 34), 6);
  assert.equal(holdSlots(dinghy(1, 1), 35), 12);
  assert.equal(holdSlots(dinghy(1, 1), 54), 12);
  assert.equal(holdSlots(dinghy(1, 1), 55), 18);
  assert.equal(holdSlots(dinghy(1, 1), 99), 18);
  for (const lv of [1, 40, 60, 80, 99]) assert.equal(holdSlots(dinghy(1, 1), lv) % 6, 0, 'whole rows of crates');
  assert.equal(holdSlots(null, 50), 0);
  assert.equal(atShip(land(5, 4), dinghy(5, 5)), true);
  assert.equal(atShip(sea(5, 5, 1), dinghy(5, 5)), true);
  assert.equal(atShip(land(5, 3), dinghy(5, 5)), false);
  assert.equal(atShip(land(5, 4), null), false);
});

test('stowing stacks like the bank; a new kind needs a free slot; taking out frees an emptied slot', () => {
  let hold = stow([], 'a', 5, 2);
  hold = stow(hold, 'b', 1, 2);
  assert.deepEqual(hold, [{ id: 'a', qty: 5 }, { id: 'b', qty: 1 }]);
  assert.equal(stow(hold, 'c', 1, 2), undefined); // full
  assert.deepEqual(stow(hold, 'a', 3, 2), [{ id: 'a', qty: 8 }, { id: 'b', qty: 1 }]); // stacks even when full
  assert.deepEqual(takeOut(hold, 'a', 2), { hold: [{ id: 'a', qty: 3 }, { id: 'b', qty: 1 }], taken: 2 });
  assert.deepEqual(takeOut(hold, 'b', 99), { hold: [{ id: 'a', qty: 5 }], taken: 1 });
  assert.deepEqual(takeOut(hold, 'z', 1), { hold, taken: 0 });
});

test('the dinghy wants an Old Hat only where Fishing can be had (the user, 18 Oct 2026: "skip for Adv")', () => {
  assert.ok(dinghyBuild(true).items.some((x) => x.id === OLD_HAT));
  assert.ok(!dinghyBuild(false).items.some((x) => x.id === OLD_HAT));
  assert.equal(dinghyBuild(false).gp, DINGHY_BUILD.gp);
  assert.ok(!shipBill(false)[0].items.some((x) => x.id === OLD_HAT));
});

test('the shipwright\'s bill lists every hull at the price the code charges', () => {
  const bill = shipBill();
  assert.deepEqual(bill.map((b) => b.id), ['dinghy', 'longboat', 'brig', 'galleon', 'clipper']);
  assert.equal(bill[0].level, 0);
  assert.deepEqual(bill[0].items, DINGHY_BUILD.items);
  assert.equal(bill[1].from, 'dinghy');
  assert.equal(bill[2].bought, true);
  assert.equal(bill[3].from, 'brig');
  assert.equal(bill[3].reach, Infinity);
  assert.equal(bill[4].from, 'galleon');
  assert.deepEqual(bill.map((b) => b.hold), [6, 12, 18, 24, 30]);
  // Big Bones in every hull after the dinghy up to the galleon (builds .148 and .177); the clipper takes Infernal Bones.
  assert.deepEqual(bill.map((b) => b.items.find((i) => i.id === 'melvorD:Big_Bones')?.quantity), [undefined, 50, 250, 550, undefined]);
  assert.equal(bill[4].items.find((i) => i.id === 'melvorTotH:Infernal_Bones')?.quantity, 800);
});

test('careening: six minutes for every 10% it mends; stopped early, the whole steps done stand', () => {
  const c = careenOf(42, 92, 1000);
  assert.equal(CAREEN_STEP_MS, 6 * 60000);
  assert.deepEqual(c, { at: 1000, until: 1000 + 5 * CAREEN_STEP_MS, from: 42, to: 92 });
  assert.equal(careenLeft({ careen: c }, 1000), 5 * CAREEN_STEP_MS);
  assert.equal(careenLeft({ careen: c }, c.until + 5), 0);
  assert.equal(careenLeft({}, 0), 0);
  assert.equal(careenDone(c, 1000 + CAREEN_STEP_MS - 1), 42);
  assert.equal(careenDone(c, 1000 + 2 * CAREEN_STEP_MS), 62);
  assert.equal(careenDone(c, 1e12), 92);
  assert.deepEqual(cleanCareen({ ...c, at: 1000.4 }), c);
  assert.equal(cleanCareen({ ...c, to: 30 }), undefined);
  assert.equal(cleanCareen(null), undefined);
});

test('a hull below half sails each hex a quarter longer; a sound one, or none, as before', () => {
  assert.equal(WORN_COND, 50);
  assert.equal(wornTime({ cond: 49 }), WORN_TIME);
  assert.equal(wornTime({ cond: 50 }), 1);
  assert.equal(wornTime({}), 1, 'a save without a condition is sound');
  assert.equal(wornTime(null), 1);
});

test('the save keeps a careen, and drops a broken one', () => {
  const careen = careenOf(30, 60, 5);
  const boat = { hull: 'dinghy', q: 3, r: -2, cond: 30, hold: [], fit: [null, null], aboard: false, careen };
  assert.deepEqual(loadSave(JSON.stringify({ ...defaultSave(), boat })).save.boat, boat);
  assert.equal(loadSave(JSON.stringify({ ...defaultSave(), boat: { ...boat, careen: { at: 'x' } } })).save.boat.careen, undefined);
});

test('modesStartFirst: a voyage step\'s modes (one per step) line up with its hexes, as a whole route\'s do', () => {
  const ship = { m: 'ship' };
  // A whole route (routeSearch): one entry per hex, destination first.
  assert.deepEqual(S.modesStartFirst(3, [ship, { m: 'boat' }, { m: 'land' }]), [{ m: 'land' }, { m: 'boat' }, ship]);
  // A voyage step (the clock's pathOf): [destination, start] with one entry, the step into the destination.
  assert.deepEqual(S.modesStartFirst(2, [ship]), [undefined, ship]);
  assert.deepEqual(S.modesStartFirst(2, undefined), [undefined, undefined]);
});

test('vesselsAfterRoute: one voyage step in the ship moves the ship, never the boat left elsewhere', () => {
  const ship = { hull: 'brig', q: 19, r: 8 };
  const boat = { hull: 'dinghy', q: 28, r: 7, aboard: false };
  const recs = [{ q: 19, r: 8 }, { q: 19, r: 9 }];
  const after = S.vesselsAfterRoute(recs, S.modesStartFirst(2, [{ m: 'ship' }]), boat, ship, () => undefined);
  assert.deepEqual([after.ship.q, after.ship.r], [19, 9]);
  assert.equal(after.boat, boat, 'the dinghy stays where it was left');
  // With the boat aboard, it goes along.
  const carried = S.vesselsAfterRoute(recs, S.modesStartFirst(2, [{ m: 'ship' }]), { ...boat, q: 19, r: 8, aboard: true }, ship, () => undefined);
  assert.deepEqual([carried.boat.q, carried.boat.r, carried.boat.aboard], [19, 9, true]);
});

test('vesselsAfterRoute: one voyage step from the boat onto the big ship\'s hex takes the boat aboard', () => {
  const ship = { hull: 'galleon', q: 24, r: -7, m: 'abyss' };
  // Rowed out to the ship at sea.
  const boat = { hull: 'dinghy', q: 24, r: -8, m: 'abyss', aboard: false };
  const rowed = S.vesselsAfterRoute([{ q: 24, r: -8, m: 'abyss' }, { q: 24, r: -7, m: 'abyss' }], S.modesStartFirst(2, [{ m: 'ship' }]), boat, ship, () => undefined);
  assert.equal(rowed.ship, ship, 'the ship stays');
  assert.deepEqual([rowed.boat.q, rowed.boat.r, rowed.boat.aboard], [24, -7, true]);
  // Hauled down the portage's road to where the ship waits.
  const waiting = { ...ship, r: -4 };
  const hauled = S.vesselsAfterRoute([{ q: 24, r: -5, m: 'abyss' }, { q: 24, r: -4, m: 'abyss' }], S.modesStartFirst(2, [{ m: 'ship' }]), { ...boat, r: -5 }, waiting, () => undefined);
  assert.deepEqual([hauled.boat.q, hauled.boat.r, hauled.boat.aboard], [24, -4, true]);
  // The ship sailing on from the boat's hex leaves it there, as before.
  const sailed = S.vesselsAfterRoute([{ q: 24, r: -8, m: 'abyss' }, { q: 24, r: -9, m: 'abyss' }], S.modesStartFirst(2, [{ m: 'ship' }]), boat, { ...ship, r: -8 }, () => undefined);
  assert.equal(sailed.boat, boat);
});

test('Pitch goes on every log of the realm once, shared lists included, and on no other realm', () => {
  const pitch = { id: 'voyage:Pitch' };
  const shared = [{ id: 'coal' }];
  const own = [{ id: 'ash' }];
  const has = [pitch];
  const abyssal = [{ id: 'abyssal' }];
  const logs = [{ realm: 'm', primaryProducts: shared }, { realm: 'm', primaryProducts: shared }, { realm: 'm', primaryProducts: own },
    { realm: 'm', primaryProducts: has }, { realm: 'a', primaryProducts: abyssal }, { realm: 'm' }];
  assert.equal(S.addPitchToLogs(logs, 'm', pitch), 2);
  assert.equal(shared.filter((x) => x === pitch).length, 1);
  assert.ok(own.includes(pitch));
  assert.equal(has.length, 1);
  assert.ok(!abyssal.includes(pitch));
  assert.equal(S.addPitchToLogs(logs, 'm', pitch), 0);
});

test('careen: a repair the skill tree made quicker is as quick after a reload', () => {
  const careen = careenOf(90, 100, 1000, { x: 0.85 });
  const boat = { hull: 'dinghy', q: 3, r: -2, cond: 90, hold: [], fit: [null, null], aboard: false, careen };
  const back = loadSave(JSON.stringify({ ...defaultSave(), boat })).save.boat.careen;
  assert.deepEqual(back, careen);
  assert.equal(careenDone(back, back.until), 100);
  assert.equal(loadSave(JSON.stringify({ ...defaultSave(), boat: { ...boat, careen: { ...careen, x: 0.1 } } })).save.boat.careen.x, undefined);
});

test('careen: the locker\'s patch at sea takes ×2 a step and is kept in the save', () => {
  const c = careenOf(30, 50, 1000, { x: 2, patch: true });
  assert.deepEqual(c, { at: 1000, until: 1000 + 2 * CAREEN_STEP_MS * 2, from: 30, to: 50, x: 2, patch: true });
  assert.equal(careenDone(c, 1000 + CAREEN_STEP_MS), 30, 'one plain step is half a patch step');
  assert.equal(careenDone(c, 1000 + 2 * CAREEN_STEP_MS), 40);
  assert.deepEqual(cleanCareen(c), c);
  assert.deepEqual(careenOf(30, 50, 0), { at: 0, until: 2 * CAREEN_STEP_MS, from: 30, to: 50 }, 'a careen at a port is as it was');
});

test('the two maps: a hex of the Abyss is never the same hex, nor in reach, as its world-map twin', () => {
  const abyss = (x) => ({ ...x, m: 'abyss' });
  assert.equal(S.sameHex(sea(2, 0, 1), abyss(sea(2, 0, 1))), false);
  assert.equal(S.sameHex(abyss(sea(2, 0, 1)), abyss(dinghy(2, 0))), true);
  assert.equal(hexDist(land(0, 0), abyss(land(1, 0))), Infinity);
  assert.equal(hexDist(abyss(land(0, 0)), abyss(land(1, 0))), 1);
  assert.equal(atShip(abyss(land(5, 4)), dinghy(5, 5)), false, 'a world vessel is not reached from the Abyss');
  assert.equal(atShip(abyss(land(5, 4)), abyss(dinghy(5, 5))), true);
  assert.equal(isAboard(abyss(sea(2, 0, 1)), dinghy(2, 0)), false);
  // A game hex tells its map by the map's id.
  assert.equal(S.mapOfHex({ q: 1, r: 1, map: { id: 'voyage:Abyss' } }), 'abyss');
  assert.equal(S.mapOfHex({ q: 1, r: 1, map: { id: 'melvorAoD:Melvor' } }), undefined);
  // Spots built on the Abyss keep its map.
  assert.deepEqual(dockSpot(abyss({ ...sea(0, 0, 1), f: ['port'] }), []), { q: 0, r: 0, m: 'abyss' });
  assert.deepEqual(launchSpot(abyss(land(0, 0)), [abyss(sea(1, 0, 1))]).m, 'abyss');
  // A vessel sailed on the Abyss stays on it.
  const after = shipAfterPath([abyss(sea(0, 0, 1)), abyss(sea(1, 0, 1)), abyss(land(2, 0))], abyss(dinghy(0, 0)));
  assert.deepEqual([after.q, after.r, after.m], [1, 0, 'abyss']);
  // The route search works on the Abyss as at home: records and vessels there all carry the map.
  const recs = [abyss(land(0, 0)), abyss(sea(1, 0, 1)), abyss(sea(2, 0, 1)), abyss(land(3, 0))];
  const byKey = new Map(recs.map((r) => [`${r.q},${r.r}`, r]));
  const found = S.routeSearch({
    start: recs[0], goal: recs[3], key: (h) => `${h.q},${h.r}`, rec: (h) => h,
    neighbours: (h) => [[byKey.get(`${h.q + 1},${h.r}`), 1, false], [byKey.get(`${h.q - 1},${h.r}`), 1, false]].filter(([n]) => n !== undefined),
    heuristic: () => 0, boat: abyss({ ...dinghy(1, 0), aboard: false }), ship: null, geo: { islandTier: () => 1, home: (r) => (isSea(r) ? 1 : 0) }, dockOf: () => undefined,
  });
  assert.deepEqual(found?.path.map((h) => h.q), [0, 1, 2, 3]);
  // The same boat on the world map is not under the Abyss's hex: no way across the water.
  const blocked = S.routeSearch({
    start: recs[0], goal: recs[3], key: (h) => `${h.q},${h.r}`, rec: (h) => h,
    neighbours: (h) => [[byKey.get(`${h.q + 1},${h.r}`), 1, false], [byKey.get(`${h.q - 1},${h.r}`), 1, false]].filter(([n]) => n !== undefined),
    heuristic: () => 0, boat: { ...dinghy(1, 0), aboard: false }, ship: null, geo: { islandTier: () => 1, home: (r) => (isSea(r) ? 1 : 0) }, dockOf: () => undefined,
  });
  assert.equal(blocked, undefined);
});

// ---- the portage at Crimson Village (the Abyss) ---------------------------------------------------------------------

const abyssTerrain = async () => createTerrain(JSON.parse(await readFile(new URL('../data/abyss_terrain.json', import.meta.url), 'utf8')));
const tableSearch = (terrain, geo, start, goal, boat, ship = null) => S.routeSearch({
  start, goal, key: (h) => `${h.q},${h.r}`, rec: (h) => h,
  neighbours: (h) => terrain.neighbours(h.q, h.r).map((n) => [n, 1, false]),
  heuristic: () => 0, boat, ship, geo, dockOf: () => undefined,
});
const onAbyss = (v) => ({ ...v, m: 'abyss' });

test('the portage: the Abyss\'s table holds it together, the world map has none', async () => {
  const terrain = await abyssTerrain();
  const P = S.portageOf(terrain);
  assert.ok(P !== undefined);
  assert.deepEqual(P.chain.map((h) => `${h.q},${h.r}`), ['24,-7', '24,-6', '24,-5', '24,-4']);
  assert.ok(P.road.every((h) => !isSea(h) && h.m === 'abyss'));
  assert.deepEqual(seaIndex(terrain).portage, P);
  // Two seas that no water joins.
  const g = seaIndex(terrain);
  assert.notEqual(g.waterBody(P.chain[0]), g.waterBody(P.chain[3]));
  assert.equal(S.portageOf(await loadTerrain()), undefined, 'the world map is untouched');
  assert.equal(seaIndex(await loadTerrain()).portage, undefined);
  // A table whose road is broken has none.
  const broken = { meta: { portage: { road: [{ q: 24, r: -6 }], ends: [{ q: 24, r: -7 }, { q: 24, r: -4 }] } }, get: terrain.get.bind(terrain) };
  assert.equal(S.portageOf(broken), undefined, 'a gap between the road and an end');
  const wet = { meta: { portage: { road: [{ q: 24, r: -7 }], ends: [{ q: 24, r: -8 }, { q: 24, r: -6 }] } }, get: terrain.get.bind(terrain) };
  assert.equal(S.portageOf(wet), undefined, 'a road hex on the water, an end on land');
});

test('the portage: helpers along the road', async () => {
  const terrain = await abyssTerrain();
  const P = S.portageOf(terrain);
  const [n, r1, r2, s] = P.chain;
  assert.equal(S.onRoad(r1, P), true);
  assert.equal(S.onRoad(n, P), false, 'an end is water, not the road');
  assert.equal(S.onRoad({ q: 24, r: -6 }, P), false, 'the world hex of the same numbers');
  assert.equal(S.onRoad(r1, undefined), false);
  assert.equal(S.portageLink(n, r1, P), true);
  assert.equal(S.portageLink(r2, r1, P), true, 'either way');
  assert.equal(S.portageLink(r2, s, P), true);
  assert.equal(S.portageLink(n, r2, P), false, 'one step at a time');
  assert.equal(S.portageLink(r1, terrain.get(23, -6), P), false, 'never off the road elsewhere');
  assert.equal(S.portageMooring(r1, P), n, 'the nearer end');
  assert.equal(S.portageMooring(r2, P), s);
  assert.equal(S.portageMooring(n, P), undefined);
  // The haul's terms: slow, and a fee in pieces in line with the blight ring (1,500 a hex), GP at the ring's rate.
  assert.equal(S.portageTerms('boat'), S.PORTAGE.boat);
  assert.equal(S.portageTerms(undefined), S.PORTAGE.boat);
  assert.equal(S.portageTerms('ship'), S.PORTAGE.ship);
  for (const k of ['boat', 'ship']) {
    assert.ok(S.PORTAGE[k].ms >= 6 * 5 * 60000, 'several times a sea hex\'s time');
    assert.equal(S.PORTAGE[k].gp / S.PORTAGE[k].ap, 2000000 / 1500);
  }
  assert.ok(S.PORTAGE.ship.ms > S.PORTAGE.boat.ms && S.PORTAGE.ship.ap > S.PORTAGE.boat.ap, 'the big ship is the heavier haul');
});

test('the portage: a vessel goes from the northern sea to the southern one over the road, and nowhere else', async () => {
  const terrain = await abyssTerrain();
  const geo = seaIndex(terrain);
  const P = geo.portage;
  const [north, , , south] = P.chain;
  const goal = terrain.get(24, -3);
  assert.ok(isSea(goal) && geo.waterBody(goal) === geo.waterBody(south));
  for (const [boat, ship] of [[onAbyss({ ...dinghy(north.q, north.r), aboard: false }), null], [null, onAbyss({ hull: 'galleon', q: north.q, r: north.r })]]) {
    const kind = ship !== null ? 'ship' : 'boat';
    const found = tableSearch(terrain, geo, north, goal, boat, ship);
    assert.ok(found !== undefined, `${kind}: a way to the southern sea`);
    const keys = found.path.map((h) => `${h.q},${h.r}`);
    assert.deepEqual(keys, ['24,-7', '24,-6', '24,-5', '24,-4', '24,-3']);
    assert.ok(found.modes.slice(1).every((m) => m.m === kind), `${kind}: in the vessel all the way`);
    // The only land the vessel crosses is the road.
    found.path.forEach((h, i) => { if (i > 0 && !isSea(h) && found.modes[i].m !== 'land') assert.ok(S.onRoad(h, P), `${h.q},${h.r}`); });
    // The vessels after it: on the southern sea.
    const after = S.vesselsAfterRoute(found.path, found.modes, boat, ship, () => undefined);
    const v = kind === 'ship' ? after.ship : after.boat;
    assert.deepEqual([v.q, v.r, v.m], [24, -3, 'abyss']);
    // Without the portage the two seas never meet.
    assert.equal(tableSearch(terrain, { ...geo, portage: undefined }, north, goal, boat, ship), undefined, `${kind}: no way without the road`);
  }
});

test('the portage: a vessel is never left on the road, nor lands off it', async () => {
  const terrain = await abyssTerrain();
  const geo = seaIndex(terrain);
  const [north, r1, r2] = geo.portage.chain;
  const boat = onAbyss({ ...dinghy(north.q, north.r), aboard: false });
  // A goal on the road: you walk the last of it, the boat moored at the end.
  const toRoad = tableSearch(terrain, geo, north, r2, boat);
  assert.ok(toRoad !== undefined);
  assert.equal(toRoad.modes[toRoad.modes.length - 1].m, 'land');
  const after = S.vesselsAfterRoute(toRoad.path, toRoad.modes, boat, null, () => undefined);
  assert.ok(isSea(terrain.get(after.boat.q, after.boat.r)), 'the boat stays on the water');
  // Stopped mid-haul: from the road in the boat only along it; land beside the road is reached through an end.
  const midway = onAbyss({ ...dinghy(r2.q, r2.r), aboard: false });
  const beside = terrain.get(23, -5);
  assert.ok(!isSea(beside) && !S.onRoad(beside, geo.portage));
  const off = tableSearch(terrain, geo, r2, beside, midway);
  assert.ok(off !== undefined);
  assert.ok(S.portageLink(off.path[0], off.path[1], geo.portage), 'the first step goes along the road');
  assert.equal(off.modes[1].m, 'boat');
  const firstAshore = off.modes.findIndex((m) => m.m === 'land');
  assert.ok(isSea(off.path[firstAshore - 1]), 'ashore only from the water');
  // On foot the road is a road like any other: no vessel, no haul onto the water.
  const walker = tableSearch(terrain, geo, r1, terrain.get(24, -3), null);
  assert.equal(walker, undefined);
});
