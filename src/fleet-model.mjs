// The Folk fleet's pure rules: the boats built for Folks (a fishing boat for the Folk who holds Fishing, tenders for
// couriers who row a coast), where one may lie, the row out from its landing, its wear, and its save record.
// Hexes are terrain records ({ q, r, t, shore, cloud, ice }); `shore` is a sea hex's steps to the nearest land.
// No game objects here; covered by tests/fleet-model.test.mjs.

export const FLEET_KINDS = ['fishing', 'tender'];
/** Farthest from land a Folk boat lies or rows: the dinghy's reach, which covers every fish that names a distance. */
export const FLEET_REACH = 2;
/** Farthest a fishing boat is rowed from its landing, in hexes. */
export const ROW_MAX = 3;
/** The longest row along a coast to a fish farther off: the boat takes a new landing by that water. */
export const MOVE_MAX = 48;
/** The longest row home searched for: a tender's route may have taken it far along the coast. */
export const ROW_HOME_MAX = 2048;
/** One sea hex rowed: the dinghy's time. */
export const ROW_MS = 5 * 60 * 1000;
/** The Voyage level each boat of a kind opens at: one Folk holds Fishing, so one fishing boat. */
export const FLEET_LEVELS = { fishing: [30], tender: [50, 80] };
/** What the first boat of a kind costs; each further one costs NEXT_GP_X times the GP of the one before. */
export const FLEET_PRICE = {
  fishing: { gp: 500000, items: [{ id: 'melvorD:Willow_Logs', quantity: 150 }, { id: 'voyage:Pitch', quantity: 10 }] },
  tender: { gp: 3000000, items: [{ id: 'melvorD:Oak_Logs', quantity: 200 }, { id: 'melvorD:Iron_Bar', quantity: 30 }, { id: 'voyage:Pitch', quantity: 20 }] },
};
export const NEXT_GP_X = 3;
/** A fishing boat loses a point of condition for each FISH_WEAR_MS fished (2% an hour), a tender for each TENDER_WEAR_HEXES rowed. */
export const FISH_WEAR_MS = 30 * 60 * 1000;
export const TENDER_WEAR_HEXES = 40;
/** A storm over the boat takes this much at once. */
export const STORM_WEAR = 5;
/** Under WORN_COND the Folk fishes at WORN_RATE; at 0 the boat rows home. */
export const WORN_COND = 50;
export const WORN_RATE = 0.8;
export const FLEET_MAX = 8;

const SEA = ['water', 'shoal'];
const NEIGHBOURS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, -1], [-1, 1]];
const key = (q, r) => `${q},${r}`;
const isSea = (rec) => rec !== undefined && rec !== null && SEA.includes(rec.t);
const shoreOf = (rec) => (Number.isInteger(rec?.shore) ? rec.shore : 1);
const sameHex = (a, b) => a != null && b != null && a.q === b.q && a.r === b.r;
const condOf = (boat) => (Number.isFinite(boat?.cond) ? Math.min(100, Math.max(0, boat.cond)) : 100);

/** How many boats of `kind` a Voyage level allows. */
export const allowed = (kind, level) => (FLEET_LEVELS[kind] ?? []).filter((l) => level >= l).length;
export const ownedOf = (fleet, kind) => (fleet ?? []).filter((b) => b.kind === kind).length;

/**
 * Why another boat of `kind` can't be built, or undefined: { why: 'level', level } below the next one's level,
 * { why: 'full' } with every boat of the kind built.
 */
export function buildBlocker(kind, fleet, level) {
  const levels = FLEET_LEVELS[kind];
  if (levels === undefined) return { why: 'full' };
  const have = ownedOf(fleet, kind);
  if (have >= levels.length || (fleet ?? []).length >= FLEET_MAX) return { why: 'full' };
  return level >= levels[have] ? undefined : { why: 'level', level: levels[have] };
}

/** The bill for the next boat of `kind`, with `owned` of them built already. */
export function priceOf(kind, owned = 0) {
  const base = FLEET_PRICE[kind];
  if (base === undefined) return undefined;
  return { gp: base.gp * NEXT_GP_X ** Math.max(0, owned), items: base.items.map((x) => ({ ...x })) };
}

/**
 * May a Folk boat lie on this hex? Open sea within reach of land: not under cloud, not frozen, and not a combat area's
 * or a dungeon's hex. A named water (a port, a fishing point, a coral garden) is open like any other.
 */
export const mayLie = (rec) => isSea(rec) && rec.cloud !== true && rec.ice !== true && shoreOf(rec) <= FLEET_REACH
  && rec.area === undefined && rec.dungeon === undefined;

/** A landing: a land hex (a port's quay counts through its coast) with water beside it a boat may lie on. */
export const isLanding = (rec, neighbours) => rec !== undefined && !isSea(rec) && rec.cloud !== true && (neighbours ?? []).some(mayLie);

/**
 * Every hex a boat may be rowed to from `from` (its landing, or the hex it lies on) in at most `max` hexes, over the
 * water `get(q, r)` names (a terrain record or undefined): a Map of "q,r" -> { q, r, d, prev }, nearest first. The
 * start is not in it.
 */
export function rowSpots(from, get, max = ROW_MAX) {
  const out = new Map();
  if (from == null || typeof get !== 'function') return out;
  let frontier = [{ q: from.q, r: from.r }];
  const start = key(from.q, from.r);
  for (let d = 1; d <= max && frontier.length > 0; d += 1) {
    const next = [];
    for (const cur of frontier) {
      for (const [dq, dr] of NEIGHBOURS) {
        const q = cur.q + dq;
        const r = cur.r + dr;
        const k = key(q, r);
        if (k === start || out.has(k) || !mayLie(get(q, r))) continue;
        out.set(k, { q, r, d, prev: key(cur.q, cur.r) });
        next.push({ q, r });
      }
    }
    frontier = next;
  }
  return out;
}

/**
 * The row from `from` to `to`: [{ q, r, cls: 'water', ms }] for each hex entered, [] when already there, undefined
 * when `to` is out of reach. The same shape a road on foot has, so the walk machinery carries it.
 */
export function rowRoad(from, to, get, { max = ROW_MAX, ms = ROW_MS } = {}) {
  if (from == null || to == null) return undefined;
  if (sameHex(from, to)) return [];
  const spots = rowSpots(from, get, max);
  const road = [];
  for (let at = spots.get(key(to.q, to.r)); at !== undefined; at = spots.get(at.prev)) road.push({ q: at.q, r: at.r, cls: 'water', ms });
  return road.length === 0 ? undefined : road.reverse();
}

/**
 * The landing a boat lying on `hex` takes when it has rowed too far from its own: land beside that water, else land
 * beside the water next to it (a hex two from the shore). undefined with none it knows.
 */
export function landingFor(hex, get) {
  if (hex == null || typeof get !== 'function' || !mayLie(get(hex.q, hex.r))) return undefined;
  const around = (h) => NEIGHBOURS.map(([dq, dr]) => ({ q: h.q + dq, r: h.r + dr }));
  for (const w of [hex, ...around(hex).filter((h) => mayLie(get(h.q, h.r)))]) {
    const land = around(w).find((l) => isLanding(get(l.q, l.r), around(l).map((n) => get(n.q, n.r))));
    if (land !== undefined) return land;
  }
  return undefined;
}

/**
 * The row home: from the hex the boat lies on to its landing, over water and then one step ashore. Any length is
 * allowed (a tender may have rowed a long route away; a boat is never left out of reach); undefined only when no water
 * joins them. A road longer than a save holds is rowed in legs (rowLeg).
 */
export function rowHome(boat, get, { ms = ROW_MS, limit = ROW_HOME_MAX } = {}) {
  if (boat == null || boat.home == null) return undefined;
  if (sameHex(boat, boat.home)) return [];
  const spots = rowSpots(boat.home, get, limit);
  const here = spots.get(key(boat.q, boat.r));
  if (here === undefined) return undefined;
  const road = [];
  for (let at = spots.get(here.prev); at !== undefined; at = spots.get(at.prev)) road.push({ q: at.q, r: at.r, cls: 'water', ms });
  road.push({ q: boat.home.q, r: boat.home.r, cls: 'landing', ms });
  return road;
}

/**
 * A tender's `ground`, in the shape a road on foot takes one: the class of a hex it may row over, undefined elsewhere.
 * With it the courier's own stop search ("the quickest road to within a hex of the stop") ends a tender on the water
 * beside a coast stop, or on a port's or a fishing boat's own hex.
 */
export const seaGround = (get) => (q, r) => (mayLie(get(q, r)) ? 'water' : undefined);

/**
 * A tender's road to whichever of `ends` ({ q, r }) comes first, over water of any length: [{ q, r, cls, ms }] for each
 * hex entered, [] when it is on one already, undefined when no water joins them. `ground` as seaGround gives it;
 * `limit` caps the hexes searched. Every sea hex takes the same time, so the first road found is the quickest.
 */
export function findRowToAny(from, ends, ground, { limit = 20000, ms = ROW_MS } = {}) {
  if (from == null || typeof ground !== 'function') return undefined;
  const wanted = new Set((ends ?? []).filter((h) => ground(h.q, h.r) !== undefined).map((h) => key(h.q, h.r)));
  if (wanted.size === 0) return undefined;
  const start = key(from.q, from.r);
  if (wanted.has(start)) return [];
  const prev = new Map([[start, null]]);
  let frontier = [{ q: from.q, r: from.r }];
  let seen = 0;
  while (frontier.length > 0) {
    const next = [];
    for (const cur of frontier) {
      for (const [dq, dr] of NEIGHBOURS) {
        const q = cur.q + dq;
        const r = cur.r + dr;
        const k = key(q, r);
        if (prev.has(k) || ground(q, r) === undefined) continue;
        prev.set(k, key(cur.q, cur.r));
        if (wanted.has(k)) {
          const road = [];
          for (let at = k; at !== start; at = prev.get(at)) { const [aq, ar] = at.split(',').map(Number); road.push({ q: aq, r: ar, cls: 'water', ms }); }
          return road.reverse();
        }
        if ((seen += 1) > limit) return undefined;
        next.push({ q, r });
      }
    }
    frontier = next;
  }
  return undefined;
}
/** The same to one hex. */
export const findRow = (from, to, ground, opt) => (to == null ? undefined : findRowToAny(from, [to], ground, opt));

const hexDist = (a, b) => (Math.abs(a.q - b.q) + Math.abs(a.r - b.r) + Math.abs(a.q + a.r - b.q - b.r)) / 2;
/**
 * A tender's road from `from` to a stop on `hex`: to the stop's own hex if a boat may lie there (a boat at sea), else
 * to the water beside it (a stop ashore). [] when it is within a hex already, undefined when no water leads there.
 */
export function tenderRoad(from, hex, ground, opt) {
  if (from == null || hex == null) return undefined;
  if (hexDist(from, hex) <= 1) return [];
  return findRowToAny(from, [{ q: hex.q, r: hex.r }, ...NEIGHBOURS.map(([dq, dr]) => ({ q: hex.q + dq, r: hex.r + dr }))], ground, opt);
}
/** The water a tender lies on to serve a stop on `hex`: the hex itself, else water beside it; undefined with none. */
export function tenderStand(hex, ground) {
  if (hex == null || typeof ground !== 'function') return undefined;
  if (ground(hex.q, hex.r) !== undefined) return { q: hex.q, r: hex.r };
  const n = NEIGHBOURS.find(([dq, dr]) => ground(hex.q + dq, hex.r + dr) !== undefined);
  return n === undefined ? undefined : { q: hex.q + n[0], r: hex.r + n[1] };
}

/** Is the boat on its landing (beached), or out on the water? */
export const isBeached = (boat) => boat != null && sameHex(boat, boat.home);
/** The fishing rate a worn boat leaves its Folk. */
export const wornRate = (boat) => (condOf(boat) < WORN_COND ? WORN_RATE : 1);
/** A boat at 0% rows home. */
export const mustComeIn = (boat) => condOf(boat) <= 0 && !isBeached(boat);

/**
 * The boat after `ms` of fishing: whole points of condition come off for each FISH_WEAR_MS, the rest is carried in
 * `worn` so short spells add up.
 */
export function afterFishing(boat, ms) {
  const total = (Number.isFinite(boat.worn) ? boat.worn : 0) + Math.max(0, ms);
  const points = Math.floor(total / FISH_WEAR_MS);
  return { ...boat, cond: Math.max(0, condOf(boat) - points), worn: total - points * FISH_WEAR_MS };
}

/** The same for a tender, by hexes rowed (`worn` counts hexes). */
export function afterRowing(boat, hexes) {
  const total = (Number.isFinite(boat.worn) ? boat.worn : 0) + Math.max(0, hexes);
  const points = Math.floor(total / TENDER_WEAR_HEXES);
  return { ...boat, cond: Math.max(0, condOf(boat) - points), worn: total - points * TENDER_WEAR_HEXES };
}

export const afterStorm = (boat) => ({ ...boat, cond: Math.max(0, condOf(boat) - STORM_WEAR) });

/** The boat a Folk crews, and the boat lying on a hex. */
export const boatOf = (fleet, folkId) => (folkId == null ? undefined : (fleet ?? []).find((b) => b.crew === folkId));
export const boatsAt = (fleet, hex) => (fleet ?? []).filter((b) => sameHex(b, hex));
/** A Folk on water is safe only in its boat on that hex. */
export const afloat = (fleet, folkId, place) => { const b = boatOf(fleet, folkId); return b !== undefined && sameHex(b, place); };

/** The next free id: "f1", "f2"... */
export function nextId(fleet) {
  const used = new Set((fleet ?? []).map((b) => b.id));
  for (let i = 1; i <= FLEET_MAX + 1; i += 1) if (!used.has(`f${i}`)) return `f${i}`;
  return undefined;
}

/** A new boat, beached on its landing. */
export const newBoat = (fleet, kind, landing) => ({ id: nextId(fleet), kind, cond: 100, worn: 0, q: landing.q, r: landing.r, home: { q: landing.q, r: landing.r }, crew: null, name: '' });

// ---- a row under way --------------------------------------------------------------------------------------------------
// A boat under way keeps its row: { road, start, to, act, land? } (`land`: the landing it takes on arrival, after a
// row out past ROW_MAX). `to` is 'out' (to fish `act`, a fish's id, on the last
// hex), 'home' (back to its landing) or 'move' (to a new landing, the last hex). The time is the game clock's.
export const ROW_ENDS = ['out', 'home', 'move'];
export const ROW_ROAD_MAX = 64;
/** The first leg of a long row and the hexes left after it: { road, rest }. A leg is what one saved row holds. */
export const rowLeg = (road, max = ROW_ROAD_MAX) => ({ road: road.slice(0, max), rest: Math.max(0, road.length - max) });

/**
 * Where a Folk found on water with no boat under it is set ashore: the nearest hex of land within `max` hexes (a
 * landing first among those equally near), or undefined with none. `get` names every hex, known or not.
 */
export function ashoreFrom(hex, get, max = 12) {
  if (hex == null || typeof get !== 'function') return undefined;
  const around = (h) => NEIGHBOURS.map(([dq, dr]) => ({ q: h.q + dq, r: h.r + dr }));
  const land = (h) => { const rec = get(h.q, h.r); return rec !== undefined && rec !== null && !isSea(rec) && rec.cloud !== true; };
  if (land(hex)) return { q: hex.q, r: hex.r };
  const seen = new Set([key(hex.q, hex.r)]);
  let frontier = [{ q: hex.q, r: hex.r }];
  for (let d = 1; d <= max && frontier.length > 0; d += 1) {
    const next = [];
    for (const cur of frontier) for (const n of around(cur)) { const k = key(n.q, n.r); if (!seen.has(k)) { seen.add(k); next.push(n); } }
    const found = next.filter(land);
    if (found.length > 0) return found.find((l) => isLanding(get(l.q, l.r), around(l).map((n) => get(n.q, n.r)))) ?? found[0];
    frontier = next;
  }
  return undefined;
}

/** Where a row is at `now`: { reached, at, done, next }: hexes entered, the last one entered (undefined before the first), over or not, and when the next is entered. */
export function rowAt(row, now) {
  let at = row.start;
  let reached = 0;
  for (const step of row.road) {
    if (now < at + step.ms) return { reached, at: reached === 0 ? undefined : { q: row.road[reached - 1].q, r: row.road[reached - 1].r }, done: false, next: at + step.ms };
    at += step.ms;
    reached += 1;
  }
  const last = row.road[row.road.length - 1];
  return { reached, at: last === undefined ? undefined : { q: last.q, r: last.r }, done: true, next: undefined };
}
/** Ms left of a row at `now`, the legs still to come (`rest` hexes) counted in. */
export const rowLeft = (row, now) => Math.max(0, row.start + row.road.reduce((n, x) => n + x.ms, 0) - now) + (Number.isInteger(row.rest) && row.rest > 0 ? row.rest * ROW_MS : 0);

const coord = (n) => Number.isInteger(n) && Math.abs(n) <= 9999;
/** A row as the save may hold it, or undefined. */
export function cleanRow(row) {
  if (row === null || typeof row !== 'object' || !ROW_ENDS.includes(row.to) || !Number.isFinite(row.start) || !Array.isArray(row.road)) return undefined;
  if (row.road.length === 0 || row.road.length > ROW_ROAD_MAX) return undefined;
  const road = [];
  for (const x of row.road) {
    if (x === null || typeof x !== 'object' || !coord(x.q) || !coord(x.r) || !Number.isFinite(x.ms) || x.ms <= 0 || x.ms > 3600000) return undefined;
    road.push({ q: x.q, r: x.r, ms: Math.round(x.ms) });
  }
  const land = row.to === 'out' && coord(row.land?.q) && coord(row.land?.r) ? { land: { q: row.land.q, r: row.land.r } } : {};
  // A long row home goes in legs: the hexes still to row after this one.
  const rest = row.to === 'home' && Number.isInteger(row.rest) && row.rest > 0 && row.rest <= ROW_HOME_MAX ? { rest: row.rest } : {};
  return { road, start: Math.round(row.start), to: row.to, act: row.to === 'out' && typeof row.act === 'string' && /^[\w]+:[\w]+$/.test(row.act) ? row.act : null, ...land, ...rest };
}
/** A careen as the save may hold it ({ at, until, from, to }: hauled out on the landing while it mends), or undefined. */
export function cleanMend(c) {
  if (c === null || typeof c !== 'object' || ![c.at, c.until, c.from, c.to].every(Number.isFinite) || c.until < c.at || c.to < c.from || c.from < 0 || c.to > 100) return undefined;
  return { at: Math.round(c.at), until: Math.round(c.until), from: c.from, to: c.to };
}
/** What a careen has mended by `now`, in whole steps of `step` points; `to` once its time is up. */
export const mendedAt = (c, now, step = 10) => (now >= c.until ? c.to : Math.min(c.to, c.from + Math.floor(Math.max(0, now - c.at) / Math.max(1, (c.until - c.at) / Math.max(1, Math.ceil((c.to - c.from) / step)))) * step));

const ID_RE = /^f[1-9]$/;
const CREW_RE = /^[\w:.-]{1,64}$/;
const STORM_RE = /^-?\d{1,9}:\d{1,16}$/;
const ACT_RE = /^[\w]+:[\w]+$/;

/**
 * The fleet as the save may hold it: known kinds, whole coordinates, one boat an id and one boat a Folk, no more than
 * each kind's list of levels allows, FLEET_MAX in all. A record that fails is dropped, never mended into another boat.
 */
export function cleanFleet(list) {
  const out = [];
  const ids = new Set();
  const crews = new Set();
  for (const b of Array.isArray(list) ? list : []) {
    if (out.length >= FLEET_MAX) break;
    if (b === null || typeof b !== 'object' || !FLEET_KINDS.includes(b.kind) || typeof b.id !== 'string' || !ID_RE.test(b.id) || ids.has(b.id)) continue;
    if (!coord(b.q) || !coord(b.r) || !coord(b.home?.q) || !coord(b.home?.r)) continue;
    if (ownedOf(out, b.kind) >= FLEET_LEVELS[b.kind].length) continue;
    const crew = typeof b.crew === 'string' && CREW_RE.test(b.crew) && !crews.has(b.crew) ? b.crew : null;
    if (crew !== null) crews.add(crew);
    ids.add(b.id);
    const cap = b.kind === 'fishing' ? FISH_WEAR_MS : TENDER_WEAR_HEXES;
    // A row needs its Folk; a careen needs the boat on its landing with nobody rowing it.
    const row = crew === null ? undefined : cleanRow(b.row);
    const mend = row === undefined && sameHex(b, b.home) ? cleanMend(b.careen) : undefined;
    // The storm that last took its toll, kept while the boat is out: a reload under the same storm charges nothing more.
    const storm = !sameHex(b, b.home) && typeof b.storm === 'string' && STORM_RE.test(b.storm) ? b.storm : undefined;
    // What its Folk fished when a storm or ice stopped it, to start again when the water is clear.
    const held = crew !== null && b.kind === 'fishing' && !sameHex(b, b.home) && typeof b.held === 'string' && ACT_RE.test(b.held) ? b.held : undefined;
    out.push({
      id: b.id, kind: b.kind, cond: condOf(b), worn: Number.isFinite(b.worn) && b.worn >= 0 && b.worn < cap ? b.worn : 0,
      q: b.q, r: b.r, home: { q: b.home.q, r: b.home.r }, crew, name: typeof b.name === 'string' ? b.name.slice(0, 24) : '',
      ...(row === undefined ? {} : { row }), ...(mend === undefined ? {} : { careen: mend }), ...(storm === undefined ? {} : { storm }), ...(held === undefined ? {} : { held }),
    });
  }
  return out;
}
