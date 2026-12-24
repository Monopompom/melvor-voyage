// Ship fittings (round 7, part A): hardware a vessel carries in its fitting slots. Each fitting is an item the
// production skills make; it is fitted and swapped at a port, stays with the vessel and is paid for once. Each one
// helps and costs something. The voyage's terms (what is fitted and which crew duties are worked, at what step) are
// fixed when a voyage sets off, so the quote, the voyage and an offline catch-up read the same numbers.
// Pure: no game globals, no imports (the game loads every module on its own). Covered by tests/fittings-model.test.mjs.

/** Fitting slots by hull: the small boat 1 then 2, the big ship 2 then 3 (the user, 7 Dec 2026). */
export const SLOTS = { dinghy: 1, longboat: 2, brig: 2, galleon: 3, clipper: 4 };
/** One more slot on every vessel from this Voyage level (18 Dec 2026, a perk after 60). */
export const PERK_SLOT_LEVEL = 80;
/** The slots a hull has at a Voyage `level` (0: the hull's own, without the perk). */
export const slotsOf = (hull, level = 0) => (SLOTS[hull] === undefined ? 0 : SLOTS[hull] + (level >= PERK_SLOT_LEVEL ? 1 : 0));
export const SMALL_HULLS = ['dinghy', 'longboat'];
export const BIG_HULLS = ['brig', 'galleon', 'clipper'];
/**
 * The hulls a vessel of `hull` can become, smallest first (the clipper only with Throne of the Herald), and the one of
 * them whose slots first reach slot `i` (0-based) at a Voyage `level`: the name a locked slot shows. A brig's fourth slot
 * comes with the galleon, its fifth with the clipper. The perk's slot counts as had (it shows its level instead).
 */
export const hullLadder = (hull, toth = true) => (BIG_HULLS.includes(hull) ? ['brig', 'galleon', ...(toth ? ['clipper'] : [])] : SMALL_HULLS.slice());
export const slotOpener = (hull, i, level = 0, toth = true) => {
  const ladder = hullLadder(hull, toth);
  return ladder.find((h) => slotsOf(h, Math.max(level, PERK_SLOT_LEVEL)) > i) ?? ladder[ladder.length - 1];
};
const ALL_HULLS = [...SMALL_HULLS, ...BIG_HULLS];

/**
 * Fitting or taking off one fitting: game time, a passive timer like careening (you keep skilling, you can't sail).
 * 12 h (the user, 7 Dec 2026; 10 min before): a fitting is a choice you keep, not one you change before each voyage.
 * Stop undoes a change at any time.
 */
export const SWAP_MS = 12 * 60 * 60000;

/**
 * The six fittings, in the order the picker lists them. `item` is the Voyage item's local id, `skill` the production
 * skill whose recipe makes it, `hulls` the hulls it fits. [BALANCE] for every number below.
 */
export const FITTINGS = {
  stove: { id: 'stove', item: 'Galley_Stove', skill: 'melvorD:Smithing', hulls: ALL_HULLS },
  sweeps: { id: 'sweeps', item: 'Sweeps', skill: 'melvorD:Fletching', hulls: SMALL_HULLS },
  copper: { id: 'copper', item: 'Copper_Sheathing', skill: 'melvorD:Smithing', hulls: ALL_HULLS },
  cannons: { id: 'cannons', item: 'Cannon_Deck', skill: 'melvorD:Smithing', hulls: BIG_HULLS },
  locker: { id: 'locker', item: 'Carpenters_Locker', skill: 'melvorD:Crafting', hulls: BIG_HULLS },
  smuggler: { id: 'smuggler', item: 'Smugglers_Hold', skill: 'melvorD:Crafting', hulls: BIG_HULLS },
};
export const FITTING_IDS = Object.keys(FITTINGS);
export const itemIdOf = (id) => (FITTINGS[id] === undefined ? undefined : `voyage:${FITTINGS[id].item}`);
export const fittingOfItem = (itemId) => FITTING_IDS.find((id) => itemIdOf(id) === itemId);
export const fitsHull = (id, hull) => FITTINGS[id]?.hulls.includes(hull) === true;

/** The galley stove: by day every ration aboard goes further; it burns fuel while lit and is out at night. */
export const STOVE = { food: 0.85, fuel: 0.25 };
/** Sweeps: the small boat's close-hauled and against-the-wind hexes take the time of a calm one, rowed. */
export const SWEEPS = { ration: 0.5 };
/** Copper sheathing: more of the hull's wear given back (inside the gear's cap), the hull a little slower. */
export const COPPER = { wearCut: 25, time: 1.08 };
/** The cannon deck: two more Broadsides in the deck, the ship heavier. */
export const CANNON_DECK = { broadsides: 2, time: 1.1 };
/** The carpenter's locker: 3 crates of the hold; an emergency patch at sea up to 50%, at twice careening's time. */
export const LOCKER = { crates: 3, upTo: 50, timeX: 2 };
/** The smuggler's hold: 4 crates the toll's hold share leaves out; a lost or fled fight finds it 1 time in 4. */
export const SMUGGLER = { crates: 4, found: 0.25 };

/**
 * A vessel's saved fittings: one entry a slot of its hull, a fitting id that fits that hull or null; a fitting at most
 * once (two stoves would not cook twice). Anything else is an empty slot.
 */
export function cleanFit(raw, hull) {
  // Room for the perk's slot always: the level decides whether it can be filled (swapRefusal), never what is kept.
  const n = slotsOf(hull, PERK_SLOT_LEVEL);
  const list = Array.isArray(raw) ? raw : [];
  const out = [];
  for (let i = 0; i < n; i++) {
    const id = list[i];
    out.push(typeof id === 'string' && fitsHull(id, hull) && !out.includes(id) ? id : null);
  }
  return out;
}
/** The fittings a vessel has, in slot order, empty slots left out. */
export const fittedOf = (v) => (v == null ? [] : cleanFit(v.fit, v.hull).filter((x) => x !== null));
export const hasFitting = (v, id) => fittedOf(v).includes(id);

/** Hold crates a vessel's fittings take away (the carpenter's locker). */
export const cratesTaken = (fit) => ((Array.isArray(fit) ? fit : []).includes('locker') ? LOCKER.crates : 0);

/** The most slots any hull has, the perk's included: a saved change names one of these. */
export const SLOTS_MAX = Math.max(...Object.values(SLOTS)) + 1;

/**
 * A fitting being changed: { vessel ('boat' | 'ship'), slot, id (what goes in, null to take it off), end (game ms) }.
 * null when malformed.
 */
export function cleanSwap(raw) {
  if (raw === null || typeof raw !== 'object') return null;
  if (raw.vessel !== 'boat' && raw.vessel !== 'ship') return null;
  if (!Number.isInteger(raw.slot) || raw.slot < 0 || raw.slot >= SLOTS_MAX || !Number.isFinite(raw.end)) return null;
  const id = typeof raw.id === 'string' && FITTINGS[raw.id] !== undefined ? raw.id : null;
  const out = { vessel: raw.vessel, slot: raw.slot, id, end: Math.round(raw.end) };
  if (typeof raw.out === 'string' && FITTINGS[raw.out] !== undefined) out.out = raw.out;
  return out;
}

/**
 * Why a fitting can't go in (or come out of) this slot now, as a reason key ('' when it can): `ctx` is
 * { v (the vessel), slot, id (null: take off), underWay, here (the vessel may be worked on where it is), swap (one
 * already being changed), careening, owned (how many of the item the bank holds) }.
 */
export function swapRefusal({ v, slot, id, underWay = false, here = false, swap = null, careening = false, owned = 0, level = 0 }) {
  if (v == null) return 'novessel';
  // Taking a fitting out of a slot is always allowed; filling one needs the slot at your level.
  if (!Number.isInteger(slot) || slot < 0 || slot >= slotsOf(v.hull, id === null ? PERK_SLOT_LEVEL : level)) return 'slot';
  if (underWay) return 'underway';
  if (swap != null) return 'busy';
  if (careening) return 'careening';
  if (!here) return 'notHere';
  const fit = cleanFit(v.fit, v.hull);
  if (id === null) return fit[slot] === null ? 'empty' : '';
  if (!fitsHull(id, v.hull)) return 'hull';
  if (fit[slot] === id) return 'same';
  if (fit.some((x, i) => x === id && i !== slot)) return 'twice';
  if (!(owned >= 1)) return 'none';
  return '';
}
/** A vessel's fittings once a change is done: the slot holds the new one (or nothing). */
export function fitAfterSwap(v, slot, id) {
  const fit = cleanFit(v?.fit, v?.hull);
  if (slot >= 0 && slot < fit.length) fit[slot] = id;
  return cleanFit(fit, v?.hull);
}
/** A hull upgrade keeps its fittings (the same family: the small boat grows, the big ship grows), slots padded. */
export const fitAfterUpgrade = (fit, toHull) => cleanFit((Array.isArray(fit) ? fit : []).filter(Boolean), toHull);

// ---- the terms: what a voyage sails with ---------------------------------------------------------------------------

/**
 * The terms for one vessel, fixed at set-off: { hull, fit: [ids], duties: { dutyId: step (0 green, 1 able,
 * 2 seasoned) }, names: { dutyId: the Folk's name } }. `duties` are the crew's duties worked in this vessel (the
 * duties model decides which apply where); a duty not listed is not worked.
 */
export function makeTerms({ hull, fit, duties = {}, names = {}, ids = {} }) {
  const out = { hull: typeof hull === 'string' ? hull : '', fit: cleanFit(fit, hull).filter(Boolean), duties: {}, names: {}, ids: {} };
  for (const [d, step] of Object.entries(duties ?? {})) {
    if (!/^[a-z]{1,20}$/.test(d) || !Number.isInteger(step) || step < 0 || step > 4) continue;
    out.duties[d] = step;
    if (typeof names?.[d] === 'string') out.names[d] = names[d].slice(0, 60);
    if (typeof ids?.[d] === 'string' && ids[d].length <= 64) out.ids[d] = ids[d];
  }
  return out;
}
/** The terms with one Folk's duties taken out (it died or was let go on the way: the one change a voyage under way sees). */
export function termsWithout(terms, folkId) {
  if (terms == null || typeof terms !== 'object') return terms;
  const out = {};
  for (const [kind, t] of Object.entries(terms)) {
    if (t == null || typeof t !== 'object') continue;
    const keep = Object.keys(t.duties ?? {}).filter((d) => t.ids?.[d] !== folkId);
    const pick = (m) => Object.fromEntries(keep.filter((d) => m?.[d] !== undefined).map((d) => [d, m[d]]));
    out[kind] = { ...t, duties: pick(t.duties), names: pick(t.names), ids: pick(t.ids) };
  }
  return out;
}
/** Saved terms (`voyage.terms`, { boat?, ship? }) read back; anything malformed is dropped. */
export function cleanTerms(raw) {
  if (raw === null || typeof raw !== 'object') return undefined;
  const out = {};
  for (const kind of ['boat', 'ship']) {
    const t = raw[kind];
    if (t === null || typeof t !== 'object' || !ALL_HULLS.includes(t.hull)) continue;
    out[kind] = makeTerms({ hull: t.hull, fit: padFit(t.fit, t.hull), duties: t.duties, names: t.names, ids: t.ids });
  }
  return Object.keys(out).length === 0 ? undefined : out;
}
const padFit = (fit, hull) => cleanFit((Array.isArray(fit) ? fit : []).filter(Boolean), hull);

/*
 * The duties by the Folk's rank (duties-model rankOf: Trainee 0 to Foreman 4), even steps up to what the old top
 * step gave [BALANCE]. Only the Foreman (4) gets a duty's extra.
 */
/** Cook: every ration aboard, by rank; at a lit stove one rank more (the sixth figure). */
export const COOK = [0.97, 0.94, 0.91, 0.88, 0.85, 0.82];
/** Navigator: close-hauled and against-the-wind factors lowered by this, never below 1. */
export const NAVIGATOR = [0.03, 0.06, 0.09, 0.12, 0.15];
/** Lookout (the big ship): a sea band's odds by day. A Foreman also shows the band's first card. */
export const LOOKOUT = [0.92, 0.89, 0.86, 0.83, 0.8];
/** Gunner (the big ship): what a Broadside hits (9 without); whole numbers, as the card shows. A Foreman also draws one more card in round 1. */
export const GUNNER = [10, 11, 12, 13, 14];
export const BROADSIDE_HIT = 9;
/** Bosun: wear given back, inside the gear's cap. A Foreman with a carpenter's locker patches under way. */
export const BOSUN = [3, 6, 9, 12, 15];
const TOP = 4; // duties-model TOP_RANK
/** A duty's figure pushed further from `none` (what no duty gives) by the skill tree's factor `k` (1: as it is). */
export const boost = (v, none, k) => (!Number.isFinite(k) || k === 1 ? v : Math.round((none + (v - none) * k) * 10000) / 10000);

/**
 * What one vessel's terms do: { food (rations ×, stove unlit), foodLit (with the stove lit), stoveFuel (a hex, when
 * lit), sweeps, windCut, time, wearCut, broadsides, hit, firstHand, lookout, peek, locker, patchUnderWay, smuggler }.
 * No terms: nothing changes. `tree` (the skill tree, Into the Abyss): `duty` a factor on every duty's effect (what it
 * moves away from no duty: ×1.15 turns the Cook's 0.85 into 0.8275), `bosun` wear given back on top of a Bosun's own.
 */
export function effectsOf(terms, tree) {
  const fit = terms?.fit ?? [];
  const d = terms?.duties ?? {};
  const has = (id) => fit.includes(id);
  const step = (id) => (Number.isInteger(d[id]) ? d[id] : -1);
  const k = Number.isFinite(tree?.duty) && tree.duty > 0 ? tree.duty : 1;
  const more = (v, none) => boost(v, none, k);
  const cook = step('cook');
  const stove = has('stove');
  const food = cook >= 0 ? Math.max(0, more(COOK[cook], 1)) : 1;
  const foodLit = stove ? STOVE.food * (cook >= 0 ? Math.max(0, more(COOK[cook + 1], 1)) : 1) : food;
  const big = BIG_HULLS.includes(terms?.hull);
  const nav = step('navigator');
  const look = big ? step('lookout') : -1;
  const gun = big ? step('gunner') : -1;
  const bos = step('bosun');
  const time = (has('copper') ? COPPER.time : 1) * (has('cannons') && big ? CANNON_DECK.time : 1);
  return {
    food,
    foodLit,
    stoveFuel: stove ? STOVE.fuel : 0,
    sweeps: has('sweeps') && SMALL_HULLS.includes(terms?.hull),
    windCut: nav >= 0 ? more(NAVIGATOR[nav], 0) : 0,
    time: Math.round(time * 10000) / 10000,
    wearCut: (has('copper') ? COPPER.wearCut : 0) + (bos >= 0 ? more(BOSUN[bos], 0) + (Number.isFinite(tree?.bosun) && tree.bosun > 0 ? tree.bosun : 0) : 0),
    broadsides: has('cannons') && big ? CANNON_DECK.broadsides : 0,
    // Whole numbers, as the card shows.
    hit: gun >= 0 ? Math.round(more(GUNNER[gun], BROADSIDE_HIT)) : BROADSIDE_HIT,
    firstHand: gun === TOP ? 1 : 0,
    lookout: look >= 0 ? Math.max(0, more(LOOKOUT[look], 1)) : 1,
    peek: look === TOP,
    locker: has('locker') && big,
    patchUnderWay: has('locker') && big && bos === TOP,
    smuggler: has('smuggler') && big,
  };
}

/** How a sea heading meets the wind (weather-model windGap): 2 close-hauled, 3 against. */
export const ROWED_GAP = 2;
/**
 * A sailed step's wind factor with the terms on it: sweeps take the small boat's close and against hexes to 1; the
 * Navigator lowers the close and against factors, never below 1. `f` is the factor without them, `gap` how the
 * heading meets the wind (0 with it to 3 against).
 */
export function windWith(f, gap, fx) {
  if (!Number.isFinite(f) || fx == null || !(gap >= ROWED_GAP) || f <= 1) return f;
  if (fx.sweeps === true) return 1;
  const cut = Number.isFinite(fx.windCut) ? fx.windCut : 0;
  return Math.max(1, Math.round((f - cut) * 10000) / 10000);
}

/**
 * What a sailed step carries from its vessel's terms (ship.stepsOf puts it on the step as `fx`): the rations factors,
 * the stove's fuel, the extra rations of rowing (sweeps on a close or against hex, `gap` from the wind it sets off
 * in), the wind changes and the time factor. undefined when the terms change nothing on this step.
 */
export function stepFx(e, { gap } = {}) {
  if (e == null) return undefined;
  const row = e.sweeps && gap >= ROWED_GAP ? SWEEPS.ration : 0;
  const fx = {};
  if (e.food !== 1) fx.food = e.food;
  if (e.stoveFuel > 0) { fx.lit = e.foodLit; fx.stoveFuel = e.stoveFuel; }
  if (row > 0) fx.row = row;
  if (e.sweeps) fx.sweeps = true;
  if (e.windCut > 0) fx.windCut = e.windCut;
  if (e.time !== 1) fx.time = e.time;
  return Object.keys(fx).length === 0 ? undefined : fx;
}

// ---- the smuggler's hold and the carpenter's locker ---------------------------------------------------------------

/**
 * The hold's worth the toll counts with a smuggler's hold: the 4 crates worth most (by `worthOf(entry)`, a crate
 * entry or loose goods counted a crate each `perCrate` units) are left out. `hold` is the vessel's hold entries.
 * Returns { counted, hidden } in the same units as worthOf.
 */
export function smugglerSplit(worths, crates = SMUGGLER.crates) {
  const sorted = (Array.isArray(worths) ? worths : []).filter((w) => Number.isFinite(w) && w > 0).sort((a, b) => b - a);
  const hidden = sorted.slice(0, crates).reduce((a, b) => a + b, 0);
  const counted = sorted.slice(crates).reduce((a, b) => a + b, 0);
  return { counted, hidden };
}
/** The patch's plan: { from, to } with `to` at most LOCKER.upTo and above `from` in whole repair steps, or undefined. */
export function patchPlan(cond, step = 10) {
  const c = Number.isFinite(cond) ? Math.max(0, Math.min(100, Math.floor(cond))) : 100;
  if (c >= LOCKER.upTo) return undefined;
  const to = Math.min(LOCKER.upTo, c + Math.ceil((LOCKER.upTo - c) / step) * step);
  return { from: c, to: Math.min(LOCKER.upTo, to) };
}
