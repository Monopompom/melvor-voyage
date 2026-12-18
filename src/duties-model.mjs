// Crew duties (round 7, part B): a crew Folk may take one duty aboard (Cook, Navigator, Lookout, Gunner or Bosun) and
// does that work while you sail, by its tier. A duty is a Worker Folks job (API v11 registerJob, `travels`): a Shift
// Slot and the tier wage, in port and ashore too, Hiring XP and mastery only for time sailed (API v15
// `learnsOnlyWorking`). A Folk keeps its duty in the other vessel and ashore; it just does nothing there.
// Pure: no game globals, no imports. Covered by tests/duties-model.test.mjs.

/** The five duties, in the picker's order. `big`: it works only on the big ship (cannons, sea bands). */
export const DUTIES = {
  cook: { id: 'cook', skill: 'melvorD:Cooking', big: false },
  navigator: { id: 'navigator', skill: 'melvorAoD:Cartography', big: false },
  lookout: { id: 'lookout', skill: 'melvorAoD:Cartography', big: true },
  gunner: { id: 'gunner', skill: 'melvorD:Ranged', big: true },
  bosun: { id: 'bosun', skill: 'melvorD:Woodcutting', big: false },
};
export const DUTY_IDS = Object.keys(DUTIES);
const BIG = ['brig', 'galleon', 'clipper'];
const HULLS = ['dinghy', 'longboat', ...BIG];

/** The Worker Folks job id of a duty, and back. */
export const jobIdOf = (duty) => (DUTIES[duty] === undefined ? undefined : `voyage:Duty_${duty[0].toUpperCase()}${duty.slice(1)}`);
export const dutyOfJob = (jobId) => DUTY_IDS.find((d) => jobIdOf(d) === jobId);

/** Where a duty works: any vessel, or the big ship only. */
export const worksIn = (duty, hull) => DUTIES[duty] !== undefined && HULLS.includes(hull) && (!DUTIES[duty].big || BIG.includes(hull));

/**
 * How well a Folk works a duty: its Worker Folks rank, Trainee 0 to Foreman 4, each rank with its own figure, so every
 * promotion counts (the user, 7 Dec 2026; no step words of its own). A Folk at Hiring mastery 99 counts one rank up.
 * Only the top rank (TOP_RANK) gets a duty's extra (the Lookout's first card, the Gunner's card, the Bosun's patch).
 */
export const TIER_RANK = { Newbie: 0, Junior: 1, Middle: 2, Senior: 3, Expert: 4 };
export const TOP_RANK = 4;
export const RANK_UP_MASTERY = 99;
export function rankOf(tier, mastery = 1) {
  const base = TIER_RANK[tier];
  if (base === undefined) return 0;
  return Math.min(TOP_RANK, base + (Number(mastery) >= RANK_UP_MASTERY ? 1 : 0));
}

/**
 * The qualification rule as Worker Folks has it (its own tiers' levels, one tier lower from mastery 50), for a skill
 * its API can't answer before v15 (a combat skill: the Gunner's Ranged). The Union Charter and the heirlooms' tier
 * off are not known here; Worker Folks' own answer wins whenever it gives one.
 */
export const QUALIFY_LEVELS = { Newbie: 10, Junior: 30, Middle: 50, Senior: 70, Expert: 90 };
const TIERS = ['Newbie', 'Junior', 'Middle', 'Senior', 'Expert'];
export function qualifyFallback(tier, mastery, playerLevel) {
  const i = TIERS.indexOf(tier);
  if (i < 0) return { ok: false, needs: QUALIFY_LEVELS.Expert };
  const at = Math.max(0, i - (Number(mastery) >= 50 ? 1 : 0));
  const needs = QUALIFY_LEVELS[TIERS[at]];
  return { ok: Math.floor(Number(playerLevel) || 0) >= needs, needs };
}

/**
 * Why a Folk can't take this duty now ('' when it can), as a reason key. `folk`: { travel, elder? }; `qual`:
 * { ok, needs } for the duty's skill (undefined: not known, taken as ok); `underWay`: a voyage is sailing; `held`:
 * another Folk already holds it (it changes hands then, so this is no refusal).
 */
export function dutyRefusal({ folk, duty, underWay = false, qual }) {
  if (DUTIES[duty] === undefined) return 'unknown';
  if (folk == null) return 'nofolk';
  if (folk.elder === true) return 'elder';
  if (folk.travel !== 'with') return 'notCrew';
  // Worker Folks gives no job to a Folk on strike or cooling down after one.
  if (folk.status === 'strike' || folk.status === 'cooldown') return folk.status;
  if (underWay) return 'underway';
  if (qual !== undefined && qual.ok !== true) return 'qualify';
  return '';
}

/**
 * The duties worked in a vessel of `hull`: `crew` is the Folks aboard with you, each { id, name, tier, mastery, duty
 * (a duty id or undefined), working (paid and not on strike) }. One Folk a duty (the first listed), only duties that
 * work in this hull, only Folks working. Returns { duties: { dutyId: step }, names, ids } (the Folk's name and id by duty).
 */
export function dutiesIn(crew, hull) {
  const duties = {};
  const names = {};
  const ids = {};
  for (const f of Array.isArray(crew) ? crew : []) {
    const d = f?.duty;
    if (d === undefined || duties[d] !== undefined || !worksIn(d, hull) || f.working !== true) continue;
    duties[d] = rankOf(f.tier, f.mastery);
    names[d] = typeof f.name === 'string' ? f.name : '';
    if (typeof f.id === 'string') ids[d] = f.id;
  }
  return { duties, names, ids };
}

/** The duty job looks this often (game time): its pay and its learning follow these looks. */
export const LOOK_MS = 60000;
/**
 * What a duty's look answers (Worker Folks job `work`): '' while you sail with it aboard (Hiring XP and mastery come
 * with it), else why it waits: 'ashore' (you are on land), 'port' (aboard but not under way), 'otherVessel' (its duty
 * works only on the big ship and you are in the small boat).
 */
export function dutyWait({ duty, sailing = false, aboard = false, hull }) {
  if (!aboard) return 'ashore';
  if (hull !== undefined && !worksIn(duty, hull)) return 'otherVessel';
  if (!sailing) return 'port';
  return '';
}
