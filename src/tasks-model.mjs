// Voyage tasks (phase 4): the pure rules of the harbour board's Notices. Slayer style: one task at a
// time, posted at the ports. Three kinds: set foot on a place you have not found, bring goods gathered after you take
// the task to a port you know, or (round 8) carry a passenger to a place you have found. No game objects here: the runtime (tasks.mjs) hands in plain data.

/** Notices a port posts each season (with the cargo, every 72 hours). */
export const NOTICES = 3;
/** A place to reach is at least this many hexes from the posting port (the user, 17 Oct 2026), and at most MAX. */
export const REACH_MIN = 10;
export const REACH_MAX = 30;
/** The nearest hex where the goods can be had is at least this many hexes from the hand-in port (the user). */
export const BRING_MIN = 8;
/** Pay (placeholders for the balance rerun): a hex of the way. A Reach task's GP is REACH_SHARE of
 *  what the trip costs by the game's own travel prices (the user, 18 Oct 2026: "150%"; at 150 GP a hex it paid about
 *  0.2% of the trip), never below REACH_PAY.gp a hex; each place pays once, so it can't be farmed. */
export const REACH_PAY = { gp: 150, xp: 30 };
export const REACH_SHARE = 1.5;

/** A Reach task's GP: REACH_SHARE of the trip's cost `routeGp` (unknown: undefined), rounded up to 100, or the floor. */
export function reachGp(routeGp, hexes) {
  const floor = hexes * REACH_PAY.gp;
  if (!Number.isFinite(routeGp) || routeGp <= 0) return floor;
  return Math.max(floor, Math.ceil((routeGp * REACH_SHARE) / 100) * 100);
}
/** A Reach task's Abyssal Pieces: REACH_SHARE of what the trip's Abyss hexes cost in them, rounded up to 10; 0 for none. */
export const reachAp = (routeAp) => (Number.isFinite(routeAp) && routeAp > 0 ? Math.ceil((routeAp * REACH_SHARE) / 10) * 10 : 0);

// ---- two maps (Into the Abyss; the user, 16 Dec 2026) ----------------------------------------------------------
// The Crimson Village's board posts too. Its notices lead to Abyss places and, some of them, home through the portal;
// a world board posts a few into the Abyss once you have been there. Distances across the maps count the portal as a
// step (the runtime passes that measure as `dist`); a notice across them is marked `x` and pays CROSS_PAY times more
// for the way. A place on the Abyss is kept with `m: 'abyss'`; the Abyss's hexes pay in Abyssal Pieces (`ap`).
/** The way's pay (GP and XP) across the maps. [BALANCE] */
export const CROSS_PAY = 1.5;
/** A place across the maps is at most this many hexes away, the portal's step counted. */
export const REACH_MAX_CROSS = 60;
/** The share of Reach notices that cross, when places on both maps qualify. [BALANCE] */
export const CROSS_SHARE = 1 / 3;
const mapOf = (h) => (h?.m === 'abyss' ? 'abyss' : undefined);
const sameMap = (a, b) => mapOf(a) === mapOf(b);
export const BRING_PAY = { gp: 100, xp: 20 };
/** Goods are paid at twice their sell price, as cargo is (4.22). */
export const GOODS_PAY = 2;
/** After a task is dropped, the next Take waits this long. */
export const WAIT_MS = 3600 * 1000;
/** A Bring task asks about this much work: the count is this time over the action's interval. */
export const WORK_MS = 20 * 60 * 1000;
export const BRING_MIN_N = 10;
export const BRING_MAX_N = 500;

// A hex with `m: 'abyss'` is on the Abyss map: no distance to a world-map hex (Infinity), whatever its numbers.
export const hexDist = (a, b) => ((a?.m === 'abyss') !== (b?.m === 'abyss') ? Infinity : (Math.abs(a.q - b.q) + Math.abs(a.q + a.r - b.q - b.r) + Math.abs(a.r - b.r)) / 2);

/** How many goods a Bring task asks for: about WORK_MS of work, a round number (5s under 50, then 10s). */
export function bringCount(intervalMs) {
  const raw = Number.isFinite(intervalMs) && intervalMs > 0 ? WORK_MS / intervalMs : BRING_MIN_N;
  const n = Math.min(BRING_MAX_N, Math.max(BRING_MIN_N, raw));
  const step = n < 50 ? 5 : 10;
  return Math.max(BRING_MIN_N, Math.round(n / step) * step);
}

/** The nearest of `zone` ({ q, r }[]) to `at`, in hexes; Infinity for none. */
export const zoneDistance = (at, zone, dist = hexDist) => zone.reduce((d, h) => Math.min(d, dist(at, h)), Infinity);

/**
 * A Reach notice from the port `post` ({ poi, q, r, m? }): one of `places` ({ poi, q, r, m? }: places not found yet
 * that your hulls can reach) between REACH_MIN and REACH_MAX hexes away (REACH_MAX_CROSS for one across the maps, by
 * `dist`), picked by `r`: one across the maps CROSS_SHARE of the time when both kinds qualify. Undefined when none
 * is. `costOf(place)` gives the trip's price by the game's travel prices, GP or { gp, ap }, priced by reachGp and
 * reachAp: null when there is no way for your hulls today (a sea place with no boat yet), and the place is not posted;
 * undefined when unknown, and it pays the floor.
 */
export function makeReach(post, places, r, id, costOf = () => undefined, dist = hexDist) {
  const p = pickPlace(post, places, r, costOf, dist);
  if (p === undefined) return undefined;
  const out = { id, k: 'reach', poi: p.poi, q: p.q, r: p.r, hexes: p.d, gp: p.x ? Math.ceil((reachGp(p.cost.gp, p.d) * p.mult) / 100) * 100 : reachGp(p.cost.gp, p.d), xp: Math.round(p.d * REACH_PAY.xp * p.mult) };
  return withMap(out, p, reachAp(p.cost.ap));
}

/** One of `places` for a notice from `post`, as makeReach picks it: { poi, q, r, m?, d, x, cost: { gp, ap }, mult }. */
function pickPlace(post, places, r, costOf, dist) {
  const pool = places.map((p) => ({ ...p, d: dist(post, p), x: !sameMap(post, p) }))
    .filter((p) => p.d >= REACH_MIN && p.d <= (p.x ? REACH_MAX_CROSS : REACH_MAX))
    .map((p) => ({ ...p, cost: costOf(p) })).filter((p) => p.cost !== null)
    .sort((a, b) => a.d - b.d || (a.poi < b.poi ? -1 : 1));
  if (pool.length === 0) return undefined;
  // Only a board with places across the maps draws for it, so a world board's notices stay as they were before.
  const cross = pool.filter((p) => p.x);
  const home = pool.filter((p) => !p.x);
  const from = cross.length === 0 ? home : home.length === 0 || r() < CROSS_SHARE ? cross : home;
  const p = from[Math.floor(r() * from.length)];
  const cost = typeof p.cost === 'object' && p.cost !== null ? p.cost : { gp: p.cost };
  return { ...p, cost, mult: p.x ? CROSS_PAY : 1 };
}
/** A notice's map marks: `m` for a place on the Abyss, `x` across the maps, `ap` for the Abyss's hexes of the way. */
function withMap(out, p, ap) {
  if (mapOf(p) === 'abyss') out.m = 'abyss';
  if (p.x) out.x = true;
  if (ap > 0) out.ap = Math.ceil((ap * p.mult) / 10) * 10;
  return out;
}

// ---- passengers (round 8, the user, 17 Dec 2026: content after the map is charted) ------------------------------
// When no place is left to find within a board's reach, its first notice is a passenger instead: carry them to a place
// you have found, 10 to 30 hexes off, picked as a Reach place is. They ride with you (a berth in every vessel, walking
// on land) until you stand on the place. Paid every season, so less than a Reach, which pays once a place.
/** The fare's share of the trip's cost by the game's travel prices, and its floor and XP a hex. [BALANCE] */
export const PASS_SHARE = 1.25;
export const PASS_PAY = { gp: 100, xp: 20 };
/** A late passenger pays this share of the fare, no XP and no rumour. [BALANCE] */
export const PASS_LATE = 0.5;
/** Who asks for a berth: proper names, the same in every language. */
export const PASS_NAMES = ['Agnes', 'Basil', 'Cora', 'Dunstan', 'Edda', 'Felix', 'Greta', 'Hugo', 'Iris', 'Jasper', 'Lotte', 'Milo', 'Odile', 'Quentin', 'Rosa', 'Silas', 'Tilda', 'Ulric', 'Vera', 'Yorick'];

/** A passenger's fare: PASS_SHARE of the trip's cost `routeGp`, rounded up to 100, never below the floor. */
export function passGp(routeGp, hexes) {
  const floor = hexes * PASS_PAY.gp;
  if (!Number.isFinite(routeGp) || routeGp <= 0) return floor;
  return Math.max(floor, Math.ceil((routeGp * PASS_SHARE) / 100) * 100);
}

/**
 * A passenger notice from `post`: to one of `places` ({ poi, q, r, m? }: places you have found that your hulls can
 * reach), picked as makeReach picks (the same distances, the same share across the maps), named from PASS_NAMES.
 * Undefined when none qualifies.
 */
export function makePassenger(post, places, r, id, costOf = () => undefined, dist = hexDist) {
  const p = pickPlace(post, places.filter((x) => x.poi !== post.poi), r, costOf, dist);
  if (p === undefined) return undefined;
  const name = PASS_NAMES[Math.floor(r() * PASS_NAMES.length)];
  const gp = passGp(p.cost.gp, p.d);
  const out = { id, k: 'pass', name, poi: p.poi, q: p.q, r: p.r, hexes: p.d, gp: p.x ? Math.ceil((gp * p.mult) / 100) * 100 : gp, xp: Math.round(p.d * PASS_PAY.xp * p.mult) };
  const ap = Number.isFinite(p.cost.ap) && p.cost.ap > 0 ? Math.ceil((p.cost.ap * PASS_SHARE) / 10) * 10 : 0;
  return withMap(out, p, ap);
}
/** What a late passenger pays: PASS_LATE of the fare (GP and Abyssal Pieces), rounded up to 100 and 10. */
export const lateFare = (task) => ({ gp: Math.ceil((task.gp * PASS_LATE) / 100) * 100, ap: task.ap > 0 ? Math.ceil((task.ap * PASS_LATE) / 10) * 10 : 0 });

/**
 * A Bring notice: one of `goods` ({ id, price, interval, zone: [{ q, r, m? }] }) to one of `ports` ({ poi, q, r, m? },
 * the ports you know, `post` among them), where the nearest hex the goods come from is BRING_MIN or more from the
 * hand-in, by `dist`. The posting port takes it in when it can; else another port. `skip`: goods already on this
 * board. A notice whose goods or posting port lie across the maps from its hand-in is marked `x` and pays CROSS_PAY
 * times more for the way.
 */
export function makeBring(post, goods, ports, r, id, skip = [], dist = hexDist) {
  const pool = [];
  for (const g of goods) {
    if (skip.includes(g.id) || !Array.isArray(g.zone) || g.zone.length === 0) continue;
    const here = zoneDistance(post, g.zone, dist);
    if (here >= BRING_MIN && Number.isFinite(here)) { pool.push({ g, to: post, d: here }); continue; }
    const far = ports.filter((p) => p.poi !== post.poi).map((p) => ({ p, d: zoneDistance(p, g.zone, dist) })).filter((x) => x.d >= BRING_MIN && Number.isFinite(x.d))
      .sort((a, b) => (a.p.poi < b.p.poi ? -1 : 1));
    if (far.length > 0) { const x = far[Math.floor(r() * far.length)]; pool.push({ g, to: x.p, d: x.d + dist(post, x.p) }); }
  }
  if (pool.length === 0) return undefined;
  pool.sort((a, b) => (a.g.id < b.g.id ? -1 : 1));
  const pick = pool[Math.floor(r() * pool.length)];
  const n = bringCount(pick.g.interval);
  const hexes = Math.max(1, Math.round(pick.d));
  const x = !sameMap(post, pick.to) || !Number.isFinite(zoneDistance(pick.to, pick.g.zone));
  const mult = x ? CROSS_PAY : 1;
  const out = {
    id, k: 'bring', item: pick.g.id, n, to: pick.to.poi, hexes,
    gp: Math.round(n * (pick.g.price ?? 0) * GOODS_PAY) + Math.round(hexes * BRING_PAY.gp * mult), xp: Math.round(hexes * BRING_PAY.xp * mult),
  };
  if (x) out.x = true;
  return out;
}

/**
 * A port's notices for a season: one Reach (when a place qualifies), else one passenger to a place found
 * (`foundPlaces`, when one qualifies), the rest Bring; NOTICES at most.
 */
export function makeNotices(post, season, { places = [], foundPlaces = [], goods = [], ports = [], costOf, dist = hexDist }, r) {
  const out = [];
  const id = (i) => `${post.poi}.${season}.t${i}`;
  const first = makeReach(post, places, r, id(0), costOf, dist) ?? makePassenger(post, foundPlaces, r, id(0), costOf, dist);
  if (first !== undefined) out.push(first);
  for (let i = 1; out.length < NOTICES && i <= NOTICES; i++) {
    const b = makeBring(post, goods, ports, r, id(i), out.filter((x) => x.k === 'bring').map((x) => x.item), dist);
    if (b === undefined) break;
    out.push(b);
  }
  return out;
}

/** Taking a notice: the task, with the count of its goods found so far (`base`), the port it was taken at, and when
 * it is due (`due`, 0: no deadline). */
export const takeTask = (notice, from, base = 0, at = 0, due = 0) => ({ ...notice, from, base: Math.max(0, Math.floor(base) || 0), at, due: Math.max(0, Math.floor(due) || 0) });

// ---- the deadline (the user, 21 Oct 2026: stakes for the flat mechanics) -----------------------------------------
// A Bring task is due DUE_SHARE times its plain trip after it is taken, online or offline; Reach has none. Late, the
// hand-in pays the goods once at their price: no pay for the way, no XP, no rumour. A passenger is due DUE_SHARE
// times the calm time of the real road there (`roadMs`, build .825: timed on the straight hexes, the deadline gave
// some trips three times their road and others, round long detours, less than the road itself); without a known road
// it falls back to the plain trip. Late, a passenger pays PASS_LATE of the fare.
export const DUE_SHARE = 1.5;
/** A Bring task's plain trip: out to the goods and on to the port (at most twice its hexes) at `hexMs` a hex, plus the
 * work of gathering them (WORK_MS). */
export const plainTripMs = (notice, hexMs) => 2 * Math.max(1, notice.hexes) * hexMs + WORK_MS;
/** When a notice taken at `now` is due; 0 for Reach, or without a pace (timed travel off). A passenger with `roadMs`
 * (the calm road's time) is timed on it. */
export const dueAt = (notice, hexMs, now, roadMs) => {
  if ((notice?.k !== 'bring' && notice?.k !== 'pass') || !(Number.isFinite(hexMs) && hexMs > 0)) return 0;
  const trip = notice.k === 'pass' && Number.isFinite(roadMs) && roadMs > 0 ? roadMs : plainTripMs(notice, hexMs);
  return now + Math.round(DUE_SHARE * trip);
};
export const isLate = (task, now) => Number.isFinite(task?.due) && task.due > 0 && now > task.due;
/** What a late hand-in pays: the goods once (the pay for the way and the doubling taken off). */
export const lateGp = (task) => Math.max(0, Math.round((task.gp - Math.round(task.hexes * BRING_PAY.gp * (task.x === true ? CROSS_PAY : 1))) / GOODS_PAY));

/** A Bring task's progress: goods found since it was taken, never above its count. */
export const progressOf = (task, foundNow) => (task?.k !== 'bring' ? 0 : Math.min(task.n, Math.max(0, (Math.floor(foundNow) || 0) - task.base)));

/** A Bring task can be handed in at its port: enough found since taken, and that many in the bank. */
export const canHandIn = (task, foundNow, inBank, atPoi) => task?.k === 'bring' && atPoi === task.to && progressOf(task, foundNow) >= task.n && inBank >= task.n;

/** Ms until the next Take after a drop (0: now). */
export const waitLeft = (wait, now) => Math.max(0, (Number.isFinite(wait) ? wait : 0) - now);

// ---- the save --------------------------------------------------------------------------------------------------
const whole = (v) => (Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
const str = (v) => typeof v === 'string' && v !== '';
function cleanNotice(x) {
  if (x === null || typeof x !== 'object' || !str(x.id)) return undefined;
  const base = { id: x.id, hexes: whole(x.hexes), gp: whole(x.gp), xp: whole(x.xp) };
  // Kept only when set, so a world notice saves as it always did (no `m`: the world map).
  const extra = { ...(x.x === true ? { x: true } : {}), ...(whole(x.ap) > 0 ? { ap: whole(x.ap) } : {}) };
  if (x.k === 'reach' && str(x.poi) && Number.isInteger(x.q) && Number.isInteger(x.r)) return { ...base, k: 'reach', poi: x.poi, q: x.q, r: x.r, ...(x.m === 'abyss' ? { m: 'abyss' } : {}), ...extra };
  if (x.k === 'bring' && str(x.item) && str(x.to) && whole(x.n) > 0) return { ...base, k: 'bring', item: x.item, n: whole(x.n), to: x.to, ...extra };
  if (x.k === 'pass' && str(x.name) && str(x.poi) && Number.isInteger(x.q) && Number.isInteger(x.r)) return { ...base, k: 'pass', name: x.name, poi: x.poi, q: x.q, r: x.r, ...(x.m === 'abyss' ? { m: 'abyss' } : {}), ...extra };
  return undefined;
}
/** The tasks record (save v14): { boards: { [poi]: { s, list } }, cur, wait }, anything unreadable dropped (a kind
 * a newer build added, too). */
export function cleanTasks(t) {
  const out = { boards: {}, cur: null, wait: 0 };
  if (t === null || typeof t !== 'object') return out;
  for (const [poi, b] of Object.entries(t.boards ?? {})) {
    if (b === null || typeof b !== 'object' || !Number.isInteger(b.s) || !Array.isArray(b.list)) continue;
    out.boards[poi] = { s: b.s, list: b.list.map(cleanNotice).filter(Boolean) };
  }
  const cur = t.cur === null ? undefined : cleanNotice(t.cur);
  if (cur !== undefined && str(t.cur.from)) out.cur = { ...cur, from: t.cur.from, base: whole(t.cur.base), at: whole(t.cur.at), due: whole(t.cur.due) };
  out.wait = whole(t.wait);
  return out;
}
