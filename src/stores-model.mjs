// Provisions (phase 3c): the stores the player loads on the Voyage page and every move draws on. Pure:
// costs per hex, the plan for one move (pay, walk hungry, or refuse), loading rates by place, the Firemaking discount.
// No game objects here; covered by tests/stores.test.mjs. The game side is src/stores.mjs.

/** HP of food in one ration (a Shrimp puts 15 in the stores, a Lobster 55). */
export const RATION_HP = 20;

/**
 * Rations and fuel per hex entered, by terrain class (decided 16 Oct 2026; build .66 balance pass: a cooking fire on
 * every land hex, the user's "fuel only matters near the mountains"). Doubled in build .427 (the user, 29 Oct 2026:
 * "traveling is cheap, I want food/fuel to decay much quicker"), with the carry limit raised by half beside it.
 */
export const HEX_COST = {
  grasslands: { rations: 2, fuel: 1 },
  kingslands: { rations: 2, fuel: 1 },
  beach: { rations: 2, fuel: 1 },
  desert: { rations: 2, fuel: 2 },
  swamplands: { rations: 2, fuel: 1 },
  highlands: { rations: 2, fuel: 2 },
  mountain: { rations: 2, fuel: 2 },
  badlands: { rations: 2, fuel: 2 },
  wastelands: { rations: 2, fuel: 2 },
  cursedlands: { rations: 2, fuel: 2 },
  snowlands: { rations: 4, fuel: 4 },
  lavalands: { rations: 4, fuel: 4 },
  water: { rations: 2, fuel: 0 },
  shoal: { rations: 2, fuel: 0 },
};
const SEA = ['water', 'shoal'];
/** Rough, snow and lava ground (walk-model ROUGH and HARD): where Hardy walks faster and eats less (phase 6f). */
export const ROUGH_GROUND = ['desert', 'highlands', 'mountain', 'badlands', 'wastelands', 'cursedlands', 'snowlands', 'lavalands'];
/** A hex the table does not know costs like grasslands. */
const costOf = (cls) => HEX_COST[cls] ?? HEX_COST.grasslands;
/**
 * Easy ground, which the hunger floor lets you walk with empty stores. A list of its own since build .66: until then
 * it was "land with no fuel cost", and now every land hex burns some.
 */
export const EASY = ['grasslands', 'kingslands', 'beach', 'desert', 'swamplands'];
export const isEasy = (cls) => !SEA.includes(cls) && (EASY.includes(cls) || HEX_COST[cls] === undefined);

/** Fuel units per item: any log 1 (the game side finds logs through Firemaking), Coal Ore 2, Charcoal 4. */
export const LOG_FUEL = 1;
export const FUEL_ITEMS = { 'melvorD:Coal_Ore': 2, 'melvorTotH:Charcoal': 4 };
/**
 * HP a food item puts in the stores: half its healing (healsFor × 5; the game shows healsFor × 10). Halved in build
 * .428 (the user, 29 Oct 2026, the first of three steps after "traveling is cheap"): cooked food was so cheap to make
 * that the stores were never felt in the bank.
 */
export const FOOD_PER_HEAL = 5;
export const foodHP = (healsFor) => (Number.isFinite(healsFor) && healsFor > 0 ? Math.round(healsFor * FOOD_PER_HEAL) : 0);

/** Every Firemaking level cuts fuel use by 0.5%, up to level 99 (-49.5%). */
export const FIREMAKING_CUT = 0.005;
export const fuelFactor = (fmLevel) => 1 - FIREMAKING_CUT * Math.min(99, Math.max(0, Math.floor(fmLevel ?? 0)));

/** New characters and characters from before 3c get this once, after the tutorial. Fits the level 1 limit. */
export const STARTER_KIT = { food: 900, fuel: 22 };

/**
 * How much the stores hold (build .66, the user's "provisions are too cheap": with no limit one load lasted for
 * ever). Grows with Voyage level up to 99: food 900 + 30 HP a level, fuel 22.5 + 0.75 a level (half again the
 * build .66 limit since .427, against hexes that cost twice as much: a load goes a quarter less far, and the longest
 * dock-to-dock crossing, 72 sea hexes, fits from Voyage 66). Bigger hulls add to it later. Stores above the limit
 * (loaded before it existed) are kept; only loading stops.
 */
export const CAPACITY = { food: 900, foodPerLevel: 30, fuel: 22.5, fuelPerLevel: 0.75 };
/**
 * "Low" stores for the page and the map panel (build .86): amber under these, red at 0. Food is five sea hexes
 * (200 HP), fuel four easy land hexes (4); a warning, not a rule.
 */
export const LOW = { food: 200, fuel: 4 };
export function capacity(voyageLevel) {
  const l = Math.min(120, Math.max(1, Math.floor(voyageLevel ?? 1))); // to 120 since 18 Dec 2026 (Throne of the Herald's levels)
  return { food: CAPACITY.food + CAPACITY.foodPerLevel * l, fuel: CAPACITY.fuel + CAPACITY.fuelPerLevel * l };
}
/**
 * How many items to load: as many as asked and owned, but no more than it takes to fill the room left (the last one
 * may top it up past the limit; what spills over is lost, so at most one item's worth). 0 when full.
 */
export function loadCount(unit, rate, qty, room) {
  const per = unit * rate;
  if (!(per > 0) || !(room > 0)) return 0;
  return Math.max(0, Math.min(Math.floor(qty), Math.ceil(room / per - 1e-9)));
}

/** Fuel is fractional (the Firemaking discount); kept to thousandths so a level's 0.5% is never rounded away. */
export const roundFuel = (n) => Math.round(n * 1000) / 1000;

/**
 * Loading rates by place (decided 16 Oct 2026, "the table works"): the share of food HP and fuel that ends up in the
 * stores. The real-world reading: a port has quays, chandlers and warehouses, everything at full measure; a town or
 * the capital has bakers and woodyards but you carry it through streets; a market sells food well but firewood is a
 * hauler's trade; a farm, village or camp spares what it can. In the wild or on the sea nobody can load anything.
 */
export const LOAD_PLACES = [
  { id: 'port', features: ['port'], food: 1, fuel: 1 },
  { id: 'town', features: ['city', 'capital'], food: 0.75, fuel: 0.75 },
  { id: 'market', features: ['market'], food: 0.75, fuel: 0.5 },
  { id: 'farm', features: ['building', 'farm', 'camp'], food: 0.5, fuel: 0.5 },
];
const placeOf = (rec) => {
  if (rec === undefined || rec.cloud === true || !Array.isArray(rec.f)) return undefined;
  return LOAD_PLACES.find((p) => p.features.some((f) => rec.f.includes(f)));
};

/**
 * Loading here: the best place on the hex itself or one hex away (grace, so a boat at the quay loads from the port).
 * Food and fuel take their best rate separately. Returns { place, food, fuel } (place: the id that gave the food
 * rate, or the fuel rate when food has none) or undefined in the wild.
 */
export function loadingAt(rec, neighbours = []) {
  let best;
  for (const r of [rec, ...neighbours]) {
    const p = placeOf(r);
    if (p === undefined) continue;
    if (best === undefined) { best = { place: p.id, food: p.food, fuel: p.fuel }; continue; }
    // On a food tie the place that also gives the better fuel names the line (build .182: by Old Village the Farmer's
    // Market read "at the market: fuel 75%", the village's fuel under the market's name).
    if (p.food > best.food || (p.food === best.food && p.fuel > best.fuel)) { best.food = p.food; best.place = p.id; }
    if (p.fuel > best.fuel) best.fuel = p.fuel;
  }
  return best;
}

/**
 * Every loading place in reach (local supply, 4 Nov 2026): the hex itself first, then its neighbours, each
 * { key: "q,r", place, food, fuel } at its own rates. Each has a stock of its own (supply-model.mjs). A place on the
 * Abyss (its record's `m`) is keyed "a:q,r": the two maps share coordinates, never their stocks.
 */
export function loadingList(rec, neighbours = []) {
  const out = [];
  for (const r of [rec, ...neighbours]) {
    const p = placeOf(r);
    if (p === undefined || !Number.isInteger(r.q) || !Number.isInteger(r.r)) continue;
    out.push({ key: `${r.m === 'abyss' ? 'a:' : ''}${r.q},${r.r}`, place: p.id, food: p.food, fuel: p.fuel });
  }
  return out;
}

/** What `qty` items of `unit` HP (or fuel units) put in the stores at `rate`. */
export const loadAmount = (unit, qty, rate) => unit * Math.max(0, Math.floor(qty)) * Math.max(0, rate);

/**
 * Food priority: the Never load list with `id` marked (`on`) or cleared, a new array in the order marked. A food on it
 * stays in the bank through Load, the planner's stops and the stranding checks.
 */
export function markNeverLoad(list, id, on) {
  const rest = (Array.isArray(list) ? list : []).filter((x) => x !== id);
  return on ? [...rest, id] : rest;
}

/**
 * The multipliers on a step's food and fuel for you and the crew. `crew` is a count (each Folk eats as you do) or
 * crew-model crewLoad's { count, food, foodRough, seaFood }: fuel one share a Folk, food by rank on easy land, on
 * rough ground and at sea, each with the Folks' travel traits in (phase 6f); a load without the rough and sea sums
 * eats `food` everywhere.
 */
export function crewMul(crew) {
  const num = (x, d) => (Number.isFinite(x) && x > 0 ? x : d);
  if (crew !== null && typeof crew === 'object') {
    const n = Number.isFinite(crew.count) && crew.count > 0 ? Math.floor(crew.count) : 0;
    const f = num(crew.food, 0);
    return { food: 1 + f, foodRough: 1 + num(crew.foodRough, f), seaFood: 1 + num(crew.seaFood, f), fuel: 1 + n };
  }
  const n = Number.isFinite(crew) && crew > 0 ? Math.floor(crew) : 0;
  return { food: 1 + n, foodRough: 1 + n, seaFood: 1 + n, fuel: 1 + n };
}

/**
 * The cost of one step for you and `crew` Folks with you (phase 6c, crewMul). `step` is
 * { cls, sea, hop, free, homeward, adrift, wx }:
 *  - `hop`: a fast-travel hop sailed between ports, its straight-line length in hexes (rations at the sea rate);
 *  - `free`: the homeward rule's moves, which cost nothing;
 *  - `homeward`: a sea step closer to a coast (the hunger floor at sea, below);
 *  - `wx`: the weather on the hex (phase 5c, weather-model.mjs effectsOf): its band multiplies the fuel and adds
 *    rations on land; in Lemon season rations at sea go further (`seaFood`, hops too).
 */
export function stepCost(step, fmLevel, crew = 0, mods, lit = false) {
  if (step.free) return { food: 0, fuel: 0 };
  const plain = stepCostBare(step, fmLevel, crew, mods);
  const fx = step.fx;
  if (fx === undefined || plain.food === 0) return plain;
  // The vessel's terms (round 7, fittings-model stepFx): the Cook and the galley stove (lit: by day, with fuel for it)
  // make the rations go further; the stove burns its fuel; rowing with sweeps eats half a ration more.
  const stove = lit === true && Number.isFinite(fx.lit) && fx.stoveFuel > 0;
  const mul = stove ? fx.lit : Number.isFinite(fx.food) ? fx.food : 1;
  const row = Number.isFinite(fx.row) && fx.row > 0 ? Math.round(fx.row * RATION_HP) : 0;
  const food = Math.round(plain.food * mul);
  // `saved`: the food the Cook and the stove kept in the stores on this step (the voyage's receipt).
  return { food: food + row, fuel: stove ? roundFuel(plain.fuel + fx.stoveFuel) : plain.fuel, ...(stove ? { stove: true } : {}), ...(plain.food > food ? { saved: plain.food - food } : {}) };
}
/** A step's cost before the vessel's terms. */
function stepCostBare(step, fmLevel, crew = 0, mods) {
  if (step.free) return { food: 0, fuel: 0 };
  const m = crewMul(crew);
  const g = gearMul(mods);
  const wx = step.wx;
  const seaFood = Number.isFinite(wx?.seaFood) && wx.seaFood > 0 ? wx.seaFood : 1;
  if (step.hop > 0) return { food: Math.round(Math.round(Math.round(step.hop * costOf('water').rations * RATION_HP * seaFood) * m.seaFood) * g.rations), fuel: 0 };
  const c = costOf(step.cls);
  const sea = step.sea === true || SEA.includes(step.cls);
  const rations = c.rations + (!sea && Number.isFinite(wx?.rations) ? wx.rations : 0);
  const fuelMul = !sea && Number.isFinite(wx?.fuel) && wx.fuel >= 0 ? wx.fuel : 1;
  const mFood = sea ? m.seaFood : ROUGH_GROUND.includes(step.cls) ? m.foodRough : m.food;
  return { food: Math.round(Math.round(Math.round(rations * RATION_HP * (sea ? seaFood : 1)) * mFood) * g.rations), fuel: roundFuel(roundFuel(roundFuel(c.fuel * fuelMul * fuelFactor(fmLevel)) * m.fuel) * g.fuel) };
}

/**
 * The gear's cuts (gear-model.mjs costMods): `mods` is { rations, fuel }, percent changes to a step's
 * rations and fuel (negative is a cut), applied last, after the crew and the weather. Missing or not a number: none.
 */
export const gearMul = (mods) => {
  const f = (v) => (Number.isFinite(v) ? Math.max(0, 1 + v / 100) : 1);
  return { rations: f(mods?.rations), fuel: f(mods?.fuel) };
};

/** Total cost of a move, whatever the stores hold. `dark`: at night a galley stove is out, else it burns (as in planMove). */
export function pathCost(steps, fmLevel, crew = 0, mods, dark = false) {
  let food = 0;
  let fuel = 0;
  for (const s of steps) { const c = stepCost(s, fmLevel, crew, mods, !dark && s.fx?.stoveFuel > 0); food += c.food; fuel += c.fuel; }
  return { food, fuel: roundFuel(fuel) };
}

/**
 * The plan for one move, steps in walking order (start to destination). Each step is paid from the stores when they
 * cover it. When they don't:
 *  - easy ground (EASY) is walked hungry: whatever food and fuel is left goes and the hex gives no Voyage XP (the
 *    hunger floor);
 *  - a sea step closer to a coast is rowed hungry the same way, so nobody is ever stuck on the water (a safety net:
 *    "always get ashore" below keeps it from happening in play);
 *  - anything else refuses the whole move: { ok: false, why: 'food' | 'fuel', at } (at: the step index).
 * "Always get ashore": a move that ends on the sea must leave `reserve` HP for the way back to a coast, unless every
 * sea step of it heads for the coast already ({ ok: false, why: 'ashore' }).
 * With a ship (`hull`: { cond, reserve }, phase 3d) every sea step wears it (wearOf). A step it can't take refuses:
 * 'deep' (deep water below WORN %), 'hull' (worn through); a step closer to a coast always goes, down to 0. A voyage
 * ending at sea keeps `hull.reserve` % for the way back ('hullAshore').
 * On success: { ok: true, food, fuel, spent: { food, fuel }, hungry: [step indices], cond (with a hull), saved (HP of
 * food the vessel's terms saved, when some) }.
 * Two vessels (build .150): `hulls` = { boat?, ship? }, each { cond, reserve }, and
 * each step names the `vessel` it is sailed in ('boat' when it doesn't); a step wears its own vessel. The result then
 * has `conds` = { boat?, ship? }, a refusal names the `vessel`. `hull` alone is the boat's.
 * `crew` (phase 6c): the Folks with you; every step costs them too (stepCost). `reserve` is given for all of you.
 */
export function planMove(stores, steps, { fmLevel = 1, reserve = 0, hull, hulls, crew = 0, mods, dark = false } = {}) {
  let food = Math.max(0, stores?.food ?? 0);
  let fuel = Math.max(0, stores?.fuel ?? 0);
  const hs = hulls ?? (hull === undefined ? {} : { boat: hull });
  const conds = {};
  for (const [v, h] of Object.entries(hs)) if (h !== undefined) conds[v] = Math.max(0, h.cond);
  const hungry = [];
  let outward = false;
  let saved = 0;
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    // A galley stove (round 7) is lit by day when the stores have its fuel too; else it stays out, never a refusal.
    let c = stepCost(s, fmLevel, crew, mods, !dark && s.fx?.stoveFuel > 0);
    if (c.stove && !(food >= c.food && fuel + 1e-9 >= c.fuel)) c = stepCost(s, fmLevel, crew, mods, false);
    if (s.sea && !s.free && !s.homeward) outward = true;
    const v = s.vessel ?? 'boat';
    const cond = conds[v];
    const w = cond === undefined ? 0 : wearOf(s);
    if (w > 0) {
      const limping = s.sea && s.homeward === true;
      if (!limping && s.deep && cond < WORN) return { ok: false, why: 'deep', at: i, cond: hs[v].cond, vessel: v };
      if (!limping && w > cond) return { ok: false, why: 'hull', at: i, cond: hs[v].cond, need: pathWear(steps.filter((x) => (x.vessel ?? 'boat') === v)), vessel: v };
      conds[v] = Math.max(0, cond - w);
    }
    if (food >= c.food && fuel + 1e-9 >= c.fuel) {
      food -= c.food;
      fuel = roundFuel(Math.max(0, fuel - c.fuel));
      saved += c.saved ?? 0;
      continue;
    }
    // At sea the homeward floor walks you on hungry, except where Adrift applies (5b part two: `adrift`, the step
    // leaves a hex more than one from the coast with the rules and timed travel on): there the drift takes you home.
    const easy = !s.hop && (s.sea ? s.homeward === true && s.adrift !== true : isEasy(s.cls));
    if (easy) {
      // walked on what is left: the rest of the food and the fuel go, the hex gives no XP
      food = Math.max(0, food - c.food);
      fuel = roundFuel(Math.max(0, fuel - c.fuel));
      hungry.push(i);
      continue;
    }
    return { ok: false, why: food < c.food ? 'food' : 'fuel', at: i, need: c };
  }
  const last = steps[steps.length - 1];
  if (last !== undefined && last.sea && outward && food < reserve) return { ok: false, why: 'ashore', at: steps.length - 1, reserve };
  const lastV = last?.vessel ?? 'boat';
  if (last !== undefined && last.sea && outward && conds[lastV] !== undefined && conds[lastV] < hs[lastV].reserve) {
    return { ok: false, why: 'hullAshore', at: steps.length - 1, reserve: hs[lastV].reserve, cond: hs[lastV].cond, vessel: lastV };
  }
  const start = { food: Math.max(0, stores?.food ?? 0), fuel: Math.max(0, stores?.fuel ?? 0) };
  const out = { ok: true, food, fuel, spent: { food: start.food - food, fuel: roundFuel(start.fuel - fuel) }, hungry };
  if (hulls !== undefined) out.conds = conds;
  else if (conds.boat !== undefined) out.cond = conds.boat;
  // HP of food the vessel's terms saved on the steps paid in full (round 7: the Cook, the galley stove).
  if (saved > 0) out.saved = saved;
  return out;
}

/**
 * Hull wear (phase 3d), in % of condition: 1 per sea hex entered, 2 in deep water (`deep`: 3+ hexes
 * from land), 1 per hex of a fast-travel hop. The homeward rule's free moves wear nothing. Below WORN % a hull keeps
 * out of deep water; at 0 it only limps home (sea steps closer to a coast, which may always be taken).
 */
/**
 * A hex the stores can't pay for (walked or rowed hungry) costs this much more of the game's own GP (the user, 21 Oct
 * 2026: stakes for the flat mechanics; [BALANCE]). A provisioned hex costs what it did; Provisions off, nothing changes.
 */
export const HUNGRY_GP = 0.3;
/**
 * The extra GP for a move of `steps` steps that cost `gp` together, `hungry` of them hungry: their share of the GP
 * times HUNGRY_GP, never more than the `left` you still have (a hungry walk is how you get home, so it is never refused).
 */
export function hungrySurcharge(gp, steps, hungry, left = Infinity) {
  if (!(gp > 0) || !(steps > 0) || !(hungry > 0)) return 0;
  return Math.max(0, Math.min(Math.floor(left), Math.round((gp * HUNGRY_GP * Math.min(hungry, steps)) / steps)));
}
/**
 * The surcharge a voyage will pay, hex by hex as it is charged: `stepGp(i)` the GP of step `i`, `hungry` the indices
 * of the steps walked hungry (planMove). The Set off popup shows it in the cost, so the GP it names is what goes.
 */
export function hungryRouteGp(stepGp, hungry) {
  if (typeof stepGp !== 'function' || !Array.isArray(hungry)) return 0;
  return [...new Set(hungry)].reduce((sum, i) => sum + hungrySurcharge(stepGp(i), 1, 1), 0);
}
/**
 * hungryRouteGp on both coins (the Abyss, where a hex is paid in Abyssal Pieces while they last): `stepCost(i)` step
 * `i`'s `{ gp, ap }` as the whole path is priced (land.mjs travelPrice `steps`), so each hungry step pays its share in
 * the coin it was paid in. `{ gp, ap }`; on the world map `ap` is 0 and `gp` is hungryRouteGp's.
 */
export function hungryRouteCost(stepCost, hungry) {
  const out = { gp: 0, ap: 0 };
  if (typeof stepCost !== 'function' || !Array.isArray(hungry)) return out;
  for (const i of new Set(hungry)) {
    const c = stepCost(i) ?? {};
    out.gp += hungrySurcharge(c.gp, 1, 1);
    out.ap += hungrySurcharge(c.ap, 1, 1);
  }
  return out;
}
/**
 * The surcharge of one move that took `gp` in all (an instant move can be many steps): the hungry steps' own share of
 * it, `stepGp` each step's price as hungryRouteGp counts them, so a dear hungry hex costs what the popup said. Without
 * the step prices (or none priced), an even share per step. Never more than the `left` you still have.
 * Not the move's charge since build .387 (hungryRouteGp is, so a free step pays too); kept for a caller that has only the sum.
 */
export function hungryMoveGp(gp, stepGp, hungry, left = Infinity) {
  if (!(gp > 0) || !Array.isArray(hungry) || hungry.length === 0) return 0;
  const priced = Array.isArray(stepGp) ? stepGp.map((x) => (x > 0 ? x : 0)) : [];
  const all = priced.reduce((a, b) => a + b, 0);
  if (!(all > 0)) return hungrySurcharge(gp, priced.length, hungry.length, left);
  const share = [...new Set(hungry)].reduce((a, i) => a + (priced[i] ?? 0), 0);
  return Math.max(0, Math.min(Math.floor(left), Math.round((gp * HUNGRY_GP * share) / all)));
}

export const WEAR = { near: 1, deep: 2 };
export const WORN = 50;
export const wearOf = (step) => {
  if (step.free) return 0;
  if (step.hop > 0) return step.hop * WEAR.near;
  if (!step.sea) return 0;
  // A storm on the sea hex entered (phase 5c-3): `storm` is its wear factor (weather-model STORM_WEAR, ×3).
  const x = Number.isFinite(step.storm) && step.storm > 0 ? step.storm : 1;
  return (step.deep ? WEAR.deep : WEAR.near) * x;
};
export const pathWear = (steps) => steps.reduce((sum, s) => sum + wearOf(s), 0);
/**
 * The paid steps home: the way to a coast, at most the hull's reach (beyond it the way home is free). The galleon's
 * reach has no limit (build .152): a hex with no way home at all then counts nothing rather than Infinity.
 */
const homeStepsPaid = (homeSteps, reach) => {
  const steps = Number.isFinite(homeSteps) ? Math.min(homeSteps, reach) : reach;
  return Number.isFinite(steps) ? steps : 0;
};

/** Condition to keep when a voyage ends at sea: one hex of wear per step home, at most the hull's reach. */
export const hullReserve = (homeSteps, reach) => homeStepsPaid(homeSteps, reach) * WEAR.near;

/** HP the stores must keep at sea: one ration per paid step home. Beyond the hull's reach the way home is free. */
export const ashoreReserve = (homeSteps, reach) => homeStepsPaid(homeSteps, reach) * costOf('water').rations * RATION_HP;

// ---- night (phase 3e) ------------------------------------------------------------------------------

/**
 * Night on the player's own clock (decided 16 Oct 2026): 21:00 to 05:00 local time, moved by the "Night" setting's
 * shift (−12 to 12 hours). Night is a trade, never a penalty: light is bought only from the fuel a move leaves over,
 * and every lit hex pays more Voyage XP (voyage-model.mjs STAR_XP).
 */
export const NIGHT = { start: 21, end: 5 };
/** Fuel per night hex for light: campfire and torch on land, the lanterns at sea (the galley stays in the ration). */
export const LIGHT = { land: 0.5, sea: 0.25 };
/** Every Astrology level cuts the light by 0.5% (steering by the stars), up to level 99; on top of Firemaking's cut. */
export const ASTROLOGY_CUT = 0.005;
export const lightFactor = (astroLevel) => 1 - ASTROLOGY_CUT * Math.min(99, Math.max(0, Math.floor(astroLevel ?? 0)));

const clampShift = (shift) => (Number.isFinite(shift) ? Math.max(-12, Math.min(12, Math.round(shift))) : 0);
/** True when `hour` (0 to 24, fractions for the minutes) falls in the night, moved by `shift` hours. */
export function isNight(hour, shift = 0) {
  const h = (((hour - clampShift(shift)) % 24) + 24) % 24;
  return h >= NIGHT.start || h < NIGHT.end;
}
/** The whole hour at which it next turns (night ends or starts), on the player's clock. */
export function nextTurn(hour, shift = 0) {
  const at = isNight(hour, shift) ? NIGHT.end : NIGHT.start;
  return (((at + clampShift(shift)) % 24) + 24) % 24;
}
/** The night's hours on the player's clock, { start, end }. */
export const nightHours = (shift = 0) => ({ start: (NIGHT.start + clampShift(shift) + 24) % 24, end: (NIGHT.end + clampShift(shift) + 24) % 24 });

/** Light for one step: a hop counts its hexes at sea; free and hungry steps are not lit. */
export function lightCost(step, fmLevel, astroLevel, mods) {
  if (step.free || step.hungry) return 0;
  const base = step.hop > 0 ? step.hop * LIGHT.sea : step.sea ? LIGHT.sea : LIGHT.land;
  // The gear's fuel cut (4.31) lights the way as it feeds the fire.
  return roundFuel(roundFuel(base * fuelFactor(fmLevel) * lightFactor(astroLevel)) * gearMul(mods).fuel);
}
/**
 * Lights a planned move at night. The day plan comes first and stands (planMove: pay, walk hungry, or refuse); only
 * the fuel it leaves over lights the hexes, in walking order, until it runs short. So light can never refuse a move,
 * never takes fuel a later step needs, and an unlit hex is just a day hex. Returns the plan with `lit` (step indices),
 * the fuel left and spent updated, and `light` (the fuel burned); a refused plan comes back as it was.
 */
export function planLight(plan, steps, { fmLevel = 1, astroLevel = 1, hold = 0, mods } = {}) {
  if (!plan.ok) return plan;
  const hungry = new Set(plan.hungry);
  let fuel = plan.fuel;
  // `hold` (phase 5a): fuel the rest of a timed voyage still needs, never spent on light for this hex.
  let spare = roundFuel(Math.max(0, fuel - (Number.isFinite(hold) && hold > 0 ? hold : 0)));
  let light = 0;
  const lit = [];
  for (let i = 0; i < steps.length; i++) {
    const c = hungry.has(i) ? 0 : lightCost(steps[i], fmLevel, astroLevel, mods);
    if (c <= 0) continue;
    if (spare + 1e-9 < c) break;
    spare = roundFuel(Math.max(0, spare - c));
    fuel = roundFuel(Math.max(0, fuel - c));
    light = roundFuel(light + c);
    lit.push(i);
  }
  return { ...plan, fuel, lit, light, spent: { ...plan.spent, fuel: roundFuel(plan.spent.fuel + light) } };
}
/**
 * Night sight (the user, 21 Oct 2026: stakes for the flat mechanics): at night the sea hex a move ends on sees
 * NIGHT_SIGHT hexes further into the fog when it was lit, as much less when it was dark (no spare fuel, or hungry).
 * Land, a free move or the day: 0. `plan` is a planned move's (planLight's `lit`), `steps` its steps.
 */
export const NIGHT_SIGHT = 1;
export function nightSight(steps, plan, night) {
  if (night !== true || !Array.isArray(steps) || steps.length === 0 || plan?.ok !== true) return 0;
  const i = steps.length - 1;
  const last = steps[i];
  if (last.free || !(last.sea === true || last.hop > 0)) return 0;
  return (plan.lit ?? []).includes(i) ? NIGHT_SIGHT : -NIGHT_SIGHT;
}

/** How many steps of a move could be lit at all (not free, not hungry). */
export const lightable = (steps, plan) => steps.filter((s, i) => !s.free && !(plan?.hungry ?? []).includes(i)).length;
