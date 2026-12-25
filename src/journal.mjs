// The Captain's Journal (phase 4): a diary of what the player has found out, opened as a full-page
// book (css/voyage.css, `.vj-*`; look signed off by the user on the design canvas, 16 Oct 2026).
//
// Records, into the Voyage skill's save (`journal`, voyage-model.mjs; operations in journal-model.mjs):
//  - finds: a zoned action (an ore, tree, fish, crop, thieving target, constellation) completed on a hex. Read in
//    GatheringSkill.action, which every gathering skill's timer calls once per completed action (skill.js, v1.3.1),
//    and Farming.plantPlot (a crop counts where it was planted: that is where its zone was checked). Only while the
//    zones apply, so every hex written is one where the action really works.
//  - misses: a zone refusal (gate.mjs calls miss()).
//  - places: combat areas entered (after CombatManager.checkAreaEntryRequirements passed) and trading places used
//    (Bank.processItemSale, Shop.buyItemOnClick). POIs come live from the map's discovered ones.
//  - guide pages: written the first time their rule matters (learn(), called by the gates, the ship and the trader).
// Found hexes count as known (visited), so the hints may point at them.
//
// Ways in: the book button on the skill minibar (Minibar.createMinibarItem, prepended to #skill-footer-minibar, which
// setSkill leaves alone: it only swaps pets and upgrades), the book in the page header left of the potion button
// (build .117), the book next to "Manage voyage" in the map panel, the "?"
// of each Voyage page block (opens its chapter), and the footer link of every lock popup (opens its guide page).

const CARTOGRAPHY_PAGE = 'melvorAoD:Cartography';
const ROOT_ID = 'voyage-journal';
/** "How it works" chapters, two to a spread. All but crafts are the Voyage page's "?" topics (voyage-page.mjs). */
/** Skills that work anywhere, named on the crafts page. */
const ANYWHERE = ['melvorD:Agility', 'melvorD:Prayer', 'melvorAoD:Cartography', 'melvorD:Astrology'];

export function install(ctx, { state, model, journalModel: jm, courierModel, fleetModel, figures, shipModel, storesModel, rules, terrainMod, helpLayout, shortNumber, decimal, log }) {
  const t = (key, vars) => (vars === undefined ? getLangString(key) : templateLangString(key, vars));
  const { pctOf } = helpLayout;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const iconUrl = ctx.getResourceUrl('assets/journal.webp');
  const start = state.zoneTable?.start;
  const TABS = jm.JOURNAL_TABS;
  let minibarEl;
  let headerEl;

  /** The live journal record, or undefined (no skill, or a save from a newer build that is kept as it is). */
  const journal = () => {
    const s = state.voyageSkill?.();
    return s !== undefined && s.futureRaw === undefined ? s.record.journal : undefined;
  };
  /** zoned action id -> skill id (data/zones.json). */
  const zoned = new Map();
  for (const [skillId, s] of Object.entries(state.zoneTable?.skills ?? {})) for (const id of Object.keys(s.actions ?? {})) zoned.set(id, skillId);
  const zoneOf = (id) => state.zoneTable?.skills?.[zoned.get(id)]?.actions?.[id];
  const actionOf = (id) => { try { return game.skills.getObjectByID(zoned.get(id))?.actions?.getObjectByID(id); } catch { return undefined; } };
  const skillOf = (id) => { try { return game.skills.getObjectByID(id); } catch { return undefined; } };

  const notify = (text, media = iconUrl) => {
    try { game.notifications.createInfoNotification('voyage:journal', text, media); } catch (e) { log('journal notice failed', e); }
  };

  // ---------------------------------------------------------------------------------------------------- recording
  const markKnown = (hexes) => { try { state.knowledge?.markMany(hexes); } catch (e) { log('journal knowledge failed', e); } };
  /** An entry, place or guide page is new or changed: it carries "New" or "Updated" until it is read (build .116). */
  const unread = (j, key, kind) => { jm.markUnread(j, key, kind, model.JOURNAL_UNREAD_MAX); badge(); };
  const guideTitle = (id) => t(`MOD_VOY_JOURNAL_GUIDE_${id.toUpperCase()}_TITLE`);

  /** Writes a guide page. `quiet`: no notice (a lock popup's footer says it instead). True when the page is new. */
  const learn = (id, quiet = false) => {
    const j = journal();
    if (j === undefined || !jm.learn(j, id, model.JOURNAL_GUIDES)) return false;
    log(`journal: guide page ${id} written`);
    unread(j, `g:${id}`, 'new');
    if (!quiet) notify(t('MOD_VOY_JOURNAL_NEW_PAGE', { title: guideTitle(id) }));
    refresh();
    return true;
  };

  const found = (action, skillId) => {
    const j = journal();
    if (j === undefined || action === undefined || action === null || !zoned.has(action.id) || !state.zonesOn?.()) return;
    // Where the action was done: a Folk working apart from you finds its own hex, not yours.
    const pos = state.workHex !== undefined ? state.workHex(skillId) : state.position();
    if (pos === undefined || pos === null) return;
    // An Abyss hex is kept as "a:q,r": its numbers are a world-map hex's too.
    const m = state.mOf(pos);
    // The common case first (build .401): a hex already in the entry is one lookup, before the lock check's neighbours.
    if (j.found[action.id]?.includes(jm.hexStr(pos.q, pos.r, m)) === true) return;
    // Only where the skill works (build .386): a Folk's action ticking while you sail put Water hexes in the journal.
    try { if (state.skillLockedAtWork?.(skillId) === true) return; } catch {}
    const res = jm.addFound(j, action.id, pos.q, pos.r, start, model.JOURNAL_LIMITS.found, m);
    if (res === undefined) return;
    markKnown([terrainMod.at(pos, m)]);
    unread(j, `a:${action.id}`, res === 'new' && !j.charted.includes(action.id) ? 'new' : 'more');
    if (res === 'new') notify(t('MOD_VOY_JOURNAL_NEW_ENTRY', { name: action.name ?? action.id }), action.media);
    // Worked by grace (one hex out from its place): the grace page.
    try { if (rules.graceFrom(skillId, state.recordAt(pos), state.ruleOpts()).length > 0) learn('grace'); } catch {}
    refresh();
  };
  /** A zone refusal (gate.mjs): "no Iron Ore at (12, 15)". */
  const miss = (action, pos) => {
    const j = journal();
    if (j === undefined || action === undefined || pos === undefined || !zoned.has(action.id)) return;
    if (jm.addMiss(j, action.id, pos.q, pos.r, model.JOURNAL_LIMITS.missed, state.mOf(pos))) refresh();
  };
  const place = (kind, id, hex) => {
    const j = journal();
    if (j === undefined || hex === undefined || id === undefined) return;
    const m = state.mOf(hex);
    if (jm.addPlace(j, kind, id, hex.q, hex.r, m)) {
      markKnown([terrainMod.at(hex, m)]);
      // A trade at a port you use is on the port's page, not in the list: a mark on it could never be read away.
      if (kind !== 'trade' || jm.portAt(j, hex.q, hex.r, m) === undefined) unread(j, `p:${kind}|${id}`, 'new');
      refresh();
    }
  };

  /** What a running gathering skill is doing (several trees at once for Woodcutting). */
  const running = (skill) => {
    try {
      switch (skill.id) {
        case 'melvorD:Mining': return [skill.selectedRock];
        case 'melvorD:Woodcutting': return [...(skill.activeTrees ?? [])];
        case 'melvorD:Fishing': return [skill.activeFish];
        case 'melvorD:Thieving': return [skill.currentNPC];
        case 'melvorD:Astrology': return [skill.studiedConstellation];
        default: return [];
      }
    } catch { return []; }
  };
  /** The Voyage skill's level, 1 without the skill. */
  const voyageLevel = () => { try { return state.voyageSkill?.()?.level ?? 1; } catch { return 1; } };
  const chartItem = (skillId) => { try { return game.items.getObjectByID(`voyage:${jm.CHART_ITEMS[skillId]}`); } catch { return undefined; } };
  /**
   * The reveal item roll (Charting a country): one completed zoned action of its skill while zones are
   * on, about one per 3 weeks of that work (journal-model chartChance, from the action's interval).
   */
  const rollChart = (action, skillId, intervalMs) => {
    if (journal() === undefined || action === undefined || action === null || !zoned.has(action.id) || !state.zonesOn?.()) return;
    if (Math.random() >= jm.chartChance(intervalMs)) return;
    const item = chartItem(skillId);
    if (item === undefined) return;
    game.bank.addItem(item, 1, false, true, true, true, 'Voyage');
    log(`journal: ${item.id} dropped on ${action.id}`);
    notify(t('MOD_VOY_JOURNAL_CHART_DROP', { name: item.name }), item.media);
    refresh();
  };
  try {
    ctx.patch(GatheringSkill, 'action').replace(function (original, ...args) {
      let doing = [];
      let interval = 0;
      try { if (zoned.size > 0 && state.zoneTable?.skills?.[this.id] !== undefined) { doing = running(this); interval = this.currentActionInterval; } } catch {}
      const result = original(...args);
      for (const a of doing) {
        try { found(a, this.id); } catch (e) { log('journal find failed', e); }
        try { rollChart(a, this.id, interval); } catch (e) { log('journal chart roll failed', e); }
      }
      return result;
    });
  } catch (e) { console.error('[Voyage] journal: finds are not recorded', e); }
  try {
    ctx.patch(Farming, 'plantPlot').after(function (interval, plot, recipe) {
      try { if (typeof interval === 'number' && interval > 0) found(recipe, this.id); } catch (e) { log('journal crop failed', e); }
    });
    // A crop rolls for its almanac when it is harvested: the plot is empty afterwards (a full bank leaves it planted).
    ctx.patch(Farming, 'harvestPlot').replace(function (original, plot, ...rest) {
      const recipe = plot?.plantedRecipe;
      const grown = plot?.growthTime; // how long this crop took, read before the plot is cleared
      const result = original(plot, ...rest);
      try { if (recipe !== undefined && plot.plantedRecipe !== recipe) rollChart(recipe, this.id, grown); } catch (e) { log('journal almanac roll failed', e); }
      return result;
    });
  } catch (e) { log('journal: crops are not recorded', e); }
  // Free charts at FREE_CHART_LEVELS (30, 40, 55 and 60): a notice when one is reached (the count itself is worked out from the level).
  try {
    ctx.patch(Skill, 'onLevelUp').after(function (ret, oldLevel, newLevel) {
      try {
        if (this.id !== model.SKILL_ID || journal() === undefined) return;
        // The planning page (build .231) is written the day the planner opens.
        if (state.planner !== undefined && oldLevel < model.PLAN_LEVEL && newLevel >= model.PLAN_LEVEL) learn('planning');
        const reached = model.FREE_CHART_LEVELS.filter((l) => oldLevel < l && newLevel >= l);
        if (reached.length === 0) return;
        notify(t('MOD_VOY_JOURNAL_CHART_FREE', { level: `${reached[reached.length - 1]}` }));
        badge();
        refresh();
      } catch (e) { log('journal free chart notice failed', e); }
    });
  } catch (e) { log('journal: free chart notices are off', e); }

  // Places. Combat: the area entered, at its own hex nearest to the player.
  ctx.patch(CombatManager, 'checkAreaEntryRequirements').after(function (ok, area) {
    try {
      if (ok !== true || !state.active() || typeof area?.id !== 'string') return;
      const places = state.terrain?.placesFor(area.id) ?? [];
      const near = terrainMod.nearestIn(places, state.position());
      if (near !== undefined) place('combat', area.id, near.hex);
    } catch (e) { log('journal combat place failed', e); }
  });
  /**
   * The trading place a sale or purchase went through: this hex, or the neighbour that is one (the grace hex, rules
   * tradeAllowedAt). Only a place the player knows is noted (build .173, the user): a trade on the Monolith went through
   * Whispering Port next door, undiscovered, and was listed as "Water". A market with no POI is always known.
   */
  const tradeKnown = (h) => { const poi = liveHex(h.q, h.r, state.mOf(h))?.pointOfInterest; return poi === undefined || poi.isDiscovered === true; };
  const tradePlace = () => {
    if (!state.active() || state.tradeLocked?.() || state.trader?.present?.()) return undefined;
    const rec = state.recordAt(state.position());
    if (rec === undefined) return undefined;
    const h = rules.isTradePlace(rec) ? rec : state.terrain.neighbours(rec.q, rec.r).filter((n) => rules.isTradePlace(n)).find(tradeKnown);
    return h !== undefined && tradeKnown(h) ? h : undefined;
  };
  const onTrade = () => {
    try {
      const h = tradePlace();
      if (h === undefined) return;
      place('trade', jm.hexStr(h.q, h.r, state.mOf(h)), h);
      // A market with prices: its guide page the first time (phase 4). The price lists are the world map's.
      if (state.mOf(h) === undefined && state.market?.enabled?.() && state.market.marketAt(h.q, h.r) !== undefined) learn('market');
    } catch (e) { log('journal trade place failed', e); }
  };
  ctx.patch(Bank, 'processItemSale').after(onTrade);
  (state.saleListeners ??= []).push(onTrade); // a sale from the hold (build .265)
  ctx.patch(Shop, 'buyItemOnClick').after(onTrade);
  // Islands reached (phase 4 wrap-up): a named island (ship-model ISLANDS) or the mainland,
  // noted at the first hex you stand on it. The mainland is the landmass of the game's own start hex, axial (15, 9).
  const MAINLAND_HEX = { q: 15, r: 9 };
  // The islands and the mainland are the world map's: on the Abyss no hex is one of them.
  const islandIdOf = (rec) => {
    if (rec === undefined || state.mOf(rec) !== undefined) return undefined;
    const geo = state.ship?.geo?.();
    if (geo === undefined || shipModel.isSea(rec)) return undefined;
    const island = geo.islandOf(rec);
    if (island !== undefined) return island.id;
    const world = homeTerrain();
    const home = world?.get(MAINLAND_HEX.q, MAINLAND_HEX.r);
    return home !== undefined && world.landmass(rec.q, rec.r) === world.landmass(home.q, home.r) ? 'mainland' : undefined;
  };
  const onLand = (hexes) => {
    try {
      if (!state.active()) return;
      for (const h of hexes) {
        const rec = state.recordAt(h);
        const id = islandIdOf(rec);
        if (id !== undefined) place('island', id, rec);
      }
    } catch (e) { log('journal island place failed', e); }
  };
  // One deferred look per burst of moves (build .401): a catch-up replays a voyage hex by hex inside one run of ticks.
  // The hexes stood on in the burst are kept, each once, so an island only passed through is noted too, at the hex you
  // landed on.
  const stoodOn = new Map();
  ctx.patch(WorldMap, 'setPlayerPosition').after(function () {
    try {
      if (game.cartography?.activeMap !== this) return;
      const pos = state.position();
      if (pos === undefined || state.mOf(pos) !== undefined) return;
      const key = `${pos.q},${pos.r}`;
      if (stoodOn.has(key)) return;
      stoodOn.set(key, { q: pos.q, r: pos.r });
      if (stoodOn.size > 1) return;
      setTimeout(() => { const hexes = [...stoodOn.values()]; stoodOn.clear(); onLand(hexes); }, 0);
    } catch {}
  });
  ctx.onCharacterLoaded(() => { stoodOn.clear(); setTimeout(() => { const pos = state.position(); if (pos !== undefined) onLand([pos]); }, 0); });
  /**
   * Ports used (phase 4 wrap-up): cargo.mjs, charts.mjs and tasks.mjs call this for a load, a delivery, a chart bought,
   * a task taken or handed in at the port `poi` (the table's POI key, at { q, r }).
   */
  const portUsed = (poi, deed, hex) => {
    const j = journal();
    if (j === undefined || hex === undefined || !model.PORT_DEEDS.includes(deed)) return;
    const m = state.mOf(hex);
    // The trade noted here before the port was used moves to the port's page, and its mark with it.
    if (jm.markRead(j, `p:trade|${jm.hexStr(hex.q, hex.r, m)}`)) badge();
    if (jm.notePort(j, poi, deed, hex.q, hex.r, m)) { markKnown([terrainMod.at(hex, m)]); unread(j, `p:port|${poi}`, 'new'); }
    else unread(j, `p:port|${poi}`, 'more');
    refresh();
  };
  // Markets with prices (phase 4): a place's price list is learnt the first time you stand within a
  // hex of it, so arriving notes it too, not only trading there.
  ctx.onCharacterLoaded(() => {
    try { game.cartography?.on('travel', () => setTimeout(onTrade, 0)); } catch (e) { log('journal travel hook failed', e); }
    setTimeout(onTrade, 0);
  });

  // Found hexes are known (4.15), from the first load on.
  ctx.onCharacterLoaded(() => {
    try {
      const j = journal();
      if (j === undefined) return;
      const hexes = [];
      for (const list of Object.values(j.found)) for (const h of list) { const p = jm.parseHex(h); if (p !== undefined) hexes.push(p); }
      for (const h of Object.values(j.places)) { const p = jm.parseHex(h); if (p !== undefined) hexes.push(p); }
      // Charted countries are known too, as the zone draws them now.
      for (const id of j.charted) for (const rec of state.zoneCandidates?.(id) ?? []) hexes.push(terrainMod.at(rec));
      markKnown(hexes);
      badge();
      // The compass came with the welcome: a character that has it knows its page.
      if (state.compass?.owned?.()) jm.learn(j, 'compass', model.JOURNAL_GUIDES);
      // The pages that took the old chapters (build .231): a board already read, the planner's level already reached.
      // Marked New, as the pages are to this reader.
      if (['cargo', 'notices', 'charts'].some((g) => j.guides.includes(g)) && jm.learn(j, 'board', model.JOURNAL_GUIDES)) unread(j, 'g:board', 'new');
      if (state.planner !== undefined && (state.voyageSkill?.()?.level ?? 1) >= model.PLAN_LEVEL && jm.learn(j, 'planning', model.JOURNAL_GUIDES)) unread(j, 'g:planning', 'new');
      // Ship and crew (round 7): a save that fitted a slot or gave a duty before the page was written.
      try {
        const rec = state.voyageSkill?.()?.record;
        const fitted = [rec?.boat, rec?.ship].some((v) => Array.isArray(v?.fit) && v.fit.some((x) => x != null)) || rec?.swap != null;
        const duty = Object.keys(state.duties?.dutiesIn?.('galleon')?.duties ?? {}).length > 0;
        if ((fitted || duty) && jm.learn(j, 'shipcrew', model.JOURNAL_GUIDES)) unread(j, 'g:shipcrew', 'new');
      } catch {}
    } catch (e) { log('journal load failed', e); }
  });

  // ---------------------------------------------------------------------------------------------------- words
  // Every hex the book names is read on its own map (`m`: undefined the world map, 'abyss' the Abyss), whichever is shown.
  const WORLD_ID = 'melvorAoD:Melvor';
  const mapFor = (m) => { try { return m === 'abyss' ? state.abyss?.map : game.cartography?.worldMaps.getObjectByID(WORLD_ID); } catch { return undefined; } };
  const liveHex = (q, r, m) => { try { return mapFor(m)?.getHex(new HexCoords(q, r)); } catch { return undefined; } };
  /** One map's table: the world map's for undefined. */
  const terrainOf = (m) => (state.terrain?.for === undefined ? state.terrain : state.terrain.for(m));
  const homeTerrain = () => terrainOf(undefined);
  /** The game's display coordinates (the ones its map shows), else axial. */
  /** Coordinates in a name saved before build .587 keep a plain space: made unbreakable where shown. */
  const nb = (s) => String(s).replace(/\((-?\d+), (-?\d+)\)/g, '($1,\u00a0$2)');
  const at = (q, r, m) => { try { const o = liveHex(q, r, m)?.to_oddq(); if (o !== undefined) return `(${o.col},\u00a0${o.row})`; } catch {} return `(${q},\u00a0${r})`; };
  const land = (q, r, m) => {
    const rec = terrainOf(m)?.get(q, r);
    if (rec === undefined) return '';
    return rec.cloud === true ? t(terrainMod.CLOUD_KEY) : t(terrainMod.recKey(rec));
  };
  /** How far and which way from you; a hex on the other map gives that map's name instead. */
  const fromHere = (h) => {
    const p = state.position();
    if (p === undefined) return '';
    const d = terrainMod.mapDist(p, h);
    if (!Number.isFinite(d)) return mapFor(state.mOf(h))?.name ?? '';
    if (d === 0) return t('MOD_VOY_JOURNAL_HERE');
    return `${t(d === 1 ? 'MOD_VOY_HEXES_ONE' : 'MOD_VOY_HEXES_MANY', { count: `${d}` })} ${t(`MOD_VOY_DIR_SHORT_${terrainMod.directionLabel(p, h)}`)}`;
  };
  const poiAt = (q, r, m) => { const poi = liveHex(q, r, m)?.pointOfInterest; return poi !== undefined && poi.isDiscovered ? poi : undefined; };
  const areaById = (id) => {
    for (const list of ['combatAreas', 'slayerAreas', 'dungeons', 'strongholds', 'abyssDepths']) {
      try { const a = game[list]?.getObjectByID(id); if (a !== undefined) return a; } catch {}
    }
    return undefined;
  };
  const termLabel = (kind, x) => (kind === 'class' ? t(terrainMod.classKey(x)) : kind === 'feature' ? t(terrainMod.featureKey(x)) : terrainMod.areaLabel(x));
  const rate = (r) => pctOf(Math.round(r * 100));

  // ---------------------------------------------------------------------------------------------------- the book
  const view = { open: false, tab: 'how', spread: 0, crewSpread: 0, entry: undefined, place: undefined, guide: undefined, query: '', placeQuery: '', back: null, pick: undefined, side: 'left' };
  let root;

  const ledger = (cols, rows) => `<table class="vj-ledger${rows.stack ? ' vj-stack' : ''}${rows.stack === 'words' ? ' vj-stack-words' : ''}"><thead><tr>${cols.map((c, i) => `<th class="${i > 0 && rows.numeric?.[i] ? 'vj-num' : ''}" data-no-skill-names>${esc(c)}</th>`).join('')}</tr></thead>`
    + `<tbody>${rows.map((r) => `<tr>${r.map((c, i) => `<td class="${i === 0 ? 'vj-first' : ''} ${c.cls ?? ''}" data-th="${esc(c.th ?? cols[i] ?? '')}"${c.plain ? ' data-no-skill-names' : ''}>${c.html === undefined ? esc(nb(c.text ?? c)) : nb(c.html)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  /**
   * Book text with its crosslinks (journal-model.mjs splitLinks) as buttons. A link whose target isn't in the book
   * (an Adventure-only chapter, a guide page not written yet) stays plain text.
   */
  const linkLive = (kind, id) => {
    if (kind === 'ch') return chapters().includes(id);
    if (kind === 'guide') return (journal()?.guides ?? []).includes(id);
    return kind === 'tab' && TABS.includes(id) && (id === 'how' || journal() !== undefined) && (id !== 'crew' || crewOn()) && (id !== 'story' || storyOn());
  };
  const rich = (text) => {
    const parts = jm.splitLinks(text).map((p) => ({ ...p }));
    let out = '';
    parts.forEach((p, i) => {
      if (p.kind === undefined || !linkLive(p.kind, p.id)) { out += esc(p.text); return; }
      // A link is a button, laid out as an inline box: the line could break between "(" and it (build .212). The
      // bracket before it and the closing punctuation after it go in one unbreakable span with it.
      const open = out.endsWith('(') ? '(' : '';
      if (open) out = out.slice(0, -1);
      const next = parts[i + 1];
      const close = next?.kind === undefined ? (next?.text.match(/^[).,;:!?]+/)?.[0] ?? '') : '';
      if (close) next.text = next.text.slice(close.length);
      const link = `<button type="button" class="vj-link" data-vj-go="${p.kind}:${p.id}">${esc(p.text)}</button>`;
      out += open || close ? `<span class="vj-nobr">${open}${link}${esc(close)}</span>` : link;
    });
    return out;
  };
  const runningHead = (left, right) => `<div class="vj-running"><span>${esc(left)}</span><span>${esc(right)}</span></div>`;
  const note = (text) => `<div class="vj-note"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M4 20l4-1 11-11-3-3L5 16z"></path><path d="M14 7l3 3"></path></svg><span>${rich(text)}</span></div>`;
  /**
   * A text's lines with the book's prose marks (journal-model.mjs proseBlocks): "- " points, "| a | b |" ledgers, "> "
   * pencilled notes, the rest paragraphs. A ledger's column of figures is set as the other ledgers' (centred, right in the last column); beside figures the
   * last column sits right even as words, as a price does (the user, 29 Oct 2026).
   */
  const FIGURE = /^(?:—|[-+−]?\d[\d.,]*(?:\s*[-–]\s*\d[\d.,]*)?\s*(?:%|×|GP|HP|min|h|hexes?|hex)?)$/;
  const prose = (lines, figs) => { let nth = 0; return jm.proseBlocks(lines).map((b) => {
    if (b.kind === 'points') return `<ul class="vj-points">${b.items.map((i) => `<li>${rich(i)}</li>`).join('')}</ul>`;
    if (b.kind === 'note') return note(b.text);
    if (b.kind === 'p') return `<p class="vj-p">${rich(b.text)}</p>`;
    // A table of figures this section draws as a chart (journal-figures-model.mjs); its words and numbers stay.
    const spec = figs?.[nth++];
    if (spec !== undefined && spec.kind !== 'stack') return figures.figureTable(spec, b.head.map((c) => rich(c)), b.rows.map((r) => ({ cells: b.head.map((_, i) => ({ html: rich(r[i] ?? ''), text: r[i] ?? '', cls: '' })) })));
    const num = b.head.map((_, i) => i > 0 && b.rows.length > 0 && b.rows.every((r) => FIGURE.test(r[i] ?? '')));
    const end = (i) => (i > 0 && i === b.head.length - 1 && !num[i] && num.some(Boolean) ? 'vj-end' : '');
    // Three or more columns of words are too narrow side by side on a phone: each row stacks under its first cell there.
    const stack = spec?.kind === 'stack' || (b.head.length > 2 && !num.some(Boolean));
    return `<table class="vj-ledger${stack ? ' vj-stack vj-stack-words' : ''}"><thead><tr>${b.head.map((c, i) => `<th class="${num[i] ? 'vj-num' : end(i)}">${rich(c)}</th>`).join('')}</tr></thead>`
      + `<tbody>${b.rows.map((r) => `<tr>${b.head.map((_, i) => `<td class="${i === 0 ? 'vj-first' : ''}${num[i] ? ' vj-num' : end(i) ? ' vj-end' : ''}"${stack ? ` data-th="${esc(b.head[i])}"` : ''}>${rich(r[i] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  }).join(''); };
  const dropCap = (text) => { const s = String(text); return `<p class="vj-p vj-lead"><span class="vj-dropcap">${esc(s.slice(0, 1))}</span>${rich(s.slice(1))}</p>`; };
  const mapButton = (kind, id) => `<button type="button" class="vj-btn" data-vj-map="${esc(kind)}" data-vj-id="${esc(id)}">`
    + '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l7.8 4.5v9L12 21l-7.8-4.5v-9z"></path><circle cx="12" cy="12" r="2.5"></circle></svg>'
    + `${esc(t('MOD_VOY_JOURNAL_SHOW_ON_MAP'))}</button>`;
  // Plan a voyage (build .119): the planner on the Voyage page, heading for this entry or place.
  const planButton = (kind, id) => state.planner?.open?.() !== true ? '' : `<button type="button" class="vj-btn" data-vj-plan="${esc(kind)}" data-vj-id="${esc(id)}">`
    + '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 17h18l-2 4H5z"></path><path d="M12 3v12"></path><path d="M12 4l6 9h-6"></path></svg>'
    + `${esc(t('MOD_VOY_PLAN_BUTTON'))}</button>`;
  // Send a Folk here (phase 6d): a Folk with you or within a hex walks to one of the hexes found, the work set.
  const sendButton = (id) => state.walks?.canSendFor?.(id) !== true ? '' : `<button type="button" class="vj-btn" data-vj-send="${esc(id)}">`
    + '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M7 3h6.5v8l3 1 3 1.5 1.5 2V19H6v-4l1-3z"></path><path d="M6 16.5h15"></path></svg>'
    + `${esc(t('MOD_VOY_JOURNAL_SEND_HERE'))}</button>`;
  const empty = (key) => `<p class="vj-p vj-faint">${esc(t(key))}</p>`;

  /** The Voyage page's help sections, in book form (help-layout.mjs shape: { head?, warn?, body: [...] }). */
  const bookSections = (sections) => { const dress = new Map(Object.entries(figures.HELP_DRESS).map(([k, d]) => [t(k), d])); return sections.map((s) => {
    const d = s.head === undefined ? undefined : dress.get(s.head);
    let nth = 0;
    const body = s.body.map((it) => {
      if (typeof it === 'string') return `<p class="vj-p">${esc(it)}</p>`;
      if (it.table !== undefined) {
        const spec = d?.figs?.[nth++];
        // 'plain' keeps the ledger; 'stack' is a ledger whose rows stack under their first cell on a phone.
        if (spec !== undefined && spec.kind !== 'plain' && spec.kind !== 'stack') return figures.figureTable(spec, it.table.cols.map((c) => esc(c)), it.table.rows.map((r) => ({ cells: r.cells.map((c, i) => ({ html: esc(c), text: c, cls: i === 0 ? '' : r.cls?.[i - 1] ?? '' })) })));
        // A stacked table's cells are words under their label, left as text, not centred as figures.
        const stack = spec?.kind === 'stack';
        const rows = it.table.rows.map((r) => r.cells.map((c, i) => (i === 0 ? { text: c } : { text: c, cls: `${stack ? '' : `vj-num${FIGURE.test(c) ? '' : ' vj-wraps'}`} ${r.cls?.[i - 1] ?? ''}` })));
        rows.numeric = it.table.cols.map((_, i) => i > 0 && !stack);
        if (stack) rows.stack = 'words';
        return ledger(it.table.cols, rows);
      }
      if (it.html !== undefined) return `<p class="vj-p ${it.cls ?? ''}">${it.html}</p>`;
      return `<p class="vj-p ${it.cls ?? ''}">${esc(it.text)}</p>`;
    }).join('');
    return `<div class="vj-section${s.warn ? ' vj-warn' : ''}">${s.head ? `<h3 class="vj-h3">${d?.icon ? fa(d.icon, 'vj-h3-icon') : ''}${esc(s.head)}</h3>` : ''}${body}</div>`;
  }).join(''); };

  /** A skill's name with its icon; "Alt. Magic" by its page label (the name pass would split it). */
  const skillChip = (id, skill) => {
    const label = rules.ruleLabelKey(id) !== undefined ? t(rules.ruleLabelKey(id)) : skill.name;
    return `<span class="voyage-skill-name"><img class="voyage-skill-name-icon" src="${skill.media}" alt=""><b>${esc(label)}</b></span>`;
  };
  /** The rules with a loaded skill: [id, rule, skill]. */
  const loadedRules = () => Object.entries(rules.SKILL_RULES).map(([id, rule]) => [id, rule, skillOf(id)]).filter(([, , s]) => s !== undefined);
  const dryLandLine = () => {
    const dry = loadedRules().filter(([, rule]) => rule.tier === 'land').map(([, , s]) => s.name);
    return dry.length > 0 ? `<p class="vj-p">${esc(t('MOD_VOY_JOURNAL_LANDS_DRY', { skills: dry.join(getLangString('MOD_VOY_GATE_LIST_SEP')) }))}</p>` : '';
  };
  /** Lands: every kind of land (terrain.mjs CLASSES) with its map colour and the crafts its own ground allows. */
  const landsTable = () => {
    const rows = terrainMod.CLASSES.map((cls) => {
      const works = [];
      for (const [id, rule, skill] of loadedRules()) {
        if (rule.tier === 'land') continue;
        const r = rule.classes?.[cls];
        let bit = '';
        if (r !== undefined) bit = `${skillChip(id, skill)}${r < 1 ? ` ${rate(r)}` : ''}${rule.ship?.includes(cls) ? `${getLangString('MOD_VOY_GATE_LIST_SEP')}${esc(t('MOD_VOY_JOURNAL_LANDS_BY_BOAT'))}` : ''}`;
        for (const [c, f, cr] of rule.combos ?? []) {
          if (c !== cls) continue;
          bit += `${bit === '' ? skillChip(id, skill) : ';'} ${esc(t('MOD_VOY_JOURNAL_LANDS_WITH', { feature: termLabel('feature', f) }))}${cr < 1 ? ` ${rate(cr)}` : ''}`;
        }
        if (bit !== '') works.push(bit);
      }
      const css = terrainMod.CLASS_INFO[cls]?.css ?? 'transparent';
      return [{ html: `<span class="vj-swatch" style="background:${css}" aria-hidden="true"></span>${esc(t(terrainMod.classKey(cls)))}`, plain: true },
        { html: works.length > 0 ? works.join(getLangString('MOD_VOY_GATE_LIST_SEP')) : esc(t('MOD_VOY_JOURNAL_LANDS_NOTHING')) }];
    });
    return ledger([t('MOD_VOY_JOURNAL_COL_LAND'), t('MOD_VOY_JOURNAL_COL_CRAFTS_HERE')], rows) + dryLandLine();
  };
  /** Features and named places a rule looks for, in terrain.mjs FEATURES order, with the crafts each one allows. */
  const featuresTable = () => {
    const by = new Map();
    const add = (key, label, id, skill, r) => {
      if (!by.has(key)) by.set(key, { label, bits: [] });
      by.get(key).bits.push(`${skillChip(id, skill)}${r < 1 ? ` ${rate(r)}` : ''}`);
    };
    for (const f of terrainMod.FEATURES) {
      for (const [id, rule, skill] of loadedRules()) if (rule.features?.[f] !== undefined) add(`f:${f}`, termLabel('feature', f), id, skill, rule.features[f]);
    }
    for (const [id, rule, skill] of loadedRules()) {
      if (rule.flags?.coast !== undefined) add('coast', t('MOD_VOY_JOURNAL_LANDS_COAST'), id, skill, rule.flags.coast);
      for (const [p, r] of Object.entries({ ...rule.pois, ...rule.areas })) add(`p:${p}`, termLabel('place', p), id, skill, r);
    }
    const rows = [...by.values()].map((x) => [{ text: x.label, plain: true }, { html: x.bits.join(getLangString('MOD_VOY_GATE_LIST_SEP')) }]);
    return ledger([t('MOD_VOY_JOURNAL_COL_FEATURE'), t('MOD_VOY_JOURNAL_COL_CRAFTS_HERE')], rows)
      + (state.settings.strictness() === 'relaxed' ? `<p class="vj-p text-info">${esc(t('MOD_VOY_JOURNAL_CRAFTS_RELAXED'))}</p>` : '');
  };

  /** Where each craft works, from the rule table (rules.mjs SKILL_RULES). */
  const craftsTable = () => {
    const rows = [];
    for (const [id, rule] of Object.entries(rules.SKILL_RULES)) {
      const skill = skillOf(id);
      if (skill === undefined) continue; // an expansion or Worker Folks not loaded
      const full = [];
      const slow = [];
      const put = (r, label) => (r >= 1 ? full : slow).push(r >= 1 ? label : `${label} ${rate(r)}`);
      if (rule.tier === 'land') full.push(t(rules.ruleNounKey(id)));
      for (const [c, r] of Object.entries(rule.classes ?? {})) if (!rule.ship?.includes(c)) put(r, termLabel('class', c));
      for (const [f, r] of Object.entries(rule.features ?? {})) put(r, termLabel('feature', f));
      for (const [p, r] of Object.entries({ ...rule.pois, ...rule.areas })) put(r, termLabel('place', p));
      for (const [c, f, r] of rule.combos ?? []) put(r, t('MOD_VOY_JOURNAL_COMBO', { a: termLabel('class', c), b: termLabel('feature', f) }));
      if (rule.flags?.coast !== undefined) put(rule.flags.coast, t('MOD_VOY_ZONE_COAST'));
      if (rule.ship !== undefined) full.push(t('MOD_VOY_JOURNAL_FROM_BOAT'));
      if (rule.grace !== undefined) full.push(t('MOD_VOY_JOURNAL_ONE_OUT'));
      // The skill cell carries its own chip (the name pass would split "Alt. Magic"); the terrain cells are left out
      // of the pass, since "Magic" there is the place, not the skill.
      rows.push([{ html: skillChip(id, skill) }, { text: full.join(getLangString('MOD_VOY_GATE_LIST_SEP')), plain: true }, { text: slow.length > 0 ? slow.join(getLangString('MOD_VOY_GATE_LIST_SEP')) : t('MOD_VOY_HELP_NONE'), plain: true }]);
    }
    // Archaeology (the user, 23 Oct 2026): not a ground but a place, each dig site its own.
    const arch = skillOf(rules.ARCHAEOLOGY_ID);
    if (arch !== undefined) rows.push([{ html: skillChip(rules.ARCHAEOLOGY_ID, arch) }, { text: t('MOD_VOY_JOURNAL_DIG_WORKS'), plain: true }, { text: t('MOD_VOY_HELP_NONE'), plain: true }]);
    rows.stack = 'words'; // three columns of place names: on a phone each stacks under its craft
    const anywhere = ANYWHERE.map(skillOf).filter((s) => s !== undefined).map((s) => s.name);
    return ledger([t('MOD_VOY_JOURNAL_COL_CRAFT'), t('MOD_VOY_JOURNAL_COL_WORKS'), t('MOD_VOY_JOURNAL_COL_SLOWER')], rows)
      + `<p class="vj-p">${esc(t('MOD_VOY_JOURNAL_CRAFTS_ANYWHERE', { skills: anywhere.join(getLangString('MOD_VOY_GATE_LIST_SEP')) }))}</p>`
      + (state.settings.strictness() === 'relaxed' ? `<p class="vj-p text-info">${esc(t('MOD_VOY_JOURNAL_CRAFTS_RELAXED'))}</p>` : '');
  };

  /**
   * Adventure's chapter only where skills are bought; the "?" chapters only with the Voyage page loaded; the Crew's
   * (phase 6c) only with Worker Folks driving Folks.
   */
  const adventure = () => { try { return game.currentGamemode?.allowSkillUnlock === true; } catch { return false; } };
  /** Worker Folks drives Folks here: the crew chapter and the book's `{folks}` lines show. */
  const folksOn = () => state.crew !== undefined && state.folksGuarded === true;
  /**
   * Into the Abyss is owned and on (abyss.mjs registers only then): the Abyss chapter and the book's `{ita}` lines show.
   * Without it the book never names the Abyss (the user, 16 Dec 2026).
   */
  const itaOn = () => state.abyss !== undefined;
  const chapters = () => jm.shownChapters({ adventure: adventure(), folks: folksOn(), help: typeof state.helpSections === 'function',
    encounters: state.encounters !== undefined, ita: itaOn() });
  /** A text's lines as the book shows them: its `{ita}` lines only with Into the Abyss, its `{folks}` and `{wf:…}` ones only with Folks. */
  const bookLines = (text, has) => jm.folksLines(jm.itaLines(String(text).split('\n').filter((x) => x.trim() !== ''), itaOn()), folksOn(), has);

  /** A book-only chapter (journal-model.mjs JOURNAL_WRITTEN): its sections from en.json, plus the live parts. */
  /**
   * The live values the book's texts take: keys, the planner's levels and the charts' price, the sign's level, and the
   * stowaway's numbers (events-model.mjs; blank without the events module).
   */
  /** The Folk fleet's numbers (fleet-model.mjs), for the Crew pages. */
  const fleetVars = () => {
    const F = fleetModel;
    if (F === undefined) return {};
    return { fleetFishLevel: `${F.FLEET_LEVELS.fishing[0]}`, fleetTenderLevel: `${F.FLEET_LEVELS.tender[0]}`, fleetTenderLevel2: `${F.FLEET_LEVELS.tender[1]}`,
      fleetRowMinutes: `${F.ROW_MS / 60000}`, fleetReach: `${F.FLEET_REACH}`, fleetRowMax: `${F.ROW_MAX}`, fleetMoveMax: `${F.MOVE_MAX}`,
      fleetFishMinutes: `${F.FISH_WEAR_MS / 60000}`, fleetTenderHexes: `${F.TENDER_WEAR_HEXES}`, fleetWornCond: `${F.WORN_COND}`, fleetWornRate: decimal(F.WORN_RATE, 2), fleetStormWear: `${F.STORM_WEAR}` };
  };
  const bookVars = () => {
    const nav = state.planner?.NAV;
    const em = state.events?.model;
    const num = (x) => (Number.isFinite(x) ? `${Math.round(x)}` : '');
    return { key: state.settings.centreKey?.() || '', journal: state.settings.journalKey?.() || '',
      level: `${nav?.level ?? ''}`, planLevel: `${state.planner?.PLAN_LEVEL ?? ''}`, courierStops: `${courierModel.STOPS_MAX}`, courierBankHeal: `${Math.round(courierModel.BANK_HEAL * 100)}`, courierRoadHeal: `${Math.round(courierModel.ROAD_HEAL * 100)}`, courierHealFood: `${courierModel.ROAD_HEAL_FOOD}`, courierLoad: `${courierModel.LOAD_SCALE}`, packetMinutes: `${courierModel.PACKET_HEX_MS / 60000}`, courierLinkLevel: `${courierModel.CARRIED_LINK_HIRING}`, inputShare: `${Math.round(courierModel.INPUT_BANK_SHARE * 100)}`, recent: `${model.RECENT_MAX}`, gp: nav === undefined ? '' : shortNumber(nav.gp), pitch: `${nav?.items?.[0]?.quantity ?? ''}`,
      signLevel: `${state.landModel?.SIGN.level ?? 35}`, map: state.settings.mapKey?.() || '',
      quay: state.settings.quayKey?.() || '', places: state.settings.placesKey?.() || '',
      stowShare: num(em?.STOWAWAY_PRICE_SHARE * 100), hungryPct: num(storesModel?.HUNGRY_GP * 100),
      stormWaitH: num((state.clock?.stormWaitMax ?? NaN) / 3600000), ...routeVars(), ...gearVars(), ...crewVars(), ...fleetVars(), ...encVars(), ...abyssVars(), ...worldVars(), ...(state.weather?.hintVars?.() ?? {}) };
  };
  /** The standing routes page's numbers, from the routes' own rules; blank when they did not load. */
  const routeVars = () => {
    const M = state.routes?.M;
    const n = (x) => (Number.isFinite(x) ? `${Math.round(x)}` : '');
    return { routeLevel: n(M?.ROUTE_BOOK.level), routeGp: M === undefined ? '' : shortNumber(M.ROUTE_BOOK.gp), routePitch: n(M?.ROUTE_BOOK.items[0].quantity),
      routeStops: n(M?.STOPS_MAX), routeMax: n(M?.ROUTES_MAX), routeMend: n(M?.MEND_AT), routeFightMin: n(M?.FIGHT_GRACE_MS / 60000),
      routeStormH: n(M?.STORM_PATIENCE_MS / 3600000), routeXp: n(M?.LAP_XP_SHARE * 100) };
  };
  /**
   * The world moves chapter's numbers (round 6), from the happenings, treasure and market pressure models, so a tuned
   * number shows as it is. Blank when a module did not load (its lines describe something that is not running then).
   */
  const worldVars = () => {
    const H = state.happenings?.H;
    const T = state.treasure?.T;
    const PM = state.market?.PM;
    const n = (x) => (Number.isFinite(x) ? `${Math.round(x)}` : '');
    const hours = (ms) => n(ms / 3600000);
    return { worldPressH: hours(PM?.RECOVER_MS), worldShortPct: n(H?.SHORTAGE_PCT), worldShortH: hours(H?.SHORTAGE_MS),
      worldFestH: hours(H?.FESTIVAL_MS), worldFestMult: H === undefined ? '' : decimal(H.FESTIVAL_MULT, 2),
      worldBlockH: hours(H?.BLOCKADE_MS), worldBlockWins: n(H?.BLOCKADE_WINS), worldCargoPct: n((H?.CARGO_BONUS ?? NaN) * 100),
      worldNewsMin: n((H?.NEWS_HEX_MS ?? NaN) / 60000), worldReadMid: n(T?.READ_LEVEL?.[2]), worldReadTop: n(T?.READ_LEVEL?.[3]),
      worldDigMin: n((T?.DIG_MS?.[1] ?? NaN) / 60000), worldDigMidH: hours(T?.DIG_MS?.[2]), worldDigLongH: hours(T?.DIG_MS?.[3]) };
  };
  /**
   * The Abyss chapter's names, in the player's language (build .791): the portal and the gate, the world map, the
   * realms, Abyssal Pieces, the Crimson Village, the weather setting, the map's size and the portage's road,
   * the harbours and the Abyss's own purchases. Blank without Into the Abyss (its lines are not shown then).
   */
  const abyssVars = () => {
    const A = state.abyss;
    const n = A?.names?.() ?? {};
    const realm = (id) => { try { return game.realms.getObjectByID(id)?.name ?? ''; } catch { return ''; } };
    let homeRealm = '';
    try { homeRealm = game.defaultRealm?.name ?? ''; } catch { homeRealm = ''; }
    const buy = (id) => (A === undefined ? '' : shopPurchase(id)?.name ?? '');
    return { portal: n.portal ?? '', gate: n.gate ?? '', home: n.home ?? '', abyssRealm: A === undefined ? '' : realm('melvorItA:Abyssal'), homeRealm,
      ap: A === undefined ? '' : getLangString('MOD_VOY_AP_NAME'), village: t('MOD_VOY_ABYSS_TOWN_CrimsonVillage'),
      eternalRealm: A === undefined ? '' : realm('melvorItA:Eternal'), abyssWeather: t('MOD_VOY_SETTING_ABYSS_WEATHER'),
      abyssHexes: `${A?.table?.meta?.hexCount ?? ''}`, roadHexes: `${A?.table?.meta?.portage?.road?.length ?? ''}`,
      harbours: A === undefined ? '' : `${(state.cargo?.allPorts?.() ?? []).filter((p) => p.m === 'abyss').length}`,
      walkOrders: buy('Abyssal_Walking_Orders'), courierLicence: buy('Abyssal_Couriers_Licence'), supplyContracts: buy('Abyssal_Supply_Contracts') };
  };
  /**
   * The rival captain's record under his section (round 5): shown once you have met him. How often you met, paid, ran,
   * lost or drew, the captain's cards he has shown, how often beaten; his bounty and the sea he was last seen on, or
   * while he refits after a defeat, how many sea bands until he is back.
   */
  const encRivalTable = () => {
    let r;
    try { r = state.encounters?.rivalView?.(); } catch {}
    if (r === undefined || !(r.met > 0)) return '';
    const row = (key, text) => [{ text: t(key) }, { text }];
    let sea = r.lastSea;
    try { sea = state.charts?.seaName?.(r.lastSea) ?? r.lastSea; } catch {}
    const rows = [
      row('MOD_VOY_JOURNAL_RIVAL_ROW_MET', numberWithCommas(r.met)),
      row('MOD_VOY_JOURNAL_RIVAL_ROW_PAID', numberWithCommas(r.paid)),
      row('MOD_VOY_JOURNAL_RIVAL_ROW_RAN', numberWithCommas(r.ran)),
      row('MOD_VOY_JOURNAL_RIVAL_ROW_LOST', numberWithCommas(r.lost)),
      row('MOD_VOY_JOURNAL_RIVAL_ROW_DREW', numberWithCommas(r.drew)),
      row('MOD_VOY_JOURNAL_RIVAL_ROW_CARDS', r.deck.map((id) => t(`MOD_VOY_RIVAL_CARD_${id.toUpperCase()}`)).join(getLangString('MOD_VOY_GATE_LIST_SEP'))),
      ...(r.wins > 0 ? [row('MOD_VOY_JOURNAL_RIVAL_ROW_BEATEN', numberWithCommas(r.wins))] : []),
      row('MOD_VOY_JOURNAL_RIVAL_ROW_BOUNTY', t('MOD_VOY_ENC_GP', { gp: shortNumber(r.bounty) })),
      ...(r.out ? (sea === '' ? [] : [row('MOD_VOY_JOURNAL_RIVAL_ROW_SEEN', t('MOD_VOY_JOURNAL_RIVAL_SEA', { sea }))])
        // Stacked on a phone, the "So far" head would sit over his state now: this row's value goes unlabelled.
        : [[{ text: t('MOD_VOY_JOURNAL_RIVAL_ROW_NOW') }, { text: t('MOD_VOY_JOURNAL_RIVAL_AWAY', { n: numberWithCommas(r.backIn) }), th: '' }]]),
    ];
    rows.stack = 'words';
    return `<div class="vj-enc-rival">${ledger([t('MOD_VOY_JOURNAL_RIVAL_COL_WHAT'), t('MOD_VOY_JOURNAL_RIVAL_COL_NOW')], rows)}</div>`;
  };
  /** The bands chapter's numbers, from the encounter models (4.33); none without the encounters module. */
  const encVars = () => {
    const en = state.encounters;
    if (en === undefined) return {};
    const { E, R, L, D } = en;
    const n = (x) => `${Math.round(x)}`;
    const V = en.V;
    const rival = V === undefined ? {} : { rivalAfter: n(V.FIRST_AFTER), rivalOdds: n(1 / V.CHANCE), rivalStep: n(V.CARD_STEP * 100), rivalMax: n(E.RIVAL_START.length + E.RIVAL_GAINS.length),
      rivalBase: shortNumber(V.BOUNTY_BASE), rivalPer: shortNumber(V.BOUNTY_STEP), rivalBack: n(V.RETURN_AFTER), rivalWin: shortNumber(V.BOUNTY_WIN), rivalTricorn: n((1 - E.TRICORN_NERVE) * 100) };
    // Road moments and cairns (round 5): their numbers from their models, when those loaded (their lines need Worker Folks).
    const RM = state.roadMoments?.RM;
    const moments = RM === undefined ? {} : { shortOdds: n(RM.SHORT_ODDS * 3), shortHexes: n(RM.SHORT_HEXES), shortLost: n(RM.LOST_MS / 3600000), ignoreHours: n(RM.IGNORED_MS / 3600000), innBelow: n(RM.INN_BELOW * 100),
      innHeal: n(RM.INN_HEAL * 100), innHours: n(RM.INN_MS / 3600000), guideHours: n(RM.GUIDE_MS / 3600000), guideGp: shortNumber(RM.GUIDE_GP) };
    const cairnMax = state.cairns?.max === undefined ? {} : { cairnMax: n(state.cairns.max) };
    return { ...rival, ...moments, ...cairnMax, encHideout: n(R.HIDEOUT_REACH), encBreather: n(R.BREATHER), encDebtPct: n(R.DEBT_PCT), encRaidDays: n(R.RAID_AFTER_MS / (24 * 3600 * 1000)), encTollLow: n(R.TOLL_PCT[1]),
      encTollHigh: n(R.TOLL_PCT[R.MAX_TIER]), encFare: n(R.FARE_HEXES), encHold: n(R.HOLD_SHARE * 100), encWear: n(en.runWear()),
      encRunLand: n(R.RUN_LAND_DROP * 100), encRounds: n(E.MAX_ROUNDS), encHand: n(E.HAND), encPlays: n(E.PLAYS), encTilt: n(R.TILT_GAP),
      encEdge: n(E.EDGE_MAX), encPurseLow: shortNumber(R.purseOf('land', 1)), encPurseHigh: shortNumber(R.purseOf('sea', R.MAX_TIER)),
      encCardDrop: n(L.CARD_DROP * 100), encPressDrop: n(L.CARD_DROP_PRESS * 100), encLoss: n(R.LOSS_SHARE * 100), encBatter: n(E.BATTER),
      encBatterMax: n(E.BATTER * E.BATTER_MAX), encRestH: n(R.REST_MS / 3600000), encPatch: n(R.PATCH_FOOD), encDeckMin: n(E.DECK_MIN),
      encDeckMax: n(E.DECK_MAX), encCharms: n(D.CHARM_SLOTS), encPresets: n(D.PRESETS_MAX), encAwayCap: n(R.AWAY_CAP),
      // A walking Folk's bands (6c): its Resolve, its deck before the lent card, its pack's tolls, its wound, its hunger.
      encFolkResolve: n(E.FOLK_RESOLVE), encFolkDeck: n(E.FOLK_DECK.length + 1), encFolkTollLow: n(R.FOLK_TOLL_PCT[1]),
      encFolkTollHigh: n(R.FOLK_TOLL_PCT[R.MAX_TIER]), encFolkWound: n(R.FOLK_WOUND * 100), encCourierLand: n(R.COURIER_CLAIM.land * 100), encCourierSea: n(R.COURIER_CLAIM.sea * 100), encHunger: n((state.crewModel?.HUNGER_SHARE ?? 0.1) * 100) };
  };
  // ---- the bands chapter's dressing (the user, 30 Oct 2026: "make some text bolding, decorations, icons") ----------
  const fa = (icon, cls = '') => `<i class="fa ${icon}${cls ? ` ${cls}` : ''}" aria-hidden="true"></i>`;
  /** The suits' icons, as the fight draws them (encounter-fight.mjs). */
  const SUIT_ICON = { steel: 'fa-khanda', powder: 'fa-bomb', coin: 'fa-coins', wits: 'fa-chess-knight' };
  /** An icon before each of the chapter's headings. */
  const ENC_HEAD_ICON = { MEET: 'fa-map-signs', ANSWER: 'fa-balance-scale', PRACTICE: 'fa-chalkboard-teacher', ROUND: 'fa-hourglass-half', SUITS: 'fa-layer-group',
    STAKES: 'fa-coins', RAIDS: 'fa-fire', DECK: 'fa-clone', AWAY: 'fa-moon', FOLKS: 'fa-walking', MOMENTS: 'fa-comment-dots', CAIRNS: 'fa-monument',
    BANDS: 'fa-skull-crossbones', RIVAL: 'fa-flag' };
  /** A written section's heading icon (journal-figures-model.mjs), or nothing. */
  const secIcon = (group, sec) => { const i = figures.SECTION_ICONS[group]?.[sec]; return i === undefined ? '' : fa(i, 'vj-h3-icon'); };
  /** A section's list as cards with an icon each, or numbered where its order matters. */
  const listDress = (where, html) => {
    const icons = figures.LIST_CARDS[where];
    if (icons !== undefined) { let i = 0; return html.replace('<ul class="vj-points">', '<ul class="vj-points vj-cardlist">').replace(/<li>/g, () => `<li>${fa(icons[i++] ?? 'fa-circle')}<div>`).replace(/<\/li>/g, '</div></li>'); }
    return figures.LIST_NUMBERED.includes(where) ? html.replace('<ul class="vj-points">', '<ul class="vj-points vj-numbered">') : html;
  };
  const suitMark = (suit, name) => `<span class="vj-suit vj-suit-${suit}">${fa(SUIT_ICON[suit])}<b>${name}</b></span>`;
  /**
   * The game's words in escaped text marked: a suit in its colour with its icon, the moves, bars and answers bold
   * (MOD_VOY_JOURNAL_ENC_TERMS, split on "|"). Longest first, so "Press on" wins over a shorter word.
   */
  const markTerms = (text) => {
    const E = state.encounters?.E;
    if (E === undefined) return text;
    const suits = new Map(E.SUITS.map((k) => [esc(t(E.suitKey(k))), k]));
    const words = [...suits.keys(), ...t('MOD_VOY_JOURNAL_ENC_TERMS').split('|').map((w) => esc(w.trim())).filter((w) => w !== '')]
      .sort((x, y) => y.length - x.length).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    // Not \b: it never fires between Chinese characters, so a translated term would go unmarked.
    return text.replace(new RegExp(`(?<!\\w)(${words.join('|')})(?!\\w)`, 'g'), (m) => (suits.has(m) ? suitMark(suits.get(m), m) : `<b class="vj-term">${m}</b>`));
  };
  /** A section's html dressed: a point's short lead-in ("A win:", "胜利：") bold, then the terms in every text run. */
  const encDress = (html) => jm.boldLeads(html)
    .replace(/>([^<]+)</g, (m, run) => `>${markTerms(run)}<`);
  /** A round in three steps at the head of "How a fight goes": draw, play, their move; the rounds at most. */
  const encSteps = () => {
    const E = state.encounters?.E;
    if (E === undefined) return '';
    const step = (icon, key, n) => `<span class="vj-step">${fa(icon)}<span>${esc(t(key, { n: `${n}` }))}</span></span>`;
    const arrow = `<span class="vj-step-arrow" aria-hidden="true">${fa('fa-long-arrow-alt-right')}</span>`;
    return `<div class="vj-steps">${step('fa-clone', 'MOD_VOY_JOURNAL_ENC_STEP_DRAW', E.HAND)}${arrow}${step('fa-hand-paper', 'MOD_VOY_JOURNAL_ENC_STEP_PLAY', E.PLAYS)}${arrow}`
      + `${step('fa-fist-raised', 'MOD_VOY_JOURNAL_ENC_STEP_THEM', 0)}<span class="vj-step-rounds">${fa('fa-redo-alt')}${esc(t('MOD_VOY_JOURNAL_ENC_STEP_ROUNDS', { n: `${E.MAX_ROUNDS}` }))}</span></div>`;
  };
  /** The tiers: a badge, the grounds (their map colour) and chart seas of each, the odds a hex meets a band, the toll. */
  // One band per tier, read left to right: the tier and its odds and toll, then where on land and where at sea. Every
  // place is a chip that keeps to one line, so a line breaks between places, never inside one (the user).
  const encTiersTable = () => {
    const R = state.encounters?.R;
    if (R === undefined) return '';
    const chip = (icon, html) => `<span class="vj-place">${icon}${html}</span>`;
    const ground = (g) => chip(`<span class="vj-swatch" style="background:${terrainMod.CLASS_INFO[g]?.css ?? 'transparent'}" aria-hidden="true"></span>`, esc(t(terrainMod.classKey(g))));
    const seaName = (port) => { try { return state.charts?.seaName?.(port) ?? port; } catch { return port; } };
    const line = (icon, label, chips) => (chips.length === 0 ? ''
      : `<div class="vj-tierband-line"><span class="vj-tierband-lab">${fa(icon)}${esc(label)}</span><span class="vj-where">${chips.join('')}</span></div>`);
    const stat = (kind, label, html, never = false) => `<span class="vj-stat vj-stat-${kind}${never ? ' vj-stat-never' : ''}"><small>${esc(label)}</small><b>${html}</b></span>`;
    let html = '';
    for (let tier = 0; tier <= R.MAX_TIER; tier++) {
      const land = Object.keys(R.GROUND_TIER).filter((g) => R.GROUND_TIER[g] === tier).map(ground);
      // Ground one tier lower is this tier near the hideout.
      if (tier > 0 && Object.values(R.GROUND_TIER).includes(tier - 1)) land.push(chip(fa('fa-campground'), esc(t('MOD_VOY_JOURNAL_ENC_HIDEOUT', { n: `${tier - 1}` }))));
      const sea = Object.keys(R.SEA_TIER).filter((p) => R.SEA_TIER[p] === tier).map((p) => chip(fa('fa-water'), esc(seaName(p))));
      if (tier === R.CLOUD_EDGE_TIER) sea.push(chip(fa('fa-cloud'), esc(t('MOD_VOY_JOURNAL_ENC_CLOUD'))));
      const safe = !(R.ODDS[tier] > 0);
      html += `<div class="vj-tierband"><div class="vj-tierband-head"><span class="vj-tier vj-tier-${tier}">${tier}</span>`
        + `<span class="vj-tierband-name">${esc(t('MOD_VOY_JOURNAL_ENC_TIER_N', { n: `${tier}` }))}</span>`
        + stat('odds', t('MOD_VOY_JOURNAL_ENC_COL_ODDS'), esc(safe ? t('MOD_VOY_JOURNAL_ENC_SAFE') : t('MOD_VOY_JOURNAL_ENC_ODDS', { n: `${Math.round(1 / R.ODDS[tier])}` })), safe)
        + stat('toll', t('MOD_VOY_JOURNAL_ENC_COL_TOLL'), esc(safe ? '—' : t('MOD_VOY_JOURNAL_ENC_TOLL', { pct: `${R.TOLL_PCT[tier]}` })), safe) + '</div>'
        + line('fa-road', t('MOD_VOY_ENC_ON_LAND'), land) + line('fa-ship', t('MOD_VOY_ENC_AT_SEA'), sea) + '</div>';
    }
    return `<div class="vj-enc-tiers">${html}</div>`;
  };
  /** The combos of each suit (two and three in a round) and the mixed ones: the name in the suit's colour, what it does. */
  const encCombosTable = () => {
    const E = state.encounters?.E;
    if (E === undefined) return '';
    const combo = (suit, k, tag = '') => `<span class="vj-combo${suit === 'mixed' ? '' : ` vj-suit-${suit}`}">${esc(t(E.comboKey(suit, k)))}${tag}</span>`
      + `<span class="vj-combo-fx">${markTerms(esc(t(`${E.comboKey(suit, k)}_TEXT`)))}</span>`;
    const rows = E.SUITS.map((suit) => [{ html: suitMark(suit, esc(t(E.suitKey(suit)))) }, { html: combo(suit, 2) }, { html: combo(suit, 3) }]);
    const n = (k) => `<span class="vj-combo-n">${esc(t('MOD_VOY_JOURNAL_ENC_SUITS_N', { n: `${k}` }))}</span>`;
    rows.push([{ html: `<span class="vj-suit vj-suit-mixed">${fa('fa-th-large')}<b>${esc(t('MOD_VOY_JOURNAL_ENC_MIXED'))}</b></span>` }, { html: combo('mixed', 3, n(3)) }, { html: combo('mixed', 4, n(4)) }]);
    return `<div class="vj-enc-combos">${ledger([t('MOD_VOY_JOURNAL_ENC_COL_SUIT'), t('MOD_VOY_JOURNAL_ENC_COL_TWO'), t('MOD_VOY_JOURNAL_ENC_COL_THREE')], rows)}</div>`;
  };
  /** The six bands: their trophy's art as an emblem, where each is met, and their habits (the meet popup's own line). */
  const encBandsTable = () => {
    const E = state.encounters?.E;
    const L = state.encounters?.L;
    if (E === undefined) return '';
    const WHERE = { land: ['fa-road'], sea: ['fa-water'], any: ['fa-road', 'fa-water'] };
    const where = (w) => `${(WHERE[w] ?? []).map((i) => fa(i)).join('')}${esc(t(w === 'sea' ? 'MOD_VOY_ENC_AT_SEA' : w === 'land' ? 'MOD_VOY_ENC_ON_LAND' : 'MOD_VOY_JOURNAL_ENC_BOTH'))}`;
    const emblem = (id) => { const tr = L?.LOOT?.[id]?.trophy; return tr === undefined ? '' : `<img src="${esc(ctx.getResourceUrl(`assets/trophy_${tr}.webp`))}" alt="">`; };
    // The rival captain (round 5) has his own page, not a row here.
    const rows = Object.values(E.BANDS).filter((b) => b.unique !== true).map((b) => [
      { html: `<span class="vj-band">${emblem(b.id)}<span><b>${esc(t(b.key))}</b><span class="vj-band-where">${where(b.where)}</span></span></span>`, plain: true },
      { html: markTerms(esc(t(`${b.key}_HABIT`))) }]);
    return `<div class="vj-enc-bands">${ledger([t('MOD_VOY_JOURNAL_ENC_COL_BAND'), t('MOD_VOY_JOURNAL_ENC_COL_HABIT')], rows)}</div>`;
  };
  // The relics are named only in Ancient Relics mode (the user, 22 Oct 2026: "drop if not on"); a text that names them
  // has a relic-free twin (build .404 for the outfit guide and the leaving chapter).
  const relicsOn = () => { try { return state.gear?.relicsOn?.() === true; } catch { return false; } };
  const NO_RELICS = {
    MOD_VOY_JOURNAL_GUIDE_OUTFIT_POINTS: 'MOD_VOY_JOURNAL_GUIDE_OUTFIT_POINTS_NR',
    MOD_VOY_JOURNAL_CH_LEAVING_WHAT_BODY: 'MOD_VOY_JOURNAL_CH_LEAVING_WHAT_BODY_NR',
  };
  const relicKey = (key) => (relicsOn() ? key : NO_RELICS[key] ?? key);
  // Into the Abyss is named only for those who have it (the user, 16 Dec 2026): a paragraph that names it in passing
  // has a twin without it (Eternal Darkness is its season).
  const NO_ITA = { MOD_VOY_JOURNAL_CH_WEATHER_RARE_BODY: 'MOD_VOY_JOURNAL_CH_WEATHER_RARE_BODY_NOITA' };
  const itaKey = (key) => (itaOn() ? key : NO_ITA[key] ?? key);
  /** The gear's pace and cargo pay worn now, and their ceilings (gear.mjs, build .394); zeros without the gear module. */
  const gearVars = () => {
    let e = {};
    try { e = state.gear?.effects?.() ?? {}; } catch { e = {}; }
    const caps = state.gear?.CAPS ?? {};
    // What the cut comes from, relic-free outside Ancient Relics mode.
    const on = relicsOn();
    return { gearPace: `${e.paceCut ?? 0}`, gearPaceCap: `${caps.paceCut ?? ''}`, gearPay: `${e.cargoPay ?? 0}`, gearPayCap: `${caps.cargoPay ?? ''}`,
      gearPaceFrom: t(on ? 'MOD_VOY_JOURNAL_GEAR_PACE_FROM' : 'MOD_VOY_JOURNAL_GEAR_PACE_FROM_NR'), gearPayFrom: t(on ? 'MOD_VOY_JOURNAL_GEAR_PAY_FROM' : 'MOD_VOY_JOURNAL_GEAR_PAY_FROM_NR') };
  };
  /**
   * The Crew chapter's Worker Folks numbers from its API (build .386; they were typed): promotion's Hiring level, the
   * mastery gates, the promotion cost share, the Shift Slot caps. Without the API (an older Worker Folks): the
   * numbers as of its 1.2.0, so the page never shows a blank. Build .423: the Hiring XP an hour, qualification,
   * the firing severance, the crew bonus, Work Orders and marks, from its .147 rules; `wfHas` says which it reports,
   * for the `{wf:…}` lines (journal-model.mjs folksLines).
   */
  const folksRules = () => { try { return state.folksApi?.()?.rules?.(); } catch { return undefined; } };
  const crewVars = () => {
    const r = folksRules();
    const gates = r?.masteryGates?.length > 0 ? [...r.masteryGates] : [20, 40, 60, 80];
    const caps = r?.slotCaps?.length > 0 ? [...r.slotCaps] : [2, 4, 7, 10];
    const orList = (xs) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(getLangString('MOD_VOY_GATE_LIST_SEP'))} ${t('MOD_VOY_JOURNAL_LIST_OR')} ${xs[xs.length - 1]}`);
    const byRank = (xs) => (Array.isArray(xs) && xs.length === jm.CREW_TIERS.length ? jm.CREW_TIERS.map((x, i) => `${roleName(x.tier)} ${shortNumber(xs[i])}`).join(getLangString('MOD_VOY_GATE_LIST_SEP')) : '');
    const pct = (x) => `${Math.round(x * 100)}`;
    const sev = Array.isArray(r?.firingSeverance) ? r.firingSeverance.map(([level, rate], i) => (i === 0 ? t('MOD_VOY_JOURNAL_CREW_SEV_FIRST', { pct: pct(rate) })
      : rate > 0 ? t('MOD_VOY_JOURNAL_CREW_SEV_STEP', { pct: pct(rate), level: `${level}` }) : t('MOD_VOY_JOURNAL_CREW_SEV_NONE', { level: `${level}` }))).join(getLangString('MOD_VOY_GATE_LIST_SEP')) : '';
    const cb = r?.crewBonus;
    // Worker Folks up to 1.3.0: +3% a Foreman, 15% at most, no Hiring 99 step.
    const cbCap = cb?.topMax > cb?.max ? t('MOD_VOY_JOURNAL_CREW_CB_TOP', { max: `${cb.max}`, top: `${cb.topMax}`, level: `${cb.topLevel}` }) : pctOf(cb?.max ?? 15);
    const vars = { promoLevel: `${r?.promotionLevel ?? 10}`, masteryGates: orList(gates), promoShare: `${Math.round((r?.promotionCostRate ?? 0.6) * 100)}`, slotCaps: caps.join(getLangString('MOD_VOY_GATE_LIST_SEP')),
      // Worker Folks API v18 (.400): Folk work pays the tier's base XP times a factor that grows with the Hiring level;
      // `hiringXPPerHourNow` is that rate at the current level. Older Worker Folks have the flat base table only.
      // The level-adjusted rate has decimals (579.98); the short number would cut it to 579, so round it first.
      xpPerHour: byRank(r?.hiringXPPerHour), xpPerHourNow: byRank(Array.isArray(r?.hiringXPPerHourNow) ? r.hiringXPPerHourNow.map((x) => Math.round(x)) : undefined),
      qualLevels: byRank(r?.qualification), qualLower: `${r?.qualificationLowering ?? ''}`, sevSteps: sev,
      cbPer: `${cb?.per ?? 3}`, cbCap, ordersLevel: `${r?.workOrdersLevel ?? ''}`, marksLevel: `${r?.marksLevel ?? ''}`, marksPct: Number.isFinite(r?.marksShare) ? pct(r.marksShare) : '' };
    vars.wfHas = { xp: vars.xpPerHour !== '' && vars.xpPerHourNow === '', xpnow: vars.xpPerHourNow !== '', qual: vars.qualLevels !== '' && vars.qualLower !== '', sev: sev !== '',
      orders: vars.ordersLevel !== '', marks: vars.marksLevel !== '' && vars.marksPct !== '',
      // A Worker Folks that keeps a place's map: Folks work, walk and run routes on the Abyss too.
      maps: state.folksMapOk?.() === true };
    return vars;
  };
  /** A guide page's account under its lesson (journal-model.mjs JOURNAL_GUIDE_SECTIONS), drawn as a chapter's sections. */
  const guideSections = (id) => {
    const spec = jm.JOURNAL_GUIDE_SECTIONS[id];
    if (spec === undefined) return '';
    const vars = bookVars();
    return spec.sections.map((sec) => {
      const lines = bookLines(t(`MOD_VOY_JOURNAL_CH_${spec.from}_${sec}_BODY`, vars), vars.wfHas);
      // The Quay key (1.8.1), under the board's first line while it is set.
      if (spec.from === 'CARGO' && sec === 'BOARD' && vars.quay !== '') lines.splice(1, 0, t('MOD_VOY_JOURNAL_CH_CARGO_BOARD_KEY', vars));
      return `<div class="vj-section"><h3 class="vj-h3">${secIcon(spec.from, sec)}${esc(t(`MOD_VOY_JOURNAL_CH_${spec.from}_${sec}_HEAD`))}</h3>${prose(lines)}</div>`;
    }).join('');
  };
  const writtenBody = (id) => {
    const spec = jm.JOURNAL_WRITTEN[id];
    const key = id.toUpperCase();
    const vars = bookVars();
    const line = (k) => bookLines(t(k, vars), vars.wfHas);
    let html = id === 'lighthouse' ? lighthouse() : '';
    for (const sec of spec.sections) {
      // The map's key line follows the setting: a cleared key turns the shortcut off.
      // So does the foreword's journal key line (build .118).
      const bodyKey = id === 'map' && sec === 'KEYS' && vars.key === '' ? `MOD_VOY_JOURNAL_CH_MAP_KEYS_BODY_OFF`
        : id === 'foreword' && sec === 'BOOK' && vars.journal === '' ? `MOD_VOY_JOURNAL_CH_FOREWORD_BOOK_BODY_OFF` : itaKey(relicKey(`MOD_VOY_JOURNAL_CH_${key}_${sec}_BODY`));
      const lines = line(bodyKey);
      // A section all of whose lines tell of a feature this Worker Folks lacks is left out, heading and all.
      if (lines.length === 0) continue;
      // The map key (build .171) opens the map from any page: one more line while it is set.
      if (id === 'map' && sec === 'KEYS' && vars.map !== '') lines.unshift(t('MOD_VOY_JOURNAL_CH_MAP_KEYS_OPEN', vars));
      // The Places key (1.8.1) gets its line while it is set.
      if (id === 'map' && sec === 'PLACES' && vars.places !== '') lines.push(t('MOD_VOY_JOURNAL_CH_MAP_PLACES_KEY', vars));
      // The Abyss's squalls in the words the map's panel uses; a note while its realm is still shut (build .791).
      if (id === 'abyss' && sec === 'SKIES') lines.push(`- ${t('MOD_VOY_SQUALL_HINT', state.weather?.hintVars?.() ?? {})}`);
      if (id === 'abyss' && sec === 'WORK' && state.abyss?.open?.() !== true) lines.push(`> ${t('MOD_VOY_JOURNAL_ABYSS_SHUT', vars)}`);
      const body = spec.points ? `<ul class="vj-points">${lines.map((l) => `<li>${rich(l)}</li>`).join('')}</ul>` : prose(lines, figures.WRITTEN_FIGS[id]?.[sec]);
      // The bands chapter (the user, 30 Oct 2026): an icon on each heading, the game's words marked.
      const headIcon = id === 'encounters' && ENC_HEAD_ICON[sec] ? fa(ENC_HEAD_ICON[sec], 'vj-h3-icon') : secIcon(id, sec);
      html += `<div class="vj-section${spec.warn?.includes(sec) ? ' vj-warn' : ''}"><h3 class="vj-h3">${headIcon}${esc(t(`MOD_VOY_JOURNAL_CH_${key}_${sec}_HEAD`))}</h3>${listDress(`${id}.${sec}`, id === 'encounters' ? (sec === 'ROUND' ? encSteps() : '') + encDress(body) : body)}</div>`;
      if (id === 'foreword' && sec === 'WHO') html += galleon();
      if (id === 'settings' && sec === 'EASIER') html += settingsTable();
      if (id === 'weather' && sec === 'SEASON') html += weatherNow();
      if (id === 'encounters' && sec === 'MEET') html += encTiersTable();
      if (id === 'encounters' && sec === 'PRACTICE' && state.encounterPractice !== undefined) html += `<div class="vj-foot vj-foot-end"><button type="button" class="vj-btn" data-vj-practice="1">${esc(t('MOD_VOY_ENC_PRACTICE_BTN'))}</button></div>`;
      if (id === 'encounters' && sec === 'SUITS') html += encCombosTable();
      if (id === 'encounters' && sec === 'BANDS') html += encBandsTable();
      if (id === 'encounters' && sec === 'RIVAL') html += encRivalTable();
      if (id === 'settings' && sec === 'KEYS') html += keysTable();
      if (id === 'lands' && sec === 'KINDS') html += landsTable();
      if (id === 'lands' && sec === 'FEATURES') html += featuresTable();
      if (id === 'road' && sec === 'MOUNTS') html += mountsTable() + unicorn();
      if (id === 'road' && sec === 'SIGN') html += signLedger();
      if (id === 'abyss') html += abyssLedger(sec);
      if (id === 'crew_hire' && sec === 'START') html += crewAboard();
      if (id === 'crew_hire' && sec === 'WORKER') html += crewQual(vars);
      if (id === 'crew_ranks' && sec === 'TIERS') html += crewTiers();
      if (id === 'crew_ranks' && sec === 'LICENCES') html += crewLicences();
      if (id === 'adventure' && sec === 'FIRST') { try { const band = state.compass?.firstSteps?.(0); if (band !== undefined) html += bookSections([{ ...band, head: undefined }]); } catch (e) { log('journal first steps failed', e); } }
    }
    if (id === 'crew_tips') html += crewTheirTips();
    return html;
  };

  // The road chapter (build .170): live from the shop and the sign's record.
  const shopPurchase = (id) => { try { return game.shop.purchases.getObjectByID(`voyage:${id}`); } catch { return undefined; } };
  const owns = (p) => { try { return p !== undefined && game.shop.getPurchaseCount(p) > 0; } catch { return false; } };
  /** A purchase's price as the shop has it: each currency and item as its icon, the count, then its name. */
  const priceHtml = (p) => {
    const bits = [];
    try {
      for (const c of p.costs.currencies ?? []) {
        const n = typeof c.cost === 'number' ? c.cost : 0;
        bits.push(`<span class="vj-cost"><img src="${c.currency.media}" alt="">${esc(shortNumber(n))} ${esc(c.currency.name)}</span>`);
      }
      for (const { item, quantity } of p.costs.items ?? []) bits.push(`<span class="vj-cost"><img src="${item.media}" alt="">${esc(numberWithCommas(quantity))} ${esc(item.name)}</span>`);
    } catch (e) { log('journal price failed', e); }
    return bits.join('');
  };
  const mountsTable = () => {
    const M = state.landModel;
    if (M === undefined) return '';
    // Phase 5a: with timed travel the mounts give land speed, not a GP cut.
    const timed = state.timed?.() === true;
    const pace = (m) => (timed ? m.speed : m.cut * 100);
    const paceMax = Math.max(...M.MOUNTS.map(pace));
    const rows = M.MOUNTS.map((m) => {
      const p = shopPurchase(m.id);
      const mine = owns(p);
      // "Yours" under the name, not a column of its own: the page is narrow (build .172).
      return [{ html: `<span class="vj-mount">${p?.media ? `<img src="${p.media}" alt="">` : ''}<span><b>${esc(p?.name ?? m.id)}</b>${mine ? `<span class="vj-yes">${esc(t('MOD_VOY_JOURNAL_ROAD_YOURS'))}</span>` : ''}</span></span>` },
        { text: `${m.level}`, cls: 'vj-num' }, { html: figures.barCell(esc(timed ? `×${decimal(m.speed, 2)}` : pctOf(Math.round(m.cut * 100))), pace(m), paceMax), cls: 'vj-figcell' },
        { html: p === undefined ? '' : `<span class="vj-costs">${priceHtml(p)}</span>` }];
    });
    rows.numeric = [false, true, false, false];
    rows.stack = true; // four columns do not fit a phone: each row stacks under its name there
    return ledger([t('MOD_VOY_JOURNAL_ROAD_COL_MOUNT'), t('MOD_VOY_JOURNAL_ROAD_COL_LEVEL'), t(timed ? 'MOD_VOY_JOURNAL_ROAD_COL_SPEED' : 'MOD_VOY_JOURNAL_ROAD_COL_CUT'), t('MOD_VOY_JOURNAL_ROAD_COL_PRICE')], rows);
  };
  // ---- the Abyss chapter's ledgers (build .791), live from the maps, the shop and the models ----
  /** A price as its currency's icon, the amount and the name ('Abyssal Pieces', 'GP'). */
  const costSpan = (cur, n) => `<span class="vj-cost">${cur?.media ? `<img src="${cur.media}" alt="">` : ''}${esc(shortNumber(n))} ${esc(cur?.name ?? '')}</span>`;
  const travelMult = () => { try { const m = game.cartography?.travelCostMultiplier; return Number.isFinite(m) ? m : 1; } catch { return 1; } };
  /** The two ways through: the portal on the world map, the gate on the Abyss; where each is and how far from you. */
  const abyssDoors = () => {
    const A = state.abyss;
    const n = A.names?.() ?? {};
    const row = (name, h) => [{ html: `<b>${esc(name)}</b>` }, { text: at(h.q, h.r, h.m), cls: 'vj-num' }, { text: fromHere(h), plain: true }];
    const rows = [row(n.portal ?? '', { q: A.PORTAL.q, r: A.PORTAL.r }), row(n.gate ?? '', { q: A.GATE.q, r: A.GATE.r, m: 'abyss' })];
    rows.numeric = [false, true, false];
    return ledger([t('MOD_VOY_JOURNAL_COL_PLACE'), t('MOD_VOY_JOURNAL_COL_HEX'), t('MOD_VOY_JOURNAL_COL_FROM_HERE')], rows);
  };
  /** The Abyss's reaches, as Pilotage names them (literal keys, for the language check). */
  const ABYSS_REACHES = { sea: 'MOD_VOY_PILOT_ABYSS_SEA', blight: 'MOD_VOY_PILOT_ABYSS_BLIGHT', fear: 'MOD_VOY_PILOT_ABYSS_FEAR', nightmares: 'MOD_VOY_PILOT_ABYSS_NIGHTMARES', void: 'MOD_VOY_PILOT_ABYSS_VOID' };
  /**
   * A land and a sea hex of each reach at today's price: its Abyssal Pieces from the game's hex, and the GP it costs
   * when they run short (its record's, the game's travel cost bonus and the mount's cut on land as land.mjs pays it).
   */
  const abyssPrices = () => {
    const A = state.abyss;
    const L = state.landModel;
    const tbl = A?.table;
    if (tbl === undefined || L?.hexGp === undefined) return '';
    const apc = state.apCurrency?.();
    const mult = travelMult();
    const tier = state.timed?.() === true ? 0 : state.land?.tier?.() ?? 0;
    const rings = tbl.meta?.rings ?? {};
    const sample = {};
    for (const h of tbl.hexes ?? []) {
      const ring = rings[`${h.q},${h.r}`];
      if (ABYSS_REACHES[ring] === undefined) continue;
      sample[ring] ??= {};
      sample[ring][shipModel.isSea(h) ? 'sea' : 'land'] ??= h;
    }
    const apOf = (h) => {
      let n = 0;
      try { for (const c of A.map.getHex(new HexCoords(h.q, h.r))?.travelCost?.currencies ?? []) if (c.currency === apc) n += c.quantity; } catch {}
      return n;
    };
    // The skill tree's cut on Abyss travel, as land-model pricePath takes it.
    let am = 1;
    try { const e = state.tree?.effects?.(); if (e !== undefined) am = state.tree.T.abyssTravelFactor(e); } catch { am = 1; }
    const cut = (x) => (am === 1 ? x : Math.ceil(x * am));
    const cell = (h, land) => {
      if (h === undefined) return { text: t('MOD_VOY_HELP_NONE') };
      const gp = cut(L.hexGp(Number.isFinite(h.gp) ? h.gp : 0, mult, tier, land));
      return { html: `<span class="vj-costs">${apc === undefined ? '' : costSpan(apc, cut(Math.floor(apOf(h) * mult)))}${costSpan(game.gp, gp)}</span>` };
    };
    const rows = Object.keys(ABYSS_REACHES).filter((r) => sample[r] !== undefined)
      .map((r) => [{ html: `<b>${esc(t(ABYSS_REACHES[r]))}</b>` }, cell(sample[r].land, true), cell(sample[r].sea, false)]);
    if (rows.length === 0) return '';
    rows.stack = true;
    return ledger([t('MOD_VOY_JOURNAL_ABYSS_COL_AREA'), t('MOD_VOY_JOURNAL_ABYSS_COL_LAND'), t('MOD_VOY_JOURNAL_ABYSS_COL_SEA')], rows);
  };
  /** The Abyss's harbours: where each is and how far, once you know its hex (the game's fog keeps the rest). */
  const abyssHarbours = () => {
    const ports = (state.cargo?.allPorts?.() ?? []).filter((p) => p.m === 'abyss');
    if (ports.length === 0) return '';
    const unknown = { text: t('MOD_VOY_JOURNAL_ABYSS_UNFOUND'), cls: 'vj-faint', plain: true };
    const rows = ports.map((p) => {
      const h = { q: p.q, r: p.r, m: 'abyss' };
      let known = false;
      try { known = state.knowledge?.isKnown?.(h) === true; } catch { known = false; }
      return [{ html: `<b>${esc(state.cargo.portName?.(p.poi) ?? p.poi)}</b>` }, known ? { text: at(h.q, h.r, 'abyss'), cls: 'vj-num' } : { text: t('MOD_VOY_HELP_NONE'), cls: 'vj-num' }, known ? { text: fromHere(h), plain: true } : unknown];
    });
    rows.numeric = [false, true, false];
    return ledger([t('MOD_VOY_JOURNAL_COL_PLACE'), t('MOD_VOY_JOURNAL_COL_HEX'), t('MOD_VOY_JOURNAL_COL_FROM_HERE')], rows);
  };
  /** The portage's terms for each vessel: the time and the haulers' fee a road hex (ship-model PORTAGE, today's travel cost). */
  const abyssPortage = () => {
    const P = shipModel?.PORTAGE;
    const L = state.landModel;
    if (P === undefined || L?.hexGp === undefined) return '';
    const apc = state.apCurrency?.();
    const mult = travelMult();
    const sep = getLangString('MOD_VOY_GATE_LIST_SEP');
    const time = (ms) => state.clock?.duration?.(ms) ?? `${Math.round(ms / 60000)}`;
    const row = (names, terms) => [{ html: `<b>${esc(names.join(sep))}</b>` }, { text: time(terms.ms), cls: 'vj-num' },
      { html: `<span class="vj-costs">${apc === undefined ? '' : costSpan(apc, Math.floor(terms.ap * mult))}${costSpan(game.gp, L.hexGp(terms.gp, mult, 0, false))}</span>` }];
    const rows = [row([t('MOD_VOY_HULL_NAME_DINGHY'), t('MOD_VOY_HULL_NAME_LONGBOAT')], shipModel.portageTerms('boat')),
      row([t('MOD_VOY_HULL_NAME_BRIG'), t('MOD_VOY_HULL_NAME_GALLEON')], shipModel.portageTerms('ship'))];
    rows.numeric = [false, true, false];
    rows.stack = true;
    return ledger([t('MOD_VOY_JOURNAL_BILL_COL_VESSEL'), t('MOD_VOY_JOURNAL_ABYSS_COL_HAUL'), t('MOD_VOY_JOURNAL_ABYSS_COL_FEE')], rows);
  };
  /**
   * The Abyss's skies: each with its share of the turns, its odds of a void squall and what it does (weather.mjs
   * skies(), when it offers them), then the sky over you now while you are on the Abyss with its weather on.
   */
  const abyssSkies = () => {
    const wx = state.weather;
    let html = '';
    let list;
    try { list = wx?.skies?.(); } catch (e) { log('journal skies failed', e); }
    if (Array.isArray(list) && list.length > 0) {
      const rows = list.map((s) => [{ html: `<span class="vj-mount">${fa(s.icon ?? 'fa-cloud')}<b>${esc(s.name)}</b></span>`, plain: true },
        { text: pctOf(Math.round((s.share ?? 0) * 100)), cls: 'vj-num' },
        { text: s.squall > 0 ? oddsText(s.squall) : t('MOD_VOY_HELP_NONE'), cls: 'vj-num', plain: true },
        { text: s.hint ?? '', plain: true }]);
      rows.numeric = [false, true, true, false];
      rows.stack = true;
      html += ledger([t('MOD_VOY_JOURNAL_ABYSS_COL_SKY'), t('MOD_VOY_JOURNAL_ABYSS_COL_TURNS'), t('MOD_VOY_JOURNAL_ABYSS_COL_SQUALL'), t('MOD_VOY_JOURNAL_KEYS_COL_DOES')], rows);
    }
    let s;
    try { s = wx?.sky?.(); } catch { s = undefined; }
    if (s !== undefined) {
      const off = { text: t('MOD_VOY_JOURNAL_OFF'), cls: 'text-muted' };
      const rows = [[t('MOD_VOY_JOURNAL_ABYSS_COL_SKY'), { text: helpLayout.sentences(s.name, wx.skyNextWords?.(s)), plain: true }]];
      const w = wx.wind?.();
      rows.push([t('MOD_VOY_JOURNAL_WX_WIND'), w === undefined ? off : { text: t('MOD_VOY_JOURNAL_WX_WIND_NOW', { from: w.word, time: state.clock?.duration?.(w.msLeft) ?? `${Math.round(w.msLeft / 3600000)}h` }), plain: true }]);
      const p = wx.stormOdds?.();
      rows.push([t('MOD_VOY_JOURNAL_ABYSS_COL_SQUALL'), Number.isFinite(p) && p > 0 ? { text: oddsText(p), plain: true } : off]);
      rows.numeric = [false, false];
      html += ledger([t('MOD_VOY_JOURNAL_WX_COL'), t('MOD_VOY_JOURNAL_COL_NOW')], rows);
    }
    return html;
  };
  /** The Abyss's own purchases for Folks there, laid out as the road's: needs a Worker Folks that keeps maps. */
  const abyssShop = () => {
    if (!folksOn() || state.folksMapOk?.() !== true) return '';
    const rows = ['Abyssal_Walking_Orders', 'Abyssal_Couriers_Licence', 'Abyssal_Supply_Contracts'].map(shopPurchase).filter((p) => p !== undefined).map((p) => {
      let level;
      try { level = p.purchaseRequirements?.find((r) => r.type === 'SkillLevel')?.level; } catch { level = undefined; }
      return [{ html: `<span class="vj-mount">${p.media ? `<img src="${p.media}" alt="">` : ''}<span><b>${esc(p.name)}</b>${owns(p) ? `<span class="vj-yes">${esc(t('MOD_VOY_JOURNAL_ROAD_YOURS'))}</span>` : ''}</span></span>` },
        { text: level === undefined ? t('MOD_VOY_HELP_NONE') : `${level}`, cls: 'vj-num' }, { html: `<span class="vj-costs">${priceHtml(p)}</span>` }];
    });
    if (rows.length === 0) return '';
    rows.numeric = [false, true, false];
    rows.stack = true;
    return ledger([t('MOD_VOY_JOURNAL_ROAD_COL_MOUNT'), t('MOD_VOY_JOURNAL_ROAD_COL_LEVEL'), t('MOD_VOY_JOURNAL_ROAD_COL_PRICE')], rows);
  };
  /** The live part under a section of the Abyss chapter. */
  const abyssLedger = (sec) => {
    if (!itaOn()) return '';
    try {
      if (sec === 'PORTAL') return abyssDoors();
      if (sec === 'PAY') return abyssPrices();
      if (sec === 'HARBOURS') return abyssHarbours();
      if (sec === 'PORTAGE') return abyssPortage();
      if (sec === 'SKIES') return abyssSkies();
      if (sec === 'WORK') return abyssShop();
    } catch (e) { log('journal Abyss ledger failed', e); }
    return '';
  };
  // The shipwright's bill (build .178, the hull chapter): every hull's price live from ship-model.mjs, laid out like
  // the mounts ledger: hull icon, name, Yours (or what it was rebuilt as), where and how it is had, reach and crates.
  const shipBill = () => {
    if (shipModel?.shipBill === undefined) return '';
    const boat = state.ship?.boat?.()?.hull;
    const big = state.ship?.big?.()?.hull;
    const item = (id) => { try { return game.items.getObjectByID(id); } catch { return undefined; } };
    /** GP short (2.5M), item counts exact. */
    const cost = (media, n, name, fmt = numberWithCommas) => `<span class="vj-cost">${media ? `<img src="${media}" alt="">` : ''}${esc(fmt(n))} ${esc(name)}</span>`;
    const rows = shipModel.shipBill(state.ship?.canFish?.() !== false, state.toth?.() === true).map((b) => {
      const key = b.id.toUpperCase();
      const mine = b.id === boat || b.id === big;
      const rebuiltAs = b.id === 'dinghy' && boat === 'longboat' ? 'LONGBOAT' : b.id === 'brig' && (big === 'galleon' || big === 'clipper') ? 'GALLEON' : b.id === 'galleon' && big === 'clipper' ? 'CLIPPER' : undefined;
      const mark = mine ? `<span class="vj-yes">${esc(t('MOD_VOY_JOURNAL_ROAD_YOURS'))}</span>`
        : rebuiltAs !== undefined ? `<span class="vj-bill-line vj-bill-rebuilt">${esc(t(`MOD_VOY_JOURNAL_BILL_REBUILT_${rebuiltAs}`))}</span>` : '';
      const reach = Number.isFinite(b.reach) ? t('MOD_VOY_JOURNAL_BILL_REACH', { reach: `${b.reach}`, hold: `${b.hold}` }) : t('MOD_VOY_JOURNAL_BILL_ANY_SEA', { hold: `${b.hold}` });
      const name = `<span class="vj-hull"><img src="${ctx.getResourceUrl(shipModel.HULLS[b.id].media)}" alt=""><span><b>${esc(t(shipModel.hullNameKey(b.id)))}</b>${mark}`
        + `<span class="vj-bill-line">${esc(t(`MOD_VOY_JOURNAL_BILL_WHERE_${key}`))}</span><span class="vj-bill-line">${esc(reach)}</span></span></span>`;
      const price = [cost(game.gp.media, b.gp, game.gp.name, shortNumber)];
      for (const { id, quantity } of b.items) { const it = item(id); if (it !== undefined) price.push(cost(it.media, quantity, it.name)); }
      return [{ html: name }, { text: b.level > 0 ? `${b.level}` : '—', cls: 'vj-num' }, { html: `<span class="vj-costs">${price.join('')}</span>` }];
    });
    rows.numeric = [false, true, false];
    return `<div class="vj-section vj-bill"><h3 class="vj-h3">${esc(t('MOD_VOY_JOURNAL_BILL_HEAD'))}</h3><p class="vj-p">${esc(t('MOD_VOY_JOURNAL_BILL_BODY'))}</p>`
      + ledger([t('MOD_VOY_JOURNAL_BILL_COL_VESSEL'), t('MOD_VOY_JOURNAL_ROAD_COL_LEVEL'), t('MOD_VOY_JOURNAL_ROAD_COL_PRICE')], rows)
      + note(t('MOD_VOY_JOURNAL_BILL_BONES')) + '</div>';
  };
  const atHex = (hex) => { try { const o = hex.to_oddq(); return `(${o.col},\u00a0${o.row})`; } catch { return `(${hex.q},\u00a0${hex.r})`; } };
  /** Where the sign is now, and the places with buffs found so far (their buffs as the game writes them). */
  const signLedger = () => {
    const L = state.land;
    if (L === undefined) return '';
    const signP = shopPurchase(state.landModel?.SIGN.id ?? 'Crossroads_Sign');
    const level = `${state.landModel?.SIGN.level ?? 35}`;
    const here = L.signPoi();
    const now = !L.signOwned() ? t('MOD_VOY_JOURNAL_ROAD_SIGN_SHOP', { level })
      : here === undefined ? t('MOD_VOY_JOURNAL_ROAD_SIGN_CARRIED') : t('MOD_VOY_JOURNAL_ROAD_SIGN_AT', { place: `${here.name} ${atHex(here.hex)}` });
    let html = `<p class="vj-p"><b>${esc(now)}</b></p>`;
    if (!L.signOwned() && signP !== undefined) html += `<p class="vj-p vj-costs"><span>${esc(t('MOD_VOY_JOURNAL_ROAD_COL_PRICE'))}${esc(t('MOD_VOY_COLON').trimEnd())}</span>${priceHtml(signP)}</p>`;
    const found = [];
    let hidden = 0;
    try {
      for (const map of game.cartography.worldMaps.allObjects) {
        for (const poi of map.pointsOfInterest.allObjects) {
          if (poi.activeStats?.hasStats !== true) continue;
          if (poi.isDiscovered !== true) { hidden++; continue; }
          let buffs = [];
          try { buffs = poi.activeStats.describeAsSpans(1, game.cartography.hasCarthuluPet ? 2 : 1); } catch {}
          found.push({ poi, buffs });
        }
      }
    } catch (e) { log('journal sign places failed', e); }
    if (found.length > 0) {
      const rows = found.map(({ poi, buffs }) => [
        { html: `<b>${esc(poi.name)}</b> ${esc(atHex(poi.hex))}${here === poi ? ` <span class="vj-yes">${esc(t('MOD_VOY_JOURNAL_ROAD_SIGN_HERE'))}</span>` : ''}` },
        { html: `<span class="vj-buffs">${buffs.map((b) => `<span class="${esc(b.className || 'text-success')}">${esc(b.textContent)}</span>`).join('')}</span>` }]);
      html += `<h3 class="vj-h3">${esc(t('MOD_VOY_JOURNAL_ROAD_PLACES'))}</h3>` + ledger([t('MOD_VOY_JOURNAL_ROAD_COL_PLACE'), t('MOD_VOY_JOURNAL_ROAD_COL_BUFFS')], rows);
    }
    if (hidden > 0) html += `<p class="vj-p">${esc(t(found.length > 0 ? 'MOD_VOY_JOURNAL_ROAD_MORE' : 'MOD_VOY_JOURNAL_ROAD_NONE', { n: `${hidden}` }))}</p>`;
    return html;
  };

  // The lore's last page: the lighthouse, drawn in ink.
  const lighthouseUrl = ctx.getResourceUrl('assets/lighthouse.webp');
  const lighthouse = () => `<figure class="vj-figure"><img src="${lighthouseUrl}" alt="${esc(t('MOD_VOY_JOURNAL_LIGHTHOUSE_ALT'))}"></figure>`;
  // The first page: his galleon, Patient Grace, in pencil (the user, build .123).
  const galleonUrl = ctx.getResourceUrl('assets/galleon.webp');
  const galleon = () => `<figure class="vj-figure vj-galleon"><img src="${galleonUrl}" alt="${esc(t('MOD_VOY_JOURNAL_GALLEON_ALT'))}"><figcaption>${esc(t('MOD_VOY_JOURNAL_GALLEON_CAPTION'))}</figcaption></figure>`;
  // The captain's sketch of the unicorn under the mounts (build .223, the user: "a captain's hand-drawn picture of the
  // unicorn. With some funny text"), drawn and captioned like the galleon.
  const unicornUrl = ctx.getResourceUrl('assets/unicorn_sketch.webp');
  const unicorn = () => `<figure class="vj-figure vj-galleon"><img src="${unicornUrl}" alt="${esc(t('MOD_VOY_JOURNAL_UNICORN_ALT'))}"><figcaption>${esc(t('MOD_VOY_JOURNAL_UNICORN_CAPTION'))}</figcaption></figure>`;

  // The Old Man's Crew (build .116): Worker Folks: Hiring, read live where it can be (never written to).
  const crewSkill = () => skillOf(jm.CREW_SKILL_ID);
  /** The tab shows only while Worker Folks is loaded (it may load after Voyage: asked each time). */
  const crewOn = () => crewSkill() !== undefined;
  /** The Story tab: while the storyline loaded (src/story.mjs). */
  const storyOn = () => typeof state.story?.spread === 'function';
  const has = (key) => { try { return typeof loadedLangJson !== 'undefined' && typeof loadedLangJson[key] === 'string'; } catch { return false; } };
  const roleName = (tier) => { try { const n = crewSkill()?.roleName?.(tier); if (typeof n === 'string' && n !== '') return n; } catch {} return has(`MOD_WF_ROLE_${tier}`) ? getLangString(`MOD_WF_ROLE_${tier}`) : tier; };
  const gp = (n) => shortNumber(n);
  /** "Aboard now": the hands signed, from the Hiring skill's crew (read only). Nothing when there are none. */
  const crewAboard = () => {
    let folks = [];
    try { folks = crewSkill()?.crew?.all ?? []; } catch {}
    if (!Array.isArray(folks) || folks.length === 0) return '';
    const hiring = crewSkill();
    const rows = folks.map((f) => {
      let status = '';
      try { const k = hiring.statusOf(f); status = has(`MOD_WF_STATUS_${k}`) ? getLangString(`MOD_WF_STATUS_${k}`) : k; } catch {}
      return [{ text: f.name ?? '?' }, roleName(f.tier), f.skillId ? (skillOf(f.skillId)?.name ?? '') : t('MOD_VOY_JOURNAL_CREW_IDLE'), status];
    });
    rows.stack = true;
    return `<h3 class="vj-h3">${esc(t('MOD_VOY_JOURNAL_CREW_ABOARD'))}</h3>`
      + ledger([t('MOD_VOY_JOURNAL_CREW_COL_NAME'), t('MOD_VOY_JOURNAL_CREW_COL_RANK'), t('MOD_VOY_JOURNAL_CREW_COL_AT'), t('MOD_VOY_JOURNAL_CREW_COL_STATUS')], rows);
  };
  const crewTiers = () => {
    // Units after the numbers (.308, scan C2-11): "60%", "75K GP". Build .423: from Worker Folks' rules where it
    // reports them (its .147 raised the first hires), else the numbers typed in journal-model.mjs.
    const r = folksRules();
    const live = (xs, i, typed) => (Array.isArray(xs) && xs.length === jm.CREW_TIERS.length && Number.isFinite(xs[i]) ? xs[i] : typed);
    const rateMax = Math.max(...jm.CREW_TIERS.map((x, i) => live(r?.produceRates, i, x.rate)));
    const rows = jm.CREW_TIERS.map((x, i) => [{ text: roleName(x.tier) }, { html: figures.barCell(esc(t('MOD_VOY_UNIT_PCT', { n: `${live(r?.produceRates, i, x.rate)}` })), live(r?.produceRates, i, x.rate), rateMax), cls: 'vj-figcell' },
      { text: t('MOD_VOY_UNIT_GP', { n: gp(live(r?.wages, i, x.wage)) }), cls: 'vj-num' }, { text: t('MOD_VOY_UNIT_GP', { n: gp(live(r?.hireBase, i, x.hire)) }), cls: 'vj-num' }]);
    rows.numeric = [false, false, true, true];
    rows.stack = true;
    return ledger([t('MOD_VOY_JOURNAL_CREW_COL_RANK'), t('MOD_VOY_JOURNAL_CREW_COL_RATE'), t('MOD_VOY_JOURNAL_CREW_COL_WAGE'), t('MOD_VOY_JOURNAL_CREW_COL_HIRE')], rows);
  };
  /** The level of yours each rank needs, under the rule's line; nothing while Worker Folks doesn't report it. */
  const crewQual = (vars) => {
    if (!folksOn() || vars.wfHas?.qual !== true) return '';
    const q = folksRules().qualification;
    const rows = jm.CREW_TIERS.map((x, i) => [{ text: roleName(x.tier) }, { text: shortNumber(q[i]), cls: 'vj-num' }]);
    rows.numeric = [false, true];
    return ledger([t('MOD_VOY_JOURNAL_CREW_COL_RANK'), t('MOD_VOY_JOURNAL_CREW_COL_QUAL')], rows);
  };
  const crewLicences = () => {
    const dungeon = (id) => { try { return game.dungeons.getObjectByID(id)?.name; } catch { return undefined; } };
    const rows = jm.CREW_LICENCES.map((x) => [{ text: roleName(x.tier) }, { text: x.level > 0 ? `${x.level}` : '—', cls: 'vj-num' }, { text: gp(x.gp), cls: 'vj-num' }, dungeon(x.dungeon) ?? '—']);
    rows.numeric = [false, true, true, false];
    rows.stack = true;
    return ledger([t('MOD_VOY_JOURNAL_CREW_COL_LICENCE'), t('MOD_VOY_JOURNAL_CREW_COL_LEVEL'), t('MOD_VOY_JOURNAL_CREW_COL_GP'), t('MOD_VOY_JOURNAL_CREW_COL_DUNGEON')], rows);
  };
  /** Worker Folks' own tips, as its author keeps them (its language keys), with its own numbers in them. */
  const crewTheirTips = () => {
    let vars;
    try { vars = crewSkill()?.tuning?.tipVars?.(); } catch {}
    const tips = jm.folksTips((k) => (has(k) ? getLangString(k) : undefined), vars);
    if (tips.length === 0) return '';
    return `<div class="vj-section"><h3 class="vj-h3">${esc(t('MOD_VOY_JOURNAL_CREW_THEIRS'))}</h3><ul class="vj-points">`
      + tips.map((x) => `<li>${x.head ? `<b>${esc(x.head)}.</b> ` : ''}${esc(x.body)}</li>`).join('') + '</ul></div>';
  };
  /** The settings as they are now (Mod Settings, section Voyage). */
  /** The keyboard shortcuts as set now (build .171, the user's ask): key, what it does; a cleared one says off. */
  const keysTable = () => {
    const s = state.settings;
    const row = (k, what) => [k ? { html: `<kbd class="vj-keycap">${esc(k)}</kbd>` } : { text: t('MOD_VOY_JOURNAL_OFF'), cls: 'text-muted' }, { text: t(what), plain: true }];
    return ledger([t('MOD_VOY_JOURNAL_KEYS_COL_KEY'), t('MOD_VOY_JOURNAL_KEYS_COL_DOES')], [
      row(s.mapKey?.(), 'MOD_VOY_JOURNAL_KEYS_MAP'),
      row(s.centreKey?.(), 'MOD_VOY_JOURNAL_KEYS_CENTRE'),
      row(s.journalKey?.(), 'MOD_VOY_JOURNAL_KEYS_JOURNAL'),
      row(s.quayKey?.(), 'MOD_VOY_JOURNAL_KEYS_QUAY'),
      row(s.placesKey?.(), 'MOD_VOY_JOURNAL_KEYS_PLACES'),
    ]);
  };
  /**
   * The weather as it stands (build .423, the user: the weather page read as plain text): the season and its turn, the
   * degrees where I stand, the wind and its turn, this season's storms. '' with the weather off.
   */
  /** A chance as "1 in 10", or "about 1 in 3" when it isn't one in a whole number. */
  const oddsText = (x) => { const n = 1 / x; return Math.abs(n - Math.round(n)) < 1e-9 ? t('MOD_VOY_JOURNAL_WX_ODDS', { n: `${Math.round(n)}` }) : t('MOD_VOY_JOURNAL_WX_ODDS_ABOUT', { n: `${Math.round(n)}` }); };
  const weatherNow = () => {
    const wx = state.weather;
    let s;
    try { s = wx?.season?.(); } catch { s = undefined; }
    if (s === undefined) return '';
    const off = { text: t('MOD_VOY_JOURNAL_OFF'), cls: 'text-muted' };
    // Without a town the panel's own line ("Spring stays until you reach a town") would repeat the season.
    const season = s.noTown ? t('MOD_VOY_JOURNAL_WX_NO_TOWN', { season: s.name }) : helpLayout.sentences(s.name, wx.nextWords?.(s));
    const rows = [[t('MOD_VOY_JOURNAL_WX_SEASON'), { text: season, plain: true }]];
    try {
      const pos = state.position?.();
      const d = pos === undefined ? undefined : wx.describe?.(state.recordAt(pos));
      if (d !== undefined) rows.push([t('MOD_VOY_JOURNAL_WX_HERE'), { text: d.effect === '' ? d.deg : `${d.deg}, ${d.effect}`, cls: d.tone, plain: true }]);
    } catch (e) { log('journal weather here failed', e); }
    const w = wx.wind?.();
    const time = (ms) => state.clock?.duration?.(ms) ?? `${Math.round(ms / 3600000)}h`;
    rows.push([t('MOD_VOY_JOURNAL_WX_WIND'), w === undefined ? off : { text: t('MOD_VOY_JOURNAL_WX_WIND_NOW', { from: w.word, time: time(w.msLeft) }), plain: true }]);
    const p = wx.stormOdds?.();
    rows.push([t('MOD_VOY_JOURNAL_WX_STORMS'), Number.isFinite(p) && p > 0 ? { text: oddsText(p), plain: true } : off]);
    rows.numeric = [false, false];
    return ledger([t('MOD_VOY_JOURNAL_WX_COL'), t('MOD_VOY_JOURNAL_COL_NOW')], rows);
  };
  const settingsTable = () => {
    const s = state.settings;
    const onOff = (on) => ({ html: `<span class="vj-pill ${on ? 'vj-pill-on' : 'vj-pill-off'}">${esc(t(on ? 'MOD_VOY_JOURNAL_ON' : 'MOD_VOY_JOURNAL_OFF'))}</span>`, cls: 'vj-num' });
    const rows = [
      [t('MOD_VOY_SETTING_RULES'), onOff(s.rules())],
      [t('MOD_VOY_SETTING_STRICTNESS'), { html: `<span class="vj-pill">${esc(t(s.strictness() === 'relaxed' ? 'MOD_VOY_SETTING_STRICTNESS_RELAXED' : 'MOD_VOY_SETTING_STRICTNESS_STRICT'))}</span>`, cls: 'vj-num' }],
      [t('MOD_VOY_SETTING_ZONES'), onOff(s.zones())],
      [t('MOD_VOY_SETTING_COMBAT'), onOff(s.combat())],
      [t('MOD_VOY_SETTING_TRADE'), onOff(s.trade())],
      [t('MOD_VOY_SETTING_PROVISIONS'), onOff(s.provisions())],
      // Local supply and spoilage (1.3.0, 1.4.0; scan .555: the table left them out).
      [t('MOD_VOY_SETTING_SUPPLY'), onOff(s.supply())],
      [t('MOD_VOY_SETTING_SPOILAGE'), onOff(s.spoilage())],
      // Only where the switch itself is offered: a Worker Folks with the haul, Into the Abyss.
      ...(s.haulOffered?.() === true ? [[t('MOD_VOY_SETTING_HAUL'), onOff(s.haul())]] : []),
      [t('MOD_VOY_SETTING_NIGHT'), onOff(s.night())],
      [t('MOD_VOY_SETTING_NIGHT_SHIFT'), { text: `${s.nightShift() > 0 ? '+' : ''}${s.nightShift()}`.replace('-', '−'), cls: 'vj-num' }],
      // The rest of the typed table's switches (build .423, scan: the live table left them out).
      [t('MOD_VOY_SETTING_WEATHER'), onOff(s.weather())],
      ...(itaOn() ? [[t('MOD_VOY_SETTING_ABYSS_WEATHER'), onOff(s.abyssWeather())]] : []),
      [t('MOD_VOY_SETTING_TIMED'), onOff(s.timedTravel())],
      [t('MOD_VOY_JOURNAL_SET_TINT'), onOff(s.overlay())], // on the map's Legend card since 1.8.1
      [t('MOD_VOY_SETTING_MAP_MOTION'), onOff(s.mapMotion())],
      [t('MOD_VOY_SETTING_BOOK_OPENING'), onOff(s.bookOpening())],
    ].map(([a, b]) => [{ text: a, plain: true }, b]);
    rows.numeric = [false, true];
    return ledger([t('MOD_VOY_JOURNAL_COL_SETTING'), t('MOD_VOY_JOURNAL_COL_NOW')], rows);
  };
  /**
   * One chapter page; its foot holds the folio and, when there is one, the page turn (back on the left, on at the right).
   * The text scrolls in its own box and the foot stays put at the bottom of the page (the user, 16 Oct 2026: the turn
   * links moved with the length of the page).
   */
  /**
   * Slips the note in between two paragraphs or sections (build .138, the user's ask), not at the foot: the place is
   * picked from the chapter id, so it stays put between visits but differs from page to page. Between two sections
   * first; inside a section (between two plain paragraphs) only on a page of one section, since the short lines of a
   * section often read as one list. Never beside the Did you know? slip or between a section and its table.
   */
  const withNote = (id, content, noteHtml) => {
    if (noteHtml === '') return content;
    try {
      const tpl = document.createElement('template');
      tpl.innerHTML = content;
      let gaps = [];
      const top = [...tpl.content.children];
      top.forEach((el, i) => {
        const next = top[i + 1];
        if (next !== undefined && next.classList.contains('vj-section') && !el.classList.contains('vj-aside') && !el.matches('figure')) gaps.push({ after: el });
      });
      if (gaps.length === 0) {
        for (const el of top.filter((x) => x.classList.contains('vj-section') && !x.classList.contains('vj-warn'))) {
          const kids = [...el.children];
          kids.forEach((k, j) => { if (k.matches('p.vj-p') && kids[j + 1]?.matches('p.vj-p') && j > 1) gaps.push({ after: k }); });
        }
      }
      if (gaps.length === 0) return content + noteHtml;
      let h = 7;
      for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 9973;
      const gap = gaps[h % gaps.length];
      gap.after.insertAdjacentHTML('afterend', noteHtml);
      const out = document.createElement('div');
      out.append(tpl.content);
      return out.innerHTML;
    } catch (e) { log(`journal note placement ${id} failed`, e); return content + noteHtml; }
  };
  const chapterPage = (id, folio, turn = '', left = true, one = '') => {
    const key = id.toUpperCase();
    let body = '';
    try { body = id === 'crafts' ? craftsTable() : jm.JOURNAL_WRITTEN[id] !== undefined ? writtenBody(id) : bookSections(state.helpSections(id)); } catch (e) { log(`journal chapter ${id} failed`, e); }
    const noteHtml = jm.JOURNAL_NOTES.includes(id) ? note(t(`MOD_VOY_JOURNAL_CH_${key}_NOTE`)) : '';
    // Pencilled behind the print of the Lands chapter, slanted and faint (build .145, the user's ask): the warning
    // that sends people looking for goblins, and so to the golbin's purse.
    const scrawl = id !== 'lands' ? '' : '<div class="vj-scrawl" aria-hidden="true">'
      + `<span class="vj-scrawl-line">${esc(t('MOD_VOY_JOURNAL_GOBLIN_SCRAWL'))}</span><span class="vj-scrawl-line vj-scrawl-big">${esc(t('MOD_VOY_JOURNAL_GOBLIN_SCRAWL_WHAT'))}</span></div>`;
    // One running-head form on every tab (.309, scan C2-21): a left page reads the book, then its tab; a right page
    // the tab, then the entry (the chapter here).
    const tab = t(jm.JOURNAL_CREW.includes(id) ? 'MOD_VOY_JOURNAL_TAB_CREW' : 'MOD_VOY_JOURNAL_TAB_HOW');
    return `<div class="vj-page-body${scrawl ? ' vj-has-scrawl' : ''}">` + scrawl + (left ? runningHead(t('MOD_VOY_JOURNAL_TITLE'), tab) : runningHead(tab, t(`MOD_VOY_JOURNAL_CH_${key}_TITLE`)))
      + `<h2 class="vj-h1">${esc(t(`MOD_VOY_JOURNAL_CH_${key}_TITLE`))}</h2>`
      + dropCap(t(`MOD_VOY_JOURNAL_CH_${key}_INTRO`)) + withNote(id, body + (id === 'travels' ? receiptsLedger() + levelsLedger() : '') + (id === 'ship' ? shipBill() : '') + aside(id), noteHtml) + '</div>'
      + chapterFoot(turn, folio, left, one);
  };
  // The Manifest button (build .179): in the foot of every left chapter page, right
  // beside "Turn back" (the user: "leave manifest button only near left return"); it opens the first spread. The word
  // hides at phone width, the anchor and label stay.
  const ANCHOR = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    + '<circle cx="12" cy="5" r="2.2"></circle><path d="M12 7.2V21"></path><path d="M8 11h8"></path><path d="M4 14c0 4 4 7 8 7s8-3 8-7"></path><path d="M4 14l-1.5-2M4 14l2-1M20 14l1.5-2M20 14l-2-1"></path></svg>';
  const manifestButton = () => `<button type="button" class="vj-manifest" data-vj-manifest="1" aria-label="${esc(t('MOD_VOY_JOURNAL_MANIFEST'))}">${ANCHOR}<span class="vj-manifest-word">${esc(t('MOD_VOY_JOURNAL_MANIFEST'))}</span></button>`;
  // `one`: the turn only a phone shows (one page at a time there, the user, 18 Oct 2026): forward on a left page, back on a right one.
  const chapterFoot = (turn, folio, left, one = '') => (left
    ? `<div class="vj-foot vj-foot-split"><span class="vj-foot-start">${turn}${manifestButton()}</span><span class="vj-folio">${folio}</span>${one}</div>`
    : `<div class="vj-foot${turn ? ' vj-foot-split' : ''}">${one}<span class="vj-folio">${folio}</span>${turn}</div>`);
  /** A page turn: `dir` -1 or 1; `one` marks the extra turn only the phone's one-page book shows. */
  // The chevron is held to its word (a no-break space): German's "Zurückblättern" left the ‹ alone on a line at 375.
  const turnBtn = (dir, key, one = false) => `<button type="button" class="vj-turn${one ? ' vj-one-only' : ''}" data-vj-turn="${dir}">${dir < 0 ? '<span aria-hidden="true">‹</span>&nbsp;' : ''}${esc(t(key))}${dir > 0 ? '&nbsp;<span aria-hidden="true">›</span>' : ''}</button>`;
  /**
   * The first spread (build .179): the Old Man's chart in pencil on the left (no folio), the
   * Manifest on the right: every How it works chapter shown to this character with its folio, each a link to its
   * spread, then the Old Man's Crew chapters while that tab is on.
   */
  const chartUrl = ctx.getResourceUrl('assets/chart.webp');
  const manifestRow = (attr, title, folio) => `<button type="button" class="vj-mrow" ${attr}><span class="vj-mrow-title">${esc(title)}</span>`
    + `<span class="vj-mrow-dots" aria-hidden="true"></span><span class="vj-folio">${folio}</span></button>`;
  const firstSpread = (list) => {
    const left = `<figure class="vj-chart"><img src="${chartUrl}" alt="${esc(t('MOD_VOY_JOURNAL_CHART_ALT'))}"></figure>`
      + `<div class="vj-foot vj-foot-end vj-one-only">${turnBtn(1, 'MOD_VOY_JOURNAL_TURN', true)}</div>`;
    const how = list.map((id, i) => manifestRow(`data-vj-go="ch:${id}"`, t(`MOD_VOY_JOURNAL_CH_${id.toUpperCase()}_TITLE`), roman(i + 1))).join('');
    const crew = !crewOn() ? '' : `<div class="vj-manifest-head">${esc(t('MOD_VOY_JOURNAL_TAB_CREW'))}</div><div class="vj-mrows">`
      + jm.JOURNAL_CREW.map((id, i) => manifestRow(`data-vj-crew="${i}"`, t(`MOD_VOY_JOURNAL_CH_${id.toUpperCase()}_TITLE`), roman(list.length + i + 1))).join('') + '</div>'; // one numbering (.308, C2-22)
    const right = '<div class="vj-page-body">' + runningHead(t('MOD_VOY_JOURNAL_TAB_HOW'), t('MOD_VOY_JOURNAL_MANIFEST'))
      + `<h2 class="vj-h1">${esc(t('MOD_VOY_JOURNAL_MANIFEST'))}</h2>` + dropCap(t('MOD_VOY_JOURNAL_MANIFEST_LEAD'))
      + `<div class="vj-manifest-head">${esc(t('MOD_VOY_JOURNAL_TAB_HOW'))}</div><div class="vj-mrows">${how}</div>` + crew
      + `<p class="vj-p vj-manifest-rest">${esc(t('MOD_VOY_JOURNAL_MANIFEST_REST'))}</p></div>`
      + `<div class="vj-foot vj-foot-end">${turnBtn(-1, 'MOD_VOY_JOURNAL_TURN_BACK', true)}${turnBtn(1, 'MOD_VOY_JOURNAL_TURN')}</div>`;
    return { pinned: true, chart: true, left, right };
  };
  /** A "Did you know?" slip pasted into the chapter (journal-model.mjs JOURNAL_ASIDES), or ''. */
  const aside = (id) => {
    const k = jm.JOURNAL_ASIDES?.[id];
    if (k === undefined) return '';
    return `<aside class="vj-aside"><div class="vj-aside-label">${esc(t('MOD_VOY_JOURNAL_ASIDE_LABEL'))}</div>`
      + `<div class="vj-aside-head">${esc(t(`MOD_VOY_JOURNAL_ASIDE_${k}_HEAD`))}</div>`
      + t(`MOD_VOY_JOURNAL_ASIDE_${k}_BODY`).split('\n').map((l) => `<p class="vj-aside-p">${rich(l)}</p>`).join('') + '</aside>';
  };
  /**
   * Every Voyage level that unlocks something (build .136): the skill's own milestones, so the ledger follows
   * data/skill.json, with the levels reached ticked. The game's Skill Mastery milestone is left out.
   */
  const levelsLedger = () => {
    const sk = state.voyageSkill?.();
    const ms = (sk?.milestones ?? []).filter((m) => typeof CustomSkillMilestone === 'undefined' || m instanceof CustomSkillMilestone)
      .slice().sort((a, b) => a.level - b.level);
    if (sk === undefined || ms.length === 0) return '';
    // A trail of seals: the ones reached ticked, the next one named, so the eye finds where the character stands.
    const reached = ms.filter((m) => sk.level >= m.level).length;
    const next = ms.find((m) => sk.level < m.level)?.level;
    const rows = ms.map((m) => {
      // "Compass: How close" in bold up to the colon; Chinese and Japanese use the full-width one (コンパス：遠近と方角).
      const name = String(m.name);
      const cut = /: |：/.exec(name);
      const title = cut === null ? name : name.slice(0, cut.index);
      const rest = cut === null ? [] : [name.slice(cut.index + cut[0].length)];
      const done = sk.level >= m.level;
      const mark = done ? `<span class="vj-trail-tick">${fa('fa-check')}</span>` : m.level === next ? `<span class="vj-trail-tag">${esc(t('MOD_VOY_JOURNAL_LEVELS_NEXT'))}</span>` : '';
      return `<li class="vj-trail-row${done ? ' vj-trail-done' : ''}${m.level === next ? ' vj-trail-next' : ''}"><span class="vj-tier vj-pilot-seal">${m.level}</span>`
        + `<span class="vj-trail-text"><b>${esc(title)}</b>${rest.length > 0 ? `<span>${esc(rest.join(': '))}</span>` : ''}</span>${mark}</li>`;
    }).join('');
    return `<div class="vj-section"><h3 class="vj-h3 vj-pilot-head">${fa('fa-award', 'vj-h3-icon')}<span>${esc(t('MOD_VOY_JOURNAL_LEVELS_HEAD'))}</span><small class="vj-pilot-count">${esc(t('MOD_VOY_JOURNAL_LEVELS_COUNT', { n: `${reached}`, max: `${ms.length}` }))}</small></h3><p class="vj-p">${esc(t('MOD_VOY_JOURNAL_LEVELS_BODY'))}</p>`
      + `<ol class="vj-trail" data-no-skill-names>${rows}</ol>`
      // The balance pass: the reward every level gives (model.travelDiscount).
      + `<p class="vj-p">${esc(t('MOD_VOY_JOURNAL_LEVELS_DISCOUNT', { per: decimal(model.TRAVEL_DISCOUNT_PER_LEVEL, 2), pct: decimal(model.travelDiscount(sk.level), 2) }))}</p></div>`;
  };
  /**
   * The last voyages' receipts (save v30, the clock's tally filed when a voyage ends, online or offline): the newest in
   * full, what it spent against what it earned and the GP balance, then the earlier ones a line each.
   */
  const receiptsLedger = () => {
    const list = state.clock?.receipts?.() ?? [];
    const head = `<div class="vj-section"><h3 class="vj-h3">${esc(t('MOD_VOY_JOURNAL_RECEIPTS_HEAD'))}</h3><p class="vj-p">${esc(t('MOD_VOY_JOURNAL_RECEIPTS_BODY', { n: `${model.RECEIPTS_MAX}` }))}</p>`;
    if (list.length === 0) return `${head}<p class="vj-p">${esc(t('MOD_VOY_JOURNAL_RECEIPTS_NONE'))}</p></div>`;
    const hexWord = (n) => t(n === 1 ? 'MOD_VOY_JOURNAL_RECEIPT_HEX_ONE' : 'MOD_VOY_JOURNAL_RECEIPT_HEX_MANY', { n: numberWithCommas(n) });
    const gp = (n) => t('MOD_VOY_ENC_GP', { gp: shortNumber(n) });
    const food = (n) => t('MOD_VOY_UNIT_FOOD', { n: numberWithCommas(Math.floor(n)) });
    const fuel = (n) => t('MOD_VOY_UNIT_FUEL', { n: state.stores?.fuelText?.(n) ?? `${n}` });
    const xp = (n) => (n < 1 ? '<1' : shortNumber(Math.floor(n)));
    const some = (n, f) => (n > 0 ? f(n) : '');
    // The rows named Food and Fuel give the number alone: their name says the unit (with it said twice, the French table
    // ran past a phone's page).
    const foodN = (n) => numberWithCommas(Math.floor(n));
    const fuelN = (n) => state.stores?.fuelText?.(n) ?? `${n}`;
    const r = list[0];
    const rows = [];
    // `keep`: a name led by a skill icon stays on one line ("Cartography XP" broke after its icon on a phone). A spent
    // figure given as a cell (Spoiled) may break between its parts.
    const row = (key, spent, earned, keep = false) => {
      if (spent !== '' || earned !== '') rows.push([{ text: t(key), cls: keep ? 'vj-keep' : '' }, typeof spent === 'object' ? spent : { text: spent, cls: 'vj-num' }, { text: earned, cls: 'vj-num' }]);
    };
    // On the Abyss the fares are paid in its pieces first: both amounts in one cell.
    row('MOD_VOY_JOURNAL_RECEIPT_FARES', r.ap > 0 ? { text: state.clock?.priceText?.({ gp: r.gp, ap: r.ap }) ?? '', cls: 'vj-num vj-wraps' } : some(r.gp, gp), '');
    row('MOD_VOY_JOURNAL_RECEIPT_ENCOUNTERS', some(r.toll, gp), some(r.purse, gp));
    row('MOD_VOY_JOURNAL_RECEIPT_LOOT', '', some(r.loot, gp));
    row('MOD_VOY_JOURNAL_RECEIPT_PAY', '', some(r.pay, gp));
    row('MOD_VOY_JOURNAL_RECEIPT_FOOD', some(r.food, foodN), some(r.foundFood, foodN));
    row('MOD_VOY_JOURNAL_RECEIPT_FUEL', some(r.fuel, fuelN), some(r.foundFuel, fuelN));
    const rot = [some(r.rotFood, food), some(r.rotFuel, fuel)].filter((x) => x !== '');
    row('MOD_VOY_JOURNAL_RECEIPT_SPOILED', rot.length === 0 ? '' : { html: rot.map((x) => `<span class="vj-nobr">${esc(x)}</span>`).join(getLangString('MOD_VOY_GATE_LIST_SEP')), cls: 'vj-num vj-wraps' }, '');
    const wearN = (n) => t('MOD_VOY_JOURNAL_RECEIPT_WEAR_N', { n: n < 1 ? '<1' : `${Math.round(n)}` });
    row('MOD_VOY_JOURNAL_RECEIPT_WEAR', some(r.wear, wearN), '');
    // Round 7: what the Cook and the galley stove kept in the stores, and the wear copper and a Bosun gave back.
    row('MOD_VOY_JOURNAL_RECEIPT_SAVED', '', some(r.saved, foodN));
    row('MOD_VOY_JOURNAL_RECEIPT_WEAR_BACK', '', some(r.wearBack, wearN));
    row('MOD_VOY_JOURNAL_RECEIPT_VOYAGE_XP', '', some(r.xp, xp), true);
    row('MOD_VOY_CARGO_AXP', '', some(r.ax, xp), true);
    row('MOD_VOY_JOURNAL_RECEIPT_CARTO_XP', '', some(r.cx, xp), true);
    const g = model.receiptGp(r);
    rows.push([{ html: `<b>${esc(t('MOD_VOY_JOURNAL_RECEIPT_GP'))}</b>` }, { html: `<b>${esc(gp(g.spent))}</b>`, cls: 'vj-num' }, { html: `<b>${esc(gp(g.earned))}</b>`, cls: 'vj-num' }]);
    rows.numeric = [false, true, true];
    const net = g.net > 0 ? t('MOD_VOY_JOURNAL_RECEIPT_NET_UP', { gp: shortNumber(g.net) }) : g.net < 0 ? t('MOD_VOY_JOURNAL_RECEIPT_NET_DOWN', { gp: shortNumber(-g.net) }) : t('MOD_VOY_JOURNAL_RECEIPT_NET_EVEN');
    // A receipt's place said in the player's language now (build .703), the text kept when it has no hex.
    const placeOf = (x) => state.clock?.placeName?.(x) ?? x.name;
    const line = (x) => t('MOD_VOY_JOURNAL_RECEIPT_LINE', { name: placeOf(x), how: t(`MOD_VOY_JOURNAL_RECEIPT_HOW_${x.how.toUpperCase()}`), hexes: hexWord(x.hexes), took: state.clock?.duration?.(x.ms) ?? '' });
    let html = head + `<p class="vj-p"><b>${esc(line(r))}</b></p>`
      + ledger([t('MOD_VOY_JOURNAL_COL_RECEIPT_WHAT'), t('MOD_VOY_JOURNAL_COL_RECEIPT_SPENT'), t('MOD_VOY_JOURNAL_COL_RECEIPT_EARNED')], rows)
      + `<p class="vj-p ${g.net > 0 ? 'text-success' : g.net < 0 ? 'text-danger' : ''}">${esc(net)}</p>`;
    // The Lookout's and the Gunner's work (round 7), a line under the balance when either counted.
    const crewWork = [
      r.kept >= 1 ? t(r.kept === 1 ? 'MOD_VOY_JOURNAL_RECEIPT_KEPT_ONE' : 'MOD_VOY_JOURNAL_RECEIPT_KEPT_MANY', { n: numberWithCommas(Math.floor(r.kept)) }) : '',
      r.gunned >= 1 ? t(r.gunned === 1 ? 'MOD_VOY_JOURNAL_RECEIPT_GUNNED_ONE' : 'MOD_VOY_JOURNAL_RECEIPT_GUNNED_MANY', { n: numberWithCommas(Math.floor(r.gunned)) }) : '',
    ].filter((x) => x !== '');
    // Sentences join with a space, with none after a full-width stop (Chinese, Japanese), as ship.mjs careenWhy does.
    if (crewWork.length > 0) html += `<p class="vj-p">${esc(crewWork.reduce((a, b) => (/[。！？]$/.test(a) ? `${a}${b}` : `${a} ${b}`)))}</p>`;
    if (list.length > 1) {
      const signed = (n) => `${n > 0 ? '+' : n < 0 ? '\u2212' : ''}${shortNumber(Math.abs(n))}`;
      const older = list.slice(1).map((x) => { const n = model.receiptGp(x).net; return [{ text: placeOf(x) }, { text: numberWithCommas(x.hexes), cls: 'vj-num' }, { text: signed(n), cls: `vj-num ${n > 0 ? 'text-success' : n < 0 ? 'text-danger' : ''}` }, { text: xp(x.xp > 0 ? x.xp : x.ax), cls: 'vj-num' }]; });
      older.numeric = [false, true, true, true];
      html += `<p class="vj-p"><b>${esc(t('MOD_VOY_JOURNAL_RECEIPTS_EARLIER'))}</b></p>`
        + ledger([t('MOD_VOY_JOURNAL_COL_RECEIPT_VOYAGE'), t('MOD_VOY_JOURNAL_COL_RECEIPT_HEXES'), t('MOD_VOY_JOURNAL_COL_RECEIPT_GP'), t('MOD_VOY_JOURNAL_COL_RECEIPT_XP')], older);
    }
    return `${html}</div>`;
  };
  const roman = jm.roman;
  /** Chapters two to a spread: How it works (`view.spread`) and the Old Man's Crew (`view.crewSpread`). */
  const howSpread = (list = chapters(), field = 'spread') => {
    // How it works opens on the chart and the Manifest (build .179); the Crew tab has no first spread of its own.
    const first = field === 'spread' ? jm.FIRST_SPREADS : 0;
    const spreads = first + Math.ceil(list.length / 2);
    view[field] = Math.max(0, Math.min(spreads - 1, view[field]));
    if (view[field] < first) return firstSpread(list);
    const at = view[field] - first;
    const a = list[at * 2];
    const b = list[at * 2 + 1];
    const last = view[field] >= spreads - 1;
    const back = view[field] > 0 ? turnBtn(-1, 'MOD_VOY_JOURNAL_TURN_BACK') : '';
    const on = !last ? turnBtn(1, 'MOD_VOY_JOURNAL_TURN') : '';
    // One page at a time on a phone: the left page turns on to the right one, the right one back to the left.
    const leftOn = b !== undefined || !last ? turnBtn(1, 'MOD_VOY_JOURNAL_TURN', true) : '';
    // The right page on a phone gets the left one's Manifest button too (the user, 18 Oct 2026), beside its Turn back.
    const phoneBack = `<span class="vj-foot-start vj-one-only">${turnBtn(-1, 'MOD_VOY_JOURNAL_TURN_BACK')}${manifestButton()}</span>`;
    return { pinned: true, left: chapterPage(a, roman(at * 2 + 1), back, true, leftOn), right: b === undefined ? '' : chapterPage(b, roman(at * 2 + 2), on, false, phoneBack) };
  };

  // Resources: every journal entry, by skill, with the search over action and item names.
  const productNames = (a) => {
    const out = [];
    for (const k of ['product', 'primaryProduct']) if (a?.[k]?.name) out.push(a[k].name);
    try { a?.lootTable?.drops?.forEach((d) => { if (d.item?.name) out.push(d.item.name); }); } catch {}
    return out;
  };
  const entries = () => {
    const j = journal();
    if (j === undefined) return [];
    const ids = [...new Set([...Object.keys(j.found), ...Object.keys(j.missed), ...j.charted])].filter((id) => zoned.has(id));
    const order = new Map([...zoned.keys()].map((id, i) => [id, i]));
    return ids.sort((a, b) => order.get(a) - order.get(b)).map((id) => {
      const a = actionOf(id);
      return { id, action: a, skillId: zoned.get(id), skill: skillOf(zoned.get(id))?.name, names: [a?.name ?? id, ...productNames(a)], found: j.found[id] ?? [], missed: j.missed[id] ?? [], charted: j.charted.includes(id) };
    });
  };
  const countText = (e) => [
    e.found.length > 0 ? t(e.found.length === 1 ? 'MOD_VOY_JOURNAL_HEXES_ONE' : 'MOD_VOY_JOURNAL_HEXES_MANY', { count: `${e.found.length}` }) : '',
    e.missed.length > 0 ? t(e.missed.length === 1 ? 'MOD_VOY_JOURNAL_MISSES_ONE' : 'MOD_VOY_JOURNAL_MISSES_MANY', { count: `${e.missed.length}` }) : '',
    e.charted ? t('MOD_VOY_JOURNAL_CHARTED_COUNT') : '',
  ].filter((x) => x !== '').join(getLangString('MOD_VOY_GATE_LIST_SEP'));
  /**
   * A search field with its label (Resources and Places). Its × (build .418, the user's ask) shows while the field
   * holds text and empties it in one tap; the browser's own cancel button is hidden, as it differs by platform.
   */
  const searchBox = (id, labelKey, value) => `<div class="vj-search"><label for="${id}">${esc(t(labelKey))}</label><div class="vj-search-box">`
    + '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6"></circle><path d="M20 20l-4.5-4.5"></path></svg>'
    + `<input id="${id}" type="search" autocomplete="off" maxlength="60" value="${esc(value)}">`
    + `<button type="button" class="vj-search-clear" data-vj-clear="${id}" aria-label="${esc(t('MOD_VOY_JOURNAL_SEARCH_CLEAR'))}"${value === '' ? ' hidden' : ''}>`
    + '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"></path></svg></button></div></div>';
  // The list a page was drawn from and its search index (made on the first query), kept while you type in its search
  // box: a key used to rebuild the list and fold every name again (build .519: 35-134 ms a key in Places, 267 places).
  // A redraw of the page makes them afresh.
  let resIdx;
  let placeIdx;
  /** A row's inner HTML, kept with the list (its hex label, land and unread tag were made again on every key). */
  const rowOf = (idx, key, make) => {
    idx.rows ??= new Map();
    let html = idx.rows.get(key);
    if (html === undefined) { html = make(); idx.rows.set(key, html); }
    return html;
  };
  /** The ids that `query` finds in a kept list ({ all, index? }, entries the search takes), or undefined for no query. */
  const hitsIn = (idx, query, entry) => {
    if (jm.fold(query) === '') return String(query ?? '').trim() === '' ? undefined : new Set(); // only marks or an emoji: no match, not the whole list
    idx.index ??= jm.searchIndex(entry === undefined ? idx.all : idx.all.map(entry));
    return new Set(jm.searchIn(idx.index, query));
  };
  const resultsHtml = (idx = { all: entries() }) => {
    const all = idx.all;
    if (all.length === 0) return empty('MOD_VOY_JOURNAL_RESOURCES_EMPTY');
    const hits = hitsIn(idx, view.query);
    const shown = hits === undefined ? all : all.filter((e) => hits.has(e.id));
    if (shown.length === 0) return `<p class="vj-p vj-faint">${esc(t('MOD_VOY_JOURNAL_SEARCH_NONE', { query: view.query.trim() }))}</p>`;
    let html = '';
    let skill;
    for (const e of shown) {
      if (e.skillId !== skill) { skill = e.skillId; html += `<div class="vj-group">${esc(skillOf(skill)?.name ?? skill)}</div>`; }
      html += `<button type="button" class="vj-row${e.id === view.entry ? ' vj-on' : ''}" data-vj-entry="${esc(e.id)}" aria-pressed="${e.id === view.entry}">`
        + rowOf(idx, e.id, () => `<span class="vj-row-name">${e.action?.media ? `<img src="${e.action.media}" alt="">` : ''}<b>${esc(e.names[0])}</b>${unreadTag(`a:${e.id}`)}</span><span class="vj-row-count">${esc(countText(e))}</span>`) + '</button>';
    }
    return html;
  };
  const entryPage = (e) => {
    if (e === undefined) return runningHead(t('MOD_VOY_JOURNAL_TAB_RESOURCES'), '') + empty('MOD_VOY_JOURNAL_ENTRY_NONE');
    const skill = skillOf(e.skillId);
    const level = e.action?.level;
    const why = zoneOf(e.id)?.why === undefined ? undefined : t(`MOD_VOY_ZONE_WHY_${e.id.replace(':', '_')}`);
    const from = state.position();
    const rows = jm.byDistance(e.found, from).map((h, i) => [{ text: at(h.q, h.r, h.m) }, land(h.q, h.r, h.m), i === 0 && from !== undefined && h.distance > 0 && Number.isFinite(h.distance) ? t('MOD_VOY_JOURNAL_NEAREST', { where: fromHere(h) }) : fromHere(h)]);
    const misses = e.missed.map(jm.parseHex).filter((h) => h !== undefined).map((h) => at(h.q, h.r, h.m));
    return runningHead(t('MOD_VOY_JOURNAL_TAB_RESOURCES'), level !== undefined ? t('MOD_VOY_JOURNAL_SKILL_LEVEL', { skill: skill?.name ?? '', level: `${level}` }) : skill?.name ?? '')
      + `<div class="vj-entry-head">${e.action?.media ? `<img src="${e.action.media}" alt="">` : ''}<h2 class="vj-h1">${esc(e.names[0])}</h2>${heatButton(e)}</div>`
      + (why ? `<p class="vj-p vj-italic">${esc(t('MOD_VOY_JOURNAL_WHY', { why }))}</p>` : '')
      // The balance pass: the first saving-up trip, and the boat nearly halves it.
      + (e.id === 'melvorD:Coal_Ore' ? `<p class="vj-p vj-italic">${esc(t('MOD_VOY_JOURNAL_COAL_NOTE'))}</p>` : '')
      + (e.charted ? `<p class="vj-p vj-charted-line">${esc(t('MOD_VOY_JOURNAL_CHARTED_LINE', { count: `${chartedHexes(e.id).length}` }))}</p>` : '')
      + (rows.length > 0
        ? `<h3 class="vj-h3">${esc(t('MOD_VOY_JOURNAL_WHERE_FOUND'))}</h3>${ledger([t('MOD_VOY_JOURNAL_COL_HEX'), t('MOD_VOY_JOURNAL_COL_LAND'), t('MOD_VOY_JOURNAL_COL_FROM_HERE')], rows)}`
        : empty('MOD_VOY_JOURNAL_NOT_FOUND_YET'))
      + (misses.length > 0 ? `<h3 class="vj-h3">${esc(t('MOD_VOY_JOURNAL_WHERE_NOT'))}</h3><p class="vj-p">${esc(t('MOD_VOY_JOURNAL_MISSES_LINE', { name: e.names[0], hexes: misses.join(getLangString('MOD_VOY_GATE_LIST_SEP')) }))}</p>` : '')
      + (rows.length > 0 ? `<div class="vj-foot vj-foot-end vj-foot-actions">${sendButton(e.id)}${planButton('entry', e.id)}${mapButton('entry', e.id)}</div>` : '');
  };
  /** The heat map button next to an entry's name (src/heatmap.mjs): a hexagon with a glow in it. */
  const heatButton = (e) => {
    if (state.heatmap === undefined || (e.found.length === 0 && e.missed.length === 0 && !e.charted)) return '';
    const label = esc(t('MOD_VOY_JOURNAL_HEAT_OPEN', { name: e.names[0] }));
    return `<button type="button" class="vj-heat-btn" data-vj-heat="${esc(e.id)}" aria-label="${label}" title="${label}">`
      + '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M12 2.5l8.2 4.75v9.5L12 21.5l-8.2-4.75v-9.5z"></path><circle cx="12" cy="12" r="4.2" fill="currentColor" fill-opacity=".35"></circle><circle cx="12" cy="12" r="1.6" fill="currentColor"></circle></svg></button>';
  };
  const openHeat = (id, button) => {
    const e = entries().find((x) => x.id === id);
    if (e === undefined || state.heatmap === undefined) return;
    // One map at a time: the one the entry's finds are on (an abyssal resource's are the Abyss's); with finds on both,
    // the one you stand on.
    const all = [...e.found, ...e.missed].map(jm.parseHex).filter((h) => h !== undefined);
    const charted = e.charted ? chartedHexes(e.id) : [];
    const ms = new Set([...all, ...charted].map((h) => (h.m === 'abyss' ? 'abyss' : undefined)));
    const m = ms.size === 1 ? [...ms][0] : state.mapM?.();
    const onIt = (h) => h !== undefined && (h.m === 'abyss' ? 'abyss' : undefined) === m;
    state.heatmap.open({
      container: root, title: e.names[0], media: e.action?.media, m,
      found: e.found.map(jm.parseHex).filter(onIt),
      missed: e.missed.map(jm.parseHex).filter(onIt),
      charted: charted.filter(onIt),
      describe: (q, r) => `${at(q, r, m)} ·\u00a0${land(q, r, m)}`,
      surveyed: (q, r) => liveHex(q, r, m)?.isFullySurveyed === true,
      onClose: () => { try { if (button?.isConnected) button.focus(); else root.querySelector('.vj-heat-btn')?.focus(); } catch {} },
    });
  };
  const resourcesSpread = () => {
    const all = entries();
    resIdx = { all };
    if (view.entry === undefined || !all.some((e) => e.id === view.entry)) view.entry = all[0]?.id;
    const picker = view.pick !== undefined ? pickerPage() : view.maps !== undefined ? mapsPage() : undefined;
    if (picker === undefined && view.entry !== undefined && rightShown()) seen(`a:${view.entry}`);
    const left = runningHead(t('MOD_VOY_JOURNAL_TITLE'), t('MOD_VOY_JOURNAL_TAB_RESOURCES'))
      + `<h2 class="vj-h1">${esc(t('MOD_VOY_JOURNAL_RESOURCES_TITLE'))}</h2>`
      + chartsBand() + mapsBand() + readAll('a:')
      + searchBox('vj-search', 'MOD_VOY_JOURNAL_SEARCH_LABEL', view.query)
      + `<div class="vj-results">${resultsHtml(resIdx)}</div>`;
    return { left, right: picker ?? entryPage(all.find((e) => e.id === view.entry)) };
  };

  // ---------------------------------------------------------------------------------------------------- charting
  // Charting a country (build .116): a reveal item or a free chart marks the whole country of one action.
  /** The hexes of a charted country, as the zone draws them now. */
  const chartedHexes = (id) => (state.zoneCandidates?.(id) ?? []).map((rec) => terrainMod.at(rec));
  const freeLeft = () => { const j = journal(); return j === undefined ? 0 : jm.freeChartsLeft(voyageLevel(), j.freeUsed, model.FREE_CHART_LEVELS); };
  /** Reveal items in the bank: [{ skillId, item, qty }], for skills the game has. */
  const heldCharts = () => Object.keys(jm.CHART_ITEMS).map((skillId) => {
    const item = chartItem(skillId);
    let qty = 0;
    try { qty = item === undefined ? 0 : game.bank.getQty(item); } catch {}
    return { skillId, item, qty };
  }).filter((c) => c.item !== undefined && c.qty > 0 && skillOf(c.skillId) !== undefined);
  /** With zones off there is nothing to chart. */
  const canChart = () => journal() !== undefined && state.zonesOn?.() === true;
  /** Where a chart can come from: each item held, and the free charts. */
  const chartSources = () => [
    ...heldCharts().map((c) => ({ key: c.skillId, name: c.item.name, media: c.item.media, count: c.qty })),
    ...(freeLeft() > 0 ? [{ key: 'free', name: t('MOD_VOY_JOURNAL_CHARTS_FREE'), media: iconUrl, count: freeLeft() }] : []),
  ];
  /** "Charts to use" at the top of Resources, only while there is one. */
  const chartsBand = () => {
    if (!canChart()) return '';
    const sources = chartSources();
    if (sources.length === 0) return '';
    return `<div class="vj-charts"><div class="vj-charts-head">${esc(t('MOD_VOY_JOURNAL_CHARTS_HEAD'))}</div><div class="vj-charts-list">`
      + sources.map((c) => `<span class="vj-chart-chip"><img src="${c.media}" alt=""><span>${esc(c.name)}</span><b>×${c.count}</b></span>`).join('')
      + `</div><button type="button" class="vj-btn" data-vj-pick="open">${esc(t('MOD_VOY_JOURNAL_CHART_BUTTON'))}</button></div>`;
  };
  // ---- treasure maps held (round 6, src/treasure.mjs) ----------------------------------------------------------------
  const treasure = () => state.treasure;
  /** "Maps held" under the charts, only while one is held. */
  const mapsBand = () => {
    const list = treasure()?.held?.() ?? [];
    if (list.length === 0) return '';
    return `<div class="vj-charts"><div class="vj-charts-head">${esc(t('MOD_VOY_JOURNAL_MAPS_HEAD'))}</div><div class="vj-charts-list">`
      + list.map((m) => `<span class="vj-chart-chip"><img src="${esc(treasure().art(m.grade))}" alt=""><span>${(treasure().mapNameLines?.(m) ?? [treasure().mapName(m)]).map(esc).join('<br>')}</span><b>${esc(t('MOD_VOY_JOURNAL_MAPS_DUG_N', { n: `${m.dug.length}` }))}</b></span>`).join('')
      + `</div><button type="button" class="vj-btn" data-vj-tmaps="open">${esc(t('MOD_VOY_JOURNAL_MAPS_BUTTON'))}</button></div>`;
  };
  /**
   * The maps held on the right page: each one's clue in the journal's hand (never solved), the hexes dug for it, Show on
   * map for those, and Throw away (asked once more).
   */
  const mapsPage = () => {
    const list = treasure()?.held?.() ?? [];
    if (list.length === 0) { view.maps = undefined; return undefined; }
    let html = runningHead(t('MOD_VOY_JOURNAL_TAB_RESOURCES'), t('MOD_VOY_JOURNAL_MAPS_HEAD'))
      + `<h2 class="vj-h1">${esc(t('MOD_VOY_JOURNAL_MAPS_HEAD'))}</h2><p class="vj-p">${esc(t('MOD_VOY_JOURNAL_MAPS_INTRO'))}</p>`;
    for (const m of list) {
      const tr = treasure();
      // A map read on the Abyss tells of the Abyss: its hexes, its places and a line saying so.
      const mm = tr.mapOf?.(m);
      const dug = m.dug.map(([q, r]) => at(q, r, mm)).join(getLangString('MOD_VOY_GATE_LIST_SEP'));
      html += `<div class="vj-section"><h3 class="vj-h3"><img class="vj-h3-icon" src="${esc(tr.art(m.grade))}" alt="" width="20" height="20">${esc(tr.mapName(m))}</h3>`
        + (mm === 'abyss' ? `<p class="vj-p vj-faint">${esc(t('MOD_VOY_MAP_OF_ABYSS'))}</p>` : '')
        + `<ul class="vj-points">${m.facts.map((x) => `<li>${esc(tr.factText(x, mm))}</li>`).join('')}</ul>`
        + (tr.isOld(m) ? `<p class="vj-p vj-faint">${esc(t('MOD_VOY_JOURNAL_MAPS_OLD'))}</p>` : '')
        + `<p class="vj-p">${esc(m.dug.length === 0 ? t('MOD_VOY_JOURNAL_MAPS_NONE_DUG', { n: `${tr.maxWrong}` }) : t('MOD_VOY_JOURNAL_MAPS_DUG', { hexes: dug, n: `${tr.maxWrong - m.dug.length}` }))}</p>`;
      if (view.maps?.confirm === m.id) {
        html += `<div class="vj-confirm"><p class="vj-p">${esc(t('MOD_VOY_JOURNAL_MAPS_THROW_ASK', { name: tr.mapName(m) }))}</p>`
          + `<div class="vj-confirm-buttons"><button type="button" class="vj-btn" data-vj-tmap-no="1">${esc(t('MOD_VOY_JOURNAL_PICK_CANCEL'))}</button>`
          + `<button type="button" class="vj-btn vj-btn-danger" data-vj-tmap-yes="${esc(m.id)}">${esc(t('MOD_VOY_JOURNAL_MAPS_THROW'))}</button></div></div>`;
      } else {
        html += '<div class="vj-foot vj-foot-end">'
          + (m.dug.length > 0 ? `<button type="button" class="vj-btn" data-vj-tmap-show="${esc(m.id)}">${esc(t('MOD_VOY_JOURNAL_SHOW_ON_MAP'))}</button>` : '')
          + `<button type="button" class="vj-btn" data-vj-tmap-throw="${esc(m.id)}">${esc(t('MOD_VOY_JOURNAL_MAPS_THROW'))}</button></div>`;
      }
      html += '</div>';
    }
    // Nothing to cancel on a list: the foot leads back to the page it was opened from.
    return html + `<div class="vj-foot vj-foot-end"><button type="button" class="vj-btn" data-vj-tmap-close="1">${esc(t('MOD_VOY_JOURNAL_ONE_BACK', { tab: t('MOD_VOY_JOURNAL_TAB_RESOURCES') }))}</button></div>`;
  };
  /** The picker on the right page: what to use, (for a free chart) which craft, then what to chart, then confirm. */
  const pickerPage = () => {
    const p = view.pick;
    const sources = canChart() ? chartSources() : [];
    if (sources.length === 0) { view.pick = undefined; return undefined; }
    if (!sources.some((x) => x.key === p.source)) { p.source = sources.length === 1 ? sources[0].key : undefined; p.action = undefined; }
    const option = (attr, key, on, media, label, extra = '') => `<button type="button" class="vj-row${on ? ' vj-on' : ''}" ${attr}="${esc(key)}" aria-pressed="${on}">`
      + `<span class="vj-row-name">${media ? `<img src="${media}" alt="">` : ''}<b>${esc(label)}</b></span><span class="vj-row-count">${esc(extra)}</span></button>`;
    let html = runningHead(t('MOD_VOY_JOURNAL_TAB_RESOURCES'), t('MOD_VOY_JOURNAL_PICK_TITLE'))
      + `<h2 class="vj-h1">${esc(t('MOD_VOY_JOURNAL_PICK_TITLE'))}</h2><p class="vj-p">${esc(t('MOD_VOY_JOURNAL_PICK_INTRO'))}</p>`
      + `<h3 class="vj-h3">${esc(t('MOD_VOY_JOURNAL_PICK_SOURCE'))}</h3>`
      + sources.map((x) => option('data-vj-pick-source', x.key, x.key === p.source, x.media, x.name, `×${x.count}`)).join('');
    const skillId = p.source === 'free' ? p.skill : p.source;
    if (p.source === 'free') {
      html += `<h3 class="vj-h3">${esc(t('MOD_VOY_JOURNAL_PICK_SKILL'))}</h3>`
        + Object.keys(jm.CHART_ITEMS).filter((id) => skillOf(id) !== undefined && state.zoneTable?.skills?.[id] !== undefined)
          .map((id) => option('data-vj-pick-skill', id, id === p.skill, skillOf(id).media, skillOf(id).name)).join('');
    }
    if (p.source !== undefined && skillId !== undefined) {
      const skill = skillOf(skillId);
      const j = journal();
      const list = [...zoned].filter(([, s]) => s === skillId).map(([id]) => actionOf(id))
        .filter((a) => a !== undefined && jm.levelsMet(a, skill) && !j.charted.includes(a.id));
      html += `<h3 class="vj-h3">${esc(t('MOD_VOY_JOURNAL_PICK_ACTION'))}</h3>`;
      if (list.length === 0) html += empty('MOD_VOY_JOURNAL_PICK_NONE');
      for (const a of list) {
        const known = (j.found[a.id]?.length ?? 0) > 0;
        html += option('data-vj-pick-action', a.id, a.id === p.action, a.media, a.name, `${(a.abyssalLevel ?? 0) > 0 ? t('MOD_VOY_JOURNAL_ABYSS_LEVEL', { level: `${a.abyssalLevel}` }) : t('MOD_VOY_JOURNAL_LEVEL_SHORT', { level: `${a.level ?? 1}` })}${known ? '' : ` ·\u00a0${t('MOD_VOY_JOURNAL_PICK_UNMET')}`}`);
        if (a.id === p.action) {
          const source = p.source === 'free' ? t('MOD_VOY_JOURNAL_FREE_SOURCE') : chartItem(p.source)?.name ?? '';
          html += `<div class="vj-confirm" role="group" aria-label="${esc(t('MOD_VOY_JOURNAL_PICK_TITLE'))}"><p class="vj-p">${esc(t('MOD_VOY_JOURNAL_PICK_CONFIRM', { name: a.name, source }))}</p>`
            // A pair: right-aligned, Cancel first and the main last (build .209).
            + `<div class="vj-confirm-buttons"><button type="button" class="vj-btn" data-vj-pick-cancel="1">${esc(t('MOD_VOY_JOURNAL_PICK_CANCEL'))}</button>`
            + `<button type="button" class="vj-btn vj-btn-go" data-vj-pick-go="1">${esc(t('MOD_VOY_JOURNAL_PICK_GO'))}</button></div></div>`;
        }
      }
    }
    if (p.action === undefined) html += `<div class="vj-foot vj-foot-end"><button type="button" class="vj-btn" data-vj-pick-cancel="1">${esc(t('MOD_VOY_JOURNAL_PICK_CANCEL'))}</button></div>`;
    return html;
  };
  /**
   * A rumour with no place left to find charts a resource country instead: one zoned action of an
   * unlocked skill, within its level and not charted yet, picked by `r`. Returns { name, count, media } or undefined;
   * nothing with zones off, where a country means nothing.
   */
  const chartable = (id, skillId, j) => {
    const a = actionOf(id);
    const skill = skillOf(skillId);
    return a !== undefined && skill !== undefined && skill.isUnlocked !== false && jm.levelsMet(a, skill) && !j.charted.includes(id);
  };
  const chartAny = (r = Math.random) => {
    if (!canChart()) return undefined;
    const j = journal();
    const list = [...zoned].filter(([id, skillId]) => chartable(id, skillId, j)).map(([id]) => ({ a: actionOf(id) }))
      .sort((x, y) => (x.a.id < y.a.id ? -1 : 1));
    if (list.length === 0) return undefined;
    const { a } = list[Math.floor(r() * list.length) % list.length];
    const had = (j.found[a.id]?.length ?? 0) + (j.missed[a.id]?.length ?? 0) > 0;
    if (!jm.chart(j, a.id)) return undefined;
    const hexes = chartedHexes(a.id);
    markKnown(hexes);
    unread(j, `a:${a.id}`, had ? 'more' : 'new');
    badge();
    log(`journal: ${a.id} charted (${hexes.length} hexes) by a rumour`);
    return { name: a.name, count: hexes.length, media: a.media, id: a.id };
  };
  /** True when a rumour could still chart a country (chartAny would find one). */
  const canChartAny = () => {
    const j = journal();
    return canChart() && [...zoned].some(([id, skillId]) => chartable(id, skillId, j));
  };
  /** Uses the chosen chart: the item (or a free chart) goes, the action is charted and its entry opens. */
  const doChart = () => {
    const p = view.pick;
    const j = journal();
    if (p === undefined || p.action === undefined || j === undefined || !canChart()) return;
    const id = p.action;
    const skillId = zoned.get(id);
    const action = actionOf(id);
    if (p.source === 'free') { if (freeLeft() <= 0) return; }
    else {
      const item = chartItem(p.source);
      if (item === undefined || p.source !== skillId || game.bank.getQty(item) < 1) return;
    }
    const had = (j.found[id]?.length ?? 0) + (j.missed[id]?.length ?? 0) > 0;
    if (!jm.chart(j, id)) return;
    if (p.source === 'free') j.freeUsed += 1;
    else game.bank.removeItemQuantity(chartItem(p.source), 1, false);
    const hexes = chartedHexes(id);
    markKnown(hexes);
    unread(j, `a:${id}`, had ? 'more' : 'new');
    log(`journal: ${id} charted (${hexes.length} hexes) with ${p.source}`);
    notify(t('MOD_VOY_JOURNAL_CHARTED_NOTICE', { name: action?.name ?? id, count: `${hexes.length}` }), action?.media);
    view.pick = undefined;
    view.entry = id;
    view.query = '';
    render();
    root.querySelector('.vj-right')?.focus();
  };

  // ---------------------------------------------------------------------------------------------------- unread
  /** "New" or "Updated" after a name while it is unread. */
  const unreadTag = (key) => {
    const kind = journal()?.unread?.[key];
    return kind === undefined ? '' : `<span class="vj-unread">${esc(t(kind === 'new' ? 'MOD_VOY_JOURNAL_UNREAD_NEW' : 'MOD_VOY_JOURNAL_UNREAD_MORE'))}</span>`;
  };
  /** The page shown is read. True when it had a mark. */
  const seen = (key) => { const j = journal(); const had = j !== undefined && jm.markRead(j, key); if (had) badge(); return had; };
  /** The entry, place or guide page on the right is in view: beside the list on a wide screen, turned to on a phone. */
  const rightShown = () => !narrow() || view.side === 'right';
  /** "Mark all as read" under a tab's title, while it has unread marks. */
  const readAll = (prefix) => {
    const j = journal();
    return j === undefined || jm.unreadCount(j, prefix) === 0 ? ''
      : `<div class="vj-readall"><button type="button" class="vj-linkbtn" data-vj-readall="${prefix}">${esc(t('MOD_VOY_JOURNAL_MARK_READ'))}</button></div>`;
  };

  // Places: areas fought in, trading places used, points of interest discovered.
  const placeList = () => {
    const j = journal();
    const out = [];
    if (j === undefined) return out;
    // Your outposts (phase 6e), first: the tents pitched now, from the save.
    // Each place keeps its map (`m`, the Abyss's 'abyss'), so its hex is named and shown on the right one.
    for (const o of state.outposts?.list?.() ?? []) out.push({ key: `outpost|${o.key}`, group: 'outpost', name: o.name, media: state.outposts.media(), q: o.q, r: o.r, m: state.mOf(o) });
    for (const p of jm.placesOf(j, 'combat')) { const a = areaById(p.id); out.push({ key: `combat|${p.id}`, group: 'combat', name: a?.name ?? terrainMod.areaLabel(p.id), media: a?.media, q: p.q, r: p.r, m: p.m }); }
    // Ports used (phase 4 wrap-up): a port's board was used there; it is not listed again under Trading places.
    for (const p of jm.placesOf(j, 'port')) { const poi = poiAt(p.q, p.r, p.m); out.push({ key: `port|${p.id}`, group: 'port', name: poi?.name ?? state.cargo?.portName?.(p.id) ?? p.id.replace(/([a-z])([A-Z])/g, '$1 $2'), media: poi?.media, q: p.q, r: p.r, m: p.m }); }
    // Islands reached: the named islands and the mainland, at the first hex stood on.
    for (const p of jm.placesOf(j, 'island')) out.push({ key: `island|${p.id}`, group: 'island', name: islandName(p.id), island: p.id, q: p.q, r: p.r });
    // The Markets ledger (phase 4): every price list you know, first under the trading places.
    const mk = state.market?.enabled?.() ? state.market.known() : [];
    if (mk.length > 0) out.push({ key: 'markets', group: 'trade', name: t('MOD_VOY_JOURNAL_MARKETS_TITLE'), ledger: mk.length });
    // Pilotage (4.36): one ledger of the seas and lands you know, under its own heading.
    if (state.pilotage !== undefined) {
      const areas = state.pilotage.all();
      out.push({ key: 'pilotage', group: 'pilot', name: t('MOD_VOY_JOURNAL_PILOT_TITLE'), ledger: areas.filter((a) => a.hexes > 0).length, of: areas.length });
    }
    // A trade noted before build .173 at a place still undiscovered waits until it is found (and is not left unread).
    const usedPort = (h) => out.some((p) => p.group === 'port' && terrainMod.sameHex(p, h));
    for (const p of jm.placesOf(j, 'trade')) { if (usedPort(p) || !tradeKnown(p)) { if (jm.markRead(j, `p:trade|${p.id}`)) badge(); continue; } const poi = poiAt(p.q, p.r, p.m); out.push({ key: `trade|${p.id}`, group: 'trade', name: poi?.name ?? land(p.q, p.r, p.m), media: poi?.media, q: p.q, r: p.r, m: p.m }); }
    // The points of interest found on both maps (the Abyss's only with Into the Abyss on).
    for (const m of [undefined, 'abyss']) {
      try {
        mapFor(m)?.forEach((hex) => {
          const poi = hex.pointOfInterest;
          // A market or port already under "Traded at" is not listed again.
          if (poi !== undefined && poi.isDiscovered && !out.some((p) => (p.group === 'trade' || p.group === 'port') && p.q === hex.q && p.r === hex.r && p.m === m)) out.push({ key: `poi|${poi.id}`, group: 'poi', name: poi.name, media: poi.media, q: hex.q, r: hex.r, m });
        });
      } catch (e) { log('journal POIs failed', e); }
      if (state.abyss === undefined) break;
    }
    return out;
  };
  /**
   * Places search (build .116, the user's ask), as Resources does: a place's name, its land, its group ("Traded at")
   * and, for a combat area, the monsters in it ("goblin" finds the area it was fought in).
   */
  const placeSearchEntry = (p) => {
    if (p.ledger !== undefined) return { id: p.key, names: [p.name], skill: t(p.group === 'pilot' ? 'MOD_VOY_JOURNAL_PLACES_PILOT' : 'MOD_VOY_JOURNAL_PLACES_TRADE') };
    const names = p.group === 'island' ? [p.name] : [p.name, land(p.q, p.r, p.m)];
    if (p.group === 'combat') {
      for (const m of monstersOf(p)) {
        if (m?.name) names.push(m.name);
        // Monster drops (phase 4 wrap-up): "bones" finds the areas fought at whose monsters drop them.
        for (const item of dropsOf(m)) names.push(item.name);
      }
    }
    return { id: p.key, names, skill: t(`MOD_VOY_JOURNAL_PLACES_${p.group.toUpperCase()}`) };
  };
  const monstersOf = (p) => { try { return areaById(p.key.slice(p.key.indexOf('|') + 1))?.monsters ?? []; } catch { return []; } };
  /** A monster's drops as the game has them: its loot table and its bones. */
  const dropsOf = (m) => {
    const out = [];
    try { m?.lootTable?.drops?.forEach((d) => { if (d?.item?.name && !out.includes(d.item)) out.push(d.item); }); } catch {}
    try { const b = m?.bones?.item; if (b?.name && !out.includes(b)) out.push(b); } catch {}
    return out;
  };
  /**
   * "Cow, Chicken drop Bones" under a combat row the search found by a drop and not by its name or a monster's name:
   * the drops whose names every query word starts a word of, and the monsters that drop them.
   */
  // A name's folded words, kept (build .519): the note ran per combat row shown on every key typed, folding each
  // monster's and drop's name again. Names don't change in a session.
  const foldedWords = new Map();
  const wordsOf = (name) => {
    let w = foldedWords.get(name);
    if (w === undefined) { w = jm.fold(name).split(' '); foldedWords.set(name, w); }
    return w;
  };
  const dropNote = (p, query) => {
    const words = jm.fold(query).split(' ').filter((w) => w !== '');
    if (words.length === 0 || p.group !== 'combat') return '';
    const tests = words.map(jm.wordTest);
    const hit = (name) => { const parts = wordsOf(name); return tests.every((has) => parts.some(has)); };
    const monsters = monstersOf(p);
    if (hit(p.name) || hit(land(p.q, p.r, p.m)) || monsters.some((m) => hit(m?.name ?? ''))) return '';
    // A dungeon or stronghold lists a monster once per wave (the Stronghold of the Undead ten Mummies a tier), so each
    // name goes in once per drop (build .556): "Mummy drops Gold Topaz Ring", not ten Mummies.
    const byItem = new Map();
    for (const m of monsters) for (const item of dropsOf(m)) if (hit(item.name)) {
      if (!byItem.has(item)) byItem.set(item, []);
      const who = byItem.get(item);
      if (!who.includes(m.name)) who.push(m.name);
    }
    if (byItem.size === 0) return '';
    return [...byItem].map(([item, who]) => t(who.length === 1 ? 'MOD_VOY_JOURNAL_PLACES_DROP_ONE' : 'MOD_VOY_JOURNAL_PLACES_DROP_MANY', { monsters: who.join(getLangString('MOD_VOY_GATE_LIST_SEP')), item: item.name })).join(' ·\u00a0');
  };
  /** An island's name for a heading or a row: "The Western Isle", "Frost Island", "The mainland". */
  const islandName = (id) => { const s = t(shipModel.islandNameKey(id)); return s.charAt(0).toUpperCase() + s.slice(1); };
  // Search "goblin" and the Old Man's sketch turns up, his spelling put right the game's way (the user's idea, build
  // .116): the drawing, a line in his voice, then what "golbin" finds.
  const golbinUrl = ctx.getResourceUrl('assets/golbin.webp');
  const golbin = () => `<figure class="vj-figure vj-golbin"><img src="${golbinUrl}" alt="${esc(t('MOD_VOY_JOURNAL_GOLBIN_ALT'))}"></figure>`
    + `<p class="vj-p vj-italic">${esc(t('MOD_VOY_JOURNAL_GOLBIN_NOTE'))}</p>`;
  const isGoblinQuery = (q) => /^goblins?$/.test(jm.fold(q ?? ''));

  // The golbin's purse (build .143, the user's ask): the first "goblin" search opens a letter from the Old Man over
  // the book, with the game's own fireworks (showFireworks, as for a level 99; the user: "there should be in game
  // confetti trigger"), and pays model.GOLBIN_GIFT once per character (journal.golbin). Forced, so they stay up while
  // the letter is open (unforced ones go when no Swal is open), and removed with it.
  let giftEl;
  const fireworks = (on) => {
    try {
      if (!on) { if (typeof removePyro === 'function') removePyro(); return; }
      if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
      if (typeof showFireworks === 'function') showFireworks(true);
    } catch (e) { log('fireworks failed', e); }
  };
  const closeLetter = () => {
    if (giftEl === undefined) return;
    giftEl.remove();
    giftEl = undefined;
    fireworks(false);
    root?.querySelector('#vj-place-search')?.focus();
  };
  /** The Old Man's letter over the book (voyageDev.golbin shows it again without paying anything). */
  const showLetter = () => {
    if (root === undefined || !view.open) return;
    closeLetter();
    const g = model.GOLBIN_GIFT;
    const present = [`<span class="vj-present-item"><img src="${game.gp.media}" alt="">${esc(shortNumber(g.gp))} ${esc(game.gp.name)}</span>`];
    for (const { id, quantity } of g.items) {
      const item = game.items.getObjectByID(id);
      if (item !== undefined) present.push(`<span class="vj-present-item"><img src="${item.media}" alt="">${esc(numberWithCommas(quantity))} ${esc(item.name)}</span>`);
    }
    giftEl = document.createElement('div');
    giftEl.className = 'vj-gift';
    giftEl.setAttribute('role', 'dialog');
    giftEl.setAttribute('aria-modal', 'true');
    giftEl.setAttribute('aria-labelledby', 'vj-gift-title');
    giftEl.innerHTML = '<div class="vj-letter">'
      + `<div class="vj-aside-label">${esc(t('MOD_VOY_GOLBIN_GIFT_LABEL'))}</div>`
      + `<h2 class="vj-h1" id="vj-gift-title">${esc(t('MOD_VOY_GOLBIN_GIFT_TITLE'))}</h2>`
      + t('MOD_VOY_GOLBIN_GIFT_BODY').split('\n').map((line) => `<p class="vj-p">${esc(line)}</p>`).join('')
      + `<p class="vj-sign">${esc(t('MOD_VOY_GOLBIN_GIFT_SIGN'))}</p>`
      + `<div class="vj-present"><div class="vj-group">${esc(t('MOD_VOY_GOLBIN_GIFT_PRESENT'))}</div><div class="vj-present-items">${present.join('')}</div></div>`
      + `<div class="vj-gift-foot"><button type="button" class="btn btn-success vj-gift-ok">${esc(t('MOD_VOY_GOLBIN_GIFT_THANKS'))}</button></div>`
      + '</div>';
    root.append(giftEl);
    giftEl.addEventListener('click', (e) => {
      e.stopPropagation(); // not the backdrop's "click outside closes the book"
      if (e.target === giftEl || (e.target instanceof Element && e.target.closest('.vj-gift-ok'))) closeLetter();
    });
    giftEl.querySelector('.vj-gift-ok')?.focus();
    fireworks(true);
  };
  /** Pays the golbin's purse the first time, then shows the letter. */
  const golbinGift = () => {
    const j = journal();
    if (j === undefined || j.golbin === true) return;
    j.golbin = true;
    const g = model.GOLBIN_GIFT;
    try { game.gp.add(g.gp); } catch (e) { log('golbin gift GP failed', e); }
    for (const { id, quantity } of g.items) {
      try { const item = game.items.getObjectByID(id); if (item !== undefined) game.bank.addItem(item, quantity, false, true, true, false, 'Voyage'); } catch (e) { log('golbin gift item failed', e); }
    }
    log('golbin gift given', g);
    showLetter();
  };
  const placeResultsHtml = (idx = { all: placeList() }) => {
    const all = idx.all;
    if (all.length === 0) return empty('MOD_VOY_JOURNAL_PLACES_EMPTY');
    const isGoblin = isGoblinQuery(view.placeQuery);
    const query = isGoblin ? 'golbin' : view.placeQuery;
    const hits = hitsIn(idx, query, placeSearchEntry);
    const shown = hits === undefined ? all : all.filter((p) => hits.has(p.key));
    if (shown.length === 0) return (isGoblin ? golbin() : '') + `<p class="vj-p vj-faint">${esc(t('MOD_VOY_JOURNAL_SEARCH_NONE', { query: view.placeQuery.trim() }))}</p>`;
    let list = isGoblin ? golbin() : '';
    for (const g of ['outpost', 'pilot', 'combat', 'port', 'trade', 'island', 'poi']) {
      const rows = shown.filter((p) => p.group === g);
      if (rows.length === 0) continue;
      list += `<div class="vj-group">${esc(t(`MOD_VOY_JOURNAL_PLACES_${g.toUpperCase()}`))}</div>`;
      for (const p of rows) {
        const drop = dropNote(p, query);
        list += `<button type="button" class="vj-row${p.key === view.place ? ' vj-on' : ''}" data-vj-place="${esc(p.key)}" aria-pressed="${p.key === view.place}">`
          + rowOf(idx, p.key, () => `<span class="vj-row-name">${p.media ? `<img src="${p.media}" alt="">` : ''}<b>${esc(p.name)}</b>${unreadTag(`p:${p.key}`)}</span><span class="vj-row-count">${esc(p.group === 'outpost' ? '' : p.ledger !== undefined ? t('MOD_VOY_JOURNAL_MARKETS_COUNT', { n: `${p.ledger}`, of: `${p.of ?? state.market.total()}` }) : at(p.q, p.r, p.m))}</span>`)
          + (drop === '' ? '' : `<span class="vj-row-drop">${esc(drop)}</span>`) + '</button>';
      }
      if (g === 'island' && view.placeQuery.trim() === '') {
        const n = all.filter((p) => p.group === 'island').length;
        const of = shipModel.ISLANDS.length + 1;
        list += `<p class="vj-p vj-faint vj-islands-left">${esc(t(n < of ? 'MOD_VOY_JOURNAL_ISLANDS_LEFT' : 'MOD_VOY_JOURNAL_ISLANDS_ALL', { n: `${n}`, of: `${of}` }))}</p>`;
      }
    }
    return list;
  };
  /**
   * A POI's standing effects under its place page, as the game writes them, and whether the Crossroads Sign stands there
   * (build .173, the user).
   */
  const placeEffects = (p) => {
    const poi = poiAt(p.q, p.r, p.m);
    if (poi?.activeStats?.hasStats !== true) return '';
    let buffs = [];
    try { buffs = poi.activeStats.describeAsSpans(1, game.cartography.hasCarthuluPet ? 2 : 1); } catch (e) { log('journal place effects failed', e); }
    if (buffs.length === 0) return '';
    const signed = state.land?.signPoi?.() === poi;
    return `<h3 class="vj-h3">${esc(t('MOD_VOY_JOURNAL_PLACE_EFFECTS'))}</h3>`
      + `<p class="vj-p vj-buffs">${buffs.map((b) => `<span class="${esc(b.className || 'text-success')}">${esc(b.textContent)}</span>`).join('')}</p>`
      + (signed ? `<p class="vj-p vj-sign-here"><img src="${esc(state.land.signMedia())}" alt=""><span class="vj-yes">${esc(t('MOD_VOY_JOURNAL_PLACE_SIGNED'))}</span></p>` : '');
  };
  /** A port's page: what you did there (phase 4 wrap-up), from `journal.ports`. */
  const portDeeds = (p) => {
    const deeds = journal()?.ports?.[p.key.slice(p.key.indexOf('|') + 1)] ?? {};
    const rows = model.PORT_DEEDS.filter((d) => deeds[d] > 0).map((d) => [t(`MOD_VOY_JOURNAL_PORT_${d.toUpperCase()}`), { text: numberWithCommas(deeds[d]), cls: 'vj-num' }]);
    if (rows.length === 0) return '';
    rows.numeric = [false, true];
    return `<h3 class="vj-h3">${esc(t('MOD_VOY_JOURNAL_PORT_DID'))}</h3>` + ledger([t('MOD_VOY_JOURNAL_COL_DEED'), t('MOD_VOY_JOURNAL_COL_TIMES')], rows);
  };
  /** An island's page: the places you know on it, any kind (the journal's own list, so only what you know). */
  const islandKnows = (p, all) => {
    // Islands are the world map's: a place on the Abyss is on none of them.
    const lm = (h) => (h.m === undefined ? homeTerrain()?.landmass(h.q, h.r) : undefined);
    const here = lm(p);
    const rows = all.filter((x) => x.group !== 'island' && x.ledger === undefined && x.q !== undefined && x.m === undefined && lm(x) === here)
      .map((x) => [x.name, t(`MOD_VOY_JOURNAL_PLACES_${x.group.toUpperCase()}`)]);
    return `<p class="vj-p">${esc(t('MOD_VOY_JOURNAL_ISLAND_ASHORE', { hex: at(p.q, p.r, p.m) }))}</p>`
      + (rows.length === 0 ? `<p class="vj-p vj-faint">${esc(t('MOD_VOY_JOURNAL_ISLAND_NOTHING'))}</p>`
        : `<h3 class="vj-h3">${esc(t('MOD_VOY_JOURNAL_ISLAND_KNOWS'))}</h3>` + ledger([t('MOD_VOY_JOURNAL_COL_PLACE'), t('MOD_VOY_JOURNAL_COL_KIND')], rows));
  };
  /** A price as it stands: the list's percent, struck with today's beside it while the market is pressed (round 6). */
  const pctNow = (x) => (x.now === x.percent ? esc(pctOf(x.percent)) : `<s>${esc(pctOf(x.percent))}</s> ${esc(pctOf(x.now))}`);
  /** A market's prices on its place page (phase 4): what it pays well and little for. */
  const marketPrices = (p) => {
    // The price lists are the world map's: a place on the Abyss has none here.
    const m = p.m === undefined && state.market?.enabled?.() ? state.market.marketAt(p.q, p.r) : undefined;
    if (m === undefined) return '';
    // Each price on a scale around the usual 100%: right of the middle it pays more, left of it less.
    const list = state.market.listOf(m);
    const reach = Math.max(1, ...list.map((x) => Math.max(Math.abs(x.percent - 100), Math.abs(x.now - 100))));
    // A pressed price (round 6): the list's struck, today's beside it, on the scale where it stands today.
    const rows = list.map((x) => [x.name, { html: figures.pivotCell(pctNow(x), x.now, 100, reach, true), cls: `vj-figcell ${x.now > 100 ? 'vj-dear' : x.now < 100 ? 'vj-cheap' : ''}` }]);
    rows.numeric = [false, false];
    // Processed rows too: selling bars presses the ore market, and the bars' own row says so (one name each).
    const pressed = list.filter((x, i) => x.now < x.percent && list.findIndex((y) => y.name === x.name) === i);
    const back = Math.max(0, ...pressed.map((x) => x.back));
    const time = pressed.length > 0 ? state.market.duration?.(back) : undefined;
    const glut = pressed.length === 0 ? '' : `<p class="vj-p">${esc(t(time === undefined ? 'MOD_VOY_JOURNAL_MARKET_GLUT_NOW' : 'MOD_VOY_JOURNAL_MARKET_GLUT', { goods: pressed.map((x) => x.name).join(getLangString('MOD_VOY_GATE_LIST_SEP')), time: time ?? '' }))}</p>`;
    // What is on there now (round 6): a shortage or festival heard of, a blockade on its sea.
    let heardHere = '';
    try {
      const words = state.happenings?.markAt?.(p.q, p.r);
      if (words) heardHere = `<h3 class="vj-h3">${fa('fa-bullhorn', 'vj-h3-icon')}${esc(t('MOD_VOY_JOURNAL_MARKET_ON'))}</h3>` + words.split('\n').map((w) => `<p class="vj-p">${esc(w)}</p>`).join('');
    } catch (e) { log('journal market happening failed', e); }
    return heardHere + `<h3 class="vj-h3">${esc(t('MOD_VOY_JOURNAL_MARKET_PAYS'))}</h3>` + ledger([t('MOD_VOY_JOURNAL_COL_GOODS'), t('MOD_VOY_JOURNAL_COL_PRICE')], rows)
      + glut + `<p class="vj-p vj-faint">${esc(t('MOD_VOY_JOURNAL_MARKET_REST'))}</p>`;
  };
  /**
   * The Pilotage page (4.36): how a level is earned and what each one gives, then every sea and land travelled, its
   * level, the hexes to the next level and what the next unlock brings; a name at 99 in gold. Areas not travelled yet
   * are only counted.
   */
  const pilotLedger = () => {
    const all = state.pilotage?.all?.() ?? [];
    const unlocks = state.pilotage?.unlocks?.() ?? [];
    const seal = (level, gold = false) => `<span class="vj-tier vj-pilot-seal${gold ? ' vj-pilot-seal-gold' : ''}">${level}</span>`;
    const head = (icon, text, right = '') => `<h3 class="vj-h3 vj-pilot-head">${fa(icon, 'vj-h3-icon')}<span>${esc(text)}</span>${right === '' ? '' : `<small class="vj-pilot-count">${esc(right)}</small>`}</h3>`;
    const items = (cls, list) => `<ul class="vj-pilot-items ${cls}">${list.map(([icon, key]) => `<li>${fa(icon)}<span>${esc(t(key))}</span></li>`).join('')}</ul>`;

    // What teaches and what doesn't, side by side.
    const rules = '<div class="vj-pilot-rules">'
      + `<section class="vj-pilot-rule vj-pilot-yes"><div class="vj-pilot-rule-head">${fa('fa-check')}<span>${esc(t('MOD_VOY_JOURNAL_PILOT_YES_HEAD'))}</span></div>`
      + `<p class="vj-pilot-plus"><b>+1</b><span>${esc(t('MOD_VOY_JOURNAL_PILOT_YES_BODY'))}</span></p>`
      + items('', [['fa-ship', 'MOD_VOY_JOURNAL_PILOT_WAY_SHIP'], ['fa-water', 'MOD_VOY_JOURNAL_PILOT_WAY_DINGHY'], ['fa-shoe-prints', 'MOD_VOY_JOURNAL_PILOT_WAY_FOOT'], ['fa-horse', 'MOD_VOY_JOURNAL_PILOT_WAY_MOUNT'], ['fa-moon', 'MOD_VOY_JOURNAL_PILOT_WAY_OFFLINE']])
      + '</section>'
      + `<section class="vj-pilot-rule vj-pilot-no"><div class="vj-pilot-rule-head">${fa('fa-times')}<span>${esc(t('MOD_VOY_JOURNAL_PILOT_NO_HEAD'))}</span></div>`
      + items('', [['fa-bolt', 'MOD_VOY_JOURNAL_PILOT_NO_FAST'], ['fa-wind', 'MOD_VOY_JOURNAL_PILOT_NO_DRIFT'], ['fa-cloud', 'MOD_VOY_JOURNAL_PILOT_NO_CLOUD'], ['fa-users', 'MOD_VOY_JOURNAL_PILOT_NO_FOLKS'], ['fa-map-marker-alt', 'MOD_VOY_JOURNAL_PILOT_NO_START'], ['fa-history', 'MOD_VOY_JOURNAL_PILOT_NO_OLD']])
      + '</section></div>';

    // The milestones: a row for storms and for bands, then the speed levels as a rising chart.
    const gain = (u, icon, title, body) => `<li class="vj-pilot-gain">${seal(u.level)}<div class="vj-pilot-gain-text"><div class="vj-pilot-gain-title"><b>${fa(icon)}${esc(title)}</b>`
      + `<span class="vj-pilot-gain-hexes">${esc(t('MOD_VOY_JOURNAL_PILOT_HEXES', { n: numberWithCommas(u.hexes) }))}</span></div><span>${esc(body)}</span></div></li>`;
    const forecast = unlocks.find((u) => u.kind === 'forecast');
    const bandTier = unlocks.find((u) => u.kind === 'bandTier');
    const speeds = unlocks.filter((u) => u.kind === 'speed');
    const top = Math.max(1, ...speeds.map((u) => u.pct));
    const speedChart = `<ol class="vj-pilot-speed">${speeds.map((u) => `<li class="${u.gold ? 'vj-pilot-speed-gold' : ''}"><b>${esc(t('MOD_VOY_JOURNAL_PILOT_SPEED_PCT', { pct: `${u.pct}` }))}</b>`
      + `<span class="vj-pilot-bar"><span style="height:${Math.round(u.pct / top * 100)}%"></span></span>${seal(u.level, u.gold)}`
      + `<small>${esc(numberWithCommas(u.hexes))}<br>${esc(t('MOD_VOY_JOURNAL_PILOT_HEXES_WORD'))}</small></li>`).join('')}</ol>`;
    const gains = '<ol class="vj-pilot-gains">'
      + (forecast === undefined ? '' : gain(forecast, 'fa-cloud-showers-heavy', t('MOD_VOY_JOURNAL_PILOT_GAIN_STORMS_HEAD'), t('MOD_VOY_JOURNAL_PILOT_GAIN_STORMS', { n: `${state.pilotage.stormShore}` })))
      + (bandTier === undefined ? '' : gain(bandTier, 'fa-skull-crossbones', t('MOD_VOY_JOURNAL_PILOT_GAIN_BANDS_HEAD'), t('MOD_VOY_JOURNAL_PILOT_GAIN_BANDS')))
      + `<li class="vj-pilot-gain vj-pilot-gain-wide"><div class="vj-pilot-gain-text"><b>${fa('fa-wind')}${esc(t('MOD_VOY_JOURNAL_PILOT_GAIN_SPEED_HEAD'))}</b><span>${esc(t('MOD_VOY_JOURNAL_PILOT_GAIN_SPEED'))}</span></div>${speedChart}</li>`
      + '</ol>';

    // Each area travelled: its level, how far through it, and what comes next.
    const nextIcon = (u) => (u.kind === 'forecast' ? 'fa-cloud-showers-heavy' : u.kind === 'bandTier' ? 'fa-skull-crossbones' : 'fa-wind');
    const nextOf = (a) => {
      const u = unlocks.find((x) => x.level === a.next);
      if (u === undefined) return `<span class="vj-pilot-next vj-gold">${fa('fa-crown')}${esc(t('MOD_VOY_JOURNAL_PILOT_DONE'))}</span>`;
      const what = u.kind === 'forecast' ? t('MOD_VOY_JOURNAL_PILOT_UNLOCK_20') : u.kind === 'bandTier' ? t('MOD_VOY_JOURNAL_PILOT_UNLOCK_40') : t('MOD_VOY_JOURNAL_PILOT_UNLOCK_SPEED', { pct: `${u.pct}` });
      return `<span class="vj-pilot-next">${fa(nextIcon(u))}${esc(t('MOD_VOY_JOURNAL_PILOT_UNLOCK', { level: `${u.level}`, what, n: numberWithCommas(u.hexes - a.hexes) }))}</span>`;
    };
    const areaRow = (a) => {
      const pct = a.need > 0 ? Math.round(a.into / a.need * 100) : 100;
      const where = a.need > 0 ? t('MOD_VOY_JOURNAL_PILOT_INTO', { into: numberWithCommas(a.into), need: numberWithCommas(a.need), level: `${a.level + 1}` }) : t('MOD_VOY_JOURNAL_PILOT_HEXES', { n: numberWithCommas(a.hexes) });
      return `<li class="vj-pilot-area${a.gold ? ' vj-pilot-area-gold' : ''}">${seal(a.level, a.gold)}<div class="vj-pilot-area-body">`
        + `<div class="vj-pilot-area-name">${esc(a.name)}</div>`
        + `<div class="vj-pilot-meter" role="progressbar" aria-label="${esc(where)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><span style="width:${pct}%"></span></div>`
        + `<div class="vj-pilot-area-foot"><span>${esc(where)}</span>${nextOf(a)}</div></div></li>`;
    };
    const part = (sea) => {
      const inPart = all.filter((a) => a.sea === sea);
      const known = inPart.filter((a) => a.hexes > 0);
      return head(sea ? 'fa-water' : 'fa-mountain', t(sea ? 'MOD_VOY_JOURNAL_PILOT_SEAS' : 'MOD_VOY_JOURNAL_PILOT_LANDS'), t('MOD_VOY_JOURNAL_PILOT_COUNT', { n: `${known.length}`, of: `${inPart.length}` }))
        + (known.length === 0 ? `<p class="vj-p vj-faint">${esc(t('MOD_VOY_JOURNAL_PILOT_NONE'))}</p>` : `<ul class="vj-pilot-areas">${known.map(areaRow).join('')}</ul>`);
    };

    return runningHead(t('MOD_VOY_JOURNAL_TAB_PLACES'), t('MOD_VOY_JOURNAL_PLACES_PILOT'))
      + `<h2 class="vj-h1">${esc(t('MOD_VOY_JOURNAL_PILOT_TITLE'))}</h2>`
      + dropCap(t('MOD_VOY_JOURNAL_PILOT_INTRO', { seas: `${all.filter((a) => a.sea).length}`, lands: `${all.filter((a) => !a.sea).length}` }))
      + head('fa-compass', t('MOD_VOY_JOURNAL_PILOT_HOW_HEAD')) + rules
      + head('fa-award', t('MOD_VOY_JOURNAL_PILOT_GAINS_HEAD')) + gains
      + `<p class="vj-p vj-faint vj-pilot-foot">${esc(t('MOD_VOY_JOURNAL_PILOT_GAINS_FOOT'))}</p>`
      + part(true) + part(false);
  };
  /** The Markets ledger: every market whose prices you know, what each pays well and little for. */
  const marketsLedger = () => {
    const known = state.market.known().sort((a, b) => (state.market.name(a.id) < state.market.name(b.id) ? -1 : 1));
    const list = (m, dear) => state.market.listOf(m).filter((x) => !x.done && (dear ? x.percent > 100 : x.percent < 100))
      .map((x) => `<span class="${dear ? 'vj-dear' : 'vj-cheap'}">${esc(x.name)} ${pctNow(x)}</span>`).join(getLangString('MOD_VOY_GATE_LIST_SEP')) || '–';
    const rows = known.map((m) => [{ text: state.market.name(m.id), cls: 'vj-strong' }, { html: list(m, true) }, { html: list(m, false) }]);
    rows.stack = 'words'; // long lists of goods: on a phone each stacks under its market
    const left = state.market.total() - known.length;
    return runningHead(t('MOD_VOY_JOURNAL_TAB_PLACES'), t('MOD_VOY_JOURNAL_PLACES_TRADE'))
      + `<h2 class="vj-h1">${esc(t('MOD_VOY_JOURNAL_MARKETS_TITLE'))}</h2><p class="vj-p">${esc(t('MOD_VOY_JOURNAL_MARKETS_INTRO'))}</p>`
      + ledger([t('MOD_VOY_JOURNAL_COL_MARKET'), t('MOD_VOY_JOURNAL_COL_DEAR'), t('MOD_VOY_JOURNAL_COL_CHEAP')], rows)
      + `<p class="vj-p vj-faint">${esc(t(left > 0 ? 'MOD_VOY_JOURNAL_MARKETS_LEFT' : 'MOD_VOY_JOURNAL_MARKETS_ALL', { n: `${left}` }))}</p>`;
  };
  /**
   * What a loading place packs a day (local supply, build .521): its day's worth at your level's carry limit, what it
   * has left now and when it is full again, or that it never runs out (an island with no easy ground).
   */
  const placeSupply = (p) => {
    if (p.q === undefined || p.group === 'island') return '';
    let s;
    try { s = state.stores?.placeSupply?.(terrainMod.at(p, p.m)); } catch (e) { log('journal place supply failed', e); }
    if (s === undefined) return '';
    const st = state.stores;
    // The figures in bold, each amount after the stores' own ration or fuel icon (build .522, the user: "bold
    // numbers"); the words around them stay the book's plain text.
    const html = (key, vars) => {
      const marks = Object.keys(vars);
      const text = t(key, Object.fromEntries(marks.map((k, n) => [k, `\u0001${n}\u0001`])));
      return esc(text).replace(/\u0001(\d+)\u0001/g, (m, n) => vars[marks[+n]]);
    };
    const num = (s) => `<b>${esc(s)}</b>`;
    const amount = (kind, n) => `<span class="vj-supply-amt"><img src="${supplyIcon[kind]}" alt="">${html(kind === 'food' ? 'MOD_VOY_UNIT_FOOD' : 'MOD_VOY_UNIT_FUEL', { n: num(kind === 'food' ? st.hp(Math.max(0, n)) : st.fuelText(Math.max(0, Math.round(n * 1000) / 1000))) })}</span>`;
    const pair = (food, fuel) => ({ food: amount('food', food), fuel: amount('fuel', fuel) });
    const block = (lines) => `<h3 class="vj-h3">${esc(t('MOD_VOY_JOURNAL_PLACE_SUPPLY'))}</h3><div class="vj-supply">${lines.map((l) => `<p class="vj-p">${l}</p>`).join('')}</div>`;
    // On an island with no easy ground a day's worth means nothing: the place never runs out.
    if (s.never) return block([`<span class="vj-yes">${esc(t('MOD_VOY_JOURNAL_PLACE_SUPPLY_NEVER'))}</span>`]);
    const lines = [html('MOD_VOY_JOURNAL_PLACE_SUPPLY_DAY', pair(s.day.food, s.day.fuel))];
    if (s.full > 0) {
      let time = '';
      try { time = state.clock.duration(Math.max(60000, s.full)); } catch {}
      lines.push(html('MOD_VOY_JOURNAL_PLACE_SUPPLY_LEFT', { ...pair(s.left.food, s.left.fuel), time: num(time) }));
    } else lines.push(`<span class="vj-yes">${esc(t('MOD_VOY_JOURNAL_PLACE_SUPPLY_FULL'))}</span>`);
    return block(lines);
  };
  const supplyIcon = { food: ctx.getResourceUrl('assets/ration.webp'), fuel: ctx.getResourceUrl('assets/fuel.webp') };
  /** What an outpost's tent holds (phase 6e), while provisions are on. */
  const outpostStore = (p) => {
    const o = state.outposts?.list?.().find((x) => `outpost|${x.key}` === p.key);
    if (o === undefined || state.stores?.enabled?.() !== true) return '';
    return `<p class="vj-p">${esc(t('MOD_VOY_JOURNAL_OUTPOST_STORE', { amounts: state.stores.amounts(o.food, o.fuel) }))}</p>`;
  };
  const placesSpread = () => {
    const all = placeList();
    placeIdx = { all };
    if (view.place === undefined || !all.some((p) => p.key === view.place)) view.place = all[0]?.key;
    if (view.place !== undefined && rightShown()) seen(`p:${view.place}`);
    const left = runningHead(t('MOD_VOY_JOURNAL_TITLE'), t('MOD_VOY_JOURNAL_TAB_PLACES'))
      + `<h2 class="vj-h1">${esc(t('MOD_VOY_JOURNAL_PLACES_TITLE'))}</h2>` + readAll('p:')
      + (all.length === 0 ? '' : searchBox('vj-place-search', 'MOD_VOY_JOURNAL_PLACES_SEARCH_LABEL', view.placeQuery))
      + `<div class="vj-results vj-place-results">${placeResultsHtml(placeIdx)}</div>`;
    const p = all.find((x) => x.key === view.place);
    const right = p === undefined ? runningHead(t('MOD_VOY_JOURNAL_TAB_PLACES'), '') + empty('MOD_VOY_JOURNAL_ENTRY_NONE')
      : p.key === 'pilotage' ? pilotLedger()
      : p.ledger !== undefined ? marketsLedger()
      : runningHead(t('MOD_VOY_JOURNAL_TAB_PLACES'), t(`MOD_VOY_JOURNAL_PLACES_${p.group.toUpperCase()}`))
        + `<div class="vj-entry-head">${p.media ? `<img src="${p.media}" alt="">` : ''}<h2 class="vj-h1">${esc(p.name)}</h2></div>`
        + ledger([t('MOD_VOY_JOURNAL_COL_HEX'), t('MOD_VOY_JOURNAL_COL_LAND'), t('MOD_VOY_JOURNAL_COL_FROM_HERE')], [[{ text: at(p.q, p.r, p.m) }, land(p.q, p.r, p.m), fromHere(p)]])
        + (p.group === 'port' ? portDeeds(p) : '')
        + (p.group === 'outpost' ? outpostStore(p) : '')
        + (p.group === 'island' ? islandKnows(p, all) : '')
        + placeSupply(p)
        + placeEffects(p)
        + (p.group === 'trade' || p.group === 'port' ? marketPrices(p) : '')
        + `<div class="vj-foot vj-foot-end vj-foot-actions">${planButton('place', p.key)}${mapButton('place', p.key)}</div>`;
    return { left, right };
  };

  // Guide: the pages written so far, in the order they were learnt; blank lines for the rest.
  const guideSpread = () => {
    const j = journal();
    const written = j?.guides ?? [];
    if (view.guide === undefined || !written.includes(view.guide)) view.guide = written[written.length - 1];
    if (view.guide !== undefined && rightShown()) seen(`g:${view.guide}`);
    const rows = written.map((id) => `<li><button type="button" class="vj-index${id === view.guide ? ' vj-on' : ''}" data-vj-guide="${id}" aria-current="${id === view.guide ? 'page' : 'false'}">${esc(guideTitle(id))}${unreadTag(`g:${id}`)}</button></li>`).join('')
      + model.JOURNAL_GUIDES.filter((id) => !written.includes(id)).map(() => `<li class="vj-blank"><span aria-hidden="true"></span><i>${esc(t('MOD_VOY_JOURNAL_NOT_WRITTEN'))}</i></li>`).join('');
    const left = runningHead(t('MOD_VOY_JOURNAL_TITLE'), t('MOD_VOY_JOURNAL_TAB_GUIDE'))
      + `<h2 class="vj-h1">${esc(t('MOD_VOY_JOURNAL_GUIDE_TITLE'))}</h2>${readAll('g:')}<p class="vj-p">${esc(t('MOD_VOY_JOURNAL_GUIDE_INTRO'))}</p><ol class="vj-list">${rows}</ol>`;
    if (view.guide === undefined) return { left, right: runningHead(t('MOD_VOY_JOURNAL_TAB_GUIDE'), '') + empty('MOD_VOY_JOURNAL_GUIDE_NONE') };
    const key = view.guide.toUpperCase();
    const [lead, ...rest] = t(`MOD_VOY_JOURNAL_GUIDE_${key}_BODY`).split('\n');
    // A guide's crate count from the hold table (build .386; it was typed in the text).
    const points = jm.JOURNAL_GUIDE_SECTIONS[view.guide]?.points === false ? [] : t(relicKey(`MOD_VOY_JOURNAL_GUIDE_${key}_POINTS`), { slots: `${shipModel.HOLD_SLOTS?.[view.guide] ?? ''}` }).split('\n').filter((x) => x.trim() !== '');
    // Its Worker Folks lines ({folks}) only while Worker Folks is on (the grace guide's Hiring line, build .423), its
    // Abyss lines ({ita}) only with Into the Abyss (the grace guide's Harvesting line, build .791).
    const shown = jm.folksLines(jm.itaLines(points, itaOn()), folksOn());
    const right = runningHead(t('MOD_VOY_JOURNAL_TAB_GUIDE'), guideTitle(view.guide))
      + `<h2 class="vj-h1">${esc(guideTitle(view.guide))}</h2>` + dropCap(lead) + prose(rest)
      + prose(shown.map((p) => (/^\s*\|/.test(p) ? p : `- ${p}`))) + guideSections(view.guide)
      + (view.back !== null ? `<div class="vj-foot vj-foot-end"><button type="button" class="vj-btn" data-vj-back="1">${esc(t('MOD_VOY_JOURNAL_BACK'))}</button></div>` : '');
    return { left, right };
  };

  const TAB_UNREAD = { resources: 'a:', places: 'p:', guide: 'g:' };
  /**
   * Tab icons (the user, 17 Oct 2026: "icons for the journal tabs, only icons on phones"): line drawings in the
   * tab's text colour, above the name on the side tabs, alone on a phone (the name then in a Melvor tooltip and for
   * screen readers). How it works an open book, Resources a barrel, Places a map pin, Guide a compass, Crew two hands.
   */
  const TAB_SVG = (paths) => `<svg class="vj-tab-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
  const TAB_ICON = {
    how: TAB_SVG('<path d="M12 6.5C9.8 5 6.8 4.5 3.5 5v13c3.3-.5 6.3 0 8.5 1.5 2.2-1.5 5.2-2 8.5-1.5V5c-3.3-.5-6.3 0-8.5 1.5z"></path><path d="M12 6.5v13"></path>'),
    resources: TAB_SVG('<path d="M7 3.5h10c1.6 2.8 1.6 14.2 0 17H7c-1.6-2.8-1.6-14.2 0-17z"></path><path d="M5.4 8.5h13.2M5.4 15.5h13.2"></path>'),
    places: TAB_SVG('<path d="M12 21s-6.5-5.8-6.5-10.5a6.5 6.5 0 0 1 13 0C18.5 15.2 12 21 12 21z"></path><circle cx="12" cy="10.5" r="2.3"></circle>'),
    guide: TAB_SVG('<circle cx="12" cy="12" r="8.5"></circle><path d="M15.5 8.5l-2.2 4.8-4.8 2.2 2.2-4.8z"></path>'),
    // The storyline (src/story.mjs): a scroll.
    story: TAB_SVG('<path d="M6.5 4.5h10a2 2 0 0 1 2 2v11a2 2 0 0 0 2 2h-11a2 2 0 0 1-2-2v-11"></path><path d="M6.5 4.5a2 2 0 0 0-2 2v1.5h2"></path><path d="M10 9.5h5M10 13h5"></path>'),
    crew: TAB_SVG('<circle cx="9" cy="8" r="3"></circle><path d="M3.5 20c0-3.2 2.4-5.8 5.5-5.8s5.5 2.6 5.5 5.8"></path><circle cx="16.5" cy="9" r="2.4"></circle><path d="M15.6 14.3c2.8.3 4.9 2.6 4.9 5.7"></path>'),
  };
  /** The journal's one-column layout (css/voyage.css; the game's 992px sidebar edge): the tabs show their icon only. */
  const narrow = () => window.matchMedia?.('(max-width: 991.98px)').matches === true;
  /** A short window (under 768px high) keeps the side tabs as icons only, the name as the tooltip (.308, scan C2-04). */
  const iconsOnly = () => window.matchMedia?.('(min-width: 992px) and (max-height: 767.98px)').matches === true
    || root?.classList.contains('vj-tabs-icons') === true;
  /**
   * The side tabs with their names must fit beside the book; when they don't (six tabs, a long language, a window not
   * tall enough), they turn to icons only, the name as the tooltip, as on a short window. Measured with the names on.
   */
  const fitTabs = () => {
    if (!root || root.classList.contains('d-none')) return;
    root.classList.remove('vj-tabs-icons');
    if (!narrow()) {
      const book = root.querySelector('.vj-book');
      const tabs = [...root.querySelectorAll('.vj-tab')].filter((b) => !b.hidden);
      const last = tabs[tabs.length - 1];
      if (book && last) root.classList.toggle('vj-tabs-icons', last.getBoundingClientRect().bottom > book.getBoundingClientRect().bottom - 8);
    }
    root.querySelectorAll('[data-vj-tab]').forEach((b) => state.tips?.set(b, narrow() || iconsOnly() ? t(TAB_KEY[b.dataset.vjTab]) : ''));
  };
  let fitQueued = false;
  const fitSoon = () => { if (fitQueued) return; fitQueued = true; requestAnimationFrame(() => { fitQueued = false; fitTabs(); }); };
  const TAB_KEY = { how: 'MOD_VOY_JOURNAL_TAB_HOW', story: 'MOD_VOY_JOURNAL_TAB_STORY', resources: 'MOD_VOY_JOURNAL_TAB_RESOURCES', places: 'MOD_VOY_JOURNAL_TAB_PLACES', guide: 'MOD_VOY_JOURNAL_TAB_GUIDE', crew: 'MOD_VOY_JOURNAL_TAB_CREW' };
  /**
   * The scroll positions inside a page that are off their top, each by the child-index path to its element, so a
   * redraw of the same page can put them back (whichever element scrolls: the page, or a list inside it).
   */
  const scrollsOf = (page) => {
    const out = [];
    const walk = (el, path) => { if (el.scrollTop > 0) out.push([path, el.scrollTop]); [...el.children].forEach((c, i) => walk(c, [...path, i])); };
    if (page) walk(page, []);
    return out;
  };
  const restoreScrolls = (page, saved) => {
    for (const [path, top] of saved) {
      let el = page;
      for (const i of path) el = el?.children[i];
      if (el) el.scrollTop = top;
    }
  };
  /** The button or box of a page that has the focus, as a selector and its index, and a box's caret: a redraw puts it back. */
  const focusOf = () => {
    const el = document.activeElement;
    if (!(el instanceof HTMLElement) || el.closest('.vj-page') === null || !root.contains(el)) return undefined;
    const data = [...el.attributes].filter((a) => a.name.startsWith('data-vj-')).map((a) => `[${a.name}="${CSS.escape(a.value)}"]`).join('');
    const sel = el.id !== '' ? `#${CSS.escape(el.id)}` : data === '' ? undefined : `${el.tagName.toLowerCase()}${data}`;
    if (sel === undefined) return undefined;
    return { sel, i: [...root.querySelectorAll(sel)].indexOf(el), caret: el instanceof HTMLInputElement ? [el.selectionStart, el.selectionEnd] : undefined };
  };
  const restoreFocus = (k) => {
    const el = k === undefined ? undefined : root.querySelectorAll(k.sel)[k.i];
    if (el === undefined) return;
    el.focus({ preventScroll: true });
    if (k.caret !== undefined) { try { el.setSelectionRange(...k.caret); } catch {} }
  };
  /**
   * Draws the open book; `keepScroll` (a record changed under the reader) leaves the pages where they were.
   * `keepLeft` (an entry, place or guide page picked from the list, build .424, the user: the list jumped to its top)
   * keeps the left page's list where it was and starts the right page at its top.
   */
  const render = (keepScroll = false, keepLeft = false) => {
    if (!view.open || root === undefined) return;
    let spread;
    try {
      if (view.tab === 'crew' && !crewOn()) view.tab = 'how';
      if (view.tab === 'story' && !storyOn()) view.tab = 'how';
      spread = view.tab === 'story' ? state.story.spread({ runningHead, empty }) : view.tab === 'resources' ? resourcesSpread() : view.tab === 'places' ? placesSpread() : view.tab === 'guide' ? guideSpread()
        : view.tab === 'crew' ? howSpread(jm.JOURNAL_CREW, 'crewSpread') : howSpread();
    } catch (e) { log('journal render failed', e); spread = { left: empty('MOD_VOY_JOURNAL_ENTRY_NONE'), right: '' }; }
    const focused = focusOf();
    // On a phone the book shows one page at a time; a list tab's right page (the entry, place or guide page picked
    // from the list) starts with the way back to the list.
    const listBack = ['resources', 'places', 'guide'].includes(view.tab) && spread.right
      ? `<button type="button" class="vj-turn vj-one-only vj-one-back" data-vj-side="left"><span aria-hidden="true">‹</span> ${esc(t('MOD_VOY_JOURNAL_ONE_BACK', { tab: t(TAB_KEY[view.tab]) }))}</button>` : '';
    // On a phone the spread scrolls, one page at a time: where the list stood, for its way back (data-vj-side).
    if (keepLeft && view.side !== 'right') view.listAt = root.querySelector('.vj-spread')?.scrollTop ?? 0;
    for (const [side, html] of [['.vj-left', spread.left], ['.vj-right', listBack + (spread.right ?? '')]]) {
      const page = root.querySelector(side);
      const kept = keepScroll || (keepLeft && side === '.vj-left') ? scrollsOf(page) : [];
      page.innerHTML = html;
      page.classList.toggle('vj-pinned', spread.pinned === true);
      page.classList.toggle('vj-chart-page', side === '.vj-left' && spread.chart === true);
      if (!keepScroll) page.scrollTop = 0;
      restoreScrolls(page, kept);
    }
    // The phone layout scrolls the spread, not the pages: a new spread starts at its top there too.
    const spreadEl = root.querySelector('.vj-spread');
    if (spreadEl && !keepScroll) spreadEl.scrollTop = 0;
    applySide();
    const j = journal();
    root.querySelectorAll('[data-vj-tab]').forEach((b) => {
      const on = b.dataset.vjTab === view.tab;
      b.hidden = (b.dataset.vjTab === 'crew' && !crewOn()) || (b.dataset.vjTab === 'story' && !storyOn());
      // Unread marks on the tab: a small red dot in its corner, so every tab fits one row on a phone (the user, 18 Oct 2026); the count is in its label.
      const prefix = TAB_UNREAD[b.dataset.vjTab];
      const n = prefix === undefined || j === undefined ? 0 : jm.unreadCount(j, prefix);
      b.innerHTML = `${TAB_ICON[b.dataset.vjTab]}<span class="vj-tab-name">${esc(t(TAB_KEY[b.dataset.vjTab]))}</span>${n > 0 ? `<span class="vj-tab-dot" aria-hidden="true"></span>` : ''}`;
      if (n > 0) b.setAttribute('aria-label', t('MOD_VOY_JOURNAL_TAB_UNREAD', { tab: t(TAB_KEY[b.dataset.vjTab]), count: `${n}` })); else b.removeAttribute('aria-label');
      b.classList.toggle('vj-tab-on', on);
      b.setAttribute('aria-current', on ? 'page' : 'false');
    });
    // The name is on the tab beside the icon, except on a phone or where the named tabs don't fit: there it is the tab's tooltip.
    fitTabs();
    try { state.skillNames?.(root.querySelector('.vj-spread')); } catch {}
    restoreFocus(focused);
  };
  /** A crosslink: opens its chapter, guide page or tab, and puts focus on the page it lands on. */
  const goTo = (kind, id) => {
    let side = '.vj-left';
    if (kind === 'ch') {
      const i = chapters().indexOf(id);
      if (i < 0) return;
      view.tab = 'how';
      view.spread = jm.chapterSpread(i);
      if (i % 2 === 1) side = '.vj-right';
    } else if (kind === 'guide') { view.tab = 'guide'; view.guide = id; side = '.vj-right'; }
    else if (kind === 'tab' && TABS.includes(id) && (id !== 'crew' || crewOn()) && (id !== 'story' || storyOn())) view.tab = id;
    else return;
    view.back = null;
    render();
    showPage(side);
  };
  /** Redraws the open book after a record changed; cheap when it is closed. */
  function refresh() { if (view.open) render(true); }
  /**
   * Brings a page to its top: at phone width the pages stack in one scrolling spread, so a page landed on (a
   * crosslink, a Manifest or Crew row, an entry picked from the list) is scrolled to; on the wide book it is already
   * in view. `focus` moves keyboard focus there as well.
   */
  /** Which page the phone's one-page book shows (`view.side`); an empty right page falls back to the left. */
  const applySide = () => {
    const sp = root?.querySelector('.vj-spread');
    if (!sp) return;
    if (view.side === 'right' && (root.querySelector('.vj-right')?.innerHTML ?? '') === '') view.side = 'left';
    sp.classList.toggle('vj-on-right', view.side === 'right');
    sp.classList.toggle('vj-on-left', view.side !== 'right');
  };
  const showPage = (sel, focus = true) => {
    const was = view.side;
    view.side = sel === '.vj-right' ? 'right' : 'left';
    applySide();
    // Turned to on a phone, the page is read now: its mark goes from the list and the tab.
    if (narrow() && was !== 'right' && view.side === 'right' && Object.keys(TAB_UNREAD).includes(view.tab)) render(true);
    const page = root?.querySelector(view.side === 'right' ? '.vj-right' : '.vj-left');
    if (!page) return;
    if (focus) page.focus({ preventScroll: true });
    const sp = root.querySelector('.vj-spread');
    if (sp) sp.scrollTop += page.getBoundingClientRect().top - sp.getBoundingClientRect().top;
  };

  const build = () => {
    root = document.createElement('div');
    root.id = ROOT_ID;
    root.className = 'vj-backdrop d-none';
    root.innerHTML = `<div class="vj-book voyage-ui" role="dialog" aria-modal="true" aria-label="${esc(t('MOD_VOY_JOURNAL_TITLE'))}">`
      + '<div class="vj-spread"><section class="vj-page vj-left" tabindex="-1"></section><section class="vj-page vj-right" tabindex="-1"></section></div>'
      + `<nav class="vj-tabs" aria-label="${esc(t('MOD_VOY_JOURNAL_SECTIONS'))}">`
      + `<button type="button" class="vj-close" data-vj-close="1" aria-label="${esc(t('MOD_VOY_JOURNAL_CLOSE'))}"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"></path></svg></button>`
      + TABS.map((id) => `<button type="button" class="vj-tab vj-tab-${id}" data-vj-tab="${id}">${TAB_ICON[id]}<span class="vj-tab-name">${esc(t(TAB_KEY[id]))}</span></button>`).join('')
      + '</nav></div>';
    document.body.append(root);
    // Melvor's tooltips for every title in the book and the heat map over it (build .161).
    state.tips?.watch(root);
    // A language switched in place: the book's own names, then its pages.
    state.onLanguage?.(() => {
      root.querySelector('.vj-book')?.setAttribute('aria-label', t('MOD_VOY_JOURNAL_TITLE'));
      root.querySelector('.vj-tabs')?.setAttribute('aria-label', t('MOD_VOY_JOURNAL_SECTIONS'));
      root.querySelector('.vj-close')?.setAttribute('aria-label', t('MOD_VOY_JOURNAL_CLOSE'));
      refresh();
    });
    // The tab tooltips come and go with the phone layout.
    window.matchMedia?.('(max-width: 991.98px)').addEventListener?.('change', refresh);
    window.addEventListener('resize', fitSoon);
    root.addEventListener('click', (e) => {
      const el = e.target instanceof Element ? e.target : null;
      if (el === null) return;
      if (cover !== null) { endCover(); return; } // a click while the cover plays only skips it
      if (el === root || el.closest('[data-vj-close]')) { close(); return; }
      if (el.closest('[data-vj-practice]')) { close(); state.encounterPractice?.open?.(); return; }
      // The Story tab's own buttons (src/story.mjs).
      if (view.tab === 'story' && state.story?.bookClick?.(el, () => render(true), showPage) === true) return;
      const clear = el.closest('[data-vj-clear]');
      if (clear !== null) { const s = root.querySelector(`#${clear.dataset.vjClear}`); if (s !== null) { s.value = ''; searched(s); s.focus(); } return; }
      const tab = el.closest('[data-vj-tab]');
      if (tab !== null) { view.tab = tab.dataset.vjTab; view.back = null; view.pick = undefined; view.maps = undefined; view.side = 'left'; render(); return; }
      if (el.closest('[data-vj-side]')) { showPage('.vj-left'); const sp = root.querySelector('.vj-spread'); if (sp && view.listAt > 0) sp.scrollTop = view.listAt; return; }
      // The Manifest (build .179): its button opens the first spread, a Crew row opens that chapter's spread.
      if (el.closest('[data-vj-manifest]')) { view.tab = 'how'; view.spread = 0; view.back = null; render(); showPage('.vj-right'); return; }
      const crewRow = el.closest('[data-vj-crew]');
      if (crewRow !== null && crewOn()) {
        const i = Number(crewRow.dataset.vjCrew);
        view.tab = 'crew'; view.crewSpread = Math.floor(i / 2); view.back = null; render();
        showPage(i % 2 === 1 ? '.vj-right' : '.vj-left'); return;
      }
      const turn = el.closest('[data-vj-turn]');
      if (turn !== null) {
        const dir = Number(turn.dataset.vjTurn);
        const field = view.tab === 'crew' ? 'crewSpread' : 'spread';
        if (narrow()) {
          // One page at a time: within the spread first, then on to the next spread's left page or back to the last one's right.
          const hasRight = (root.querySelector('.vj-right')?.innerHTML ?? '') !== '';
          if (dir > 0 && view.side !== 'right' && hasRight) { showPage('.vj-right'); return; }
          if (dir < 0 && view.side === 'right') { showPage('.vj-left'); return; }
          view[field] += dir; render(); showPage(dir > 0 ? '.vj-left' : '.vj-right'); return;
        }
        view[field] += dir; render(); return;
      }
      const entry = el.closest('[data-vj-entry]');
      if (entry !== null) { view.entry = entry.dataset.vjEntry; view.pick = undefined; view.maps = undefined; render(false, true); showPage('.vj-right', false); return; }
      const pl = el.closest('[data-vj-place]');
      if (pl !== null) { view.place = pl.dataset.vjPlace; render(false, true); showPage('.vj-right', false); return; }
      const guide = el.closest('[data-vj-guide]');
      if (guide !== null) { view.guide = guide.dataset.vjGuide; view.back = null; render(false, true); showPage('.vj-right', false); return; }
      if (el.closest('[data-vj-pick="open"]')) { view.pick = {}; view.maps = undefined; render(); showPage('.vj-right'); return; }
      // Treasure maps held (round 6).
      if (el.closest('[data-vj-tmaps="open"]')) { view.maps = {}; view.pick = undefined; render(); showPage('.vj-right'); return; }
      if (el.closest('[data-vj-tmap-close]')) { view.maps = undefined; render(); return; }
      const tThrow = el.closest('[data-vj-tmap-throw]');
      if (tThrow !== null) { view.maps = { confirm: tThrow.dataset.vjTmapThrow }; render(true); root.querySelector('[data-vj-tmap-yes]')?.focus(); return; }
      if (el.closest('[data-vj-tmap-no]')) { view.maps = {}; render(true); return; }
      const tYes = el.closest('[data-vj-tmap-yes]');
      if (tYes !== null) { state.treasure?.throwAway?.(tYes.dataset.vjTmapYes); view.maps = {}; render(true); return; }
      const tShow = el.closest('[data-vj-tmap-show]');
      if (tShow !== null) {
        const m = state.treasure?.mapById?.(tShow.dataset.vjTmapShow);
        if (m !== undefined) { const mm = state.treasure.mapOf?.(m); showHexes(m.dug.map(([q, r]) => (mm === 'abyss' ? { q, r, m: mm } : { q, r })), state.treasure.mapName(m)); }
        return;
      }
      const src = el.closest('[data-vj-pick-source]');
      if (src !== null) { view.pick = { source: src.dataset.vjPickSource }; render(true); return; }
      const psk = el.closest('[data-vj-pick-skill]');
      if (psk !== null) { view.pick = { ...view.pick, skill: psk.dataset.vjPickSkill, action: undefined }; render(true); return; }
      const pac = el.closest('[data-vj-pick-action]');
      if (pac !== null) { view.pick = { ...view.pick, action: pac.dataset.vjPickAction }; render(true); root.querySelector('[data-vj-pick-go]')?.focus(); return; }
      if (el.closest('[data-vj-pick-go]')) { doChart(); return; }
      if (el.closest('[data-vj-pick-cancel]')) { const step = view.pick?.action !== undefined; view.pick = step ? { ...view.pick, action: undefined } : undefined; render(step); return; }
      const ra = el.closest('[data-vj-readall]');
      if (ra !== null) { const jr = journal(); if (jr !== undefined) { for (const k of Object.keys(jr.unread)) if (k.startsWith(ra.dataset.vjReadall)) delete jr.unread[k]; badge(); } render(); return; }
      const heat = el.closest('[data-vj-heat]');
      if (heat !== null) { openHeat(heat.dataset.vjHeat, heat); return; }
      const go = el.closest('[data-vj-go]');
      if (go !== null) { const [kind, id] = go.dataset.vjGo.split(':'); goTo(kind, id); return; }
      const map = el.closest('[data-vj-map]');
      if (map !== null) { showOnMap(map.dataset.vjMap, map.dataset.vjId); return; }
      const plan = el.closest('[data-vj-plan]');
      if (plan !== null) { planFrom(plan.dataset.vjPlan, plan.dataset.vjId); return; }
      const send = el.closest('[data-vj-send]');
      if (send !== null) { state.walks?.askHere?.(send.dataset.vjSend, () => render()); return; }
      if (el.closest('[data-vj-back]')) { const back = view.back; close(); back?.(); }
    });
    /** A search field's text changed (typed, or emptied by its ×): the list under it follows, and the × shows while there is text. */
    const searched = (input) => {
      let list = null;
      if (input.id === 'vj-search') { view.query = input.value; list = root.querySelector('.vj-results'); if (list !== null) list.innerHTML = resultsHtml(resIdx); }
      else if (input.id === 'vj-place-search') { view.placeQuery = input.value; list = root.querySelector('.vj-place-results'); if (list !== null) list.innerHTML = placeResultsHtml(placeIdx); }
      else return;
      const x = root.querySelector(`[data-vj-clear="${input.id}"]`);
      if (x !== null) x.hidden = input.value === '';
      if (list !== null) { try { state.skillNames?.(list); } catch {} }
      if (input.id === 'vj-place-search' && isGoblinQuery(view.placeQuery)) golbinGift();
    };
    root.addEventListener('input', (e) => { if (e.target instanceof HTMLInputElement) searched(e.target); });
    /** Esc closes the Old Man's letter or the heat map first, then the book. */
    const escape = () => {
      const heatEl = state.heatmap?.isOpen() ? state.heatmap.element() : undefined;
      if (giftEl !== undefined) closeLetter(); else if (heatEl !== undefined) state.heatmap.close(); else close();
    };
    // Esc anywhere while the book is open (the user, 18 Oct 2026), not only with the focus in it: a click on the
    // page behind can leave the focus on the body. A popup over the book takes its own Esc first.
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || !view.open || root === null || root.contains(e.target)) return;
      try { if (typeof Swal !== 'undefined' && Swal.isVisible()) return; } catch {}
      if (cover !== null) { endCover(); return; }
      escape();
    });
    root.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); if (cover !== null) endCover(); else escape(); return; }
      if (e.key !== 'Tab') return;
      // Keep focus in the book while it is open (a modal dialog), or in the letter or heat map over it.
      // (.308: `heatEl` lived in escape() only, so every Tab threw a ReferenceError and the trap never ran: scan C2-16.)
      const heatEl = state.heatmap?.isOpen() ? state.heatmap.element() : undefined;
      const all = [...(giftEl ?? heatEl ?? root).querySelectorAll('button, input, a[href], canvas[tabindex]')].filter((x) => x.offsetParent !== null);
      if (all.length === 0) return;
      const first = all[0];
      const last = all[all.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
  };

  // The cover (the user, 20 Oct 2026, picked on the design canvas "Voyage: Journal opening"): the closed book grows
  // from the button that opened it, the clasp lets go, the cover swings open on the spine and three leaves riffle over.
  // The book is drawn under it from the start, so the last frame is the book itself. A click, a tap or Esc skips it;
  // with reduced motion asked for, the book only fades in. The motion is in css/voyage.css ("The cover").
  const COVER_MS = { wide: 2050, narrow: 1700, fade: 220 };
  const ROSE_SVG = '<svg class="vj-cover-rose" viewBox="-32 -32 64 64" aria-hidden="true"><defs><clipPath id="vj-rose-half"><rect x="0" y="-40" width="40" height="80"/></clipPath></defs>'
    + '<circle r="21" fill="none" stroke="#e4b64c" stroke-opacity=".55" stroke-width="1"/><path fill="#e4b64c" d="M0,-30 L6,-6 L30,0 L6,6 L0,30 L-6,6 L-30,0 L-6,-6 Z"/>'
    + '<path fill="#b98829" clip-path="url(#vj-rose-half)" d="M0,-30 L6,-6 L30,0 L6,6 L0,30 L-6,6 L-30,0 L-6,-6 Z"/>'
    + '<path fill="#f2c94c" transform="rotate(45)" d="M0,-15 L4,-4 L15,0 L4,4 L0,15 L-4,4 L-15,0 L-4,-4 Z"/><circle r="4" fill="#44230f"/></svg>';
  /** Faint lines of ink on a riffled leaf, both sides. */
  const leafSide = (cls) => `<div class="${cls}"><span class="vj-ink vj-ink-s"></span><span class="vj-ink"></span><span class="vj-ink vj-ink-m"></span><span class="vj-ink"></span></div>`;
  /** The centre of an element on screen, or undefined when it isn't shown. */
  const centreOf = (el) => {
    if (!(el instanceof Element) || !el.isConnected || el === document.body || el === document.documentElement) return undefined;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : undefined;
  };
  /** While the cover plays: { timer, els }. */
  let cover = null;
  const endCover = () => {
    if (cover === null) return;
    clearTimeout(cover.timer);
    for (const el of cover.els) el.remove();
    root?.classList.remove('vj-intro', 'vj-intro-fade');
    cover = null;
  };
  const playCover = (from) => {
    endCover();
    const book = root.querySelector('.vj-book');
    if (book === null) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true) {
      root.classList.add('vj-intro-fade');
      cover = { els: [], timer: setTimeout(endCover, COVER_MS.fade) };
      return;
    }
    const wide = !narrow();
    const leaves = document.createElement('div');
    leaves.className = 'vj-leaves';
    leaves.setAttribute('aria-hidden', 'true');
    leaves.innerHTML = [3, 2, 1].map((n) => `<div class="vj-leaf vj-leaf-${n}">${leafSide('vj-leaf-f')}${leafSide('vj-leaf-b')}</div>`).join('');
    book.append(leaves);
    // Wide, the closed cover lies over the right page (the spine between the pages) and turns onto the left; narrow,
    // it covers the whole book. It sits outside the book, which stays hidden until the cover lifts.
    const b = book.getBoundingClientRect();
    const spine = b.left + 18 + (b.width - 82) / 2; // the book's 18px left frame and 64px of tabs, as .vj-book sets them
    const box = wide ? { left: spine, top: b.top, width: b.right - 46 - spine, height: b.height } : { left: b.left, top: b.top, width: b.width, height: b.height };
    const el = document.createElement('div');
    el.className = 'vj-cover';
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML = '<div class="vj-cover-turn"><div class="vj-cover-face vj-cover-front">'
      + '<span class="vj-cover-spine"><span class="vj-cover-band"></span><span class="vj-cover-band vj-cover-band-low"></span></span>'
      + `<span class="vj-cover-frame"></span>${ROSE_SVG}<span class="vj-cover-title">${esc(t('MOD_VOY_JOURNAL_TITLE'))}</span>`
      + `<span class="vj-cover-sub">${esc(t('MOD_VOY_JOURNAL_COVER_SUB'))}</span>`
      + '<span class="vj-cover-clasp"><span class="vj-cover-strap"></span><span class="vj-cover-buckle"></span></span></div>'
      + '<div class="vj-cover-face vj-cover-back"><span class="vj-cover-endpaper"></span></div></div>';
    const at = from ?? { x: window.innerWidth / 2, y: 0 };
    for (const [k, v] of Object.entries(box)) el.style[k] = `${Math.round(v)}px`;
    el.style.setProperty('--vj-dx', `${Math.round(at.x - (box.left + box.width / 2))}px`);
    el.style.setProperty('--vj-dy', `${Math.round(at.y - (box.top + box.height / 2))}px`);
    root.append(el);
    root.classList.add('vj-intro');
    cover = { els: [el, leaves], timer: setTimeout(endCover, wide ? COVER_MS.wide : COVER_MS.narrow) };
  };

  let opener = null;
  /**
   * Opens the book. `tab` 'how' | 'resources' | 'places' | 'guide'; `chapter` (a Voyage page "?" topic) opens its
   * spread; `guide` opens that page; `back` (a function) adds "Back to the lock" on a guide page. `from` ({ x, y } on
   * screen) is where the cover grows from when it plays, for a button that is gone by then (the welcome's).
   */
  const open = ({ tab, chapter, guide, entry, back, from, right } = {}) => {
    try {
      const wasOpen = view.open;
      if (journal() === undefined && tab !== 'how' && chapter === undefined) { tab = 'how'; }
      if (root === undefined) build();
      clearMarks();
      let onRight = right === true;
      if (chapter !== undefined) { view.tab = 'how'; const i = chapters().indexOf(chapter); view.spread = i < 0 ? 0 : jm.chapterSpread(i); onRight = i % 2 === 1; }
      else if (guide !== undefined) { view.tab = 'guide'; view.guide = guide; }
      else if (entry !== undefined) { view.tab = 'resources'; view.entry = entry; }
      else if (tab !== undefined) view.tab = TABS.includes(tab) ? tab : 'how';
      view.back = typeof back === 'function' ? back : null;
      view.side = guide !== undefined || entry !== undefined ? 'right' : 'left';
      opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      view.open = true;
      root.classList.remove('d-none');
      document.body.classList.add('vj-locked');
      render();
      // The cover plays the first time a character opens the book, and every time with the setting on.
      const jr = journal();
      if (!wasOpen && jr !== undefined && (jr.opened !== true || state.settings?.bookOpening?.() === true)) {
        jr.opened = true;
        playCover(from ?? centreOf(opener) ?? centreOf(headerEl));
      }
      root.querySelector('.vj-close')?.focus();
      // At phone width the pages stack: a chapter on the right page is scrolled to, not left below the other one.
      if (onRight) showPage('.vj-right', false);
      // The spreads are a book's, fixed pairs, so a "?" may land on the right page beside another chapter: the page it
      // landed on gets a gold edge that fades, so the eye goes there (build .310, scan C-16; the user: "do what is logical").
      if (chapter !== undefined) {
        const landed = root.querySelector(onRight ? '.vj-right' : '.vj-left');
        if (landed !== null) { landed.classList.remove('vj-landed'); void landed.offsetWidth; landed.classList.add('vj-landed'); setTimeout(() => landed.classList.remove('vj-landed'), 1600); }
      }
    } catch (e) { log('journal open failed', e); }
  };
  function close() {
    if (root === undefined || !view.open) return;
    endCover();
    try { state.heatmap?.close(); } catch {}
    closeLetter();
    view.open = false;
    root.classList.add('d-none');
    document.body.classList.remove('vj-locked');
    try { opener?.focus(); } catch {}
    opener = null;
  }

  // ---------------------------------------------------------------------------------------------------- show on map
  // The entry's hexes are drawn gold on the map through the overlay (src/overlay.mjs reads state.mapMarks) until the
  // player moves or opens the journal again; the map centres on the nearest and a notice names it.
  state.mapMarks = new Set();
  function clearMarks() {
    if (state.mapMarks.size === 0) return;
    state.mapMarks.clear();
    state.overlay?.refresh();
  }
  /** Hands an entry or a place to the planner (build .119) and closes the book. */
  const planFrom = (kind, id) => {
    const pl = state.planner;
    if (pl === undefined) return;
    let target;
    if (kind === 'entry') {
      const e = entries().find((x) => x.id === id);
      if (e === undefined) return;
      target = pl.forAction(e.skillId, e.action, [], e.names[0]);
    } else {
      const p = placeList().find((x) => x.key === id);
      if (p === undefined) return;
      const area = p.group === 'combat' ? areaById(p.key.slice(p.key.indexOf('|') + 1)) : undefined;
      target = area !== undefined ? { ...pl.forArea(area), hexes: [terrainMod.at(p, p.m)] } : { name: p.name, media: p.media, hexes: [terrainMod.at(p, p.m)] };
    }
    close();
    pl.planTo(target);
  };
  const showOnMap = (kind, id) => {
    let hexes = [];
    let name = '';
    if (kind === 'entry') {
      const e = entries().find((x) => x.id === id);
      if (e === undefined) return;
      hexes = e.found.map(jm.parseHex).filter((h) => h !== undefined);
      name = e.names[0];
    } else {
      const p = placeList().find((x) => x.key === id);
      if (p === undefined) return;
      hexes = [p];
      name = p.name;
    }
    showHexes(hexes, name);
  };
  /** Marks `hexes` gold on the map, centres it on the nearest and names it in a notice (an entry, a place, a rumour). */
  const showHexes = (hexes, name) => {
    if (hexes.length === 0) return;
    // Only the shown map's hexes are marked: the map can't be switched from here (the portal is the only way across).
    const shown = state.mapM();
    const here = hexes.filter((h) => state.mOf(h) === shown);
    if (here.length === 0) {
      const other = mapFor(state.mOf(hexes[0]))?.name ?? '';
      notify(t('MOD_VOY_JOURNAL_MARKS_OTHER_MAP', { name, map: other }));
      return;
    }
    const pos = state.position();
    const nearest = jm.byDistance(here.map((h) => jm.hexStr(h.q, h.r, state.mOf(h))), pos)[0];
    close();
    state.mapMarks.clear();
    for (const h of here) state.mapMarks.add(terrainMod.hexKey(h.q, h.r, state.mOf(h)));
    try { state.openPage(game.pages.getObjectByID(CARTOGRAPHY_PAGE)); } catch (e) { log('journal map page failed', e); }
    state.ship.whenMapReady(() => {
      state.overlay?.refresh();
      try {
        const hex = liveHex(nearest.q, nearest.r, nearest.m);
        if (hex !== undefined) state.ship.centreNow(hex, 1);
      } catch (e) { log('journal map move failed', e); }
      notify(t('MOD_VOY_JOURNAL_MARKED', { name, at: at(nearest.q, nearest.r, nearest.m), where: fromHere(nearest) }));
    });
  };
  ctx.patch(WorldMap, 'setPlayerPosition').after(function () {
    try { if (game.cartography?.activeMap === this) clearMarks(); } catch {}
  });

  // ---------------------------------------------------------------------------------------------------- ways in
  /** The lock popup a footer link was clicked in, to open again from "Back to the lock". */
  let reopenLock = null;
  /**
   * A lock popup's footer: the guide page it teaches, written now if new ("A new page in your journal: ...").
   * `reopen` shows the popup again (the guide page's back button).
   */
  const footer = (guide, reopen) => {
    if (journal() === undefined || !model.JOURNAL_GUIDES.includes(guide)) return undefined;
    reopenLock = typeof reopen === 'function' ? reopen : null;
    const fresh = learn(guide, true);
    const text = fresh ? t('MOD_VOY_JOURNAL_FOOTER_NEW', { title: guideTitle(guide) }) : t('MOD_VOY_JOURNAL_FOOTER', { title: guideTitle(guide) });
    return `<a href="#" class="voyage-journal-footer" data-voyage-journal="${guide}"><img src="${iconUrl}" alt="">${esc(text)}</a>`;
  };
  // Footer links live inside Swal popups (not ours to wire one by one): one listener for all of them.
  document.addEventListener('click', (e) => {
    const link = e.target instanceof Element ? e.target.closest('[data-voyage-journal]') : null;
    if (link === null) return;
    e.preventDefault();
    const back = reopenLock;
    reopenLock = null;
    try { if (typeof Swal !== 'undefined') Swal.close(); } catch {}
    open({ guide: link.dataset.voyageJournal, back });
  });

  ctx.onInterfaceReady(() => {
    // The skill minibar's book button.
    try {
      const mb = game.minibar;
      const barTip = () => `<div class="text-center"><small>${esc(t('MOD_VOY_JOURNAL_TITLE'))}</small></div>`;
      const item = mb.createMinibarItem('voyage-minibar-journal', iconUrl, barTip(), { onClick: () => { open(); item.element.blur(); } });
      state.onLanguage?.(() => { item.element.setAttribute('aria-label', t('MOD_VOY_JOURNAL_OPEN')); item.tooltip?.setContent?.(barTip()); });
      item.element.classList.add('voyage-minibar-journal');
      minibarEl = item.element;
      badge();
      mb.minibarElement?.prepend(item.element);
    } catch (e) { console.error('[Voyage] journal minibar button failed', e); }
    // The page header's book button (build .117, user ask): left of the potion and equipment buttons, in their look.
    try {
      const potions = document.getElementById('page-header-potions-dropdown')?.parentElement;
      if (potions) {
        const wrap = document.createElement('div');
        wrap.className = 'd-inline-block mr-1';
        wrap.innerHTML = `<button type="button" class="btn btn-sm btn-dual text-combat-smoke voyage-header-journal" aria-label="${esc(t('MOD_VOY_JOURNAL_OPEN'))}"><img class="skill-icon-xxs" src="${iconUrl}" alt=""></button>`;
        headerEl = wrap.firstElementChild;
        state.onLanguage?.(() => {
          headerEl.setAttribute('aria-label', t('MOD_VOY_JOURNAL_OPEN'));
          if (state.tips !== undefined) state.tips.set(headerEl, t('MOD_VOY_JOURNAL_TITLE'), { placement: 'bottom' }); else headerEl.title = t('MOD_VOY_JOURNAL_TITLE');
        });
        headerEl.addEventListener('click', () => { open(); headerEl.blur(); });
        potions.before(wrap);
        badge();
      }
    } catch (e) { console.error('[Voyage] journal header button failed', e); }
    // Fonts for the book, bundled (assets/fonts, SIL OFL): loaded here because a CSS url() would not resolve against
    // the mod's resource URLs.
    try {
      const font = (family, file, weight, style) => `@font-face{font-family:'${family}';src:url('${ctx.getResourceUrl(`assets/fonts/${file}`)}') format('woff2');font-weight:${weight};font-style:${style};font-display:swap}`;
      const style = document.createElement('style');
      style.textContent = font('Voyage Garamond', 'EBGaramond.woff2', '400 600', 'normal') + font('Voyage Garamond', 'EBGaramond-Italic.woff2', '400', 'italic')
        + font('Voyage Fell', 'IMFellEnglish.woff2', '400', 'normal');
      document.head.append(style);
    } catch (e) { log('journal fonts failed', e); }
  });

  /** The minibar and header books show a dot while anything in the journal is unread. */
  function badge() {
    try {
      const j = journal();
      const on = j !== undefined && jm.unreadCount(j) > 0;
      minibarEl?.classList.toggle('voyage-unread', on);
      headerEl?.classList.toggle('voyage-unread', on);
    } catch {}
  }

  /** The hexes where an action was found, as { q, r } (the planner heads for the nearest, build .119). */
  const foundHexes = (actionId) => (journal()?.found[actionId] ?? []).map(jm.parseHex).filter((h) => h !== undefined);
  /** The resources found so far, as the Resources tab lists them: [{ id, skillId, action, found: [{ q, r }] }] (6d's places). */
  const finds = () => entries().filter((e) => e.found.length > 0 && e.action !== undefined)
    .map((e) => ({ id: e.id, skillId: e.skillId, action: e.action, found: e.found.map(jm.parseHex).filter((h) => h !== undefined) }));
  const api = { open, close, learn, miss, footer, portUsed, iconUrl, isOpen: () => view.open, refresh, badge, foundHexes, finds, golbinLetter: showLetter, chartAny, canChartAny };
  state.journal = api;
  return api;
}
