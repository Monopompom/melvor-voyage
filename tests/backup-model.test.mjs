import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as B from '../src/backup-model.mjs';
import { SAVE_VERSION, defaultSave, loadSave, serializeSave } from '../src/voyage-model.mjs';
import { cleanCouriers, newCourier, startLeg } from '../src/courier-model.mjs';

const SEA = new Set(['1,0', '2,0', '3,0', '9,9']);
const seaOpts = { isSea: (h) => SEA.has(`${h.q},${h.r}`), coast: () => ({ q: 9, r: 9 }) };
const walk = [{ q: 0, r: 0 }, { q: 1, r: 0 }, { q: 2, r: 0 }, { q: 3, r: 0 }, { q: 4, r: 0 }];

test('a copy at sea on the hex you stand on comes back as it is', () => {
  const rec = { voyage: { walk, at: 1 }, adrift: null, ship: null, boat: { q: 1, r: 0, hull: 'dinghy' } };
  assert.equal(B.settleAtSea(rec, { q: 1, r: 0 }, seaOpts), rec);
});

test('you sailed on after the copy: your vessel comes to your hex', () => {
  const rec = { voyage: { walk, at: 1 }, adrift: null, ship: null, boat: { q: 1, r: 0, hull: 'dinghy' } };
  const out = B.settleAtSea(rec, { q: 3, r: 0 }, seaOpts);
  assert.deepEqual([out.boat.q, out.boat.r], [3, 0]);
  assert.deepEqual(rec.boat, { q: 1, r: 0, hull: 'dinghy' }, 'the copy is not changed');
});

test('the big ship brings the boat on its deck', () => {
  const rec = { voyage: { walk, at: 1 }, adrift: null, ship: { q: 1, r: 0 }, boat: { q: 1, r: 0, aboard: true } };
  const out = B.settleAtSea(rec, { q: 2, r: 0 }, seaOpts);
  assert.deepEqual([out.ship.q, out.boat.q, out.boat.aboard], [2, 2, true]);
});

test('stepped ashore on the way: the vessel waits on the last sea hex', () => {
  const rec = { voyage: { walk, at: 1 }, adrift: null, ship: null, boat: { q: 1, r: 0 } };
  const out = B.settleAtSea(rec, { q: 4, r: 0 }, seaOpts);
  assert.deepEqual([out.boat.q, out.boat.r], [3, 0]);
});

test('on land off the way: the vessel comes to a coast', () => {
  const rec = { voyage: { walk, at: 1 }, adrift: null, ship: null, boat: { q: 1, r: 0 } };
  const out = B.settleAtSea(rec, { q: 7, r: 7 }, seaOpts);
  assert.deepEqual([out.boat.q, out.boat.r], [9, 9]);
});

test('an Adrift spell left behind ends and its vessel follows', () => {
  const rec = { voyage: null, adrift: { q: 1, r: 0 }, ship: null, boat: { q: 1, r: 0 } };
  const out = B.settleAtSea(rec, { q: 2, r: 0 }, seaOpts);
  assert.equal(out.adrift, null);
  assert.equal(out.boat.q, 2);
});

test('ashore in the copy nothing is moved', () => {
  const rec = { voyage: null, adrift: null, ship: null, boat: { q: 1, r: 0 } };
  assert.equal(B.settleAtSea(rec, { q: 2, r: 0 }, seaOpts), rec);
});

const record = JSON.stringify({ v: 27, landHexes: 10, journal: { found: { 'melvorD:Normal': ['14,10'] } } });
const sample = () => B.make({
  record, xp: 750977.5, name: 'VoFoSD', mode: 'melvorD:Standard', mod: '1.4.0', build: '2026-11-05.537', save: 27, at: Date.UTC(2026, 10, 5, 12),
  items: { 'voyage:Pitch': 11779, 'voyage:Crate': 20, 'melvorD:Normal_Logs': 5, 'voyage:Tent': 0 },
  buys: { 'voyage:Dry_Casks': 1, 'worker_folks:Hire_Newbie': 1 },
  settings: { spoilage: true, weather: false }, storage: { save: { v: 1, compassGiven: true } },
});

test('a backup keeps Voyage\'s own items and purchases only, in whole counts', () => {
  const b = sample();
  assert.deepEqual(b.items, { 'voyage:Pitch': 11779, 'voyage:Crate': 20 });
  assert.deepEqual(b.buys, { 'voyage:Dry_Casks': 1 });
  assert.equal(b.f, B.FORMAT);
  assert.equal(b.xp, 750977.5);
});

test('it can\'t be made at sea or Adrift: those run on the real clock', () => {
  assert.equal(B.blockedBy({ voyage: null, adrift: null }), undefined);
  assert.equal(B.blockedBy({ voyage: { walk: [] }, adrift: null }), 'voyage');
  assert.equal(B.blockedBy({ voyage: null, adrift: { q: 1 } }), 'adrift');
  assert.equal(B.blockedBy(undefined), 'empty');
});

test('the code goes there and back, deflated, and is much shorter than the record', async () => {
  const b = sample();
  const code = await B.encode(b);
  assert.match(code, /^VOYAGE-BACKUP:z:[A-Za-z0-9+/=]+$/);
  const back = await B.decode(code, 27);
  assert.deepEqual(back.backup, b);
  // pasted with line breaks and spaces, as a mail or a chat wraps it
  const wrapped = code.replace(/(.{60})/g, '$1\n ');
  assert.deepEqual((await B.decode(wrapped, 27)).backup, b);
  // a big record shrinks: the Journal's hex lists repeat a lot
  const big = B.make({ ...b, record: JSON.stringify({ v: 27, journal: { found: Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`melvorD:Item_${i}`, Array.from({ length: 20 }, (_, j) => `${i % 30},${j}`)])) } }) });
  const bigCode = await B.encode(big);
  assert.ok(bigCode.length < big.record.length / 2, `${bigCode.length} vs ${big.record.length}`);
});

test('a broken, cut or foreign code is refused with its reason', async () => {
  const code = await B.encode(sample());
  assert.deepEqual(await B.decode('', 27), { why: 'empty' });
  assert.deepEqual(await B.decode('hello', 27), { why: 'notCode' });
  assert.equal((await B.decode(code.slice(0, code.length - 40), 27)).why, 'broken');
  // a changed character inside the sealed text: the checksum catches it
  const sealed = B.seal(sample()).replace('11779', '99999');
  const plain = `VOYAGE-BACKUP:j:${Buffer.from(sealed).toString('base64')}`;
  assert.deepEqual(await B.decode(plain, 27), { why: 'checksum' });
});

test('a record newer than this build is refused; an older one passes (the save migrates it on restore)', () => {
  const newer = B.seal(B.make({ ...sample(), record: JSON.stringify({ v: 28 }) }));
  assert.deepEqual(B.open(newer, 27), { why: 'newer' });
  const older = B.seal(B.make({ ...sample(), record: JSON.stringify({ v: 20 }) }));
  assert.ok(B.open(older, 27).backup !== undefined);
  assert.deepEqual(B.open(B.seal(B.make({ ...sample(), record: 'nope' })), 27), { why: 'record' });
  assert.deepEqual(B.open(B.seal({ ...sample(), f: 9 }), 27), { why: 'format' });
});

const bankPlan = (b, have) => { const { add, buys } = B.restorePlan(b, have); return { add, buys }; };
test('a restore tops items up to the backup and never doubles them; purchases at least the backup\'s', () => {
  const b = sample();
  // a fresh Voyage: everything comes back
  assert.deepEqual(bankPlan(b, {}), { add: [['voyage:Pitch', 11779], ['voyage:Crate', 20]], buys: [['voyage:Dry_Casks', 1]] });
  // the same code again, or Pitch made since: only the gap, nothing taken away
  assert.deepEqual(bankPlan(b, { items: { 'voyage:Pitch': 12000, 'voyage:Crate': 5 }, buys: { 'voyage:Dry_Casks': 1 } }), { add: [['voyage:Crate', 15]], buys: [] });
});

test('the download is named after the character and the day', () => {
  assert.equal(B.fileName('VoFoSD', Date.UTC(2026, 10, 5, 12)), 'voyage-backup-VoFoSD-2026-11-05.txt');
  assert.equal(B.fileName('  Ölaf the Bold!! ', Date.UTC(2026, 0, 2, 12)), 'voyage-backup-Olaf-the-Bold-2026-01-02.txt');
  assert.equal(B.fileName('', 0).startsWith('voyage-backup-character-'), true);
});

const withFolks = () => B.make({
  ...sample(),
  folks: [
    { id: 'a1', name: 'Ada', place: { q: 3, r: 4 }, travel: 'idle', traits: ['voyage:Seafarer', 'worker_folks:Quick', 'voyage:Seafarer'] },
    { id: 'b2', name: 'Bo', place: { q: 5, r: 5 }, travel: 'walking', traits: [] },
    { id: 'c3', name: 'Cy', place: null, travel: 'with', traits: ['voyage:Navigator'] },
    { id: 'a1', name: 'twin' }, 'junk',
  ],
});

test('a backup with Worker Folks keeps each Folk\'s hex, travel and Voyage traits; without it, none', () => {
  const b = withFolks();
  assert.deepEqual(b.folks.map((f) => f.id), ['a1', 'b2', 'c3']);
  assert.deepEqual(b.folks[0].traits, ['voyage:Seafarer']);
  assert.equal(sample().folks, null);
});

test('a restore puts matched Folks back, walks only where the record holds the walk, and their Voyage traits as they were', () => {
  const b = withFolks();
  const now = [
    { id: 'a1', name: 'Ada', place: { q: 9, r: 9 }, travel: 'idle', traits: ['voyage:Homebody', 'worker_folks:Quick'] },
    { id: 'b2', name: 'Bo', place: { q: 6, r: 5 }, travel: 'idle', traits: [] },
    { id: 'd4', name: 'Di', place: { q: 1, r: 1 }, travel: 'walking', traits: [] },
  ];
  const p = B.folksPlan(b, now, { b2: { road: [] } });
  assert.deepEqual(p.moves, [
    { id: 'a1', name: 'Ada', place: { q: 3, r: 4 }, travel: 'idle' },
    { id: 'b2', name: 'Bo', place: { q: 5, r: 5 }, travel: 'walking' },
  ]);
  assert.deepEqual(p.earn, [['a1', 'voyage:Seafarer']]);
  assert.deepEqual(p.drop, [['a1', 'voyage:Homebody']]);
  // Di walks now, but the restored record has no walk for her: she stops where she is
  assert.deepEqual(p.halt, [{ id: 'd4', name: 'Di' }]);
  assert.deepEqual(p.gone, ['Cy']);
  assert.equal(p.back, 2);
  assert.equal(p.none, false);
  // Bo's walk not in the record: he stands on his hex instead of waiting for a walk that isn't there
  assert.deepEqual(B.folksPlan(b, now, {}).moves[1], { id: 'b2', name: 'Bo', place: { q: 5, r: 5 }, travel: 'idle' });
  // the same restore again: nothing left to do
  const after = [{ ...now[0], place: { q: 3, r: 4 }, traits: ['voyage:Seafarer'] }, { ...now[1], place: { q: 5, r: 5 }, travel: 'walking' }];
  assert.deepEqual(B.folksPlan(b, after, { b2: {} }), { moves: [], earn: [], drop: [], halt: [], gone: ['Cy'], back: 2, none: false });
});

test('a backup made without Worker Folks leaves the Folks alone, but no one waits on a walk the record lacks', () => {
  const p = B.folksPlan(sample(), [{ id: 'x', name: 'X', place: { q: 0, r: 0 }, travel: 'walking', traits: ['voyage:Seafarer'] }], {});
  assert.deepEqual(p, { moves: [], earn: [], drop: [], halt: [{ id: 'x', name: 'X' }], gone: [], back: 0, none: true });
});

test('the Folks part goes through the code and back', async () => {
  const b = withFolks();
  assert.deepEqual((await B.decode(await B.encode(b), 27)).backup.folks, b.folks);
  // a code from before the Folks part reads as made without Worker Folks
  const { folks, ...old } = b;
  assert.equal(B.open(B.seal(old), 27).backup.folks, null);
});

test('with a Worker Folks that backs itself up, its whole code rides along unchanged; junk is dropped', async () => {
  const whole = 'FOLKS-BACKUP:z:AbCd+/==';
  const b = B.make({ ...sample(), whole });
  assert.equal(b.whole, whole);
  assert.equal((await B.decode(await B.encode(b), 27)).backup.whole, whole);
  assert.equal(B.make({ ...sample(), whole: 'VOYAGE-BACKUP:z:AA==' }).whole, null);
  assert.equal(B.make({ ...sample(), whole: 42 }).whole, null);
  assert.equal(sample().whole, null);
  // a code from before the whole part reads as made without it
  const { whole: _w, ...old } = b;
  assert.equal(B.open(B.seal(old), 27).backup.whole, null);
});

test('Worker Folks\' own code pasted here is told apart: it is restored on the Hiring page', async () => {
  assert.deepEqual(await B.decode('FOLKS-BACKUP:z:AbCd', 27), { why: 'folks' });
  assert.deepEqual(await B.decode(' FOLKS-BACKUP:j:\nAbCd ', 27), { why: 'folks' });
});

test('a safety copy taken mid-route brings back couriers, the walks and the route choice', async () => {
  const step = (q, r) => ({ q, r, cls: 'grasslands', ms: 100 });
  const stops = [{ kind: 'bank', q: 0, r: 0 }, { kind: 'folk', id: 'lark' }];
  const courier = {
    ...startLeg(newCourier(stops, { q: 0, r: 0 }), { q: 0, r: 0 }, [step(1, 0), step(2, 0)]),
    reached: 1, into: 40, pending: [{ kind: 'bank', q: 3, r: 0 }, { kind: 'folk', id: 'ingrid' }],
    pack: { food: 12, fuel: 3 },
    round: { carried: { 'f:lark': 2000 }, ms: 5000, fares: 10, trips: 1 },
    last: { carried: { 'f:lark': 9000 }, ms: 20000, fares: 40, trips: 2 },
  };
  const walk = { to: { q: 5, r: 5 } };
  const record = {
    ...defaultSave(), routeBy: 'fast', couriers: { rolf: courier }, walks: { jory: walk },
    voyage: { walk: [{ q: 0, r: 0 }, { q: 1, r: 0 }, { q: 2, r: 0 }], at: 1 }, boat: { q: 1, r: 0, hull: 'dinghy' },
  };
  const b = B.make({
    record: serializeSave(record), xp: 500, name: 'A', mode: 'melvorD:Standard', save: SAVE_VERSION, at: 1,
    folks: [{ id: 'rolf', name: 'Rolf', place: { q: 1, r: 0 }, travel: 'walking', traits: [] }, { id: 'jory', name: 'Jory', place: { q: 2, r: 2 }, travel: 'walking', traits: [] }],
  });
  const { backup } = await B.decode(await B.encode(b), SAVE_VERSION);
  const raw = loadSave(backup.record).save;
  const save = B.settleAtSea(raw, { q: 2, r: 0 }, seaOpts);
  assert.equal(save.routeBy, 'fast');
  assert.deepEqual(cleanCouriers(save.couriers), { rolf: courier });
  assert.deepEqual(save.walks, { jory: walk });
  assert.deepEqual([save.boat.q, save.boat.r], [2, 0], 'the vessel comes to where the game has you');
  const now = [
    { id: 'rolf', name: 'Rolf', place: { q: 9, r: 9 }, travel: 'idle', traits: [] },
    { id: 'jory', name: 'Jory', place: { q: 9, r: 8 }, travel: 'idle', traits: [] },
    { id: 'new', name: 'New', place: { q: 7, r: 7 }, travel: 'walking', traits: [] },
  ];
  const plan = B.folksPlan(backup, now, { ...save.walks, ...save.couriers });
  assert.deepEqual(plan.moves.map((m) => [m.id, m.travel]), [['rolf', 'walking'], ['jory', 'walking']], 'a courier and a walker stay on the road');
  assert.deepEqual(plan.halt.map((h) => h.id), ['new']);
});

test('a loaded file must start like a code, and an oversized or bomb code is refused', async () => {
  assert.equal(B.looksLikeCode('  VOYAGE-BACKUP:z:abc'), true);
  assert.equal(B.looksLikeCode('hello'), false);
  assert.equal(B.looksLikeCode(''), false);
  assert.deepEqual(await B.decode('x'.repeat(B.MAX_CODE + 1), SAVE_VERSION), { why: 'broken' });
  const zero = new Uint8Array(B.MAX_UNPACKED + 1024);
  const w = new CompressionStream('deflate-raw');
  const packed = new Uint8Array(await new Response(new Blob([zero]).stream().pipeThrough(w)).arrayBuffer());
  const code = `VOYAGE-BACKUP:z:${Buffer.from(packed).toString('base64')}`;
  assert.ok(code.length < B.MAX_CODE);
  assert.deepEqual(await B.decode(code, SAVE_VERSION), { why: 'broken' });
});

test('a copy made at sea on the Abyss: its voyage is read on its own map, and a vessel moved takes the map it goes to', () => {
  const isSea = (h) => h.q > 0;
  const opts = { isSea, coast: () => undefined };
  const walk = [{ q: 0, r: 0 }, { q: 1, r: 0, m: { m: 'boat' } }, { q: 2, r: 0, m: { m: 'boat' } }, { q: 3, r: 0, m: { m: 'boat' } }];
  const rec = { voyage: { walk, at: 1, m: 'abyss' }, boat: { hull: 'dinghy', q: 1, r: 0, m: 'abyss', aboard: false }, ship: null };
  // On the Abyss, further along: the boat comes, still on the Abyss.
  const ahead = B.settleAtSea(rec, { q: 3, r: 0, m: 'abyss' }, opts);
  assert.deepEqual([ahead.boat.q, ahead.boat.m], [3, 'abyss']);
  // Back on the world map's twin of the voyage's hex: not the same hex, and the boat comes to the world map.
  const home = B.settleAtSea(rec, { q: 1, r: 0 }, opts);
  assert.deepEqual([home.boat.q, home.boat.r, home.boat.m], [1, 0, undefined]);
});

// ---- the Abyss map (build .796) ------------------------------------------------------------------------------------
const abyssPart = {
  hexes: [[3, 0, 2400], [4, 0, 900.5], [5, 1, 120]],
  pois: [['voyage:SwirlingGate', 1, 0, 1, 0], ['voyage:Shrine', 1, 1, 2, 3], ['voyage:Camp', 0, 2, 3, 0]],
  bonuses: ['voyage:Abyss_Bonus_1'],
  pos: [5, 1],
};

test('a backup keeps the Abyss map: survey, places, bonuses and your hex; none without it or in an old backup', () => {
  const b = B.make({ record: '{"v":37}', xp: 10, abyss: abyssPart });
  assert.deepEqual(b.abyss, abyssPart);
  assert.equal(B.make({ record: '{"v":37}', xp: 10 }).abyss, null);
  assert.equal(B.make({ record: '{"v":37}', xp: 10, abyss: 'junk' }).abyss, null);
});

test('the Abyss part drops junk and repeats', () => {
  const a = B.cleanAbyss({
    hexes: [[1, 2, 50], [1, 2, 99], [1.5, 2, 3], [1, 2, 0], 'x', [40000, 1, 5], [2, 2, -1]],
    pois: [['a', 1, 9, -5, 300], ['a', 0, 0, 0, 0], ['', 1, 0, 0, 0], [7, 1, 0, 0, 0]],
    bonuses: ['b', 'b', 3, ''],
    pos: [1.5, 2],
  });
  assert.deepEqual(a, { hexes: [[1, 2, 50]], pois: [['a', 1, 0, -1, 0]], bonuses: ['b'], pos: null });
});

test('the Abyss part goes through the code and back', async () => {
  const b = B.make({ record: serializeSave(defaultSave()), xp: 10, abyss: abyssPart });
  const r = await B.decode(await B.encode(b), SAVE_VERSION);
  assert.deepEqual(r.backup.abyss, abyssPart);
});

test('a restore after a save without the mod brings the whole Abyss map back', () => {
  const now = { hexes: [[3, 0, 2400]], pois: [['voyage:SwirlingGate', 1, 0, 1, 0], ['voyage:Shrine', 0, 2, -1, 0], ['voyage:Camp', 0, 2, -1, 0]], bonuses: [], pos: [3, 0] };
  const plan = B.abyssPlan(abyssPart, now);
  assert.deepEqual(plan.hexes, [[4, 0, 900.5], [5, 1, 120]]);
  assert.deepEqual(plan.pois, [['voyage:Shrine', 1, 1, 2, 3], ['voyage:Camp', 0, 2, 3, 0]]);
  assert.deepEqual(plan.bonuses, ['voyage:Abyss_Bonus_1']);
  assert.deepEqual(plan.pos, [5, 1]);
  assert.deepEqual([plan.surveyed, plan.found], [3, 2]);
});

test('a restore never takes Abyss survey, places or bonuses away: what came since stays', () => {
  const now = {
    hexes: [[3, 0, 5000], [4, 0, 900.5], [5, 1, 10], [9, 9, 70]],
    pois: [['voyage:SwirlingGate', 1, 0, 1, 0], ['voyage:Shrine', 1, 1, 2, 1], ['voyage:Camp', 1, 1, 4, 2]],
    bonuses: ['voyage:Abyss_Bonus_1', 'voyage:Abyss_Bonus_2'],
    pos: [5, 1],
  };
  const plan = B.abyssPlan(abyssPart, now);
  assert.deepEqual(plan.hexes, [[5, 1, 120]], 'only the hex below the backup rises');
  assert.deepEqual(plan.pois, [], 'found, unlocked and ordered places stay as they are now');
  assert.deepEqual(plan.bonuses, []);
  assert.equal(plan.pos, null, 'the same hex: nothing to move');
});

test('a backup without the Abyss part leaves the map alone', () => {
  const plan = B.abyssPlan(null, { hexes: [[1, 1, 5]], pois: [], bonuses: [], pos: [1, 1] });
  assert.deepEqual(plan, { hexes: [], pois: [], bonuses: [], pos: null, surveyed: 0, found: 0 });
});

// ---- the holds and the bank ----
const COAL = 'melvorD:Coal_Ore';
/** A record with a dinghy holding `hold`, `hexes` travelled. */
const withHold = (hold, hexes = 10, extra = {}) => ({ ...defaultSave(), landHexes: hexes, boat: { hull: 'dinghy', q: 1, r: 1, cond: 100, hold, fit: [null, null], aboard: false }, ...extra });
/** The code goes there and back, then the plan against a bank `bank` { id: n } and the record `now`. */
const plan = async (then, { items = {}, held = {}, bank = {}, now, found = {}, ...rest }) => {
  const made = B.make({ record: serializeSave(then), xp: 100, items, held, save: SAVE_VERSION, at: 1, name: 'Ada' });
  const { backup } = await B.decode(await B.encode(made), SAVE_VERSION);
  return B.restorePlan(backup, { items: Object.fromEntries(Object.entries(bank).filter(([id]) => id.startsWith('voyage:'))), bankOf: (id) => bank[id] ?? 0, foundOf: (id) => found[id] ?? 0, record: now, after: loadSave(backup.record).save, known: (id) => !id.startsWith('off:'), fitItem: (f) => `voyage:Fit_${f}`, ...rest });
};
const holdOf = (r) => B.looseIn(r.record);

test('coal taken out of the hold since the backup goes back into it, never twice', async () => {
  const then = withHold([{ id: COAL, qty: 100 }]);
  const r = await plan(then, { held: { [COAL]: [0, 100] }, bank: { [COAL]: 100 }, now: withHold([]), found: { [COAL]: 100 } });
  assert.deepEqual([r.take, r.add, holdOf(r)], [[[COAL, 100]], [], { [COAL]: 100 }]);
  // the same code again changes nothing
  const again = await plan(then, { bank: {}, now: withHold([{ id: COAL, qty: 100 }]) });
  assert.deepEqual([again.take, again.add, holdOf(again)], [[], [], { [COAL]: 100 }]);
});

test('what was stowed after the backup goes back to the bank', async () => {
  const r = await plan(withHold([]), { items: { 'voyage:Pitch': 60 }, bank: { [COAL]: 5 }, now: withHold([{ id: COAL, qty: 500 }, { id: 'voyage:Pitch', qty: 60 }]) });
  assert.deepEqual(r.add, [['voyage:Pitch', 60], [COAL, 500]]);
  assert.deepEqual(holdOf(r), {});
});

test('goods sold out of the hold since stay sold', async () => {
  const r = await plan(withHold([{ id: COAL, qty: 100 }]), { bank: { [COAL]: 30 }, now: withHold([]) });
  assert.deepEqual([r.take, r.gone, holdOf(r)], [[[COAL, 30]], [[COAL, 70]], { [COAL]: 30 }]);
});

test('Voyage\'s own goods count the bank and the hold together', async () => {
  const r = await plan(withHold([{ id: 'voyage:Pitch', qty: 50 }]), { items: { 'voyage:Pitch': 10 }, bank: { 'voyage:Pitch': 60 }, now: withHold([]) });
  assert.deepEqual([r.take, r.add, holdOf(r)], [[['voyage:Pitch', 50]], [], { 'voyage:Pitch': 50 }]);
});

test('a fitting taken out of its slot since is not there twice', async () => {
  const then = withHold([]);
  then.boat.fit = ['stove', null];
  const r = await plan(then, { bank: { 'voyage:Fit_stove': 1 }, now: withHold([]) });
  assert.deepEqual([r.take, r.add], [[['voyage:Fit_stove', 1]], []]);
});

test('Voyage lost with its block: the hold comes back in full and what was gathered since stays', async () => {
  const then = withHold([{ id: COAL, qty: 100 }, { id: 'voyage:Pitch', qty: 50 }]);
  const lost = { items: { 'voyage:Pitch': 10 }, held: { [COAL]: [20, 120] }, now: defaultSave(), lost: true };
  const gathered = await plan(then, { ...lost, bank: { [COAL]: 320 }, found: { [COAL]: 420 } });
  assert.deepEqual([gathered.take, gathered.add, holdOf(gathered)], [[], [['voyage:Pitch', 10]], { [COAL]: 100, 'voyage:Pitch': 50 }]);
  // taken out after the copy was made, then lost: moved back, not doubled
  const moved = await plan(then, { ...lost, bank: { [COAL]: 120 }, found: { [COAL]: 120 } });
  assert.deepEqual([moved.take, holdOf(moved)[COAL]], [[[COAL, 100]], 100]);
  // a copy from before the bank's side was kept: the bank is left alone
  const old = await plan(then, { ...lost, held: {}, bank: { [COAL]: 120 }, found: { [COAL]: 120 } });
  assert.deepEqual(old.take, []);
});

const cargoRun = (id, done = 0) => ({ id, item: COAL, c: 'sack', n: 2, to: 'PortOfNations', from: 'BeginningPort', hexes: 14, gp: 3000, xp: 350, packed: 2, done, due: 0 });
const sackOf = (run) => ({ id: COAL, qty: 50, cargo: run, c: 'sack' });
const harbour = (runs, cur = null) => ({ cargo: { boards: {}, runs, posted: 1, sent: {} }, tasks: { boards: {}, cur, wait: 0 } });

test('cargo delivered since the backup is not there to deliver twice; cargo taken since stays aboard', async () => {
  const fare = { k: 'pass', id: 'p1', poi: 'BeaconPort', from: 'BeginningPort', q: 1, r: 1, gp: 100, xp: 1, hexes: 3, name: 'Cora', base: 0, at: 0, due: 0 };
  const then = withHold([sackOf('a'), sackOf('a')], 10, harbour([cargoRun('a')], fare));
  const paid = await plan(then, { now: withHold([], 12, harbour([])) });
  assert.deepEqual([paid.record.boat.hold, paid.record.cargo.runs, paid.record.tasks.cur], [[], [], null]);
  const half = await plan(then, { now: withHold([sackOf('a')], 12, harbour([cargoRun('a', 1)], fare)) });
  assert.deepEqual([half.record.boat.hold.length, half.record.cargo.runs[0].done, half.record.tasks.cur.id], [1, 1, 'p1']);
  const since = await plan(withHold([{ id: COAL, qty: 5 }]), { bank: { [COAL]: 5 }, now: withHold([sackOf('b')], 12, harbour([cargoRun('b')])) });
  assert.deepEqual([since.record.boat.hold, since.record.cargo.runs.length], [[{ id: COAL, qty: 5 }, sackOf('b')], 1]);
  // packed in a ship bought since the backup: she stays yours, and her crates stay in her
  const ship = { ...withHold([], 12, harbour([cargoRun('b')])), ship: { hull: 'brig', q: 1, r: 1, cond: 100, hold: [sackOf('b')], fit: [] } };
  const bought = (await plan(withHold([]), { now: ship })).record;
  assert.deepEqual([bought.ship.hull, bought.ship.hold, bought.boat.hold], ['brig', [sackOf('b')], []]);
  // Voyage lost with its block: the backup's runs and crates come back
  const lost = await plan(then, { now: defaultSave(), lost: true });
  assert.deepEqual([lost.record.boat.hold.length, lost.record.cargo.runs.length, lost.record.tasks.cur.id], [2, 1, 'p1']);
});

test('what was paid for or paid out once since the backup stays so while the game goes on', async () => {
  const j = (x) => ({ ...defaultSave().journal, ...x });
  const then = withHold([], 10, { journal: j({ freeUsed: 1, charted: ['a:A'] }), enc: { owned: { broadside: 1, grape: 2 }, deck: ['x'] }, maps: { n: 1, held: [{ id: 'm1' }], left: [], found: 0, lost: 0 }, routes: { owned: false, list: [{ id: 'r1' }], run: null } });
  const now = withHold([], 12, {
    navigator: true, kitGiven: true, journal: j({ golbin: true, freeUsed: 2, charted: ['a:A', 'b:B'] }), charted: 'AB', enc: { owned: { broadside: 3 }, deck: ['y'] },
    maps: { n: 2, held: [{ id: 'm2' }], left: [], found: 1, lost: 0 }, story: { st: { p1: 'paid' } }, routes: { owned: true, list: [], run: null },
  });
  const have = { items: {}, record: now, after: then, bankOf: () => 0 };
  const r = B.restorePlan({ items: {}, buys: {} }, have).record;
  assert.deepEqual([r.navigator, r.kitGiven, r.routes.owned, r.routes.list.length], [true, true, true, 1]);
  assert.deepEqual([r.journal.golbin, r.journal.freeUsed, r.journal.charted, r.charted], [true, 2, ['a:A', 'b:B'], 'AB']);
  assert.deepEqual([r.enc.owned, r.enc.deck], [{ broadside: 3, grape: 2 }, ['x']]);
  assert.deepEqual([r.maps.held, r.maps.found, r.story], [[{ id: 'm2' }], 1, { st: { p1: 'paid' } }]);
  // a dig under way keeps its time left on the backup's game clock
  const digging = B.restorePlan({ items: {}, buys: {} }, { ...have, record: { ...now, gameMs: 9000, maps: { ...now.maps, dig: { id: 'm2', q: 1, r: 1, start: 8000, end: 12000 } } }, after: { ...then, gameMs: 5000 } }).record;
  assert.deepEqual([digging.gameMs, digging.maps.dig.start, digging.maps.dig.end], [5000, 4000, 8000]);
  // the other way round, what the backup has paid for is there too
  const back = B.restorePlan({ items: {}, buys: {} }, { ...have, record: withHold([], 12), after: withHold([], 10, { navigator: true, routes: { owned: true, list: [], run: null } }) }).record;
  assert.deepEqual([back.navigator, back.routes.owned], [true, true]);
  // Voyage lost with its block: all of it as the backup has it
  const lost = B.restorePlan({ items: {}, buys: {} }, { ...have, lost: true }).record;
  assert.deepEqual([lost.maps.held, lost.journal.freeUsed, lost.routes.owned], [[{ id: 'm1' }], 1, false]);
});

test('a vessel bought or rebuilt since the backup stays, its goods and fittings in the bank, none twice', async () => {
  const brig = { hull: 'brig', q: 4, r: 5, cond: 80, hold: [{ id: COAL, qty: 40 }], fit: ['stove', null, null], careen: { at: 1, until: 2, from: 80, to: 100 } };
  const then = withHold([{ id: COAL, qty: 5 }]);
  const now = { ...withHold([{ id: COAL, qty: 5 }], 12), ship: brig };
  now.boat.hull = 'longboat';
  const r = await plan(then, { now, bank: {} });
  assert.deepEqual([r.record.boat.hull, r.record.boat.hold], ['longboat', [{ id: COAL, qty: 5 }]]);
  assert.deepEqual([r.record.ship.hull, r.record.ship.q, r.record.ship.cond, r.record.ship.hold, r.record.ship.fit.filter((x) => x !== null), r.record.ship.careen], ['brig', 4, 80, [], [], { at: 1, until: 2, from: 80, to: 100 }]);
  assert.deepEqual(r.add, [[COAL, 40], ['voyage:Fit_stove', 1]]);
  // the backup's own bigger vessel is never made smaller
  const down = await plan({ ...withHold([]), ship: { ...brig, hull: 'galleon', hold: [], fit: [] } }, { now: { ...withHold([], 12), ship: { ...brig, hold: [], fit: [] } } });
  assert.equal(down.record.ship.hull, 'galleon');
});

test('packed cargo is never counted as goods, and an item of an expansion that is off stays in a hold', async () => {
  const sack = { id: COAL, qty: 40, cargo: 'run1', c: 'sack' };
  const r = await plan(withHold([sack]), { bank: { [COAL]: 40 }, now: withHold([sack, { id: 'off:Thing', qty: 7 }]) });
  assert.deepEqual([r.take, r.add], [[], []]);
  assert.deepEqual(r.record.boat.hold, [{ id: 'off:Thing', qty: 7 }, sack]);
});

test('a tent struck since the backup is not there twice, nor one pitched since lost', async () => {
  const tent = { '1,2': { food: 0, fuel: 0, at: 1 } };
  const struck = await plan(withHold([], 10, { outposts: tent }), { bank: { 'voyage:Tent': 1 }, now: withHold([]) });
  assert.deepEqual([struck.take, struck.add], [[['voyage:Tent', 1]], []]);
  const pitched = await plan(withHold([]), { items: { 'voyage:Tent': 1 }, bank: {}, now: withHold([], 10, { outposts: tent }) });
  assert.deepEqual([pitched.take, pitched.add], [[], [['voyage:Tent', 1]]]);
});

// ---- cairns and what Folks hold ----
const GP = 'melvorD:GP';
const cairn = (folk, qty, gp = 0, at = 5) => ({ id: `${folk}@${at}`, folk, name: folk.toUpperCase(), q: 1, r: 1, at, cause: 'other', items: qty > 0 ? [{ id: COAL, qty }] : [], purse: gp > 0 ? [{ id: GP, amount: gp }] : [] });
const cairnsOf = (r) => r.record.cairns.map((c) => c.id);
/** Worker Folks' own code for a crew [{ id, stock, purse }], the bank's coal then, and its XP. */
const folksCode = (crew, { bank = 0, xp = 10 } = {}) => {
  const folks = crew.map((f) => ({ id: f.id, loadout: f.gear === undefined ? {} : { Weapon: { id: f.gear, qty: 1 } }, room: { haul: {}, stock: f.stock > 0 ? { [COAL]: { qty: f.stock, ms: 1 } } : {}, purse: f.purse > 0 ? { [GP]: f.purse } : {} } }));
  return `FOLKS-BACKUP:j:${btoa(B.seal({ xp, record: JSON.stringify({ v: 9, folks }), bank: { [COAL]: bank } }))}`;
};
const shift = async (then, now, bank, gp = 0) => B.crewShift(await B.readCrew(then), await B.readCrew(now), { bankOf: (id) => bank[id] ?? 0, coinOf: () => gp });

test('a cairn collected since the backup is not there to collect twice; one left since stays', async () => {
  const then = withHold([], 10, { cairns: [cairn('a', 100, 500)] });
  const r = await plan(then, { bank: { [COAL]: 100 }, now: withHold([], 12, { cairns: [cairn('b', 30)] }) });
  assert.deepEqual(cairnsOf(r), ['b@5']);
  assert.deepEqual([r.add, r.take, r.coins, r.cairns.done.map((c) => c.name)], [[], [], [], ['A']]);
  // taken in part, for want of bank room: only what is still in it
  const part = await plan(then, { bank: { [COAL]: 60 }, now: withHold([], 12, { cairns: [cairn('a', 40)] }) });
  assert.equal(part.record.cairns[0].items[0].qty, 40);
});

test('Voyage lost with its block: the backup\'s cairns come back', async () => {
  const r = await plan(withHold([], 10, { cairns: [cairn('a', 100)] }), { now: defaultSave(), lost: true });
  assert.deepEqual(cairnsOf(r), ['a@5']);
});

test('a Folk that died since comes back with its goods, so its cairn goes; what it gained since is yours', async () => {
  const bank = { [COAL]: 7 };
  const crew = await shift(folksCode([{ id: 'a', stock: 100, purse: 500 }], { bank: 7 }), folksCode([]), bank, 0);
  const r = await plan(withHold([]), { bank, crew, now: withHold([], 12, { cairns: [cairn('a', 150, 800), cairn('new', 5)] }) });
  assert.deepEqual(cairnsOf(r), ['new@5'], 'a Folk hired and lost since the backup does not come back');
  assert.deepEqual([r.add, r.take, r.coins], [[[COAL, 50]], [], [[GP, 300]]]);
});

test('its cairn\'s purse is yours when Worker Folks takes the same purse from your GP', async () => {
  const crew = await shift(folksCode([{ id: 'a', purse: 500 }]), folksCode([]), {}, 10000);
  const r = await plan(withHold([]), { crew, now: withHold([], 12, { cairns: [cairn('a', 0, 500)] }) });
  assert.deepEqual(r.coins, [[GP, 500]]);
});

test('goods taken from a Folk into the hold since come back with the Folk, not to the bank as well', async () => {
  const bank = { [COAL]: 7 };
  const crew = await shift(folksCode([{ id: 'a', stock: 100 }], { bank: 7 }), folksCode([{ id: 'a', stock: 0 }]), bank);
  const r = await plan(withHold([]), { bank, crew, now: withHold([{ id: COAL, qty: 120 }]) });
  assert.deepEqual([r.add, holdOf(r)], [[[COAL, 20]], {}]);
  // the Folk used its coal up, and the hold was filled from the bank: that coal is yours
  const used = await shift(folksCode([{ id: 'a', stock: 100 }], { bank: 107 }), folksCode([{ id: 'a', stock: 0 }]), bank);
  const own = await plan(withHold([]), { bank, crew: used, now: withHold([{ id: COAL, qty: 100 }]) });
  assert.deepEqual(own.add, [[COAL, 100]]);
});

test('goods given to a Folk from the hold since go back into the hold once Worker Folks hands them back', async () => {
  const crew = await shift(folksCode([{ id: 'a', stock: 0 }]), folksCode([{ id: 'a', stock: 100 }]), {});
  assert.deepEqual(crew.bank, { [COAL]: 100 });
  const r = await plan(withHold([{ id: COAL, qty: 100 }]), { bank: { [COAL]: 100 }, crew, now: withHold([]) });
  assert.deepEqual([r.gone, holdOf(r)], [[], { [COAL]: 100 }]);
});

test('gear in a dead Folk\'s cairn is not doubled, and an unreadable crew code counts nothing', async () => {
  const crew = await shift(folksCode([{ id: 'a', gear: 'melvorD:Bronze_Sword' }]), folksCode([]), {});
  assert.deepEqual(crew.made, { 'melvorD:Bronze_Sword': 1 });
  assert.equal(await B.readCrew('FOLKS-BACKUP:j:e30='), null);
  assert.equal(await B.readCrew(null), null);
  assert.deepEqual(B.crewShift(null, null, { bankOf: () => 0, coinOf: () => 0 }).made, {});
});

// ---- the abyssal level and the skill tree ----
test('abyssal XP and bought nodes go through the code; an older code has neither and says so with null', async () => {
  const b = B.make({ ...sample(), abyssalXP: 12345.5, nodes: ['voyage:a', 'voyage:a', 3, 'voyage:b'] });
  const { backup } = await B.decode(await B.encode(b), SAVE_VERSION);
  assert.deepEqual([backup.abyssalXP, backup.nodes], [12345.5, ['voyage:a', 'voyage:b']]);
  assert.deepEqual([sample().abyssalXP, sample().nodes], [null, null]);
});

test('the restored tree spends no more points than its level gives, and every point is spent or free', () => {
  const tree = [{ id: 'c', cost: 3, parents: ['b'] }, { id: 'a', cost: 1, parents: [] }, { id: 'b', cost: 2, parents: ['a'] }, { id: 'd', cost: 1, parents: ['x'] }];
  assert.deepEqual(B.treePlan(['c', 'b', 'a'], tree, 10), { nodes: ['a', 'b', 'c'], points: 3 });
  assert.deepEqual(B.treePlan(['c', 'b', 'a'], tree, 5), { nodes: ['a', 'b'], points: 1 });
  assert.deepEqual(B.treePlan(['d', 'gone'], tree, 5), { nodes: [], points: 4 });
  assert.deepEqual(B.treePlan(null, tree, 1), { nodes: [], points: 0 });
});

test("a backup's date is written in the game's language, in the browser's own form of it", () => {
  assert.equal(B.dateLocale('de', 'en-US'), 'de');
  assert.equal(B.dateLocale('en', 'en-GB'), 'en-GB');
  assert.equal(B.dateLocale('de', 'de-AT'), 'de-AT');
  assert.equal(B.dateLocale('zh-TW', 'zh-CN'), 'zh-TW');
  assert.equal(B.dateLocale('en', undefined), 'en');
});

test('while the game goes on, food and fuel stay as they are now: none for nothing, none lost', async () => {
  const c = { stops: [{ kind: 'bank', q: 0, r: 0 }, { kind: 'bank', q: 4, r: 0 }], road: [] };
  const rec = (food, fuel, tents, couriers = {}, hexes = 10) => ({ ...withHold([], hexes), stores: { food, fuel }, spoil: { at: hexes }, outposts: tents, couriers });
  const then = rec(5000, 20, { '1,1': { food: 2000, fuel: 5, at: 1 }, '2,2': { food: 300, fuel: 0, at: 2 } }, { a: { ...c, pack: { food: 90, fuel: 1 } }, b: { ...c, pack: { food: 40, fuel: 0 } } });
  // Eaten since, one tent struck, one route ended: nothing comes back full.
  const eaten = (await plan(then, { now: rec(0, 0.5, { '1,1': { food: 0, fuel: 0, at: 1 } }, { a: { ...c, pack: { food: 10, fuel: 0 } } }, 12) })).record;
  assert.deepEqual([eaten.stores.food, eaten.stores.fuel, eaten.spoil.at], [0, 0.5, 12]);
  assert.deepEqual(eaten.outposts, { '1,1': { food: 0, fuel: 0, at: 1 }, '2,2': { food: 0, fuel: 0, at: 2 } });
  assert.deepEqual([eaten.couriers.a.pack, eaten.couriers.b.pack], [{ food: 10, fuel: 0 }, { food: 0, fuel: 0 }]);
  // Loaded since, into a tent and a pack the backup hasn't: kept, theirs in your stores.
  const loaded = (await plan(rec(0, 0, {}), { now: rec(800, 1.1, { '3,3': { food: 200, fuel: 2.2, at: 3 } }, { a: { ...c, pack: { food: 30, fuel: 0.3 } } }, 12) })).record;
  assert.deepEqual([loaded.stores.food, loaded.stores.fuel, loaded.outposts, loaded.couriers], [1030, 3.6, {}, {}]);
  // Voyage lost with its block: the backup's own come back.
  const lost = (await plan(then, { now: defaultSave(), lost: true })).record;
  assert.deepEqual([lost.stores.food, lost.outposts['1,1'].food, lost.couriers.a.pack.food], [5000, 2000, 90]);
});

test('in the backup\'s own game Voyage\'s items are only moved: what was read, spent or sold since stays so', async () => {
  const own = { wind: 777 };
  const PITCH = 'voyage:Pitch';
  const MAP = 'voyage:Treasure_Map';
  const then = withHold([{ id: PITCH, qty: 50 }], 10, own);
  then.boat.fit = ['stove', null];
  // 60 Pitch then (10 in the bank, 50 aboard), 20 left; a map read; the stove sold
  const now = withHold([], 12, own);
  const r = await plan(then, { items: { [PITCH]: 10, [MAP]: 1 }, bank: { [PITCH]: 20 }, now });
  assert.deepEqual([r.add, r.take, holdOf(r)], [[], [[PITCH, 20]], { [PITCH]: 20 }]);
  assert.deepEqual(r.record.boat.fit, [null, null]);
  assert.deepEqual(r.gone, [[PITCH, 30], ['voyage:Fit_stove', 1]]);
  // more than then: the hold as the backup has it, the rest in the bank
  const more = await plan(then, { items: { [PITCH]: 10 }, bank: { [PITCH]: 100, 'voyage:Fit_stove': 1 }, now });
  assert.deepEqual([more.add, more.take, holdOf(more), more.record.boat.fit, more.gone], [[], [[PITCH, 50], ['voyage:Fit_stove', 1]], { [PITCH]: 50 }, ['stove', null], []]);
  // a game begun anew has another seed: the backup's counts come back
  const anew = await plan(then, { items: { [PITCH]: 10, [MAP]: 1 }, bank: { [PITCH]: 20 }, now: withHold([], 12, { wind: 5 }) });
  assert.deepEqual([Object.fromEntries(anew.add)[MAP], holdOf(anew), anew.record.boat.fit], [1, { [PITCH]: 50 }, ['stove', null]]);
  assert.deepEqual([B.sameGame({}, {}), B.sameGame({ story: { seed: 3 } }, { story: { seed: 3 } }), B.sameGame({ wind: 1, story: { seed: 3 } }, { story: { seed: 3 } })], [false, true, false]);
});

test('a repair paid for since stays, on the backup\'s clock, and the price of the next new plan never drops', () => {
  const boat = (cond, careen) => ({ hull: 'dinghy', q: 1, r: 1, cond, hold: [], fit: [null, null], ...(careen ? { careen } : {}) });
  const go = (then, now) => B.restorePlan({ items: {}, buys: {} }, { items: {}, record: { landHexes: 12, ...now }, after: { landHexes: 10, ...then }, bankOf: () => 0 }).record;
  const yard = { at: 8000, until: 12000, from: 40, to: 100 };
  const r = go({ gameMs: 5000, replans: 1, boat: boat(60) }, { gameMs: 9000, replans: 4, boat: boat(40, yard) });
  assert.deepEqual([r.boat.cond, r.boat.careen, r.replans], [40, { at: 4000, until: 8000, from: 40, to: 100 }, 4]);
  // the backup's own yard work ends with a hull that was finished since
  assert.deepEqual(go({ gameMs: 5000, boat: boat(40, { ...yard, to: 90 }) }, { gameMs: 9000, boat: boat(100) }).boat, boat(100));
  // worn since: the backup's
  assert.equal(go({ gameMs: 5000, boat: boat(90) }, { gameMs: 9000, boat: boat(70) }).boat.cond, 90);
  // the Folk fleet: a boat built since stays, beached with nobody in it; a repair paid for since stays; wear since is undone
  const fb = (id, over = {}) => ({ id, kind: 'fishing', cond: 100, worn: 0, q: 3, r: 3, home: { q: 3, r: 3 }, crew: null, name: '', ...over });
  const out = { q: 5, r: 3, crew: 'folk1' };
  const fleet = go({ gameMs: 5000, fleet: [fb('f1', { cond: 60 }), fb('f2', { cond: 30, ...out }), fb('f3', { cond: 90 })] }, { gameMs: 9000, fleet: [
    fb('f1', { cond: 60, careen: yard }), fb('f2', { cond: 30, careen: yard }), fb('f3', { cond: 70 }), fb('f4', { ...out, row: { road: [], start: 1, to: 'home', act: null } })] }).fleet;
  assert.deepEqual(fleet.map((b) => [b.id, b.cond, b.q, b.crew, b.careen?.until, b.row]), [
    ['f1', 60, 3, null, 8000, undefined], ['f2', 100, 5, 'folk1', undefined, undefined], ['f3', 90, 3, null, undefined, undefined], ['f4', 100, 3, null, undefined, undefined]]);
  // no fleet now: the backup's own, untouched
  assert.deepEqual(go({ gameMs: 5000, fleet: [fb('f1')] }, { gameMs: 9000 }).fleet, [fb('f1')]);
  // a backup from before the game clock goes on with the clock there is now
  const dig = { id: 'm', start: 8000, end: 12000 };
  const old = go({ gameMs: 0, boat: boat(60) }, { gameMs: 9000, boat: boat(60), maps: { dig } });
  assert.deepEqual([old.gameMs, old.maps.dig], [9000, dig]);
});
