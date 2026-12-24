// Standing routes: a saved loop of stops that sails and works by itself, lap after lap. Pure: the saved routes, the one
// under way, and what comes next. Each leg is an ordinary voyage, paid in full; the game side is routes.mjs.

/** The Route Book, bought once at a port: it opens standing routes. */
export const ROUTE_BOOK = { level: 85, gp: 75000000, items: [{ id: 'voyage:Pitch', quantity: 200 }] };
export const ROUTES_MAX = 5;
export const STOPS_MIN = 2;
export const STOPS_MAX = 6;
/** The longest stay at a stop, in hours. */
export const STAY_HOURS = [1, 2, 4, 8, 12];
export const STAY_DEFAULT = 4;
/** Laps to run; 0 goes on until it is stopped. */
export const LAP_CHOICES = [0, 1, 2, 3, 5, 10];
/**
 * Voyage XP of a route's steps from its second lap on. Step XP never falls off with a known way, so a loop left alone
 * for days would out-earn every captain at the helm.
 */
export const LAP_XP_SHARE = 0.5;
/** A hull this worn or worse is mended at a stop where it can be. */
export const MEND_AT = 90;
/** A fight past its time is left between two monsters, or after this long whatever happens. */
export const FIGHT_GRACE_MS = 10 * 60000;
/** A route waiting to sail looks again this often. */
export const RETRY_MS = 60000;
/** A route waits this long for storms to clear on one leg, then sails through them. */
export const STORM_PATIENCE_MS = 3 * 60 * 60000;
export const HOUR_MS = 60 * 60000;

/** What a route is doing: sailing, at a stop, waiting to sail, or held until the player resumes it. */
export const STATES = ['go', 'work', 'wait', 'held'];
/** Why a route is held. */
export const HELD = ['food', 'fuel', 'gp', 'hull', 'berth', 'noway', 'uncharted', 'refused', 'adrift', 'died', 'course', 'player', 'untimed', 'idle', 'map', 'gone'];
/** What a route waits for. */
export const WAITS = ['storm', 'yard', 'band', 'busy'];

const int = (n) => Number.isInteger(n);
const nonNeg = (n) => (Number.isFinite(n) && n > 0 ? n : 0);
export const mapOf = (x) => (x?.m === 'abyss' ? 'abyss' : undefined);
const mapPart = (m) => (m === 'abyss' ? { m: 'abyss' } : {});
export const sameHex = (a, b) => a != null && b != null && a.q === b.q && a.r === b.r;

/** Why the Route Book can't be bought now: 'owned', 'charts' (needs Navigator's Charts), 'level', 'port', 'cost'; undefined when it can. */
export function bookBlocker(have) {
  if (have.owned) return 'owned';
  if (have.level < ROUTE_BOOK.level) return 'level';
  if (!have.charts) return 'charts';
  if (!have.atPort) return 'port';
  if (have.gp < ROUTE_BOOK.gp || ROUTE_BOOK.items.some(({ id, quantity }) => (have.items?.[id] ?? 0) < quantity)) return 'cost';
  return undefined;
}

/** A stop: `{ q, r, h (hours), c? (the work, a voyage's arrival choice) }`; no `c` passes through. */
export function cleanStop(s, cleanChoice) {
  if (s === null || typeof s !== 'object' || !int(s.q) || !int(s.r)) return undefined;
  const c = s.c === undefined ? undefined : cleanChoice(s.c);
  return { q: s.q, r: s.r, h: STAY_HOURS.includes(s.h) ? s.h : STAY_DEFAULT, ...(c === undefined ? {} : { c }) };
}
const cleanStops = (raw, cleanChoice) => (Array.isArray(raw) ? raw : []).map((s) => cleanStop(s, cleanChoice)).filter((s) => s !== undefined).slice(0, STOPS_MAX);
const cleanLaps = (n) => (LAP_CHOICES.includes(n) ? n : 0);

export function cleanRoute(raw, cleanChoice) {
  if (raw === null || typeof raw !== 'object' || !int(raw.id) || raw.id < 1) return undefined;
  const stops = cleanStops(raw.stops, cleanChoice);
  if (stops.length === 0) return undefined;
  return { id: raw.id, ...mapPart(mapOf(raw)), stops, laps: cleanLaps(raw.laps), mend: raw.mend !== false };
}

const emptyTotals = () => ({ work: 0, sail: 0, hexes: 0, gp: 0, ap: 0, xp: 0, ax: 0, laps: 0, worked: 0, missed: 0 });
const cleanTotals = (raw) => { const out = emptyTotals(); for (const k of Object.keys(out)) out[k] = nonNeg(raw?.[k]); return out; };

/** The stops whose work could not start when last reached, each with its reason: a language key and, for a level, its number. */
function cleanNotes(raw, stops) {
  const out = [];
  for (const n of Array.isArray(raw) ? raw : []) {
    if (!int(n?.i) || n.i < 0 || n.i >= stops || typeof n.wk !== 'string' || !/^MOD_VOY_\w+$/.test(n.wk) || out.some((x) => x.i === n.i)) continue;
    out.push({ i: n.i, wk: n.wk, ...(int(n.wl) ? { wl: n.wl } : {}) });
  }
  return out.sort((a, b) => a.i - b.i);
}
/** The notes after stop `i` was reached: `why` ({ wk, wl? }) when its work could not start, else none for it. */
export const noteStop = (notes, i, why) => [...(notes ?? []).filter((n) => n.i !== i), ...(why === undefined ? [] : [{ i, wk: why.wk, ...(why.wl === undefined ? {} : { wl: why.wl }) }])].sort((a, b) => a.i - b.i);

export function cleanRun(raw, cleanChoice) {
  const base = cleanRoute(raw, cleanChoice);
  if (base === undefined || routeProblem(base.stops) !== undefined || !int(raw.i) || raw.i < 0 || raw.i >= base.stops.length) return null;
  const st = STATES.includes(raw.st) ? raw.st : 'held';
  const why = st === 'held' ? (HELD.includes(raw.why) ? raw.why : 'refused') : st === 'wait' && WAITS.includes(raw.why) ? raw.why : undefined;
  return {
    ...base,
    i: raw.i,
    lap: int(raw.lap) && raw.lap > 0 ? raw.lap : 1,
    st,
    ...(why === undefined ? {} : { why }),
    at: nonNeg(raw.at),
    until: nonNeg(raw.until),
    ...(raw.on === true ? { on: true } : {}),
    ...(raw.here === true ? { here: true } : {}),
    ...(nonNeg(raw.since) > 0 ? { since: raw.since } : {}),
    ...(nonNeg(raw.tried) > 0 ? { tried: raw.tried } : {}),
    notes: cleanNotes(raw.notes, base.stops.length),
    idle: int(raw.idle) && raw.idle > 0 ? raw.idle : 0,
    tot: cleanTotals(raw.tot),
  };
}

/** `record.routes`: { owned, list, run }. */
export function cleanRoutes(raw, cleanChoice) {
  const seen = new Set();
  const list = (Array.isArray(raw?.list) ? raw.list : []).map((r) => cleanRoute(r, cleanChoice))
    .filter((r) => r !== undefined && !seen.has(r.id) && seen.add(r.id)).slice(0, ROUTES_MAX);
  return { owned: raw?.owned === true, list, run: raw?.run == null ? null : cleanRun(raw.run, cleanChoice) };
}

/** What stops a route from starting: 'few', 'twice' (a stop next to itself in the loop), 'nowork'; undefined when it can. */
export function routeProblem(stops) {
  if (stops.length < STOPS_MIN) return 'few';
  if (stops.some((s, i) => sameHex(s, stops[(i + 1) % stops.length]))) return 'twice';
  if (!stops.some((s) => s.c !== undefined)) return 'nowork';
  return undefined;
}

// ---- editing ---------------------------------------------------------------------------------------------------------
/** The stops with `hex` added at the end; unchanged when full or when it would stand next to itself. */
export function addStop(stops, hex) {
  if (stops.length >= STOPS_MAX || sameHex(stops[stops.length - 1], hex)) return stops;
  return [...stops, { q: hex.q, r: hex.r, h: STAY_DEFAULT }];
}
export const removeStop = (stops, at) => stops.filter((_, i) => i !== at);
export function moveStop(stops, at, by) {
  const to = at + by;
  if (at < 0 || at >= stops.length || to < 0 || to >= stops.length) return stops;
  const out = [...stops];
  [out[at], out[to]] = [out[to], out[at]];
  return out;
}
export const setStop = (stops, at, part) => stops.map((s, i) => {
  if (i !== at) return s;
  const next = { ...s, ...part };
  if (next.c === undefined) delete next.c;
  return next;
});
/** The lowest id no saved route has. */
export function freeId(list) { let id = 1; while (list.some((r) => r.id === id)) id += 1; return id; }
/** The list with `route` saved over the one of its id, or added; unchanged when full. */
export function saveRoute(list, route) {
  if (list.some((r) => r.id === route.id)) return list.map((r) => (r.id === route.id ? route : r));
  return list.length >= ROUTES_MAX ? list : [...list, route];
}

// ---- running ---------------------------------------------------------------------------------------------------------
/** A route set going at game time `now`, bound for the stop at `here`, or for the first one. */
export function startRun(route, here, now) {
  const found = Math.max(0, route.stops.findIndex((s) => sameHex(s, here)));
  const copy = JSON.parse(JSON.stringify(route));
  return { ...copy, stops: [...copy.stops.slice(found), ...copy.stops.slice(0, found)], i: 0, lap: 1, st: 'go', at: now, until: 0, idle: 0, notes: [], tot: emptyTotals() };
}
const without = (run, ...keys) => { const out = { ...run }; for (const k of keys) delete out[k]; return out; };

/**
 * The stop is reached: `started` its work runs, `missed` it had work that could not start. A stop with nothing to do is
 * left at once.
 */
export function reachStop(run, { now, started = false, missed = false }) {
  const stop = run.stops[run.i];
  return {
    ...without(run, 'why', 'since', 'tried', 'on', 'here'),
    st: 'work',
    here: true,
    at: now,
    until: started ? now + stop.h * HOUR_MS : now,
    ...(started ? { on: true } : {}),
    idle: started ? 0 : missed ? run.idle + 1 : run.idle,
    tot: { ...run.tot, worked: run.tot.worked + (started ? 1 : 0), missed: run.tot.missed + (missed ? 1 : 0) },
  };
}
/** Every working stop in a row could not start: the route has nothing left to do. */
export const nothingWorks = (run) => run.idle >= run.stops.filter((s) => s.c !== undefined).length;

/**
 * Whether the stop is over: `running` its work still runs, `fight` it is a fight, `dungeon` a dungeon, `between` no
 * monster stands before you (in a dungeon: between two runs).
 */
export function stayOver(run, { now, running, fight = false, dungeon = false, between = false }) {
  if (run.on !== true || !running) return true;
  if (now < run.until) return false;
  if (dungeon) return between;
  return !fight || between || now >= run.until + FIGHT_GRACE_MS;
}
/** The stop after this one: { i, lap, over } (`over`: the last lap is done). */
export function nextStop(run) {
  const last = run.i >= run.stops.length - 1;
  return { i: last ? 0 : run.i + 1, lap: run.lap + (last ? 1 : 0), over: last && run.laps > 0 && run.lap >= run.laps };
}
/** Off to the next stop at `now`: the time worked counted, the lap too. */
export function leaveStop(run, now) {
  const n = nextStop(run);
  const worked = run.on === true ? Math.max(0, now - run.at) : 0;
  return {
    ...without(run, 'why', 'since', 'tried', 'on', 'here'), i: n.i, lap: n.lap, st: 'go', at: now, until: 0,
    tot: { ...run.tot, work: run.tot.work + worked, laps: run.tot.laps + (n.lap > run.lap ? 1 : 0) },
  };
}
/** The work ended while the route is still at the stop: its time is counted, nothing runs. */
export const restStop = (run, now) => ({ ...without(run, 'on'), tot: { ...run.tot, work: run.tot.work + (run.on === true ? Math.max(0, now - run.at) : 0) } });
/**
 * Waiting at the stop to sail (`why`, a WAITS). The two waits with an end are timed apart: `since` is when the storms of
 * this leg were first waited for, `tried` when it was first refused without a reason. The yard and a band start the
 * storms' time anew: hours in the yard are no hours of waiting for the weather.
 */
export const waitAt = (run, why, now, until) => ({
  ...without(run, 'since', 'tried'), st: 'wait', why,
  ...(why === 'storm' ? { since: run.since ?? now } : why === 'busy' ? { ...(run.since === undefined ? {} : { since: run.since }), tried: run.tried ?? now } : {}),
  until: Math.max(now, until ?? now + RETRY_MS),
});
/** The leg to stop `i` begins: whatever it waited for is over. */
export const setSail = (run) => ({ ...without(run, 'why', 'since', 'tried', 'on', 'here'), st: 'go', until: 0 });
/** Held where it stands, until the player resumes it. */
export const hold = (run, why, now) => ({ ...without(run, 'since', 'tried', 'on', 'here'), st: 'held', why, at: now, until: 0, tot: { ...run.tot, work: run.tot.work + (run.on === true ? Math.max(0, now - run.at) : 0) } });
/**
 * Under way again: to the stop it was bound for, or from the stop you stand on when that is another one (not the one
 * just done, whose stay is over).
 */
export function resumeRun(run, here, now) {
  const found = run.stops.findIndex((s, i) => i >= run.i && sameHex(s, here));
  const done = run.stops[(run.i + run.stops.length - 1) % run.stops.length];
  const any = sameHex(done, here) && !sameHex(run.stops[run.i], here) ? run.i : found >= 0 ? found : run.stops.findIndex((s) => sameHex(s, here));
  return { ...without(run, 'why', 'since', 'tried', 'on', 'here'), i: any >= 0 ? any : run.i, st: 'go', at: now, until: 0, idle: 0 };
}
/**
 * A leg sailed (or as much of it as was): its hexes, time, fares and Voyage XP added to the route's totals; on the Abyss
 * the fares in Abyssal Pieces (`ap`) and the abyssal XP (`ax`) too.
 */
export const addLeg = (run, { hexes, ms, gp, ap, xp, ax }) => {
  const tot = { ...run.tot };
  for (const [k, n] of Object.entries({ hexes, sail: ms, gp, ap, xp, ax })) tot[k] = nonNeg(tot[k]) + nonNeg(n);
  return { ...run, tot };
};
/** The share of a step's Voyage XP the route pays now. The way back to the first stop still belongs to the lap it closes. */
export const xpShare = (run) => (run != null && run.st === 'go' && run.lap - (run.i === 0 ? 1 : 0) > 1 ? LAP_XP_SHARE : 1);

/** Totals since an earlier look (`before`), for the lines told when the player is back. */
export function totalsSince(run, before) {
  const out = {};
  for (const k of Object.keys(run.tot)) out[k] = Math.max(0, run.tot[k] - (before?.[k] ?? 0));
  return out;
}

/**
 * A lap in figures from its legs ([{ ms, gp, ap, food, fuel, wear }], one per stop, undefined where there is no way) and
 * the stays: { sail, stay, ms, gp, ap, food, fuel, wear, day (GP of fares a day), whole (every leg known) }.
 */
export function lapSum(stops, legs) {
  const out = { sail: 0, stay: 0, ms: 0, gp: 0, ap: 0, food: 0, fuel: 0, wear: 0, day: 0, whole: legs.length === stops.length && legs.every((l) => l !== undefined) };
  for (const s of stops) if (s.c !== undefined) out.stay += s.h * HOUR_MS;
  for (const l of legs) { if (l === undefined) continue; out.sail += nonNeg(l.ms); for (const k of ['gp', 'ap', 'food', 'fuel', 'wear']) out[k] += nonNeg(l[k]); }
  out.ms = out.sail + out.stay;
  out.day = out.ms > 0 ? out.gp * (24 * HOUR_MS / out.ms) : 0;
  return out;
}
