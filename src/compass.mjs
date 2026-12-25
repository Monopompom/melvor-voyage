// The Wayfinder's Compass: a free item that gives a vague reading (hot/warm/cold/freezing plus a
// direction) toward the nearest place a locked skill works, known or not. It never names a hex. Readings prefer
// the player's own landmass; when the only target is overseas the reading says so. Needs the item in the bank.
// Granted once per character with a starter purse and a one-time welcome popup; sellable for 1 GP and sold again by
// the shop (data/package.json). Hidden while the table is not trusted (relaxed mode) or rules are off.
// Grows with the Voyage skill (phase 3a): level 1 is temperature and direction, later levels add the hex count and
// then the name of the place (voyage-model.mjs COMPASS_LEVELS). Readings are memoised without the level; the level is
// applied when a reading is put into words (`describe`). Level 80 adds a reading toward the nearest place you have never
// stood on (`unvisited`), and 110 (Throne of the Herald) the time the trip there takes, while travel is timed.
//
// "Once" is decided by the compass's own TimesFound stat, which lives in the game save. Character storage is only a
// second record: the loader saves it for mods installed through the Mod Manager, and a Creator Toolkit zip lost it
// on every reload (build .16 granted a compass and the popup on each load).

// Modal buttons: confirm green, cancel blue outline (the game's default cancel is red; grey means disabled).
const SWAL_CLASS = { popup: 'voyage-ui', confirmButton: 'btn btn-success m-1', cancelButton: 'btn btn-outline-info m-1' };

const ITEM_ID = 'voyage:Wayfinder_Compass';
const SAVE_KEY = 'save';
const SAVE_VERSION = 1;
/**
 * Starter purse, given with the compass. A new character has 0 GP and every trading place is two hexes from the
 * start. The cheapest way to trade costs 754 GP: survey "A New Start" (14,10), walk there, and it touches Old
 * Village and Farmers Market. 2,500 GP leaves room for a roundabout route: Old Village 1,090, Farmers Market 1,420,
 * Beginning Port 1,620, Harvest Haven Farm 2,213 by the cheapest path (AoD data, 15 Oct 2026).
 */
const STARTER_GP = 2500;

/** Reading words, coldest last; also the CSS class suffix (voyage-compass-<word>) and the key MOD_VOY_COMPASS_WORD_<WORD>. */
const WORDS = ['hot', 'warm', 'cold', 'freezing'];

export function install(ctx, { state, rules, terrainMod, model, helpLayout, shortNumber, log }) {
  const money = (n) => (typeof shortNumber === 'function' ? shortNumber(n) : numberWithCommas(n)); // a money figure in the short form (4.7M)
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // Player-facing text comes from languages/<code>.json (Translatable text).
  const hexes = (n) => templateLangString(n === 1 ? 'MOD_VOY_HEXES_ONE' : 'MOD_VOY_HEXES_MANY', { count: `${n}` });
  const dirWord = (dir) => (dir ? getLangString(`MOD_VOY_DIR_${dir}`) : '');
  const wordText = (w) => getLangString(`MOD_VOY_COMPASS_WORD_${w.toUpperCase()}`);
  const wordHtml = (w) => `<b class="voyage-compass-${w}">${esc(wordText(w))}</b>`;
  const load = () => {
    try {
      const raw = ctx.characterStorage.getItem(SAVE_KEY);
      if (raw && typeof raw === 'object' && raw.v === SAVE_VERSION) return raw;
    } catch (e) { log('storage read failed', e); }
    return { v: SAVE_VERSION, compassGiven: false };
  };
  const store = (save) => { try { ctx.characterStorage.setItem(SAVE_KEY, save); } catch (e) { log('storage write failed', e); } };

  const item = () => { try { return game.items.getObjectByID(ITEM_ID); } catch { return undefined; } };
  const owned = () => { try { const it = item(); return it !== undefined && game.bank.hasItem(it); } catch { return false; } };

  const word = (distance) => (distance <= 2 ? 'hot' : distance <= 5 ? 'warm' : distance <= 10 ? 'cold' : 'freezing');

  /** One map's table (undefined: the world map's), whichever is shown. */
  const terrainOf = (m) => (state.terrain?.for === undefined ? state.terrain : state.terrain.for(m));
  /**
   * Reading toward the nearest of `candidates` passing `ok`, same landmass first. Only candidates on your own map count:
   * the compass points across a map, never across the portal.
   */
  const readingTo = (candidates, pos, ok = () => true) => {
    if (pos === undefined || state.terrain === undefined || candidates.length === 0) return undefined;
    const m = state.mOf(pos);
    const t = terrainOf(m);
    const mine = (rec) => state.mOf(rec) === m && ok(rec);
    const mass = t.landmass(pos.q, pos.r);
    const same = mass === undefined ? undefined : terrainMod.nearestIn(candidates, pos, (rec) => mine(rec) && t.landmass(rec.q, rec.r) === mass);
    const found = same ?? terrainMod.nearestIn(candidates, pos, mine);
    if (found === undefined) return undefined;
    return { word: word(found.distance), dir: terrainMod.directionLabel(pos, found.hex), distance: found.distance, target: found.hex, across: same === undefined && mass !== undefined };
  };

  const voyageLevel = () => { try { return game.skills.getObjectByID(model.SKILL_ID)?.level ?? 1; } catch { return 1; } };

  /** The target's name for the top compass stage: its POI (discovered or not), its area or dungeon, else its terrain. */
  const placeName = (rec) => {
    if (rec === undefined) return undefined;
    try {
      // Read on the record's own map (the Abyss's records carry `m`).
      const map = state.mOf(rec) === 'abyss' ? state.abyss?.map : game.cartography?.worldMaps.getObjectByID('melvorAoD:Melvor');
      const poi = map?.getHex(new HexCoords(rec.q, rec.r))?.pointOfInterest;
      if (poi !== undefined) return poi.name;
    } catch {}
    if (rec.area) return terrainMod.areaLabel(rec.area);
    if (rec.dungeon) return terrainMod.areaLabel(rec.dungeon);
    return terrainMod.CLASS_INFO[rec.t] === undefined ? undefined : getLangString(terrainMod.classKey(rec.t));
  };

  /**
   * The trip time to a reading's target by the game's cheapest route, memoised by place; undefined without one. Kept for
   * TIME_KEPT_MS at most: the wind turns, storms drift, a hull wears or a road opens while you stand still.
   */
  const TIME_KEPT_MS = 30000;
  const timeMemo = new Map();
  const tripMs = (target) => {
    try {
      if (state.clock?.on?.() !== true || typeof state.clock.routeMs !== 'function') return undefined;
      const map = game.cartography?.activeMap;
      const from = map?.playerPosition;
      if (map === undefined || from === undefined || state.mOf(target) !== state.mOf(from)) return undefined;
      const key = `${map.id}|${from.q},${from.r}|${target.q},${target.r}|${state.terrain?.version}|${state.land?.speed?.()}|${state.gear?.pace?.()}|${state.weather?.key?.() ?? ''}|${state.weather?.windKey?.() ?? ''}`;
      const kept = timeMemo.get(key);
      if (kept !== undefined && Date.now() - kept.at < TIME_KEPT_MS) return kept.ms;
      const goal = map.getHex(new HexCoords(target.q, target.r));
      const path = goal === undefined ? undefined : map.computePath(from, goal);
      const ms = Array.isArray(path) && path.length > 1 ? state.clock.routeMs(path) : undefined;
      if (timeMemo.size > 200) timeMemo.clear();
      timeMemo.set(key, { ms, at: Date.now() });
      return ms;
    } catch (e) { log('compass trip time failed', e); return undefined; }
  };

  /**
   * A reading in words for the player's Voyage level: { text, html }. Level 1: "Compass: Warm, pointing north-east."
   * Level 10 adds "4 hexes away", level 25 the place: "Compass: Warm, pointing north-east, 4 hexes away (Wet Forest)."
   */
  const describe = (reading) => {
    if (reading === undefined) return undefined;
    const detail = model.compassDetail(voyageLevel());
    const name = detail.name ? placeName(reading.target) : undefined;
    const ms = detail.time ? tripMs(reading.target) : undefined;
    const parts = {
      dir: dirWord(reading.dir),
      steps: detail.steps ? templateLangString('MOD_VOY_COMPASS_STEPS', { hexes: hexes(reading.distance) }) : '',
      place: name ? templateLangString('MOD_VOY_COMPASS_PLACE', { name }) : '',
      time: Number.isFinite(ms) && ms > 0 ? templateLangString('MOD_VOY_COMPASS_TIME', { time: state.clock.duration(ms) }) : '',
      across: reading.across ? getLangString('MOD_VOY_COMPASS_ACROSS') : '',
    };
    // The html escapes everything but the coloured word, which goes in through a marker. `bare`: the same from the word
    // on, without the "Compass:" label, for a line that names the compass itself.
    const MARK = '\u0001';
    const safe = esc(templateLangString('MOD_VOY_COMPASS_READING', { ...parts, word: MARK }));
    const line = (s) => `<span class="voyage-compass-line">${s.replace(MARK, wordHtml(reading.word))}</span>`;
    // `word` (build .282): the warmth word alone, for a tooltip that colours it.
    return { text: templateLangString('MOD_VOY_COMPASS_READING', { ...parts, word: wordText(reading.word) }), word: wordText(reading.word), html: line(safe), bare: line(safe.slice(Math.max(0, safe.indexOf(MARK)))) };
  };

  const memo = new Map();
  let memoKey = '';
  const readingFor = (skillId, pos) => {
    if (pos === undefined || state.terrain === undefined) return undefined;
    // Zones on: toward where something at your level works (gate.mjs skillTargets), kept out of the memo below.
    const targets = state.skillTargets?.(skillId);
    if (targets !== undefined) return readingTo(targets, pos);
    const key = `${state.settings.strictness()}`;
    if (key !== memoKey) { memo.clear(); memoKey = key; }
    const k = `${skillId}@${terrainMod.hexKey(pos.q, pos.r, state.mOf(pos))}`;
    if (memo.has(k)) return memo.get(k);
    const opts = state.ruleOpts({ all: true });
    // The position's own map: its table, and its rules (Harvesting follows the Abyss's veins there).
    const m = state.mOf(pos);
    const r = readingTo(terrainMod.candidatesFor(terrainOf(m), rules, skillId, m), pos, (rec) => rules.allowedAt(skillId, rec, opts));
    memo.set(k, r);
    return r;
  };

  /**
   * Level 80: a reading toward the nearest place (a point of interest) on your map you have never stood on, found or
   * not. Undefined below the level, without the compass, or once you have stood on every one.
   */
  const unvisited = (pos) => {
    try {
      if (pos === undefined || voyageLevel() < model.COMPASS_LEVELS.unknown) return undefined;
      const m = state.mOf(pos);
      const map = m === 'abyss' ? state.abyss?.map : game.cartography?.worldMaps.getObjectByID('melvorAoD:Melvor');
      const pois = map?.pointsOfInterest?.allObjects ?? [];
      const bits = model.visitedOn(game.skills.getObjectByID(model.SKILL_ID)?.record, m);
      const recs = [];
      for (const poi of pois) {
        const h = poi?.hex;
        if (h === undefined || model.isVisited(bits, h.q, h.r)) continue;
        recs.push(terrainMod.at(h, m));
      }
      return readingTo(recs, pos);
    } catch (e) { log('unvisited reading failed', e); return undefined; }
  };

  const available = () => state.active() && owned();
  state.compass = {
    owned,
    available,
    readingFor: (skillId, pos) => (available() ? readingFor(skillId, pos) : undefined),
    readingTo: (hexes, pos) => (available() ? readingTo(hexes, pos) : undefined),
    unvisited: (pos) => (available() ? unvisited(pos) : undefined),
    describe,
    /** voyageDev.welcome(): the welcome popup again, without a purse. */
    welcome: (purse = 0) => { const it = item(); if (it !== undefined) popup(it, purse); },
  };
  state.listeners.push(() => { memo.clear(); timeMemo.clear(); });

  /**
   * The first-steps band. Where skills are bought (Adventure) every skill starts locked and there is nothing to sell,
   * so the first coins come from combat: name the nearest area that pays, with its road (user report, 15 Oct 2026: a
   * player who wanders off spends the purse before finding one). Elsewhere: get to a trading place.
   */
  const firstSteps = (purse) => {
    const purseLine = purse > 0 ? [{ html: templateLangString('MOD_VOY_WELCOME_PURSE', { gp: money(purse) }), cls: 'text-success' }] : [];
    const trade = { head: getLangString('MOD_VOY_WELCOME_HEAD_FIRST'), body: [{ html: getLangString('MOD_VOY_WELCOME_TRADE') }, getLangString('MOD_VOY_WELCOME_TRADE_WHERE'), ...purseLine] };
    try {
      if (game.currentGamemode?.allowSkillUnlock !== true || !state.settings.combat()) return trade;
      const pos = state.position();
      const road = pos === undefined ? undefined : state.trader?.combatRoad(pos);
      if (road === undefined || road.area === undefined) return trade;
      const steps = road.path.length - 1;
      const dir = dirWord(terrainMod.directionLabel(pos, road.path[0]));
      const at = (() => { try { const o = road.path[0].to_oddq(); return `${o.col},\u00a0${o.row}`; } catch { return `${road.path[0].q},\u00a0${road.path[0].r}`; } })();
      return { head: getLangString('MOD_VOY_WELCOME_HEAD_FIRST'), body: [
        { html: getLangString('MOD_VOY_WELCOME_COMBAT') },
        { table: { cols: [getLangString('MOD_VOY_WELCOME_COL_FIGHT'), ''], rows: [
          { cells: [getLangString('MOD_VOY_WELCOME_ROW_AREA'), road.area.name] },
          { cells: [getLangString('MOD_VOY_WELCOME_ROW_HEX'), `(${at})`] },
          { cells: [getLangString('MOD_VOY_WELCOME_ROW_WAY'), `${hexes(steps)} ${dir}`.trim()] },
          { cells: [getLangString('MOD_VOY_WELCOME_ROW_ROAD'), templateLangString('MOD_VOY_ENC_GP', { gp: money(road.gp) })] },
        ] } },
        { html: getLangString('MOD_VOY_WELCOME_COMBAT_LINE') },
        getLangString('MOD_VOY_WELCOME_TRADE_WHERE'),
        ...purseLine,
      ] };
    } catch (e) { log('first steps failed', e); return trade; }
  };
  /** The journal's Adventure chapter shows the same band, worked out from where you stand now. */
  state.compass.firstSteps = firstSteps;

  /**
   * The welcome, in the help-popup layout: what you found (a compass and a journal),
   * land, first steps, the compass, the journal. One picture: the compass in the title. "Open the journal" is
   * navigation (blue outline) beside the green "Got it".
   */
  const popup = (it, purse) => {
    try {
      const journal = state.journal;
      let from;
      journal?.learn('compass', true);
      const sections = [
        { body: [{ html: getLangString(journal !== undefined ? 'MOD_VOY_WELCOME_FOUND_BOTH' : 'MOD_VOY_WELCOME_FOUND_COMPASS'), cls: 'text-center' }] },
        { head: getLangString('MOD_VOY_WELCOME_HEAD_LAND'), body: [getLangString('MOD_VOY_WELCOME_LAND'), { html: getLangString('MOD_VOY_WELCOME_SURVEY') }] },
        firstSteps(purse),
        { head: getLangString('MOD_VOY_PAGE_COMPASS_TITLE'), body: [
          getLangString('MOD_VOY_WELCOME_COMPASS'),
          { html: templateLangString('MOD_VOY_WELCOME_SCALE', { scale: WORDS.map(wordHtml).join(' ·\u00a0') }) },
          { html: getLangString('MOD_VOY_WELCOME_SHARPEN') },
        ] },
      ];
      if (journal !== undefined) sections.push({ head: getLangString('MOD_VOY_JOURNAL_TITLE'), body: [getLangString('MOD_VOY_WELCOME_JOURNAL'), { html: getLangString('MOD_VOY_WELCOME_JOURNAL_WHERE') }] });
      SwalLocale.fire({
        didRender: state.popupDidRender,
        title: getLangString('MOD_VOY_COMPASS_WELCOME_TITLE'),
        imageUrl: it.media, ...helpLayout.MSG_IMAGE, // the picture on top, as every message popup (.310, scan C-07)
        width: helpLayout.HELP_WIDTH,
        html: helpLayout.helpHtml(sections, { notice: true }),
        confirmButtonText: getLangString('MOD_VOY_BUTTON_GOT_IT'),
        showDenyButton: journal !== undefined,
        denyButtonText: getLangString('MOD_VOY_JOURNAL_OPEN'),
        customClass: (() => { const c = { ...SWAL_CLASS, denyButton: 'btn btn-outline-info m-1' }; return typeof createSwalCustomClass === 'function' ? createSwalCustomClass(c) : c; })(),
        // Where the journal's cover grows from: the button is gone once the popup closes.
        preDeny: () => { const r = Swal.getDenyButton()?.getBoundingClientRect(); from = r !== undefined && r.width > 0 ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : undefined; },
      // Opens on the Foreword, the book's first page (the user, 18 Oct 2026; the compass is in this popup already).
      }).then((result) => { if (result.isDenied) journal?.open({ chapter: 'foreword', from }); });
    } catch (e) { log('welcome popup failed', e); }
  };

  /** True when this character has ever had the compass: the game save remembers it even when storage does not. */
  const everFound = (it) => { try { return game.stats.itemFindCount(it) > 0; } catch { return false; } };

  // After the tutorial (setup.mjs afterTutorial): the purse and the welcome are for the map, which opens then.
  // The start choice (src/start.mjs, Random start) comes first: the welcome's first steps are worked out from where
  // the player then stands.
  ctx.onInterfaceReady(() => state.afterTutorial(function startThenGrant() { if (typeof state.startChoice === 'function') state.startChoice(grant); else grant(); }));
  function grant() {
    try {
      if (state.mode !== 'strict') return;
      const save = load();
      const it = item();
      if (it === undefined) { log('compass item missing; not granted'); return; }
      if (save.compassGiven || everFound(it) || owned()) {
        if (!save.compassGiven) { save.compassGiven = true; store(save); }
        return;
      }
      game.bank.addItem(it, 1, false, true, true, false, 'Voyage');
      const bankItem = game.bank.items.get(it);
      if (bankItem !== undefined && !bankItem.locked) game.bank.toggleItemLock(bankItem);
      let purse = 0;
      try { game.gp.add(STARTER_GP); purse = STARTER_GP; } catch (e) { log('starter purse failed', e); }
      save.compassGiven = true;
      store(save);
      log(`compass and ${purse} GP granted`);
      setTimeout(() => popup(it, purse), 500);
    } catch (e) { console.error('[Voyage] compass grant failed', e); }
  }
}
