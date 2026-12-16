// The Voyage skill tree (Into the Abyss): the rules the game's own tree lacks, and the numbers its nodes give. No game
// globals. The tree itself is data (data/tree.json): three wings of five nodes (Course, Purser, Hull) and a keystone at
// the end of each; points come from abyssal Voyage levels, one a level, 59 by abyssal 60, for 72 points of nodes.
//
// Two rules are the mod's: only one keystone of the three at a time, and a paid re-plan (every node back, every point
// back) whose price in Abyssal Pieces doubles with each use. The game has neither: a bought node is final.
//
// Every effect is a `voyage:` modifier; a positive value is the good way, except the two keystone costs
// (bandResolveLoss, wearAdd), marked inverted in the data so the game colours them as costs.

export const TREE_ID = 'voyage:Abyssal';
export const SKILL_ID = 'voyage:Voyage';
export const AP_ID = 'melvorItA:AbyssalPieces';

/** Node local ids by wing, in chain order; the last of each is the wing's keystone. */
export const WINGS = {
  C: ['C1', 'C2', 'C3', 'C4', 'C5', 'CK'],
  P: ['P1', 'P2', 'P3', 'P4', 'P5', 'PK'],
  H: ['H1', 'H2', 'H3', 'H4', 'H5', 'HK'],
};
export const KEYSTONES = ['CK', 'PK', 'HK'];
/** Point costs along each wing (the keystone last). */
export const COSTS = [2, 3, 4, 5, 6, 12];

/** A node's local id from a full or local id. */
export const localOf = (id) => (typeof id === 'string' ? id.slice(id.indexOf(':') + 1) : '');
export const isKeystone = (id) => KEYSTONES.includes(localOf(id));

/**
 * Whether a keystone is shut by another one already bought (`owned`: the local or full ids of the bought nodes).
 * A wing node is never shut by this rule.
 */
export function keystoneShut(id, owned) {
  const me = localOf(id);
  if (!KEYSTONES.includes(me)) return false;
  return (owned ?? []).some((o) => { const l = localOf(o); return l !== me && KEYSTONES.includes(l); });
}

/** The first re-plan's price in Abyssal Pieces; each one after costs twice the last (the user kept it, 16 Dec 2026). */
export const REPLAN_BASE = 250000;
/** The count the price stops doubling at (the save keeps 0 to 30): far past what anyone pays. */
export const REPLAN_MAX = 30;
export function replanPrice(replans) {
  const n = Number.isInteger(replans) && replans > 0 ? Math.min(replans, REPLAN_MAX) : 0;
  return REPLAN_BASE * 2 ** n;
}

/**
 * What a re-plan gives back: the points spent on the bought nodes (`owned`: [{ id, points }]). Nothing bought, nothing
 * to re-plan (the button is off then).
 */
export function refund(owned) {
  let points = 0;
  for (const n of owned ?? []) if (Number.isFinite(n?.points) && n.points > 0) points += n.points;
  return points;
}

/** The tree's modifiers (local ids under `voyage:`), and the most any total may reach. */
export const MODIFIERS = ['walkPace', 'sailPace', 'pilotageCut', 'stormWearCut', 'abyssTravelCut', 'windRunning', 'spoilCut',
  'holdSlots', 'shortRations', 'bandResolveLoss', 'repairTime', 'wearAdd', 'fitWork', 'dutyStrength', 'bosunBack'];
export const CAPS = {
  walkPace: 25, sailPace: 25, pilotageCut: 50, stormWearCut: 50, abyssTravelCut: 50, windRunning: 50, spoilCut: 50,
  holdSlots: 50, shortRations: 50, bandResolveLoss: 10, repairTime: 50, wearAdd: 100, fitWork: 50, dutyStrength: 100,
  bosunBack: 5,
};
const clamp = (v, cap) => (Number.isFinite(v) && v > 0 ? Math.min(v, cap) : 0);

/** The totals, each capped, from `read(localId)` (the player's modifier table); every one 0 without Into the Abyss. */
export function effects(read) {
  const out = {};
  for (const id of MODIFIERS) { let v = 0; try { v = Number(read(id)); } catch { v = 0; } out[id] = clamp(v, CAPS[id]); }
  return out;
}

/** A factor on a hex's time: walking on land, or sailing at sea (a vessel's hex, a hop counted per hex). */
export const walkFactor = (e) => 1 - (e?.walkPace ?? 0) / 100;
export const sailFactor = (e) => 1 - (e?.sailPace ?? 0) / 100;
/**
 * Running free: a factor on a sea hex's time by the wind (`wind` as the weather gives it: > 0 with the wind behind,
 * < 0 into it, 0 across or calm). Only the sign counts: the keystone is a flat give and take.
 */
export const windFactor = (e, wind) => {
  const p = (e?.windRunning ?? 0) / 100;
  if (p <= 0 || !Number.isFinite(wind) || wind === 0) return 1;
  return wind > 0 ? 1 - p : 1 + p;
};
/** The storm's wear multiplier with its extra part cut: ×3 at 25% reads ×2.5. Never under ×1. */
export const stormMult = (mult, e) => (Number.isFinite(mult) && mult > 1 ? 1 + (mult - 1) * (1 - (e?.stormWearCut ?? 0) / 100) : mult);
/** A factor on an Abyss hex's travel price, pieces and GP top-up alike. */
export const abyssTravelFactor = (e) => 1 - (e?.abyssTravelCut ?? 0) / 100;
/** A factor on the spoiling rate. */
export const spoilFactor = (e) => 1 - (e?.spoilCut ?? 0) / 100;
/** The hold's slots with the tree's share on top (whole slots, rounded down). */
export const holdSlots = (n, e) => (Number.isFinite(n) && n > 0 ? Math.floor(n * (1 + (e?.holdSlots ?? 0) / 100)) : n);
/** Short rations: a factor on food per hex, after every other cut and its cap. */
export const rationFactor = (e) => 1 - (e?.shortRations ?? 0) / 100;
/** Resolve taken from the player's side when a band fight starts. */
export const resolveLoss = (e) => Math.floor(e?.bandResolveLoss ?? 0);
/** A factor on a hull repair's time. */
export const repairFactor = (e) => 1 - (e?.repairTime ?? 0) / 100;
/** A factor on the time to change a fitting. */
export const fitFactor = (e) => 1 - (e?.fitWork ?? 0) / 100;
/** A factor on every crew duty's effect (Folks aboard). */
export const dutyFactor = (e) => 1 + (e?.dutyStrength ?? 0) / 100;
/** Hull the Bosun gives back on top of its own. */
export const bosunExtra = (e) => Math.floor(e?.bosunBack ?? 0);

/**
 * Pressed crew's cost: of `taken` wear points at sea, each has wearAdd % odds of one more (a whole point each). The
 * planner keeps the plain wear; this comes after the move, as the gear's forgiven wear does.
 */
export function extraWear(taken, e, rand = Math.random) {
  const n = Number.isFinite(taken) ? Math.max(0, Math.floor(taken)) : 0;
  const p = clamp(e?.wearAdd ?? 0, CAPS.wearAdd);
  if (n === 0 || p <= 0) return 0;
  let more = 0;
  for (let i = 0; i < n; i++) if (rand() * 100 < p) more += 1;
  return more;
}

/**
 * Abyssal Voyage XP for steps on the Abyss: the world's XP for the same steps and discoveries, times the scale
 * (voyage-model ABYSS_XP_SCALE). Whole XP.
 */
export const abyssalXP = (xp, scale) => (Number.isFinite(xp) && xp > 0 && Number.isFinite(scale) && scale > 0 ? Math.round(xp * scale) : 0);
