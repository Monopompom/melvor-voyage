// Land upgrades and the Crossroads Sign (build .162), the game side. Rules in land-model.mjs.
//
// Both are shop purchases in the Voyage category (data/package.json), so the game keeps what was bought in its own
// shop save. Land: with instant travel (phase 5a: the Timed travel setting off) the mount cuts the GP of land hexes, in
// Cartography.getTravelCosts (the one place the
// game prices a path: travel, the planner, the stores' rescue and the trader's floor all read it); with timed travel it
// gives speed instead (`speed`, read by voyage-clock.mjs) and the GP stay the game's. The route search
// still weighs hexes at the game's prices. Sign: the POI it stands on is the skill record's `sign` (save v12); its
// standing buffs are added after the game's own (Cartography.addProvidedStats), unless it is the POI underfoot, which
// the game already counts. A signpost marker stands on its hex. The same patch prices the Abyss's hexes: Abyssal
// Pieces first, GP for the hexes they don't cover (`state.travelPrice`); a vessel hauled over the portage's road adds
// the haulers' fee to those hexes (ship-model PORTAGE, read off the path's voyageModes).

export function install(ctx, { state, landModel: L, shipModel, log }) {
  const skill = () => state.voyageSkill?.();
  const enabled = () => skill() !== undefined;
  const purchase = (id) => { try { return game.shop.purchases.getObjectByID(`voyage:${id}`); } catch { return undefined; } };
  const owned = (id) => { const p = purchase(id); try { return p !== undefined && game.shop.getPurchaseCount(p) > 0; } catch { return false; } };
  const changed = () => { try { state.onSettingsChange(); } catch (e) { log('land refresh failed', e); } };

  // ---- land upgrades -------------------------------------------------------------------------------------------------
  const tier = () => (enabled() ? L.mountTier(owned) : 0);
  const nameOf = (m) => (m.id === '' ? getLangString('MOD_VOY_PAGE_LAND_ON_FOOT') : purchase(m.id)?.name ?? m.id);
  /** Land for the cut: Voyage's terrain says sea or not; without the table, the game's water flag. */
  const isLand = (hex) => { const rec = state.recordAt?.(hex); return rec !== undefined ? !shipModel.isSea(rec) : hex?.isWater !== true; };

  /** The tier whose GP cut applies: none while travel is timed (the cut gives way to speed). */
  const cutTier = () => (state.timed?.() === true ? 0 : tier());

  // ---- the price of a path on either map -------------------------------------------------------------------------
  // The Abyss's hexes cost Abyssal Pieces on the game map; Voyage spends the pieces on hand hex by hex in the order
  // travelled and charges each hex they don't cover at its GP price (its terrain record's `gp`), so a player new to the
  // Abyss with no pieces still travels (the user, 16 Dec 2026). Every price Voyage shows reads `state.travelPrice`.
  const apCurrency = () => { try { return game.currencies.getObjectByID(L.AP_ID); } catch { return undefined; } };
  const onAbyss = (hex) => { try { return state.mOf?.(hex) === 'abyss'; } catch { return false; } };
  /**
   * The path (game order, destination first) as pricePath reads it, and the costs it leaves to the game's own rule
   * (another currency or an item on a hex: none in the game's data today, kept as the game charges them).
   */
  const stepsOf = (path, apc) => {
    const steps = [];
    const other = [];
    for (let i = path.length - 2; i >= 0; i--) {
      const next = path[i];
      if (path[i + 1].canFastTravelTo(next)) { steps.push({ free: true }); continue; }
      const land = isLand(next);
      const abyss = onAbyss(next);
      let gp = 0;
      let ap = 0;
      for (const { currency, quantity } of next.travelCost?.currencies ?? []) {
        if (abyss && currency === apc) ap += quantity;
        else if (!abyss && currency === game.gp) gp += quantity;
        else other.push({ currency, quantity });
      }
      for (const { item, quantity } of next.travelCost?.items ?? []) other.push({ item, quantity });
      const step = abyss ? { ap, gp: state.recordAt?.(next)?.gp, land } : { gp, land };
      // The portage (the Abyss): a vessel hauled onto a road hex adds the haulers' fee to the hex (ship-model PORTAGE).
      let hauled;
      try { hauled = abyss ? state.ship?.portageKind?.(path, i) : undefined; } catch { hauled = undefined; }
      steps.push(hauled === undefined ? step : L.withPortageFee(step, shipModel.portageTerms(hauled)));
    }
    return { steps, other };
  };
  /** `{ gp, ap, topUp, steps, other }` for a game path; `ap` the pieces to spend (default: on hand). */
  const priceOf = (cart, path, { ap, markup } = {}) => {
    const apc = apCurrency();
    const { steps, other } = stepsOf(path, apc);
    const apHave = Number.isFinite(ap) || ap === Infinity ? ap : (apc?.amount ?? 0);
    // The skill tree's cut on travel on the Abyss (Into the Abyss).
    let abyssMult = 1;
    try { const e = state.tree?.effects?.(); if (e !== undefined) abyssMult = 1 - (e.abyssTravelCut ?? 0) / 100; } catch { abyssMult = 1; }
    return { ...L.pricePath(steps, { mult: cart.travelCostMultiplier, tier: cutTier(), apHave, markup, abyssMult }), other, apc };
  };
  ctx.patch(Cartography, 'getTravelCosts').replace(function (original, path) {
    let t = 0;
    let abyss = false;
    try { t = cutTier(); } catch (e) { log('mount tier failed open', e); }
    try { abyss = Array.isArray(path) && path.length > 1 && onAbyss(path[0]); } catch {}
    // The world map without a mount's cut: the game's own price.
    if (t === 0 && !abyss) return original(path);
    try {
      const p = priceOf(this, path);
      const costs = new Costs(this.game);
      if (p.gp > 0) costs.addCurrency(this.game.gp, p.gp);
      if (p.ap > 0 && p.apc !== undefined) costs.addCurrency(p.apc, p.ap);
      const mult = this.travelCostMultiplier;
      for (const o of p.other) {
        if (o.item !== undefined) costs.addItem(o.item, Math.max(Math.floor(o.quantity * mult), 1));
        else costs.addCurrency(o.currency, Math.floor(o.quantity * mult));
      }
      return costs;
    } catch (e) { log('travel price failed; game prices', e); return original(path); }
  });
  /**
   * What a path costs as the game will charge it (game order, destination first): `{ gp, ap, topUp, steps, m }`,
   * `topUp` the hexes paid in GP for want of Abyssal Pieces, `steps` each step's `{ gp, ap }` from the start, `m`
   * 'abyss' on the Abyss. Options: `ap` the pieces to spend (0 prices every hex in GP; default the pieces on hand),
   * `markup` each hex's price times this, rounded up. The world map's price is the game's (with the mount's cut).
   */
  state.travelPrice = (path, opts = {}) => {
    const none = { gp: 0, ap: 0, topUp: 0, steps: [], m: undefined };
    try {
      if (!Array.isArray(path) || path.length < 2) return none;
      const p = priceOf(game.cartography, path, opts);
      return { gp: p.gp, ap: p.ap, topUp: p.topUp, steps: p.steps, m: onAbyss(path[0]) ? 'abyss' : undefined };
    } catch (e) { log('travel price failed', e); return none; }
  };
  /** The Abyss's coin as the game has it (undefined without Into the Abyss): its icon, name and amount on hand. */
  state.apCurrency = apCurrency;

  // ---- the Crossroads Sign -------------------------------------------------------------------------------------------
  const placedId = () => { const r = skill()?.record; return typeof r?.sign === 'string' ? r.sign : ''; };
  const poiById = (id) => {
    if (id === '') return undefined;
    try {
      for (const map of game.cartography.worldMaps.allObjects) { const p = map.pointsOfInterest.getObjectByID(id); if (p !== undefined) return p; }
    } catch {}
    return undefined;
  };
  const hereHex = () => { try { return game.cartography.activeMap?.playerPosition; } catch { return undefined; } };
  const herePoi = () => { const p = hereHex()?.pointOfInterest; return p === undefined ? undefined : { id: p.id, buffs: p.activeStats?.hasStats === true, discovered: p.isDiscovered === true, poi: p }; };
  const action = () => L.signAction({ owned: enabled() && owned(L.SIGN.id), placed: placedId(), here: herePoi() });
  const posMult = () => { try { return game.cartography.hasCarthuluPet ? 2 : 1; } catch { return 1; } };
  const recompute = () => { try { game.cartography.computeProvidedStats(true); } catch (e) { log('sign stats failed', e); } };

  ctx.patch(Cartography, 'addProvidedStats').after(function () {
    try {
      const id = placedId();
      if (!L.signAdds(id, this.activeMap?.playerPosition?.pointOfInterest?.id)) return;
      const poi = poiById(id);
      if (poi === undefined || poi.activeStats?.hasStats !== true) return;
      this.providedStats.addStatObject(poi, poi.activeStats, 1, this.hasCarthuluPet ? 2 : 1);
    } catch (e) { log('sign buffs failed', e); }
  });

  const place = () => {
    if (action() !== 'place') return false;
    skill().record.sign = herePoi().id;
    log(`sign placed on ${skill().record.sign}`);
    recompute(); refreshMarker(); changed();
    return true;
  };
  const pickup = () => {
    if (action() !== 'pickup') return false;
    skill().record.sign = '';
    log('sign picked up');
    recompute(); refreshMarker(); changed();
    return true;
  };

  // A purchase of ours (land upgrade or sign) shows at once on the page and the panel, and a new mount reprices paths.
  ctx.patch(Shop, 'buyItemOnClick').after(function (_ret, p) {
    try { if (p?.namespace === 'voyage' && p.localID !== 'Wayfinder_Compass') changed(); } catch {}
  });

  // ---- the sign's marker -------------------------------------------------------------------------------------------
  let tex;
  let sprite;
  const refreshMarker = () => {
    try {
      if (typeof cartographyMap === 'undefined' || cartographyMap === null || tex === undefined) return;
      const layer = cartographyMap.markerLayer;
      const map = cartographyMap._lastDrawnMap ?? game.cartography?.activeMap;
      if (layer === undefined || map === undefined) return;
      const poi = poiById(placedId());
      if (sprite === undefined || sprite.destroyed) {
        sprite = new PIXI.Sprite(tex);
        sprite.anchor.set(0.5, 1);
        sprite.eventMode = 'none';
      }
      if (sprite.parent !== layer) layer.addChildAt(sprite, 0);
      // Only on the sign's own map: the drawn map's hex of the same coordinates is another place.
      const hexDisplay = poi === undefined || poi.hex?.map !== map ? undefined : cartographyMap.getHexDisplay(poi.hex);
      sprite.visible = hexDisplay !== undefined;
      if (!sprite.visible) return;
      // At the hex's upper left, clear of the player figure and of the game's discovered-POI star on the hex, which
      // the sign overlapped at the smallest zoom (.309, scan B-55).
      const scale = (HexCoords.SQRT3 * map.hexScale.y) / tex.orig.height / 2.2;
      sprite.scale.set(scale);
      sprite.x = hexDisplay.x - map.hexScale.x * 0.45;
      sprite.y = hexDisplay.y - map.hexScale.y * 0.2;
    } catch (e) { log('sign marker failed', e); }
  };
  ctx.patch(WorldMapDisplayElement, 'movePlayerMarker').after(() => refreshMarker());
  ctx.onInterfaceReady(async () => {
    try {
      const img = new Image();
      img.src = ctx.getResourceUrl('assets/marker_crossroads_sign.webp');
      await img.decode();
      tex = PIXI.Texture.from(img);
      refreshMarker();
    } catch (e) { log('sign marker not loaded', e); }
  });
  ctx.onCharacterLoaded(() => { recompute(); });

  const api = {
    // land
    tier, mount: () => L.mountAt(tier()), next: () => L.nextMount(tier()), nameOf,
    mediaOf: (m) => ctx.getResourceUrl(m.media), isLand,
    /** The GP factor for one hex now (the trader's floor reads it). */
    gpFactor: (hex) => L.gpFactor(cutTier(), isLand(hex)),
    /** The land speed now (phase 5a): the mount's, 1 on foot. */
    speed: () => L.mountAt(tier()).speed,
    levelOf: (m) => m.level,
    // sign
    signOwned: () => enabled() && owned(L.SIGN.id),
    signPoi: () => poiById(placedId()),
    signAction: action, place, pickup,
    signName: () => purchase(L.SIGN.id)?.name ?? 'Crossroads sign',
    signMedia: () => ctx.getResourceUrl('assets/crossroads_sign.webp'),
    /** The signed POI's buffs as the game writes them (coloured spans), or []. */
    signBuffSpans: () => { const p = poiById(placedId()); try { return p?.activeStats?.hasStats ? p.activeStats.describeAsSpans(1, posMult()) : []; } catch { return []; } },
    /** Opens the shop on the Voyage tab (the sign and the mounts are sold there). */
    openShop: () => {
      try {
        changePage(game.pages.getObjectByID('melvorD:Shop'), -1, undefined, false, false);
        const cat = game.shop.categories.getObjectByID('voyage:Voyage');
        if (cat !== undefined) shopMenu.showSingleTab(cat);
      } catch (e) { log('open shop failed', e); }
    },
    refreshMarker,
  };
  state.land = api;
  return api;
}
