import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as S from '../src/story-model.mjs';
import { SAVE_VERSION, defaultSave, loadSave, serializeSave } from '../src/voyage-model.mjs';

const hexes = JSON.parse(readFileSync(new URL('../data/hex_terrain.json', import.meta.url), 'utf8')).hexes;
const OPEN = { level: 15, hull: 1 };
/** Notes each event in turn and settles after each; returns the story and everything paid. */
const play = (s, evs, ctx = {}) => {
  const paid = [];
  for (const ev of evs) {
    s = S.note(s, ev, ctx).story;
    const r = S.settle(s, ctx);
    s = r.story;
    paid.push(...r.paid.map((p) => p.id));
  }
  return { s, paid };
};
const WEEK_EVENTS = [{ k: 'trade' }, { k: 'load', food: true, fuel: true }, { k: 'steps', land: 10, sea: 0 },
  { k: 'steps', land: 0, sea: 3, own: true }, { k: 'fight' }, { k: 'notice' }, { k: 'cargo' }];

test('a new story shows the first lesson and pays the week in order, one lesson at a time', () => {
  let s = S.defaultStory();
  assert.equal(S.weekStep(s), 'p1');
  const { s: done, paid } = play(s, WEEK_EVENTS);
  assert.deepEqual(paid, S.WEEK);
  assert.ok(S.weekClosed(done));
  for (const id of S.WEEK) assert.equal(done.st[id], 'paid');
});

test('a later lesson done early waits, then is paid when it is reached, reward and all', () => {
  let { s, paid } = play(S.defaultStory(), [{ k: 'cargo' }, { k: 'notice' }]);
  assert.deepEqual(paid, []);
  assert.equal(S.weekStep(s), 'p1');
  assert.ok(s.got.p7 && s.got.p6);
  ({ s, paid } = play(s, WEEK_EVENTS.slice(0, 5)));
  assert.deepEqual(paid, ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7']);
});

test('ten hexes count only once the lesson is shown; sea hexes in your own vessel count from the start', () => {
  let s = S.note(S.defaultStory(), { k: 'steps', land: 8, sea: 4, own: true }).story;
  assert.equal(s.prog.p3, undefined, 'p3 waits for its turn');
  assert.ok(s.got.p4, 'p4 counts early');
  s = play(s, [{ k: 'trade' }, { k: 'load', food: true, fuel: true }]).s;
  assert.equal(S.weekStep(s), 'p3');
  s = play(s, [{ k: 'steps', land: 6, sea: 0 }]).s;
  assert.equal(s.prog.p3, 6);
  const r = play(s, [{ k: 'steps', land: 3, sea: 9 }]);
  assert.deepEqual(r.paid, ['p3', 'p4']);
  assert.equal(r.s.prog.p3, 10, 'capped at the need');
});

test('sea hexes in a boat that is not yours, and a load of only one kind, earn nothing', () => {
  const s = S.note(S.note(S.defaultStory(), { k: 'steps', land: 0, sea: 5, own: false }).story, { k: 'load', food: true, fuel: false }).story;
  assert.equal(s.got.p4, undefined);
  assert.equal(s.got.p2, undefined);
  assert.equal(s.prog.p2, S.FOOD);
  assert.deepEqual(S.pill(s, {}), { kind: 'week', id: 'p1', n: 1, of: 7, prog: 0, need: 1 });
});

test('food and fuel may come in two loads, in either order; the same kind twice is still one', () => {
  let s = S.note(S.defaultStory(), { k: 'load', fuel: true }).story;
  s = S.note(s, { k: 'load', fuel: true }).story;
  assert.equal(s.got.p2, undefined);
  s = play(s, [{ k: 'trade' }]).s;
  assert.equal(S.pill(s, {}).prog, 1);
  assert.deepEqual(play(s, [{ k: 'load', food: true }]).paid, ['p2']);
});

test('the input story is never changed', () => {
  const s = S.defaultStory();
  const before = JSON.stringify(s);
  S.note(s, { k: 'trade' });
  S.settle(S.note(s, { k: 'trade' }).story);
  S.skipWeek(s);
  S.seed(s, { trade: true });
  assert.equal(JSON.stringify(s), before);
});

test('an older save closes the lessons it already shows with no pay, once', () => {
  let s = S.seed(S.defaultStory(), { trade: true, stores: false, hexes: true, vessel: true, met: true, hand: false, deliver: true });
  assert.deepEqual(Object.entries(s.st).sort(), [['p1', 'hist'], ['p3', 'hist'], ['p4', 'hist'], ['p5', 'hist'], ['p7', 'hist']]);
  assert.equal(S.weekStep(s), 'p2');
  const again = S.seed({ ...s, st: {} }, { trade: true });
  assert.deepEqual(again.st, {}, 'seeded only on the first load');
  const { paid } = play(s, [{ k: 'load', food: true, fuel: true }, { k: 'notice' }]);
  assert.deepEqual(paid, ['p2', 'p6']);
});

test('a save that shows all seven closes the week quietly', () => {
  const s = S.seed(S.defaultStory(), { trade: true, stores: true, hexes: true, vessel: true, met: true, hand: true, deliver: true });
  assert.ok(S.weekClosed(s));
  assert.equal(S.settle(s).paid.length, 0);
});

test('Skip closes the open lessons unpaid and keeps the paid ones', () => {
  let s = play(S.defaultStory(), [{ k: 'trade' }]).s;
  s = S.note(s, { k: 'notice' }).story;
  s = S.skipWeek(s);
  assert.equal(s.st.p1, 'paid');
  for (const id of S.WEEK.slice(1)) assert.equal(s.st[id], 'skip');
  assert.equal(s.got.p6, undefined, 'no back pay for an earned lesson skipped');
  assert.equal(S.settle(s).paid.length, 0);
});

test('a lesson the settings switch off closes itself with no pay when reached', () => {
  const r = S.settle(S.defaultStory(), { off: new Set(['p1', 'p2']) });
  assert.deepEqual(r.closed, ['p1', 'p2']);
  assert.equal(S.weekStep(r.story), 'p3');
});

test('Act I opens at Voyage 15 with a vessel once the sixth lesson is closed, and stays open', () => {
  let s = play(S.defaultStory(), WEEK_EVENTS.slice(0, 5)).s;
  assert.equal(S.act1Open(s, OPEN), false, 'p6 still open');
  s = play(s, [{ k: 'notice' }]).s;
  assert.equal(S.weekStep(s), 'p7', 'Day 7 may trail');
  assert.equal(S.act1Open(s, { level: 14, hull: 1 }), false);
  assert.equal(S.act1Open(s, { level: 15, hull: 0 }), false);
  assert.equal(S.act1Open(s, OPEN), true);
  s = S.settle(s, OPEN).story;
  assert.ok(s.open1);
  assert.equal(S.act1Open(s, { level: 15, hull: 0 }), true, 'selling the boat does not shut the act');
  assert.equal(S.act1Open(S.skipWeek(S.defaultStory()), OPEN), true, 'a skipped week opens it too');
});

test('Act I plays in order: a place counts only for the step shown, known, and the tickets only at Old Village', () => {
  let s = S.settle(S.skipWeek(S.defaultStory()), OPEN).story;
  assert.equal(S.act1Step(s, OPEN), 'i1');
  let r = play(s, [{ k: 'at', poi: 'BeaconPort', known: true }, { k: 'tickets', poi: 'OldVillage' }], OPEN);
  assert.deepEqual(r.paid, [], 'later steps never count early');
  r = play(r.s, [{ k: 'at', poi: 'BeginningPort', known: false }], OPEN);
  assert.deepEqual(r.paid, [], 'an unknown port does not count');
  r = play(r.s, [{ k: 'at', poi: 'BeginningPort', known: true }, { k: 'tickets', poi: 'BeginningPort' }], OPEN);
  assert.deepEqual(r.paid, ['i1']);
  r = play(r.s, [{ k: 'tickets', poi: 'OldVillage' }, { k: 'at', poi: 'BeaconPort', known: true }, { k: 'kit' }], OPEN);
  assert.deepEqual(r.paid, ['i2', 'i3', 'i4']);
  assert.equal(S.act1Step(r.s, OPEN), null);
});

test('Act I never moves while its door is shut', () => {
  const s = S.defaultStory();
  const r = play(s, [{ k: 'at', poi: 'BeginningPort', known: true }], OPEN);
  assert.deepEqual(r.paid, []);
  assert.equal(r.s.got.i1, undefined);
});

test('the yard note takes 200,000 GP off the longboat once, after I.4, and nothing else', () => {
  let s = S.defaultStory();
  assert.equal(S.yardOff(s, 'longboat'), 0);
  s = { ...S.cleanStory(s), st: { i4: 'paid' } };
  assert.equal(S.yardOff(s, 'longboat'), 200000);
  assert.equal(S.yardOff(s, 'brig'), 0);
  s = S.useYard(s);
  assert.equal(S.yardOff(s, 'longboat'), 0);
});

test('paying I.4 clears the passage link; the pill prefers Act I over a trailing Day 7', () => {
  let s = play(S.defaultStory(), WEEK_EVENTS.slice(0, 6)).s;
  assert.deepEqual(S.pill(s, OPEN), { kind: 'act', act: 1, id: 'i1', n: 1, of: 4 });
  assert.equal(S.pill(s, { level: 1, hull: 0 }).id, 'p7', 'a door never opened shows Day 7');
  s = S.setPass(s, 'fare_kit');
  assert.equal(s.pass, 'fare_kit');
  s = play(s, [{ k: 'at', poi: 'BeginningPort', known: true }, { k: 'tickets', poi: 'OldVillage' },
    { k: 'at', poi: 'BeaconPort', known: true }, { k: 'kit' }], OPEN).s;
  assert.equal(s.pass, null);
});

test('the pill: counted lessons show their progress, the shut door its level, then the next act\'s door', () => {
  let s = play(S.defaultStory(), WEEK_EVENTS.slice(0, 2)).s;
  s = S.note(s, { k: 'steps', land: 4, sea: 0 }).story;
  assert.deepEqual(S.pill(s, {}), { kind: 'week', id: 'p3', n: 3, of: 7, prog: 4, need: 10 });
  s = S.skipWeek(s);
  assert.deepEqual(S.pill(s, { level: 3, hull: 0 }), { kind: 'wait', act: 1, level: 15, hull: 1 });
  s = play(S.settle(s, OPEN).story, [{ k: 'at', poi: 'BeginningPort', known: true }, { k: 'tickets', poi: 'OldVillage' },
    { k: 'at', poi: 'BeaconPort', known: true }, { k: 'kit' }], OPEN).s;
  assert.deepEqual(S.pill(s, OPEN), { kind: 'wait', act: 2, level: 30, hull: 2, board: false }, 'then Act II\'s door');
});

test('the ledger marks each step done, past, now, ready or later', () => {
  let s = S.seed(S.defaultStory(), { trade: true });
  s = S.note(s, { k: 'cargo' }).story;
  const l = S.ledger(s, {});
  assert.deepEqual(l.week.map((r) => r.state), ['past', 'now', 'later', 'later', 'later', 'later', 'ready']);
  assert.equal(l.week[0].how, 'hist');
  assert.deepEqual(l.act1, []);
});

test('cleanStory keeps good fields and drops the rest', () => {
  const raw = { st: { p1: 'paid', p2: 'bogus', zz: 'paid' }, got: { p3: true, p1: true, p4: 'yes' }, prog: { p2: 9, p3: 99, p4: -1, x: 2 },
    skip: 1, seeded: true, open1: true, pass: 'fare_kit', yard: false, pend: [{ item: 'melvorD:Shrimp', n: 3 }, { gp: 0 }, null, { gp: 50 }] };
  const s = S.cleanStory(raw);
  assert.deepEqual(s.st, { p1: 'paid' });
  assert.deepEqual(s.got, { p3: true }, 'a closed step is never also earned');
  assert.deepEqual(s.prog, { p3: 10, p2: 3 });
  assert.equal(s.skip, false);
  assert.equal(s.pass, 'fare_kit');
  assert.deepEqual(s.pend, [{ item: 'melvorD:Shrimp', n: 3 }, { gp: 50 }]);
  assert.deepEqual(S.cleanStory(undefined), S.defaultStory());
  assert.deepEqual(S.cleanStory(JSON.parse(JSON.stringify(s))), s, 'round trip');
});

test('pending grants queue for a full bank and come back once', () => {
  let s = S.queue(S.defaultStory(), [{ item: 'melvorD:Normal_Logs', n: 25 }, { yard: 5 }]);
  assert.deepEqual(s.pend, [{ item: 'melvorD:Normal_Logs', n: 25 }], 'the yard note lives in the record: it never waits');
  const r = S.unqueue(s);
  assert.equal(r.pend.length, 1);
  assert.deepEqual(r.story.pend, []);
});

test("Act I's places and Kit's route exist on the map, and every reward is a sane grant", () => {
  const pois = new Set(hexes.filter((h) => h.poi !== undefined).map((h) => h.poi));
  for (const p of [...Object.values(S.PLACES), S.KIT.from, S.KIT.to]) assert.ok(pois.has(p), p);
  for (const id of [...S.WEEK, ...S.ACT1]) {
    assert.ok(Array.isArray(S.REWARDS[id]), id);
    for (const g of S.grantsFor(S.withSeed(S.defaultStory(), 12345), id)) assert.equal(Object.keys(g).filter((k) => k !== 'n').length, 1, `${id} ${JSON.stringify(g)}`);
  }
});

test("Act I pays a quarter to a half of each of the longboat's goods, rolled once per character", async () => {
  const { UPGRADES } = await import('../src/ship-model.mjs');
  const bill = new Map(UPGRADES.longboat.items.map((x) => [x.id, x.quantity]));
  const shares = S.ACT1.flatMap((id) => S.REWARDS[id].filter((g) => g.lo !== undefined));
  assert.deepEqual(shares.map((g) => g.item).sort(), [...bill.keys()].sort(), 'every good of the bill, once');
  for (const g of shares) {
    assert.equal(g.lo, Math.ceil(bill.get(g.item) / 4), `${g.item} lo`);
    assert.equal(g.hi, Math.floor(bill.get(g.item) / 2), `${g.item} hi`);
  }
  const seen = new Map();
  for (let n = 1; n <= 400; n++) {
    const s = S.withSeed(S.defaultStory(), n * 7919);
    for (const id of S.ACT1) {
      for (const [i, g] of S.grantsFor(s, id).entries()) {
        const r = S.REWARDS[id][i];
        if (r.lo === undefined) continue;
        assert.ok(Number.isInteger(g.n) && g.n >= r.lo && g.n <= r.hi, `${id} ${g.n}`);
        const k = `${id}.${i}`;
        if (!seen.has(k)) seen.set(k, new Set());
        seen.get(k).add(g.n);
      }
    }
  }
  for (const [k, v] of seen) {
    const r = S.REWARDS[k.split('.')[0]][Number(k.split('.')[1])];
    assert.ok(v.has(r.lo) && v.has(r.hi), `${k} reaches both ends`);
  }
});

test("the roll seed is set once, kept through a save, and the same seed pays the same", () => {
  const s = S.withSeed(S.defaultStory(), 987654);
  assert.equal(s.seed, 987654);
  assert.equal(S.withSeed(s, 5).seed, 987654, 'never rolled again');
  assert.equal(S.cleanStory(JSON.parse(JSON.stringify(s))).seed, 987654);
  assert.equal(S.cleanStory({ seed: -3 }).seed, 0);
  assert.deepEqual(S.grantsFor(s, 'i1'), S.grantsFor(S.cleanStory(s), 'i1'));
  // What settle pays is what the card showed.
  let t = { ...s, open1: true, st: { ...Object.fromEntries(S.WEEK.map((id) => [id, 'skip'])) }, skip: true, got: { i1: true } };
  t = S.cleanStory(t);
  const r = S.settle(t, OPEN);
  assert.deepEqual(r.paid.find((p) => p.id === 'i1').grants, S.grantsFor(s, 'i1'));
});

test('the save (v39): a story record, an older save starts with an empty one, and it survives a save and load', () => {
  assert.ok(SAVE_VERSION >= 39);
  assert.deepEqual(defaultSave().story, {});
  const old = { ...defaultSave(), v: 38 };
  delete old.story;
  const { save, report } = loadSave(JSON.stringify(old));
  assert.deepEqual(save.story, {});
  assert.equal(report.applied[0], 38);
  const story = S.settle(S.note(S.defaultStory(), { k: 'trade' }).story).story;
  const again = loadSave(serializeSave({ ...defaultSave(), story })).save;
  assert.deepEqual(S.cleanStory(again.story), story);
  assert.deepEqual(loadSave(serializeSave({ ...defaultSave(), story: 'junk' })).save.story, {});
});

// ---- Act II, the Long Run ---------------------------------------------------------------------------------------------
const ACT1_DONE = () => S.cleanStory({ ...S.withSeed(S.defaultStory(), 4242), skip: true, open1: true,
  st: { ...Object.fromEntries(S.WEEK.map((id) => [id, 'skip'])), i1: 'paid', i2: 'paid', i3: 'paid', i4: 'paid' } });
const OPEN2 = { level: 30, hull: 2, board: true };

test("Act II's door: Act I done, Voyage 30, a longboat and the home board open; once open it stays", () => {
  const s = ACT1_DONE();
  assert.equal(S.act2Open(s, { level: 29, hull: 2, board: true }), false);
  assert.equal(S.act2Open(s, { level: 30, hull: 1, board: true }), false);
  assert.equal(S.act2Open(s, { level: 30, hull: 2, board: false }), false);
  assert.equal(S.act2Open(S.cleanStory({ ...s, st: { ...s.st, i4: undefined } }), OPEN2), false, 'Act I first');
  assert.deepEqual(S.pill(s, { level: 30, hull: 2, board: false }), { kind: 'wait', act: 2, level: 30, hull: 2, board: false });
  const r = S.settle(s, OPEN2);
  assert.equal(r.story.open2, true);
  assert.equal(S.act2Step(r.story, { level: 1, hull: 0, board: false }), 'ii1', 'stays open');
  assert.deepEqual(S.pill(r.story, OPEN2), { kind: 'act', act: 2, id: 'ii1', n: 1, of: 5 });
});

test("Act II's steps count only while shown, in order, and pay a share of the brig's goods", async () => {
  const { BIG_SHIPS } = await import('../src/ship-model.mjs');
  let s = S.settle(ACT1_DONE(), OPEN2).story;
  // Out of turn: nothing.
  let r = play(s, [{ k: 'parcel' }, { k: 'tin' }, { k: 'rocks' }, { k: 'wreck' }], OPEN2);
  assert.deepEqual(r.paid, []);
  // Another run's delivery is not the grate.
  r = play(r.s, [{ k: 'cargo', id: 'BeaconPort.1.r3' }], OPEN2);
  assert.deepEqual(r.paid, []);
  r = play(r.s, [{ k: 'cargo', id: S.GRATE.id }, { k: 'parcel' }, { k: 'tin' }, { k: 'rocks' }, { k: 'wreck' }], OPEN2);
  assert.deepEqual(r.paid, S.ACT2);
  assert.deepEqual(S.pill(r.s, OPEN2), { kind: 'wait', act: 3, level: S.ACT3_LEVEL, hull: S.ACT3_HULL }, "Act III's door next");
  const bill = new Map(BIG_SHIPS.brig.items.map((x) => [x.id, x.quantity]));
  for (const id of S.ACT2) {
    for (const g of S.REWARDS[id].filter((x) => x.lo !== undefined)) {
      assert.ok(bill.has(g.item), `${id} pays toward the brig: ${g.item}`);
      assert.equal(g.lo, Math.ceil(bill.get(g.item) / 4), `${id} lo`);
      assert.equal(g.hi, Math.floor(bill.get(g.item) / 2), `${id} hi`);
    }
  }
  const ledger = S.ledger(r.s, OPEN2);
  assert.deepEqual(ledger.act2.map((x) => x.state), ['done', 'done', 'done', 'done', 'done']);
});

test("Act II's record: the metal, the parcel and the map survive a save; junk is dropped", () => {
  let s = S.setGrate(S.defaultStory(), 'steel');
  s = S.setParcel(s, ['bows', 'bows', 'fuel', 'boots', 'gold']);
  s = S.setTin(s);
  const back = S.cleanStory(JSON.parse(JSON.stringify(s)));
  assert.equal(back.grate, 'steel');
  assert.deepEqual(back.parcel, ['bows', 'fuel']);
  assert.equal(back.tin, true);
  assert.equal(S.cleanStory({ grate: 'gold', parcel: 'x', tin: 'yes' }).grate, null);
  assert.deepEqual(S.cleanStory({ parcel: 'x' }).parcel, []);
  assert.equal(S.setGrate(S.defaultStory(), 'mithril').grate, null);
});

test('a supply takes the first option the bank fills, a potion counts its tiers together, lowest first', () => {
  const [I, II] = S.SUPPLIES.cook[0].items;
  assert.equal(S.supplyOption('bows', { 'melvorF:Normal_Shortbow_U': 2100 }).n, 2100);
  assert.equal(S.supplyOption('bows', { 'melvorF:Maple_Shortbow_U': 1800, 'melvorF:Normal_Shortbow_U': 5000 }).n, 1800);
  assert.equal(S.supplyOption('bows', { 'melvorF:Maple_Shortbow_U': 1799, 'melvorF:Normal_Shortbow_U': 2099 }), undefined);
  const n = S.SUPPLIES.cook[0].n;
  const have = { [I]: n - 100, [II]: 150 };
  const o = S.supplyOption('cook', have);
  assert.deepEqual(S.supplyTake(o, have), [{ item: I, n: n - 100 }, { item: II, n: 100 }]);
  assert.deepEqual(S.supplyTake(o, { [I]: 10 }), [], 'short: takes nothing');
  assert.equal(Object.keys(S.SUPPLIES).length >= S.PARCEL + 1, true, 'a choice');
});

test("Bess's tin has one answer on the map, a beach the dig can reach", async () => {
  const T = await import('../src/treasure-model.mjs');
  const P = T.prepare(hexes);
  const facts = S.TIN.facts.map(T.cleanFact);
  assert.ok(facts.every((x) => x !== undefined));
  const a = T.answers(facts, P);
  assert.deepEqual(a.map((h) => [h.q, h.r]), [[S.TIN.q, S.TIN.r]]);
  assert.ok(T.diggable(a[0]));
  const wreck = hexes.find((h) => h.q === S.WRECK.q && h.r === S.WRECK.r);
  assert.equal(wreck.t, 'water', 'the wreck lies at sea');
  const pois = new Set(hexes.filter((h) => h.poi !== undefined).map((h) => h.poi));
  for (const p of [...Object.values(S.PLACES2), S.GRATE.from, S.GRATE.to]) assert.ok(pois.has(p), p);
});

const OPEN3 = { level: 45, hull: 3 };
const ACT2_DONE = () => {
  const s = S.settle(ACT1_DONE(), OPEN2).story;
  return play(s, [{ k: 'cargo', id: S.GRATE.id }, { k: 'parcel' }, { k: 'tin' }, { k: 'rocks' }, { k: 'wreck' }], OPEN2).s;
};

test("Act III's door: Act II done, Voyage 45 and a brig or better; once open it stays", () => {
  const s = ACT2_DONE();
  assert.equal(S.act3Open(s, { level: 44, hull: 3 }), false);
  assert.equal(S.act3Open(s, { level: 45, hull: 2 }), false, 'a longboat does not sail under cloud');
  assert.equal(S.act3Open(S.cleanStory({ ...s, st: { ...s.st, ii5: undefined } }), OPEN3), false, 'Act II first');
  assert.deepEqual(S.pill(s, { level: 45, hull: 2 }), { kind: 'wait', act: 3, level: 45, hull: 3 });
  const r = S.settle(s, OPEN3);
  assert.equal(r.story.open3, true);
  assert.equal(S.act3Step(r.story, { level: 1, hull: 0 }), 'iii1', 'stays open');
  assert.deepEqual(S.pill(r.story, OPEN3), { kind: 'act', act: 3, id: 'iii1', n: 1, of: 5 });
  assert.equal(S.cleanStory(JSON.parse(JSON.stringify(r.story))).open3, true, 'kept through a save');
});

test("Act III's steps count only while shown, in order: the known tower, then the live side's events", () => {
  let s = S.settle(ACT2_DONE(), OPEN3).story;
  let r = play(s, [{ k: 'promise' }, { k: 'watch' }, { k: 'keeper' }, { k: 'sign' }], OPEN3);
  assert.deepEqual(r.paid, [], 'out of turn: nothing');
  r = play(r.s, [{ k: 'at', poi: 'WesternLighthouse', known: false }, { k: 'at', poi: 'BeaconPort', known: true }], OPEN3);
  assert.deepEqual(r.paid, [], 'a tower in fog or another place');
  r = play(r.s, [{ k: 'at', poi: 'WesternLighthouse', known: true }, { k: 'watch' }, { k: 'promise' }, { k: 'watch' }, { k: 'keeper' }, { k: 'sign' }], OPEN3);
  assert.deepEqual(r.paid, S.ACT3);
  assert.equal(S.pill(r.s, OPEN3), null, 'nothing left');
  assert.deepEqual(S.ledger(r.s, OPEN3).act3.map((x) => x.state), ['done', 'done', 'done', 'done', 'done']);
  s = r.s;
  assert.equal(S.keeperPace(s), S.KEEPER_PACE);
  assert.equal(S.keeperPace(S.settle(ACT2_DONE(), OPEN3).story), 0, 'nothing before the signature');
});

test("Act III pays a quarter to a half of each of the galleon's goods, then the title", async () => {
  const { UPGRADES } = await import('../src/ship-model.mjs');
  const bill = new Map(UPGRADES.galleon.items.map((x) => [x.id, x.quantity]));
  const shares = S.ACT3.flatMap((id) => S.REWARDS[id].filter((g) => g.lo !== undefined));
  assert.deepEqual(shares.map((g) => g.item).sort(), [...bill.keys()].sort(), 'every good of the bill, once');
  for (const g of shares) {
    assert.equal(g.lo, Math.ceil(bill.get(g.item) / 4), `${g.item} lo`);
    assert.equal(g.hi, Math.floor(bill.get(g.item) / 2), `${g.item} hi`);
  }
  assert.deepEqual(S.REWARDS.iii5, [{ keeper: S.KEEPER_PACE }]);
  for (const id of S.ACT3) for (const g of S.grantsFor(S.withSeed(S.defaultStory(), 4242), id)) assert.equal(Object.keys(g).filter((k) => k !== 'n').length, 1, `${id} ${JSON.stringify(g)}`);
});

test("Act III's places: the tower and home on the map; the picket and the watch are sea hexes off it", () => {
  const at = new Map(hexes.map((h) => [`${h.q},${h.r}`, h]));
  const pois = new Set(hexes.filter((h) => h.poi !== undefined).map((h) => h.poi));
  for (const p of [...Object.values(S.PLACES3), S.MARA.to]) assert.ok(pois.has(p), p);
  for (const h of [S.PICKET, S.WATCH]) {
    const x = at.get(`${h.q},${h.r}`);
    assert.ok(x !== undefined && x.poi === undefined, `${h.q},${h.r} is a hex with no place`);
  }
});

test('pending grants keep up to PEND_MAX', () => {
  const g = Array.from({ length: 40 }, (_, i) => ({ item: `x${i}`, n: 1 }));
  assert.equal(S.queue(S.defaultStory(), g).pend.length, S.PEND_MAX);
  assert.equal(S.cleanStory({ pend: g }).pend.length, S.PEND_MAX);
});
