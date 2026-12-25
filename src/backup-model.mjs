// Voyage backup codes (the user, 5 Nov 2026: "Export code only"; an automatic copy felt intrusive). The game keeps a
// skill's save only while its mod is loaded: a save made with Voyage off, uninstalled or failing to load throws the
// Voyage block away, and with it Voyage's bank items and shop purchases (the game keeps placeholders for its own items
// only). A backup is the player's own copy of all of it, made and restored by hand from the Voyage page's foot.
//
// Pure: the backup's shape, its checksum, the text code (deflated and base64), its checks on the way back in, and what
// a restore adds. The game side (reading the bank, the popups, saving and reloading) is src/backup.mjs; covered by
// tests/backup-model.test.mjs.

/** The code's first word, so a pasted text is known for what it is. `z` deflated, `j` plain JSON (no CompressionStream). */
export const PREFIX = 'VOYAGE-BACKUP';
export const FORMAT = 1;

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const count = (n) => (Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);

/** FNV-1a, 32 bits, as 8 hex digits: a typo or a cut code, not tampering (the player owns the save anyway). */
export function checksum(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/** Only whole positive counts under `ns:` ids: the bank's items or the shop's purchases of one namespace. */
export function counts(map, ns = 'voyage') {
  const out = {};
  if (!isObj(map)) return out;
  for (const [id, n] of Object.entries(map)) if (id.startsWith(`${ns}:`) && count(n) > 0) out[id] = count(n);
  return out;
}

/**
 * Why a backup can't be made now, or undefined: a voyage under way or Adrift run on the real clock, so a copy of one
 * restored later would arrive at once or drift for nothing. Ashore or in port it is all on the game clock.
 */
export function blockedBy(record) {
  if (!isObj(record)) return 'empty';
  if (record.voyage != null) return 'voyage';
  if (record.adrift != null) return 'adrift';
  return undefined;
}

/**
 * A safety copy made at sea, going back on a map that went on without it. The game keeps your hex in its own save, so
 * you can stand ahead of the copy. The vessel you were in comes to you: on your sea hex, or on land to the last sea hex
 * of the way there, or to `coast(here)` when you left that way. An Adrift spell left behind ends, and the game starts a
 * new one if you still are. A voyage off its route is ended where you stand by its own load check. `isSea({ q, r })`.
 * Returns the same record when you stand where the copy has you.
 */
export function settleAtSea(rec, here, { isSea, coast }) {
  const v = isObj(rec?.voyage) && Array.isArray(rec.voyage.walk) ? rec.voyage : null;
  // A walk entry's own `m` is its step's vessel; the voyage's `m` is the map it is sailed on.
  const onWalk = (h) => (isHex(h) ? { q: h.q, r: h.r, ...mapPart(v) } : h);
  const from = (v === null ? undefined : onWalk(v.walk[v.at])) ?? (isObj(rec?.adrift) ? rec.adrift : undefined);
  if (!isHex(from) || !isHex(here) || sameHex(from, here)) return rec;
  const lastSeaOnWay = () => {
    if (v === null) return undefined;
    let end = -1;
    for (let i = v.at; i < v.walk.length; i++) if (sameHex(onWalk(v.walk[i]), here)) end = i;
    for (let i = end; i >= v.at && end >= 0; i--) if (isSea(onWalk(v.walk[i]))) return onWalk(v.walk[i]);
    return undefined;
  };
  const out = rec.adrift == null ? { ...rec } : { ...rec, adrift: null };
  const target = isSea(here) ? here : lastSeaOnWay() ?? coast(here);
  if (!isHex(target) || sameHex(target, from)) return out;
  const to = { q: target.q, r: target.r, ...mapPart(target) };
  // A vessel moved keeps the map of where it goes, never the map it left.
  const moved = (x, extra = {}) => { const { m: _left, ...rest } = x; return { ...rest, ...to, ...extra }; };
  const ship = isObj(rec.ship) ? rec.ship : null;
  const boat = isObj(rec.boat) ? rec.boat : null;
  if (ship !== null && sameHex(ship, from)) {
    out.ship = moved(ship);
    // Two vessels share a hex only with the boat on the ship's deck.
    if (boat?.aboard === true) out.boat = moved(boat);
    else if (boat !== null && sameHex(boat, to)) out.boat = { ...boat, aboard: true };
  } else if (boat !== null && boat.aboard !== true && sameHex(boat, from)) {
    out.boat = moved(boat, ship !== null && sameHex(ship, to) ? { aboard: true } : {});
  }
  return out;
}

// ---- Worker Folks' side ------------------------------------------------------------------------------------------
// With Worker Folks loaded, Voyage's save and Folks' own hold two halves of one story: Voyage keeps the walks, the kept
// jobs, the tents going up and the travel-trait counts by Folk id; Worker Folks keeps each Folk's hex, its travel
// ('idle', 'with' you, 'walking' alone) and the Voyage traits it learned. A backup takes Folks' half too, so a restore
// puts the Folks back where the restored Voyage expects them. Without Worker Folks there is no half to take (null).

const TRAVEL = ['idle', 'with', 'walking'];
const FOLKS_MAX = 64;
const TRAITS_MAX = 24;
const isHex = (h) => isObj(h) && Number.isInteger(h.q) && Number.isInteger(h.r);
const hexCopy = (h) => (isHex(h) ? { q: h.q, r: h.r, ...mapPart(h) } : null);
// The two maps share coordinates: `m: 'abyss'` on the Abyss, none on the world map (a Folk's place has one from
// Worker Folks API 17).
const mapPart = (h) => (h?.m === 'abyss' ? { m: 'abyss' } : {});
const sameHex = (a, b) => (a === null ? b === null : b !== null && a.q === b.q && a.r === b.r && (a.m === 'abyss') === (b.m === 'abyss'));
/** A Folk's Voyage traits only ('voyage:…'), held and waiting alike, without repeats. */
const voyageTraits = (list) => [...new Set((Array.isArray(list) ? list : []).filter((x) => typeof x === 'string' && x.startsWith('voyage:') && x.length <= 80))].slice(0, TRAITS_MAX);

/** The Folks part of a backup: [{ id, name, place, travel, traits }], junk dropped; null when there was no Worker Folks. */
export function cleanFolks(list) {
  if (!Array.isArray(list)) return null;
  const out = [];
  const seen = new Set();
  for (const f of list) {
    if (out.length >= FOLKS_MAX) break;
    if (!isObj(f) || typeof f.id !== 'string' || f.id === '' || f.id.length > 80 || seen.has(f.id)) continue;
    seen.add(f.id);
    out.push({ id: f.id, name: typeof f.name === 'string' ? f.name.slice(0, 60) : '', place: hexCopy(f.place), travel: TRAVEL.includes(f.travel) ? f.travel : 'idle', traits: voyageTraits(f.traits) });
  }
  return out;
}

/**
 * What a restore does to Worker Folks: `now` the Folks there are now ({ id, name, place, travel, traits }, traits held
 * and waiting), `walks` the restored record's walks ({ folkId: walk }). Matched by id (Worker Folks never reuses one):
 * - `moves` [{ id, name, place, travel }]: a Folk back on its hex and travel. One walking in the backup whose walk the
 *   record doesn't hold stands still instead.
 * - `earn`, `drop` [[id, traitId]]: its Voyage traits as they were (other mods' traits untouched).
 * - `halt` [{ id, name }]: a Folk walking now with no walk in the restored record (hired after the backup, or sent
 *   since): it stops where it stands, or it would wait for a walk that is no longer there.
 * - `gone` [name]: Folks in the backup not hired now; Voyage drops their walks, jobs and tents as it finds them.
 * - `back` how many matched. `none` true when the backup was made without Worker Folks: only `halt` applies.
 */
export function folksPlan(backup, now, walks) {
  const roads = isObj(walks) ? walks : {};
  const list = Array.isArray(now) ? now.filter((f) => isObj(f) && typeof f.id === 'string') : [];
  const plan = { moves: [], earn: [], drop: [], halt: [], gone: [], back: 0, none: !Array.isArray(backup?.folks) };
  const byId = new Map(list.map((f) => [f.id, f]));
  const travelAfter = new Map(list.map((f) => [f.id, f.travel]));
  for (const bf of backup?.folks ?? []) {
    const f = byId.get(bf.id);
    if (f === undefined) { plan.gone.push(bf.name || bf.id); continue; }
    plan.back++;
    const travel = bf.travel === 'walking' && !isObj(roads[bf.id]) ? 'idle' : bf.travel;
    travelAfter.set(f.id, travel);
    if (!sameHex(hexCopy(f.place), bf.place) || f.travel !== travel) plan.moves.push({ id: f.id, name: f.name ?? bf.name, place: bf.place, travel });
    const has = voyageTraits(f.traits);
    for (const x of bf.traits) if (!has.includes(x)) plan.earn.push([f.id, x]);
    for (const x of has) if (!bf.traits.includes(x)) plan.drop.push([f.id, x]);
  }
  for (const f of list) if (travelAfter.get(f.id) === 'walking' && !isObj(roads[f.id])) plan.halt.push({ id: f.id, name: f.name ?? f.id });
  return plan;
}

// ---- all of Worker Folks ---------------------------------------------------------------------------------------
// One backup for both mods (the user, 5 Nov 2026: "one ... button backup all"): with a Worker Folks that makes its own
// backups (its API 8), Voyage's code carries Folks' whole code as it is, versioned by Folks, and a restore hands it back
// to Folks first. An older Voyage reading such a code drops the part and restores the rest.

/** Worker Folks' own backup code's first word. */
export const FOLKS_PREFIX = 'FOLKS-BACKUP';
const WHOLE_MAX = 4 * 1024 * 1024;
/** Folks' whole code when it looks like one (its own checks run when Folks reads it), else null. */
export const cleanWhole = (code) => (typeof code === 'string' && code.length <= WHOLE_MAX && code.startsWith(`${FOLKS_PREFIX}:`) ? code : null);

// ---- the Abyss map ----------------------------------------------------------------------------------------------
// The Abyss is a map of the game's own: Cartography keeps its survey, the places found on it and your hex there in the
// game's save, under this mod's map. A save made without the mod drops that with the rest, so a backup keeps it too.
// Null in a game without Into the Abyss, and in backups made before it was kept.

const ABYSS_HEXES_MAX = 4096;
const ABYSS_POIS_MAX = 512;
const ABYSS_BONUSES_MAX = 256;
const isInt16 = (n) => Number.isInteger(n) && n >= -32768 && n <= 32767;
const isId = (s) => typeof s === 'string' && s !== '' && s.length <= 120;

/**
 * The Abyss part: `hexes` [[q, r, surveyXP]] for each hex with any survey, `pois` [[id, found 0|1, fast travel 0 none
 * | 1 unlocked | 2 locked, survey order (-1 none), discovery moves left]], `bonuses` the map's mastery bonuses awarded
 * (ids), `pos` [q, r] your hex on it or null. Junk and repeats dropped; null when it isn't one.
 */
export function cleanAbyss(a) {
  if (!isObj(a)) return null;
  const hexes = [];
  const seen = new Set();
  for (const h of Array.isArray(a.hexes) ? a.hexes : []) {
    if (hexes.length >= ABYSS_HEXES_MAX) break;
    if (!Array.isArray(h) || !isInt16(h[0]) || !isInt16(h[1]) || !(Number.isFinite(h[2]) && h[2] > 0)) continue;
    const k = `${h[0]},${h[1]}`;
    if (seen.has(k)) continue;
    seen.add(k);
    hexes.push([h[0], h[1], h[2]]);
  }
  const pois = [];
  const ids = new Set();
  for (const p of Array.isArray(a.pois) ? a.pois : []) {
    if (pois.length >= ABYSS_POIS_MAX) break;
    if (!Array.isArray(p) || !isId(p[0]) || ids.has(p[0])) continue;
    ids.add(p[0]);
    const travel = [0, 1, 2].includes(p[2]) ? p[2] : 0;
    pois.push([p[0], p[1] === 1 ? 1 : 0, travel, isInt16(p[3]) && p[3] >= -1 ? p[3] : -1, Number.isInteger(p[4]) && p[4] >= 0 && p[4] <= 255 ? p[4] : 0]);
  }
  const bonuses = [...new Set((Array.isArray(a.bonuses) ? a.bonuses : []).filter(isId))].slice(0, ABYSS_BONUSES_MAX);
  const pos = Array.isArray(a.pos) && isInt16(a.pos[0]) && isInt16(a.pos[1]) ? [a.pos[0], a.pos[1]] : null;
  return { hexes, pois, bonuses, pos };
}

/**
 * What a restore does to the Abyss map, from the backup's part and the map now (both cleanAbyss's shape). Never less
 * than now: survey gained since stays, and a place found since stays found.
 * - `hexes` [[q, r, xp]]: hexes raised to the backup's survey.
 * - `pois` [[id, found, travel, order, moves]]: places whose state changes; found or unlocked in either stays so, the
 *   backup's survey order fills a place that has none now, its moves left come with a place found only in the backup.
 * - `bonuses` [id]: mastery bonuses awarded in the backup and not now.
 * - `pos` [q, r] or null: your hex on the Abyss in the backup, when it differs from the map's now (the game side moves
 *   it only while you are on the other map: where you stand now is the game's, as on the world map).
 * - `surveyed` the backup's surveyed hexes, `found` its places found (for the popups).
 */
export function abyssPlan(saved, now) {
  const plan = { hexes: [], pois: [], bonuses: [], pos: null, surveyed: 0, found: 0 };
  const b = cleanAbyss(saved);
  if (b === null) return plan;
  const n = cleanAbyss(now) ?? { hexes: [], pois: [], bonuses: [], pos: null };
  plan.surveyed = b.hexes.length;
  plan.found = b.pois.filter((p) => p[1] === 1).length;
  const xpNow = new Map(n.hexes.map(([q, r, xp]) => [`${q},${r}`, xp]));
  for (const [q, r, xp] of b.hexes) if (xp > (xpNow.get(`${q},${r}`) ?? 0)) plan.hexes.push([q, r, xp]);
  const poiNow = new Map(n.pois.map((p) => [p[0], p]));
  for (const p of b.pois) {
    const c = poiNow.get(p[0]) ?? [p[0], 0, p[2] === 0 ? 0 : 2, -1, 0];
    const found = c[1] === 1 || p[1] === 1 ? 1 : 0;
    const travel = c[2] === 1 || p[2] === 1 ? 1 : c[2] !== 0 ? c[2] : p[2];
    const order = c[3] === -1 ? p[3] : c[3];
    const moves = c[1] === 0 && p[1] === 1 ? p[4] : c[4];
    const out = [p[0], found, travel, order, moves];
    if (out.some((x, i) => x !== c[i])) plan.pois.push(out);
  }
  const awarded = new Set(n.bonuses);
  plan.bonuses = b.bonuses.filter((id) => !awarded.has(id));
  if (b.pos !== null && (n.pos === null || n.pos[0] !== b.pos[0] || n.pos[1] !== b.pos[1])) plan.pos = b.pos;
  return plan;
}

// ---- the abyssal level and the skill tree ---------------------------------------------------------------------------
// The game keeps both in the skill's own save block, not in Voyage's record, so a backup takes them beside it. Null in
// a game without Into the Abyss, and in a backup made before they were kept: a restore then leaves them as they are.

const NODES_MAX = 128;
const XP_MAX = Number.MAX_SAFE_INTEGER;
const cleanAbyssalXP = (n) => (Number.isFinite(n) && n >= 0 ? Math.min(n, XP_MAX) : null);
/** The bought nodes' ids, junk and repeats dropped; null when the backup has none kept. */
const cleanNodes = (list) => (Array.isArray(list) ? [...new Set(list.filter(isId))].slice(0, NODES_MAX) : null);

/**
 * The tree a restore writes: `saved` the bought nodes' ids, `nodes` the tree's own [{ id, cost, parents: [id] }],
 * `level` the abyssal level it goes back to. A node the tree no longer has is left out, and so is one whose parents
 * are not bought or that the level's points don't cover. Returns { nodes: [id], points }: every point is either spent
 * or free (level - 1 in all), so the game's own load has none to add.
 */
export function treePlan(saved, nodes, level) {
  const want = new Set(cleanNodes(saved) ?? []);
  const all = Math.max(0, Math.floor(level) - 1);
  const out = new Set();
  let spent = 0;
  // A parent may be listed after its child: round again until nothing more opens.
  for (let more = true; more;) {
    more = false;
    for (const n of nodes) {
      if (!want.has(n.id) || out.has(n.id) || spent + count(n.cost) > all || !(n.parents ?? []).every((p) => out.has(p))) continue;
      out.add(n.id);
      spent += count(n.cost);
      more = true;
    }
  }
  return { nodes: [...out], points: all - spent };
}

/**
 * The backup: `record` the Voyage save as its JSON text (so the save's own migrations read it back), `xp` the skill's,
 * `items` and `buys` Voyage's bank items and shop purchases ({ id: count }), `settings` the mod's settings by name,
 * `storage` its characterStorage by key, `folks` Worker Folks' side (cleanFolks; null without it), `whole` all of
 * Worker Folks as its own code (cleanWhole; null without it), `abyss` the Abyss map (cleanAbyss; null without it),
 * `abyssalXP` and `nodes` the skill's abyssal XP and bought tree nodes (null without them), `held` the bank's side of
 * the game's own items in the holds (cleanHeld);
 * `name` and `mode` the character, `mod` and `build` who wrote it, `save` the record's version, `at` when (ms).
 */
export function make({ record, xp, abyssalXP, nodes, items, held, buys, settings, storage, folks, whole, abyss, name, mode, mod, build, save, at }) {
  return {
    f: FORMAT,
    mod: String(mod ?? ''),
    build: String(build ?? ''),
    save: count(save),
    at: count(at),
    name: String(name ?? ''),
    mode: String(mode ?? ''),
    xp: Number.isFinite(xp) && xp > 0 ? xp : 0,
    abyssalXP: cleanAbyssalXP(abyssalXP),
    nodes: cleanNodes(nodes),
    record: String(record ?? ''),
    items: counts(items),
    held: cleanHeld(held),
    buys: counts(buys),
    settings: isObj(settings) ? { ...settings } : {},
    storage: isObj(storage) ? { ...storage } : {},
    folks: cleanFolks(folks),
    whole: cleanWhole(whole),
    abyss: cleanAbyss(abyss),
  };
}

/** The text the code carries: the backup and its checksum. */
export const seal = (backup) => {
  const body = JSON.stringify(backup);
  return JSON.stringify({ body, sum: checksum(body) });
};

/**
 * A sealed text back to a backup: { backup } or { why } ('broken', 'checksum', 'format', 'newer', 'record').
 * `saveVersion` the record version this build reads: a newer one is refused, an older one migrates on restore.
 */
export function open(sealed, saveVersion) {
  let outer;
  try { outer = JSON.parse(sealed); } catch { return { why: 'broken' }; }
  if (!isObj(outer) || typeof outer.body !== 'string' || typeof outer.sum !== 'string') return { why: 'broken' };
  if (checksum(outer.body) !== outer.sum) return { why: 'checksum' };
  let b;
  try { b = JSON.parse(outer.body); } catch { return { why: 'broken' }; }
  if (!isObj(b) || b.f !== FORMAT) return { why: 'format' };
  let rec;
  try { rec = JSON.parse(b.record); } catch { return { why: 'record' }; }
  if (!isObj(rec) || !Number.isInteger(rec.v) || rec.v < 1) return { why: 'record' };
  if (rec.v > saveVersion) return { why: 'newer' };
  return { backup: make(b) };
}

// ---- the holds and the bank -------------------------------------------------------------------------------------------
// A vessel's hold is in Voyage's record, so a restore replaces it, while the bank stays the game's. An item moved from
// one to the other since the backup would then be there twice, or nowhere.

const VESSELS = ['ship', 'boat'];
const HELD_MAX = 200;
/** The loose items in both holds, { id: qty }. Sealed cargo belongs to its run in the record and is never counted. */
export function looseIn(record) {
  const out = {};
  for (const v of VESSELS) {
    for (const e of Array.isArray(record?.[v]?.hold) ? record[v].hold : []) {
      if (isObj(e) && typeof e.id === 'string' && e.cargo === undefined && count(e.qty) > 0) out[e.id] = (out[e.id] ?? 0) + count(e.qty);
    }
  }
  return out;
}
/** The Tent's item: each pitched tent, and each one going up, is one of them out of the bank. */
const TENT = 'voyage:Tent';
/** The fittings in both vessels and in a change under way, and the tents, { item id: n }; `itemOf` a fitting's item id. */
function fitted(record, itemOf) {
  const out = {};
  const tents = isObj(record?.outposts) ? Object.keys(record.outposts).length : 0;
  if (tents > 0) out[TENT] = tents;
  const ids = [...VESSELS.flatMap((v) => (Array.isArray(record?.[v]?.fit) ? record[v].fit : [])), record?.swap?.id, record?.swap?.out];
  for (const f of ids) {
    const id = typeof f === 'string' ? itemOf?.(f) : undefined;
    if (id !== undefined) out[id] = (out[id] ?? 0) + 1;
  }
  return out;
}
/** `held` { id: [in the bank, ever found] } for the game's own items in the holds when the backup was made; junk dropped. */
function cleanHeld(held) {
  const out = {};
  if (!isObj(held)) return out;
  for (const [id, x] of Object.entries(held).slice(0, HELD_MAX)) if (isId(id) && Array.isArray(x)) out[id] = [count(x[0]), count(x[1])];
  return out;
}
/** Whether the game now goes on from the backup `then` (a vessel, and no fewer hexes travelled), rather than having lost it. */
export function goesOn(now, then) {
  const hexes = (r) => count(r?.landHexes) + count(r?.waterHexes);
  // A boat of the Folk fleet is a vessel too: it can be built by one who walked to a port and owns no other.
  return (now?.boat != null || now?.ship != null || (Array.isArray(now?.fleet) && now.fleet.length > 0)) && hexes(now) >= hexes(then);
}
/**
 * Whether the record now is the backup's own, played on, rather than one begun anew after a loss: both carry the same
 * roll seed (the wind's, or the story's while no wind was rolled). Older records with neither can't be told apart.
 */
export function sameGame(now, then) {
  const wind = count(now?.wind);
  if (wind > 0 || count(then?.wind) > 0) return wind === count(then?.wind);
  const story = count(now?.story?.seed);
  return story > 0 && story === count(then?.story?.seed);
}
/** `record` with up to `short` { item id: n } fittings out of its slots and its change under way: they are gone since. */
function withoutFittings(record, short, itemOf) {
  const left = { ...short };
  const spare = (f) => {
    const id = typeof f === 'string' ? itemOf?.(f) : undefined;
    if (id === undefined || !(left[id] > 0)) return f;
    left[id] -= 1;
    return null;
  };
  const out = { ...record };
  for (const v of VESSELS) if (Array.isArray(record[v]?.fit)) out[v] = { ...record[v], fit: record[v].fit.map(spare) };
  if (isObj(out.swap) && (spare(out.swap.id) !== out.swap.id || spare(out.swap.out) !== out.swap.out)) out.swap = null;
  return out;
}
/** `record` with its loose hold items set to `want` { id: qty }: less leaves the holds, more joins the first vessel's. */
function withLoose(record, want) {
  const left = { ...want };
  const out = { ...record };
  for (const v of VESSELS) {
    if (!isObj(record[v])) continue;
    const hold = [];
    for (const e of Array.isArray(record[v].hold) ? record[v].hold : []) {
      if (e.cargo !== undefined) { hold.push(e); continue; }
      const qty = Math.min(count(e.qty), left[e.id] ?? 0);
      if (qty > 0) { hold.push({ id: e.id, qty }); left[e.id] -= qty; }
    }
    out[v] = { ...record[v], hold };
  }
  const first = VESSELS.find((v) => isObj(out[v]));
  if (first !== undefined) for (const [id, qty] of Object.entries(left)) if (qty > 0) {
    const same = out[first].hold.find((e) => e.id === id && e.cargo === undefined);
    if (same !== undefined) same.qty += qty; else out[first].hold.push({ id, qty });
  }
  return out;
}

/**
 * `record` with the harbour business of `now`: the cargo runs with what is packed aboard for them, the notice taken and
 * the boards. While the game goes on, a run or a passenger delivered since the backup has been paid, and one taken since
 * has your goods in its crates. A hold the backup hasn't is made up for by the other one.
 */
function withHarbour(record, now) {
  const out = { ...record };
  for (const k of ['cargo', 'tasks']) if (isObj(now?.[k])) out[k] = now[k];
  const kinds = VESSELS.filter((v) => isObj(record[v]));
  if (kinds.length === 0) return out;
  const sealed = Object.fromEntries(kinds.map((v) => [v, []]));
  for (const v of VESSELS) for (const e of Array.isArray(now?.[v]?.hold) ? now[v].hold : []) if (isObj(e) && e.cargo !== undefined) sealed[kinds.includes(v) ? v : kinds[0]].push(e);
  for (const v of kinds) out[v] = { ...record[v], hold: [...(Array.isArray(record[v].hold) ? record[v].hold : []).filter((e) => e.cargo === undefined), ...sealed[v]] };
  return out;
}

/**
 * `record` with the food and fuel of `now`: your stores with how far they have spoiled, each tent's and each courier's.
 * They were loaded out of the bank, and eaten since or loaded since: while the game goes on, the backup's would come for
 * nothing or lose what you loaded. A tent or a courier the backup alone has comes back empty; what one it hasn't holds
 * joins your stores.
 */
function withProvisions(record, now) {
  const tents = isObj(now?.outposts) ? now.outposts : {};
  const roads = isObj(now?.couriers) ? now.couriers : {};
  const back = { outposts: isObj(record.outposts) ? record.outposts : {}, couriers: isObj(record.couriers) ? record.couriers : {} };
  const sum = { food: count(now?.stores?.food), fuel: Number.isFinite(now?.stores?.fuel) ? now.stores.fuel : 0 };
  const loose = (x) => { sum.food += count(x?.food); sum.fuel += Number.isFinite(x?.fuel) ? x.fuel : 0; };
  for (const [key, o] of Object.entries(tents)) if (!(key in back.outposts)) loose(o);
  for (const [id, c] of Object.entries(roads)) if (!(id in back.couriers)) loose(c?.pack);
  return {
    ...record,
    stores: { ...now?.stores, food: sum.food, fuel: Math.round(sum.fuel * 1000) / 1000 },
    ...(isObj(now?.spoil) ? { spoil: now.spoil } : {}),
    outposts: Object.fromEntries(Object.entries(back.outposts).map(([key, o]) => [key, tents[key] ?? { ...o, food: 0, fuel: 0 }])),
    couriers: Object.fromEntries(Object.entries(back.couriers).map(([id, c]) => [id, isObj(c) ? { ...c, pack: roads[id]?.pack ?? { food: 0, fuel: 0 } } : c])),
  };
}

/** What brings a time on the game clock of `now` over to the restored record's; a backup from before that clock takes `now`'s. */
const clockBack = (record, now) => (count(record?.gameMs) > 0 ? count(record.gameMs) - count(now?.gameMs) : 0);
/** The hulls from the smallest up: a restore never leaves you a smaller one than you have. */
const HULL_RANK = ['dinghy', 'longboat', 'brig', 'galleon', 'clipper'];
/**
 * `record` with the vessels of `now` where they are more: one bought since the backup stays where it lies, its hold and
 * slots empty (restorePlan moves what was in them to the bank), and a hull rebuilt since stays the bigger one. A repair
 * paid for since stays too, done or under way: its time left goes over to the backup's game clock.
 */
function withVessels(record, now) {
  const out = { ...record };
  const back = clockBack(record, now);
  const yard = (v) => (isObj(v.careen) ? { careen: { ...v.careen, at: v.careen.at + back, until: v.careen.until + back } } : {});
  const mends = (v) => Math.max(count(v.cond), isObj(v.careen) ? count(v.careen.to) : 0);
  for (const v of VESSELS) {
    if (!isObj(now?.[v])) continue;
    if (!isObj(record[v])) { out[v] = { ...now[v], ...yard(now[v]), hold: [], fit: [] }; continue; }
    if (HULL_RANK.indexOf(now[v].hull) > HULL_RANK.indexOf(record[v].hull)) out[v] = { ...out[v], hull: now[v].hull };
    if (mends(now[v]) > mends(record[v])) {
      const { careen: _old, ...rest } = out[v];
      out[v] = { ...rest, cond: now[v].cond, ...yard(now[v]) };
    }
  }
  // The Folk fleet: a boat built since the backup stays, beached on its landing with nobody in it. One the backup has
  // too keeps a repair paid for since: under way where the backup has it on its landing, done where it has it out.
  const fleetNow = Array.isArray(now?.fleet) ? now.fleet.filter((b) => isObj(b) && typeof b.id === 'string') : [];
  if (fleetNow.length > 0) {
    const then = Array.isArray(record.fleet) ? record.fleet : [];
    const had = new Set(then.filter(isObj).map((b) => b.id));
    const ashore = (b) => isObj(b.home) && b.q === b.home.q && b.r === b.home.r && !isObj(b.row);
    out.fleet = [
      ...then.map((b) => {
        const n = isObj(b) ? fleetNow.find((x) => x.id === b.id) : undefined;
        if (n === undefined || mends(n) <= mends(b)) return b;
        const { careen: _old, ...rest } = b;
        return ashore(b) ? { ...rest, cond: n.cond, ...yard(n) } : { ...rest, cond: mends(n) };
      }),
      ...fleetNow.filter((b) => !had.has(b.id)).map(({ row: _row, ...b }) => ({ ...b, ...yard(b), ...(isObj(b.home) ? { q: b.home.q, r: b.home.r } : {}), crew: null })),
    ];
  }
  return out;
}

/**
 * `record` with what `now` has paid for or been paid once, which only the record knows of: Navigator's Charts, the Route
 * Book, bought and won cards, charts read, treasure maps, the story's steps and the one-time gifts. While the game goes on,
 * the backup's would take a purchase away, or pay a prize again. A dig under way keeps the time it has left on the
 * backup's game clock.
 */
function withPaid(record, now) {
  const part = (r, k) => (isObj(r?.[k]) ? r[k] : {});
  const [enc, encNow, journal, journalNow] = [part(record, 'enc'), part(now, 'enc'), part(record, 'journal'), part(now, 'journal')];
  const owned = { ...part(enc, 'owned') };
  for (const [id, n] of Object.entries(part(encNow, 'owned'))) owned[id] = Math.max(count(owned[id]), count(n));
  const out = {
    ...record,
    navigator: record.navigator === true || now?.navigator === true,
    kitGiven: record.kitGiven === true || now?.kitGiven === true,
    // Each new plan of the skill tree costs more than the last: the higher count, or the next would be cheap again.
    replans: Math.max(count(record.replans), count(now?.replans)),
    routes: { ...part(record, 'routes'), owned: part(record, 'routes').owned === true || part(now, 'routes').owned === true },
    enc: { ...enc, owned, trophies: { ...part(enc, 'trophies'), ...part(encNow, 'trophies') } },
    journal: { ...journal, golbin: journal.golbin === true || journalNow.golbin === true, freeUsed: Math.max(count(journal.freeUsed), count(journalNow.freeUsed)), charted: journalNow.charted ?? journal.charted },
  };
  for (const k of ['charted', 'chartedBy', 'maps', 'story']) if (now?.[k] !== undefined) out[k] = now[k];
  if (isObj(out.maps?.dig)) {
    const back = clockBack(record, now);
    out.maps = { ...out.maps, dig: { ...out.maps.dig, start: out.maps.dig.start + back, end: out.maps.dig.end + back } };
  }
  if (!(count(record.gameMs) > 0) && count(now?.gameMs) > 0) out.gameMs = now.gameMs;
  return out;
}

// ---- what Folks hold, and the cairns ------------------------------------------------------------------------------------
// A Folk's gear, its room and the tent depots are in Worker Folks' save, a dead Folk's cairn is in Voyage's. Worker Folks
// settles its own side with the bank when it restores itself, but it knows nothing of the holds and the cairns: goods a
// Folk held at the backup and that lie in either now would come back with that Folk and be there twice.

/** Stacks or amounts by id, [{ id, qty | amount }] added into `out`. */
const addUp = (out, list, field) => {
  for (const x of Array.isArray(list) ? list : []) if (isObj(x) && isId(x.id) && count(x[field]) > 0) out[x.id] = (out[x.id] ?? 0) + count(x[field]);
  return out;
};
const cairnsIn = (record) => (Array.isArray(record?.cairns) ? record.cairns.filter((c) => isObj(c) && typeof c.id === 'string') : []);

/**
 * What the crew in Worker Folks' own backup holds: { xp, folks: [id], items, coins, bank }, `bank` how many of those
 * items the bank had then. Null for a record that can't be read.
 */
export function crewIn(body) {
  let root;
  try { root = JSON.parse(body?.record); } catch { return null; }
  if (!isObj(root)) return null;
  const items = {};
  const coins = {};
  const bump = (map, id, n) => { if (isId(id) && count(n) > 0) map[id] = (map[id] ?? 0) + count(n); };
  const stacks = (room, sides) => { for (const side of sides) if (isObj(room?.[side])) for (const [id, e] of Object.entries(room[side])) bump(items, id, e?.qty); };
  const folks = [];
  for (const f of Array.isArray(root.folks) ? root.folks : []) {
    if (!isObj(f) || typeof f.id !== 'string') continue;
    folks.push(f.id);
    if (isObj(f.loadout)) for (const e of Object.values(f.loadout)) if (isObj(e)) bump(items, e.id, Number.isInteger(e.qty) ? e.qty : 1);
    stacks(f.room, ['haul', 'stock', 'town']);
    if (isObj(f.room?.purse)) for (const [id, n] of Object.entries(f.room.purse)) bump(coins, id, n);
  }
  if (isObj(root.reserve)) for (const [id, n] of Object.entries(root.reserve)) bump(coins, id, n);
  if (isObj(root.depots)) for (const d of Object.values(root.depots)) stacks(d?.room, ['haul', 'stock']);
  const bank = {};
  if (isObj(body.bank)) for (const [id, n] of Object.entries(body.bank)) bump(bank, id, n);
  return { xp: Number.isFinite(body.xp) ? body.xp : 0, folks, items, coins, bank };
}

/**
 * What Worker Folks' restore of the crew `then` over the crew `now` (both crewIn) does around it: { folks, made,
 * madeCoins, bank, was }. `folks` the ids that come back; `made` and `madeCoins` { id: n } what they bring that the bank and
 * your purse don't pay for, so it lies in a hold or a cairn now; `bank` { id: ±n } what that restore moves in the bank; `was` { id: n } the bank at the backup.
 * A crew lost with its mod brings its goods back by right: nothing counts as made then. `coinOf(id)` your currency.
 */
export function crewShift(then, now, { bankOf, coinOf }) {
  const out = { folks: then?.folks ?? [], made: {}, madeCoins: {}, bank: {}, was: then?.bank ?? {} };
  if (then == null || now == null) return out;
  const live = now.xp >= then.xp;
  for (const id of new Set([...Object.keys(then.items), ...Object.keys(now.items)])) {
    const bring = (then.items[id] ?? 0) - (now.items[id] ?? 0);
    if (bring < 0) { out.bank[id] = -bring; continue; }
    const have = count(bankOf(id));
    const take = Math.max(0, Math.min(bring, have - (then.bank[id] ?? 0), have));
    if (take > 0) out.bank[id] = -take;
    if (live && bring > take) out.made[id] = bring - take;
  }
  if (live) for (const [id, n] of Object.entries(then.coins)) {
    const bring = n - (now.coins[id] ?? 0);
    const made = bring - Math.min(bring, count(coinOf(id)));
    if (made > 0) out.madeCoins[id] = made;
  }
  return out;
}

/**
 * The cairns a restore leaves standing. With Voyage lost, the backup's; one there now and not in it is `emptied` for you.
 * While the game goes on, the ones there now: one collected since stays collected (`done`), one left since stays, except
 * that of a Folk the restore brings back with what it held (`back`, `folks` the ids that come back).
 */
export function cairnPlan(then, now, { live, folks }) {
  const old = cairnsIn(then);
  const all = cairnsIn(now);
  const had = new Set(old.map((c) => c.id));
  const since = all.filter((c) => !had.has(c.id));
  if (!live) return { cairns: old, done: [], back: [], emptied: since };
  const there = new Set(all.map((c) => c.id));
  const back = since.filter((c) => (folks ?? []).includes(c.folk));
  return { cairns: all.filter((c) => !back.includes(c)), done: old.filter((c) => !there.has(c.id)), back, emptied: [] };
}

/**
 * What a restore does to the bank, the holds and the shop. Nothing is doubled and nothing you have is lost:
 * - Voyage's own items (the bank, the holds and the fittings together) end at the backup's count, or at what there is
 *   now when that is more. While the backup's own game goes on (sameGame) they are only moved, like the game's: what was
 *   read, spent or sold since has been paid for, and a restore brings none of it back.
 * - The game's own items are only moved. While the game goes on from the backup, a hold fills from what the bank and the
 *   holds have now, and what was stowed since goes to the bank. When Voyage was lost (`have.lost`, or the game now
 *   doesn't go on from it) the holds come back in full; only what was taken out of them since goes from the bank, as
 *   far as `held` tells it from what was found since.
 * - Each purchase is at least the backup's count.
 * - While the game goes on, cargo runs, packed cargo and the notice taken stay as they are now (withHarbour), and so do
 *   the food and fuel in your stores, the tents and the couriers' packs (withProvisions). A vessel bought or rebuilt
 *   since stays (withVessels), and so does what was paid for or paid out once (withPaid).
 * - The cairns are cairnPlan's. What one of a Folk that comes back holds goes to the bank and your purse, less what the
 *   Folk brings back with it; so do goods stowed in a hold since that a Folk brings back.
 *
 * `have` { items, buys } Voyage's own now; with the holds: `record` the record now, `after` the backup's (loaded),
 * `lost`, `bankOf(id)`, `foundOf(id)` (ever found), `known(id)` (an item the game has now), `fitItem(fitting)`,
 * `crew` (crewShift, when all of Worker Folks is restored too; its bank moves counted in `items` and `bankOf`).
 * Returns { add: [[id, n]] to the bank, take: [[id, n]] out of it, gone: [[id, n]] in the backup's holds and nowhere
 * now, buys: [[id, count]], coins: [[currency id, n]] to pay out, cairns: { done, back } (cairnPlan), record: `after`
 * with its holds and cairns settled }.
 */
export function restorePlan(backup, have = {}) {
  const live = have.lost !== true && goesOn(have.record, have.after);
  const same = live && sameGame(have.record, have.after);
  const after = live && isObj(have.after) ? withVessels(have.after, have.record) : have.after;
  const now = { items: isObj(have.items) ? have.items : {}, buys: isObj(have.buys) ? have.buys : {} };
  const bankOf = (id) => (id in now.items || have.bankOf === undefined ? count(now.items[id]) : count(have.bankOf(id)));
  const then = looseIn(after);
  const held = looseIn(have.record);
  const fitThen = fitted(after, have.fitItem);
  const fitNow = fitted(have.record, have.fitItem);
  const want = { ...then };
  const cairns = cairnPlan(after, have.record, { live, folks: have.crew?.folks });
  const shut = {};
  const purse = {};
  for (const c of [...cairns.back, ...cairns.emptied]) { addUp(shut, c.items, 'qty'); addUp(purse, c.purse, 'amount'); }
  const add = [];
  const take = [];
  const gone = [];
  const noFit = {};
  for (const id of new Set([...Object.keys(backup.items), ...Object.keys(then), ...Object.keys(held), ...Object.keys(fitThen), ...Object.keys(fitNow), ...Object.keys(shut)])) {
    const inThen = then[id] ?? 0;
    const inNow = held[id] ?? 0;
    // An item of an expansion that is off can't be in the bank: it stays in a hold until it is on again.
    if (have.known?.(id) === false) { if (inNow > inThen) want[id] = inNow; continue; }
    const bank = bankOf(id);
    // What a Folk brings back is no longer in its cairn, nor in the hold as far as the bank and the holds gained it.
    const inCairns = shut[id] ?? 0;
    const made = live ? count(have.crew?.made?.[id]) : 0;
    const fromCairns = Math.min(inCairns, made);
    const gained = count(bank + inNow - count(have.crew?.was?.[id]) - inThen);
    const all = bank + inNow + inCairns - fromCairns - Math.min(inNow, made - fromCairns, gained);
    let to;
    if (same && id.startsWith('voyage:')) {
      // The tents stay pitched as the backup has them; a fitting or hold goods sold or used up since don't come back.
      const total = all + (fitNow[id] ?? 0);
      const fit = id === TENT ? fitThen[id] ?? 0 : Math.min(fitThen[id] ?? 0, total);
      if (fit < (fitThen[id] ?? 0)) noFit[id] = fitThen[id] - fit;
      want[id] = Math.max(0, Math.min(inThen, total - fit));
      if (want[id] + fit < inThen + (fitThen[id] ?? 0)) gone.push([id, inThen + (fitThen[id] ?? 0) - want[id] - fit]);
      to = Math.max(0, total - fit - want[id]);
    } else if (id.startsWith('voyage:')) {
      to = Math.max(all + (fitNow[id] ?? 0), count(backup.items[id]) + inThen + (fitThen[id] ?? 0)) - inThen - (fitThen[id] ?? 0);
    } else if (live) {
      want[id] = Math.min(inThen, all);
      if (want[id] < inThen) gone.push([id, inThen - want[id]]);
      to = all - want[id];
    } else {
      const [wasBank, wasFound] = backup.held?.[id] ?? [Infinity, 0];
      const since = Math.max(0, count(have.foundOf?.(id)) - wasFound);
      to = all - Math.min(inThen, Math.max(0, all - wasBank - since));
    }
    if (to > bank) add.push([id, to - bank]);
    else if (to < bank) take.push([id, bank - to]);
  }
  const buys = [];
  for (const [id, n] of Object.entries(backup.buys)) if (n > count(now.buys[id])) buys.push([id, n]);
  const coins = Object.entries(purse).map(([id, n]) => [id, n - Math.min(n, count(have.crew?.madeCoins?.[id]))]).filter(([, n]) => n > 0);
  const settled = isObj(after) ? { ...withoutFittings(withLoose(after, want), noFit, have.fitItem), cairns: cairns.cairns } : after;
  const record = live && isObj(settled) ? withPaid(withProvisions(withHarbour(settled, have.record), have.record), have.record) : settled;
  return { add, take, gone, buys, coins, cairns: { done: cairns.done, back: cairns.back }, record };
}

// ---- the text code ----------------------------------------------------------------------------------------------
const toB64 = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const fromB64 = (b64) => {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
};
/** The longest code read, and the most it may unpack to: real ones are far smaller, and a crafted one stops here. */
export const MAX_CODE = 16 * 1024 * 1024;
export const MAX_UNPACKED = 64 * 1024 * 1024;
const pipe = async (bytes, stream, cap = Infinity) => {
  const w = stream.writable.getWriter();
  // A cut code rejects these too; the read below reports it, so they are only quieted here.
  w.write(bytes).catch(() => {});
  w.close().catch(() => {});
  const reader = stream.readable.getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > cap) { reader.cancel().catch(() => {}); throw new Error('too large'); }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};
const canZip = () => typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';

/** A backup as its code: "VOYAGE-BACKUP:z:<base64>", plain JSON in base64 where the browser can't deflate. */
export async function encode(backup) {
  const bytes = new TextEncoder().encode(seal(backup));
  if (canZip()) return `${PREFIX}:z:${toB64(await pipe(bytes, new CompressionStream('deflate-raw')))}`;
  return `${PREFIX}:j:${toB64(bytes)}`;
}

/**
 * A pasted or loaded code back to { backup } or { why }: 'empty', 'notCode' (not a Voyage backup), 'folks' (Worker
 * Folks' own code: restored on its Hiring page), 'cantUnzip' (a deflated code where the browser can't inflate), or
 * open()'s reasons. Spaces and line breaks in it are ignored.
 */
export async function decode(text, saveVersion) {
  if (String(text ?? '').length > MAX_CODE) return { why: 'broken' };
  const s = String(text ?? '').replace(/\s+/g, '');
  if (s === '') return { why: 'empty' };
  if (s.startsWith(`${FOLKS_PREFIX}:`)) return { why: 'folks' };
  const m = /^VOYAGE-BACKUP:([zj]):([A-Za-z0-9+/=]+)$/.exec(s);
  if (m === null) return { why: 'notCode' };
  const r = await unpack(m[1], m[2]);
  return r.why === undefined ? open(r.sealed, saveVersion) : r;
}
/** A code's payload back to its sealed text: { sealed } or { why }. */
async function unpack(kind, b64) {
  let bytes;
  try { bytes = fromB64(b64); } catch { return { why: 'broken' }; }
  if (kind === 'z') {
    if (!canZip()) return { why: 'cantUnzip' };
    try { bytes = await pipe(bytes, new DecompressionStream('deflate-raw'), MAX_UNPACKED); } catch { return { why: 'broken' }; }
  }
  try { return { sealed: new TextDecoder('utf-8', { fatal: true }).decode(bytes) }; } catch { return { why: 'broken' }; }
}
/** The crew in Worker Folks' whole code (crewIn), only read to count its goods; null when it can't be. */
export async function readCrew(code) {
  const m = /^FOLKS-BACKUP:([zj]):([A-Za-z0-9+/=]+)$/.exec(cleanWhole(code) ?? '');
  if (m === null) return null;
  const r = await unpack(m[1], m[2]);
  try { return r.why === undefined ? crewIn(JSON.parse(JSON.parse(r.sealed).body)) : null; } catch { return null; }
}

/** Whether a loaded file starts like a backup code, Voyage's or Worker Folks' (`decode` then says which). */
export const looksLikeCode = (text) => {
  const s = String(text ?? '').trimStart();
  return s.startsWith(`${PREFIX}:`) || s.startsWith(`${FOLKS_PREFIX}:`);
};

/**
 * The locale a date is written in: the game's language, in the browser's own form of it where that is the same language
 * (en-GB, de-AT), so a German game in an English browser never says "Dec 22, 5:18 PM".
 */
export const dateLocale = (lang, own = '') => (own.split('-')[0] === lang ? own : lang);

/** The download's name: voyage-backup-<character>-<yyyy-mm-dd>.txt, the name cut to safe letters. */
export function fileName(name, at) {
  const slug = String(name ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'character';
  const d = new Date(count(at));
  const pad = (n) => String(n).padStart(2, '0');
  return `voyage-backup-${slug}-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.txt`;
}
