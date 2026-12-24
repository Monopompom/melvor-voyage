// Every language key the code names must be in languages/en.json (Translatable text). Literal keys are found by
// scanning the sources; keys built at run time (`MOD_VOY_DIR_${dir}`) are listed in FAMILIES with their members.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as terrain from '../src/terrain.mjs';
import * as rules from '../src/rules.mjs';
import { JOURNAL_GUIDES, RECEIPT_HOW, LATE_MILESTONES } from '../src/voyage-model.mjs';
import { RESCUES, TOW_KINDS } from '../src/adrift-model.mjs';
import { SEASONS, BANDS } from '../src/weather-model.mjs';
import { TRAITS as TRAVEL_TRAITS } from '../src/folk-traits-model.mjs';
import { JOURNAL_CHAPTERS, JOURNAL_CREW, JOURNAL_WRITTEN, JOURNAL_GUIDE_SECTIONS, JOURNAL_ASIDES, JOURNAL_NOTES, CHART_ITEMS, splitLinks, linkTargetExists } from '../src/journal-model.mjs';
import { OUTFIT, LESSER_RELIC, RELICS, MODIFIERS, SKILLCAPE, SUPERIOR_SKILLCAPE } from '../src/gear-model.mjs';
import { MODIFIERS as TREE_MODIFIERS } from '../src/tree-model.mjs';
import { CARDS, TRICKS, BANDS as ENC_BANDS, CHARMS, SUITS, ATTACKS, CAPTAIN_CARDS } from '../src/encounter-model.mjs';
import { TEXT_ITEMS, TEXT_SHOP } from '../src/lang-merge.mjs';
import { HELD as ROUTE_HELD, WAITS as ROUTE_WAITS } from '../src/routes-model.mjs';
import { WEEK, ACT1, ACT2, ACT3, SUPPLIES } from '../src/story-model.mjs';

const root = new URL('../', import.meta.url);
const en = JSON.parse(readFileSync(new URL('languages/en.json', root), 'utf8'));
const sources = [
  'setup.mjs',
  ...readdirSync(new URL('src/', root)).filter((f) => f.endsWith('.mjs') && f !== 'dev.mjs').map((f) => `src/${f}`),
  'ui/templates.html',
];
const DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const localIds = Object.keys(rules.SKILL_RULES).map((id) => id.split(':').pop());
const nameAndDesc = (ids) => ids.flatMap((id) => [`${id.toUpperCase()}_NAME`, `${id.toUpperCase()}_DESC`]);
const zones = JSON.parse(readFileSync(new URL('data/zones.json', root), 'utf8'));
const abyssZones = JSON.parse(readFileSync(new URL('data/abyss_zones.json', root), 'utf8'));
const zoneNotes = [zones, abyssZones].flatMap((z) => Object.values(z.skills)).flatMap((s) => Object.entries(s.actions).filter(([, a]) => a.why !== undefined));
export const FAMILIES = {
  // the old hand's note on where each resource is found, one per action in the zone table
  MOD_VOY_ZONE_WHY_: zoneNotes.map(([id]) => id.replace(':', '_')),
  // shop entries with words of their own, renamed from the language file at load (setup.mjs)
  MOD_VOY_SHOP_: nameAndDesc(TEXT_SHOP),
  // the travel traits (phase 6f, src/folk-traits.mjs): name, effect, and how a bad one fades
  MOD_VOY_TRAIT_: TRAVEL_TRAITS.flatMap((tr) => [tr.id, `${tr.id}_DESC`, ...(tr.fade === undefined ? [] : [`${tr.id}_FADES`])]),
  MOD_VOY_DIR_: DIRS,
  // a treasure map's tale when read and when found, by grade (src/treasure.mjs)
  MOD_VOY_MAP_TALE_: ['1', '2', '3'],
  MOD_VOY_MAP_FOUND_TALE_: ['1', '2', '3'],
  // how a voyage on a receipt ended (src/journal.mjs receiptsLedger)
  MOD_VOY_JOURNAL_RECEIPT_HOW_: RECEIPT_HOW.map((h) => h.toUpperCase()),
  MOD_VOY_DIR_SHORT_: DIRS,
  MOD_VOY_TERRAIN_: [...Object.keys(terrain.CLASS_INFO), 'CLOUD', 'ICE'],
  MOD_VOY_WX_SEASON_: SEASONS.map((s) => s.toUpperCase()),
  MOD_VOY_WX_BAND_: BANDS.map((b) => b.id.toUpperCase()),
  MOD_VOY_WX_PAGE_: [...SEASONS.map((s) => s.toUpperCase()), 'LEFT', 'FROM_TOWN'],
  MOD_VOY_FEATURE_: Object.keys(terrain.FEATURE_INFO),
  MOD_VOY_RULE_NOUN_: [...localIds, 'DEFAULT'],
  MOD_VOY_COMPASS_WORD_: ['HOT', 'WARM', 'COLD', 'FREEZING'],
  MOD_VOY_HULL_NAME_: ['DINGHY', 'LONGBOAT', 'BRIG', 'GALLEON', 'CLIPPER'],
  MOD_VOY_HULL_BLURB_: ['DINGHY', 'LONGBOAT', 'BRIG', 'GALLEON', 'CLIPPER'],
  // a hull's traits as short chips, "|" between them (src/voyage-page.mjs hullChips)
  MOD_VOY_HULL_CHIPS_: ['DINGHY', 'LONGBOAT', 'BRIG', 'GALLEON', 'CLIPPER'],
  MOD_VOY_HULL_TIER_: ['1', '2', '3', '4', '5'],
  MOD_VOY_ISLAND_: ['WESTERN', 'GOLDEN', 'FROST', 'CURSED', 'OMINOUS', 'MAINLAND'],
  MOD_VOY_MILESTONE_: ['1', '2', '3', '4', '5', 'LONGBOAT', 'BRIG', 'GALLEON', 'CLIPPER', ...LATE_MILESTONES.map((m) => m.key)], // the hulls: shipModel.UPGRADES, BIG_SHIPS; the rest LATE_MILESTONES (setup.mjs)
  // the six charts (build .116, setup.mjs): MOD_VOY_ITEM_<ID>_NAME / _DESC; the gear (src/gear.mjs): the outfit's
  // names and their one description, the Lesser Relic's name and description, the Albatross's name; goods and fight
  // consumables, renamed from the language file at load (setup.mjs)
  MOD_VOY_ITEM_: [
    ...nameAndDesc(TEXT_ITEMS),
    ...Object.values(CHART_ITEMS).flatMap((id) => [`${id.toUpperCase()}_NAME`, `${id.toUpperCase()}_DESC`]),
    ...Object.keys(OUTFIT).map((id) => `${id.toUpperCase()}_NAME`), 'OUTFIT_DESC',
    `${LESSER_RELIC.id.toUpperCase()}_NAME`, `${LESSER_RELIC.id.toUpperCase()}_DESC`, 'ALBATROSS_NAME',
    `${SKILLCAPE.id.toUpperCase()}_NAME`, `${SUPERIOR_SKILLCAPE.id.toUpperCase()}_NAME`,
  ],
  // the relic set's names, the pet's name and hint, and the gear modifiers' descriptions (src/gear.mjs, data/gear.json)
  MOD_VOY_RELIC_: RELICS,
  MOD_VOY_PET_: ['NAME', 'HINT'],
  // and the skill tree's (src/tree-model.mjs, data/tree.json)
  MOD_VOY_MODIFIER_: [...MODIFIERS, ...TREE_MODIFIERS],
  MOD_VOY_PAGE_COMPASS_STAGE_: ['1', '2', '3', '4', '5'],
  // the Captain's Journal (src/journal.mjs): chapters, guide pages, place groups
  MOD_VOY_JOURNAL_CH_: [
    ...[...JOURNAL_CHAPTERS, ...JOURNAL_CREW].map((c) => c.toUpperCase()).flatMap((c) => [`${c}_TITLE`, `${c}_INTRO`]),
    ...JOURNAL_NOTES.map((c) => `${c.toUpperCase()}_NOTE`),
    ...Object.entries(JOURNAL_WRITTEN).flatMap(([c, spec]) => spec.sections.flatMap((x) => [`${c.toUpperCase()}_${x}_HEAD`, `${c.toUpperCase()}_${x}_BODY`])),
    // the old chapters' sections, now under their guide pages (build .231)
    ...Object.values(JOURNAL_GUIDE_SECTIONS).flatMap((spec) => spec.sections.flatMap((x) => [`${spec.from}_${x}_HEAD`, `${spec.from}_${x}_BODY`])),
    'MAP_KEYS_BODY_OFF',
    'FOREWORD_BOOK_BODY_OFF',
  ],
  MOD_VOY_JOURNAL_GUIDE_: JOURNAL_GUIDES.flatMap((g) => ['TITLE', 'BODY', ...(JOURNAL_GUIDE_SECTIONS[g]?.points === false ? [] : ['POINTS'])].map((x) => `${g.toUpperCase()}_${x}`)),
  // the Did you know slips (journal-model.mjs JOURNAL_ASIDES)
  MOD_VOY_JOURNAL_ASIDE_: Object.values(JOURNAL_ASIDES).flatMap((k) => [`${k}_HEAD`, `${k}_BODY`]),
  MOD_VOY_JOURNAL_PLACES_: ['COMBAT', 'TRADE', 'POI', 'PORT', 'ISLAND', 'OUTPOST'],
  // Ports used (phase 4 wrap-up, journal.mjs portDeeds): voyage-model PORT_DEEDS
  MOD_VOY_JOURNAL_PORT_: ['LOAD', 'DELIVER', 'CHART', 'TAKE', 'HAND'],
  // The shipwright's bill (build .178, journal.mjs shipBill).
  MOD_VOY_JOURNAL_BILL_WHERE_: ['DINGHY', 'LONGBOAT', 'BRIG', 'GALLEON', 'CLIPPER'],
  MOD_VOY_JOURNAL_BILL_REBUILT_: ['LONGBOAT', 'GALLEON', 'CLIPPER'],
  // Plan a voyage (src/planner.mjs VERDICT): the verdicts named by a plan's reason
  MOD_VOY_PLAN_VERDICT_: ['SHORT', 'FOOD', 'FUEL', 'ASHORE', 'HULL', 'NOWAY', 'UNCHARTED', 'HERE'],
  // Standing routes (src/routes.mjs): why one is held or waits, and what is wrong with its stops
  MOD_VOY_ROUTE_HELD_: ROUTE_HELD.map((k) => k.toUpperCase()),
  MOD_VOY_ROUTE_NOW_WAIT_: ROUTE_WAITS.map((k) => k.toUpperCase()),
  MOD_VOY_ROUTE_BLOCK_: ['FEW', 'TWICE', 'NOWORK'],
  // Rumours (src/charts.mjs): the tales by kind, and the bank's Read line
  MOD_VOY_RUMOUR_TALE_: ['TAVERN', 'SAILOR', 'ABYSS'].flatMap((k) => [1, 2, 3, 4].map((n) => `${k}_${n}`)),
  MOD_VOY_RUMOUR_READ_: ['TAVERN', 'SAILOR', 'TITLE'],
  // Adrift (5b part two, src/adrift.mjs): why, the sea folk's popups and lines, who tows, what ended it
  MOD_VOY_ADRIFT_WHY_: ['FOOD', 'GP', 'HULL'],
  MOD_VOY_ADRIFT_RESCUE_: RESCUES.flatMap((r) => ['TITLE', 'BODY', 'OFFLINE'].map((x) => `${r.id.toUpperCase()}_${x}`)),
  MOD_VOY_ADRIFT_TOW_BY_: TOW_KINDS.map((k) => k.toUpperCase()),
  MOD_VOY_ADRIFT_ENDED_BY_: ['KRAKEN', 'NOODLE'],
  // Encounters (4.33, src/encounter-model.mjs): the cards, tricks, bands, charms and suits by id, the combos, the attacks
  MOD_VOY_CARD_: Object.keys(CARDS).map((id) => id.toUpperCase()).flatMap((id) => [id, `${id}_TEXT`]),
  MOD_VOY_TRICK_: Object.keys(TRICKS).map((id) => id.toUpperCase()).flatMap((id) => [id, `${id}_TEXT`]),
  MOD_VOY_BAND_: Object.keys(ENC_BANDS).map((id) => id.toUpperCase()).flatMap((id) => [id, `${id}_HABIT`, `${id}_CAPTAIN`]),
  // the rival's captain cards, named in his Journal record
  MOD_VOY_RIVAL_CARD_: Object.keys(CAPTAIN_CARDS).map((id) => id.toUpperCase()),
  MOD_VOY_CHARM_: Object.keys(CHARMS).map((id) => id.toUpperCase()).flatMap((id) => [id, `${id}_TEXT`]),
  MOD_VOY_SUIT_: SUITS.map((s) => s.toUpperCase()),
  MOD_VOY_COMBO_: [...SUITS.flatMap((s) => [2, 3].map((k) => `${s.toUpperCase()}_${k}`)), 'MIXED_3', 'MIXED_4'].flatMap((k) => [k, `${k}_TEXT`]),
  MOD_VOY_ENC_KIND_: ATTACKS.map((k) => k.toUpperCase()),
  // Round 7 (src/fittings.mjs, src/duties.mjs): refusals by reason, the duties, their steps and waits
  MOD_VOY_FIT_WHY_: ['NOVESSEL', 'SLOT', 'UNDERWAY', 'CAREENING', 'EMPTY', 'SAME', 'TWICE', 'PORT', 'DECK', 'BEACH'],
  MOD_VOY_DUTY_: ['COOK', 'NAVIGATOR', 'LOOKOUT', 'GUNNER', 'BOSUN'],
  MOD_VOY_DUTY_WAIT_: ['ASHORE', 'PORT', 'OTHERVESSEL'],
  MOD_VOY_FIT_CELL_: ['STOVE', 'SWEEPS', 'COPPER', 'CANNONS', 'LOCKER', 'SMUGGLER'], // a slot's caption (src/fit-ui.mjs)
  MOD_VOY_DUTY_IDLE_: ['UNPAID', 'RESTING', 'NOSLOT'],
  MOD_VOY_DUTY_ABOARD_: ['UNPAID', 'RESTING', 'NOSLOT'],
  // the storyline (src/story.mjs): each step's title, goal, line from the book and scene
  MOD_VOY_STORY_: [...[...WEEK, ...ACT1, ...ACT2, ...ACT3].flatMap((id) => ['TITLE', 'GOAL', 'HOOK', 'DONE'].map((x) => `${id.toUpperCase()}_${x}`)),
    // Bess's word on each supply left (II.2) and the water's marks in Kit's drawing.
    ...Object.keys(SUPPLIES).map((k) => `II2_${k.toUpperCase()}`), 'MARK_0', 'MARK_1', 'MARK_2'],
  MOD_VOY_RULE_LABEL_: localIds.filter((id, i) => rules.ruleLabelKey(Object.keys(rules.SKILL_RULES)[i]) !== undefined),
};

test('every literal key in the sources is in en.json', () => {
  const missing = [];
  for (const file of sources) {
    const text = readFileSync(new URL(file, root), 'utf8');
    for (const [key] of text.matchAll(/\b(?:MOD_VOY_[A-Z0-9_]*[A-Z0-9]|SKILL_NAME_Voyage)\b/g)) {
      if (Object.keys(FAMILIES).includes(`${key}_`) || Object.keys(FAMILIES).includes(key)) continue;
      if (!(key in en)) missing.push(`${file}: ${key}`);
    }
  }
  assert.deepEqual([...new Set(missing)], []);
});

test('every key family is complete in en.json', () => {
  const missing = [];
  for (const [prefix, members] of Object.entries(FAMILIES)) for (const m of members) if (!(`${prefix}${m}` in en)) missing.push(`${prefix}${m}`);
  assert.deepEqual(missing, []);
});

test('en.json values are non-empty strings', () => {
  for (const [key, value] of Object.entries(en)) assert.ok(typeof value === 'string' && value.length > 0, key);
});

test('labels kept in the pure modules match en.json', () => {
  for (const [cls, info] of Object.entries(terrain.CLASS_INFO)) assert.equal(en[terrain.classKey(cls)], info.label, cls);
  assert.equal(en[terrain.CLOUD_KEY], terrain.CLOUD_INFO.label);
  for (const [f, info] of Object.entries(terrain.FEATURE_INFO)) assert.equal(en[terrain.featureKey(f)], info.label, f);
  for (const id of Object.keys(rules.SKILL_RULES)) {
    assert.equal(en[rules.ruleNounKey(id)], rules.ruleNoun(id), id);
    const k = rules.ruleLabelKey(id);
    if (k !== undefined) assert.equal(en[k], rules.ruleLabel(id), id);
  }
});

test('every key in en.json is used', () => {
  const text = sources.map((file) => readFileSync(new URL(file, root), 'utf8')).join('\n');
  const used = (key) => new RegExp(`\\b${key}\\b`).test(text)
    || Object.entries(FAMILIES).some(([prefix, members]) => members.some((m) => `${prefix}${m}` === key))
    || key === 'MOD_VOY_RULE_NOUN_DEFAULT';
  assert.deepEqual(Object.keys(en).filter((k) => !used(k)), []);
});

test('journal crosslinks: only in journal texts, every target in the book, no stray brackets', () => {
  const bad = [];
  for (const [key, value] of Object.entries(en)) {
    const links = splitLinks(value).filter((p) => p.kind !== undefined);
    const stray = splitLinks(value).some((p) => p.kind === undefined && /\[\[|\]\]/.test(p.text));
    if (stray) bad.push(`${key}: malformed link`);
    if (links.length > 0 && !key.startsWith('MOD_VOY_JOURNAL_')) bad.push(`${key}: links outside the journal`);
    for (const l of links) if (!linkTargetExists(l.kind, l.id, JOURNAL_GUIDES)) bad.push(`${key}: ${l.kind}:${l.id}`);
  }
  assert.deepEqual(bad, []);
});

test('every zone note in the language file says what the zone table says', () => {
  for (const [id, a] of zoneNotes) assert.equal(en[`MOD_VOY_ZONE_WHY_${id.replace(':', '_')}`], a.why, id);
});
