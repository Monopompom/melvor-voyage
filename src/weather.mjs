// Weather (phase 5c-1; the canvas "Voyage 5c: Weather"): the game side. The rules are in
// weather-model.mjs.
//
// The season is Township's (`game.township.townData.season`), read as it is: 72 hours of game time, run offline too, a
// character with no town in Spring for ever. Each hex has its degrees; the bands turn them into fuel, rations and time
// on land (ship.mjs stepsOf puts `wx` on each step; stores-model and clock-model read it). Fall loads food better,
// Nightfall, Eclipse and Eternal Darkness are night all season, Lemon makes sea rations go further. In Winter the sea
// within two hexes of the Snowlands is ice: a layer over the terrain table (terrain.mjs setLayer), ground on foot, no
// ship enters, a ship caught in it waits for the thaw. The Voyage skill's passiveTick notices a season change, online
// and offline. The Abyss (Into the Abyss) has no seasons and no ice: a sky each wind turn instead, with its own wind
// and void squalls. The setting "Weather" off: none of it.

const SWAL_CLASS = { popup: 'voyage-ui', confirmButton: 'btn btn-success m-1' };

export function install(ctx, { state, W, shipModel, terrainMod, helpLayout, decimal, log }) {
  const t = (key, vars) => (vars === undefined ? getLangString(key) : templateLangString(key, vars));
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const offlineNow = () => { try { return game._isInOnlineLoop === false; } catch { return false; } };
  const cart = () => game.cartography;
  const map = () => cart()?.activeMap;
  const hexAt = (q, r) => { try { return map()?.getHex(new HexCoords(q, r)); } catch { return undefined; } };
  // Two maps, two kinds of weather. The world map has Township's seasons, the ice round the Snowlands, its wind and its
  // storms. The Abyss has no seasons and no ice: a sky each wind turn (weather-model SKIES: gloom, ash fall, void
  // squalls, still air), with a wind and squalls of its own on the same machinery. A record or a saved coordinate is
  // read on its own map (its `m`); what carries no map (a step, a storm asked for by its hex) is on the map shown, where
  // the player and every vessel are. The ice is the world map's alone: laid on its table, wherever the player stands.
  const world = () => state.terrain?.for?.(undefined) ?? state.terrain;
  const worldMap = () => { try { return cart()?.worldMaps?.getObjectByID(world()?.meta?.mapId) ?? map(); } catch { return map(); } };
  const worldHexAt = (q, r) => { try { return worldMap()?.getHex(new HexCoords(q, r)); } catch { return undefined; } };
  const recOf = (hex) => (hex == null ? undefined : world()?.get?.(hex.q, hex.r));
  const neighbours = (rec) => world()?.neighbours?.(rec.q, rec.r) ?? [];
  const keyOf = (h) => terrainMod.hexKey(h.q, h.r);
  /** True while the Abyss map is shown: its skies rule there, not the seasons. */
  const abyss = () => state.onAbyss?.() === true;
  /** A record or a saved coordinate of the Abyss (its `m`). */
  const ofAbyss = (x) => x?.m === 'abyss';
  /** The map shown: undefined for the world map, 'abyss' for the Abyss. */
  const mNow = () => (abyss() ? 'abyss' : undefined);
  /** One map's terrain table (the Abyss's only with Into the Abyss on). */
  const tableOf = (m) => (m === 'abyss' ? (state.abyss !== undefined ? state.terrain?.for?.('abyss') : undefined) : world());

  /** The setting "Weather" (the world map's seasons, storms, ice and wind) on and a character loaded. */
  const worldOn = () => state.settings.weather?.() !== false && state.terrain !== undefined;
  /**
   * The setting "Abyss weather" (its skies and wind; offered only with Into the Abyss, the user, 16 Dec 2026) on and a
   * character loaded. Each map follows its own switch.
   */
  const abyssOn = () => state.settings.abyssWeather?.() !== false && state.terrain !== undefined;
  /** The weather of map `m` (the map shown by default) applies. */
  const on = (m = mNow()) => (m === 'abyss' ? abyssOn() : worldOn());
  const townData = () => { try { return game.township?.townData; } catch { return undefined; } };
  const seasonObj = () => townData()?.season;
  /** Township's season order, whatever the setting (Spring without a town). */
  const rawOrder = () => { const o = seasonObj()?.order; return Number.isInteger(o) ? o : W.SPRING; };
  /** The season the rules use: Township's, or undefined with the setting off. */
  const order = () => (worldOn() && !abyss() ? rawOrder() : undefined);
  const seasonByOrder = (o) => { try { return game.township.seasons.allObjects.find((s) => s.order === o); } catch { return undefined; } };
  const seasonName = (o) => { const s = seasonByOrder(o); return s?.name ?? t(`MOD_VOY_WX_SEASON_${W.seasonKey(o).toUpperCase()}`); };
  const seasonMedia = (o) => seasonByOrder(o)?.media ?? '';

  // ---- what a step carries -------------------------------------------------------------------------------------------
  /**
   * The effects on a record for the panel and the hex box (plain ones too), or undefined with the setting off. A world
   * record follows the season; an Abyss record the sky now (its `sky` says which).
   */
  const effectsAt = (rec) => {
    if (rec === undefined || !on(ofAbyss(rec) ? 'abyss' : undefined)) return undefined;
    if (ofAbyss(rec)) { const sky = skyNow(); return sky === undefined ? undefined : W.skyEffects(sky, rec.t); }
    return W.effectsOf(rec.t, rawOrder());
  };
  /** The weather on a terrain record entered (ship.mjs stepsOf): the effects, or undefined when nothing changes. */
  const stepWeather = (rec) => {
    const wx = effectsAt(rec);
    return wx === undefined || W.isPlain(wx) ? undefined : wx;
  };

  // ---- the wind (phase 5c-2) ---------------------------------------------------------------------------------------
  // One wind over the sea from one of six sides, turning every 6 hours of game time by at most one side; it changes the
  // time of a sailed step only, so it needs Timed travel. The roll is seeded per character (the save's `wind`, rolled
  // here the first time) and follows game time (state.gameNow: the ticks run, offline and online alike; build .421).
  // The Abyss has a wind of its own (the same roll with its own seed, weather-model abyssSeed), and still air some turns.
  const winds = new Map();
  let spareSeed;
  /** A forced side for checks (dev.mjs voyageDev.wind(side)); undefined: the seeded wind. */
  let forced;
  const windSeed = () => {
    const sk = state.voyageSkill?.();
    if (sk === undefined) return undefined;
    // A newer save kept as it is (futureRaw): a seed for this session only.
    if (sk.futureRaw !== undefined) { spareSeed ??= W.newWindSeed(); return spareSeed; }
    if (!(Number.isInteger(sk.record.wind) && sk.record.wind > 0)) sk.record.wind = W.newWindSeed();
    return sk.record.wind;
  };
  /** The wind of map `m` (the map shown by default), or undefined with no character. */
  const windNow = (m = mNow()) => {
    const base = windSeed();
    if (base === undefined) return undefined;
    const seed = m === 'abyss' ? W.abyssSeed(base) : base;
    const key = m ?? 'world';
    let w = winds.get(key);
    if (w?.seed !== seed) { w = W.createWind(seed); winds.set(key, w); }
    return w;
  };
  /** The Abyss's sky at `ms` (now by default), or undefined with no character. */
  const skyNow = (ms = state.gameNow?.() ?? state.clockNow?.() ?? Date.now()) => {
    if (forcedSky !== undefined) return forcedSky;
    const base = windSeed();
    return base === undefined ? undefined : W.skyAt(base, ms);
  };
  /** Checks only (dev tools): a sky forced on the Abyss (one of weather-model SKIES), or undefined for the rolled ones. */
  let forcedSky;
  /** True when no wind blows at `ms` on the map shown (the Abyss's still air). */
  const stillAt = (ms) => abyss() && forced === undefined && !W.skyWindy(skyNow(ms));
  /** The wind applies: the setting on, Timed travel on, a character loaded. */
  const windOn = () => on() && state.timed?.() === true && windNow() !== undefined;
  /** The side the wind blows from at `ms` of game time on the map shown (undefined in still air). */
  const windAt = (ms) => (forced !== undefined ? forced : stillAt(ms) ? undefined : windNow()?.at(ms));
  /** The time factor of a sailed step (ship.mjs stepsOf: `dq`, `dr`, `vessel`) begun at `ms`; small boats feel half. */
  const windFactor = (step, ms) => {
    if (step == null) return 1;
    const heading = W.headingOf(step.dq ?? 0, step.dr ?? 0);
    const small = (step.vessel ?? 'boat') === 'boat';
    let f;
    let gap;
    if (stillAt(ms)) {
      // Still air (the Abyss): no wind fills the sails, every heading slow going.
      if (heading === undefined) return 1;
      f = W.stillFactor(small);
      gap = W.stillGap(heading);
    } else {
      const from = windAt(ms);
      if (from === undefined) return 1;
      f = W.windFactor(from, heading, small);
      gap = heading === undefined ? undefined : W.windGap(from, heading);
    }
    // The vessel's terms (round 7): sweeps and a Navigator take some of a foul wind's time off.
    let out = f;
    if (step.fx !== undefined && gap !== undefined) { try { out = state.fittings?.windWith?.(f, gap, step.fx) ?? f; } catch { out = f; } }
    // The skill tree's Running free (Into the Abyss): faster with the wind behind, slower straight into it.
    return out * runningFree(gap);
  };
  /** Running free's factor for a heading's gap to the wind (0 with it, 3 against; 1 for the rest and no tree). */
  const runningFree = (gap) => {
    if (gap !== 0 && gap !== 3) return 1;
    try { const e = state.tree?.effects?.(); return e === undefined ? 1 : state.tree.T.windFactor(e, gap === 0 ? 1 : -1); } catch { return 1; }
  };
  /** How a sailed step's heading meets the wind at `ms` (0 with it to 3 against), or undefined with no wind. */
  const windGap = (step, ms) => {
    if (!windOn()) return undefined;
    const heading = W.headingOf(step?.dq ?? 0, step?.dr ?? 0);
    if (stillAt(ms)) return W.stillGap(heading);
    const from = windAt(ms);
    return from === undefined || heading === undefined ? undefined : W.windGap(from, heading);
  };
  /**
   * The wind for the panel, strip and page: { from (a side index), side ("NW"), word ("north-west"), toward (the side it
   * blows to), msLeft (to the next turn) }, or undefined when it does not apply (in still air too).
   */
  const wind = () => {
    if (!windOn()) return undefined;
    const now = state.gameNow?.() ?? state.clockNow?.() ?? Date.now();
    const from = windAt(now);
    if (from === undefined) return undefined;
    const side = W.WIND_SIDES[from];
    return { from, side, short: t(`MOD_VOY_DIR_SHORT_${side}`), word: t(`MOD_VOY_DIR_${side}`), toward: (from + 3) % 6, msLeft: W.nextWindTurnAt(now) - now };
  };

  // ---- storms (phase 5c-3) ------------------------------------------------------------------------------------------
  // Cells of seven hexes born on open sea, drifting with the wind a hex each half-hour for 3 to 6 hours, more often in
  // Fall and Winter (weather-model stormsAt). Seeded with the wind's seed, so online, offline and the Set off popup
  // agree. A sea hex beside a port is shelter, and ice is no sea. They need the setting, not Timed travel: with it off
  // they still wear a hull (no time to lose, no push).
  // The Abyss's void squalls are its storms: born on its open sea, the odds set by each turn's sky (weather-model SKY).
  const stormGeos = new Map();
  /** Checks only (dev.mjs voyageDev.storm): a storm put down by hand, { k: -1, born, steps, q, r, m }. */
  let forcedStorm;
  /** The open sea storms are born on and the sheltered hexes, per map, terrain and ice (built once each). */
  const geo = (m = mNow()) => {
    const tr = tableOf(m);
    if (tr === undefined) return undefined;
    const ice = m === 'abyss' ? false : layered;
    const key = m ?? 'world';
    const had = stormGeos.get(key);
    if (had?.tr === tr && had.ice === ice) return had;
    const all = [...tr.all()];
    const openSea = all.filter((rec) => shipModel.isSea(rec) && rec.cloud !== true && (Number.isInteger(rec.shore) ? rec.shore : 1) >= W.STORM_OPEN_SEA).map((rec) => ({ q: rec.q, r: rec.r }));
    const sheltered = new Set();
    for (const rec of all) {
      if (!terrainMod.hasFeature(rec, 'port')) continue;
      sheltered.add(keyOf(rec));
      for (const n of tr.neighbours?.(rec.q, rec.r) ?? []) sheltered.add(keyOf(n));
    }
    const g = { tr, ice, openSea, sheltered };
    stormGeos.set(key, g);
    return g;
  };
  const stormsOn = () => on() && windNow() !== undefined;
  const stormMemo = new Map();
  /**
   * The storms of map `m` (the map shown by default) at `ms`: [{ k, q, r, toward, ends, cells: [{ q, r }] }] (cells:
   * its sea hexes, none sheltered). 'world' asks for the world map's whichever map is shown: what lies there while
   * you are on the Abyss (a Folk's boat) is under its own sky.
   */
  const stormsAt = (ms, m = mNow()) => {
    if (!on(m) || windNow(m) === undefined) return [];
    const g = geo(m);
    if (g === undefined) return [];
    const base = windSeed();
    const w = windNow(m);
    if (base === undefined || w === undefined) return [];
    // The wind a storm drifts with: the map's own (a squall born just before still air keeps drifting as it was).
    const drift = (t) => (forced !== undefined ? forced : w.at(t));
    const epoch = Math.floor(ms / W.STORM_STEP_MS);
    // The seed too: it is the character's, and two played in one sitting have different storms.
    const memoKey = `${m ?? ''}|${w.seed}|${epoch}|${m === 'abyss' ? forcedSky ?? '' : rawOrder()}|${g.ice}|${forced ?? ''}|${forcedStorm?.born ?? ''}`;
    const hit = stormMemo.get(memoKey);
    if (hit !== undefined) return hit;
    const chanceOf = m === 'abyss' ? (k) => W.skyStormChance(forcedSky ?? W.skyOfTurn(base, k)) : undefined;
    const found = W.stormsAt(w.seed, ms, rawOrder(), g.openSea, drift, chanceOf);
    const mine = forcedStorm !== undefined && (forcedStorm.m ?? 'world') === (m ?? 'world') ? W.stormPlace(forcedStorm, ms, drift) : undefined;
    if (mine !== undefined) found.push(mine);
    const out = found.map((st) => ({
      ...st,
      ...(m === 'abyss' ? { m } : {}),
      cells: W.stormHexes(st).filter((h) => { const rec = g.tr.get(h.q, h.r); return rec !== undefined && shipModel.isSea(rec) && !g.sheltered.has(keyOf(h)); }),
    })).filter((st) => st.cells.length > 0);
    if (stormMemo.size > 64) stormMemo.clear();
    stormMemo.set(memoKey, out);
    return out;
  };
  /** The storm on hex (q, r) of map `m` (the map shown by default) at `ms`, or undefined. */
  const stormAt = (q, r, ms = state.gameNow?.() ?? state.clockNow?.() ?? Date.now(), m = mNow()) => stormsAt(ms, m).find((st) => st.cells.some((h) => h.q === q && h.r === r));
  /** A sea step's storm wear factor for ship.mjs stepsOf (the hex entered now, on its own map), or undefined. */
  // The skill tree (Into the Abyss) may cut the storm's extra wear.
  const stormWear = () => { try { const e = state.tree?.effects?.(); return e === undefined ? W.STORM_WEAR : state.tree.T.stormMult(W.STORM_WEAR, e); } catch { return W.STORM_WEAR; } };
  /**
   * The storm and wind numbers the hints and the Journal print, as this player has them (the skill tree's C3 eases a
   * storm's extra wear, CK widens the wind's spread): stormWear the multiplier, stormNear and stormDeep the wear a hex in
   * percent (a sea hex wears 1, deep water 2), windWith and windInto the time with the wind and straight into it.
   */
  const hintVars = () => {
    const wear = stormWear();
    return { stormWear: decimal(wear, 2), stormNear: decimal(wear, 2), stormDeep: decimal(wear * 2, 2),
      windWith: decimal(W.WIND_FACTORS[0] * runningFree(0), 2), windInto: decimal(W.WIND_FACTORS[3] * runningFree(3), 2) };
  };
  const stepStorm = (rec) => (rec !== undefined && shipModel.isSea(rec) && stormAt(rec.q, rec.r, undefined, ofAbyss(rec) ? 'abyss' : undefined) !== undefined ? stormWear() : undefined);
  /**
   * The schedule's storm (clock-model routeTicks `stormOf`): a sea step (`q`, `r`: the hex entered) entered at `ms` in
   * a storm takes ×1.5 the time, and some storms push you a hex downwind (one calm hex more). A step carries no map: it
   * is on the map shown (a voyage never crosses the portal).
   */
  const stormStep = (step, ms) => {
    if (step == null || step.fastTravel === true || step.sea !== true || !Number.isInteger(step.q)) return undefined;
    const m = ofAbyss(step) || ofAbyss(step.rec) ? 'abyss' : step.rec !== undefined ? undefined : mNow();
    const st = stormAt(step.q, step.r, ms, m);
    if (st === undefined) return undefined;
    return { x: W.STORM_TIME, push: W.stormPush(windNow(m).seed, st.k, step.q, step.r), storm: st };
  };
  /** The storms near (q, r) of the map shown now, nearest first: [{ storm, dist }] within `reach` hexes. */
  const stormsNear = (q, r, reach = 3) => {
    const now = state.gameNow?.() ?? state.clockNow?.() ?? Date.now();
    const out = [];
    for (const st of stormsAt(now)) {
      let best;
      for (const h of st.cells) { const d = terrainMod.hexDistance({ q, r }, h); if (best === undefined || d < best.d) best = { d, h }; }
      if (best === undefined || best.d > reach) continue;
      // Words for the panel and the strip: which way it lies, which way it drifts.
      const side = best.d === 0 ? undefined : W.headingOf(best.h.q - q, best.h.r - r);
      out.push({ storm: st, dist: best.d, side, sideWord: sideWord(side), driftWord: sideWord(st.toward), ends: st.ends });
    }
    return out.sort((a, b) => a.dist - b.dist);
  };
  /** A key that changes when the storms move (a half-hour) or come and go: the panel redraws on it. */
  const stormKey = () => {
    if (!stormsOn()) return '';
    const now = state.gameNow?.() ?? state.clockNow?.() ?? Date.now();
    return stormsAt(now).map((st) => `${st.k}:${st.q},${st.r}`).join('|');
  };

  // ---- the winter ice ------------------------------------------------------------------------------------------------
  let iceFor;
  let iceRecs = [];
  let iceKeys = new Set();
  let layered = false;
  /** The iced records of this terrain, built once from the table (the layer lifted while they are found). */
  const iceOf = () => {
    const tr = world();
    if (iceFor !== tr) {
      iceFor = tr;
      layered = false;
      tr.setLayer(undefined);
      const found = W.iceHexes(tr.all(), neighbours);
      iceRecs = found.map(W.icedRecord);
      iceKeys = new Set(found.map(keyOf));
    }
    return iceRecs;
  };
  /** Lays the ice or lifts it to match the season and the setting. True when it changed. */
  const syncIce = () => {
    if (state.terrain === undefined) return false;
    const recs = iceOf();
    const want = worldOn() && W.iceOn(rawOrder());
    if (want === layered) return false;
    world().setLayer(want ? recs : undefined);
    layered = want;
    log(`ice ${want ? `laid: ${recs.length} hexes` : 'lifted'}`);
    // The path and an open hex box redraw: a hop's "frozen in" reason comes and goes with the ice (build .289).
    try { game.cartography.renderQueue.hexPath = true; game.cartography.renderQueue.hexOverview = true; } catch {}
    return true;
  };
  /** The vessels caught in the ice: [{ kind, v }]. */
  const frozenVessels = () => {
    const out = [];
    for (const kind of ['ship', 'boat']) {
      const v = state.ship?.vessel?.(kind);
      if (v == null || (kind === 'boat' && v.aboard === true) || ofAbyss(v)) continue;
      const rec = world()?.get?.(v.q, v.r);
      if (rec?.ice === true) out.push({ kind, v });
    }
    return out;
  };
  const frozen = (v) => v != null && !ofAbyss(v) && world()?.get?.(v.q, v.r)?.ice === true;

  // ---- telling ---------------------------------------------------------------------------------------------------------
  let away = [];
  /**
   * `first`: ahead of the others, and never dropped for want of room (a standing route's one line). `key`: a line that
   * takes the place of the one told before under the same key (a running sum).
   */
  const tellAway = (html, { first = false, key } = {}) => {
    const old = key === undefined ? -1 : away.findIndex((x) => x.key === key);
    if (old >= 0) away[old] = { html, key };
    else if (first) away.unshift({ html, key });
    else if (away.length < 8) away.push({ html, key });
  };
  const icon = (o) => { const m = seasonMedia(o); return m ? `<img class="skill-icon-xs mr-1" src="${esc(m)}" alt="">` : ''; };
  const info = (s) => `<span class="text-info">${esc(s)}</span>`;
  // Each message its own key: the game stacks notifications of one key and shows only the latest text (build .289).
  let noteN = 0;
  const notify = (text, media) => { try { game.notifications.createSuccessNotification(`voyage:weather:${noteN++}`, text, media || ctx.getResourceUrl('assets/icon.webp')); } catch {} };
  const placeWords = (rec) => {
    try {
      const hex = worldHexAt(rec.q, rec.r);
      const poi = hex?.pointOfInterest;
      if (poi !== undefined && poi.isDiscovered) return poi.name;
      const o = hex.to_oddq();
      return `(${o.col},\u00a0${o.row})`;
    } catch { return ''; }
  };
  const tell = (o, text) => {
    if (offlineNow()) tellAway(icon(o) + text);
    else notify(text.replace(/<[^>]+>/g, ''), seasonMedia(o));
  };
  try {
    ctx.patch(OfflineProgressElement, 'setMessages').after(function () {
      try {
        const { lines } = takeAway();
        if (lines.length === 0 || this.messageContainer == null) return;
        for (const html of lines) { const h = document.createElement('h5'); h.className = 'font-w600 mb-1'; h.innerHTML = html; this.messageContainer.append(h); }
      } catch (e) { log('weather offline lines failed', e); }
    });
  } catch (e) { log('weather offline summary not patched', e); }
  // Each catch-up tells only its own lines: a catch-up the game gave no box (no action running) leaves nothing for the
  // next one (build .301). When there is no box, ours says what happened: a ship lying idle at sea in a storm, the season
  // turning (the game makes its Welcome Back box only for an action).
  try {
    ctx.patch(Game, 'enterOfflineLoop').after(function () { away = []; stormAway = undefined; });
    let exiting;
    ctx.patch(Game, 'exitOfflineLoop').before(function () { exiting = this._offlineInfo; });
    ctx.patch(Game, 'exitOfflineLoop').after(function () {
      const info = exiting;
      exiting = undefined;
      try {
        if (info == null || info.offlineProgress !== undefined) return;
        const { lines, news } = takeAway();
        if (!news) return;
        const fire = () => SwalLocale.fire({
          title: t('MISC_STRING_3'),
          // One band of rows, each with its picture (the line's own icon), as Worker Folks' away popup (17 Dec 2026).
          html: helpLayout.picRowsHtml(lines.map(helpLayout.splitIcon)),
          width: helpLayout.HELP_WIDTH,
          confirmButtonText: t('MOD_VOY_BUTTON_GOT_IT'),
          imageUrl: ctx.getResourceUrl('assets/icon.webp'),
          ...helpLayout.MSG_IMAGE,
          didRender: state.popupDidRender,
          customClass: typeof createSwalCustomClass === 'function' ? createSwalCustomClass(SWAL_CLASS) : SWAL_CLASS,
        });
        if (state.whenNoModal) state.whenNoModal(fire); else fire();
      } catch (e) { log('weather away box failed', e); }
    });
  } catch (e) { log('weather offline loop not patched', e); }

  // ---- the thaw under someone on foot ---------------------------------------------------------------------------------
  /**
   * On the sea and in no vessel (the ice thawed under you, or the setting went off): brought ashore for free by the
   * shortest way. Returns the record you landed on, or undefined.
   */
  const bringAshore = () => {
    // On the Abyss you stand on no world-map sea: the thaw has no one to bring ashore.
    if (abyss() || state.ship?.enabled?.() !== true || state.ship.inVessel?.() !== undefined) return undefined;
    const here = map()?.playerPosition;
    const rec = recOf(here);
    if (rec === undefined || !shipModel.isSea(rec)) return undefined;
    const way = W.wayAshore(rec, neighbours);
    if (way === undefined) return undefined;
    const path = [];
    for (let i = way.length - 1; i >= 0; i--) { const h = hexAt(way[i].q, way[i].r); if (h === undefined) return undefined; path.push(h); }
    try { cart().movePlayer(path, true); } catch (e) { log('weather: the way ashore failed', e); return undefined; }
    if (map()?.playerPosition !== path[0]) return undefined;
    log(`brought ashore at (${path[0].q},${path[0].r}) after the thaw`);
    return way[way.length - 1];
  };

  /** The ice was laid or lifted: a voyage over it stops, and anyone left on the open sea on foot comes ashore. */
  const afterIce = (o, laid) => {
    // A voyage on the Abyss never meets the world map's ice (its hexes share their numbers, so it is not asked).
    try { if (!abyss()) state.clock?.iceChanged?.(iceKeys, t('MOD_VOY_WX_WHY_ICE')); } catch (e) { log('weather: voyage check failed', e); }
    if (laid) {
      for (const { kind, v } of frozenVessels()) {
        tell(o, t('MOD_VOY_WX_FROZEN_IN', { hull: esc(state.ship?.hullName?.(v) ?? ''), where: info(placeWords(v)) }));
        log(`${kind} frozen in at (${v.q},${v.r})`);
      }
      return;
    }
    const landed = bringAshore();
    if (landed !== undefined) tell(o, t('MOD_VOY_WX_ASHORE', { where: info(placeWords(landed)) }));
  };

  // ---- the season changing (the Voyage skill's passiveTick) -------------------------------------------------------------
  let lastOrder;
  const learn = () => { try { state.journal?.learn?.('weather'); } catch {} };
  const learnStorms = () => { try { state.journal?.learn?.('weather'); } catch {} };
  const onSeason = (prev, next) => {
    log(`season: ${W.seasonKey(prev)} -> ${W.seasonKey(next)}`);
    if (!worldOn()) return;
    learn();
    const wasIce = layered;
    const changedIce = syncIce();
    let text = t('MOD_VOY_WX_CAME', { season: info(seasonName(next)) });
    if (changedIce) text += ` ${t(layered ? 'MOD_VOY_WX_FROZE' : 'MOD_VOY_WX_THAWED')}`;
    else if (W.allNight(next)) text += ` ${t('MOD_VOY_WX_ALL_NIGHT')}`;
    else if (W.seasonKey(next) === 'fall') text += ` ${t('MOD_VOY_WX_HARVEST')}`;
    else if (W.seasonKey(next) === 'lemon') text += ` ${t('MOD_VOY_WX_LEMON')}`;
    tell(next, text);
    if (changedIce) afterIce(next, layered && !wasIce);
    state.onSettingsChange();
  };
  // ---- storms meeting vessels ------------------------------------------------------------------------------------------
  // Offline, what the storms did is summed into one Welcome Back line each (sailed through, lying at sea).
  let stormAway;
  const awayStorm = () => (stormAway ??= { hexes: 0, wear: 0, pushes: 0, lying: {} });
  /**
   * What this catch-up has to tell (the season lines, the storms', then every other feature's from `state.awayTellers`),
   * emptied as it is read. `news`: some of it is worth a box of ours when the game makes none (a teller marked `quiet`
   * only joins one).
   */
  function takeAway() {
    const lines = away.map((x) => x.html);
    away = [];
    const a = stormAway;
    stormAway = undefined;
    if (a !== undefined) {
      const red = (x) => `<span class="text-danger">${x}</span>`;
      // The hull's wear picture first, as every Welcome Back line has its icon (and the away popup's row its picture).
      const pic = `<img class="skill-icon-xs mr-1" src="${esc(ctx.getResourceUrl('assets/hull_condition.webp'))}" alt="">`;
      if (a.hexes > 0) lines.push(`${pic}${red(esc(t('MOD_VOY_STORM_AWAY_HEAD')))}: ${esc(t(a.pushes > 0 ? 'MOD_VOY_STORM_AWAY_PUSHED' : 'MOD_VOY_STORM_AWAY', { hexes: `${a.hexes}`, wear: `${a.wear}`, pushes: `${a.pushes}` }))}`);
      for (const [kind, w] of Object.entries(a.lying)) lines.push(`${pic}${red(esc(t('MOD_VOY_STORM_AWAY_LYING_HEAD')))}: ${esc(t('MOD_VOY_STORM_AWAY_LYING', { hull: state.ship?.hullName?.(state.ship?.vessel?.(kind)) ?? '', wear: `${w}` }))}`);
    }
    let news = lines.length > 0;
    for (const teller of state.awayTellers ?? []) {
      try {
        const more = teller();
        lines.push(...more);
        if (more.length > 0 && teller.quiet !== true) news = true;
      } catch (e) { log('away lines failed', e); }
    }
    return { lines, news };
  }
  const hullWords = (kind) => esc(state.ship?.hullName?.(state.ship?.vessel?.(kind)) ?? '');
  const sideWord = (side) => (Number.isInteger(side) ? t(`MOD_VOY_DIR_${W.WIND_SIDES[side]}`) : '');
  /**
   * A voyage stepped onto a stormy sea hex (voyage-clock.mjs): `wear` it cost, `push` (a side) when it pushed you a hex
   * downwind (the time is in the schedule already).
   */
  const sailedStorm = ({ wear, push }) => {
    // A free step (towed, or wear off) with no push: nothing happened worth a line.
    if (!(wear > 0) && push === undefined) return;
    learnStorms();
    if (offlineNow()) {
      const a = awayStorm();
      a.hexes += 1; a.wear += wear; if (push !== undefined) a.pushes += 1;
      return;
    }
    // On the Abyss the storm is a void squall: its own words.
    const sq = abyss();
    const text = push !== undefined ? t(sq ? 'MOD_VOY_SQUALL_PUSHED' : 'MOD_VOY_STORM_PUSHED', { wear: `${wear}`, side: sideWord(push) }) : t(sq ? 'MOD_VOY_SQUALL_SAILED' : 'MOD_VOY_STORM_SAILED', { wear: `${wear}` });
    notify(text, ctx.getResourceUrl('assets/hull_condition.webp'));
  };
  let lastEpoch;
  /** Each half-hour of game time: a vessel lying at sea in a storm (not one under way) wears STORM_LYING_WEAR %. */
  let wearTicks = 0;
  const lyingWear = () => {
    // Once a second of ticks (build .401): the epochs are half-hours and every one since the last look is counted below,
    // so the clock need not be read twenty times a second (its read allocates).
    wearTicks += 1;
    if (wearTicks < 20) return;
    wearTicks = 0;
    const now = state.gameNow?.() ?? state.clockNow?.() ?? Date.now();
    const epoch = Math.floor(now / W.STORM_STEP_MS);
    if (lastEpoch === undefined || epoch < lastEpoch) { lastEpoch = epoch; return; }
    if (epoch === lastEpoch || state.ship?.enabled?.() !== true || !stormsOn()) { lastEpoch = epoch; return; }
    const from = Math.max(lastEpoch + 1, epoch - 400);
    lastEpoch = epoch;
    const underWay = state.clock?.running?.() === true ? state.ship.inVessel?.() : undefined;
    for (let e = from; e <= epoch; e++) {
      for (const kind of ['boat', 'ship']) {
        const v = state.ship.vessel?.(kind);
        if (v == null || kind === underWay || (kind === 'boat' && v.aboard === true && state.ship.big?.() != null)) continue;
        // A vessel lies on its own map (its `m`): the Abyss's squalls batter it there as the world's storms do at home.
        const vm = ofAbyss(v) ? 'abyss' : undefined;
        const rec = tableOf(vm)?.get?.(v.q, v.r);
        if (rec === undefined || !shipModel.isSea(rec) || stormAt(v.q, v.r, e * W.STORM_STEP_MS, vm) === undefined) continue;
        const cond = state.ship.cond?.(kind);
        if (!(cond > 0)) continue;
        state.ship.setCond(cond - W.STORM_LYING_WEAR, kind);
        learnStorms();
        if (offlineNow()) { const a = awayStorm(); a.lying[kind] = (a.lying[kind] ?? 0) + W.STORM_LYING_WEAR; }
        else notify(t(vm === 'abyss' ? 'MOD_VOY_SQUALL_LYING' : 'MOD_VOY_STORM_LYING', { hull: hullWords(kind), wear: `${W.STORM_LYING_WEAR}`, cond: `${Math.max(0, cond - W.STORM_LYING_WEAR)}` }), ctx.getResourceUrl('assets/hull_condition.webp'));
      }
    }
  };
  const tick = () => {
    if (state.terrain === undefined) return;
    try { lyingWear(); } catch (e) { log('storm wear failed', e); }
    const o = rawOrder();
    if (lastOrder === undefined) { lastOrder = o; return; }
    if (o === lastOrder) return;
    const prev = lastOrder;
    lastOrder = o;
    onSeason(prev, o);
  };
  // The setting switched: the ice follows at once (laid in Winter, lifted with the setting off).
  state.listeners.push(() => {
    try {
      if (state.terrain === undefined || iceFor !== world()) return;
      const was = layered;
      if (syncIce()) { state.overlay?.refresh?.(); afterIce(rawOrder(), layered && !was); }
    } catch (e) { log('weather setting change failed', e); }
  });

  // ---- words for the panel, the strip, Travel Cost and the page -----------------------------------------------------------
  const times = (x) => `×${decimal(x, 2)}`;
  /**
   * The effects of `wx` that apply with the settings as they are, one part each: { icon, x ("×1.5"), words ("fuel ×1.5") }.
   * `icon`: 'fuel', 'time', 'ration' or 'seaFood'.
   */
  const fxParts = (wx) => {
    const prov = state.stores?.enabled?.() === true;
    const timed = state.timed?.() === true;
    const out = [];
    if (prov && wx.fuel !== 1) out.push({ icon: 'fuel', x: times(wx.fuel), words: t('MOD_VOY_WX_FX_FUEL', { x: times(wx.fuel) }) });
    if (prov && wx.rations > 0) out.push({ icon: 'ration', x: `+${wx.rations}`, words: t('MOD_VOY_WX_FX_RATION', { n: `${wx.rations}` }) });
    if (timed && wx.time !== 1) out.push({ icon: 'time', x: times(wx.time), words: t('MOD_VOY_WX_FX_TIME', { x: times(wx.time) }) });
    if (prov && wx.seaFood !== 1) out.push({ icon: 'seaFood', x: times(wx.seaFood), words: t('MOD_VOY_WX_FX_SEA_FOOD', { x: times(wx.seaFood) }) });
    return out;
  };
  /** The effects in words ("fuel ×1.5, ×1.25 time"), for tooltips and notes; '' when none. */
  const fxWords = (wx) => fxParts(wx).map((f) => f.words).join(getLangString('MOD_VOY_GATE_LIST_SEP'));
  const escHtml = (x) => String(x).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  /**
   * The effects as icons ("[fuel] ×1.5, [clock] ×1.25"; the user, build .290: "fuel icon x1.5, clock icon x1.25"), each
   * with its words as the tooltip; '' when none.
   */
  const fxHtml = (wx) => fxParts(wx).map((f) => {
    const img = (file) => `<img src="${escHtml(ctx.getResourceUrl(`assets/${file}`))}" alt="">`;
    const icon = f.icon === 'fuel' ? img('fuel.webp') : f.icon === 'time' ? '<i class="fa fa-clock" aria-hidden="true"></i>' : img('ration.webp');
    const gain = f.x.startsWith('\u00d7') && Number(f.x.slice(1)) < 1; // a smaller multiplier is a gain: green (.309, scan B-14)
    return `<span class="voyage-wx-fx${gain ? ' text-success' : ''}" title="${escHtml(f.words)}">${icon}${escHtml(f.x)}</span>`;
  }).join(getLangString('MOD_VOY_GATE_LIST_SEP'));
  const degrees = (n) => `${n < 0 ? '\u2212' : ''}${Math.abs(n)}\u00b0`;
  /** The text colour of a band: blue for the cold ones, amber for scorching (Melvor's own theme classes). */
  const tone = (band) => (band === 'bitter' || band === 'cold' ? 'text-info' : band === 'scorching' ? 'text-warning' : '');
  /**
   * The weather on a record in words: { t, deg ("−20°"), band, tone, sea, head ("Bitter cold"; '' at sea), effect
   * ("Bitter cold: fuel ×1.5"), fx (the effects as icons, fxHtml) }, or undefined with the setting off. At sea the
   * effect is only what Lemon season does ('' otherwise).
   */
  const describe = (rec) => {
    const wx = effectsAt(rec);
    if (wx === undefined) return undefined;
    const sea = shipModel.isSea(rec);
    const fx = fxWords(wx);
    // The Abyss reads no degrees: its sky's name stands where they would, and what it does on land follows.
    if (wx.sky !== undefined) return { t: undefined, deg: skyName(wx.sky), band: wx.band, tone: '', sea, head: '', effect: fx, fx: fxHtml(wx), sky: wx.sky };
    // At sea the band asks nothing, and the panel already says you are on the water (the user, build .289: "no need to
    // say at sea"): only what Lemon season does, else no effect at all.
    if (sea) return { t: wx.t, deg: degrees(wx.t), band: wx.band, tone: '', sea, head: '', effect: fx, fx: fxHtml(wx) };
    const head = t(`MOD_VOY_WX_BAND_${wx.band.toUpperCase()}`);
    return { t: wx.t, deg: degrees(wx.t), band: wx.band, tone: tone(wx.band), sea, head, effect: fx === '' ? head : `${head}: ${fx}`, fx: fxHtml(wx) };
  };
  /** When the season turns, in words: "Spring in 1 d 6 h: the ice thaws."; with no town, that Spring stays. */
  const nextParts = (s) => {
    if (s.noTown) return { key: 'MOD_VOY_WX_NO_TOWN' };
    if (s.msLeft === undefined) return undefined;
    const vars = { season: s.next.name, time: state.clock?.duration?.(s.msLeft) ?? `${Math.round(s.msLeft / 3600000)}h` };
    if (W.iceOn(s.next.order)) return { key: 'MOD_VOY_WX_NEXT_FREEZE', vars };
    if (W.iceOn(s.order)) return { key: 'MOD_VOY_WX_NEXT_THAW', vars };
    return { key: 'MOD_VOY_WX_NEXT', vars };
  };
  const nextWords = (s) => { const p = nextParts(s); return p === undefined ? '' : t(p.key, p.vars); };
  /** The same as HTML, its time behind the hourglass (build .301). */
  const nextHtml = (s) => {
    const p = nextParts(s);
    if (p === undefined) return '';
    return p.vars === undefined ? esc(t(p.key)) : helpLayout.withTime(p.key, p.vars);
  };
  /**
   * The way's weather for Travel Cost (stores.mjs): the coldest or hottest land hex where a band bites, or undefined:
   * { deg, tone, season, head (its band, "Bitter cold"; '' for Lemon's sea), fx (the effects as icons) }. `steps`:
   * ship.stepsOf steps (their `wx`).
   */
  const wayWords = (steps) => {
    if (!(worldOn() || abyssOn()) || !Array.isArray(steps)) return undefined;
    // On the Abyss (a land step under its sky): the sky's name where the degrees would be, `tip` saying so.
    const skyStep = steps.find((s) => s.wx?.sky !== undefined && !s.sea && !(s.hop > 0));
    if (skyStep !== undefined) {
      const fx = fxHtml(skyStep.wx);
      if (fx === '') return undefined;
      const name = skyName(skyStep.wx.sky);
      return { deg: name, tone: '', season: name, head: '', fx, tip: t('MOD_VOY_WX_SKY_WAY_TIP', { sky: name }) };
    }
    const o = order();
    if (o === undefined) return undefined;
    let pick;
    for (const s of steps) {
      if (s.wx === undefined || s.wx.sky !== undefined || s.sea || s.hop > 0 || s.wx.band === 'mild') continue;
      if (pick === undefined || Math.abs(s.wx.t - 10) > Math.abs(pick.t - 10)) pick = s.wx;
    }
    const sea = steps.find((s) => s.wx !== undefined && s.wx.seaFood !== 1);
    if (pick === undefined && sea === undefined) return undefined;
    const wx = pick ?? sea.wx;
    const fx = fxHtml(wx);
    if (fx === '') return undefined;
    return { deg: degrees(wx.t), tone: pick === undefined ? '' : tone(wx.band), season: seasonName(o), head: pick === undefined ? '' : t(`MOD_VOY_WX_BAND_${wx.band.toUpperCase()}`), fx, tip: t('MOD_VOY_STORES_PATH_WX_TIP', { season: seasonName(o) }) };
  };

  // ---- the Abyss's sky in words ----------------------------------------------------------------------------------------
  const SKY_ICON = { gloom: 'fa-cloud', ash: 'fa-smog', squalls: 'fa-cloud-showers-heavy', still: 'fa-feather-alt' };
  const SKY_NAME = { gloom: 'MOD_VOY_WX_SKY_GLOOM', ash: 'MOD_VOY_WX_SKY_ASH', squalls: 'MOD_VOY_WX_SKY_SQUALLS', still: 'MOD_VOY_WX_SKY_STILL' };
  const SKY_HINT = { gloom: 'MOD_VOY_WX_SKY_HINT_GLOOM', ash: 'MOD_VOY_WX_SKY_HINT_ASH', squalls: 'MOD_VOY_WX_SKY_HINT_SQUALLS', still: 'MOD_VOY_WX_SKY_HINT_STILL' };
  const skyName = (sky) => t(SKY_NAME[sky] ?? SKY_NAME.gloom);
  /** What a sky does, in a sentence (the panel's tooltip and the chip's); still air's slowness is the model's number. */
  const skyHint = (sky) => t(SKY_HINT[sky] ?? SKY_HINT.gloom, { x: times(W.stillFactor(false)), ...hintVars() });
  /**
   * The Abyss's sky for the panel, the strip and the page while the Abyss is shown: { sky, name, icon (a Font Awesome
   * class), hint, msLeft (to the next different sky), next: { sky, name, icon } }, or undefined elsewhere or with the
   * setting off.
   */
  const sky = () => {
    if (!abyssOn() || !abyss()) return undefined;
    const now = state.gameNow?.() ?? state.clockNow?.() ?? Date.now();
    const id = skyNow(now);
    if (id === undefined) return undefined;
    const base = windSeed();
    const n = forcedSky !== undefined || base === undefined ? undefined : W.nextSky(base, now);
    return {
      sky: id, name: skyName(id), icon: SKY_ICON[id] ?? 'fa-cloud', hint: skyHint(id),
      msLeft: n === undefined ? undefined : Math.max(0, n.at - now),
      next: n === undefined ? undefined : { sky: n.sky, name: skyName(n.sky), icon: SKY_ICON[n.sky] ?? 'fa-cloud' },
    };
  };
  /** When the sky changes, in words ("Void squalls in 3h 12m"), as the season's line; '' when it is not known. */
  const skyNextParts = (s) => (s?.next === undefined || s.msLeft === undefined ? undefined
    : { key: 'MOD_VOY_WX_NEXT', vars: { season: s.next.name, time: state.clock?.duration?.(s.msLeft) ?? `${Math.round(s.msLeft / 3600000)}h` } });
  const skyNextWords = (s) => { const p = skyNextParts(s); return p === undefined ? '' : t(p.key, p.vars); };
  const skyNextHtml = (s) => { const p = skyNextParts(s); return p === undefined ? '' : helpLayout.withTime(p.key, p.vars); };

  const api = {
    on,
    // A line for this catch-up's Welcome Back (events.mjs: the stowaway), with the season's and the storms'.
    tellAway,
    describe,
    nextWords,
    nextHtml,
    wayWords,
    degrees,
    seasonName,
    seasonMedia,
    order,
    /** The memo key of anything priced or timed by the weather: '' with the setting off. */
    // The storms (5c-3) move each half-hour: the half-hour is in the key, so a planned step's storm wear stays current.
    // The map is in it too: the Abyss's skies turn with the wind's turns, inside the half-hour.
    key: () => (on() ? `${mNow() ?? ''}|${rawOrder()}|${Math.floor((state.gameNow?.() ?? state.clockNow?.() ?? Date.now()) / W.STORM_STEP_MS)}|${forcedStorm?.born ?? ''}|${forcedSky ?? ''}` : ''),
    stepWeather,
    effectsAt,
    stormsOn,
    /**
     * This season's chance of a storm each wind turn (the journal's weather page), or undefined with no storms; on the
     * Abyss, the chance of a void squall under the sky now.
     */
    stormOdds: () => (!stormsOn() ? undefined : abyss() ? W.skyStormChance(skyNow()) : W.stormChance(rawOrder())),
    /** The Abyss's sky now (sky() above), its next change in words and as HTML. */
    sky,
    skyNextWords,
    skyNextHtml,
    /** Every sky of the Abyss for the Journal: { sky, name, icon, hint, share (its weight of the turns), squall (chance) }. */
    skies: () => W.SKIES.map((id) => ({ sky: id, name: skyName(id), icon: SKY_ICON[id] ?? 'fa-cloud', hint: skyHint(id), share: W.SKY[id].weight, squall: W.skyStormChance(id) })),
    /** A void squall's look on the map (overlay.mjs, the legend): { colour, edge, css }. */
    squallInfo: W.SQUALL_INFO,
    /** Checks only (dev tools): force the Abyss's sky (one of weather-model SKIES), or undefined for the rolled ones. */
    forceSky: (id) => { forcedSky = W.SKIES.includes(id) ? id : undefined; stormMemo.clear(); return forcedSky; },
    stormsAt,
    /** A storm moves one step every this many ms (the map's Pilotage tracks). */
    stepMs: () => W.STORM_STEP_MS,
    stormAt,
    stepStorm,
    stormStep,
    stormsNear,
    stormKey,
    sailedStorm,
    /**
     * Checks only (dev.mjs voyageDev.storm): a storm on (q, r) of the map shown from now for `hours` (3 to 6), or none
     * with undefined.
     */
    forceStorm: (q, r, hours = 3) => {
      if (!Number.isInteger(q) || !Number.isInteger(r)) { forcedStorm = undefined; stormMemo.clear(); return undefined; }
      const now = state.gameNow?.() ?? state.clockNow?.() ?? Date.now();
      const born = Math.floor(now / W.STORM_STEP_MS) * W.STORM_STEP_MS;
      forcedStorm = { k: -1, born, steps: Math.max(1, Math.round(hours * 2)), q, r, m: mNow() };
      stormMemo.clear();
      return forcedStorm;
    },
    windOn,
    windFactor,
    windGap,
    wind,
    /** The memo key of anything timed by the wind: '' when it does not apply. */
    windKey: () => (windOn() ? `${mNow() ?? ''}:${forced ?? ''}:${forcedSky ?? ''}:${windNow()?.seed ?? ''}` : ''),
    /** Checks only (dev.mjs): force the wind's side (an index of WIND_SIDES), or undefined for the seeded wind. */
    forceWind: (side) => { forced = Number.isInteger(side) && side >= 0 && side < 6 ? side : undefined; },
    /** Night all season (Nightfall, Solar Eclipse, Eternal Darkness) with the setting on. */
    allNight: () => worldOn() && !abyss() && W.allNight(rawOrder()),
    /** Loading rates with the Fall harvest (stores.mjs loadingAt); `rec` the place's own record: its map counts, not yours. */
    harvest: (rates, rec) => (worldOn() && !(rec === undefined ? abyss() : ofAbyss(rec)) ? W.harvestRates(rates, rawOrder()) : rates),
    frozen,
    frozenVessels,
    isIce: (rec) => rec?.ice === true,
    /** True while the Abyss is shown: no season and no ice there, its skies instead (the Here panel reads sky()). */
    absent: abyss,
    /**
     * The season for the panel, strip and page: { order, key, name, media, noTown, msLeft, next: { key, name, media },
     * ice }, or undefined with the setting off. msLeft is Township's hourly ticks still to run (undefined without a town).
     */
    season() {
      if (!worldOn()) return undefined;
      const td = townData();
      const o = rawOrder();
      const created = td?.townCreated === true;
      const ticks = Number(td?.seasonTicksRemaining);
      const n = W.nextOrder(o, td?.previousSeason?.order);
      return {
        order: o, key: W.seasonKey(o), name: seasonName(o), media: seasonMedia(o), noTown: !created,
        msLeft: created && Number.isFinite(ticks) ? ticks * 3600000 : undefined,
        next: { order: n, key: W.seasonKey(n), name: seasonName(n), media: seasonMedia(n) },
        ice: layered,
      };
    },
    /** After a move that was paid (setup.mjs movePlayer): the guide page at the first step a band changed. */
    stepped(steps) { if (Array.isArray(steps) && steps.some((s) => s.wx !== undefined && !W.isPlain(s.wx))) learn(); },
    /** A character was loaded: the season as it is now, and the ice laid before the ship checks where everyone stands. */
    loaded() {
      lastOrder = state.terrain === undefined ? undefined : rawOrder();
      iceFor = undefined;
      // What was kept for the character before: its storms, the half hour last looked at, a part-hex of wear.
      stormMemo.clear();
      lastEpoch = undefined;
      wearTicks = 0;
      try { if (state.terrain !== undefined) syncIce(); } catch (e) { log('weather load failed', e); }
    },
    tick,
    hintVars,
  };
  state.weather = api;
  return api;
}
