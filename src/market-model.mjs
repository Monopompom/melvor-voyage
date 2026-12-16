// Markets with prices (phase 4): the pure rules. Each trading place has a few goods it pays well for
// (140–180%) and one or two it pays little for (60–80%), by category; everything else sells at the game's price. A
// category's processed goods (cooked fish, bars, charcoal, potions, runes, crafted goods) fetch 20 points more than
// its raw goods at the same market. The lists are the same for every character: a fixed seed per market, leaning on
// what the place is (fish cheap at ports, crops cheap at farms, fish dear inland). No game objects here.

/** Item categories, in the order the journal lists them. `processed`: the category has worked goods as well. */
export const CATEGORIES = ['fish', 'ore', 'logs', 'crops', 'herbs', 'runes', 'gems', 'bones', 'stardust', 'ash'];
export const PROCESSED = ['fish', 'ore', 'logs', 'herbs', 'runes', 'gems'];
/** Percentages: dear goods 140 to 180, cheap 60 to 80, in steps of 5; processed goods +20 on either. */
export const DEAR = { min: 140, max: 180 };
export const CHEAP = { min: 60, max: 80 };
export const PROCESSED_BONUS = 20;
const STEP = 5;

/** Places that share one market: the three corners of the Capital City. The Fake Port has no market. */
const SAME_MARKET = { CapitalCitysAlleyways: 'CapitalCity', CapitalCitysKnights: 'CapitalCity', CapitalCitysSquare: 'CapitalCity' };
export const NO_MARKET = ['FakePort'];
/** Farms: crops and herbs cheap. */
export const FARMS = ['FarmersMarket', 'HarvestHavenFarm'];

/** The market a trading place's POI belongs to, or undefined (no POI, or the Fake Port). */
export const marketOf = (poi) => (typeof poi !== 'string' || NO_MARKET.includes(poi) ? undefined : SAME_MARKET[poi] ?? poi);

/** The markets of the hex table: [{ id, port, q, r }], one per market (the first hex of a shared one). */
export function marketsOf(hexes, isTradePlace) {
  const out = new Map();
  for (const h of hexes) {
    if (!isTradePlace(h)) continue;
    const id = marketOf(h.poi);
    if (id === undefined || out.has(id)) continue;
    out.set(id, { id, port: Array.isArray(h.f) && h.f.includes('port'), q: h.q, r: h.r });
  }
  return [...out.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
}

/**
 * The Abyss's markets (Into the Abyss): its trading places, keyed by the town's own name where it has no point of
 * interest (the Crimson Village is a town of the map, not of the game). [{ id, port, q, r, m: 'abyss', coin: 'ap' }]:
 * their goods are the abyssal ones, sold for Abyssal Pieces.
 */
// The village's quay (its pier on the sea the vessels sail) trades as the village does: one market, two hexes.
export const ABYSS_TOWN_IDS = { '23,-3': 'CrimsonVillage', '24,-6': 'CrimsonVillage' };
/** The market id of an Abyss trading hex: the town's own name, its place's, else one made of its numbers. */
export const abyssMarketId = (h) => ABYSS_TOWN_IDS[`${h.q},${h.r}`] ?? marketOf(h.poi) ?? `Abyss_${h.q}_${h.r < 0 ? `m${-h.r}` : h.r}`;
export function abyssMarketsOf(hexes, isTradePlace) {
  const out = new Map();
  for (const h of hexes) {
    if (!isTradePlace(h)) continue;
    const id = abyssMarketId(h);
    if (out.has(id)) continue;
    // A town by the sea counts as a port for its list: its fish is cheap.
    out.set(id, { id, port: (Array.isArray(h.f) && h.f.includes('port')) || h.coast === true, q: h.q, r: h.r, m: 'abyss', coin: 'ap' });
  }
  return [...out.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
}
/** The key of a hex on either map, as the journal writes its places: "q,r", "a:q,r" on the Abyss. */
export const placeKey = (q, r, m) => (m === 'abyss' ? `a:${q},${r}` : `${q},${r}`);

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
/** Draws one of `weights` ({ cat: weight }) not in `taken`. */
function draw(weights, taken, r) {
  const list = CATEGORIES.filter((c) => !taken.has(c) && weights[c] > 0);
  const total = list.reduce((s, c) => s + weights[c], 0);
  let x = r() * total;
  for (const c of list) { x -= weights[c]; if (x < 0) return c; }
  return list[list.length - 1];
}
const pick = (range, r) => range.min + STEP * Math.floor(r() * ((range.max - range.min) / STEP + 1));

/**
 * A market's price list: { [category]: percent } for its 2 to 3 dear and 1 to 2 cheap categories. `m` is
 * { id, port }. The same market gives the same list for everyone.
 */
export function pricesOf(m) {
  const r = rng(hash(`voyage-market|${m.id}`));
  const dearW = Object.fromEntries(CATEGORIES.map((c) => [c, 1]));
  const cheapW = Object.fromEntries(CATEGORIES.map((c) => [c, 1]));
  if (m.port) { cheapW.fish = 5; dearW.fish = 0; } else dearW.fish = 3;
  if (FARMS.includes(m.id)) { cheapW.crops = 5; cheapW.herbs = 3; dearW.crops = 0; dearW.herbs = 0; }
  const taken = new Set();
  const out = {};
  const cheapN = 1 + Math.floor(r() * 2);
  for (let i = 0; i < cheapN; i++) { const c = draw(cheapW, taken, r); taken.add(c); out[c] = pick(CHEAP, r); }
  const dearN = 2 + Math.floor(r() * 2);
  for (let i = 0; i < dearN; i++) { const c = draw(dearW, taken, r); taken.add(c); out[c] = pick(DEAR, r); }
  return out;
}

/** The percent a market pays for goods of `cat` (raw or processed); 100 for anything it doesn't list. */
export function percentFor(prices, cat, processed) {
  const p = prices?.[cat];
  if (p === undefined) return 100;
  return p + (processed && PROCESSED.includes(cat) ? PROCESSED_BONUS : 0);
}

/** A sale price at a market: the game's price times the percent, rounded down. */
// It can be 0: one crop at 60% is sold for nothing (build .276, the user chose it over a 1 GP floor: "Sold for
// nothing", the item goes). market.mjs then gives its own notice in place of the game's empty GP one.
export const marketPrice = (price, percent) => Math.floor((price * percent) / 100);
/**
 * One item's price at a market, to the hundredth, for the bank's line (build .276, the user: "can we show here 0.x -
 * cause just zero is strange"). A sale floors the whole sum (`marketPrice` of the total), so ten at 0.6 pay 6 GP, one nothing.
 */
export const eachPrice = (price, percent) => Math.round(price * percent) / 100;

/**
 * The best and the worst market known for goods of `cat`: { best: { id, percent }, worst } among `known`
 * ([{ id, prices }]); undefined when nothing known differs from 100%. `adjust(m, percent)` gives the percent as it stands
 * today (market pressure, round 6); by default the list's own.
 */
export function bestAndWorst(known, cat, processed, adjust = (_m, p) => p) {
  let best;
  let worst;
  for (const m of known) {
    const percent = adjust(m, percentFor(m.prices, cat, processed));
    if (best === undefined || percent > best.percent) best = { id: m.id, percent };
    if (worst === undefined || percent < worst.percent) worst = { id: m.id, percent };
  }
  if (best === undefined || (best.percent === 100 && worst.percent === 100)) return undefined;
  return { best, worst };
}
