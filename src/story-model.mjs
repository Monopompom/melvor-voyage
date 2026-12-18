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
/** States of a closed step. */
export const CLOSED = ['paid', 'hist', 'skip', 'off'];

/** What each step pays when it is reached (no back pay for 'hist', 'skip', 'off'). */
export const REWARDS = {
  p1: [{ item: 'melvorD:Shrimp', n: 20 }],
  p2: [{ item: 'melvorD:Normal_Logs', n: 25 }],
  p3: [{ item: 'melvorD:Normal_Logs', n: 25 }],
  p4: [{ gp: 250 }],
  p5: [{ card: 'hardport' }],
  p6: [{ item: 'voyage:Sack', n: 4 }, { chart: 'BeaconPort' }],
  p7: [{ gp: 2000 }],
  i1: [{ item: 'melvorD:Normal_Logs', n: 10 }],
  i2: [{ item: 'melvorD:Shrimp', n: 10 }],
  i3: [],
  i4: [{ item: 'voyage:Crate', n: 1 }, { yard: YARD_NOTE }],
};

/** The event that earns each step. */
const EARNS = { p1: 'trade', p2: 'load', p3: 'steps', p4: 'steps', p5: 'fight', p6: 'notice', p7: 'cargo', i2: 'tickets', i4: 'kit' };

export function defaultStory() {
  return { v: VERSION, st: {}, got: {}, prog: {}, skip: false, seeded: false, open1: false, pass: null, yard: false, pend: [] };
}

const isStep = (id) => WEEK.includes(id) || ACT1.includes(id);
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
  if (Array.isArray(raw.pend)) s.pend = raw.pend.filter(okGrant).slice(0, 20).map((g) => ({ ...g }));
  return s;
}

function okGrant(g) {
  if (g === null || typeof g !== 'object') return false;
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
      paid.push({ id, grants: REWARDS[id].map((g) => ({ ...g })) });
    } else if (ctx?.off?.has?.(id)) {
      s.st[id] = 'off';
      closed.push(id);
    } else break;
  }
  if (act1Open(s, ctx)) s.open1 = true;
  for (let id = act1Step(s, ctx); id !== null && s.got[id]; id = act1Step(s, ctx)) {
    s.st[id] = 'paid';
    delete s.got[id];
    paid.push({ id, grants: REWARDS[id].map((g) => ({ ...g })) });
  }
  if (s.st.i4 === 'paid') s.pass = null;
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

/** Grants that could not be paid now (a full bank), kept to pay later. */
export function queue(story, grants) {
  const s = copy(story);
  s.pend = [...s.pend, ...grants.filter(okGrant)].slice(0, 20);
  return s;
}
export function unqueue(story) {
  const s = copy(story);
  const pend = s.pend;
  s.pend = [];
  return { story: s, pend };
}

/**
 * What the head pill shows: { kind: 'week', id, n, of, prog, need } for the lesson shown; { kind: 'act', id, n, of }
 * for Act I's step (preferred over a trailing Day 7); { kind: 'wait', level, hull } while Act I's door is shut after
 * the week; null when there is nothing left to show.
 */
export function pill(s, ctx) {
  const act = act1Step(s, ctx);
  const day = weekStep(s);
  if (act !== null && (day === null || day === 'p7')) return { kind: 'act', id: act, n: ACT1.indexOf(act) + 1, of: ACT1.length };
  if (day !== null) {
    const need = NEED[day] ?? 1;
    const raw = s.prog[day] ?? 0;
    const prog = s.got[day] ? need : day === 'p2' ? bits(raw) : NEED[day] ? raw : 0;
    return { kind: 'week', id: day, n: WEEK.indexOf(day) + 1, of: WEEK.length, prog, need };
  }
  if (!act1Open(s, ctx)) return { kind: 'wait', level: ACT1_LEVEL, hull: ACT1_HULL };
  return null;
}

/** Every step's state for the Journal: 'done' (paid), 'past' (hist, skip, off), 'now', 'ready' (earned, waits its turn), 'later'. */
export function ledger(s, ctx) {
  const now = new Set([weekStep(s), act1Step(s, ctx)].filter((x) => x !== null));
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
  };
}
