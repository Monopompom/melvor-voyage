// The Voyage skill's pure model: its save record with a version and a migration table, XP per hex
// travelled, and what the Wayfinder's Compass shows at each level (4.17). No game objects here; covered by Node tests.

export const SKILL_ID = 'voyage:Voyage';
/** Marks the start of Voyage's own data inside the skill's save region ("VOYG"). */
export const SAVE_MAGIC = 0x564f5947;
export const SAVE_VERSION = 42;

/**
 * Base XP per hex entered (decided 15 Oct 2026: XP per hex travelled, water worth more), before the level's xpFactor.
 * Global XP modifiers apply through Skill.addXP.
 */
export const XP_PER_HEX = { land: 20, water: 40 };
/** A hex lit at night (phase 3e) gives 25% more: the stars pay for the light. */
export const STAR_XP = 0.25;

/**
 * Discovery XP (balance pass): the first time you ever enter a hex, land or sea; a hex under cloud
 * never pays. About 80,000 over the map, so exploring pays more than walking the same road again.
 */
export const DISCOVERY_XP = 100;
/**
 * On the Abyss map a hex pays abyssal Voyage XP instead of Voyage XP (the user, 16 Dec 2026: as the game's abyssal
 * actions pay abyssal XP only): the world's XP for the same steps and discoveries, times this. The abyssal table is
 * far steeper than the standard one (level 2 needs 1.36M, level 60 4.48B). ×30,000 (the user, 16 Dec 2026, up from
 * ×1,000, which left the whole map at about abyssal level 12): a land hex 600K, a new one 3.6M, so walking the Abyss
 * earns a few million an hour, as the game's abyssal skills do, and finding every hex pays about half of level 60.
 */
export const ABYSS_XP_SCALE = 30000;

/**
 * Ancient Relics: the game raises a skill's level cap only for the skills its cap tables name, so Voyage joins them as
 * the game's own non-combat skills are, with Woodcutting's values: among the dungeons' random picks (to 99, then to
 * 120 with Throne of the Herald), in the fixed raises to 100 (Impending Darkness) and 120 (Throne of the Herald), and,
 * with abyssal levels, among the Abyss depths' picks and to 60 with the final depth. Without these Voyage stayed at
 * level 10 in that mode. Undefined when there is nothing to add.
 */
export function capIncreaseModifications({ hasAoD = false, hasTotH = false, abyssal = false } = {}, skillID = SKILL_ID) {
  const list = [];
  if (hasAoD) {
    list.push({ id: 'melvorAoD:Pre99Dungeons', randomIncreases: { add: [{ skillID, increase: 15, maximum: 99 }] } });
    list.push({ id: 'melvorAoD:ImpendingDarknessSet100', setIncreases: { add: [{ skillID, value: 100 }] } });
  }
  if (hasTotH) {
    list.push({ id: 'melvorTotH:Post99Dungeons', randomIncreases: { add: [{ skillID, increase: 8, maximum: 120 }] } });
    list.push({ id: 'melvorTotH:ThroneOfTheHeraldSet120', setIncreases: { add: [{ skillID, value: 120 }] } });
  }
  if (abyssal) {
    list.push({ id: 'melvorItA:TheAbyss', randomIncreases: { add: [{ skillID, increase: 15, maximum: 60 }] } });
    list.push({ id: 'melvorItA:FinalDepthSetAbyssal60', setIncreases: { add: [{ skillID, value: 60 }] } });
  }
  return list.length === 0 ? undefined : { skillLevelCapIncreases: list };
}
/**
 * A job's XP (a cargo run, a harbour task) paid on the Abyss as abyssal XP, times this (the user, 17 Dec 2026). A job
 * pays far more world XP than a step, so the hexes' ×30,000 made one run worth ~1.9B, about the whole map. ×350 gives a
 * job the same share of abyssal level 60 (4.48B) as of world level 99 (13.0M).
 */
export const JOB_ABYSS_XP_SCALE = 350;
/** What a job pays: abyssal XP at the job scale when `abyssal`, else its own XP. Whole XP. */
export const jobXP = (xp, abyssal) => (abyssal ? Math.round((xp > 0 ? xp : 0) * JOB_ABYSS_XP_SCALE) : Math.round(xp > 0 ? xp : 0));
/**
 * The XP curve (18 Dec 2026, the user: "a proper curve like in a base game from 0-120", counted for a captain who
 * travels nonstop "like passive skill"; Fishing picked as the skill to match). Every world Voyage XP (steps, discovery,
 * jobs; not abyssal) is multiplied by xpFactor: Fishing's best catch an hour at the level (XP_CURVE_REF, the game's
 * fish without bonuses) over what travel pays an hour before the factor, XP_CURVE_BASE while there is new ground to
 * find and XP_CURVE_BASE_LATE from XP_CURVE_LATE_FROM, when the map is found and the steps alone pay. Nonstop, a level
 * then takes about the hours of travel Fishing takes to it: 60 in about 11, 99 in about 123, 120 in about 530. Build .837
 * raised XP_CURVE_BASE_LATE from 800 to 1050: the Clipper at 105 and the pace perk at 100 sail the late hexes faster, and
 * the old divisor had 120 land in 434 h; the Griffin at 90 leaves 99 about 8% ahead of Fishing, as its reward.
 */
export const XP_CURVE_REF = [
  [1, 3000], [5, 6000], [8, 7855], [10, 9000], [15, 13846], [35, 20571], [40, 24000], [45, 32727], [50, 42353],
  [55, 61714], [75, 93913], [85, 104824], [95, 118286], [100, 150218], [101, 171491], [104, 188682], [105, 189257],
  [106, 211418], [110, 227829], [115, 257040], [118, 261960],
];
export const XP_CURVE_BASE = 1300;
export const XP_CURVE_BASE_LATE = 1050;
export const XP_CURVE_LATE_FROM = 100;
export const XP_CURVE_TOP = 120;
/** The game's XP to reach `level` (exp.levelToXP, mirrored for the tests and tools). */
export function levelXP(level) {
  let sum = 0;
  for (let L = 2; L <= level; L++) sum += Math.floor(L - 1 + 300 * 2 ** ((L - 1) / 7));
  return Math.floor(sum / 4);
}
/** The XP factor at a Voyage level (1 to XP_CURVE_TOP; anything else reads as the nearest end): one decimal under 10, whole above. */
export function xpFactor(level) {
  const L = Math.max(1, Math.min(XP_CURVE_TOP, Math.floor(level) || 1));
  let ref = XP_CURVE_REF[0][1];
  for (const [at, rate] of XP_CURVE_REF) if (at <= L) ref = rate;
  const raw = ref / (L >= XP_CURVE_LATE_FROM ? XP_CURVE_BASE_LATE : XP_CURVE_BASE);
  return raw < 10 ? Math.round(raw * 10) / 10 : Math.round(raw);
}
/** Each Voyage level cuts the game's hex travel cost by this many percent (4.26): -15% at 30, -49.5% at 99. */
export const TRAVEL_DISCOUNT_PER_LEVEL = 0.5;
/** The travel discount in percent at a Voyage level (a positive number; the modifier is its negative). */
export const travelDiscount = (level) => TRAVEL_DISCOUNT_PER_LEVEL * Math.max(0, Math.min(XP_CURVE_TOP, Math.floor(level) || 0));

/**
 * Perks (18 Dec 2026, the user: "we lack dopamine hit caused by unlocking something after lvl 60"): from these Voyage
 * levels the skill gives these modifiers, the skillcape's kind (voyage-skill addProvidedStats). 100 and 110 are Throne
 * of the Herald's levels. The fitting slot at 80 is fittings-model PERK_SLOT_LEVEL.
 */
export const LEVEL_PERKS = [
  { level: 65, mods: { 'voyage:cargoPay': 10 } },
  { level: 95, mods: { 'voyage:wearCut': 10 } },
  { level: 100, mods: { 'voyage:paceCut': 5 } },
  { level: 110, mods: { 'voyage:pirateCut': 15 } },
];
/** The perks' modifiers at a level, summed: { 'voyage:cargoPay': 10, ... }. */
export function perkMods(level) {
  const out = {};
  for (const p of LEVEL_PERKS) if (Math.floor(level) >= p.level) for (const [k, v] of Object.entries(p.mods)) out[k] = (out[k] ?? 0) + v;
  return out;
}

/**
 * Visited hexes (save v11): one bit per hex of the AoD map, kept as base64. The map is 32 columns (q 0..31) of 30
 * offset rows (r + floor(q / 2) in 0..29), so bit q * 30 + row; 960 bits, 120 bytes, 160 characters. A hex outside the
 * grid has no bit and is never counted.
 */
export const VISITED_COLS = 32;
export const VISITED_ROWS = 30;
export const VISITED_BYTES = (VISITED_COLS * VISITED_ROWS) / 8;
export function visitedBit(q, r) {
  if (!Number.isInteger(q) || !Number.isInteger(r) || q < 0 || q >= VISITED_COLS) return -1;
  const row = r + Math.floor(q / 2);
  return row < 0 || row >= VISITED_ROWS ? -1 : q * VISITED_ROWS + row;
}
const toBytes = (b64) => {
  const out = new Uint8Array(VISITED_BYTES);
  if (typeof b64 !== 'string' || b64 === '') return out;
  try {
    const bin = atob(b64);
    for (let i = 0; i < Math.min(bin.length, VISITED_BYTES); i++) out[i] = bin.charCodeAt(i);
  } catch { /* malformed: nothing visited */ }
  return out;
};
const fromBytes = (bytes) => (bytes.every((b) => b === 0) ? '' : btoa(String.fromCharCode(...bytes)));
// The last string decoded, kept: isVisited runs per hex the map draws (the charts' fog, build .401), so one decode per
// distinct string instead of a base64 decode and a 120-byte allocation per hex. Read-only: markVisited decodes its own.
let decodedOf;
let decoded;
const bytesOf = (b64) => {
  if (decoded === undefined || b64 !== decodedOf) { decodedOf = b64; decoded = toBytes(b64); }
  return decoded;
};
/** Whether hex (q, r) is marked in `visited`. */
export function isVisited(visited, q, r) {
  const bit = visitedBit(q, r);
  return bit >= 0 && (bytesOf(visited)[bit >> 3] & (1 << (bit & 7))) !== 0;
}
/** Marks `hexes` ({ q, r }) visited: the new string and how many were new. */
export function markVisited(visited, hexes) {
  const bytes = toBytes(visited);
  let added = 0;
  for (const h of hexes) {
    const bit = visitedBit(h?.q, h?.r);
    if (bit < 0 || (bytes[bit >> 3] & (1 << (bit & 7))) !== 0) continue;
    bytes[bit >> 3] |= 1 << (bit & 7);
    added += 1;
  }
  return { visited: fromBytes(bytes), added };
}
/** How many hexes `visited` marks. */
export function visitedCount(visited) {
  let n = 0;
  for (const b of toBytes(visited)) for (let x = b; x !== 0; x &= x - 1) n += 1;
  return n;
}
/**
 * The Abyss's visited hexes (save v37): its numbers are the world map's too, so it keeps a bitmap of its own,
 * `visitedBy.abyss`, beside `visited` (the world map's). The same grid fits it (q 0..24, rows 0..23).
 */
export const VISITED_MAPS = ['abyss'];
/** The bitmap of hexes visited on map `m` (undefined: the world map). */
export const visitedOn = (rec, m) => (m === undefined ? rec?.visited ?? '' : rec?.visitedBy?.[m] ?? '');
/** `rec` with map `m`'s bitmap set to `b64` (a new object; an empty bitmap leaves no key). */
export function withVisited(rec, m, b64) {
  if (m === undefined) return { ...rec, visited: b64 };
  const by = { ...(rec.visitedBy ?? {}) };
  if (b64 === '') delete by[m]; else by[m] = b64;
  return { ...rec, visitedBy: by };
}
/** The journal's hexes ("q,r" in found, missed and places), for the v11 migration: where you have certainly been. */
export function journalHexes(journal) {
  const out = [];
  const add = (key) => { const m = typeof key === 'string' ? /^(-?\d+),(-?\d+)$/.exec(key) : null; if (m) out.push({ q: Number(m[1]), r: Number(m[2]) }); };
  if (journal !== null && typeof journal === 'object') {
    for (const list of [...Object.values(journal.found ?? {}), ...Object.values(journal.missed ?? {})]) if (Array.isArray(list)) list.forEach(add);
    for (const hex of Object.values(journal.places ?? {})) add(hex);
  }
  return out;
}

/** Compass detail by Voyage level. Level 1 is today's reading: temperature and direction (decided 15 Oct 2026). */
export const COMPASS_LEVELS = { steps: 10, name: 25, unknown: 80, time: 110 };

/**
 * `boat` is the small boat (dinghy or longboat), `{ hull, q, r, cond, hold, aboard }` or null; `ship` the big ship
 * (brig, later galleon), `{ hull, q, r, cond, hold }` or null (save v10). The hull
 * id of ship-model.mjs HULLS, the hex it floats on, its condition 0 to 100 % (3d) and its hold. `aboard`: the boat
 * rides on the big ship and sits on its hex. Before v10 `ship` was the small boat and `hold` its hold.
 * `shipChecked` turns true after the first load with ships, which places a free dinghy for a character that phase 2
 * left on the water or on another landmass (existing characters). It runs once per character.
 * `stores` (phase 3c) is what the player has loaded for the road: `food` in HP of healing, `fuel` in units (fractional:
 * the Firemaking discount). `kitGiven` turns true once the one-time starter kit has gone into them.
 * A vessel's `hold` (build .72) is what it carries for you: [{ id, qty }], item ids and whole quantities, one entry a slot.
 * `unlockNotice` (build .104) lists what a mode that buys skills got for free ('cartography', 'voyage') and the player
 * has not been told yet. It is in the save so the notice still comes when the page reloads during the tutorial (16 Oct
 * 2026: a reload mid-tutorial lost it, the flags were in memory).
 * `journal` (phase 4, the Captain's Journal) is what the player has found out: `found` and `missed` map
 * a zoned action id to hexes as "q,r" strings (where it worked, where its zone said no), `places` maps "kind|id" to the
 * hex it was first met on (combat areas fought in, trading places used), `guides` lists the guide pages written, in
 * the order they were written.
 * `navigator` (build .119) turns true once Navigator's Charts are bought: Plan a voyage may Set off.
 * `visited` (save v11, the balance pass) is the hexes ever entered, as base64 bits (visitedBit): each pays DISCOVERY_XP once.
 * `visitedBy` (save v37) holds the same for the Abyss map, `{ abyss: base64 }`. From v37 a saved coordinate may carry
 * `m: 'abyss'` (a vessel, the home, a recent place, a receipt) and a journal hex may read "a:q,r": both are the Abyss's.
 * `sign` (save v12) is the full id of the POI the Crossroads Sign stands on, '' while carried or not bought.
 * `cargo` (save v13) is the cargo runs: `boards` (each port's requests this season) and `runs` (taken);
 * cargo-model.mjs cleanCargo checks it in depth when the runtime reads it (modules here can't import each other).
 * `charted` (save v14) is the hexes a sea chart or a rumour cleared of fog, as base64 bits like
 * `visited`. `tasks` (v14) is the Voyage tasks: `boards` (each port's notices this season), `cur` (the task taken, or
 * null) and `wait` (no Take before this time, after a drop); tasks-model.mjs cleanTasks checks it in depth. `start`
 * (v14) is the start chosen on the first load: '' not asked yet, 'game' or 'random'.
 * `voyage` (save v15, phase 5a) is the timed voyage under way, or null; `ending` the last voyage's
 * end for the page and the offline summary, or null. clock-model.mjs cleanVoyage and cleanEnding check them in depth.
 * `adrift` (save v16, phase 5b part two) is the spell adrift at sea, or null; `adriftEnd` how the last
 * one ended, for the page's note, or null. adrift-model.mjs cleanAdrift and cleanAdriftEnd check them in depth.
 * `neverLoad` (save v28) is the foods marked Never load on the Voyage page: item ids that Load, the planner's stops and
 * the stranding checks leave in the bank (a Shark kept for combat), at most NEVER_LOAD_MAX.
 * `home` (save v29) is the place set as home, { q, r } or null; `recent` the planner's last destinations set off for,
 * newest first. cleanHome and cleanRecent below check them.
 * `receipts` (save v30) is the last RECEIPTS_MAX finished voyages' receipts, newest first: what each cost and earned
 * (cleanReceipt).
 * `slayer` (save v31) is the Slayer task choices: { near, taken }, "Near you" on the Slayer menu and the port
 * contracts taken, checked by slayer-model.mjs cleanSlayer where it is read.
 * `pilotage` (save v32) is the hexes travelled in each sea and land region, { [area]: hexes }, checked by
 * pilotage-model.mjs cleanPilotage where it is read.
 * `couriers` (save v33) is each courier's route and where it is on it, { [folkId]: courier }; the goods it carries stay
 * in its Worker Folks room. Checked by courier-model.mjs cleanCouriers where it is read.
 * `cairns` (save v34, round 5) is what Folks that died on the road left on their hex, oldest first, checked by
 * cairn-model.mjs cleanCairns where it is read.
 * `market` (save v35, round 6) is the market pressure: { p: { "market|kind": { s, at } } }, the share of each market's
 * depth still pressed for a kind at game ms `at`, checked by market-pressure-model.mjs cleanPressure where it is read.
 * `happen` (save v35) is what the player did to the port happenings (shortages filled, blockades lifted, news told),
 * and `maps` (save v35) the treasure maps held and the prizes left guarded; both are checked where they are read.
 * `routes` (save v41) is the Route Book owned, the standing routes saved and the one under way (or null), checked by
 * routes-model.mjs cleanRoutes where it is read.
 */
export function defaultSave() {
  return { v: SAVE_VERSION, landHexes: 0, waterHexes: 0, backfilled: false, boat: null, ship: null, shipChecked: false, stores: { food: 0, fuel: 0 }, kitGiven: false, unlockNotice: [], journal: emptyJournal(), navigator: false, visited: '', visitedBy: {}, sign: '', cargo: { boards: {}, runs: [] }, charted: '', chartedBy: {}, tasks: { boards: {}, cur: null, wait: 0 }, start: '', voyage: null, ending: null, crossing: null, adrift: null, adriftEnd: null, waiting: null, wind: 0, jobs: {}, walks: {}, couriers: {}, outposts: {}, folkTraits: {}, events: {}, gameMs: 0, enc: {}, supply: {}, spoil: {}, neverLoad: [], home: null, recent: [], receipts: [], slayer: { near: false, taken: {} }, pilotage: {}, routeBy: 'cheap', cairns: [], market: { p: {} }, happen: {}, maps: {}, swap: null, replans: 0, story: {}, routes: { owned: false, list: [], run: null }, fleet: [] };
}

/** The guide pages, in the order the journal lists them. Each is written the first time its rule matters. */
export const JOURNAL_GUIDES = ['terrain', 'zone', 'grace', 'trade', 'combat', 'dig', 'compass', 'stranded', 'supply', 'spoil', 'dinghy', 'island', 'longboat', 'brig', 'galleon', 'planning', 'cargo', 'board', 'ports', 'market', 'notices', 'charts', 'rumour', 'stars', 'adrift', 'weather', 'bands', 'outfit', 'albatross', 'relics', 'happenings', 'treasure', 'shipcrew', 'clipper', 'routes'];
/**
 * Kinds of place the journal records. `island`: a named island (ship-model ISLANDS) or the mainland, at the first hex
 * you stood on it; `port`: a port whose harbour board you used (phase 4 wrap-up).
 */
export const JOURNAL_PLACE_KINDS = ['combat', 'trade', 'island', 'port'];
/** What the journal counts at a port you used, in the order its page lists them: `journal.ports[poi][deed]`. */
export const PORT_DEEDS = ['load', 'deliver', 'chart', 'take', 'hand'];
/** Hexes kept per action (found) and misses kept per action (about 20). */
export const JOURNAL_LIMITS = { found: 20, missed: 20 };

/** Voyage levels that each give one free chart (Charting a country). */
export const FREE_CHART_LEVELS = [30, 40, 55, 60]; // the balance pass; was 30, 50, 70, 90
/** The Voyage level from which Navigator's Charts are sold (build .119; plan-model.mjs NAVIGATOR.level must match). */
export const NAVIGATOR_LEVEL = 50; // the balance pass (4.26); was 60
/** Plan a voyage opens at this Voyage level, a milestone (build .133): before it you explore by hand. */
export const PLAN_LEVEL = 15;
/** Unread marks kept at most (build .116): the oldest go first. */
export const JOURNAL_UNREAD_MAX = 300;
/** What an unread mark says: a new entry or page, or one that changed since it was last read. */
export const UNREAD_KINDS = ['new', 'more'];

/**
 * The Old Man's present for finding his golbin (build .143, the user's ask): searching Places for "goblin" the first
 * time opens his letter, with confetti, and pays this once per character (journal.golbin). A longboat's worth of coin
 * and tar, with change.
 */
export const GOLBIN_GIFT = { gp: 50000, items: [{ id: 'voyage:Pitch', quantity: 25 }] };

export function emptyJournal() {
  return { found: {}, missed: {}, places: {}, guides: [], charted: [], freeUsed: 0, unread: {}, golbin: false, ports: {}, opened: false };
}

/**
 * Steps keyed by the version they migrate FROM, applied in order up to SAVE_VERSION. Each step is pure and returns a
 * new record. Empty until the record changes shape (the Worker Folks rule).
 */
export const MIGRATIONS = {
  // 3b: no ship yet; the first load with ships decides whether the character gets a free dinghy
  1: (rec) => ({ ...rec, v: 2, ship: null, shipChecked: false }),
  // 3c: empty stores; the starter kit is still to come
  2: (rec) => ({ ...rec, v: 3, stores: { food: 0, fuel: 0 }, kitGiven: false }),
  // 3d: hull condition; a ship from before it is sound
  3: (rec) => ({ ...rec, v: 4, ship: rec.ship !== null && typeof rec.ship === 'object' ? { ...rec.ship, cond: 100 } : rec.ship }),
  // build .72: the ship's hold, empty
  4: (rec) => ({ ...rec, v: 5, hold: [] }),
  // build .104: nothing waiting to be told
  5: (rec) => ({ ...rec, v: 6, unlockNotice: [] }),
  // phase 4: an empty Captain's Journal
  6: (rec) => ({ ...rec, v: 7, journal: emptyJournal() }),
  // build .116: nothing charted, no free chart used, nothing unread
  7: (rec) => ({ ...rec, v: 8, journal: { ...(rec.journal !== null && typeof rec.journal === 'object' ? rec.journal : {}), charted: [], freeUsed: 0, unread: {} } }),
  // build .119: Navigator's Charts not bought yet
  8: (rec) => ({ ...rec, v: 9, navigator: false }),
  // build .150, two vessels: the small boat and its hold become `boat`; no big ship yet
  9: (rec) => {
    const { hold, ship, ...rest } = rec;
    const boat = ship !== null && typeof ship === 'object' ? { ...ship, hold: Array.isArray(hold) ? hold : [], aboard: false } : null;
    return { ...rest, v: 10, boat, ship: null };
  },
  // the balance pass: visited hexes, filled from the journal's finds, misses and places (no XP for them)
  10: (rec) => ({ ...rec, v: 11, visited: markVisited('', journalHexes(rec.journal)).visited }),
  // the Crossroads Sign: not standing anywhere
  11: (rec) => ({ ...rec, v: 12, sign: '' }),
  // phase 4 cargo runs: no boards seen, no runs taken
  12: (rec) => ({ ...rec, v: 13, cargo: { boards: {}, runs: [] } }),
  // phase 4, the rest: nothing charted, no task; a character from before has long since started (never asked)
  13: (rec) => ({ ...rec, v: 14, charted: '', tasks: { boards: {}, cur: null, wait: 0 }, start: 'game' }),
  // phase 5a, the clock: no voyage under way, none ended
  14: (rec) => ({ ...rec, v: 15, voyage: null, ending: null }),
  // phase 5b part two: not adrift, never was
  15: (rec) => ({ ...rec, v: 16, adrift: null, adriftEnd: null }),
  // phase 5c-2, the wind: no seed yet (weather.mjs rolls one on first use)
  16: (rec) => ({ ...rec, v: 17, wind: 0 }),
  // phase 6c: no Folk keeps a job yet
  17: (rec) => ({ ...rec, v: 18, jobs: {} }),
  // The book's first opening plays once per character: a character from before it has had its journal already.
  18: (rec) => ({ ...rec, v: 19, journal: { ...(rec.journal ?? {}), opened: true } }),
  // phase 6d: no Folk walking alone yet
  19: (rec) => ({ ...rec, v: 20, walks: {} }),
  // phase 6e: no tent pitched yet
  20: (rec) => ({ ...rec, v: 21, outposts: {} }),
  // phase 6f: no Folk has counted a travel trait yet (everyone starts from zero, as in Worker Folks)
  21: (rec) => ({ ...rec, v: 22, folkTraits: {} }),
  // build .378 (events that ask): no stowaway aboard yet
  22: (rec) => ({ ...rec, v: 23, events: {} }),
  // build .421 (the game clock): not started yet; its first reading takes the game's own clock
  23: (rec) => ({ ...rec, v: 24, gameMs: 0 }),
  // build .430 (encounters): no band met yet; the starter deck is given where the record is read
  24: (rec) => ({ ...rec, v: 25, enc: {} }),
  // local supply (4 Nov 2026): no place drawn yet, so every place is full
  25: (rec) => ({ ...rec, v: 26, supply: {} }),
  // Spoilage (4.4b): nothing settled yet, so a 1.3.0 save starts spoiling from its first settle, with no back charge.
  26: (rec) => ({ ...rec, v: 27, spoil: {} }),
  // Food priority: no food marked Never load yet, so Load and the stops take every food as before.
  27: (rec) => ({ ...rec, v: 28, neverLoad: [] }),
  // Home port: no home set and no recent destination yet.
  28: (rec) => ({ ...rec, v: 29, home: null, recent: [] }),
  29: (rec) => ({ ...rec, v: 30, receipts: [] }),
  // Slayer tasks near you: off, no contract taken.
  30: (rec) => ({ ...rec, v: 31, slayer: { near: false, taken: {} } }),
  // Pilotage: nothing travelled yet (the hexes before it don't count).
  31: (rec) => ({ ...rec, v: 32, pilotage: {} }),
  // round 4: no courier on a route yet
  32: (rec) => ({ ...rec, v: 33, couriers: {}, routeBy: 'cheap' }),
  // round 5: no Folk has died on the road yet, so no cairn stands (a debt's start date is set where enc is read)
  33: (rec) => ({ ...rec, v: 34, cairns: [] }),
  // round 6: no market pressed yet, no happening touched, no treasure map held
  34: (rec) => ({ ...rec, v: 35, market: { p: {} }, happen: {}, maps: {} }),
  // round 7: every vessel's fitting slots empty, no fitting being changed
  35: (rec) => ({ ...rec, v: 36, swap: null }),
  // the Abyss map: nothing visited there yet; every coordinate saved before has no map and is the world map's
  36: (rec) => ({ ...rec, v: 37, visitedBy: {} }),
  // the skill tree: never re-planned yet, so the first re-plan costs the base price
  37: (rec) => ({ ...rec, v: 38, replans: 0 }),
  // the storyline: nothing read yet; its own module cleans the record (src/story-model.mjs) and seeds the week from the save
  38: (rec) => ({ ...rec, v: 39, story: {} }),
  // 18 Dec 2026: the clipper may be saved, and a fourth fitting slot; an older build keeps the record whole
  39: (rec) => ({ ...rec, v: 40 }),
  // standing routes: no Route Book, none saved, none under way
  40: (rec) => ({ ...rec, v: 41, routes: { owned: false, list: [], run: null } }),
  // the Folk fleet: no boat built for a Folk yet
  41: (rec) => ({ ...rec, v: 42, fleet: [] }),
};

const count = (n) => (Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0);
const amount = (n) => (Number.isFinite(n) && n >= 0 ? Math.round(n * 1000) / 1000 : 0);
const cleanStores = (st) => ({ food: count(st?.food), fuel: amount(st?.fuel) });
/**
 * The hold: entries with an item id and a positive whole quantity, one per id. Ids the game no longer knows are kept
 * as they are (an expansion switched off): the items come back when it is on again. Packed cargo (save v13) is one entry a sack or crate, `{ id, qty, cargo: run id, c: 'sack' | 'crate' }`, never merged.
 */
function cleanHold(hold) {
  if (!Array.isArray(hold)) return [];
  const out = [];
  for (const e of hold) {
    if (e === null || typeof e !== 'object' || typeof e.id !== 'string' || e.id === '') continue;
    const qty = count(e.qty);
    if (qty <= 0) continue;
    if (typeof e.cargo === 'string' && e.cargo !== '' && (e.c === 'sack' || e.c === 'crate')) { out.push({ id: e.id, qty, cargo: e.cargo, c: e.c }); continue; }
    const same = out.find((x) => x.id === e.id && x.cargo === undefined);
    if (same !== undefined) same.qty += qty; else out.push({ id: e.id, qty });
  }
  return out;
}

/** A saved vessel, or null when it is missing or malformed. `hulls` is the set of hull ids it may have. */
function cleanVessel(v, hulls) {
  if (v === null || typeof v !== 'object') return null;
  if (!hulls.includes(v.hull) || !Number.isInteger(v.q) || !Number.isInteger(v.r)) return null;
  const cond = Number.isFinite(v.cond) ? Math.min(100, Math.max(0, Math.round(v.cond))) : 100;
  const out = { hull: v.hull, q: v.q, r: v.r, ...mapPart(v), cond, hold: cleanHold(v.hold), fit: cleanFitSlots(v.fit, v.hull) };
  // Wear of a part of a point, waiting to make a whole one (ship.mjs setCond).
  if (Number.isFinite(v.worn) && v.worn > 0 && v.worn < 1) out.worn = v.worn;
  // Careening (the flat mechanics): hauled out until `until`; the same rules as ship-model cleanCareen.
  const c = v.careen;
  if (c !== null && typeof c === 'object' && [c.at, c.until, c.from, c.to].every(Number.isFinite) && c.until >= c.at && c.from >= 0 && c.to <= 100 && c.to > c.from) {
    out.careen = { at: Math.round(c.at), until: Math.round(c.until), from: Math.round(c.from), to: Math.round(c.to) };
    // Its steps stretched (the carpenter's locker's patch at sea, marked) or shortened (the skill tree's quicker repairs).
    if (Number.isFinite(c.x) && c.x >= 0.25 && c.x <= 4 && c.x !== 1) out.careen.x = c.x;
    if (c.patch === true) out.careen.patch = true;
  }
  return out;
}
/**
 * Fitting slots by hull (round 7, save v36; fittings-model.mjs SLOTS, kept in step by a test). The save keeps each
 * slot's fitting id or null; which id fits which hull is checked by fittings-model cleanFit where it is read.
 */
export const FIT_SLOTS = { dinghy: 1, longboat: 2, brig: 2, galleon: 3, clipper: 4 };
/** The perk's slot at Voyage 80 (fittings-model PERK_SLOT_LEVEL): the save keeps room for it on every hull. */
export const FIT_PERK_SLOTS = 1;
function cleanFitSlots(fit, hull) {
  const list = Array.isArray(fit) ? fit : [];
  const out = [];
  for (let i = 0; i < (FIT_SLOTS[hull] === undefined ? 0 : FIT_SLOTS[hull] + FIT_PERK_SLOTS); i++) out.push(typeof list[i] === 'string' && /^[a-z]{1,20}$/.test(list[i]) ? list[i] : null);
  return out;
}
/** The boat: aboard only with a big ship to ride on, and then on its hex. */
function cleanBoat(v, ship) {
  const boat = cleanVessel(v, BOAT_IDS);
  if (boat === null) return null;
  const aboard = v.aboard === true && ship !== null;
  if (!aboard) return { ...boat, aboard };
  const { m, ...rest } = boat;
  return { ...rest, q: ship.q, r: ship.r, ...mapPart(ship), aboard };
}

// A hex of the journal: "q,r" on the world map, "a:q,r" on the Abyss (journal-model.mjs hexStr).
const HEX_RE = /^(a:)?-?\d{1,4},-?\d{1,4}$/;
/** `{ m: 'abyss' }` for a coordinate saved on the Abyss, else nothing: a saved coordinate with no `m` is the world map's. */
const mapPart = (h) => (h?.m === 'abyss' ? { m: 'abyss' } : {});
const sameMap = (a, b) => (a?.m === 'abyss') === (b?.m === 'abyss');
const isId = (id) => typeof id === 'string' && id !== '' && id.length <= 128;
/** Unique "q,r" strings, at most `max` (the first ones kept). */
function cleanHexes(list, max) {
  if (!Array.isArray(list)) return [];
  return [...new Set(list.filter((h) => typeof h === 'string' && HEX_RE.test(h)))].slice(0, max);
}
/** action id -> hexes, empty lists dropped. Ids the game no longer knows are kept (an expansion switched off). */
function cleanHexMap(map, max) {
  const out = {};
  if (map === null || typeof map !== 'object' || Array.isArray(map)) return out;
  for (const [id, list] of Object.entries(map)) {
    const hexes = cleanHexes(list, max);
    if (isId(id) && hexes.length > 0) out[id] = hexes;
  }
  return out;
}
/** "a:<action id>", "p:<kind|id>" or "g:<guide id>" -> 'new' | 'more', the newest last, at most JOURNAL_UNREAD_MAX. */
function cleanUnread(map) {
  const out = {};
  if (map === null || typeof map !== 'object' || Array.isArray(map)) return out;
  const ok = Object.entries(map).filter(([key, kind]) => /^[apg]:./.test(key) && UNREAD_KINDS.includes(kind));
  for (const [key, kind] of ok.slice(-JOURNAL_UNREAD_MAX)) out[key] = kind;
  return out;
}
/** `journal.ports`: { [poi]: { [deed]: count } }, only PORT_DEEDS with a count above 0. */
function cleanPorts(map) {
  const out = {};
  if (map === null || typeof map !== 'object' || Array.isArray(map)) return out;
  for (const [poi, deeds] of Object.entries(map)) {
    if (!isId(poi) || deeds === null || typeof deeds !== 'object') continue;
    const kept = {};
    for (const d of PORT_DEEDS) if (count(deeds[d]) > 0) kept[d] = count(deeds[d]);
    if (Object.keys(kept).length > 0) out[poi] = kept;
  }
  return out;
}
/** The journal as saved: anything malformed dropped, never thrown on. */
export function cleanJournal(j) {
  const src = j !== null && typeof j === 'object' ? j : {};
  const places = {};
  if (src.places !== null && typeof src.places === 'object' && !Array.isArray(src.places)) {
    for (const [key, hex] of Object.entries(src.places)) {
      const bar = key.indexOf('|');
      if (bar <= 0 || !JOURNAL_PLACE_KINDS.includes(key.slice(0, bar)) || !isId(key.slice(bar + 1))) continue;
      if (typeof hex === 'string' && HEX_RE.test(hex)) places[key] = hex;
    }
  }
  return {
    found: cleanHexMap(src.found, JOURNAL_LIMITS.found),
    missed: cleanHexMap(src.missed, JOURNAL_LIMITS.missed),
    places,
    // In the order they were written (the Guide index shows them so); unknown ids and repeats dropped.
    guides: (Array.isArray(src.guides) ? src.guides : []).filter((g, i, all) => JOURNAL_GUIDES.includes(g) && all.indexOf(g) === i),
    // Action ids in the order charted; a chart is never undone.
    charted: (Array.isArray(src.charted) ? src.charted : []).filter((id, i, all) => isId(id) && all.indexOf(id) === i),
    freeUsed: Math.min(FREE_CHART_LEVELS.length, count(src.freeUsed)),
    unread: cleanUnread(src.unread),
    // The golbin's purse was given (GOLBIN_GIFT); a save without it never had it.
    golbin: src.golbin === true,
    ports: cleanPorts(src.ports),
    // The cover has been opened once (the first opening's motion); a save without it reads as not yet.
    opened: src.opened === true,
  };
}

/** What `unlockNotice` may hold, in the order the notice names them. */
export const FREE_UNLOCKS = ['cartography', 'voyage'];

/** Hull ids a save may name. Kept here so the model stays free of imports; ship-model.mjs HULLS must match. */
/** The start chosen on the first load (start-model.mjs CHOICES; modules here can't import each other). */
export const START_CHOICES = ['', 'game', 'random'];
export const BOAT_IDS = ['dinghy', 'longboat'];
export const SHIP_IDS = ['brig', 'galleon', 'clipper'];
export const HULL_IDS = [...BOAT_IDS, ...SHIP_IDS];

function clean(rec) {
  const ship = cleanVessel(rec.ship, SHIP_IDS);
  return {
    v: SAVE_VERSION,
    landHexes: count(rec.landHexes),
    waterHexes: count(rec.waterHexes),
    backfilled: rec.backfilled === true,
    boat: cleanBoat(rec.boat, ship),
    ship,
    shipChecked: rec.shipChecked === true,
    stores: cleanStores(rec.stores),
    kitGiven: rec.kitGiven === true,
    unlockNotice: FREE_UNLOCKS.filter((x) => Array.isArray(rec.unlockNotice) && rec.unlockNotice.includes(x)),
    journal: cleanJournal(rec.journal),
    navigator: rec.navigator === true,
    visited: cleanVisited(rec.visited),
    visitedBy: cleanVisitedBy(rec.visitedBy),
    sign: typeof rec.sign === 'string' && /^[\w]+:[\w]+$/.test(rec.sign) ? rec.sign : '',
    cargo: rec.cargo !== null && typeof rec.cargo === 'object' && !Array.isArray(rec.cargo) ? rec.cargo : { boards: {}, runs: [] },
    charted: cleanVisited(rec.charted),
    chartedBy: cleanVisitedBy(rec.chartedBy),
    tasks: rec.tasks !== null && typeof rec.tasks === 'object' && !Array.isArray(rec.tasks) ? rec.tasks : { boards: {}, cur: null, wait: 0 },
    start: START_CHOICES.includes(rec.start) ? rec.start : 'game',
    voyage: plainObject(rec.voyage),
    ending: plainObject(rec.ending),
    // A plan through the portal whose first voyage is under way (planner.mjs); a save without it has none.
    crossing: cleanCrossing(rec.crossing),
    adrift: plainObject(rec.adrift),
    adriftEnd: plainObject(rec.adriftEnd),
    // A voyage waiting out a storm (build .386): { walk, name, chain, loads, until, from }, checked by voyage-clock.mjs
    // where it is read; before, a reload dropped the wait without a word.
    waiting: plainObject(rec.waiting),
    // The wind's seed (weather-model.mjs createWind): 1 to 2^31 - 1, or 0 for none rolled yet.
    wind: Number.isInteger(rec.wind) && rec.wind > 0 && rec.wind < 0x80000000 ? rec.wind : 0,
    jobs: cleanJobs(rec.jobs),
    // Folks walking alone (phase 6d): { folkId: walk }, checked by walk-model.mjs cleanWalks where it is read.
    walks: plainObject(rec.walks) ?? {},
    // Couriers' routes (round 4): { folkId: courier }, checked by courier-model.mjs cleanCouriers where it is read.
    couriers: plainObject(rec.couriers) ?? {},
    // Pitched tents (phase 6e): { "q,r": { food, fuel, at } }, checked by outpost-model.mjs cleanOutposts where it is read.
    outposts: plainObject(rec.outposts) ?? {},
    // Travel traits counted (phase 6f): { folkId: { counts, home } }, checked by folk-traits-model.mjs cleanFolkTraits where it is read.
    folkTraits: plainObject(rec.folkTraits) ?? {},
    // Events that ask (build .378): { stow }, checked by events-model.mjs cleanEvents where it is read.
    events: plainObject(rec.events) ?? {},
    // The game clock (build .421): ms moved one tick at a time, so careening, tents, walks and the weather follow the
    // ticks run (offline, or spent online from a time bank) and stand still while the game is paused. 0: not started.
    gameMs: Number.isFinite(rec.gameMs) && rec.gameMs > 0 ? Math.floor(rec.gameMs) : 0,
    // Encounters (build .430): { deck, battered, calm, cal, fight, away, … }, checked by encounter-rules-model.mjs
    // cleanEnc where it is read.
    enc: plainObject(rec.enc) ?? {},
    story: plainObject(rec.story) ?? {},
    // Local supply (save v26): { "q,r": { f, u, at } }, the share of a day's worth left at each loading hex drawn,
    // checked by supply-model.mjs cleanSupply where it is read. A hex with no entry is full.
    supply: plainObject(rec.supply) ?? {},
    // Spoilage (save v27): { at, cure, debt, tents, away }, checked by spoil-model.mjs cleanSpoil where it is read.
    spoil: plainObject(rec.spoil) ?? {},
    neverLoad: cleanNeverLoad(rec.neverLoad),
    // The planner's route choice (round 4): cheapest, fastest or fewest hexes.
    routeBy: cleanRouteBy(rec.routeBy),
    home: cleanHome(rec.home),
    recent: cleanRecent(rec.recent),
    receipts: cleanReceipts(rec.receipts),
    slayer: plainObject(rec.slayer) ?? { near: false, taken: {} },
    pilotage: plainObject(rec.pilotage) ?? {},
    // Cairns (round 5): checked by cairn-model.mjs cleanCairns where it is read.
    cairns: Array.isArray(rec.cairns) ? rec.cairns : [],
    // Market pressure (round 6): checked by market-pressure-model.mjs cleanPressure where it is read.
    market: plainObject(rec.market) ?? { p: {} },
    // Port happenings and treasure maps (round 6): checked where they are read.
    happen: plainObject(rec.happen) ?? {},
    maps: plainObject(rec.maps) ?? {},
    // A fitting being changed (round 7): checked by fittings-model.mjs cleanSwap where it is read.
    swap: plainObject(rec.swap),
    // Standing routes (save v41): { owned, list, run }, checked by routes-model.mjs cleanRoutes where it is read.
    routes: plainObject(rec.routes) ?? { owned: false, list: [], run: null },
    // Boats built for Folks (save v42): [{ id, kind, cond, worn, q, r, home, crew, name }], checked by fleet-model.mjs
    // cleanFleet where it is read.
    fleet: Array.isArray(rec.fleet) ? rec.fleet : [],
    // Skill tree re-plans paid (the price doubles with each); 0 to 30.
    replans: Number.isInteger(rec.replans) && rec.replans > 0 ? Math.min(rec.replans, 30) : 0,
  };
}
/** Foods a save keeps marked Never load at most: far more than the game (208 with every expansion) and mods have. */
export const NEVER_LOAD_MAX = 1000;
/** The Never load list as saved: item ids, each once, in the order marked; junk dropped. */
export function cleanNeverLoad(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.filter((id, i, all) => typeof id === 'string' && /^[\w]+:[\w]+$/.test(id) && all.indexOf(id) === i).slice(0, NEVER_LOAD_MAX);
}
// ---- home port and recent places (save v29): the planner reads them ----------------------------------------------------------------------
/** Recent destinations the planner keeps, newest first. */
export const RECENT_MAX = 5;
/** Hexes a recent destination keeps: an area's known places, more than the planner prices (it takes the nearest). */
export const RECENT_HEXES = 24;
const ID = /^[\w]+:[\w]+$/;
const PICK = /^(none|go|m:[\w]+:[\w]+)$/;
const hexOk = (h) => h !== null && typeof h === 'object' && Number.isInteger(h.q) && Number.isInteger(h.r) && Math.abs(h.q) < 10000 && Math.abs(h.r) < 10000;

/** The home as saved: { q, r } of the place set as home ({ q, r, m } on the Abyss), or null. */
/** The planner's saved route choice: 'fast' or 'hexes', anything else the cheapest (the game's own way). */
export const cleanRouteBy = (raw) => (raw === 'fast' || raw === 'hexes' ? raw : 'cheap');

export function cleanHome(raw) {
  return hexOk(raw) ? { q: raw.q, r: raw.r, ...mapPart(raw) } : null;
}

/**
 * A planned destination as the recent list keeps it, from a planner target: { name, hexes, arrival?, pick? }, with
 * `arrival` the ids to find its action or area again ({ kind: 'action', skillId, actionId } or { kind: 'area', areaId }).
 * Undefined for a target that can't be kept (no name or no hex) and for the home, which has its own button.
 */
export function recentEntry(target) {
  if (target === null || typeof target !== 'object' || target.home === true) return undefined;
  const e = cleanRecentEntry({
    name: target.name,
    hexes: Array.isArray(target.hexes) ? target.hexes.map((h) => ({ q: h?.q, r: h?.r, ...mapPart(h) })) : [],
    arrival: target.arrival?.kind === 'action' ? { kind: 'action', skillId: target.arrival.skillId, actionId: target.arrival.action?.id }
      : target.arrival?.kind === 'area' ? { kind: 'area', areaId: target.arrival.area?.id } : undefined,
    pick: target.pick,
  });
  return e;
}

/** One recent destination checked, or undefined. Hexes past RECENT_HEXES and a broken arrival or pick are dropped. */
export function cleanRecentEntry(raw) {
  if (raw === null || typeof raw !== 'object' || typeof raw.name !== 'string') return undefined;
  const name = raw.name.trim().slice(0, 120);
  // One map a destination: hexes on another map than its first are dropped (a place is never on both).
  const list = (Array.isArray(raw.hexes) ? raw.hexes : []).filter(hexOk);
  const hexes = list.filter((h) => sameMap(h, list[0])).map((h) => ({ q: h.q, r: h.r, ...mapPart(h) }))
    .filter((h, i, all) => all.findIndex((x) => x.q === h.q && x.r === h.r) === i).slice(0, RECENT_HEXES);
  if (name === '' || hexes.length === 0) return undefined;
  const a = raw.arrival;
  const arrival = a?.kind === 'action' && ID.test(a.skillId ?? '') && ID.test(a.actionId ?? '') ? { kind: 'action', skillId: a.skillId, actionId: a.actionId }
    : a?.kind === 'area' && ID.test(a.areaId ?? '') ? { kind: 'area', areaId: a.areaId } : undefined;
  const out = { name, hexes };
  if (arrival !== undefined) out.arrival = arrival;
  if (typeof raw.pick === 'string' && PICK.test(raw.pick)) out.pick = raw.pick;
  return out;
}

/**
 * A plan through the portal under way: { to (the target, a recent entry), dir 'in' | 'out', began (the voyage to the
 * portal, by its start), home? (the way home), m? 'abyss' (the map it goes to) }, or null.
 */
export function cleanCrossing(raw) {
  const c = plainObject(raw);
  const to = cleanRecentEntry(c?.to);
  if (to === undefined || (c.dir !== 'in' && c.dir !== 'out') || !Number.isFinite(c.began)) return null;
  return { to, dir: c.dir, began: c.began, ...(c.home === true ? { home: true } : {}), ...mapPart(c) };
}
/** Two destinations are one with the same action or area; without either, with the same name or hexes (a saved name changes with the language). */
export const sameRecent = (a, b) => {
  const id = (e) => e.arrival?.actionId ?? e.arrival?.areaId;
  const hexes = (e) => e.hexes.map((h) => `${h.m === 'abyss' ? 'a:' : ''}${h.q},${h.r}`).join(';');
  if (id(a) !== undefined || id(b) !== undefined) return id(a) === id(b);
  return a.name === b.name || hexes(a) === hexes(b);
};

/** The recent list as saved: checked entries, each destination once (the newest kept), at most RECENT_MAX. */
export function cleanRecent(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const x of raw) {
    const e = cleanRecentEntry(x);
    if (e !== undefined && !out.some((o) => sameRecent(o, e))) out.push(e);
    if (out.length === RECENT_MAX) break;
  }
  return out;
}

/** The list with `entry` put first (an older copy of it taken out), at most RECENT_MAX. An unusable entry changes nothing. */
export function addRecent(list, entry) {
  const prev = cleanRecent(list);
  const e = cleanRecentEntry(entry);
  if (e === undefined) return prev;
  return [e, ...prev.filter((x) => !sameRecent(x, e))].slice(0, RECENT_MAX);
}
// ---- receipts (save v30) -----------------------------------------------------------------------------------------
/** Finished voyages a save keeps the receipts of. */
export const RECEIPTS_MAX = 5;
/**
 * A receipt's figures, all 0 or more: what the voyage cost, then what it earned. Costs: `gp` the fares (a hungry hex's
 * surcharge in them), `food` and `fuel` the stores eaten and burned on the way, `rotFood` and `rotFuel` what spoiled
 * under way, `wear` the hulls' condition lost (% points, boat and ship together), `toll` GP paid in encounters. Earned:
 * `xp` Voyage XP, `cx` Cartography XP, `foundFood` and `foundFuel` what the walk foraged, `purse` GP won in
 * encounters, `loot` their items' sale value in GP, `pay` cargo pay collected where the voyage ended, before the next
 * one set off. The clock's running tally (clock-model.mjs TALLY_FIELDS) has the same names.
 */
export const RECEIPT_FIELDS = ['gp', 'food', 'fuel', 'rotFood', 'rotFuel', 'wear', 'toll', 'xp', 'cx', 'foundFood', 'foundFuel', 'purse', 'loot', 'pay', 'saved', 'wearBack', 'kept', 'gunned', 'ap', 'ax'];
export const RECEIPT_HOW = ['arrived', 'stopped', 'refused', 'adrift'];
const figure = (n) => (Number.isFinite(n) && n > 0 ? Math.round(n * 1000) / 1000 : 0);
/**
 * One receipt, or undefined: { name, how (RECEIPT_HOW), hexes, ms (time under way), at (ms it ended), q, r (where it
 * ended: cargo pay there joins it), shut (you have moved on since: no more pay joins it), ...RECEIPT_FIELDS }, and
 * `nameAt` { q, r } (build .703) when `name` is that hex's own name, said again in the player's language when shown.
 */
export function cleanReceipt(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  if (typeof raw.name !== 'string' || !RECEIPT_HOW.includes(raw.how) || !Number.isInteger(raw.hexes) || raw.hexes < 1) return undefined;
  if (!Number.isInteger(raw.q) || !Number.isInteger(raw.r)) return undefined;
  const out = { name: raw.name.slice(0, 200), how: raw.how, hexes: raw.hexes, ms: figure(raw.ms), at: figure(raw.at), q: raw.q, r: raw.r, ...mapPart(raw), shut: raw.shut === true };
  const n = raw.nameAt;
  if (n != null && typeof n === 'object' && Number.isInteger(n.q) && Number.isInteger(n.r)) out.nameAt = { q: n.q, r: n.r, ...mapPart(n) };
  for (const k of RECEIPT_FIELDS) out[k] = figure(raw[k]);
  return out;
}
export function cleanReceipts(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const x of raw) {
    const r = cleanReceipt(x);
    if (r !== undefined) out.push(r);
    if (out.length === RECEIPTS_MAX) break;
  }
  return out;
}
/** The list with `receipt` put first, at most RECEIPTS_MAX. An unusable receipt changes nothing. */
export function addReceipt(list, receipt) {
  const prev = cleanReceipts(list);
  const r = cleanReceipt(receipt);
  return r === undefined ? prev : [r, ...prev].slice(0, RECEIPTS_MAX);
}
/**
 * Cargo pay collected at { q, r }: it joins the newest receipt when that voyage ended there (the list unchanged
 * otherwise). `xp` is the delivery's Voyage XP, `ax` its abyssal XP.
 */
export function payReceipt(list, at, gp, xp = 0, ax = 0) {
  const prev = cleanReceipts(list);
  const r = prev[0];
  if (r === undefined || r.shut || at == null || at.q !== r.q || at.r !== r.r || !sameMap(at, r) || !(figure(gp) > 0 || figure(xp) > 0 || figure(ax) > 0)) return prev;
  return [{ ...r, pay: figure(r.pay + figure(gp)), xp: figure(r.xp + figure(xp)), ax: figure(r.ax + figure(ax)) }, ...prev.slice(1)];
}
/** You moved on (set off again, or travelled without a voyage): the newest receipt takes no more pay. */
export function shutReceipt(list) {
  const prev = cleanReceipts(list);
  return prev.length === 0 || prev[0].shut ? prev : [{ ...prev[0], shut: true }, ...prev.slice(1)];
}
/**
 * `part`'s figures added to the newest receipt: what was settled after its voyage ended (bands met on a voyage sailed
 * while you were away, answered on your return).
 */
export function addToReceipt(list, part) {
  const prev = cleanReceipts(list);
  if (prev.length === 0) return prev;
  const r = { ...prev[0] };
  let changed = false;
  for (const k of RECEIPT_FIELDS) { const n = figure(part?.[k]); if (n > 0) { r[k] = figure(r[k] + n); changed = true; } }
  return changed ? [r, ...prev.slice(1)] : prev;
}
/** GP in and out on a receipt: { spent, earned, net } (the food, fuel, wear and XP are not GP). */
export function receiptGp(r) {
  const spent = figure(r?.gp) + figure(r?.toll);
  const earned = figure(r?.purse) + figure(r?.loot) + figure(r?.pay);
  return { spent, earned, net: Math.round((earned - spent) * 1000) / 1000 };
}

/** Folks the most a save keeps jobs for: Worker Folks never hires more than there are skills to hold. */
export const JOBS_MAX = 64;
/** The jobs Folks keep at their own hex (crew-model.mjs): { folkId: skillId }, junk dropped. */
export function cleanJobs(raw) {
  const out = {};
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [id, skillId] of Object.entries(raw)) {
    if (Object.keys(out).length >= JOBS_MAX) break;
    if (id.length > 0 && id.length <= 64 && typeof skillId === 'string' && /^[\w]+:[\w]+$/.test(skillId)) out[id] = skillId;
  }
  return out;
}
/** An object kept for its own model to check (clock-model.mjs), or null. */
const plainObject = (o) => (o !== null && typeof o === 'object' && !Array.isArray(o) ? o : null);
/** Base64 of at most VISITED_BYTES bytes, or '' (nothing visited). */
function cleanVisited(v) {
  if (typeof v !== 'string' || v.length > Math.ceil(VISITED_BYTES / 3) * 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(v)) return '';
  return fromBytes(toBytes(v));
}
/** The other maps' visited bitmaps: only VISITED_MAPS, each cleaned, an empty one left out. */
function cleanVisitedBy(by) {
  const out = {};
  if (by === null || typeof by !== 'object' || Array.isArray(by)) return out;
  for (const m of VISITED_MAPS) { const v = cleanVisited(by[m]); if (v !== '') out[m] = v; }
  return out;
}

/**
 * Reads a saved JSON string. Never throws: unreadable data gives a fresh record with `corrupt`, a newer version than
 * this build knows gives a fresh record with `future` (the caller keeps the raw string so it is written back as is).
 */
export function loadSave(json) {
  const report = { applied: [], corrupt: false, future: false };
  let raw;
  try { raw = JSON.parse(json); } catch { return { save: defaultSave(), report: { ...report, corrupt: true } }; }
  if (raw === null || typeof raw !== 'object' || !Number.isInteger(raw.v) || raw.v < 1) {
    return { save: defaultSave(), report: { ...report, corrupt: true } };
  }
  if (raw.v > SAVE_VERSION) return { save: defaultSave(), report: { ...report, future: true } };
  let rec = raw;
  while (rec.v < SAVE_VERSION) {
    const step = MIGRATIONS[rec.v];
    if (step === undefined) return { save: defaultSave(), report: { ...report, corrupt: true } };
    report.applied.push(rec.v);
    rec = step(rec);
  }
  return { save: clean(rec), report };
}

export function serializeSave(save) {
  return JSON.stringify(clean(save));
}

/**
 * XP for one move. `steps` are the hexes entered, each `{ water, fastTravel, free, hop, hungry, lit }`. A fast-travel
 * hop sailed between ports (`hop`, phase 3c) counts as that many water hexes; a vanilla hop (ship rules off) gives
 * nothing. Nor do `free` steps (the homeward rule's moves back within the hull's reach) or `hungry`
 * ones (walked on empty stores, 4.4). None of those counts as a hex travelled. A `lit` step (night, 3e) adds STAR_XP.
 */
export function xpForSteps(steps) {
  let land = 0;
  let water = 0;
  let stars = 0;
  for (const s of steps) {
    if (s.hop > 0 && !s.free && !s.hungry) {
      water += s.hop;
      if (s.lit) stars += s.hop * XP_PER_HEX.water;
      continue;
    }
    if (s.fastTravel || s.free || s.hungry) continue;
    if (s.water) water += 1; else land += 1;
    if (s.lit) stars += s.water ? XP_PER_HEX.water : XP_PER_HEX.land;
  }
  return { land, water, xp: land * XP_PER_HEX.land + water * XP_PER_HEX.water + Math.round(stars * STAR_XP) };
}

/**
 * One-time XP for a character that travelled before the Voyage skill existed, from the game's own HexesTravelled
 * stat. The stat does not tell land from water, so every hex counts as land.
 */
export function backfillXP(hexesTravelled) {
  return count(hexesTravelled) * XP_PER_HEX.land;
}

/** What the compass reading includes at a Voyage level. */
export function compassDetail(level) {
  return { steps: level >= COMPASS_LEVELS.steps, name: level >= COMPASS_LEVELS.name, unknown: level >= COMPASS_LEVELS.unknown, time: level >= COMPASS_LEVELS.time };
}

/**
 * The late unlocks' milestones that are not a compass stage or a hull (build .837): matched by level and English name in
 * setup.mjs, named by MOD_VOY_MILESTONE_<key>. `toth`: past 99, so shown only with Throne of the Herald.
 */
export const LATE_MILESTONES = [
  { level: 65, key: 'PERK_CARGO', name: 'Perk: +10% GP from cargo runs and harbour tasks', media: 'assets/crate.webp' },
  { level: 80, key: 'FIT_SLOT', name: 'Fittings: One more slot on every vessel', media: 'assets/fit_galley_stove.webp' },
  { level: 85, key: 'CARD_GAUGE', name: 'Deck: The Weather Gauge card', media: 'assets/compass.webp' },
  { level: 85, key: 'ROUTE_BOOK', name: 'Route Book: Sold at ports', media: 'assets/route_book.webp' },
  { level: 90, key: 'GRIFFIN', name: 'Griffin: Sold in the shop', media: 'assets/land_griffin.webp' },
  { level: 95, key: 'PERK_WEAR', name: 'Perk: −10% hull wear', media: 'assets/hull_condition.webp' },
  { level: 100, key: 'PERK_PACE', name: 'Perk: −5% time per hex on a timed voyage', media: 'assets/icon.webp', toth: true },
  { level: 110, key: 'PERK_PIRATE', name: 'Perk: Bands ask 15% less toll', media: 'assets/trophy_tricorn.webp', toth: true },
  { level: 115, key: 'CARD_RAKE', name: 'Deck: The Raking Fire card', media: 'assets/grapeshot.webp', toth: true },
];

/** Every compass stage, for the skill page and the milestones. */
export const COMPASS_STAGES = [
  { level: 1, text: 'How close and which way' },
  { level: COMPASS_LEVELS.steps, text: 'Also how many hexes away' },
  { level: COMPASS_LEVELS.name, text: 'Also the name of the place' },
  // 18 Dec 2026 (the user: unlocks after 60, "Keep compass stages too"); 110 is Throne of the Herald's.
  { level: COMPASS_LEVELS.unknown, text: 'Also the nearest place you have never been' },
  { level: COMPASS_LEVELS.time, text: 'Also how long the trip there takes', toth: true },
];

/** The next compass stage above `level`, or undefined at the top (`toth` false: the Throne of the Herald stage left out). */
export function nextCompassStage(level, toth = true) {
  return COMPASS_STAGES.find((s) => s.level > level && (toth || s.toth !== true));
}
