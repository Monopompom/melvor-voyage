// The storyline, "The fare for Jonas", Book One so far: the prologue (a captain's first week, seven lessons) and Act I
// (the Old Man's chart, four steps). Pure: the save record of the story, what an event earns, what is paid and when,
// and what the pill shows. The live side (story.mjs) turns the game's moments into events and pays the rewards.
//
// The week: each lesson can be earned at any time from the first load with the story (a later lesson done early is
// paid when it is reached), except Ten hexes, which counts only once it is the lesson shown. Lessons are paid in
// order, one at a time. An older character's lessons that its save already shows are closed with no pay ('hist');
// Skip closes the rest with no pay ('skip'); a lesson the settings switch off closes itself ('off').
//
// Act I opens at Voyage 15 with a dinghy or better, once the sixth lesson is closed (or the week skipped). Its steps
// are played in order, each only while it is the step shown; an older save never skips them. Day 7 may trail Act I.
//
// Act II, the Long Run, opens once Act I is done, at Voyage 30 with a longboat or better and the Beginning Port cargo
// board open (a dungeon near it cleared). Its five steps go in order as Act I's: a crate of the smith's winter order
// carried to Beacon Port (the yard keeps the rest of the order), two supplies left for the rescue crews at Western
// Lighthouse, Bess's tin dug up on the beach, Kit's drawing of the last boat ("No more aboard"), and the wreck of the
// Kettle, where the chest goes over the side to make room.
//
// Act III, the last lighthouse, opens once Act II is done, at Voyage 45 with a brig or better (a ship that sails under
// cloud). Five steps in order: the night orders at Western Lighthouse, Vane's word at his picket (aboard the ship), the
// watch under cloud (aboard), Mara carried home as an ordinary paying passenger, and the captain's ship put down in
// Nell's book at Beginning Port. It pays toward the galleon's goods as Acts I and II pay toward their hulls, and ends
// with Keeper of a Berth: a title and 3 points of travel pace, inside the cap.

export const VERSION = 1;
/** The seven lessons of the week, in order. */
export const WEEK = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7'];
/** Act I's steps, in order. */
export const ACT1 = ['i1', 'i2', 'i3', 'i4'];
/** Counted lessons: p2 the two kinds loaded (food, fuel: one load from the bank is one item, so each is its own load);
 * p3 ordinary steps of any kind; p4 sea steps in your own vessel. */
export const NEED = { p2: 2, p3: 10, p4: 3 };
/** p2's progress is kept as bits: FOOD | FUEL. */
export const FOOD = 1;
export const FUEL = 2;
const bits = (n) => (n & FOOD ? 1 : 0) + (n & FUEL ? 1 : 0);
/** Act I opens at this Voyage level (the Plan level) with a vessel of this tier or better. */
export const ACT1_LEVEL = 15;
export const ACT1_HULL = 1;
/** Act I's places (POI ids of data/hex_terrain.json, Melvor map). */
export const PLACES = { i1: 'BeginningPort', i2: 'OldVillage', i3: 'BeaconPort' };
/** Kit's passage, I.4: a story passenger from Beacon Port to Beginning Port, on the yard note (no fare, no XP). */
export const KIT = { id: 'fare_kit', name: 'Kit', from: 'BeaconPort', to: 'BeginningPort' };
/** Kit's yard note: GP off the longboat, once. */
export const YARD_NOTE = 200000;
export const YARD_HULL = 'longboat';
/** Act II opens at this Voyage level with a vessel of this tier or better (a longboat), and the home board open. */
export const ACT2_LEVEL = 30;
export const ACT2_HULL = 2;
/** Act II's steps, in order. */
export const ACT2 = ['ii1', 'ii2', 'ii3', 'ii4', 'ii5'];
/** Where each of Act II's steps is played: a place's POI id, or a hex of the world map. */
export const PLACES2 = { ii1: 'BeginningPort', ii2: 'WesternLighthouse' };
export const BEACH = { q: 2, r: 19 };
export const WRECK = { q: 2, r: 21 };
/**
 * II.1, the smith's winter order: the yard at Beginning Port keeps `yard` of one metal, and one crate of 50 more goes to
 * Beacon Port as a story run (`GRATE.id`, the board's own rules and pay). About an hour of a mid-game player's output
 * (18 Dec 2026, the user: "small requirement amount?"). The cheaper metals come in bigger amounts.
 */
export const GRATE = { id: 'fare_grate', from: 'BeginningPort', to: 'BeaconPort', crate: 50 };
export const METALS = {
  steel: { item: 'melvorD:Steel_Bar', yard: 1750 },
  bars: { item: 'melvorD:Iron_Bar', yard: 2050 },
  ore: { item: 'melvorD:Iron_Ore', yard: 1450 },
};
/**
 * II.2, the rescue crews' supplies: the captain leaves two different ones (the user, 18 Dec 2026: "Two supplies").
 * Each is about an hour of its skill's output; a supply takes the first of its options the bank can fill, and an
 * option's items count together (a potion's four tiers).
 */
export const SUPPLIES = {
  boots: [{ items: ['melvorD:Leather_Boots'], n: 1200 }],
  bows: [{ items: ['melvorF:Maple_Shortbow_U'], n: 1800 }, { items: ['melvorF:Normal_Shortbow_U'], n: 2100 }],
  cook: [{ items: ['melvorF:Generous_Cook_Potion_I', 'melvorF:Generous_Cook_Potion_II', 'melvorF:Generous_Cook_Potion_III', 'melvorF:Generous_Cook_Potion_IV'], n: 300 }],
  fuel: [{ items: ['melvorD:Maple_Logs'], n: 750 }, { items: ['melvorD:Normal_Logs'], n: 1800 }],
};
export const PARCEL = 2;
/** Act III opens at this Voyage level with a vessel of this tier or better (a brig: it sails under cloud). */
export const ACT3_LEVEL = 45;
export const ACT3_HULL = 3;
/** Act III's steps, in order. */
export const ACT3 = ['iii1', 'iii2', 'iii3', 'iii4', 'iii5'];
/** Where Act III's steps are played: Western Lighthouse's tower, Vane's picket at sea, the watch under cloud, home. */
export const PLACES3 = { iii1: 'WesternLighthouse', iii5: 'BeginningPort' };
export const PICKET = { q: 3, r: 21 };
export const WATCH = { q: 3, r: 24 };
/** Mara's passage, III.4: from the watch to Beginning Port, an ordinary passenger's fare, deadline and XP. */
export const MARA = { id: 'fare_keeper', name: 'Mara', to: 'BeginningPort' };
/** Keeper of a Berth, III.5: points of travel pace (paceCut), added before the gear cap. */
export const KEEPER_PACE = 3;
/** II.3, Bess's tin: a grade 1 story map with one answer, two hexes south-east of Western Lighthouse on the beach. */
export const TIN = {
  id: 'fare_tin', grade: 1, q: BEACH.q, r: BEACH.r,
  facts: [{ k: 'class', t: 'beach' }, { k: 'dir', place: 'WesternLighthouse', dir: 'SE' }, { k: 'from', place: 'WesternLighthouse', d: 2 }],
};

/** States of a closed step. */
export const CLOSED = ['paid', 'hist', 'skip', 'off'];

/**
 * What each step pays when it is reached (no back pay for 'hist', 'skip', 'off'). An item is { item, n } or, for a
 * share of the next hull's bill, { item, lo, hi }: one amount from lo to hi, rolled once per character (the story's
 * seed), so the card shows what the step will pay and a reload never rolls again (grantsFor). Act I pays toward the
 * longboat's goods (300 Oak Logs, 25 Pitch, 50 Iron Bars, 50 Big Bones): a quarter to a half of each (18 Dec 2026,
 * the user: "pay randomly from 25-50%").
 */
export const REWARDS = {
  p1: [{ item: 'melvorD:Shrimp', n: 20 }],
  p2: [{ item: 'melvorD:Normal_Logs', n: 25 }],
  p3: [{ item: 'melvorD:Normal_Logs', n: 25 }],
  p4: [{ gp: 250 }],
  p5: [{ card: 'hardport' }],
  p6: [{ item: 'voyage:Sack', n: 4 }, { chart: 'BeaconPort' }],
  p7: [{ gp: 2000 }],
  i1: [{ item: 'melvorD:Oak_Logs', lo: 75, hi: 150 }],
  i2: [{ item: 'voyage:Pitch', lo: 7, hi: 12 }],
  i3: [{ item: 'melvorD:Iron_Bar', lo: 13, hi: 25 }],
  i4: [{ item: 'melvorD:Big_Bones', lo: 13, hi: 25 }, { item: 'voyage:Crate', n: 1 }, { yard: YARD_NOTE }],
  // Act II pays toward the brig's goods (400 Teak Logs, 100 Steel Bars, 75 Pitch, 250 Big Bones), a quarter to a half
  // of each. The tin holds 25 casts of Superheat II (Magic 25: a Nature, three Earth and three Fire Runes a cast, two
  // bars from one ore's worth): 50 Steel Bars smelted from the captain's own 25 Iron Ore and 50 Coal. The two Air Runes
  // in the scene are the stones Kit put on each man, a keepsake, not pay.
  ii1: [{ item: 'voyage:Pitch', lo: 19, hi: 37 }],
  ii2: [{ item: 'melvorD:Teak_Logs', lo: 100, hi: 200 }],
  ii3: [{ item: 'melvorF:Nature_Rune', n: 25 }, { item: 'melvorD:Earth_Rune', n: 75 }, { item: 'melvorD:Fire_Rune', n: 75 }],
  ii4: [{ item: 'melvorD:Steel_Bar', lo: 25, hi: 50 }],
  ii5: [{ item: 'melvorD:Big_Bones', lo: 63, hi: 125 }, { item: 'voyage:Galley_Stove', n: 1 }],
  // Act III pays toward the galleon's goods (500 Yew Logs, 150 Mithril Bars, 150 Pitch, 550 Big Bones), a quarter to a
  // half of each; its last step gives the title (Keeper of a Berth and its pace, kept in the story record).
  iii1: [{ item: 'melvorD:Yew_Logs', lo: 125, hi: 250 }],
  iii2: [{ item: 'melvorD:Mithril_Bar', lo: 38, hi: 75 }],
  iii3: [{ item: 'voyage:Pitch', lo: 38, hi: 75 }],
  iii4: [{ item: 'melvorD:Big_Bones', lo: 138, hi: 275 }],
  iii5: [{ keeper: KEEPER_PACE }],
};

/**
 * What a card reward turns into for a captain who already owns every copy a deck may hold: half the Pitch a copy costs
 * at a port (24 Dec 2026, the user: they should get something else).
 */
export const SPARE = { hardport: { item: 'voyage:Pitch', n: 5 } };
/** A grant as it is paid and shown now: a card already owned `cap` times over becomes its spare. */
export const spareFor = (g, owned, cap) => (g.card !== undefined && SPARE[g.card] !== undefined && (owned?.[g.card] ?? 0) >= cap ? { ...SPARE[g.card] } : g);

/** The event that earns each step. */
const EARNS3 = { iii2: 'promise', iii3: 'watch', iii4: 'keeper', iii5: 'sign' };
const EARNS = { p1: 'trade', p2: 'load', p3: 'steps', p4: 'steps', p5: 'fight', p6: 'notice', p7: 'cargo', i2: 'tickets', i4: 'kit' };

export function defaultStory() {
  return { v: VERSION, st: {}, got: {}, prog: {}, skip: false, seeded: false, open1: false, pass: null, yard: false, pend: [], seed: 0, open2: false, grate: null, parcel: [], tin: false, open3: false, hat: false };
}

/** The largest roll seed (a positive 31-bit integer); 0 means none yet. */
export const SEED_MAX = 0x7fffffff;

/** The story with its roll seed set, if it has none: n from the live side's random roll (1 to SEED_MAX). */
export function withSeed(story, n) {
  const s = copy(story);
  if (s.seed === 0) s.seed = int(n, SEED_MAX);
  return s;
}

/** A number from 0 to 1, fixed by the seed and the step id (mulberry32 over an FNV-1a hash). */
function roll(seed, id) {
  let h = 2166136261 ^ seed;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  let t = (h + 0x6d2b79f5) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** A step's rewards for this character: every { lo, hi } share turned into its rolled amount n. */
export function grantsFor(s, id) {
  return (REWARDS[id] ?? []).map((g, i) => {
    if (g.lo === undefined) return { ...g };
    const n = g.lo + Math.floor(roll(s.seed, `${id}.${i}`) * (g.hi - g.lo + 1));
    return { item: g.item, n };
  });
}

const isStep = (id) => WEEK.includes(id) || ACT1.includes(id) || ACT2.includes(id) || ACT3.includes(id);
/** Grants waiting for bank room, at most (an act's pays and the next one's can overlap). */
export const PEND_MAX = 32;
/** A grant that failed (not one a full bank held back) is tried again this many times, then let go. */
export const TRIES_MAX = 10;
const int = (n, max) => (Number.isFinite(n) && n > 0 ? Math.min(Math.floor(n), max) : 0);

/** A save's story record, cleaned: unknown keys and bad values dropped, a missing record made new. */
export function cleanStory(raw) {
  const s = defaultStory();
  if (raw === null || typeof raw !== 'object') return s;
  for (const [id, v] of Object.entries(raw.st ?? {})) if (isStep(id) && CLOSED.includes(v)) s.st[id] = v;
  for (const [id, v] of Object.entries(raw.got ?? {})) if (isStep(id) && v === true && s.st[id] === undefined) s.got[id] = true;
  for (const id of ['p3', 'p4']) { const n = int(raw.prog?.[id], NEED[id]); if (n > 0) s.prog[id] = n; }
  const p2 = int(raw.prog?.p2, FOOD | FUEL);
  if (p2 > 0) s.prog.p2 = p2;
  s.skip = raw.skip === true;
  s.seeded = raw.seeded === true;
  s.open1 = raw.open1 === true;
  s.pass = typeof raw.pass === 'string' && raw.pass !== '' ? raw.pass : null;
  s.yard = raw.yard === true;
  if (Array.isArray(raw.pend)) s.pend = raw.pend.filter(okGrant).slice(0, PEND_MAX).map((g) => ({ ...g }));
  s.seed = int(raw.seed, SEED_MAX);
  s.open2 = raw.open2 === true;
  s.grate = typeof raw.grate === 'string' && METALS[raw.grate] !== undefined ? raw.grate : null;
  if (Array.isArray(raw.parcel)) s.parcel = [...new Set(raw.parcel.filter((x) => typeof x === 'string' && SUPPLIES[x] !== undefined))].slice(0, PARCEL);
  s.tin = raw.tin === true;
  s.open3 = raw.open3 === true;
  s.hat = raw.hat === true;
  return s;
}

function okGrant(g) {
  if (g === null || typeof g !== 'object' || int(g.tries, TRIES_MAX) >= TRIES_MAX) return false;
  if (typeof g.card === 'string' || typeof g.chart === 'string') return true;
  if (typeof g.item === 'string') return int(g.n, 1e6) > 0;
  return int(g.gp, 1e9) > 0;
}

const copy = (s) => cleanStory(s);

/** The lesson shown now, or null when all seven are closed. */
export function weekStep(s) {
  return WEEK.find((id) => s.st[id] === undefined) ?? null;
}
export const weekClosed = (s) => weekStep(s) === null;

/** Whether Act I's door is open (ctx: { level, hull } — the Voyage level and the best vessel tier). Once open it stays. */
export function act1Open(s, ctx) {
  if (s.open1) return true;
  const sixth = s.st.p6 !== undefined || s.skip;
  return sixth && (ctx?.level ?? 0) >= ACT1_LEVEL && (ctx?.hull ?? 0) >= ACT1_HULL;
}

/** Act I's step shown now, or null (not open, or done). */
export function act1Step(s, ctx) {
  if (!act1Open(s, ctx)) return null;
  return ACT1.find((id) => s.st[id] === undefined) ?? null;
}

/**
 * Whether Act II's door is open (ctx: { level, hull, board } — board: the Beginning Port cargo board is open). Once
 * open it stays.
 */
export function act2Open(s, ctx) {
  if (s.open2) return true;
  return s.st.i4 === 'paid' && (ctx?.level ?? 0) >= ACT2_LEVEL && (ctx?.hull ?? 0) >= ACT2_HULL && ctx?.board === true;
}

/** Act II's step shown now, or null (not open, or done). */
export function act2Step(s, ctx) {
  if (!act2Open(s, ctx)) return null;
  return ACT2.find((id) => s.st[id] === undefined) ?? null;
}

/** Whether Act III's door is open (ctx: { level, hull }). Once open it stays. */
export function act3Open(s, ctx) {
  if (s.open3) return true;
  return s.st.ii5 === 'paid' && (ctx?.level ?? 0) >= ACT3_LEVEL && (ctx?.hull ?? 0) >= ACT3_HULL;
}

/** Act III's step shown now, or null (not open, or done). */
export function act3Step(s, ctx) {
  if (!act3Open(s, ctx)) return null;
  return ACT3.find((id) => s.st[id] === undefined) ?? null;
}

/** The points of travel pace Keeper of a Berth adds (before the gear cap): KEEPER_PACE once III.5 is paid. */
export const keeperPace = (s) => (s?.st?.iii5 === 'paid' ? KEEPER_PACE : 0);

/** The metal chosen for the smith's order: its yard share is paid (II.1's crate may still be retaken). */
export function setGrate(story, metal) {
  const s = copy(story);
  if (METALS[metal] !== undefined) s.grate = metal;
  return s;
}
/** The two supplies left at Western Lighthouse (II.2), in the order picked. */
export function setParcel(story, list) {
  const s = copy(story);
  s.parcel = [...new Set((list ?? []).filter((x) => SUPPLIES[x] !== undefined))].slice(0, PARCEL);
  return s;
}
/** Bess's map handed over (II.3): it stays given; a lost one is given again. */
export function setTin(story, on = true) {
  const s = copy(story);
  s.tin = on === true;
  return s;
}

/**
 * The option of a supply the bank fills now (have: item id → count), or undefined: the first in order that it can.
 */
export function supplyOption(key, have) {
  for (const o of SUPPLIES[key] ?? []) if (o.items.reduce((n, id) => n + (have?.[id] ?? 0), 0) >= o.n) return o;
  return undefined;
}
/** What leaving an option takes from each of its items (the potion tiers lowest first): [{ item, n }]. */
export function supplyTake(option, have) {
  const out = [];
  let left = option.n;
  for (const id of option.items) {
    if (left <= 0) break;
    const n = Math.min(left, have?.[id] ?? 0);
    if (n > 0) { out.push({ item: id, n }); left -= n; }
  }
  return left > 0 ? [] : out;
}

/**
 * An event, noted. ev.k: 'trade' (a market in reach), 'load' ({ food, fuel }: what a load from the bank raised; food
 * and fuel may come in two loads),
 * 'steps' ({ land, sea, own }: ordinary steps committed, `own` when the sea ones were in your own vessel), 'fight' (a
 * practice hand finished or a band settled), 'notice' (a notice handed in), 'cargo' (a posted run finished), 'at'
 * ({ poi, known }: standing at a place), 'tickets' (I.2's action), 'kit' (Kit set down at Beginning Port).
 * Returns { story, earned } (the step ids newly earned); the input is not changed.
 */
export function note(story, ev, ctx) {
  const s = copy(story);
  const earned = [];
  const earn = (id) => {
    if (s.st[id] !== undefined || s.got[id]) return;
    s.got[id] = true;
    earned.push(id);
  };
  const k = ev?.k;
  // The week, from the first load: every lesson but p3 counts at any time.
  if (k === 'trade') earn('p1');
  if (k === 'load' && s.st.p2 === undefined && !s.got.p2) {
    s.prog.p2 = (s.prog.p2 ?? 0) | (ev.food ? FOOD : 0) | (ev.fuel ? FUEL : 0);
    if (s.prog.p2 === 0) delete s.prog.p2;
    else if (bits(s.prog.p2) >= NEED.p2) earn('p2');
  }
  if (k === 'fight') earn('p5');
  if (k === 'notice') earn('p6');
  if (k === 'cargo') earn('p7');
  if (k === 'steps') {
    const land = int(ev.land, 1e6);
    const sea = int(ev.sea, 1e6);
    if (weekStep(s) === 'p3' && !s.got.p3) {
      s.prog.p3 = Math.min(NEED.p3, (s.prog.p3 ?? 0) + land + sea);
      if (s.prog.p3 >= NEED.p3) earn('p3');
    }
    if (ev.own && sea > 0 && s.st.p4 === undefined && !s.got.p4) {
      s.prog.p4 = Math.min(NEED.p4, (s.prog.p4 ?? 0) + sea);
      if (s.prog.p4 >= NEED.p4) earn('p4');
    }
  }
  // Act III, in order: only the step shown counts. III.1 is the known tower; the rest are the live side's events.
  const step3 = act3Step(s, ctx);
  if (step3 !== null) {
    if (step3 === 'iii1' && k === 'at' && ev.known && ev.poi === PLACES3.iii1) earn('iii1');
    if (k === EARNS3[step3]) {
      // III.2: whether the captain had beaten Vane by then (his greeting), kept for the book.
      if (step3 === 'iii2') s.hat = ev.hat === true;
      earn(step3);
    }
  }
  // Act II, in order: only the step shown counts.
  const step2 = act2Step(s, ctx);
  if (step2 !== null) {
    if (k === 'cargo' && step2 === 'ii1' && ev.id === GRATE.id) earn('ii1');
    if (k === 'parcel' && step2 === 'ii2') earn('ii2');
    if (k === 'tin' && step2 === 'ii3') earn('ii3');
    if (k === 'rocks' && step2 === 'ii4') earn('ii4');
    if (k === 'wreck' && step2 === 'ii5') earn('ii5');
  }
  // Act I, in order: only the step shown counts.
  const step = act1Step(s, ctx);
  if (step !== null) {
    if (k === 'at' && ev.known && ev.poi === PLACES[step] && (step === 'i1' || step === 'i3')) earn(step);
    if (k === EARNS[step] && (step === 'i2' || step === 'i4')) {
      if (step !== 'i2' || ev.poi === PLACES.i2) earn(step);
    }
  }
  return { story: s, earned };
}

/**
 * Pays what is due, in order: the week's lesson shown while it is earned (or switched off: ctx.off, a set of lesson
 * ids the settings switch off), then Act I's step shown while it is earned. Returns { story, paid: [{ id, grants }],
 * closed: [ids closed with no pay] }; the input is not changed.
 */
export function settle(story, ctx) {
  const s = copy(story);
  const paid = [];
  const closed = [];
  for (let id = weekStep(s); id !== null; id = weekStep(s)) {
    if (s.got[id]) {
      s.st[id] = 'paid';
      delete s.got[id];
      paid.push({ id, grants: grantsFor(s, id) });
    } else if (ctx?.off?.has?.(id)) {
      s.st[id] = 'off';
      closed.push(id);
    } else break;
  }
  if (act1Open(s, ctx)) s.open1 = true;
  for (let id = act1Step(s, ctx); id !== null && s.got[id]; id = act1Step(s, ctx)) {
    s.st[id] = 'paid';
    delete s.got[id];
    paid.push({ id, grants: grantsFor(s, id) });
  }
  if (s.st.i4 === 'paid') s.pass = null;
  if (act2Open(s, ctx)) s.open2 = true;
  for (let id = act2Step(s, ctx); id !== null && s.got[id]; id = act2Step(s, ctx)) {
    s.st[id] = 'paid';
    delete s.got[id];
    paid.push({ id, grants: grantsFor(s, id) });
  }
  if (act3Open(s, ctx)) s.open3 = true;
  for (let id = act3Step(s, ctx); id !== null && s.got[id]; id = act3Step(s, ctx)) {
    s.st[id] = 'paid';
    delete s.got[id];
    paid.push({ id, grants: grantsFor(s, id) });
  }
  return { story: s, paid, closed };
}

/**
 * An older character, on the first load with the story: lessons its save already shows close with no pay. hist: { trade,
 * stores, hexes, vessel, met, hand, deliver } (true where the save shows it). Act I is never seeded.
 */
export function seed(story, hist) {
  const s = copy(story);
  if (s.seeded) return s;
  s.seeded = true;
  const shows = { p1: hist?.trade, p2: hist?.stores, p3: hist?.hexes, p4: hist?.vessel, p5: hist?.met, p6: hist?.hand, p7: hist?.deliver };
  for (const id of WEEK) {
    if (shows[id] === true && s.st[id] === undefined) {
      s.st[id] = 'hist';
      delete s.got[id];
    }
  }
  return s;
}

/** Skip the week: every lesson still open closes with no pay. Act I's door then needs only the level and a vessel. */
export function skipWeek(story) {
  const s = copy(story);
  for (const id of WEEK) if (s.st[id] === undefined) { s.st[id] = 'skip'; delete s.got[id]; }
  s.skip = true;
  return s;
}

/** The GP Kit's yard note takes off a hull's price: YARD_NOTE off the longboat, once, after I.4. */
export function yardOff(s, hull) {
  return hull === YARD_HULL && s.st.i4 === 'paid' && !s.yard ? YARD_NOTE : 0;
}

/** The yard note spent. */
export function useYard(story) {
  const s = copy(story);
  s.yard = true;
  return s;
}

/** Kit's passage taken (taskId) or dropped (null). */
export function setPass(story, taskId) {
  const s = copy(story);
  s.pass = typeof taskId === 'string' && taskId !== '' ? taskId : null;
  return s;
}

/** Grants that could not be paid now (a full bank, or one that failed: its `tries` counted), kept to pay later. */
export function queue(story, grants) {
  const s = copy(story);
  s.pend = [...s.pend, ...grants.filter(okGrant)].slice(0, PEND_MAX);
  return s;
}
export function unqueue(story) {
  const s = copy(story);
  const pend = s.pend;
  s.pend = [];
  return { story: s, pend };
}

/**
 * What the head pill shows: { kind: 'week', id, n, of, prog, need } for the lesson shown; { kind: 'act', act, id, n,
 * of } for an act's step (Act II's first, then Act I's, preferred over a trailing Day 7); { kind: 'wait', act, level,
 * hull, board? } while an act's door is shut after the one before; null when there is nothing left to show.
 */
export function pill(s, ctx) {
  const act3 = act3Step(s, ctx);
  if (act3 !== null) return { kind: 'act', act: 3, id: act3, n: ACT3.indexOf(act3) + 1, of: ACT3.length };
  const act2 = act2Step(s, ctx);
  if (act2 !== null) return { kind: 'act', act: 2, id: act2, n: ACT2.indexOf(act2) + 1, of: ACT2.length };
  const act = act1Step(s, ctx);
  const day = weekStep(s);
  if (act !== null && (day === null || day === 'p7')) return { kind: 'act', act: 1, id: act, n: ACT1.indexOf(act) + 1, of: ACT1.length };
  if (day !== null) {
    const need = NEED[day] ?? 1;
    const raw = s.prog[day] ?? 0;
    const prog = s.got[day] ? need : day === 'p2' ? bits(raw) : NEED[day] ? raw : 0;
    return { kind: 'week', id: day, n: WEEK.indexOf(day) + 1, of: WEEK.length, prog, need };
  }
  if (!act1Open(s, ctx)) return { kind: 'wait', act: 1, level: ACT1_LEVEL, hull: ACT1_HULL };
  if (s.st.i4 === 'paid' && !act2Open(s, ctx)) return { kind: 'wait', act: 2, level: ACT2_LEVEL, hull: ACT2_HULL, board: ctx?.board === true };
  if (s.st.ii5 === 'paid' && !act3Open(s, ctx)) return { kind: 'wait', act: 3, level: ACT3_LEVEL, hull: ACT3_HULL };
  return null;
}

/** Every step's state for the Journal: 'done' (paid), 'past' (hist, skip, off), 'now', 'ready' (earned, waits its turn), 'later'. */
export function ledger(s, ctx) {
  const now = new Set([weekStep(s), act1Step(s, ctx), act2Step(s, ctx), act3Step(s, ctx)].filter((x) => x !== null));
  const row = (id) => {
    const st = s.st[id];
    if (st === 'paid') return 'done';
    if (st !== undefined) return 'past';
    if (now.has(id)) return 'now';
    if (s.got[id]) return 'ready';
    return 'later';
  };
  return {
    week: WEEK.map((id) => ({ id, state: row(id), how: s.st[id] ?? null })),
    act1: act1Open(s, ctx) ? ACT1.map((id) => ({ id, state: row(id) })) : [],
    act2: act2Open(s, ctx) ? ACT2.map((id) => ({ id, state: row(id) })) : [],
    act3: act3Open(s, ctx) ? ACT3.map((id) => ({ id, state: row(id) })) : [],
  };
}
