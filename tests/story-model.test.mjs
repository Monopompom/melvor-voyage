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
  assert.deepEqual(S.pill(s, OPEN), { kind: 'act', id: 'i1', n: 1, of: 4 });
  assert.equal(S.pill(s, { level: 1, hull: 0 }).id, 'p7', 'a door never opened shows Day 7');
  s = S.setPass(s, 'fare_kit');
  assert.equal(s.pass, 'fare_kit');
  s = play(s, [{ k: 'at', poi: 'BeginningPort', known: true }, { k: 'tickets', poi: 'OldVillage' },
    { k: 'at', poi: 'BeaconPort', known: true }, { k: 'kit' }], OPEN).s;
  assert.equal(s.pass, null);
});

test('the pill: counted lessons show their progress, the shut door its level, nothing when all is done', () => {
  let s = play(S.defaultStory(), WEEK_EVENTS.slice(0, 2)).s;
  s = S.note(s, { k: 'steps', land: 4, sea: 0 }).story;
  assert.deepEqual(S.pill(s, {}), { kind: 'week', id: 'p3', n: 3, of: 7, prog: 4, need: 10 });
  s = S.skipWeek(s);
  assert.deepEqual(S.pill(s, { level: 3, hull: 0 }), { kind: 'wait', level: 15, hull: 1 });
  s = play(S.settle(s, OPEN).story, [{ k: 'at', poi: 'BeginningPort', known: true }, { k: 'tickets', poi: 'OldVillage' },
    { k: 'at', poi: 'BeaconPort', known: true }, { k: 'kit' }], OPEN).s;
  assert.equal(S.pill(s, OPEN), null);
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
  let s = S.queue(S.defaultStory(), [{ item: 'melvorD:Normal_Logs', n: 25 }, { card: 'hardport' }]);
  assert.deepEqual(s.pend, [{ item: 'melvorD:Normal_Logs', n: 25 }], 'only bank grants queue');
  const r = S.unqueue(s);
  assert.equal(r.pend.length, 1);
  assert.deepEqual(r.story.pend, []);
});

test("Act I's places and Kit's route exist on the map, and every reward is a sane grant", () => {
  const pois = new Set(hexes.filter((h) => h.poi !== undefined).map((h) => h.poi));
  for (const p of [...Object.values(S.PLACES), S.KIT.from, S.KIT.to]) assert.ok(pois.has(p), p);
  for (const id of [...S.WEEK, ...S.ACT1]) {
    assert.ok(Array.isArray(S.REWARDS[id]), id);
    for (const g of S.REWARDS[id]) assert.equal(Object.keys(g).filter((k) => k !== 'n').length, 1, `${id} ${JSON.stringify(g)}`);
  }
});

test('the save (v39): a story record, an older save starts with an empty one, and it survives a save and load', () => {
  assert.equal(SAVE_VERSION, 39);
  assert.deepEqual(defaultSave().story, {});
  const old = { ...defaultSave(), v: 38 };
  delete old.story;
  const { save, report } = loadSave(JSON.stringify(old));
  assert.deepEqual(save.story, {});
  assert.deepEqual(report.applied, [38]);
  const story = S.settle(S.note(S.defaultStory(), { k: 'trade' }).story).story;
  const again = loadSave(serializeSave({ ...defaultSave(), story })).save;
  assert.deepEqual(S.cleanStory(again.story), story);
  assert.deepEqual(loadSave(serializeSave({ ...defaultSave(), story: 'junk' })).save.story, {});
});
