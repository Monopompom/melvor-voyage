// Sea charts and rumours (phase 4). The harbour board's Sea charts tab sells the chart of the port's
// own sea and of the seas next to it; a chart clears the fog from its sea's hexes (fog only: they are not surveyed,
// the game's survey levels and Cartography XP stay the player's job). Rumours (Tavern Tale near towns and markets,
// Sailor's Rumour near ports) drop now and then while you work within a hex of a trading place; read from the bank, one
// clears the fog round the nearest place you have not found, or charts a resource country when no place is left.
// The rules are pure (charts-model.mjs); this module reads the game and draws.
//
// The save: `record.charted` (v14), the hexes cleared of fog, base64 bits like `visited`; `record.chartedBy.abyss` the
// same for the Abyss, whose hex numbers are the world map's too. The fog itself is the game's hex background alpha;
// src/overlay.mjs asks `state.charts.cleared(hex)` and draws a cleared hex without it.
//
// Both maps work alike. The Abyss has no ports: its waters are named after the places on their shores, its one town's
// board sells the charts of the waters nearest it, in Abyssal Pieces. A rumour heard there tells of an Abyss place; with
// none left on the map you stand on, it tells of one back through the portal.

const CHART_ART = 'assets/sea_chart.webp';
const RUMOUR_ART = { tavern: 'assets/rumour_tavern.webp', sailor: 'assets/rumour_sailor.webp' };
/** How many tales each rumour has (MOD_VOY_RUMOUR_TALE_<KIND>_<n>, languages/en.json). */
const TALES = 4;

export function install(ctx, { state, CM, model, rules, terrainMod, helpLayout, hexes, shortNumber, log }) {
  const t = (key, vars) => (vars === undefined ? getLangString(key) : templateLangString(key, vars));
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const skill = () => state.voyageSkill?.();
  const usable = () => { const s = skill(); return s !== undefined && s.futureRaw === undefined; };
  const notify = (text, kind = 'success') => { try { notifyPlayer(skill(), text, kind); } catch {} };

  const seaMap = CM.seas(hexes, ['FakePort']);
  const neighbours = CM.seaNeighbours(seaMap);
  const byKey = new Map(hexes.map((h) => [`${h.q},${h.r}`, h]));
  const worldMap = () => { try { return game.cartography.worldMaps.getObjectByID('melvorAoD:Melvor'); } catch { return undefined; } };
  /** A map's game object: the world map for undefined, the Abyss for 'abyss'. */
  const gameMap = (m) => (m === 'abyss' ? state.abyss?.map : worldMap());
  const liveHex = (q, r, m) => { try { return gameMap(m)?.getHex(new HexCoords(q, r)); } catch { return undefined; } };
  /** The map shown now: undefined for the world map, 'abyss' for the Abyss. */
  const here = () => (state.mapM?.() === 'abyss' ? 'abyss' : undefined);
  /** A saved coordinate on map `m`: the Abyss's carry `m`, the world's none. */
  const coord = (q, r, m) => (m === 'abyss' ? { q, r, m } : { q, r });
  /** Where you stand, as a coordinate of the map shown. */
  const posHere = () => { const p = state.position?.(); return p == null ? undefined : coord(p.q, p.r, state.mOf?.(p) === 'abyss' ? 'abyss' : undefined); };
  const portName = (poi) => state.cargo?.portName?.(poi) ?? poi.replace(/([a-z])([A-Z])/g, '$1 $2');

  // ---- each map's seas -------------------------------------------------------------------------------------------
  const world = { m: undefined, hexes, seaMap, neighbours, byKey };
  let abyssSide;
  /** One map's table, seas and their neighbours; the Abyss's drawn once, when first asked for (undefined without it). */
  const side = (m) => {
    if (m !== 'abyss') return world;
    const list = state.abyss?.table?.hexes;
    if (!Array.isArray(list)) return undefined;
    if (abyssSide?.hexes !== list) {
      const raw = CM.seas(list, [], CM.abyssAnchor);
      const seas = Object.fromEntries(Object.entries(raw).map(([k, l]) => [k, l.map((h) => coord(h.q, h.r, 'abyss'))]));
      abyssSide = { m: 'abyss', hexes: list, seaMap: seas, neighbours: CM.seaNeighbours(raw), byKey: new Map(list.map((h) => [`${h.q},${h.r}`, h])) };
    }
    return abyssSide;
  };
  const sides = () => (state.abyss === undefined ? [world] : [world, side('abyss')].filter((s) => s !== undefined));
  const isAbyssSea = (sea) => typeof sea === 'string' && sea.startsWith(CM.ABYSS_SEA);
  const sideOfSea = (sea) => side(isAbyssSea(sea) ? 'abyss' : undefined);

  // ---- the fog ---------------------------------------------------------------------------------------------------
  const record = () => (usable() ? skill().record : undefined);
  const plain = (o) => (o !== null && typeof o === 'object' && !Array.isArray(o) ? o : {});
  /** The bitmap of map `m`'s charted hexes. */
  const chartedOn = (rec, m) => (m === 'abyss' ? (typeof rec.chartedBy?.abyss === 'string' ? rec.chartedBy.abyss : '') : rec.charted ?? '');
  /** `m`: the hex's map; each map keeps its own charted hexes. */
  const isCharted = (q, r, m) => { const rec = record(); return rec !== undefined && model.isVisited(chartedOn(rec, m === 'abyss' ? 'abyss' : undefined), q, r); };
  /** A hex ({ q, r } and its `m`) still under fog: not fully surveyed and not cleared by a chart or a rumour. */
  const underFog = (h) => { const g = liveHex(h.q, h.r, h.m); return g !== undefined && !g.isFullySurveyed && !isCharted(h.q, h.r, h.m); };
  const changed = () => { const s = skill(); if (s !== undefined) s.renderQueue.page = true; state.onSettingsChange(); };
  const redraw = (list) => {
    // Only the map shown is redrawn: the other one is drawn afresh when you step through the portal.
    if ((list[0]?.m === 'abyss' ? 'abyss' : undefined) !== here()) return;
    try {
      const rq = game.cartography?.renderQueue;
      if (rq === undefined) return;
      for (const h of list) { const g = liveHex(h.q, h.r, h.m); if (g !== undefined) rq.hexBackground.add(g); }
    } catch (e) { log('fog redraw failed', e); }
  };
  /** Clears the fog from `list` (hexes of one map, { q, r } and its `m`): the save, the mod's knowledge, the map. */
  const clear = (list) => {
    const rec = record();
    if (rec === undefined || list.length === 0) return 0;
    const m = list[0].m === 'abyss' ? 'abyss' : undefined;
    const { visited, added } = model.markVisited(chartedOn(rec, m), list);
    if (added === 0) return 0;
    if (m === 'abyss') rec.chartedBy = { ...plain(rec.chartedBy), abyss: visited };
    else rec.charted = visited;
    try { state.knowledge?.markMany(list); } catch (e) { log('chart knowledge failed', e); }
    redraw(list);
    changed();
    return added;
  };
  ctx.onCharacterLoaded(() => {
    try {
      const rec = record();
      if (rec === undefined) return;
      for (const s of sides()) {
        const bits = chartedOn(rec, s.m);
        if (bits !== '') state.knowledge?.markMany(s.hexes.filter((h) => model.isVisited(bits, h.q, h.r)));
      }
    } catch (e) { log('charted hexes not marked known', e); }
  });

  // ---- sea charts --------------------------------------------------------------------------------------------------
  const fogOf = (sea) => (sideOfSea(sea)?.seaMap[sea] ?? []).filter(underFog);
  const AP_ID = 'melvorItA:AbyssalPieces';
  const apCost = (h) => { try { return liveHex(h.q, h.r, h.m)?.travelCost?.currencies?.find((c) => c.currency?.id === AP_ID)?.quantity ?? 0; } catch { return 0; } };
  const gpCost = (h) => { try { return liveHex(h.q, h.r, h.m)?.getCombinedCost(1) ?? 0; } catch { return 0; } };
  /** The coin a sea's chart is paid in: Abyssal Pieces for the Abyss's waters, GP at home. */
  const coinOf = (sea) => (isAbyssSea(sea) && game.abyssalPieces !== undefined ? game.abyssalPieces : game.gp);
  /** A chart's price in its coin: the same share of the hexes' travel cost in that coin (at least 100 on the Abyss). */
  const priceOf = (fog, sea) => {
    if (coinOf(sea) === game.gp) return CM.chartPrice(fog.map(gpCost));
    return fog.length === 0 ? 0 : Math.max(100, CM.chartPrice(fog.map(apCost)));
  };
  /** The GP sum keeps its unit as before; another coin shows its icon, its name on hover. */
  const coinHtml = (coin, n, cls = '') => `${icon(coin.media, coin.name)}<b class="${cls}">${shortNumber(n)}</b>${coin === game.gp ? ' GP' : ''}`;
  const shortLine = (sea) => (coinOf(sea) === game.gp ? t('MOD_VOY_CHARTS_SHORT') : t('MOD_VOY_CHARTS_SHORT_OF', { currency: coinOf(sea).name }));
  /**
   * "The Frost Drift Port" -> "Frost Drift": the sea's name, as the canvas has it ("Chart of the Frost Drift sea"). An
   * Abyss sea takes its shore place's name ("The Whispering Sea" -> "Whispering").
   */
  const seaName = (poi) => {
    if (isAbyssSea(poi)) {
      const id = poi.slice(CM.ABYSS_SEA.length);
      let name;
      try { name = state.abyss?.map?.pointsOfInterest?.getObjectByID(`voyage:${id}`)?.name; } catch {}
      return String(name ?? id.replace(/([a-z])([A-Z])/g, '$1 $2')).replace(/^The\s+/i, '').replace(/\s+Sea$/i, '');
    }
    return portName(poi).replace(/^The\s+/i, '').replace(/\s+(Port|Pier)$/i, '');
  };
  const chartName = (poi) => t('MOD_VOY_CHART_NAME', { port: seaName(poi) });
  /**
   * The sea a board at `poi` stands by: a port's own on the world map; on the Abyss (no ports there) the waters nearest
   * its one town, whatever the board's id. Undefined for a board with no sea.
   */
  const boardSea = (poi) => {
    if (seaMap[poi] !== undefined) return poi;
    if (here() !== 'abyss') return undefined;
    const s = side('abyss');
    if (s === undefined) return undefined;
    const town = s.hexes.find((h) => Array.isArray(h.f) && h.f.includes('city')) ?? posHere();
    return CM.seaAt(s.seaMap, town);
  };
  /** The charts a board at `poi` sells: its own sea first, then the ones next to it. */
  const boardList = (poi) => {
    const own = boardSea(poi);
    const s = own === undefined ? undefined : sideOfSea(own);
    return s === undefined ? [] : CM.chartsAt(own, s.seaMap, s.neighbours);
  };
  /** "Next sea west": the way from this board's sea to the other sea. */
  const nextSea = (poi, sea) => {
    const a = sideOfSea(poi)?.seaMap[poi]?.[0];
    const b = sideOfSea(sea)?.seaMap[sea]?.[0];
    const dir = a === undefined || b === undefined ? undefined : terrainMod.directionLabel(a, b);
    return t('MOD_VOY_CHARTS_NEXT', { dir: dir ? getLangString(`MOD_VOY_DIR_${dir}`) : '' }).trim();
  };
  const icon = (src, name) => (src ? `<img class="voyage-skill-name-icon" src="${src}" alt=""${name ? ` title="${esc(name)}"` : ''}>` : '');
  const button = (cls, label, attrs, why) => (why === undefined
    ? `<button type="button" class="btn ${cls}" ${attrs}>${esc(label)}</button>`
    : `<button type="button" class="btn btn-outline-secondary disabled" aria-disabled="true" data-chart="refused" data-why="${esc(why)}" title="${esc(why)}">${esc(label)}</button>`);
  const art = `<span class="voyage-cargo-art"><img class="voyage-cargo-box" src="${ctx.getResourceUrl(CHART_ART)}" alt=""></span>`;

  /** The Sea charts tab of the port `poi`'s harbour board. */
  const html = (poi) => {
    const list = boardList(poi);
    const own = list[0];
    const coin = coinOf(own);
    const have = coin.amount;
    // One explanation band (the UI/UX scan, 15 Dec 2026): what a chart does; where charts are sold is its tooltip.
    let out = `<div class="voyage-cargo-bar"><span title="${esc(t('MOD_VOY_CHARTS_FOOT'))}">${esc(t('MOD_VOY_CHARTS_INTRO'))}</span><span>${esc(t('MOD_VOY_CHARTS_HAVE'))} ${coinHtml(coin, have)}</span></div>`;
    if (list.length === 0) return `${out}<div class="voyage-cargo-empty">${esc(t('MOD_VOY_CHARTS_NONE_HERE'))}</div>`;
    for (const sea of list) {
      const fog = fogOf(sea);
      const price = priceOf(fog, sea);
      const where = sea === own ? t('MOD_VOY_CHARTS_OWN') : nextSea(own, sea);
      const lines = [`<div><b>${esc(chartName(sea))}</b></div>`];
      let pay;
      let act;
      if (fog.length === 0) {
        lines.push(`<div class="text-muted voyage-dots"><span>${esc(where)}</span><span class="voyage-keep">${esc(t('MOD_VOY_CHARTS_CLEAR'))}</span></div>`);
        pay = `<div class="voyage-cargo-pay text-muted">${esc(t('MOD_VOY_CHARTS_NOTHING'))}</div>`;
        act = button('btn-outline-success', t('MOD_VOY_CHARTS_BUY'), '', t('MOD_VOY_CHARTS_NOTHING'));
      } else {
        lines.push(`<div class="voyage-dots"><span>${esc(where)}</span><span class="voyage-keep">${esc(t(fog.length === 1 ? 'MOD_VOY_CHARTS_FOG_ONE' : 'MOD_VOY_CHARTS_FOG', { n: `${fog.length}` }))}</span></div>`);
        const short = have < price;
        if (short) lines.push(`<div class="text-warning">${esc(shortLine(sea))}</div>`);
        pay = `<div class="voyage-cargo-pay"><div>${coinHtml(coin, price, short ? 'text-danger' : '')}</div></div>`; // red when you cannot pay (.308, B-17)
        act = button('btn-outline-success', t('MOD_VOY_CHARTS_BUY'), `data-chart="buy" data-sea="${esc(sea)}"`, short ? shortLine(sea) : undefined);
      }
      out += `<div class="voyage-cargo-row">${art}<div class="voyage-cargo-mid">${lines.join('')}</div>${pay}<div class="voyage-cargo-act">${act}</div></div>`;
    }
    return out;
  };

  /** Buys the chart of `sea` at the board of `poi` (you stand there): asks first, by the game's shop-confirm setting. */
  const buy = (sea, poi) => {
    if (!usable() || state.cargo?.portHere?.()?.poi !== poi || !boardList(poi).includes(sea)) return false;
    const fog = fogOf(sea);
    if (fog.length === 0) return false;
    const price = priceOf(fog, sea);
    const coin = coinOf(sea);
    if (coin.amount < price) { notify(shortLine(sea), 'danger'); return false; }
    const costs = new Costs(game);
    costs.addCurrency(coin, price);
    helpLayout.confirmBuy({ name: chartName(sea), picture: ctx.getResourceUrl(CHART_ART), didRender: state.popupDidRender, costs, num: shortNumber }, () => buyNow(sea, poi), () => backTo(poi));
    return true;
  };
  /** The question took the board's place: backing out of it opens the board again, on its charts. */
  const backTo = (poi) => { if (state.cargo?.portHere?.()?.poi === poi) state.cargo.open('charts'); };
  const buyNow = (sea, poi) => {
    if (!usable() || state.cargo?.portHere?.()?.poi !== poi || !boardList(poi).includes(sea)) return false;
    const fog = fogOf(sea);
    if (fog.length === 0) return false;
    const price = priceOf(fog, sea);
    const coin = coinOf(sea);
    if (coin.amount < price) { notify(shortLine(sea), 'danger'); return false; }
    coin.remove(price);
    const n = clear(fog);
    notify(t('MOD_VOY_CHARTS_BOUGHT', { name: chartName(sea), n: `${n}` }));
    try { state.journal?.learn('charts'); } catch {}
    try { const rec = state.cargo.portHere(); state.journal?.portUsed?.(poi, 'chart', rec); } catch (e) { log('journal port failed', e); }
    log(`chart of ${sea} bought for ${price} ${coin.id}: ${n} hexes`);
    return true;
  };
  const onClick = (b, poi) => {
    if (b.dataset.chart === 'refused') state.refused?.(b.dataset.why);
    else if (b.dataset.chart === 'buy') buy(b.dataset.sea, poi);
  };
  /** A free chart (a rare cargo delivery reward): the fog of `sea` clears, with a notice. False when nothing was left. */
  const grant = (sea) => {
    const fog = fogOf(sea);
    if (fog.length === 0) return false;
    const n = clear(fog);
    try { game.notifications.createInfoNotification('voyage:chart', t('MOD_VOY_CHARTS_GIVEN', { name: chartName(sea), n: `${n}` }), ctx.getResourceUrl(CHART_ART)); } catch {}
    log(`chart of ${sea} given: ${n} hexes`);
    try { state.journal?.learn('charts'); } catch {}
    return n > 0;
  };

  // ---- rumours -----------------------------------------------------------------------------------------------------
  const rumourItem = (kind) => { try { return game.items.getObjectByID(`voyage:${CM.RUMOURS[kind]}`); } catch { return undefined; } };
  const kindOf = (item) => Object.keys(CM.RUMOURS).find((k) => item?.id === `voyage:${CM.RUMOURS[k]}`);
  /**
   * Within a hex of a trading place: 'sailor' by a port, 'tavern' by a town or market; on the Abyss its camp and its
   * fisherman's hut count too (charts-model talkOf). Else undefined.
   */
  const nearTrade = () => {
    const pos = state.position?.();
    const rec = pos == null ? undefined : state.recordAt(pos);
    if (rec === undefined || state.terrain === undefined) return undefined;
    const abyss = rec.m === 'abyss';
    const table = state.terrain.for?.(abyss ? 'abyss' : undefined) ?? state.terrain;
    return CM.talkOf([rec, ...table.neighbours(rec.q, rec.r)], rules.isTradePlace, abyss);
  };
  /** The arrival on the Abyss is no place to be told of: you stand on it the moment you step through. */
  const GATE_POI = 'voyage:SwirlingGate';
  /** Map `m`'s places not found yet: [{ q, r, m?, sea, name }], hidden ones and those under cloud or already cleared left out. */
  const unfound = (m) => {
    const out = [];
    const s = side(m);
    if (s === undefined) return out;
    try {
      gameMap(m)?.pointsOfInterest.forEach((poi) => {
        if (poi.isDiscovered || poi.hidden !== undefined || poi.id === GATE_POI) return;
        const h = poi.hex;
        const rec = s.byKey.get(`${h.q},${h.r}`);
        const at = coord(h.q, h.r, s.m);
        if (rec === undefined || rec.cloud === true || !underFog(at)) return;
        out.push({ ...at, sea: rec.t === 'water' || rec.t === 'shoal', name: poi.name });
      });
    } catch (e) { log('unfound places failed', e); }
    return out;
  };
  /** Rumours stop dropping once there is nothing left for one to tell, on either map. */
  const worthTelling = () => sides().some((s) => unfound(s.m).length > 0) || state.journal?.canChartAny?.() === true;
  let tellCache = { at: 0, v: true };
  const stillWorth = () => {
    const now = Date.now();
    if (now - tellCache.at > 60000) tellCache = { at: now, v: worthTelling() };
    return tellCache.v;
  };
  const roll = (sk) => {
    if (!usable() || sk === undefined || sk.namespace === 'voyage') return;
    const chance = CM.perAction(sk.currentActionInterval, CM.RUMOUR_HOURS);
    if (chance <= 0 || Math.random() >= chance) return;
    const kind = nearTrade();
    if (kind === undefined || !stillWorth()) return;
    const item = rumourItem(kind);
    if (item === undefined) return;
    game.bank.addItem(item, 1, false, true, true, true, 'Voyage');
    try { game.notifications.createInfoNotification('voyage:rumour', t('MOD_VOY_RUMOUR_HEARD', { name: item.name, skill: sk.name }), item.media); } catch {}
    log(`rumour ${item.id} heard while ${sk.id}`);
    try { state.journal?.learn('rumour'); } catch {}
  };
  try {
    ctx.patch(GatheringSkill, 'addActionRewards').after(function () {
      try { roll(this); } catch (e) { log('rumour roll failed', e); }
    });
  } catch (e) { console.error('[Voyage] rumours: no drops', e); }

  /** A rumour for a Voyage task handed in (charts-model TASK_RUMOUR): the kind for where you stand. */
  const giveRumour = () => {
    const item = rumourItem(nearTrade() ?? 'tavern');
    if (item === undefined || !stillWorth()) return undefined;
    game.bank.addItem(item, 1, false, true, true, true, 'Voyage');
    try { state.journal?.learn('rumour', true); } catch {}
    return item;
  };

  /** The tale told: one of TALES lines, the same for the same place; an Abyss place has tales of its own. */
  const taleOf = (kind, at) => t(`MOD_VOY_RUMOUR_TALE_${at.m === 'abyss' ? 'ABYSS' : kind.toUpperCase()}_${1 + ((Math.abs(at.q * 31 + at.r * 17)) % TALES)}`);
  const dirWord = (dir) => (dir ? getLangString(`MOD_VOY_DIR_${dir}`) : '');
  /**
   * Where a rumour read here points: the nearest place not found on the map you stand on; with none left there, the
   * nearest one on the other map, counted from its side of the portal. { target, far } or undefined.
   */
  const targetFor = (kind, pos) => {
    const m = here();
    // A market not found yet with a shortage or a festival on (round 6) is the tale's first choice: it names what is on.
    // The happenings are the world's markets, so only a rumour read at home looks for one.
    let pick;
    if (m === undefined) { try { pick = state.happenings?.rumourPick?.(unfound(undefined)); } catch (e) { log('rumour happening pick failed', e); } }
    const near = pick ?? CM.rumourTarget(pos, unfound(m), kind === 'sailor');
    if (near !== undefined) return { target: near, pick, far: undefined };
    if (state.abyss?.portalOf === undefined) return undefined;
    const other = m === 'abyss' ? undefined : 'abyss';
    const from = state.abyss.portalOf(other);
    const target = CM.rumourTarget(from, unfound(other), kind === 'sailor');
    return target === undefined ? undefined : { target, pick: undefined, far: from };
  };
  /** The portal on the far side, by name: the one a rumour of the other map counts from. */
  const farPortal = (far) => { const n = state.abyss?.names?.() ?? {}; return (far?.m === 'abyss' ? n.gate : n.portal) ?? ''; };
  /** Reads one rumour from the bank: the item goes, the fog clears (or a country is charted), and it says what. */
  const read = (item) => {
    const kind = kindOf(item);
    if (!usable() || kind === undefined || game.bank.getQty(item) < 1) return false;
    const pos = posHere();
    const found = targetFor(kind, pos);
    const target = found?.target;
    const pick = found?.pick;
    let sections;
    if (target !== undefined) {
      const ring = CM.ringOf(target, side(target.m).hexes).map((h) => coord(h.q, h.r, target.m));
      game.bank.removeItemQuantity(item, 1, false);
      const n = clear(ring);
      const from = found.far ?? pos;
      const d = from === undefined ? 0 : CM.hexDist(from, target);
      const dir = esc(dirWord(terrainMod.directionLabel(from ?? target, target)));
      const where = found.far !== undefined
        ? t('MOD_VOY_RUMOUR_CLEARS_OTHER', { n: `<b class="text-success">${n}</b>`, d: `${d}`, dir, portal: esc(farPortal(found.far)) })
        : t(d <= 1 ? 'MOD_VOY_RUMOUR_CLEARS_NEXT' : 'MOD_VOY_RUMOUR_CLEARS', { n: `<b class="text-success">${n}</b>`, d: `${d}`, dir });
      sections = [
        { body: [{ html: `<i>${esc(taleOf(kind, target))}</i>`, cls: 'voyage-rumour-tale' }] },
        { body: [
          { html: where },
          ...(pick === undefined ? [] : [{ html: esc(t('MOD_VOY_RUMOUR_HAPPENING', { what: pick.words })), cls: 'text-info' }]),
          { html: esc(t('MOD_VOY_RUMOUR_PLACE')), cls: 'text-muted' },
        ] },
      ];
      log(`rumour read: ${n} hexes round ${target.q},${target.r}${target.m === 'abyss' ? ' on the Abyss' : ''}`);
    } else {
      const charted = state.journal?.chartAny?.();
      if (charted === undefined) { notify(t('MOD_VOY_RUMOUR_NOTHING'), 'info'); return false; }
      game.bank.removeItemQuantity(item, 1, false);
      // The tale and the result on their own bands, as the fog-clearing read (.308, A2-35).
      sections = [
        { body: [{ html: `<i>${esc(t('MOD_VOY_RUMOUR_TALE_ZONE'))}</i>`, cls: 'voyage-rumour-tale' }] },
        { body: [{ html: t('MOD_VOY_RUMOUR_ZONE', { name: `<b>${esc(charted.name)}</b>`, n: `${charted.count}` }) }] },
      ];
      log(`rumour read: charted ${charted.id}`);
    }
    tellCache.at = 0;
    try { state.journal?.learn('rumour', true); } catch {}
    readPopup(item, sections);
    return true;
  };
  /** The popup after reading a rumour or a Starlit Chart: what it told, in the help layout. */
  const readPopup = (item, sections) => {
    try {
      SwalLocale.fire({
        didRender: state.popupDidRender,
        title: esc(item.name),
        imageUrl: item.media, ...helpLayout.MSG_IMAGE, // the picture on top (.310, scan C-07)
        width: helpLayout.HELP_WIDTH,
        html: helpLayout.helpHtml(sections, { notice: true }),
        // No Show on map: it zoomed onto the ring, and so onto the place (the user, 18 Oct 2026: "I don't wanna help
        // players with zoom on needed hex"). The popup gives the distance and the way, the fog clears, that is all.
        confirmButtonText: t('MOD_VOY_BUTTON_GOT_IT'),
        customClass: (() => { const c = { popup: 'voyage-ui', confirmButton: 'btn btn-success m-1' }; return typeof createSwalCustomClass === 'function' ? createSwalCustomClass(c) : c; })(),
      });
    } catch (e) { log('rumour popup failed', e); }
  };

  // ---- the Starlit Chart: the one night find (phase 4 wrap-up) ----------------------------------------
  const starItem = () => { try { return game.items.getObjectByID(`voyage:${CM.STAR_CHART}`); } catch { return undefined; } };
  const isStar = (item) => item !== undefined && item?.id === `voyage:${CM.STAR_CHART}`;
  /** The sea a Starlit Chart read here would chart: the one you are on, or the nearest from land, on the map shown. */
  const starSea = () => { const s = side(here()); return s === undefined ? undefined : CM.seaAt(s.seaMap, posHere()); };
  /** A Starlit Chart could still tell something: some sea of either map under fog, or a resource country to chart. */
  const starsWorth = () => sides().some((s) => Object.keys(s.seaMap).some((poi) => fogOf(poi).length > 0)) || state.journal?.canChartAny?.() === true;
  /**
   * A move landed that lit `seaHexes` sea hexes at night (stores.mjs afterMove): now and then a Starlit Chart
   * (charts-model starChance), never once nothing is left for one to chart.
   */
  const rollStars = (seaHexes) => {
    if (!usable() || Math.random() >= CM.starChance(seaHexes)) return false;
    const item = starItem();
    if (item === undefined || !starsWorth()) return false;
    game.bank.addItem(item, 1, false, true, true, true, 'Voyage');
    try { game.notifications.createInfoNotification('voyage:stars', t('MOD_VOY_STAR_FOUND', { name: item.name }), item.media); } catch {}
    log(`star chart found after ${seaHexes} lit sea hexes`);
    try { state.journal?.learn('stars'); } catch {}
    return true;
  };
  /** Reads a Starlit Chart from the bank: the fog of the sea it is read on clears, or a country is charted. */
  const readStar = (item) => {
    if (!usable() || !isStar(item) || game.bank.getQty(item) < 1) return false;
    const sea = starSea();
    const fog = sea === undefined ? [] : fogOf(sea);
    let sections;
    if (fog.length > 0) {
      game.bank.removeItemQuantity(item, 1, false);
      const n = clear(fog);
      sections = [{ body: [
        { html: `<i>${esc(t('MOD_VOY_STAR_TALE'))}</i>`, cls: 'voyage-rumour-tale' },
        { html: t('MOD_VOY_STAR_CLEARS', { name: `<b>${esc(seaName(sea))}</b>`, n: `<b class="text-success">${n}</b>` }) },
      ] }];
      log(`star chart read: ${n} hexes of ${sea}`);
    } else {
      const charted = state.journal?.chartAny?.();
      if (charted === undefined) { notify(t('MOD_VOY_STAR_NOTHING'), 'info'); return false; }
      game.bank.removeItemQuantity(item, 1, false);
      sections = [{ body: [
        { html: `<i>${esc(t('MOD_VOY_STAR_TALE_ZONE'))}</i>`, cls: 'voyage-rumour-tale' },
        { html: t('MOD_VOY_RUMOUR_ZONE', { name: `<b>${esc(charted.name)}</b>`, n: `${charted.count}` }) },
      ] }];
      log(`star chart read: charted ${charted.id}`);
    }
    try { state.journal?.learn('stars', true); } catch {}
    readPopup(item, sections);
    return true;
  };
  /** The bank Read block's line for a Starlit Chart: what reading it here would chart. */
  const starLine = () => {
    const sea = starSea();
    const fog = sea === undefined ? [] : fogOf(sea);
    if (fog.length === 0) return t('MOD_VOY_STAR_READ_CLEAR');
    // Ashore it reads for the nearest sea (.215: the line said "the sea you are on" on a land hex too).
    const pos = posHere();
    const afloat = pos !== undefined && (sideOfSea(sea)?.seaMap[sea] ?? []).some((h) => h.q === pos.q && h.r === pos.r);
    return t(afloat ? 'MOD_VOY_STAR_READ_BODY' : 'MOD_VOY_STAR_READ_BODY_LAND', { name: seaName(sea), n: `${fog.length}` });
  };

  // The bank: a "Read" block under Sell for a rumour, in Sell's own look (as the hold's Stow block, src/hold.mjs).
  ctx.patch(BankSelectedItemMenuElement, 'setItem').after(function (_r, bankItem) {
    try {
      let box = this.querySelector('.voyage-rumour-read');
      const kind = isStar(bankItem?.item) ? 'star' : kindOf(bankItem?.item);
      if (kind === undefined || !usable()) { (box?.closest('.voyage-rumour-col') ?? box)?.classList.add('d-none'); return; }
      const sell = this.sellItemButton?.closest('.block');
      if (box === null) {
        box = document.createElement('div');
        const col = document.createElement('div');
        col.className = 'col-12 voyage-rumour-col';
        col.append(box);
        let after = sell;
        for (let i = 0; after !== null && after !== undefined && i < 4 && after.parentElement !== null; i++) {
          const css = getComputedStyle(after.parentElement);
          if (!(css.display.includes('flex') && !css.flexDirection.startsWith('column') && css.flexWrap === 'nowrap')) break;
          after = after.parentElement;
        }
        if (after) after.after(col); else this.selectedItemContainer?.append(col);
      }
      box.closest('.voyage-rumour-col')?.classList.remove('d-none');
      const look = (sell?.className ?? 'block block-rounded bg-combat-inner-dark').split(/\s+/).filter((c) => !/^col(-|$)/.test(c)).join(' ');
      box.className = `${look} voyage-rumour-read voyage-ui`;
      const headClass = sell?.querySelector('.block-header')?.className ?? 'block-header block-header-default';
      const titleClass = sell?.querySelector('.block-header > :first-child')?.className || 'font-size-sm font-w600 mb-0';
      const mainColClass = this.sellItemButton?.parentElement?.className || 'col-12 text-center';
      const mainClass = (this.sellItemButton?.className ?? 'btn btn-danger').replace('btn-danger', 'btn-success');
      box.innerHTML = `<div class="${headClass}"><h5 class="${titleClass}">${esc(t('MOD_VOY_RUMOUR_READ_TITLE'))}</h5></div>` +
        `<div class="col-12 pt-2"><div class="row no-gutters"><div class="col-12 py-1">${esc(kind === 'star' ? starLine() : t(`MOD_VOY_RUMOUR_READ_${kind.toUpperCase()}`))}</div>` +
        `<div class="${mainColClass}"><button type="button" class="${mainClass} voyage-rumour-go">${esc(t('MOD_VOY_RUMOUR_READ'))}</button></div></div></div>`;
      const item = bankItem.item;
      const menu = this;
      box.querySelector('.voyage-rumour-go')?.addEventListener('click', () => {
        if (!(kind === 'star' ? readStar(item) : read(item))) return;
        const left = game.bank.items.get(item);
        if (left !== undefined && left.quantity > 0) { try { menu.setItem(left, game.bank); } catch (e) { log('read redraw failed', e); } }
      });
    } catch (e) { log('rumour read block failed', e); }
  });

  const api = {
    html, onClick, grant, giveRumour, read, rollStars, readStar,
    /** A cargo delivery at `poi`: now and then its sea chart, free (charts-model CARGO_CHART); on the Abyss its town's waters. */
    rollDelivery: (poi) => { const sea = boardSea(poi); return sea !== undefined && Math.random() < CM.CARGO_CHART ? grant(sea) : false; },
    /** The world's seas by port (danger tiers, raids and wrecks are the world's). */
    seaOf: (poi) => seaMap[poi], seas: () => Object.keys(seaMap),
    /** The chart sea (its port) a hex lies in, or the nearest one to a land hex (encounters read its danger tier). */
    seaAt: (pos) => (state.mOf?.(pos) === 'abyss' ? undefined : CM.seaAt(seaMap, pos)),
    /** A chart sea's name from its port: "Frost Drift". */
    seaName,
    /** The overlay: a hex cleared of fog by a chart or a rumour and not surveyed yet. */
    cleared: (hex) => hex !== undefined && !hex.isFullySurveyed && isCharted(hex.q, hex.r, state.mOf?.(hex)),
    clear, isCharted,
  };
  state.charts = api;
  return api;
}
