// Land speed and the Crossroads Sign, the rules (build .162). Pure: no game objects.
//
// Land upgrades are shop purchases bought in order (each needs the one before and a Voyage level). Until phase 5 they
// cut the GP of land hexes; phase 5 swaps the cut for `speed`. The sign is one shop purchase: it stands on one POI with
// standing buffs (`SIGN_POIS`) and carries those buffs to the character wherever they are. A path's price on either map
// (`pricePath`): the Abyss's hexes in Abyssal Pieces first, GP for what they don't cover.

/** The five land upgrades, in order. `id` is the shop purchase's local id (namespace `voyage`). The Griffin came at 90
 * (18 Dec 2026, the user: something to unlock after level 60). */
export const MOUNTS = [
  { id: 'Sturdy_Boots', level: 5, cut: 0.1, speed: 1.25, media: 'assets/land_boots.webp' },
  { id: 'Pack_Yak', level: 25, cut: 0.2, speed: 1.5, media: 'assets/land_yak.webp' },
  { id: 'Riding_Horse', level: 45, cut: 0.3, speed: 2, media: 'assets/land_horse.webp' },
  { id: 'Unicorn', level: 60, cut: 0.4, speed: 3, media: 'assets/land_unicorn.webp' },
  { id: 'Griffin', level: 90, cut: 0.5, speed: 4, media: 'assets/land_griffin.webp' },
];
/** On foot: tier 0, no cut. */
export const ON_FOOT = { id: '', level: 0, cut: 0, speed: 1, media: 'assets/marker_traveller_figure.webp' };

/**
 * The tier the player travels at: the number of upgrades owned in order, 0 (on foot) to 5. One missing breaks the
 * chain (the shop sells them only in order, so that means a save edited by hand or a purchase refunded).
 */
export function mountTier(owned) {
  let tier = 0;
  for (const m of MOUNTS) { if (!owned(m.id)) break; tier++; }
  return tier;
}

/** The mount at `tier` (0 = on foot). */
export const mountAt = (tier) => (tier <= 0 ? ON_FOOT : MOUNTS[Math.min(tier, MOUNTS.length) - 1]);

/** The next upgrade to buy after `tier`, or undefined at the top. */
export const nextMount = (tier) => MOUNTS[tier];

/** What a hex's GP is multiplied by at `tier`: the cut on land, nothing at sea. */
export const gpFactor = (tier, land) => (land ? 1 - mountAt(tier).cut : 1);

/**
 * One hex's GP on a path, as Cartography.getTravelCosts adds it with the cut: the game's price times its travel cost
 * multiplier (the Voyage level discount and the rest), times the cut on land, rounded down.
 */
export const hexGp = (quantity, mult, tier, land) => Math.floor(quantity * mult * gpFactor(tier, land));

/** A path's GP: `steps` are `{ gp, land }`, the hexes the game charges for (fast-travel hops left out). */
export const pathGp = (steps, mult, tier) => steps.reduce((sum, s) => sum + hexGp(s.gp, mult, tier, s.land), 0);

/** The game's id of the Abyss's coin: an Abyss hex's travel cost on the game map. */
export const AP_ID = 'melvorItA:AbyssalPieces';

/**
 * A path's price as it is charged (the user, 16 Dec 2026: "AP but make it smart so that player that travelled for the
 * first time through the portal is not stuck from the start"). `steps` in the order travelled: `{ free: true }` for a
 * fast-travel hop, `{ gp, land }` for a world hex (its GP, the mount's cut on land), `{ ap, gp, land }` for an Abyss hex
 * (its Abyssal Pieces, and `gp` its GP price for when they run short). `apHave`: the pieces on hand.
 *
 * Each Abyss hex is paid in pieces while the pieces left cover it; a hex they don't cover is paid in GP, the cut on
 * that GP as on the world map, and what is left goes on to the next hex. So pricing a path whole and paying it a step at
 * a time (timed travel) come to the same. An Abyss hex with no GP price asks its pieces anyway (the purse refuses it).
 * `markup` multiplies each hex's price, rounded up (a tow's half again). `abyssMult` (the skill tree's cut) multiplies
 * an Abyss hex's price alone, pieces and GP alike.
 *
 * Returns `{ gp, ap, topUp, steps }`: the totals, `topUp` the hexes paid in GP for want of pieces, and each step's
 * `{ gp, ap }` in the order travelled.
 */
export function pricePath(steps, { mult = 1, tier = 0, apHave = 0, markup = 1, abyssMult = 1 } = {}) {
  const mk = (x) => (markup === 1 ? x : Math.ceil(x * markup));
  const am = Number.isFinite(abyssMult) && abyssMult > 0 && abyssMult < 1 ? abyssMult : 1;
  const ab = (x) => (am === 1 ? x : Math.ceil(x * am));
  let left = Number.isFinite(apHave) ? Math.max(0, apHave) : apHave === Infinity ? Infinity : 0;
  let gp = 0;
  let ap = 0;
  let topUp = 0;
  const out = [];
  for (const s of Array.isArray(steps) ? steps : []) {
    let step = { gp: 0, ap: 0 };
    if (s == null || s.free === true) {
      // a hop costs nothing
    } else if (s.ap !== undefined) {
      const need = ab(mk(Math.floor((Number.isFinite(s.ap) ? s.ap : 0) * mult)));
      if (need <= left) { left -= need; step = { gp: 0, ap: need }; }
      else if (Number.isFinite(s.gp) && s.gp >= 0) { step = { gp: ab(mk(hexGp(s.gp, mult, tier, s.land === true))), ap: 0 }; topUp++; }
      else step = { gp: 0, ap: need };
    } else {
      step = { gp: mk(hexGp(Number.isFinite(s.gp) ? s.gp : 0, mult, tier, s.land === true)), ap: 0 };
    }
    gp += step.gp;
    ap += step.ap;
    out.push(step);
  }
  return { gp, ap, topUp, steps: out };
}

/**
 * An Abyss step of pricePath with the portage's haulers' fee added (`fee` = { ap, gp }, ship-model portageTerms): the
 * pieces and the GP price both grow by it, so the fee is paid in pieces with the hex while they last and in GP with it
 * when they don't. A hauled hex is no walk: the mount's cut leaves it alone.
 */
export function withPortageFee(step, fee) {
  const ap = Number.isFinite(fee?.ap) && fee.ap > 0 ? fee.ap : 0;
  const gp = Number.isFinite(fee?.gp) && fee.gp > 0 ? fee.gp : 0;
  return { ...step, ap: (Number.isFinite(step?.ap) ? step.ap : 0) + ap, gp: Number.isFinite(step?.gp) ? step.gp + gp : step?.gp, land: false };
}

/** The Crossroads Sign's shop purchase (local id) and its Voyage level. */
export const SIGN = { id: 'Crossroads_Sign', level: 35 };

/**
 * The 14 POIs with standing buffs (AoD data v1.3.1), as local ids of namespace `melvorAoD`. The game
 * object decides in the end (`poi.activeStats.hasStats`); this list is what the tests and the help know.
 */
export const SIGN_POIS = [
  'RagnarDungeonRuins', 'TerranDungeonRuins', 'AerisDungeonRuins', 'SecretGlacialHoard', 'FishermansBounty',
  'BanditHideout', 'AcademiaArcanum', 'DarkWaters', 'Monolith', 'MoltenPeak', 'SpiderForest', 'PerilousPeaks',
  'ShimmeringOasis', 'UnhallowedWasteland',
];

/**
 * What the sign may do now. `owned`: the sign was bought; `placed`: the POI id it stands on ('' while carried);
 * `here`: the POI underfoot, `{ id, buffs, discovered }` or undefined. Gives 'place', 'pickup' or a reason it can't:
 * 'not-owned', 'elsewhere' (it stands on another POI), 'no-poi', 'no-buffs', 'undiscovered'.
 */
export function signAction({ owned, placed, here }) {
  if (!owned) return 'not-owned';
  if (placed !== '') return here !== undefined && here.id === placed ? 'pickup' : 'elsewhere';
  if (here === undefined) return 'no-poi';
  if (!here.buffs) return 'no-buffs';
  if (!here.discovered) return 'undiscovered';
  return 'place';
}

/**
 * Whether the signed POI's buffs are added on top of the game's: only while it stands somewhere and that is not the
 * POI underfoot (the game already adds that one; the sign never doubles it).
 */
export const signAdds = (placed, hereId) => placed !== '' && placed !== hereId;
