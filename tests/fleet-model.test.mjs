import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FLEET_LEVELS, FLEET_PRICE, NEXT_GP_X, FLEET_REACH, ROW_MAX, MOVE_MAX, landingFor, ROW_MS, FISH_WEAR_MS, TENDER_WEAR_HEXES, STORM_WEAR, WORN_RATE, FLEET_MAX,
  allowed, buildBlocker, priceOf, mayLie, isLanding, rowSpots, rowRoad, rowHome, isBeached, wornRate, mustComeIn,
  afterFishing, afterRowing, afterStorm, boatOf, boatsAt, afloat, nextId, newBoat, cleanFleet,
  seaGround, findRow, findRowToAny, tenderRoad, tenderStand,
  rowAt, rowLeft, cleanRow, cleanMend, mendedAt, rowLeg, ashoreFrom, ROW_ROAD_MAX, ROW_HOME_MAX,
} from '../src/fleet-model.mjs';

const land = (q, r) => ({ q, r, t: 'grasslands' });
const sea = (q, r, shore, more = {}) => ({ q, r, t: 'water', shore, ...more });

// A straight coast: land on r <= 0, sea below it, `shore` = r.
const coast = (q, r) => (r <= 0 ? land(q, r) : sea(q, r, r));

test('one fishing boat, two tenders, each from its Voyage level', () => {
  assert.equal(FLEET_LEVELS.fishing.length, 1, 'one Folk holds Fishing');
  assert.equal(allowed('fishing', 29), 0);
  assert.equal(allowed('fishing', 30), 1);
  assert.equal(allowed('fishing', 120), 1);
  assert.equal(allowed('tender', 49), 0);
  assert.equal(allowed('tender', 50), 1);
  assert.equal(allowed('tender', 80), 2);
  assert.equal(allowed('raft', 99), 0);
});

test('building: the level first, then full', () => {
  assert.deepEqual(buildBlocker('fishing', [], 10), { why: 'level', level: 30 });
  assert.equal(buildBlocker('fishing', [], 30), undefined);
  assert.deepEqual(buildBlocker('fishing', [{ kind: 'fishing' }], 99), { why: 'full' });
  assert.deepEqual(buildBlocker('tender', [{ kind: 'tender' }], 60), { why: 'level', level: 80 });
  assert.equal(buildBlocker('tender', [{ kind: 'tender' }], 80), undefined);
  assert.deepEqual(buildBlocker('tender', [{ kind: 'tender' }, { kind: 'tender' }], 99), { why: 'full' });
  assert.deepEqual(buildBlocker('raft', [], 99), { why: 'full' });
});

test('the price: the first as listed, each next one more GP, the list never shared', () => {
  assert.equal(priceOf('fishing').gp, FLEET_PRICE.fishing.gp);
  assert.equal(priceOf('tender', 1).gp, FLEET_PRICE.tender.gp * NEXT_GP_X);
  const bill = priceOf('tender');
  bill.items[0].quantity = 1;
  assert.notEqual(FLEET_PRICE.tender.items[0].quantity, 1);
  assert.equal(priceOf('raft'), undefined);
});

test('where a boat may lie: open sea within reach, never cloud, ice, a combat area or a dungeon', () => {
  assert.equal(mayLie(sea(0, 1, 1)), true);
  assert.equal(mayLie(sea(0, 2, FLEET_REACH)), true);
  assert.equal(mayLie(sea(0, 3, FLEET_REACH + 1)), false);
  assert.equal(mayLie({ q: 0, r: 1, t: 'shoal', shore: 1 }), true);
  assert.equal(mayLie(land(0, 0)), false);
  assert.equal(mayLie(sea(0, 1, 1, { cloud: true })), false);
  assert.equal(mayLie(sea(0, 1, 1, { ice: true })), false);
  assert.equal(mayLie(sea(0, 1, 1, { poi: 'BeaconPort', f: ['port'] })), true, 'a port\'s own water');
  assert.equal(mayLie(sea(0, 2, 2, { poi: 'FishermansBounty', f: ['boat', 'fisherman'] })), true, 'a named fishing water');
  assert.equal(mayLie(sea(0, 1, 1, { area: 'StrongholdOfDragons' })), false);
  assert.equal(mayLie(sea(0, 2, 2, { poi: 'CalmBeforeTheStorm', dungeon: 'LightningRegion' })), false);
  assert.equal(mayLie(undefined), false);
});

test('a landing is land with such water beside it', () => {
  assert.equal(isLanding(land(0, 0), [sea(0, 1, 1), land(1, 0)]), true);
  assert.equal(isLanding(land(0, -3), [land(0, -2)]), false);
  assert.equal(isLanding(sea(0, 1, 1), [sea(0, 2, 2)]), false);
  assert.equal(isLanding(land(0, 0), [sea(0, 1, 1, { ice: true })]), false, 'frozen in');
});

test('the row out: at most ROW_MAX hexes, only over water a boat may lie on', () => {
  const spots = rowSpots({ q: 0, r: 0 }, coast);
  assert.ok(spots.has('0,1') && spots.has('0,2'));
  assert.ok(!spots.has('0,3'), 'past the reach');
  assert.ok(!spots.has('1,0'), 'no land');
  assert.ok([...spots.values()].every((s) => s.d >= 1 && s.d <= ROW_MAX));
  assert.equal(spots.get('0,1').d, 1);
  assert.equal(spots.get('0,2').d, 2);
  const road = rowRoad({ q: 0, r: 0 }, { q: 0, r: 2 }, coast);
  assert.deepEqual(road.map((s) => [s.q, s.r]), [[0, 1], [0, 2]]);
  assert.ok(road.every((s) => s.ms === ROW_MS && s.cls === 'water'));
  assert.deepEqual(rowRoad({ q: 0, r: 0 }, { q: 0, r: 0 }, coast), []);
  assert.equal(rowRoad({ q: 0, r: 0 }, { q: 0, r: 3 }, coast), undefined);
  assert.equal(rowRoad({ q: 0, r: 0 }, { q: 9, r: 1 }, coast), undefined, 'too far along the coast');
  assert.equal(rowSpots(undefined, coast).size, 0);
});

test('the row home: over water, then ashore; from any distance', () => {
  const boat = { q: 9, r: 2, home: { q: 0, r: 0 } };
  const road = rowHome(boat, coast);
  assert.ok(road.length > ROW_MAX, 'longer than the row out allows');
  assert.deepEqual([road.at(-1).q, road.at(-1).r, road.at(-1).cls], [0, 0, 'landing']);
  assert.ok(road.slice(0, -1).every((s) => s.cls === 'water' && coast(s.q, s.r).t === 'water'));
  assert.deepEqual(rowHome({ q: 0, r: 0, home: { q: 0, r: 0 } }, coast), []);
  const lake = (q, r) => (q === 5 && r === 5 ? sea(5, 5, 1) : coast(q, r).t === 'water' ? coast(q, r) : land(q, r));
  assert.equal(rowHome({ q: 5, r: -5, home: { q: 0, r: 0 } }, lake), undefined, 'no water joins them');
  const one = rowHome({ q: 0, r: 1, home: { q: 0, r: 0 } }, coast);
  assert.deepEqual(one.map((s) => s.cls), ['landing']);
});

test('wear: two points an hour fished, short spells add up, worn boats fish slower, at 0 it comes in', () => {
  assert.equal(afterFishing({ cond: 100, worn: 0 }, 60 * 60 * 1000).cond, 98, '2% an hour');
  let boat = { cond: 100, worn: 0, q: 0, r: 1, home: { q: 0, r: 0 } };
  boat = afterFishing(boat, FISH_WEAR_MS / 2);
  assert.equal(boat.cond, 100);
  boat = afterFishing(boat, FISH_WEAR_MS / 2);
  assert.equal(boat.cond, 99);
  assert.equal(boat.worn, 0);
  boat = afterFishing(boat, FISH_WEAR_MS * 24);
  assert.equal(boat.cond, 75);
  assert.equal(wornRate(boat), 1);
  boat = afterFishing(boat, FISH_WEAR_MS * 26);
  assert.equal(boat.cond, 49);
  assert.equal(wornRate(boat), WORN_RATE);
  assert.equal(mustComeIn(boat), false);
  boat = afterFishing(boat, FISH_WEAR_MS * 500);
  assert.equal(boat.cond, 0);
  assert.equal(mustComeIn(boat), true);
  assert.equal(mustComeIn({ ...boat, q: 0, r: 0 }), false, 'already beached');
  assert.equal(afterStorm({ cond: 3 }).cond, 0);
  assert.equal(afterStorm({ cond: 60 }).cond, 60 - STORM_WEAR);
  let tender = { cond: 100, worn: 0 };
  tender = afterRowing(tender, TENDER_WEAR_HEXES - 1);
  assert.equal(tender.cond, 100);
  tender = afterRowing(tender, 1);
  assert.equal(tender.cond, 99);
  assert.equal(afterFishing({ cond: 50 }, -5).cond, 50);
});

test('a Folk on water is safe only in its boat on that hex', () => {
  const fleet = [{ id: 'f1', kind: 'fishing', q: 0, r: 2, home: { q: 0, r: 0 }, crew: 'folk:a' }];
  assert.equal(boatOf(fleet, 'folk:a').id, 'f1');
  assert.equal(boatOf(fleet, 'folk:b'), undefined);
  assert.equal(boatOf(fleet, null), undefined);
  assert.equal(afloat(fleet, 'folk:a', { q: 0, r: 2 }), true);
  assert.equal(afloat(fleet, 'folk:a', { q: 0, r: 1 }), false);
  assert.equal(afloat(fleet, 'folk:b', { q: 0, r: 2 }), false);
  assert.equal(boatsAt(fleet, { q: 0, r: 2 }).length, 1);
  assert.equal(isBeached(fleet[0]), false);
});

test('a new boat lies beached on its landing with the next free id', () => {
  const a = newBoat([], 'fishing', { q: 3, r: 4 });
  assert.deepEqual(a, { id: 'f1', kind: 'fishing', cond: 100, worn: 0, q: 3, r: 4, home: { q: 3, r: 4 }, crew: null, name: '' });
  assert.equal(isBeached(a), true);
  assert.equal(nextId([{ id: 'f1' }, { id: 'f3' }]), 'f2');
});

test('the save: bad records are dropped, one boat an id and a Folk, no more than the levels allow', () => {
  const good = { id: 'f1', kind: 'fishing', cond: 80, worn: 5, q: 0, r: 2, home: { q: 0, r: 0 }, crew: 'worker_folks:7', name: 'Gull' };
  assert.deepEqual(cleanFleet([good]), [good]);
  assert.deepEqual(cleanFleet(undefined), []);
  assert.deepEqual(cleanFleet('x'), []);
  const out = cleanFleet([
    good,
    { ...good, id: 'f2' },                                   // a second fishing boat: more than the levels allow
    { ...good, id: 'f1', kind: 'tender' },                   // the same id
    { ...good, id: 'f3', kind: 'tender' },                   // the same Folk: kept, crewless
    { ...good, id: 'f4', kind: 'tender', q: 1.5, crew: null }, // a broken coordinate
    { ...good, id: 'f5', kind: 'raft' },
    null, 7,
    { ...good, id: 'f6', kind: 'tender', crew: 'b', cond: 900, worn: -1, name: 'x'.repeat(99), extra: 1 },
    { ...good, id: 'f7', kind: 'tender', crew: 'c' },        // a third tender
  ]);
  assert.deepEqual(out.map((b) => b.id), ['f1', 'f3', 'f6']);
  assert.equal(out[1].crew, null);
  assert.equal(out[2].cond, 100);
  assert.equal(out[2].worn, 0);
  assert.equal(out[2].name.length, 24);
  assert.equal(out[2].extra, undefined);
  assert.ok(out.length <= FLEET_MAX);
  assert.deepEqual(cleanFleet([{ ...good, home: null }]), []);
  assert.deepEqual(cleanFleet([{ ...good, worn: FISH_WEAR_MS }])[0].worn, 0, 'a full spell is a point, never kept');
});

test('a tender rows any length of coast, to the nearest of several ends, and ends on water', () => {
  const ground = seaGround(coast);
  assert.equal(ground(0, 1), 'water');
  assert.equal(ground(0, 0), undefined, 'land');
  assert.equal(ground(0, 3), undefined, 'past the reach');
  const far = findRow({ q: 0, r: 0 }, { q: 30, r: 1 }, ground);
  assert.equal(far.length, 31, 'as many hexes as the two are apart: the coast is straight');
  assert.ok(far.every((s) => s.cls === 'water' && s.ms === ROW_MS && coast(s.q, s.r).t === 'water'));
  assert.deepEqual([far.at(-1).q, far.at(-1).r], [30, 1]);
  const any = findRowToAny({ q: 0, r: 1 }, [{ q: 9, r: 1 }, { q: -2, r: 1 }, { q: 3, r: 0 }], ground);
  assert.deepEqual([any.at(-1).q, any.at(-1).r], [-2, 1], 'the nearer end; the land end is no end');
  assert.equal(any.length, 2);
  assert.deepEqual(findRowToAny({ q: 0, r: 1 }, [{ q: 0, r: 1 }], ground), []);
  assert.equal(findRowToAny({ q: 0, r: 1 }, [{ q: 3, r: 0 }], ground), undefined, 'only land asked for');
  assert.equal(findRow({ q: 0, r: 1 }, undefined, ground), undefined);
  assert.equal(findRow({ q: 0, r: 1 }, { q: 30, r: 1 }, ground, { limit: 10 }), undefined, 'the search is capped');
});

test('a tender never crosses open water or ice: two coasts with deep sea between are apart', () => {
  // Land on r <= 0 and r >= 6; the sea between is 1, 2, 3, 2, 1 from land, so r = 3 is out of reach.
  const strait = (q, r) => (r <= 0 || r >= 6 ? land(q, r) : sea(q, r, Math.min(r, 6 - r)));
  const ground = seaGround(strait);
  assert.equal(findRow({ q: 0, r: 1 }, { q: 0, r: 5 }, ground), undefined);
  assert.equal(findRow({ q: 0, r: 1 }, { q: 4, r: 2 }, ground).length, 5);
  const frozen = (q, r) => (q === 2 && r > 0 ? sea(q, r, r, { ice: true }) : coast(q, r));
  assert.equal(findRow({ q: 0, r: 1 }, { q: 5, r: 1 }, seaGround(frozen)), undefined, 'ice shuts the coast');
});

test('a coast stop is served from the water beside it, as the courier\'s stop search asks', () => {
  const ground = seaGround(coast);
  const stop = { q: 6, r: 0 };
  const ends = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, -1], [-1, 1]].map(([dq, dr]) => ({ q: stop.q + dq, r: stop.r + dr })).filter((h) => ground(h.q, h.r) !== undefined);
  assert.deepEqual(ends.map((h) => [h.q, h.r]).sort(), [[5, 1], [6, 1]]);
  const road = findRowToAny({ q: 0, r: 1 }, ends, ground);
  assert.deepEqual([road.at(-1).q, road.at(-1).r], [5, 1]);
});

test('a tender\'s road to a stop: none within a hex, to a boat\'s own water, to the water beside a stop ashore', () => {
  const ground = seaGround(coast);
  assert.deepEqual(tenderRoad({ q: 0, r: 0 }, { q: 1, r: 0 }, ground), [], 'the port beside its landing');
  assert.deepEqual(tenderRoad({ q: 0, r: 1 }, { q: 0, r: 2 }, ground), [], 'a boat a hex off');
  // A fishing boat lying at (8, 2): the tender stops a hex short of it, on water.
  const toBoat = tenderRoad({ q: 0, r: 0 }, { q: 8, r: 2 }, ground);
  assert.ok(toBoat.length > 0 && toBoat.every((s) => s.cls === 'water' && ground(s.q, s.r) === 'water'));
  const end = toBoat.at(-1);
  assert.ok((Math.abs(end.q - 8) + Math.abs(end.r - 2) + Math.abs(end.q + end.r - 10)) / 2 <= 1);
  // A Folk ashore at (6, 0): served from (5, 1) or (6, 1), never from land.
  const toShore = tenderRoad({ q: 0, r: 1 }, { q: 6, r: 0 }, ground);
  assert.deepEqual([toShore.at(-1).q, toShore.at(-1).r], [5, 1]);
  // A Folk two hexes inland has no water beside it: no road, and nowhere to lie.
  assert.equal(tenderRoad({ q: 0, r: 1 }, { q: 6, r: -1 }, ground), undefined);
  assert.equal(tenderStand({ q: 6, r: -1 }, ground), undefined);
  assert.deepEqual(tenderStand({ q: 8, r: 2 }, ground), { q: 8, r: 2 }, 'a sea stop: its own hex');
  const by = tenderStand({ q: 6, r: 0 }, ground);
  assert.equal(ground(by.q, by.r), 'water', 'a stop ashore: water beside it');
  assert.equal(tenderRoad(undefined, { q: 1, r: 1 }, ground), undefined);
});

test('a row along the coast: past ROW_MAX the boat takes the landing by its new water', () => {
  assert.ok(MOVE_MAX > ROW_MAX && MOVE_MAX <= 64, 'a row the save can keep');
  const far = rowRoad({ q: 0, r: 0 }, { q: 20, r: 2 }, coast, { max: MOVE_MAX });
  assert.ok(far.length >= 21 && far.every((s) => coast(s.q, s.r).t === 'water'));
  assert.equal(rowRoad({ q: 0, r: 0 }, { q: 20, r: 2 }, coast), undefined, 'not within the short row');
  assert.equal(rowRoad({ q: 0, r: 0 }, { q: 80, r: 1 }, coast, { max: MOVE_MAX }), undefined, 'nor past the long one');
  const beside = landingFor({ q: 20, r: 1 }, coast);
  assert.equal(beside.r, 0, 'water by the shore: the land beside it');
  assert.ok(Math.abs(beside.q - 20) <= 1);
  const off = landingFor({ q: 20, r: 2 }, coast);
  assert.equal(off.r, 0, 'two from the shore: land beside the water next to it');
  assert.deepEqual(rowHome({ q: 20, r: 2, home: off }, coast).at(-1), { q: off.q, r: off.r, cls: 'landing', ms: ROW_MS }, 'and it rows home there');
  assert.equal(landingFor({ q: 20, r: 0 }, coast), undefined, 'asked for land');
  // A rock in the sea with no land it knows: water a boat may lie on, and no landing.
  const fog = (q, r) => (r <= 0 ? undefined : coast(q, r));
  assert.equal(landingFor({ q: 20, r: 1 }, fog), undefined);
  const row = cleanRow({ road: [{ q: 1, r: 1, ms: ROW_MS }], start: 5, to: 'out', act: 'melvorD:Shark', land: { q: 20, r: 0 } });
  assert.deepEqual(row.land, { q: 20, r: 0 }, 'the save keeps where it lands');
  assert.equal(cleanRow({ road: [{ q: 1, r: 1, ms: ROW_MS }], start: 5, to: 'home', land: { q: 20, r: 0 } }).land, undefined, 'only a row out has one');
  assert.equal(cleanRow({ road: [{ q: 1, r: 1, ms: ROW_MS }], start: 5, to: 'out', act: 'melvorD:Shark', land: { q: 'x', r: 0 } }).land, undefined);
});

test('save v42: an older save gets an empty fleet, and a saved one survives a round trip', async () => {
  const { defaultSave, loadSave, serializeSave, SAVE_VERSION } = await import('../src/voyage-model.mjs');
  assert.ok(SAVE_VERSION >= 42);
  assert.deepEqual(defaultSave().fleet, []);
  const { fleet, ...old } = { ...defaultSave(), v: 41 };
  const { save, report } = loadSave(JSON.stringify(old));
  assert.ok(report.applied.includes(41));
  assert.deepEqual(save.fleet, []);
  const boat = newBoat([], 'fishing', { q: 3, r: 4 });
  const back = loadSave(serializeSave({ ...defaultSave(), fleet: [boat] })).save;
  assert.deepEqual(cleanFleet(back.fleet), [boat]);
  assert.deepEqual(loadSave(JSON.stringify({ ...defaultSave(), fleet: 'x' })).save.fleet, []);
});

test('a row under way: where it is by the clock, and what the save keeps of it', () => {
  const row = { road: [{ q: 0, r: 1, ms: 100 }, { q: 0, r: 2, ms: 100 }], start: 1000, to: 'out', act: 'melvorD:Swordfish' };
  assert.deepEqual(rowAt(row, 1000), { reached: 0, at: undefined, done: false, next: 1100 });
  assert.deepEqual(rowAt(row, 1100), { reached: 1, at: { q: 0, r: 1 }, done: false, next: 1200 });
  assert.deepEqual(rowAt(row, 5000), { reached: 2, at: { q: 0, r: 2 }, done: true, next: undefined });
  assert.equal(rowLeft(row, 1050), 150);
  assert.equal(rowLeft(row, 9999), 0);
  assert.deepEqual(cleanRow(row), row);
  assert.equal(cleanRow({ ...row, to: 'home' }).act, null, 'only a row out keeps a fish');
  assert.equal(cleanRow({ ...row, act: '<b>' }).act, null);
  assert.equal(cleanRow({ ...row, to: 'away' }), undefined);
  assert.equal(cleanRow({ ...row, road: [] }), undefined);
  assert.equal(cleanRow({ ...row, road: [{ q: 0, r: 1, ms: -5 }] }), undefined);
  assert.equal(cleanRow({ ...row, start: 'x' }), undefined);
  assert.equal(cleanRow(null), undefined);
});

test('the save keeps a row only with its Folk, and a careen only on the landing', () => {
  const row = { road: [{ q: 0, r: 1, ms: 100 }], start: 1000, to: 'out', act: 'melvorD:Shrimp' };
  const base = { id: 'f1', kind: 'fishing', cond: 40, worn: 0, q: 0, r: 0, home: { q: 0, r: 0 }, crew: 'a', name: '' };
  assert.deepEqual(cleanFleet([{ ...base, row }])[0].row, row);
  assert.equal(cleanFleet([{ ...base, crew: null, row }])[0].row, undefined);
  const careen = { at: 0, until: 600, from: 40, to: 60 };
  assert.deepEqual(cleanFleet([{ ...base, careen }])[0].careen, careen);
  assert.equal(cleanFleet([{ ...base, q: 0, r: 1, careen }])[0].careen, undefined, 'not hauled out on the water');
  assert.equal(cleanFleet([{ ...base, row, careen }])[0].careen, undefined, 'never both');
  assert.equal(cleanMend({ at: 5, until: 1, from: 40, to: 60 }), undefined);
  assert.equal(mendedAt(careen, 0), 40);
  assert.equal(mendedAt(careen, 299), 40);
  assert.equal(mendedAt(careen, 300), 50);
  assert.equal(mendedAt(careen, 600), 60);
  assert.equal(mendedAt(careen, 99999), 60);
});

test('a long row home: the whole road is found, rowed in legs the save keeps', () => {
  const far = { q: 150, r: 2, home: { q: 0, r: 0 } };
  const road = rowHome(far, coast);
  assert.ok(road.length > ROW_ROAD_MAX && road.length <= ROW_HOME_MAX);
  assert.deepEqual(road.at(-1), { q: 0, r: 0, cls: 'landing', ms: ROW_MS });
  const leg = rowLeg(road);
  assert.equal(leg.road.length, ROW_ROAD_MAX);
  assert.equal(leg.rest, road.length - ROW_ROAD_MAX);
  assert.deepEqual(rowLeg(road.slice(0, 5)), { road: road.slice(0, 5), rest: 0 });
  const row = { road: leg.road.map((x) => ({ q: x.q, r: x.r, ms: x.ms })), start: 0, to: 'home', act: null, rest: leg.rest };
  assert.deepEqual(cleanRow(row), row);
  assert.equal(rowLeft(row, 0), road.length * ROW_MS, 'the legs to come are in the time left');
  assert.equal(cleanRow({ ...row, to: 'out' }).rest, undefined, 'only a row home goes in legs');
  assert.equal(cleanRow({ ...row, rest: -3 }).rest, undefined);
  assert.equal(cleanRow({ ...row, rest: 1e9 }).rest, undefined);
});

test('set ashore from the water: the nearest land, a landing first', () => {
  assert.deepEqual(ashoreFrom({ q: 3, r: -2 }, coast), { q: 3, r: -2 }, 'on land already');
  const near = ashoreFrom({ q: 3, r: 1 }, coast);
  assert.equal(near.r, 0);
  const off = ashoreFrom({ q: 3, r: 4 }, coast);
  assert.equal(off.r, 0, 'from open sea too');
  assert.ok(isLanding(coast(off.q, off.r), [coast(off.q, off.r + 1)]));
  assert.equal(ashoreFrom({ q: 3, r: 30 }, coast), undefined, 'no land within reach');
  assert.equal(ashoreFrom(undefined, coast), undefined);
});

test('the save keeps a storm\'s mark only while the boat is out', () => {
  const base = { id: 'f1', kind: 'fishing', cond: 95, worn: 0, q: 0, r: 2, home: { q: 0, r: 0 }, crew: 'a', name: '' };
  assert.equal(cleanFleet([{ ...base, storm: '7:123456' }])[0].storm, '7:123456');
  assert.equal(cleanFleet([{ ...base, storm: '-1:1800000' }])[0].storm, '-1:1800000', 'one put down by hand');
  assert.equal(cleanFleet([{ ...base, q: 0, r: 0, storm: '7:123456' }])[0].storm, undefined, 'not on its landing');
  assert.equal(cleanFleet([{ ...base, storm: '<b>' }])[0].storm, undefined);
  assert.equal(cleanFleet([{ ...base, storm: 7 }])[0].storm, undefined);
  assert.equal(cleanFleet([{ ...base, held: 'melvorD:Raw_Shark' }])[0].held, 'melvorD:Raw_Shark', 'and what a storm stopped');
  assert.equal(cleanFleet([{ ...base, q: 0, r: 0, held: 'melvorD:Raw_Shark' }])[0].held, undefined);
  assert.equal(cleanFleet([{ ...base, crew: null, held: 'melvorD:Raw_Shark' }])[0].held, undefined);
  assert.equal(cleanFleet([{ ...base, kind: 'tender', held: 'melvorD:Raw_Shark' }])[0].held, undefined);
  assert.equal(cleanFleet([{ ...base, held: '<b>' }])[0].held, undefined);
});
