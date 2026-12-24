import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultSave, loadSave, serializeSave, emptyJournal, cleanJournal, JOURNAL_GUIDES, JOURNAL_LIMITS, FREE_CHART_LEVELS, GOLBIN_GIFT, SAVE_VERSION } from '../src/voyage-model.mjs';
const upTo = (from) => Array.from({ length: SAVE_VERSION - from }, (_, i) => from + i);
import { portAt, levelsMet, fold, boldLeads, addFound, addMiss, addPlace, placesOf, learn, byDistance, search, searchIndex, searchIn, parseHex, splitLinks, linkTargetExists, folksLines, folksTips, chart, chartChance, freeChartsLeft, markUnread, markRead, unreadCount, CHART_ITEMS, JOURNAL_GUIDE_SECTIONS, JOURNAL_CHAPTERS, JOURNAL_WRITTEN } from '../src/journal-model.mjs';

test('v6 saves get an empty journal', () => {
  const v6 = { v: 6, landHexes: 3, waterHexes: 0, backfilled: true, ship: null, shipChecked: true, stores: { food: 10, fuel: 1 }, kitGiven: true, hold: [], unlockNotice: [] };
  const { save, report } = loadSave(JSON.stringify(v6));
  assert.deepEqual(report.applied, upTo(6));
  assert.deepEqual(save.journal, { ...emptyJournal(), opened: true });
  assert.equal(save.landHexes, 3);
});

test('a journal round-trips and junk is dropped', () => {
  const save = defaultSave();
  addFound(save.journal, 'melvorD:Iron_Ore', 3, 5, { q: 0, r: 0 }, JOURNAL_LIMITS.found);
  addMiss(save.journal, 'melvorD:Iron_Ore', 4, 5, JOURNAL_LIMITS.missed);
  addPlace(save.journal, 'combat', 'melvorD:Farmlands', 1, 2);
  learn(save.journal, 'terrain', JOURNAL_GUIDES);
  assert.deepEqual(loadSave(serializeSave(save)).save, save);
  const dirty = cleanJournal({
    found: { a: ['1,2', '1,2', 'x', 5], b: [], '': ['1,1'] },
    missed: 'no',
    places: { 'combat|a': '1,2', 'boat|b': '1,2', 'trade|': '1,2', 'trade|c': 'far' },
    guides: ['grace', 'nope', 'terrain', 'grace'],
  });
  assert.deepEqual(dirty, { found: { a: ['1,2'] }, missed: {}, places: { 'combat|a': '1,2' }, guides: ['grace', 'terrain'], charted: [], freeUsed: 0, unread: {}, golbin: false, ports: {}, opened: false });
  assert.deepEqual(cleanJournal(null), emptyJournal());
});

test('finds: first, more, repeats, and the nearest to the start kept', () => {
  const j = emptyJournal();
  const start = { q: 0, r: 0 };
  assert.equal(addFound(j, 'x', 5, 0, start, 3), 'new');
  assert.equal(addFound(j, 'x', 5, 0, start, 3), undefined);
  assert.equal(addFound(j, 'x', 1, 0, start, 3), 'more');
  addFound(j, 'x', 9, 0, start, 3);
  addFound(j, 'x', 2, 0, start, 3);
  assert.deepEqual(j.found.x, ['1,0', '2,0', '5,0']);
  // One too far out to be kept is no news, however often it is worked.
  assert.equal(addFound(j, 'x', 9, 0, start, 3), undefined);
  assert.deepEqual(j.found.x, ['1,0', '2,0', '5,0']);
});

test('misses: never on a found hex, no repeats, oldest goes, and a find clears one', () => {
  const j = emptyJournal();
  addFound(j, 'x', 1, 1, undefined, 20);
  assert.equal(addMiss(j, 'x', 1, 1, 2), false);
  assert.equal(addMiss(j, 'x', 2, 1, 2), true);
  assert.equal(addMiss(j, 'x', 2, 1, 2), false);
  addMiss(j, 'x', 3, 1, 2);
  addMiss(j, 'x', 4, 1, 2);
  assert.deepEqual(j.missed.x, ['3,1', '4,1']);
  addFound(j, 'x', 3, 1, undefined, 20);
  addFound(j, 'x', 4, 1, undefined, 20);
  assert.equal(j.missed.x, undefined);
});

test('places and guide pages are noted once', () => {
  const j = emptyJournal();
  assert.equal(addPlace(j, 'trade', 'Market', 1, 2), true);
  assert.equal(addPlace(j, 'trade', 'Market', 3, 3), false);
  addPlace(j, 'combat', 'Farmlands', 4, 4);
  assert.deepEqual(placesOf(j, 'trade'), [{ id: 'Market', q: 1, r: 2 }]);
  assert.equal(learn(j, 'zone', JOURNAL_GUIDES), true);
  assert.equal(learn(j, 'zone', JOURNAL_GUIDES), false);
  assert.equal(learn(j, 'made-up', JOURNAL_GUIDES), false);
});

test('hexes by distance, nearest first', () => {
  assert.deepEqual(byDistance(['4,0', '1,0'], { q: 0, r: 0 }).map((h) => h.distance), [1, 4]);
  assert.equal(parseHex('a,b'), undefined);
});

test('search takes action and item names, by word starts', () => {
  const entries = [
    { id: 'rock', names: ['Iron', 'Iron Ore'] },
    { id: 'fish', names: ['Shark', 'Raw Shark'] },
    { id: 'tree', names: ['Oak Tree', 'Oak Logs'] },
  ];
  assert.deepEqual(search(entries, 'iron'), ['rock']);
  assert.deepEqual(search(entries, 'Raw Shark'), ['fish']);
  assert.deepEqual(search(entries, 'ore'), ['rock']);
  assert.deepEqual(search(entries, 'ak'), []);
  assert.deepEqual(search(entries, '  '), ['rock', 'fish', 'tree']);
});

test('search reads German and Chinese names', () => {
  const entries = [{ id: 'de', names: ['Großer Hai'], skill: 'Fischen' }, { id: 'zh', names: ['生鲨鱼'], skill: '钓鱼' }];
  assert.deepEqual(search(entries, 'gross'), ['de']);
  assert.deepEqual(search(entries, 'fisch hai'), ['de']);
  assert.deepEqual(search([{ id: 'fr', names: ["Œil de bœuf"] }], 'oeil boeuf'), ['fr']);
  assert.deepEqual(search([{ id: 'fr', names: ['Épée de marin'] }], 'epee'), ['fr']);
  assert.deepEqual(search(entries, '鲨鱼'), ['zh'], 'anywhere in a Chinese name');
  assert.deepEqual(search(entries, '钓鱼 鲨'), ['zh']);
  assert.deepEqual(search(entries, '矿'), []);
});

test('search reads Japanese names: kana anywhere in a word, and ガ stays one letter', () => {
  const entries = [{ id: 'junk', names: ['ガラクタ'] }, { id: 'shark', names: ['生のサメ'], skill: '釣り' }];
  assert.equal(fold('ガラクタ'), 'ガラクタ');
  assert.deepEqual(search(entries, 'ラク'), ['junk']);
  assert.deepEqual(search(entries, 'サメ'), ['shark']);
  assert.deepEqual(search(entries, '釣り 生'), ['shark']);
  assert.deepEqual(search(entries, 'カ'), [], 'カ is not ガ');
});

test('search takes the skill name too, alone or with a name', () => {
  const entries = [
    { id: 'iron', names: ['Iron', 'Iron Ore'], skill: 'Mining' },
    { id: 'copper', names: ['Copper', 'Copper Ore'], skill: 'Mining' },
    { id: 'shark', names: ['Shark', 'Raw Shark'], skill: 'Fishing' },
  ];
  assert.deepEqual(search(entries, 'mining'), ['iron', 'copper']);
  assert.deepEqual(search(entries, 'min cop'), ['copper']);
  assert.deepEqual(search(entries, 'fish'), ['shark']);
  assert.deepEqual(search(entries, 'mining shark'), []);
});

test('searchIn over a kept index finds what search finds, query by query', () => {
  const entries = [
    { id: 'iron', names: ['Iron', 'Iron Ore'], skill: 'Mining' },
    { id: 'goblin', names: ['Goblin Village', 'Grasslands', 'Golbin', 'Bones'], skill: 'Fought at' },
    { id: 'cafe', names: ['Café Ómnibus'] },
  ];
  const index = searchIndex(entries);
  for (const q of ['', 'i', 'iron o', 'min', 'gol', 'bones', 'fought gob', 'cafe omni', 'x']) assert.deepEqual(searchIn(index, q), search(entries, q), q);
  assert.deepEqual(searchIn(index, 'cafe'), ['cafe']);
  assert.deepEqual(searchIndex(undefined), []);
});

test('crosslinks: split into text and links, targets checked', () => {
  assert.deepEqual(splitLinks('See [[ch:stores|the table]] and [[tab:places|Places]].'), [
    { text: 'See ' }, { kind: 'ch', id: 'stores', text: 'the table' }, { text: ' and ' }, { kind: 'tab', id: 'places', text: 'Places' }, { text: '.' },
  ]);
  assert.deepEqual(splitLinks('no links'), [{ text: 'no links' }]);
  assert.deepEqual(splitLinks('[[guide:zone|Zones]]'), [{ kind: 'guide', id: 'zone', text: 'Zones' }]);
  assert.deepEqual(splitLinks('[[broken|x]]'), [{ text: '[[broken|x]]' }]);
  assert.equal(linkTargetExists('ch', 'lands', []), true);
  assert.equal(linkTargetExists('ch', 'nope', []), false);
  assert.equal(linkTargetExists('guide', 'zone', ['zone']), true);
  assert.equal(linkTargetExists('tab', 'resources', []), true);
  assert.equal(linkTargetExists('url', 'x', []), false);
});

test('v7 saves get charting and unread marks, the rest kept', () => {
  const v7 = { v: 7, landHexes: 1, waterHexes: 0, backfilled: true, ship: null, shipChecked: true, stores: { food: 0, fuel: 0 }, kitGiven: true, hold: [], unlockNotice: [], journal: { found: { a: ['1,1'] }, missed: {}, places: {}, guides: ['zone'] } };
  const { save, report } = loadSave(JSON.stringify(v7));
  assert.deepEqual(report.applied, upTo(7));
  assert.deepEqual(save.journal, { found: { a: ['1,1'] }, missed: {}, places: {}, guides: ['zone'], charted: [], freeUsed: 0, unread: {}, golbin: false, ports: {}, opened: true });
});

test('the golbin\'s purse is given once: the flag survives a save, junk reads as not given', () => {
  const save = defaultSave();
  assert.equal(save.journal.golbin, false);
  save.journal.golbin = true;
  assert.equal(loadSave(serializeSave(save)).save.journal.golbin, true);
  assert.equal(cleanJournal({ golbin: 'yes' }).golbin, false);
  assert.ok(GOLBIN_GIFT.gp > 0 && GOLBIN_GIFT.items.every((x) => x.id.includes(':') && x.quantity > 0));
});

test('charting: once per action, junk cleaned, free charts counted', () => {
  const j = emptyJournal();
  assert.equal(chart(j, 'melvorD:Iron'), true);
  assert.equal(chart(j, 'melvorD:Iron'), false);
  assert.deepEqual(cleanJournal({ charted: ['a', 'a', 5, ''], freeUsed: 9 }).charted, ['a']);
  assert.equal(cleanJournal({ freeUsed: 9 }).freeUsed, FREE_CHART_LEVELS.length);
  assert.equal(freeChartsLeft(29, 0, FREE_CHART_LEVELS), 0);
  assert.equal(freeChartsLeft(50, 0, FREE_CHART_LEVELS), 2);
  assert.equal(freeChartsLeft(60, 0, FREE_CHART_LEVELS), 4, 'all four by Voyage 60 (the balance pass)');
  assert.equal(freeChartsLeft(99, 3, FREE_CHART_LEVELS), 1);
  assert.equal(freeChartsLeft(30, 2, FREE_CHART_LEVELS), 0);
  // One per 3 weeks of the work, whatever the action's length (build .210; was 1 in 20,000 by Voyage level).
  assert.equal(Math.round(1 / chartChance(3000)), 604800);
  assert.equal(Math.round(1 / chartChance(60000)), 30240);
  assert.equal(chartChance(-1), 0);
  assert.equal(Object.keys(CHART_ITEMS).length, 6);
});

test('unread marks: new stays new, updated, read, oldest dropped, junk cleaned', () => {
  const j = emptyJournal();
  markUnread(j, 'a:x', 'new', 3);
  markUnread(j, 'a:x', 'more', 3);
  assert.equal(j.unread['a:x'], 'new');
  markUnread(j, 'a:y', 'more', 3);
  markUnread(j, 'p:combat|z', 'new', 3);
  markUnread(j, 'g:zone', 'new', 3);
  assert.deepEqual(Object.keys(j.unread), ['a:y', 'p:combat|z', 'g:zone']);
  assert.equal(unreadCount(j, 'a:'), 1);
  assert.equal(unreadCount(j), 3);
  assert.equal(markRead(j, 'a:y'), true);
  assert.equal(markRead(j, 'a:y'), false);
  assert.deepEqual(cleanJournal({ unread: { 'a:x': 'more', 'q:x': 'new', 'g:': 'new', 'g:zone': 'old' } }).unread, { 'a:x': 'more' });
});

test('the chart and the Manifest come first, so chapter spreads start at 1', async () => {
  const { chapterSpread, howSpreads, FIRST_SPREADS } = await import('../src/journal-model.mjs');
  assert.equal(FIRST_SPREADS, 1);
  assert.deepEqual([0, 1, 2, 3, 15].map(chapterSpread), [1, 1, 2, 2, 8]);
  assert.equal(howSpreads(16), 9);
  assert.equal(howSpreads(15), 9);
  assert.equal(howSpreads(0), 1);
});

test('islands reached and ports used (phase 4 wrap-up): place kinds, port deeds counted and cleaned', async () => {
  const jm = await import('../src/journal-model.mjs');
  const save = defaultSave();
  assert.equal(jm.addPlace(save.journal, 'island', 'mainland', 15, 9), true);
  assert.equal(jm.notePort(save.journal, 'BeginningPort', 'load', 17, 13), true);
  assert.equal(jm.notePort(save.journal, 'BeginningPort', 'load', 17, 13), false, 'one place, two loads');
  jm.notePort(save.journal, 'BeginningPort', 'chart', 17, 13);
  assert.deepEqual(save.journal.ports, { BeginningPort: { load: 2, chart: 1 } });
  assert.deepEqual(jm.placesOf(save.journal, 'port'), [{ id: 'BeginningPort', q: 17, r: 13 }]);
  assert.deepEqual(loadSave(serializeSave(save)).save, save);
  assert.deepEqual(cleanJournal({ ports: { A: { load: 2, nope: 3, deliver: -1 }, B: { take: 'x' }, '': { load: 1 } } }).ports, { A: { load: 2 } });
  assert.deepEqual(cleanJournal({ places: { 'island|frost': '20,26', 'port|A': '1,1' } }).places, { 'island|frost': '20,26', 'port|A': '1,1' });
});

test('roman folios go past xvi', async () => {
  const { roman, JOURNAL_CHAPTERS } = await import('../src/journal-model.mjs');
  assert.deepEqual([1, 4, 9, 14, 16, 17, 19, 20, 24, 40].map(roman), ['i', 'iv', 'ix', 'xiv', 'xvi', 'xvii', 'xix', 'xx', 'xxiv', 'xl']);
  for (let i = 1; i <= JOURNAL_CHAPTERS.length + 4; i++) assert.match(roman(i), /^[ivxl]+$/);
  assert.equal(roman(0), '0');
});

test('cargo, markets, notices and planning live in the Guide, written at their first moment', () => {
  for (const id of ['cargo', 'markets', 'notices', 'planning']) {
    assert.ok(!JOURNAL_CHAPTERS.includes(id), id);
    assert.equal(JOURNAL_WRITTEN[id], undefined, id);
  }
  assert.deepEqual(Object.keys(JOURNAL_GUIDE_SECTIONS).sort(), ['board', 'cargo', 'market', 'planning', 'routes', 'rumour']);
  for (const id of Object.keys(JOURNAL_GUIDE_SECTIONS)) assert.ok(JOURNAL_GUIDES.includes(id), id);
  // Every section of the old notices chapter lands on exactly one page.
  const notices = Object.values(JOURNAL_GUIDE_SECTIONS).filter((g) => g.from === 'NOTICES').flatMap((g) => g.sections).sort();
  assert.deepEqual(notices, ['CHARTS', 'ONE', 'RUMOURS', 'TASKS']);
});

test('prose marks: points, ledgers and notes among paragraphs', async () => {
  const { proseBlocks } = await import('../src/journal-model.mjs');
  assert.deepEqual(proseBlocks(['Lead.', '- one', '- two', '| Kind | Pays |', '| Fish | 140 |', '| Ore | 60 |', '> A note.', '', 'After.']), [
    { kind: 'p', text: 'Lead.' },
    { kind: 'points', items: ['one', 'two'] },
    { kind: 'table', head: ['Kind', 'Pays'], rows: [['Fish', '140'], ['Ore', '60']] },
    { kind: 'note', text: 'A note.' },
    { kind: 'p', text: 'After.' },
  ]);
  assert.deepEqual(proseBlocks(['A - B is not a point', 'x | y']), [{ kind: 'p', text: 'A - B is not a point' }, { kind: 'p', text: 'x | y' }]);
  assert.deepEqual(proseBlocks(undefined), []);
});

test('prose marks: a crosslink in a ledger cell keeps its bar', async () => {
  const { proseBlocks } = await import('../src/journal-model.mjs');
  const [t] = proseBlocks(['| Setting | What it does |', "| Timed travel off | Instant again ([[ch:clock|The ship's clock]]) |"]);
  assert.deepEqual(t.rows, [['Timed travel off', "Instant again ([[ch:clock|The ship's clock]])"]]);
});

test('folksLines: a {folks} line shows only with Folks on, its mark gone', () => {
  const lines = ['- Trade says so.', '- {folks} Folks here names them.', 'Plain.'];
  assert.deepEqual(folksLines(lines, false), ['- Trade says so.', 'Plain.']);
  assert.deepEqual(folksLines(lines, true), ['- Trade says so.', '- Folks here names them.', 'Plain.']);
  assert.deepEqual(folksLines(['{folks} Alone.'], true), ['Alone.']);
  // {wf:<name>}: a Worker Folks feature its API reports (build .423).
  const wf = ['A.', '- {wf:orders} Orders.', '{wf:sev} Severance.'];
  assert.deepEqual(folksLines(wf, true, { orders: true }), ['A.', '- Orders.']);
  assert.deepEqual(folksLines(wf, true), ['A.'], 'an older Worker Folks reports none');
  assert.deepEqual(folksLines(wf, false, { orders: true, sev: true }), ['A.'], 'nothing of Folks with Folks off');
  // Hiring XP: the rate at the Hiring level (Worker Folks API v18) replaces the flat table, never both.
  const xp = ['{wf:xp} Flat.', '{wf:xpnow} At your level.'];
  assert.deepEqual(folksLines(xp, true, { xp: false, xpnow: true }), ['At your level.']);
  assert.deepEqual(folksLines(xp, true, { xp: true, xpnow: false }), ['Flat.']);
});

test('the Abyss chapter is shown only with Into the Abyss', async () => {
  const { shownChapters } = await import('../src/journal-model.mjs');
  const base = { adventure: false, folks: true, help: true, encounters: true };
  assert.ok(!shownChapters({ ...base, ita: false }).includes('abyss'), 'without the expansion');
  assert.ok(!shownChapters().includes('abyss'), 'nothing known: no Abyss');
  assert.ok(shownChapters({ ...base, ita: true }).includes('abyss'), 'with the expansion');
  // The other chapters are untouched by it.
  assert.deepEqual(shownChapters({ ...base, ita: true }).filter((c) => c !== 'abyss'), shownChapters({ ...base, ita: false }));
  assert.ok(JOURNAL_WRITTEN.abyss.sections.length > 1, 'written in sections');
  // The old gates hold: Adventure, the crew, the bands.
  assert.ok(!shownChapters({ ...base, ita: true }).includes('adventure'));
  assert.ok(!shownChapters({ ...base, folks: false }).includes('crew'));
  assert.ok(!shownChapters({ ...base, encounters: false }).includes('encounters'));
  assert.deepEqual(shownChapters({}), JOURNAL_CHAPTERS.filter((c) => c === 'crafts' || JOURNAL_WRITTEN[c] !== undefined && c !== 'abyss' && c !== 'adventure' && c !== 'encounters'));
});

test('itaLines: an {ita} line shows only with Into the Abyss, and with {folks} after it needs Folks too', async () => {
  const { itaLines } = await import('../src/journal-model.mjs');
  const lines = ['Plain.', '- {ita} Through the portal.', '{ita} {folks} Folks there.', '> {ita} A note.'];
  assert.deepEqual(itaLines(lines, false), ['Plain.']);
  assert.deepEqual(itaLines(lines, true), ['Plain.', '- Through the portal.', '{folks} Folks there.', '> A note.']);
  assert.deepEqual(folksLines(itaLines(lines, true), false), ['Plain.', '- Through the portal.', '> A note.']);
  assert.deepEqual(folksLines(itaLines(lines, true), true), ['Plain.', '- Through the portal.', 'Folks there.', '> A note.']);
  assert.deepEqual(folksLines(itaLines(['- {ita} {wf:maps} On the Abyss.'], true), true, { maps: true }), ['- On the Abyss.']);
  assert.deepEqual(folksLines(itaLines(['- {ita} {wf:maps} On the Abyss.'], true), true), [], 'an older Worker Folks keeps no map');
});

test('no Abyss in a line a player without Into the Abyss reads, in every language', async () => {
  const { readFileSync } = await import('node:fs');
  const { itaLines } = await import('../src/journal-model.mjs');
  // The names the Abyss goes by in each language; the Abyss's own chapter, its twins and its {ita} lines are the
  // only places they may stand in the book's texts.
  const WORDS = { en: /Abyss|Eternal Darkness/, de: /Abgrund|Ewige Dunkelheit/, fr: /Abysse|abyss|Ténèbres éternelles/, ja: /深淵|永遠の闇/, 'zh-CN': /深渊|永恒黑暗/, 'zh-TW': /深淵|永暗/ };
  const noItaTwin = new Set(['MOD_VOY_JOURNAL_CH_WEATHER_RARE_BODY']);
  for (const [lang, word] of Object.entries(WORDS)) {
    const d = JSON.parse(readFileSync(new URL(`../languages/${lang}.json`, import.meta.url), 'utf8'));
    for (const [k, v] of Object.entries(d)) {
      if (!k.startsWith('MOD_VOY_JOURNAL_') || k.startsWith('MOD_VOY_JOURNAL_CH_ABYSS_') || k.startsWith('MOD_VOY_JOURNAL_ABYSS_') || noItaTwin.has(k)) continue;
      for (const l of itaLines(v.split('\n'), false)) assert.doesNotMatch(l, word, `${lang} ${k}`);
    }
  }
});

test('raids, road moments and cairns in the Bands chapter: every line needs Worker Folks, in every language', async () => {
  const { readFileSync } = await import('node:fs');
  for (const lang of ['en', 'de', 'fr', 'zh-CN', 'zh-TW']) {
    const json = JSON.parse(readFileSync(new URL(`../languages/${lang}.json`, import.meta.url), 'utf8'));
    for (const sec of ['RAIDS', 'MOMENTS', 'CAIRNS']) {
      const lines = json[`MOD_VOY_JOURNAL_CH_ENCOUNTERS_${sec}_BODY`].split('\n');
      assert.ok(lines.length >= 4, `${lang} ${sec}`);
      assert.deepEqual(folksLines(lines, false), [], `${lang} ${sec}: gone without Worker Folks`);
      assert.equal(folksLines(lines, true).length, lines.length);
    }
  }
});

test('a point\'s short lead-in is bold: up to 3 words before ":", up to 6 Chinese characters before "：" (build .722)', () => {
  assert.equal(boldLeads('<li>A win: their purse</li>'), '<li><b>A win</b>: their purse</li>');
  assert.equal(boldLeads('<li>Une ferme\u00a0: quand</li>'), '<li><b>Une ferme\u00a0</b>: quand</li>');
  assert.equal(boldLeads('<li>A card leans on its skill: +1</li>'), '<li>A card leans on its skill: +1</li>');
  assert.equal(boldLeads('<li>胜利：拿到钱袋</li>'), '<li><b>胜利</b>：拿到钱袋</li>');
  assert.equal(boldLeads('<li>迷路的旅人：送他过去</li>'), '<li><b>迷路的旅人</b>：送他过去</li>');
  assert.equal(boldLeads('<li>卡牌依赖其技能：+1</li>'), '<li>卡牌依赖其技能：+1</li>', '7 characters: a sentence');
  assert.equal(boldLeads('<li>农舍，当其低于时：歇一晚</li>'), '<li>农舍，当其低于时：歇一晚</li>', 'a comma inside');
  assert.equal(boldLeads('<li>A plain line.</li>'), '<li>A plain line.</li>');
});

test('the Bands chapter bolds the same points in every language as in English', async () => {
  const { readFileSync } = await import('node:fs');
  const read = (lang) => JSON.parse(readFileSync(new URL(`../languages/${lang}.json`, import.meta.url), 'utf8'));
  const en = read('en');
  const keys = Object.keys(en).filter((k) => /^MOD_VOY_JOURNAL_CH_ENCOUNTERS_\w+_BODY$/.test(k));
  const marks = (json, k) => folksLines(json[k].split('\n'), true).filter((l) => l.startsWith('- '))
    .map((l) => boldLeads(`<li>${l.slice(2)}`).startsWith('<li><b>'));
  assert.ok(keys.length >= 10);
  assert.ok(keys.some((k) => marks(en, k).includes(true)));
  for (const lang of ['de', 'fr', 'zh-CN', 'zh-TW']) {
    const json = read(lang);
    for (const k of keys) assert.deepEqual(marks(json, k), marks(en, k), `${lang} ${k}`);
  }
});

test('Abyss hexes are kept apart from world hexes with the same numbers', () => {
  const j = { ...emptyJournal(), found: {}, missed: {}, places: {} };
  assert.equal(addFound(j, 'a', 2, 3, { q: 0, r: 0 }, 5), 'new');
  assert.equal(addFound(j, 'a', 2, 3, { q: 0, r: 0 }, 5, 'abyss'), 'more');
  assert.deepEqual(j.found.a, ['2,3', 'a:2,3']);
  assert.deepEqual(parseHex('a:2,3'), { q: 2, r: 3, m: 'abyss' });
  assert.deepEqual(parseHex('2,3'), { q: 2, r: 3 });
  assert.equal(parseHex('a:x,3'), undefined);
  assert.equal(addMiss(j, 'a', 2, 3, 5, 'abyss'), false);
  assert.equal(addMiss(j, 'a', 4, 4, 5, 'abyss'), true);
  assert.deepEqual(j.missed.a, ['a:4,4']);
  assert.equal(addPlace(j, 'poi', 'x', 1, 1, 'abyss'), true);
  assert.equal(j.places['poi|x'], 'a:1,1');
  // Past the limit an Abyss find never sorts against the world start: its numbers mean nothing there.
  for (let i = 0; i < 6; i++) addFound(j, 'b', 10 + i, 0, { q: 0, r: 0 }, 3, 'abyss');
  assert.equal(j.found.b.length, 3);
  assert.ok(j.found.b.includes('a:15,0'));
  const near = byDistance(['a:0,1', '0,2', '5,5'], { q: 0, r: 0 });
  assert.deepEqual(near[near.length - 1], { q: 0, r: 1, m: 'abyss', distance: Infinity });
});

test('a trade at a port used is found on the port, per map', () => {
  const j = emptyJournal();
  assert.equal(portAt(j, 17, 13), undefined);
  addPlace(j, 'trade', '17,13', 17, 13);
  assert.equal(portAt(j, 17, 13), undefined);
  addPlace(j, 'port', 'BeginningPort', 17, 13);
  assert.equal(portAt(j, 17, 13), 'BeginningPort');
  assert.equal(portAt(j, 17, 13, 'abyss'), undefined);
});

test('a chart asks for the abyssal level too', () => {
  const skill = { level: 99, abyssalLevel: 10 };
  assert.equal(levelsMet({ level: 80 }, skill), true);
  assert.equal(levelsMet({ level: 1, abyssalLevel: 20 }, skill), false);
  assert.equal(levelsMet({ level: 1, abyssalLevel: 10 }, skill), true);
  assert.equal(levelsMet({ level: 1, abyssalLevel: 1 }, { level: 99 }), false);
});

test('folksTips: a tip takes its numbers, and one nobody fills is left out', () => {
  const texts = { MOD_WF_TIP_1: 'Pay them.', MOD_WF_TIP_1_HEAD: 'Wages', MOD_WF_TIP_9: 'It costs ${severance} more, ${apology} to skip.', MOD_WF_TIP_12: 'What it holds:', MOD_WF_TIP_13: 'Paths.' };
  const text = (k) => texts[k];
  assert.deepEqual(folksTips(text, { severance: '25%', apology: '×2' }), [{ head: 'Wages', body: 'Pay them.' }, { head: '', body: 'It costs 25% more, ×2 to skip.' }, { head: '', body: 'Paths.' }]);
  assert.deepEqual(folksTips(text).map((x) => x.body), ['Pay them.', 'Paths.'], 'without the numbers no raw ${…} is shown');
});
