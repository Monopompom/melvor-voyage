// Plan a voyage, the rules (build .119): the Navigator's Charts unlock, what loading at a stop puts
// in the stores, and cutting a route into legs at loading places. Pure: the game side is src/planner.mjs, which hands
// in the leg pricing (stores.mjs) and the loading places (stores-model.mjs loadingAt) as functions. Modules are
// loaded one by one through ctx.loadModule, so stores-model.mjs comes in as the argument `S`, not an import.

/**
 * The unlock (decided 16 Oct 2026): from this Voyage level, bought once at a port. The GP is priced in days of the
 * game's fares since build .399 (the brig's price, five levels before: 300,000 was a token beside them).
 */
export const NAVIGATOR = { level: 50, // voyage-model.mjs NAVIGATOR_LEVEL (the milestone)
  gp: 10000000, items: [{ id: 'voyage:Pitch', quantity: 100 }] };

/**
 * Why Navigator's Charts can't be bought now, or undefined when they can: 'owned', 'level', 'port' (not standing on
 * a port), 'cost' (short of GP or items). `have` = { owned, level, atPort, gp, items: { id: qty } }.
 */
export function navigatorBlocker(have) {
  if (have.owned) return 'owned';
  if (have.level < NAVIGATOR.level) return 'level';
  if (!have.atPort) return 'port';
  if (have.gp < NAVIGATOR.gp || NAVIGATOR.items.some(({ id, quantity }) => (have.items?.[id] ?? 0) < quantity)) return 'cost';
  return undefined;
}

/**
 * What loading at a place does, as the stores block's Load does it item by item: the bank's best food first, then
 * fuel, each up to the stores limit (stores-model.mjs loadCount: the last item may spill over). `bank` is
 * [{ id, kind: 'food' | 'fuel', unit, qty }] in the order to load. Returns { stores, bank (with the quantities left),
 * used: [{ id, n, kind, added }] }; nothing changes at a rate of 0. `S`: stores-model.mjs.
 */
export function simulateLoad(S, stores, cap, rates, bank, planLoad) {
  const out = { food: stores.food, fuel: stores.fuel };
  const left = bank.map((x) => ({ ...x }));
  const used = [];
  // Local supply (4.4a): `rates` may be the places in reach, each with its stock ({ key, place, food, fuel, stock }),
  // loaded through supply-model planLoad (best rate first, each up to its stock), the stocks drawn item by item.
  const sources = Array.isArray(rates) && typeof planLoad === 'function' ? rates.map((s) => ({ ...s, stock: { ...s.stock } })) : undefined;
  // What each place gave, in stores units by key ({ food, fuel }): a later stop of the same trip finds it gone.
  const drawn = {};
  for (const x of left) {
    let n;
    let added;
    if (sources !== undefined) {
      const p = planLoad(S, x.unit, x.qty, cap[x.kind] - out[x.kind], sources, x.kind);
      n = p.n;
      added = p.added;
      for (const part of p.parts) {
        const s = sources.find((y) => y.key === part.key);
        if (s !== undefined) s.stock[x.kind] -= part.added;
        drawn[part.key] ??= { food: 0, fuel: 0 };
        drawn[part.key][x.kind] += part.added;
      }
    } else {
      const rate = rates?.[x.kind] ?? 0;
      n = S.loadCount(x.unit, rate, x.qty, cap[x.kind] - out[x.kind]);
      added = n > 0 ? S.loadAmount(x.unit, n, rate) : 0;
    }
    if (n <= 0) continue;
    out[x.kind] = x.kind === 'food' ? Math.min(cap.food, out.food + added) : S.roundFuel(Math.min(cap.fuel, out.fuel + added));
    x.qty -= n;
    used.push({ id: x.id, n, kind: x.kind, added });
  }
  return { stores: out, bank: left, used, drawn };
}

/** Two `drawn` maps (simulateLoad) added up, key by key: what the stops so far took from each place. */
export function addDrawn(a, b) {
  const out = {};
  for (const m of [a, b]) for (const [k, v] of Object.entries(m ?? {})) {
    out[k] ??= { food: 0, fuel: 0 };
    out[k].food += v?.food ?? 0;
    out[k].fuel += v?.fuel ?? 0;
  }
  return out;
}

/**
 * Cuts a route of `n` steps into legs (hex 0 is where you stand, hex n the destination; step i enters hex i + 1).
 *  - `price(have, from, to)` prices steps from..to-1 starting with `have` (food, fuel and hull condition): a
 *    stores-model planMove result ({ ok, food, fuel, cond, why, at }).
 *  - `loadAt(i, have, bank, taken)` loads at hex i: undefined where nothing can be loaded, else simulateLoad's result
 *    plus `place` (the loading place's id). `taken`: what the stops before it drew from each place (addDrawn of their
 *    `drawn`), so two stops in reach of one place share its stock instead of both counting all of it.
 * The whole rest of the way when it can be paid, else the farthest loading place it reaches, where the stores are
 * refilled. When the way can't go on from there (the place had little left), the nearer places are tried in turn
 * (build .792: with more food to start, the plan ran past a full farm to a nearly empty one and said nowhere could
 * load; with less it found the way). A route tries at most `budget` stops; a stop already failed from the same hex
 * with as much in the stores is not tried again. Loading where you stand comes first when the way can't be paid
 * without it. Returns
 * { ok, legs: [{ from, to, load? }], have (what is left at the end), why, at } with `load` the stop's loading at
 * hex `to`, and `depart` the loading at hex 0 when there is one; on failure `why`/`at` come from the leg that failed.
 */
/** A loading worth a stop: at least one whole unit of food or fuel goes in (build .386; "Stock up (+0.06 fuel)" at a nearly full tank). */
export const worthLoading = (l) => l !== undefined && l.used.some((u) => (u.added ?? u.n ?? 0) >= 1);
export function splitLegs(n, have, bank, price, loadAt, budget = 32) {
  let cur = have;
  let stock = bank;
  let taken = {};
  let depart;
  if (n <= 0) return { ok: true, legs: [], have: cur };
  if (!price(cur, 0, n).ok) {
    const l = loadAt(0, cur, stock, taken);
    if (worthLoading(l)) { depart = l; cur = { ...cur, ...l.stores }; stock = l.bank; taken = addDrawn(taken, l.drawn); }
  }
  const spent = (base, p) => ({ ...base, food: p.food, fuel: p.fuel, ...(p.cond === undefined ? {} : { cond: p.cond }), ...(p.conds === undefined ? {} : { conds: p.conds }) });
  // The first dead end met is the one the farthest-first way reaches: its legs, stores and reason are what a refused
  // plan shows, as before the nearer places were tried.
  let first;
  const failed = new Map();
  const dominated = (from, c) => (failed.get(from) ?? []).some((f) => (c.food ?? 0) <= f.food && (c.fuel ?? 0) <= f.fuel);
  let nodes = 0;
  const solve = (from, c, stk, tk, legs) => {
    nodes++;
    const all = price(c, from, n);
    if (all.ok) return { legs: [...legs, { from, to: n }], have: spent(c, all) };
    let tried = false;
    if (!dominated(from, c)) {
      for (let to = n - 1; to > from; to--) {
        if (nodes >= budget && first !== undefined) break;
        const p = price(c, from, to);
        if (!p.ok) continue;
        const after = spent(c, p);
        const l = loadAt(to, after, stk, tk);
        if (!worthLoading(l)) continue;
        tried = true;
        const done = solve(to, { ...after, ...l.stores }, l.bank, addDrawn(tk, l.drawn), [...legs, { from, to, load: l }]);
        if (done !== undefined) return done;
      }
      if (failed.has(from)) failed.get(from).push({ food: c.food ?? 0, fuel: c.fuel ?? 0 });
      else failed.set(from, [{ food: c.food ?? 0, fuel: c.fuel ?? 0 }]);
    }
    if (first === undefined && !tried) first = { legs, have: c, why: all.why, at: from + (all.at ?? 0) };
    return undefined;
  };
  const done = solve(0, cur, stock, taken, []);
  if (done !== undefined) return { ok: true, legs: done.legs, depart, have: done.have };
  const f = first ?? { legs: [], have: cur, why: price(cur, 0, n).why, at: 0 };
  return { ok: false, legs: f.legs, depart, have: f.have, why: f.why, at: f.at };
}

/**
 * A leg's game path (destination first) for the steps from..to-1 of `walk` (start first). `modes` is the whole route's
 * `voyageModes` (ship.mjs computePath, destination first, one per step): the leg keeps its own share, so each step is
 * sailed, priced and worn in its own vessel (build .313: without them every sea step went to the small boat).
 */
export function legPath(walk, from, to, modes) {
  const path = walk.slice(from, to + 1).reverse();
  if (Array.isArray(modes)) {
    const n = walk.length - 1;
    path.voyageModes = modes.slice(n - to, n - from);
  }
  return path;
}

/** The route choices on offer: none with the ship rules off, no fastest without Timed travel (nothing to time). */
export function routeChoices({ rules, timed }) {
  if (rules !== true) return [];
  return timed === true ? ['cheap', 'fast', 'hexes'] : ['cheap', 'hexes'];
}
/** The choice in force: the saved one while it is on offer, else the cheapest. */
export function routeByNow(saved, on) {
  return routeChoices(on).includes(saved) ? saved : 'cheap';
}
/**
 * The route to take: `other` (the search for the chosen measure) only when it really beats `cheap`, so a choice never
 * lands on a worse way than the game's. `measure(route)` is the time or the hex count. `same` marks the cheapest kept.
 */
export function pickRoute(cheap, other, measure) {
  if (other === undefined) return { ...cheap, same: true };
  return measure(other) < measure(cheap) ? { ...other, same: false } : { ...cheap, same: true };
}

/**
 * What a trip set off with the map's Travel takes from the plan (build .420, the user: "inherit those actions"):
 * 'none' when it doesn't end on one of the plan's hexes, 'route' when it is the plan's own route (its stops apply
 * too), else 'pick' (the On arrival pick only). `planHexes` [{ q, r }] ({ q, r, m: 'abyss' } on the Abyss); `path`
 * and `planPath` in the game's order, destination first, each hex with q and r; `m` the map `path` is on ('abyss', or
 * undefined for the world map): a plan hex on the other map is never its end, whatever its numbers.
 */
export function travelHandover(planHexes, path, planPath, m) {
  const dest = Array.isArray(path) ? path[0] : undefined;
  const onMap = (h) => (h.m === 'abyss' ? 'abyss' : undefined) === (m === 'abyss' ? 'abyss' : undefined);
  if (dest === undefined || !planHexes.some((h) => h.q === dest.q && h.r === dest.r && onMap(h))) return 'none';
  const same = Array.isArray(planPath) && planPath.length === path.length && planPath.every((h, i) => h.q === path[i].q && h.r === path[i].r);
  return same ? 'route' : 'pick';
}

// ---- routes through the portal (the Abyss, 16 Dec 2026) ------------------------------------------------------------
// The user: "if i build route for the task from Melvor to Abyss - it counts route till the portal to Abyss and then on
// the other side up untill task location in the Abyss". A plan whose target lies only on the other map runs in two
// legs: this map's way to its portal (on it or next to it, as the portal is used), the step through, then the other
// map's way from where the step puts you. Maps are 'abyss' or undefined (the world map), as saved hexes carry them.

const mapKey = (m) => (m === 'abyss' ? 'abyss' : undefined);
const partOf = (m) => (m === 'abyss' ? { m: 'abyss' } : {});
const SIX = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];

/** The hexes the portal at `c` is used from: `c` and its six neighbours, on map `m` (saved form). */
export function portalRing(c, m) {
  return [{ q: c.q, r: c.r, ...partOf(m) }, ...SIX.map(([dq, dr]) => ({ q: c.q + dq, r: c.r + dr, ...partOf(m) }))];
}

/**
 * The way across for a target's hexes seen from map `m`, or undefined: none when some of them are on `m` (the plan
 * stays on this map) or the portal isn't there (`portal` false: no Into the Abyss). Else { dir ('in' from the world
 * map, 'out' from the Abyss), to (the other map), hexes (the target's hexes there) }.
 */
export function crossingFor(hexes, m, portal) {
  if (portal !== true || !Array.isArray(hexes) || hexes.length === 0) return undefined;
  const here = mapKey(m);
  if (hexes.some((h) => mapKey(h?.m) === here)) return undefined;
  const there = hexes.filter((h) => h != null && mapKey(h.m) !== here);
  if (there.length === 0) return undefined;
  return { dir: here === 'abyss' ? 'out' : 'in', to: here === 'abyss' ? undefined : 'abyss', hexes: there };
}

/**
 * Where the vessels stand once through the portal, as the portal carries them: the big ship on `spot` with the boat on
 * its deck, or the boat alone on `spot`. A boat already on the deck goes with the ship. `spot` { q, r, m? }; a vessel
 * missing (null or undefined) stays missing. New objects: the ones handed in are not changed.
 */
export function vesselsAt(boat, ship, spot) {
  const strip = (v) => { const { m, ...rest } = v; return rest; };
  const place = (v) => ({ ...strip(v), q: spot.q, r: spot.r, ...partOf(spot.m) });
  const nextShip = ship == null ? ship : place(ship);
  let nextBoat = boat;
  if (boat != null) nextBoat = boat.aboard === true && nextShip == null ? place({ ...boat, aboard: false }) : boat.aboard === true ? place(boat) : { ...place(boat), aboard: nextShip != null };
  return { boat: nextBoat, ship: nextShip };
}

/** Two lists of `{ [key], quantity }` added up by `key` (the first list's order, then the second's new ones). */
export function addQuantities(a, b, key) {
  const out = [];
  for (const x of [...(a ?? []), ...(b ?? [])]) {
    const k = x?.[key];
    if (k === undefined) continue;
    const kept = out.find((y) => y[key] === k);
    if (kept !== undefined) kept.quantity += x.quantity ?? 0;
    else out.push({ ...x, quantity: x.quantity ?? 0 });
  }
  return out;
}

/** A leg's counts ({ land, sea, hops, wear, wears: { boat, ship } }) added to another's. */
export function addCounts(a, b) {
  const z = { land: 0, sea: 0, hops: 0, wear: 0, wears: { boat: 0, ship: 0 } };
  const x = a ?? z;
  const y = b ?? z;
  return { land: x.land + y.land, sea: x.sea + y.sea, hops: x.hops + y.hops, wear: x.wear + y.wear,
    wears: { boat: (x.wears?.boat ?? 0) + (y.wears?.boat ?? 0), ship: (x.wears?.ship ?? 0) + (y.wears?.ship ?? 0) } };
}

/**
 * What a crossing under way does next, asked when nothing sails: 'wait' (a voyage still running, or the game is
 * catching up time away), 'step' (on the portal's map within a hex of it: step through), 'on' (already on the other
 * map: plan the rest), 'drop' (stopped short somewhere else: the crossing is given up). `pending` { dir, to }; `m` the
 * map shown; `near` true within a hex of this map's portal.
 */
export function crossNext({ pending, running, offline, m, near }) {
  if (pending == null) return 'drop';
  if (running === true || offline === true) return 'wait';
  if (mapKey(m) === mapKey(pending.to)) return 'on';
  return near === true ? 'step' : 'drop';
}
