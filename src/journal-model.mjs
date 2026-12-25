// The Captain's Journal's pure side: recording finds, misses, places and guide pages into the save's
// `journal` record (shape and cleaning in voyage-model.mjs), and the search. No game objects; covered by Node tests.
// Hexes are "q,r" strings in the game's axial coordinates, as WorldMap.getHex(new HexCoords(q, r)) takes them; a hex of
// the Abyss map is "a:q,r", since its numbers are a world-map hex's too.

/**
 * The "How it works" chapters, in book order. Most render the Voyage page's "?" texts (voyage-page.mjs helpSections);
 * 'crafts' is the rule table; the ones in JOURNAL_WRITTEN are written for the book alone (the user, 16 Oct 2026:
 * "write it all down": reading the map, tricks, settings, removing the mod, Adventure's first coins). 'lands' (build
 * .113) adds two live ledgers from the rule table: what each kind of land and each feature lets a craft do.
 * 'road' (build .170, the user's ask) is the land upgrades and the Crossroads Sign (4.27, 4.28), with live ledgers.
 * 'clock' (build .219) is timed travel (phase 5a, 4.5); 'weather' (phase 5c-1, 4.24) the seasons, the bands and the ice.
 * 'encounters' (version 1.1.0, 4.33) is the bands met on road and sea and their card game, with live ledgers. Cargo, markets, notices and planning were chapters here until
 * build .231; they are Guide pages now (JOURNAL_GUIDE_SECTIONS), written at their first moment.
 */
export const JOURNAL_CHAPTERS = ['foreword', 'crafts', 'map', 'lands', 'stores', 'ship', 'hold', 'crew', 'travels', 'clock', 'weather', 'road', 'encounters', 'world', 'abyss', 'compass', 'tricks', 'settings', 'leaving', 'adventure', 'lighthouse'];
/**
 * The chapters a reader is shown (build .791): 'adventure' only in Adventure mode, 'crew' only with Worker Folks and
 * the page's help, 'encounters' only with bands on, 'abyss' only with Into the Abyss (the user, 16 Dec 2026: "only who
 * has ItA expansion see those, who don't - don't"). The rest are always there.
 */
export function shownChapters({ adventure = false, folks = false, help = false, encounters = false, ita = false } = {}) {
  return JOURNAL_CHAPTERS.filter((c) => (c === 'adventure' ? adventure
    : c === 'crew' ? folks && help
    : c === 'encounters' ? encounters
    : c === 'abyss' ? ita
    : c === 'crafts' || JOURNAL_WRITTEN[c] !== undefined || help));
}
/**
 * The Old Man's Crew pages (build .116, the user's ask): a guide to Worker Folks: Hiring in the captain's voice, shown
 * as their own tab only while that mod is loaded. Written chapters like the ones below (MOD_VOY_JOURNAL_CH_CREW_*).
 */
export const JOURNAL_CREW = ['crew_hire', 'crew_ranks', 'crew_pay', 'crew_couriers', 'crew_fleet', 'crew_tips'];
/**
 * The first spread of How it works (build .179): the Old Man's chart and the
 * Manifest face each other before the foreword, so chapter spreads start at 1. Chapters keep their folios (i, ii, ...
 * from their place in the list); only the spread they sit on moves.
 */
export const FIRST_SPREADS = 1;
/** A folio in small roman numerals (the list stopped at xvi until build .220, so chapters 17 on read "17"). */
export function roman(n) {
  if (!Number.isInteger(n) || n < 1 || n > 3999) return `${n}`;
  let out = '';
  for (const [v, s] of [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]) {
    while (n >= v) { out += s; n -= v; }
  }
  return out;
}
/** The How it works spread a chapter (index in the shown list) sits on, and how many spreads `count` chapters take. */
export const chapterSpread = (i) => FIRST_SPREADS + Math.floor(i / 2);
export const howSpreads = (count) => FIRST_SPREADS + Math.ceil(count / 2);
/**
 * The book-only chapters: their sections, each a heading and lines in en.json
 * (MOD_VOY_JOURNAL_CH_<CHAPTER>_<SECTION>_HEAD / _BODY, lines split on "\n"). `points`: the lines are a list.
 * `warn`: sections drawn with the amber edge. 'adventure' adds the live first-fight table (compass.mjs firstSteps).
 */
export const JOURNAL_WRITTEN = {
  // The lore (build .116): whose book this was, and the last page with the lighthouse.
  foreword: { sections: ['WHO', 'BOOK', 'YOU'] },
  lighthouse: { sections: ['LAST', 'LIGHT'] },
  crew_hire: { sections: ['START', 'WORKER', 'PORT'] },
  crew_ranks: { sections: ['TIERS', 'LICENCES', 'PROMOTE'] },
  crew_pay: { sections: ['WAGES', 'GRACE', 'STRIKE', 'DISMISS', 'EASIER'], warn: ['STRIKE'] },
  // Couriers (round 4): the job, its route, packets, road food, what Supply Contracts add, and when it stops.
  crew_couriers: { sections: ['JOB', 'ROUTE', 'PACKETS', 'FOOD', 'CONTRACTS', 'COMMISSIONS', 'STOPS'], warn: ['STOPS'] },
  // Boats for Folks: the fishing boat and the tender, putting out, wear and weather, and when a boat comes in.
  crew_fleet: { sections: ['BOATS', 'OUT', 'WEAR', 'TENDER', 'ENDS'] },
  crew_tips: { sections: ['OWN'], points: true },
  map: { sections: ['TINT', 'PANEL', 'FOLDED', 'PLACES', 'KEYS', 'MARKS'] },
  lands: { sections: ['KINDS', 'FEATURES'] },
  tricks: { sections: ['STORES', 'BOAT', 'TRADE', 'NIGHT', 'WAY', 'PAGE'], points: true },
  settings: { sections: ['EASIER', 'KEYS', 'WHY'] },
  leaving: { sections: ['WHAT', 'KEEP', 'SAFETY', 'HOW'], warn: ['WHAT'] },
  adventure: { sections: ['FIRST', 'NEXT'] },
  road: { sections: ['MOUNTS', 'SIGN'] },
  // The ship's clock (phase 5a, build .219).
  clock: { sections: ['PACE', 'WAY', 'LAND', 'ASK', 'FOG', 'AWAY', 'OFF'] },
  // The weather (phase 5c-1).
  weather: { sections: ['SEASON', 'BANDS', 'HARVEST', 'ICE', 'WIND', 'STORMS', 'RARE', 'OFF'] },
  // Bands and their card game (4.33, version 1.1.0): the tiers, the combos and the bands as live ledgers (journal.mjs).
  encounters: { sections: ['MEET', 'ANSWER', 'PRACTICE', 'ROUND', 'SUITS', 'STAKES', 'RAIDS', 'DECK', 'AWAY', 'FOLKS', 'MOMENTS', 'CAIRNS', 'BANDS', 'RIVAL'] },
  // The world moves (round 6): markets that tire of one good, shortages, festivals, blockades, the news, treasure maps.
  world: { sections: ['PRESSURE', 'SHORTAGES', 'FESTIVALS', 'BLOCKADES', 'NEWS', 'MAPS'] },
  // The Abyss (build .791), shown only with Into the Abyss: the portal, the map, paying, harbours, the portage, the
  // skies and the work that crosses, with live ledgers (journal.mjs).
  abyss: { sections: ['PORTAL', 'MAP', 'PAY', 'HARBOURS', 'PORTAGE', 'SKIES', 'WORK'] },
};

/**
 * Guide pages that carry a whole account under their lesson (build .231, the user: "Move not yet written entries to
 * the Guides? We have all the pages with triggers there", then "partial merge and new guide pages"). Each section is
 * the old chapter's, MOD_VOY_JOURNAL_CH_<from>_<SECTION>_HEAD / _BODY, so the text did not move. Each page is written
 * when its account is first needed: cargo and board with the first harbour board opened (board also with a notice
 * taken or a chart read, for older saves), market by the first market, rumour with the first rumour, planning at the
 * planner's level. `points: false`: the page has no lesson points of its own.
 */
export const JOURNAL_GUIDE_SECTIONS = {
  cargo: { from: 'CARGO', sections: ['BOARD', 'TRADE', 'LOAD', 'DELIVER', 'DROP'] },
  board: { from: 'NOTICES', sections: ['TASKS', 'ONE', 'CHARTS'], points: false },
  market: { from: 'MARKETS', sections: ['PRICES', 'LEARN'] },
  rumour: { from: 'NOTICES', sections: ['RUMOURS'] },
  planning: { from: 'PLANNING', sections: ['WHERE', 'PREFER', 'STOPS', 'CHARTS'], points: false },
  routes: { from: 'ROUTES', sections: ['BOOK', 'SET', 'RUN', 'HELD', 'NEVER'], points: false },
};

/**
 * The "Did you know?" slips (build .127, the user's ask): a real-world sea fact the captain is reminded of by something
 * he saw, one per chapter, drawn before the chapter's note (MOD_VOY_JOURNAL_ASIDE_<KEY>_HEAD / _BODY). Build .423 (the
 * user: pages that read as plain text) adds the map's, the compass's and the weather's.
 */
export const JOURNAL_ASIDES = { stores: 'LIMES', travels: 'KNOTS', tricks: 'MILKY', map: 'DRAGONS', compass: 'FISH', weather: 'BEAUFORT' };

/**
 * The chapters that end with a note (MOD_VOY_JOURNAL_CH_<CHAPTER>_NOTE). Build .137, the user's pick: the author's notes
 * ("A note from the one who named the land") only where they say something, plus the captain's own (stores, ship,
 * hold); the other pages end on their text.
 */
export const JOURNAL_NOTES = ['foreword', 'lands', 'stores', 'ship', 'hold', 'travels', 'compass', 'settings', 'lighthouse', 'crew_pay'];

/** The book's bookmark tabs, in order (src/journal.mjs). */
export const JOURNAL_TABS = ['how', 'story', 'resources', 'places', 'guide', 'crew'];

/**
 * Worker Folks: Hiring's numbers for the crew pages, as of its versions 1.1.0 to 1.3.0 (its src/pricing.mjs, wages.mjs,
 * shop-data.mjs; Standard difficulty). Since its build .147 its API's rules() reports the rate, wage and first hire
 * of each rank, and the journal reads those (journal.mjs crewTiers); these stay as the numbers for an older Worker
 * Folks. Rank names and the tips are read live from its language keys (MOD_WF_ROLE_<tier>, MOD_WF_TIP_<n>).
 */
export const CREW_SKILL_ID = 'worker_folks:Hiring';
export const CREW_TIERS = [
  { tier: 'Newbie', rate: 60, wage: 75e3, hire: 5e5 },
  { tier: 'Junior', rate: 80, wage: 3e5, hire: 2.5e6 },
  { tier: 'Middle', rate: 100, wage: 1e6, hire: 1e7 },
  { tier: 'Senior', rate: 120, wage: 3e6, hire: 4e7 },
  { tier: 'Expert', rate: 140, wage: 8e6, hire: 1.2e8 },
];
export const CREW_LICENCES = [
  { tier: 'Newbie', level: 0, gp: 2.5e6, dungeon: 'melvorD:Frozen_Cove' },
  { tier: 'Junior', level: 20, gp: 2.5e7, dungeon: 'melvorD:Volcanic_Cave' },
  { tier: 'Middle', level: 40, gp: 1e8, dungeon: 'melvorF:Air_God_Dungeon' },
  { tier: 'Senior', level: 60, gp: 4e8, dungeon: 'melvorF:Fire_God_Dungeon' },
  { tier: 'Expert', level: 80, gp: 1e9, dungeon: 'melvorF:Into_the_Mist' },
];
/** Worker Folks' own tips, MOD_WF_TIP_<n>_HEAD / MOD_WF_TIP_<n>, n from 1; the crew page lists the ones it finds. */
export const CREW_TIPS = 20;
/**
 * Those tips as { head, body }, `text(key)` its text or undefined. A tip's `${name}` takes `vars[name]`; a tip with one
 * that nobody fills is left out, and so is one ending in a colon (it leads into a table only Worker Folks draws).
 */
export const folksTips = (text, vars = {}) => {
  const tips = [];
  for (let n = 1; n <= CREW_TIPS; n++) {
    const raw = text(`MOD_WF_TIP_${n}`);
    if (raw === undefined) continue;
    const body = raw.replace(/\$\{(\w+)\}/g, (all, name) => `${vars[name] ?? all}`);
    if (/[:：]\s*$/.test(body) || body.includes('${')) continue;
    tips.push({ head: text(`MOD_WF_TIP_${n}_HEAD`) ?? '', body });
  }
  return tips;
};

/**
 * Crosslinks in the book's own texts (build .113, the user's ask): `[[ch:stores|Victuals and fuel]]` opens a chapter,
 * `[[guide:zone|...]]` a guide page, `[[tab:places|Places]]` a tab. Only MOD_VOY_JOURNAL_ texts may carry them (other
 * screens would show the brackets); tests/lang-keys.test.mjs checks every target.
 */
export const LINK_KINDS = ['ch', 'guide', 'tab'];
const LINK_RE = /\[\[([a-z]+):([a-z_]+)\|([^\]|]+)\]\]/g;
/** Text split into plain pieces `{ text }` and links `{ kind, id, text }`, in order. */
export function splitLinks(text) {
  const s = String(text);
  const out = [];
  let last = 0;
  for (const m of s.matchAll(LINK_RE)) {
    if (m.index > last) out.push({ text: s.slice(last, m.index) });
    out.push({ kind: m[1], id: m[2], text: m[3] });
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push({ text: s.slice(last) });
  return out;
}
/** True when a link's target exists in the book. `guides` is the list of guide page ids (voyage-model.mjs). */
export function linkTargetExists(kind, id, guides) {
  if (kind === 'ch') return JOURNAL_CHAPTERS.includes(id);
  if (kind === 'guide') return guides.includes(id);
  if (kind === 'tab') return JOURNAL_TABS.includes(id);
  return false;
}

/**
 * A book line that begins with `{folks}` (after a list's "- ", if any) is about Worker Folks: kept, without the mark, only while Folks are on, so a
 * player without that mod never reads of Folks (nor follows a link to the hidden "Folks aboard").
 * A line that begins with `{wf:<name>}` tells of a Worker Folks feature its API reports (`has[name]` true): an older
 * Worker Folks without it never shows the line (build .423).
 */
const FOLKS_LINE = /^(\s*(?:[-*>] )?)\{(folks|wf:[a-z]+)\}\s*/;
export const folksLines = (lines, on, has = {}) => lines.flatMap((l) => {
  const m = FOLKS_LINE.exec(l);
  if (m === null) return [l];
  const keep = on && (m[2] === 'folks' || has[m[2].slice(3)] === true);
  return keep ? [m[1] + l.slice(m[0].length)] : [];
});
/**
 * A book line that begins with `{ita}` (after a list's "- ", if any) is about the Abyss: kept, without the mark, only
 * with Into the Abyss, so a player without the expansion never reads of it. Run before folksLines, so a line may carry
 * both marks ("- {ita} {folks} ...") and needs both.
 */
const ITA_LINE = /^(\s*(?:[-*>] )?)\{ita\}\s*/;
export const itaLines = (lines, on) => lines.flatMap((l) => {
  const m = ITA_LINE.exec(l);
  if (m === null) return [l];
  return on ? [m[1] + l.slice(m[0].length)] : [];
});

/**
 * A list point's short lead-in in bold ("<li>A win: …" → "<li><b>A win</b>: …"): up to 3 words before ':', or, in
 * Chinese, up to 6 characters before the full-width '：' with no comma or stop among them ("胜利：", "迷路的旅人："). A
 * longer lead is a sentence, not a label, and stays plain.
 */
export const LEAD_WORDS = 3;
export const LEAD_CJK = 6;
export const boldLeads = (html) => html.replace(/<li>([^<:：]{1,30})([:：])/g, (m, lead, colon) => {
  const s = lead.trim();
  const short = colon === '：' ? s.length > 0 && s.length <= LEAD_CJK && !/[\s，、。；$]/.test(s) : s.split(/\s+/).length <= LEAD_WORDS;
  return short ? `<li><b>${lead}</b>${colon}` : m;
});

/** A hex as the journal keeps it: "q,r" on the world map (`m` undefined), "a:q,r" on the Abyss (`m` 'abyss'). */
export const hexStr = (q, r, m) => (m === 'abyss' ? `a:${q},${r}` : `${q},${r}`);
/** { q, r } of a world-map hex, { q, r, m: 'abyss' } of an Abyss one, undefined for junk. */
export function parseHex(s) {
  const str = String(s);
  const abyss = str.startsWith('a:');
  const [q, r] = (abyss ? str.slice(2) : str).split(',').map(Number);
  if (!Number.isInteger(q) || !Number.isInteger(r)) return undefined;
  return abyss ? { q, r, m: 'abyss' } : { q, r };
}
/** The map of a hex or saved coordinate: 'abyss' or undefined (the world map). */
const mapOf = (h) => (h?.m === 'abyss' ? 'abyss' : undefined);
/** Hex distance on one map; Infinity between the two maps (no way across but the portal). */
export const hexDistance = (a, b) => (mapOf(a) !== mapOf(b) ? Infinity : (Math.abs(a.q - b.q) + Math.abs(a.r - b.r) + Math.abs(a.q + a.r - b.q - b.r)) / 2);

/**
 * Notes that `actionId` worked on (q, r). Returns 'new' for the action's first hex, 'more' for another one, undefined
 * when the hex was already there. Past `limit` hexes the ones nearest to `start` stay, so a long run
 * of finds far away never pushes out the places near home; a hex too far out to be kept is no news (undefined). A found
 * hex is no longer a miss.
 */
export function addFound(journal, actionId, q, r, start, limit, m) {
  const key = hexStr(q, r, m);
  const list = journal.found[actionId] ?? [];
  if (list.includes(key)) return undefined;
  const first = list.length === 0;
  list.push(key);
  if (list.length > limit) {
    // The start is a world-map hex: an Abyss entry keeps the ones nearest the hex just found instead.
    const from = start !== undefined && mapOf(start) === m ? start : (m === 'abyss' ? { q, r, m } : { q, r });
    const d = (h) => hexDistance(parseHex(h), from);
    list.sort((a, b) => (d(a) === d(b) ? 0 : d(a) - d(b)));
    list.length = limit;
  }
  journal.found[actionId] = list;
  const kept = list.includes(key);
  const missed = journal.missed[actionId];
  if (missed !== undefined) {
    const i = missed.indexOf(key);
    if (i >= 0) missed.splice(i, 1);
    if (missed.length === 0) delete journal.missed[actionId];
  }
  return first ? 'new' : kept ? 'more' : undefined;
}

/** Notes that the zone of `actionId` refused (q, r) on map `m`. The oldest miss goes past `limit`. True when it is new. */
export function addMiss(journal, actionId, q, r, limit, m) {
  const key = hexStr(q, r, m);
  if (journal.found[actionId]?.includes(key)) return false;
  const list = journal.missed[actionId] ?? [];
  if (list.includes(key)) return false;
  list.push(key);
  while (list.length > limit) list.shift();
  journal.missed[actionId] = list;
  return true;
}

/** Notes a place by kind and id at the hex it was first met on (map `m`). True when it is new. */
export function addPlace(journal, kind, id, q, r, m) {
  const key = `${kind}|${id}`;
  if (journal.places[key] !== undefined) return false;
  journal.places[key] = hexStr(q, r, m);
  return true;
}

/**
 * Counts one deed at a port (`load`, `deliver`, `chart`, `take`, `hand`: voyage-model PORT_DEEDS) and notes the port
 * as a place used, at its hex (phase 4 wrap-up). True when the port is new to the journal.
 */
export function notePort(journal, poi, deed, q, r, m) {
  journal.ports ??= {};
  const deeds = (journal.ports[poi] ??= {});
  deeds[deed] = (deeds[deed] ?? 0) + 1;
  return addPlace(journal, 'port', poi, q, r, m);
}

/** The port used at a hex, by its POI key, or undefined: a trade there belongs to the port's own page. */
export function portAt(journal, q, r, m) {
  const at = hexStr(q, r, m);
  const key = Object.keys(journal.places).find((k) => k.startsWith('port|') && journal.places[k] === at);
  return key === undefined ? undefined : key.slice('port|'.length);
}

/** The places of one kind: [{ id, q, r }] (with `m` on the Abyss), in the order they were met. */
export function placesOf(journal, kind) {
  const out = [];
  for (const [key, hex] of Object.entries(journal.places)) {
    const bar = key.indexOf('|');
    if (key.slice(0, bar) !== kind) continue;
    const h = parseHex(hex);
    if (h !== undefined) out.push({ id: key.slice(bar + 1), ...h });
  }
  return out;
}

/** Writes a guide page. True when it was not written yet; ids outside `known` are refused. */
export function learn(journal, guideId, known) {
  if (!known.includes(guideId) || journal.guides.includes(guideId)) return false;
  journal.guides.push(guideId);
  return true;
}

/**
 * The hexes of a list ("q,r" strings) with their distance from `from`, nearest first. A hex on the other map than
 * `from` has distance Infinity and goes last, in the list's order.
 */
export function byDistance(list, from) {
  return (list ?? []).map(parseHex).filter((h) => h !== undefined)
    .map((h) => ({ ...h, distance: from === undefined ? 0 : hexDistance(h, from) }))
    .sort((a, b) => (a.distance === b.distance ? 0 : a.distance - b.distance));
}

/** Lower case, accents and punctuation folded away, ß as ss, so "raw shark" finds "Raw Shark" and "Shark". */
export const fold = (s) => String(s ?? '').toLowerCase().replace(/ß/g, 'ss').replace(/œ/g, 'oe').replace(/æ/g, 'ae').normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** A test for one folded query word: it starts a word, or sits anywhere in one when it is Chinese or Japanese (no spaces to start at). */
export const wordTest = (w) => (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(w) ? (x) => x.includes(w) : (x) => x.startsWith(w));

/**
 * Search (item names as well as action names). `entries` are [{ id, names: [...], skill? }]: an
 * action's own name, the names of the items it gives, and its skill's name. Every word of the query must start a word of one name. Returns the
 * ids in entry order.
 */
export function search(entries, query) {
  return searchIn(searchIndex(entries), query);
}

/**
 * The entries' names folded once, for searchIn: [{ id, names: [[words of a name, then the skill's]] }]. A list kept
 * while typing folds nothing per keystroke (build .519: the Places list folded some 1,500 names a key).
 */
export function searchIndex(entries) {
  // The skill's name counts with every name (build .114, the user's ask): "mining" lists every Mining entry, "mining
  // cop" finds Copper.
  return (entries ?? []).map((e) => {
    const skill = e.skill === undefined ? [] : fold(e.skill).split(' ');
    return { id: e.id, names: e.names.map((n) => [...fold(n).split(' '), ...skill]) };
  });
}

/** search() over a searchIndex: the ids whose one name has every query word starting one of its words, in order. */
export function searchIn(index, query) {
  const words = fold(query).split(' ').filter((w) => w !== '');
  if (words.length === 0) return index.map((e) => e.id);
  const tests = words.map(wordTest);
  return index.filter((e) => e.names.some((parts) => tests.every((hit) => parts.some(hit)))).map((e) => e.id);
}

// ---------------------------------------------------------------- charting (build .116)
/** The reveal item of each zoned skill: item local id in the voyage namespace (data/package.json). */
export const CHART_ITEMS = {
  'melvorD:Mining': 'Prospectors_Notes',
  'melvorD:Woodcutting': 'Foresters_Survey',
  'melvorD:Fishing': 'Anglers_Log',
  'melvorD:Farming': 'Farmers_Almanac',
  'melvorD:Thieving': 'Fences_Ledger',
  'melvorD:Astrology': 'Star_Chart',
};
/** A reveal item comes about once per this many hours of its skill (the user, 17 Oct 2026). */
export const REVEAL_HOURS = 504;
/**
 * The chance of a reveal item on one completed zoned action that took `intervalMs`: interval / 3 weeks, so fast and
 * slow actions pay the same per hour (a 3 s action: 1 in 604,800). Replaced the Voyage-level rate of 4.26 (1 in
 * 20,000 rising to 1 in 10,000) in build .210.
 */
export const chartChance = (intervalMs) => (Number.isFinite(intervalMs) && intervalMs > 0 ? Math.min(1, intervalMs / (REVEAL_HOURS * 3600000)) : 0);
/** Free charts reached at `level` and not used yet. */
export const freeChartsLeft = (level, used, levels) => Math.max(0, levels.filter((l) => level >= l).length - used);
/** True when the skill's levels reach an action, the abyssal one with it: what a chart may be spent on. */
export const levelsMet = (action, skill) => (action.level ?? 1) <= (skill?.level ?? 1) && (action.abyssalLevel ?? 0) <= (skill?.abyssalLevel ?? 0);
/** Charts an action. True when it was not charted yet. */
export function chart(journal, actionId) {
  if (journal.charted.includes(actionId)) return false;
  journal.charted.push(actionId);
  return true;
}

// ---------------------------------------------------------------- unread marks (build .116, the user's ask)
// Every entry, place and guide page that is new or changed since it was last read carries a mark: "New" or "Updated".
// Keys: "a:<action id>" (a resource entry), "p:<kind|id>" (a place), "g:<guide id>" (a guide page).
/** Marks a key unread. A key already marked 'new' stays 'new' until read; the newest goes last. */
export function markUnread(journal, key, kind, max) {
  const was = journal.unread[key];
  delete journal.unread[key];
  journal.unread[key] = was === 'new' ? 'new' : kind;
  const keys = Object.keys(journal.unread);
  for (const k of keys.slice(0, Math.max(0, keys.length - max))) delete journal.unread[k];
}
/** Clears a key's mark. True when there was one. */
export function markRead(journal, key) {
  if (journal.unread[key] === undefined) return false;
  delete journal.unread[key];
  return true;
}
/** How many unread keys start with `prefix` ('a:', 'p:', 'g:'), or all of them. */
export const unreadCount = (journal, prefix = '') => Object.keys(journal.unread).filter((k) => k.startsWith(prefix)).length;

/**
 * The book's prose marks (the user, 19 Oct 2026: "Plain text is hard to read ... design those as well"): a text's lines
 * as blocks, so a long account reads like the pages with ledgers. A line "- x" is a point (consecutive points one
 * list), rows "| a | b |" one ledger (the first row its heads), "> x" a pencilled note; any other line a paragraph.
 * Returns [{ kind: 'p' | 'note', text } | { kind: 'points', items } | { kind: 'table', head, rows }].
 */
export function proseBlocks(lines) {
  const out = [];
  // A cell may hold a crosslink, [[ch:clock|The ship's clock]]: its bar is not a column.
  const cells = (l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split(/\|(?![^[]*\]\])/).map((c) => c.trim());
  for (const raw of lines ?? []) {
    const line = String(raw);
    if (line.trim() === '') continue;
    const last = out[out.length - 1];
    if (/^\s*- /.test(line)) {
      const item = line.replace(/^\s*- /, '');
      if (last?.kind === 'points') last.items.push(item); else out.push({ kind: 'points', items: [item] });
    } else if (/^\s*\|.*\|\s*$/.test(line)) {
      if (last?.kind === 'table') last.rows.push(cells(line)); else out.push({ kind: 'table', head: cells(line), rows: [] });
    } else if (/^\s*> /.test(line)) out.push({ kind: 'note', text: line.replace(/^\s*> /, '') });
    else out.push({ kind: 'p', text: line });
  }
  return out;
}
