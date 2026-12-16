import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WALK_MS, hexMs, findRoad, findRoadToAny, roadMs, roadPack, walkAt, nextAt, folkStepCost, sortPlaces, cleanWalk, cleanWalks, WALKS_MAX, ROAD_MAX, repaceRest, holdWalk, resumeWalk, hungryAt, enteredAt, eatFound, FOUND_MAX, menuPlace } from '../src/walk-model.mjs';

test('an open menu goes under its button, above it when there is more room there, and never past the screen', () => {
  assert.deepEqual(menuPlace({ top: 100, bottom: 140 }, 200, 667), { top: 144, height: 200 });
  assert.deepEqual(menuPlace({ top: 500, bottom: 540 }, 200, 667), { top: 296, height: 200 });
  assert.deepEqual(menuPlace({ top: 500, bottom: 540 }, 600, 667), { top: 8, height: 488 });
  assert.deepEqual(menuPlace({ top: 200, bottom: 240 }, 600, 667), { top: 244, height: 415 });
});
import { stepCost } from '../src/stores-model.mjs';
import { foodShare } from '../src/crew-model.mjs';
import { stepMs } from '../src/clock-model.mjs';
import { SAVE_VERSION, defaultSave, loadSave, serializeSave } from '../src/voyage-model.mjs';

/** A little map: '.' grassland, 'h' highlands, 's' snow, '~' water, '?' unknown. Row r, column q. */
const mapOf = (rows) => (q, r) => {
  const c = rows[r]?.[q];
  return c === '.' ? 'grasslands' : c === 'h' ? 'highlands' : c === 's' ? 'snowlands' : undefined;
};

test('walk: a hex takes your time on foot without a mount, by its ground', () => {
  assert.equal(WALK_MS, 6 * 60 * 1000);
  for (const cls of ['grasslands', 'desert', 'mountain', 'snowlands', 'lavalands', 'swamplands']) {
    assert.equal(hexMs(cls), stepMs({ cls }), cls);
  }
});

test('walk: the road goes round water and unknown ground, and takes the quicker way', () => {
  const ground = mapOf([
    '.....',
    '.~~~.',
    '.?h..',
    '.....',
  ]);
  const road = findRoad({ q: 0, r: 0 }, { q: 4, r: 0 }, ground);
  assert.deepEqual(road.map((s) => [s.q, s.r]), [[1, 0], [2, 0], [3, 0], [4, 0]]);
  assert.equal(roadMs(road), 4 * WALK_MS);
  // Through the highlands (1.5) or round them on grass: the grass is quicker.
  const round = findRoad({ q: 0, r: 2 }, { q: 3, r: 2 }, ground);
  assert.ok(round.every((s) => s.cls === 'grasslands'));
  assert.equal(findRoad({ q: 0, r: 0 }, { q: 1, r: 1 }, ground), undefined, 'water is no road');
  assert.equal(findRoad({ q: 0, r: 0 }, { q: 1, r: 2 }, ground), undefined, 'nor is ground nobody knows');
  assert.deepEqual(findRoad({ q: 2, r: 3 }, { q: 2, r: 3 }, ground), []);
  assert.equal(findRoad(null, { q: 0, r: 0 }, ground), undefined);
});

test('walk: an island far away has no road, and the search stops at its limit', () => {
  const ground = mapOf(['...~...']);
  assert.equal(findRoad({ q: 0, r: 0 }, { q: 6, r: 0 }, ground), undefined);
  const wide = (q, r) => (Math.abs(q) < 60 && Math.abs(r) < 60 ? 'grasslands' : undefined);
  assert.equal(findRoad({ q: 0, r: 0 }, { q: 50, r: 0 }, wide, { limit: 20 }), undefined);
  assert.equal(findRoad({ q: 0, r: 0 }, { q: 50, r: 0 }, wide).length, 50);
});

test('walk: one search finds the quickest of several ends', () => {
  const ground = mapOf(['.....', '.~~~.', '..h..']);
  const near = { q: 2, r: 0 };
  const far = { q: 4, r: 2 };
  assert.deepEqual(findRoadToAny({ q: 0, r: 0 }, [far, near], ground).map((s) => [s.q, s.r]), [[1, 0], [2, 0]]);
  assert.deepEqual(findRoadToAny({ q: 2, r: 0 }, [far, near], ground), [], 'already at one');
  assert.deepEqual(findRoadToAny({ q: 0, r: 0 }, [{ q: 2, r: 1 }, near], ground).at(-1), findRoad({ q: 0, r: 0 }, near, ground).at(-1), 'water is no end');
  assert.equal(findRoadToAny({ q: 0, r: 0 }, [{ q: 2, r: 1 }], ground), undefined, 'no end on land');
  assert.equal(findRoadToAny({ q: 0, r: 0 }, [], ground), undefined);
  assert.equal(findRoadToAny(mapOf(['...~...'])(0, 0) && { q: 0, r: 0 }, [{ q: 6, r: 0 }], mapOf(['...~...'])), undefined, 'an island has no road');
});

test('walk: what the road eats is the sum of its hexes', () => {
  const road = [{ q: 1, r: 0, cls: 'grasslands', ms: 1 }, { q: 2, r: 0, cls: 'highlands', ms: 1 }];
  const pack = roadPack(road, (s) => ({ food: 20, fuel: s.cls === 'highlands' ? 1 : 0.5 }));
  assert.deepEqual(pack, { food: 40, fuel: 1.5 });
  assert.deepEqual(roadPack([], () => ({ food: 1, fuel: 1 })), { food: 0, fuel: 0 });
});

test('walk: where the Folk is at a moment, and when it arrives', () => {
  const walk = { from: { q: 0, r: 0 }, start: 1000, road: [{ q: 1, r: 0, ms: 100 }, { q: 2, r: 0, ms: 150 }] };
  assert.deepEqual(walkAt(walk, 1000), { reached: 0, at: { q: 0, r: 0 }, left: 250, done: false });
  assert.deepEqual(walkAt(walk, 1099), { reached: 0, at: { q: 0, r: 0 }, left: 151, done: false });
  assert.deepEqual(walkAt(walk, 1100), { reached: 1, at: { q: 1, r: 0 }, left: 150, done: false });
  assert.deepEqual(walkAt(walk, 1250), { reached: 2, at: { q: 2, r: 0 }, left: 0, done: true });
  assert.deepEqual(walkAt(walk, 99999), { reached: 2, at: { q: 2, r: 0 }, left: 0, done: true });
  assert.equal(walkAt(walk, 0).reached, 0, 'a clock before the start stays at the start');
});

test('walk: the next hex comes when its time is walked, and nothing after the last', () => {
  const walk = { from: { q: 0, r: 0 }, start: 1000, road: [{ q: 1, r: 0, ms: 100 }, { q: 2, r: 0, ms: 150 }] };
  assert.equal(nextAt(walk, 1000), 1100);
  assert.equal(nextAt(walk, 1099), 1100);
  assert.equal(nextAt(walk, 1100), 1250);
  assert.equal(nextAt(walk, 1250), undefined);
});

test('walk: a Folk alone eats its rank\'s share of your food and burns your fuel', () => {
  const yours = stepCost({ cls: 'highlands' }, 1, 0);
  assert.deepEqual(folkStepCost(yours, foodShare('Middle')), yours);
  assert.deepEqual(folkStepCost(yours, foodShare('Newbie')), { food: Math.round(yours.food / 2), fuel: yours.fuel });
  assert.equal(folkStepCost(yours, foodShare('Expert')).food, Math.round(yours.food * 1.5));
  assert.deepEqual(folkStepCost(undefined, 1), { food: 0, fuel: 0 });
  // Snowlands cost twice the easy ground, as yours do.
  const snow = folkStepCost(stepCost({ cls: 'snowlands' }, 1, 0), 1);
  const grass = folkStepCost(stepCost({ cls: 'grasslands' }, 1, 0), 1);
  assert.equal(snow.food, grass.food * 2);
});

test('walk: places it can reach come first, quickest first; then the ones across water, nearest first', () => {
  const step = (ms) => ({ q: 0, r: 0, cls: 'grasslands', ms });
  const list = [
    { id: 'far-water', road: undefined, distance: 9 },
    { id: 'slow', road: [step(300), step(300)], distance: 2 },
    { id: 'near-water', road: undefined, distance: 3 },
    { id: 'quick', road: [step(100), step(100), step(100)], distance: 3 },
  ];
  assert.deepEqual(sortPlaces(list).map((p) => p.id), ['quick', 'slow', 'near-water', 'far-water']);
  assert.deepEqual(sortPlaces(undefined), []);
});

test('walk: a saved walk keeps what it needs and drops junk', () => {
  const good = { from: { q: 1, r: 2 }, start: 5, road: [{ q: 2, r: 2, cls: 'grasslands', ms: 360000.4 }], skillId: 'melvorD:Mining', actionId: 'melvorD:Iron_Ore', extra: 1 };
  assert.deepEqual(cleanWalk(good), { from: { q: 1, r: 2 }, start: 5, road: [{ q: 2, r: 2, cls: 'grasslands', ms: 360000 }], skillId: 'melvorD:Mining', actionId: 'melvorD:Iron_Ore' });
  assert.equal(cleanWalk({ ...good, skillId: 3 }).skillId, null);
  assert.equal(cleanWalk({ ...good, holder: 'f2' }).holder, 'f2');
  assert.equal('holder' in cleanWalk({ ...good, holder: 7 }), false);
  for (const bad of [null, 'x', { ...good, from: { q: 1.5, r: 0 } }, { ...good, start: -1 }, { ...good, road: [] }, { ...good, road: [{ q: 1, r: 1, cls: '', ms: 5 }] }, { ...good, road: [{ q: 1, r: 1, cls: 'x', ms: 0 }] }]) {
    assert.equal(cleanWalk(bad), undefined);
  }
  assert.equal(cleanWalk({ ...good, road: Array.from({ length: ROAD_MAX + 5 }, (_, i) => ({ q: i, r: 0, cls: 'grasslands', ms: 1 })) }).road.length, ROAD_MAX);
  assert.deepEqual(cleanWalks({ a: good, b: { from: 1 } }), { a: cleanWalk(good) });
  for (const junk of [null, [good], 'x']) assert.deepEqual(cleanWalks(junk), {});
  const many = Object.fromEntries(Array.from({ length: WALKS_MAX + 3 }, (_, i) => [`f${i}`, good]));
  assert.equal(Object.keys(cleanWalks(many)).length, WALKS_MAX);
});

test('save v20: nobody walks yet, and a walk survives a save', () => {
  assert.ok(SAVE_VERSION >= 20);
  assert.deepEqual(defaultSave().walks, {});
  const v19 = { ...JSON.parse(serializeSave(defaultSave())), v: 19 };
  delete v19.walks;
  const { save, report } = loadSave(JSON.stringify(v19));
  // Every step from 19 on runs; later versions add their own steps after these.
  assert.deepEqual(report.applied, Array.from({ length: SAVE_VERSION - 19 }, (_, i) => 19 + i));
  assert.deepEqual(save.walks, {});
  const walks = { a: { from: { q: 0, r: 0 }, start: 1, road: [{ q: 1, r: 0, cls: 'grasslands', ms: 360000 }], skillId: null } };
  assert.deepEqual(loadSave(serializeSave({ ...defaultSave(), walks })).save.walks, walks);
  for (const junk of [null, [1], 'x']) assert.deepEqual(loadSave(serializeSave({ ...defaultSave(), walks: junk })).save.walks, {});
});

test('walks: a trait learned on the road times the rest of it again, from the hex after the one being crossed', () => {
  const g = hexMs('grasslands');
  const h = hexMs('highlands');
  const walk = { from: { q: 0, r: 0 }, start: 1000, skillId: null, road: [
    { q: 0, r: 1, cls: 'grasslands', ms: g }, { q: 0, r: 2, cls: 'grasslands', ms: g }, { q: 0, r: 3, cls: 'highlands', ms: h }, { q: 0, r: 4, cls: 'grasslands', ms: g },
  ] };
  const seen = [];
  const fast = (rest, at) => { seen.push(at); return rest.map((s) => ({ ...s, ms: s.ms / 2 })); };
  // Halfway through the second hex: the first two keep their times, the last two go at double speed.
  const next = repaceRest(walk, 1000 + g * 1.5, fast);
  assert.deepEqual(next.road.map((s) => s.ms), [g, g, h / 2, g / 2]);
  assert.deepEqual(seen, [1000 + 2 * g]);
  assert.equal(walkAt(next, 1000 + g * 1.5).reached, 1, 'where it stands does not change');
  // A trait lost: the rest goes back to its ground's time.
  const slow = { ...walk, road: walk.road.map((s) => ({ ...s, ms: s.ms * 2 })) };
  assert.deepEqual(repaceRest(slow, 1000, (rest) => rest).road.map((s) => s.ms), [g * 2, g, h, g]);
  // Arrived, or on its last hex: nothing to time.
  assert.equal(repaceRest(walk, 1e12, fast), walk);
  assert.equal(repaceRest(walk, 1000 + 3 * g + h + 1, fast), walk);
});

test('walk: a band holds the walk on the hex it was met, and it goes on from where it stood', () => {
  const road = [{ q: 1, r: 0, cls: 'grasslands', ms: 100 }, { q: 2, r: 0, cls: 'desert', ms: 150 }, { q: 3, r: 0, cls: 'desert', ms: 150 }];
  const w = { from: { q: 0, r: 0 }, road, start: 1000, skillId: null };
  assert.equal(enteredAt(w, 0), 1100);
  assert.equal(enteredAt(w, 1), 1250);
  const held = holdWalk(w, enteredAt(w, 1));
  assert.equal(holdWalk(held, 9999).held, 1250, 'held once');
  assert.deepEqual(walkAt(held, 99999).at, { q: 2, r: 0 }, 'it stands still while the band waits');
  assert.equal(walkAt(held, 99999).done, false);
  assert.equal(nextAt(held, 2000), undefined, 'nothing is due while held');
  const on = resumeWalk(held, 5000);
  assert.equal(on.held, undefined);
  assert.equal(on.start, 1000 + (5000 - 1250));
  assert.deepEqual(walkAt(on, 5000).at, { q: 2, r: 0 }, 'it goes on from the hex it stood on');
  assert.equal(nextAt(on, 5000), 5000 + 150);
  const ran = resumeWalk(held, 5000, { extraMs: 150 });
  assert.equal(nextAt(ran, 5000), 5000 + 300, 'Run: the next hex\'s time again');
  assert.equal(resumeWalk(w, 5000), w, 'a walk not held stays');
});

test('walk: a band\'s take leaves the road\'s last hexes hungry, kept through a save', () => {
  const road = [1, 2, 3, 4].map((q) => ({ q, r: 0, cls: 'desert', ms: 100 }));
  const w = holdWalk({ from: { q: 0, r: 0 }, road, start: 0, skillId: null }, 100);
  const on = resumeWalk(w, 200, { hungry: 2 });
  assert.equal(on.hungry, 2);
  assert.deepEqual([0, 1, 2, 3].map((i) => hungryAt(on, i)), [false, false, true, true]);
  assert.equal(resumeWalk(holdWalk(on, 300), 400, { hungry: 9 }).hungry, 4, 'never more than the road');
  assert.equal(hungryAt({ road }, 3), false);
  const kept = cleanWalk({ ...on, held: 300, seen: 2 });
  assert.equal(kept.hungry, 2);
  assert.equal(kept.held, 300);
  assert.equal(kept.seen, 2);
  assert.equal(cleanWalk({ ...on, hungry: 99, seen: 99 }).hungry, 4);
  assert.equal(cleanWalk({ ...on, seen: 99 }).seen, 4);
  assert.equal(cleanWalk({ ...on, held: -5 }).held, undefined, 'a hold before the start is junk');
  assert.equal(cleanWalk({ ...on, hungry: 1.5, seen: -1 }).hungry, undefined);
});

test('walk: the card lent for the road is kept on the walk as it set off', () => {
  const road = [{ q: 1, r: 0, cls: 'desert', ms: 100 }];
  const w = { from: { q: 0, r: 0 }, road, start: 0, skillId: null };
  assert.equal(cleanWalk({ ...w, lent: 'drive' }).lent, 'drive');
  assert.equal(cleanWalk(w).lent, undefined);
  for (const junk of ['', 'a b', 5, 'x'.repeat(41), '<b>']) assert.equal(cleanWalk({ ...w, lent: junk }).lent, undefined, String(junk));
});

test('a walk keeps the food it foraged, a whole number, and a hungry hex eats it only when there is enough', () => {
  const w = { from: { q: 0, r: 0 }, start: 5, road: [{ q: 1, r: 0, cls: 'grasslands', ms: 360000 }], skillId: null };
  assert.equal(cleanWalk({ ...w, found: 12.7 }).found, 12);
  assert.equal('found' in cleanWalk({ ...w, found: 0 }), false, 'none kept: nothing saved');
  assert.equal('found' in cleanWalk({ ...w, found: -3 }), false);
  assert.equal('found' in cleanWalk({ ...w, found: 'lots' }), false);
  assert.equal(cleanWalk({ ...w, found: 1e9 }).found, FOUND_MAX);
  assert.deepEqual(eatFound(30, 20), { found: 10, fed: true });
  assert.deepEqual(eatFound(20, 20), { found: 0, fed: true });
  assert.deepEqual(eatFound(19, 20), { found: 19, fed: false }, 'too little: hungry, and it keeps what it has');
  assert.deepEqual(eatFound(undefined, 20), { found: 0, fed: false });
  assert.deepEqual(eatFound(50, 0), { found: 50, fed: false }, 'a meal of nothing feeds nothing');
});

test('the Abyss: a walk keeps its map, and where it stands carries it; an old walk is on the world map', () => {
  const road = [{ q: 1, r: 0, cls: 'grasslands', ms: 1000 }, { q: 2, r: 0, cls: 'grasslands', ms: 1000 }];
  const w = cleanWalk({ from: { q: 0, r: 0, m: 'abyss' }, road, start: 0, skillId: null, m: 'abyss' });
  assert.equal(w.m, 'abyss');
  assert.deepEqual(w.from, { q: 0, r: 0 }, 'the hexes are bare numbers on the walk\'s map');
  assert.deepEqual(walkAt(w, 0).at, { q: 0, r: 0, m: 'abyss' });
  assert.deepEqual(walkAt(w, 1500).at, { q: 1, r: 0, m: 'abyss' });
  const old = cleanWalk({ from: { q: 0, r: 0 }, road, start: 0, skillId: null });
  assert.equal(old.m, undefined);
  assert.deepEqual(walkAt(old, 1500).at, { q: 1, r: 0 });
  assert.equal(cleanWalk({ from: { q: 0, r: 0 }, road, start: 0, skillId: null, m: 'moon' }).m, undefined, 'only the Abyss is another map');
  const held = holdWalk(w, 1500);
  assert.equal(cleanWalk(resumeWalk(held, 2000)).m, 'abyss', 'a band does not lose the map');
  assert.equal(cleanWalks({ a: w }).a.m, 'abyss');
});
