// The vessels in the game (phase 3b; two vessels from build .150): the rules of ship-model.mjs applied
// to the map. They live in the Voyage skill's save record: `record.boat`, the small boat (dinghy or longboat), and
// `record.ship`, the big ship (the brig) or null. This module keeps them in step with the player. Inside this file
// `ship()` is the small boat, as it was before the brig; `big()` is the big ship.
//
// Pathing: WorldMap.getHexNeighboursAndCosts feeds the game's A* (computePath), which the travel button, the
// trader and the stranded check all use. Dropping the steps canStep refuses makes every path obey "off the ship,
// land only" without touching travel itself. With a big ship that memoryless rule can't say which vessel you are in,
// so computePath itself is replaced by ship-model.mjs routeSearch, whose path carries the vessel of each step
// (`path.voyageModes`, destination first like the path). The rules apply only while state.active() (table trusted,
// rules on). A move then calls afterMove, which moves the vessels along. The hex overview says why a hex has no path.

// Modal buttons: confirm green, cancel blue outline (the game's default cancel is red; grey means disabled).
const SWAL_CLASS = { popup: 'voyage-ui', confirmButton: 'btn btn-success m-1', cancelButton: 'btn btn-outline-info m-1' };

export function install(ctx, { state, model, shipModel, terrainMod, helpLayout, log }) {
  const { HULLS, BIG_SHIPS } = shipModel;
  const skill = () => state.voyageSkill?.();
  const record = () => { const s = skill(); return s === undefined || s.futureRaw !== undefined ? undefined : s.record; };
  /** The small boat, null when there is none, undefined when the skill is missing or its save is from a newer build. */
  const ship = () => record()?.boat;
  /** The big ship (the brig), null when there is none; undefined as above. */
  const big = () => record()?.ship;
  const vessel = (kind) => (kind === 'ship' ? big() : ship());
  const enabled = () => ship() !== undefined && state.active();
  const listeners = [];
  const t = (key, vars) => (vars === undefined ? getLangString(key) : templateLangString(key, vars));
  /** A hull named mid-sentence ("your dinghy"): its tier name, lower case in English. */
  const hullWord = (hull) => (hull === undefined ? t('MOD_VOY_SHIP_BOAT') : t(shipModel.tierNameKey(hull.tier)));
  // Careening (the flat mechanics) runs on the game's clock, as a tent going up does; its times read as the clock's.
  const now = () => { try { return state.gameNow?.() ?? state.clockNow?.() ?? Date.now(); } catch { return Date.now(); } };
  const duration = (ms) => state.clock?.duration?.(ms) ?? `${Math.ceil(ms / 60000)} min`;

  /** The map a game hex, record or vessel is on: undefined (the world map) or 'abyss'. */
  const mapOf = (x) => shipModel.mapOfHex(x);
  const mapPart = (m) => (m === 'abyss' ? { m: 'abyss' } : {});
  /**
   * Terrain record of a game hex; hexes outside the table count as land unless the game marks them water. A hex of the
   * Abyss outside its table keeps the map, so it never reads as its world-map twin.
   */
  const recOf = (hex) => state.recordAt(hex) ?? { q: hex.q, r: hex.r, ...mapPart(mapOf(hex)), t: hex.isWater ? 'water' : 'grasslands' };
  const player = () => state.position();
  /** One map's terrain (the world map's when there is no Abyss). */
  const terrainFor = (m) => (typeof state.terrain?.for === 'function' ? state.terrain.for(m) : state.terrain);
  /** The game's map object of a map: the world map or the Abyss. */
  const gameMapOf = (m) => { try { return m === 'abyss' ? state.abyss?.map : game.cartography.worldMaps.getObjectByID('melvorAoD:Melvor'); } catch { return undefined; } };
  /**
   * Map facts for the step rule (ship-model.mjs seaIndex): island tiers and the sailing distance to a coast each hull
   * may land on, one set per map (the world map's and the Abyss's), each rebuilt when its terrain is (every character
   * load, the winter ice). Undefined before a character is loaded. `m` the map; the one shown by default.
   */
  const geos = new Map();
  const geoNow = (m = state.mapM?.()) => {
    if (state.terrain === undefined) return undefined;
    const terrain = terrainFor(m);
    if (terrain === undefined) return undefined;
    // The winter ice (phase 5c) changes which hexes are sea: the distances to a coast are counted again.
    const ver = terrain.version ?? 0;
    const kept = geos.get(m);
    if (kept !== undefined && kept.for === terrain && kept.version === ver) return kept.geo;
    const geo = shipModel.seaIndex(terrain);
    geos.set(m, { geo, for: terrain, version: ver });
    return geo;
  };
  /** The geo of the map a game WorldMap object is. */
  const geoOfMap = (worldMap) => geoNow(mapOf({ map: worldMap }));
  /** The vessel you are in: 'ship' on the big ship's hex, 'boat' on the small boat's, undefined ashore. */
  const inVessel = () => {
    const p = player();
    if (p === undefined) return undefined;
    const rec = recOf(p);
    if (big() != null && shipModel.sameHex(rec, big())) return 'ship';
    const b = ship();
    if (b != null && b.aboard !== true && shipModel.sameHex(rec, b)) return 'boat';
    return undefined;
  };
  const aboard = () => inVessel() !== undefined;

  /** A vessel record on map `m`: `m: 'abyss'` on the Abyss, no `m` on the world map (as every save before the Abyss). */
  const onMap = (v, m) => {
    if (v == null) return v;
    if (m === 'abyss') return v.m === 'abyss' ? v : { ...v, m: 'abyss' };
    if (v.m === undefined) return v;
    const { m: _gone, ...rest } = v;
    return rest;
  };
  /**
   * Every change to a vessel goes through here: page, markers and the selected path follow. `kind` 'boat' (the small
   * boat, `record.boat`) or 'ship' (the big ship, `record.ship`). The boat aboard follows the big ship's hex.
   * The vessel keeps the map it is on: a vessel that stays on its hex keeps its own, one that moved is on the map
   * shown (every move is made there; the player and the vessels are always on one map), unless `opts.m` says which
   * (the portal, a save loaded on the other map).
   */
  const setVessel = (kind, next, why, opts = {}) => {
    const s = skill();
    if (s === undefined || s.futureRaw !== undefined) return;
    const prev = kind === 'ship' ? s.record.ship : s.record.boat;
    if (next != null) {
      const stays = prev != null && prev.q === next.q && prev.r === next.r;
      const m = Object.prototype.hasOwnProperty.call(opts, 'm') ? opts.m : stays ? mapOf(prev) : state.mapM?.();
      next = onMap(next, m);
    }
    if (kind === 'ship') {
      s.record.ship = next;
      const b = s.record.boat;
      if (b?.aboard === true) s.record.boat = next == null ? { ...b, aboard: false } : onMap({ ...b, q: next.q, r: next.r }, mapOf(next));
    } else s.record.boat = next;
    s.renderQueue.page = true;
    try { game.cartography.renderQueue.hexPath = true; } catch {}
    if (why) log(`${kind} ${why}:`, next);
    listeners.forEach((fn) => { try { fn(); } catch (e) { log('ship listener failed', e); } });
    state.onSettingsChange(); // the here panel and the page redraw
  };
  const setShip = (next, why) => setVessel('boat', next, why);

  // ---- pathing --------------------------------------------------------------------------------------------------
  /** True while routeSearch reads the game's neighbours: it applies the rules itself. */
  let rawNeighbours = false;
  ctx.patch(WorldMap, 'getHexNeighboursAndCosts').after(function (result, hex) {
    try {
      if (rawNeighbours || !Array.isArray(result) || !enabled()) return result;
      const from = recOf(hex);
      const s = ship();
      const g = geoOfMap(this);
      if (g === undefined) return result;
      // Fast travel between ports is sailing (3c): the hop needs the ship at this port's quay.
      return result.filter(([n]) => (isHop(hex, n) ? g.afloat?.(s) !== false && shipModel.canHop(from, recOf(n), s, dockOf(n), g) : shipModel.canStep(from, recOf(n), s, g)));
    } catch (e) { log('ship pathing failed; vanilla path', e); return result; }
  });

  /**
   * Two vessels (build .150): the route over (hex, vessel you are in). The game's own A* stays for everyone without a
   * big ship. The path is the game's (destination first) with `voyageModes` alongside.
   */
  ctx.patch(WorldMap, 'computePath').replace(function (original, start, goal) {
    // The planned place by the planner's chosen route, so the map draws and travels the way the plan shows.
    try {
      const planned = state.planner?.pathFor?.(this, start, goal);
      if (planned !== undefined) return planned;
    } catch (e) { log('planned route failed; the game\'s route', e); }
    let g;
    try {
      // The portage (the Abyss): the game's memoryless step rule can't tell a hauled vessel from a walk over the same
      // road, so a map with one takes the route search for the small boat too.
      if (enabled() && big() != null) g = geoOfMap(this);
      else if (enabled() && ship() != null) { const pg = geoOfMap(this); if (pg?.portage !== undefined) g = pg; }
    } catch (e) { log('ship route check failed open', e); }
    if (g === undefined) return original(start, goal);
    try {
      const costModifier = this.cartography.travelCostMultiplier;
      const scale = costModifier * this._lowestTravelCost;
      rawNeighbours = true;
      let found;
      try {
        found = shipModel.routeSearch({
          start, goal, key: (h) => `${h.q},${h.r}`, rec: recOf,
          neighbours: (h) => this.getHexNeighboursAndCosts(h, costModifier).map(([n, c]) => [n, c, isHop(h, n)]),
          heuristic: (h) => this._pathHeuristic(goal, h, scale),
          boat: ship(), ship: big(), geo: g, dockOf,
        });
      } finally { rawNeighbours = false; }
      if (found === undefined) return undefined;
      const path = [...found.path].reverse();
      path.voyageModes = [...found.modes].reverse();
      return path;
    } catch (e) { rawNeighbours = false; log('route search failed; vanilla path', e); return original(start, goal); }
  });

  /**
   * The route to the nearest of `goals` by another measure than the game's cost: `by` 'fast' (the voyage's own time,
   * wind, ground and storms) or 'hexes' (fewest steps, a hop one). Ties go to the cheaper way, and to the big ship over
   * the boat. { dest, path (destination first) } or undefined.
   */
  const searchRoute = (map, start, goals, by) => {
    if (!enabled() || goals.length === 0) return undefined;
    const g = geoOfMap(map);
    if (g === undefined) return undefined;
    const pricer = by === 'fast' ? state.clock?.routePricer?.() : undefined;
    if (by === 'fast' && pricer === undefined) return undefined;
    const costModifier = map.cartography.travelCostMultiplier;
    const nudge = (st, cost) => Math.min(cost, 1e6) * 1e-9 + (st.mode === 'boat' ? 1e-6 : 0);
    const stepCost = by === 'fast'
      ? (from, st, cost) => pricer.ms(from.node, st.node, st.hop === undefined ? { m: st.mode } : { m: st.mode, hop: st.hop }, from.g) + nudge(st, cost)
      : (from, st, cost) => 1 + nudge(st, cost);
    // A hop counts one hex whatever its length, so only the timed search has a distance floor.
    const heuristic = by === 'fast'
      ? (h) => { let d = Infinity; for (const x of goals) d = Math.min(d, terrainMod.hexDistance(h, x)); return d * pricer.floor; }
      : () => 0;
    rawNeighbours = true;
    let found;
    try {
      found = shipModel.routeSearch({
        start, goal: goals[0], goals, key: (h) => `${h.q},${h.r}`, rec: recOf,
        neighbours: (h) => map.getHexNeighboursAndCosts(h, costModifier).map(([n, c]) => [n, c, isHop(h, n)]),
        heuristic, stepCost, boat: ship(), ship: big(), geo: g, dockOf,
      });
    } finally { rawNeighbours = false; }
    if (found === undefined || found.path.length < 2) return undefined;
    const path = [...found.path].reverse();
    if (big() != null || g.portage !== undefined) path.voyageModes = [...found.modes].reverse();
    return { dest: path[0], path };
  };

  /** A fast-travel hop between two game hexes (the game's port network; getTravelCosts skips these). */
  /**
   * On a phone, how far down (screen px) the middle of the map's open part lies from the map's middle: the Here panel
   * covers the top (its top-anchored form, src/here-panel.mjs), the screen's edge may cut the bottom. Else 0.
   */
  const shownMiddle = () => {
    try {
      if (window.matchMedia?.('(max-width: 767.98px)').matches !== true) return 0;
      const mapEl = cartographyMap?.bottomLeftOverlay?.parentElement;
      if (mapEl == null) return 0;
      const m = mapEl.getBoundingClientRect();
      // Only a panel across the map counts: the Here panel at its top, a route editor docked at its foot.
      // One kept but not shown (the Here panel while a route is edited: visibility hidden) covers nothing.
      const across = (el) => {
        const p = el?.getBoundingClientRect();
        return p !== undefined && p.height > 0 && p.width >= m.width / 2 && window.getComputedStyle?.(el)?.visibility !== 'hidden' ? p : undefined;
      };
      const here = across(document.querySelector('#voyage-here.voyage-here-top'));
      const dock = across(document.getElementById('voyage-route'));
      if (here === undefined && dock === undefined) return 0;
      const top = here === undefined ? m.top : Math.max(m.top, Math.min(here.bottom, m.bottom));
      const bottom = Math.min(m.bottom, window.innerHeight, dock?.top ?? Infinity);
      return bottom - top < 80 ? 0 : (top + bottom) / 2 - (m.top + m.bottom) / 2;
    } catch { return 0; }
  };
  /**
   * Runs `fn` once the map page has drawn the active map at its size. The first time after a load the game sets the
   * map up asynchronously (spritesheets, then the viewport size) and centres it on the player; the camera moved before
   * that is put back, or left at NaN, a black map (seen on build .111). Gives up after about 5 s and runs `fn` anyway.
   */
  const whenMapReady = (fn, tries = 50) => {
    let ready = false;
    try {
      const vp = cartographyMap.viewport;
      ready = cartographyMap._initialized === true && cartographyMap.lastDrawnMap === game.cartography?.activeMap
        && vp?.screenWidth > 0 && vp?.screenHeight > 0;
    } catch {}
    if (ready || tries <= 0) fn(); else setTimeout(() => whenMapReady(fn, tries - 1), 100);
  };
  const isHop = (prev, next) => { try { return prev.canFastTravelTo(next) === true; } catch { return false; } };
  /**
   * True when the player has fully surveyed the hex. Travel only paths through such hexes (the game's
   * getHexNeighboursAndCosts), so a boat put anywhere else could not be reached (user report, build .55).
   */
  const charted = (rec) => {
    try { return gameMapOf(mapOf(rec))?.getHex(new HexCoords(rec.q, rec.r))?.isFullySurveyed === true; } catch { return false; }
  };
  /**
   * Where the ship docks at a port reached by a hop: the port hex itself for a port on the water, else a sea hex next
   * to it (open water first), a surveyed one when there is any (otherwise surveying it is the way back aboard), or
   * undefined.
   */
  const dockOf = (hex) => {
    if (state.terrain === undefined) return undefined;
    const rec = recOf(hex);
    const around = terrainFor(mapOf(rec)).neighbours(rec.q, rec.r);
    return shipModel.dockSpot(rec, around.filter(charted)) ?? shipModel.dockSpot(rec, around);
  };
  /**
   * The rules off (1.8.1, a player's report: fast travel to Snow Covered Pier in Winter and the galleon "goes
   * disappear"): a vessel at the quay of the last hop's start that could not follow, the port reached having no water
   * to tie up at (the winter ice, mostly), is named with where it waits, so it is not lost. `recs` run start to end.
   */
  const tellLeftBehind = (recs, after) => {
    const j = recs.findLastIndex((r) => r.hop === true);
    if (j < 1) return;
    const to = recs[j];
    const from = recs[j - 1];
    if (dockOf(to.hex) !== undefined) return;
    const v = [after.ship, after.boat].find((x) => x != null && x.aboard !== true && shipModel.hexDist(from, x) <= 1);
    if (v === undefined) return;
    const frozen = shipModel.frozenQuay(to, state.terrain?.neighbours(to.q, to.r) ?? []);
    const port = to.hex?.pointOfInterest?.name ?? '';
    const at = from.hex?.pointOfInterest?.name ?? whereIs(v);
    notifyPlayer(skill(), t(frozen ? 'MOD_VOY_SHIP_HOP_ICED' : 'MOD_VOY_SHIP_HOP_NO_QUAY', { hull: hullWord(HULLS[v.hull]), port, from: at }), 'info');
  };
  /** Sea steps from `rec` to a coast the hull `v` (the small boat by default) may land on (any coast with none); 0 on land. */
  const homeOf = (rec, v = ship()) => {
    const g = geoNow(mapOf(rec));
    if (g === undefined) return shipModel.isSea(rec) ? (rec.shore ?? 1) : 0;
    return g.home(rec, v == null ? 0 : shipModel.tierOf(v));
  };

  /**
   * The steps of a move in walking order (start to destination), for the XP of model.xpForSteps and the stores of
   * stores-model.mjs planMove: { water, sea, cls, fastTravel, hop, free, homeward, deep }. `hop` is a fast-travel hop's
   * straight-line length while the ship rules make it sailing; with the rules off a hop stays vanilla (free). `free`
   * also marks the homeward rule's moves. `homeward`: a sea step closer to a coast. `deep`: 3+ hexes from land (hull
   * wear, 3d). `vessel` ('boat' or 'ship', build .150): what a sea step or hop is sailed in, from the path's
   * `voyageModes` (the small boat for a path without them); its reach, wear and condition apply. `adrift` (5b part
   * two): a sea step out of a hex where Adrift applies, so the hunger floor does not (stores-model planMove).
   * `portage` (the Abyss): a land step in a vessel onto a road hex, hauled; it carries its `vessel` and is no sea step.
   */
  const stepsOf = (path) => {
    const modes = path.voyageModes;
    const g = geoNow(path.length > 0 ? mapOf(path[0]) : undefined);
    const sailing = enabled();
    const adriftOn = state.adrift?.applies?.() === true;
    const steps = [];
    for (let i = path.length - 2; i >= 0; i--) {
      const next = path[i];
      const prev = path[i + 1];
      const rec = recOf(next);
      const m = modes?.[i];
      const kind = m === undefined ? 'boat' : (m.hop ?? (m.m === 'ship' ? 'ship' : 'boat'));
      const v = vessel(kind);
      const fastTravel = isHop(prev, next);
      const sea = shipModel.isSea(rec);
      const hop = fastTravel && sailing ? terrainMod.hexDistance(prev, next) : 0;
      const free = (fastTravel && hop === 0) || shipModel.isFreeStep(rec, v, g);
      const homeward = sea && homeOf(rec, v) < homeOf(recOf(prev), v);
      const deep = sea && (Number.isInteger(rec.shore) ? rec.shore : 1) >= shipModel.DEEP_SHORE;
      // The portage (the Abyss): a step in a vessel onto a road hex hauls it (its own time and fee, ship-model PORTAGE).
      const portage = !sea && m !== undefined && m.hop === undefined && (m.m === 'boat' || m.m === 'ship') && g?.portage !== undefined && shipModel.onRoad(rec, g.portage);
      // Where Adrift applies (5b part two) the sea's hunger floor is gone: a step out of a hex more than one from the coast.
      const adrift = sea && adriftOn && homeOf(recOf(prev), v) > 1;
      // The weather on the hex entered (phase 5c, weather.mjs): its band's fuel, rations and time, Lemon's sea rations.
      const wx = state.weather?.stepWeather?.(rec);
      // A storm on the sea hex entered (phase 5c-3): its wear factor (stores-model wearOf). A timed voyage's step brings
      // its own (`voyageStorm`, voyage-clock.mjs): the storm its schedule met, wherever that one is by now.
      const storm = sea && !fastTravel ? ('voyageStorm' in path ? path.voyageStorm : state.weather?.stepStorm?.(rec)) : undefined;
      // Pilotage (4.36): from level 60 a hex of a sea or land you know well takes less time (0.9 at 99); not a hop.
      const pilot = fastTravel ? 1 : state.pilotage?.speedAt?.(next) ?? 1;
      // The vessel's terms (round 7: fittings and crew duties) on a sailed step: rations, the stove, rowing, wind, time.
      let fx;
      if (sea || hop > 0) {
        try { fx = state.fittings?.stepFx?.(kind, state.weather?.windGap?.({ dq: next.q - prev.q, dr: next.r - prev.r, vessel: kind }, state.gameNow?.() ?? Date.now())); } catch { fx = undefined; }
      }
      // A sea step's axial offset (phase 5c-2): its heading meets the wind (weather-model headingOf); the hex entered
      // (5c-3): the schedule asks whether a storm is on it when you get there.
      steps.push({ water: sea, sea, cls: rec.t, fastTravel, hop, free, homeward, deep, ...(adrift ? { adrift } : {}), ...(portage ? { portage, vessel: kind } : {}), ...(sea || hop > 0 ? { vessel: kind, dq: next.q - prev.q, dr: next.r - prev.r, q: next.q, r: next.r } : {}), ...(wx !== undefined ? { wx } : {}), ...(storm !== undefined ? { storm } : {}), ...(pilot < 1 ? { pilot } : {}), ...(fx !== undefined ? { fx } : {}) });
    }
    return steps;
  };

  /**
   * Where a route's own modes leave the vessels, { boat, ship }: with two vessels (build .150), or on a map with a
   * portage (a hauled step moves the vessel over land, which only the modes tell). Undefined for any other move.
   */
  const byModes = (path) => {
    if (!Array.isArray(path.voyageModes) || (big() == null && (path.length === 0 || geoNow(mapOf(path[0]))?.portage === undefined))) return undefined;
    const recs = path.map((hex) => ({ ...recOf(hex), hex })).reverse();
    const modes = shipModel.modesStartFirst(path.length, path.voyageModes);
    return shipModel.vesselsAfterRoute(recs, modes, ship(), big(), (rec) => dockOf(rec.hex));
  };
  /** The one vessel a move takes and where it ends: { kind, was, next }, or undefined when none sails. */
  const byHops = (path) => {
    // One vessel moves: the big ship when the move starts on it, else the small boat (the trader's roads, rules off).
    const startRec = recOf(path[path.length - 1]);
    const kind = big() != null && shipModel.sameHex(startRec, big()) ? 'ship' : 'boat';
    const s = vessel(kind);
    if (s == null || (kind === 'boat' && s.aboard === true)) return undefined;
    // Walking order; a record reached by a sailed fast-travel hop carries hop: true (the ship goes with you).
    const recs = path.map((hex, i) => ({ ...recOf(hex), hop: enabled() && i < path.length - 1 && isHop(path[i + 1], hex), hex })).reverse();
    const next = shipModel.shipAfterHops(recs, s, (rec) => dockOf(rec.hex));
    return { kind, was: s, next: next !== s && shipModel.sameHex(next, s) ? s : next };
  };
  /** Where a trip along `path` with the ship rules on would leave the vessels, nothing moved: { boat, ship }. */
  const vesselsAfter = (path) => {
    const both = byModes(path);
    if (both !== undefined) return both;
    const one = byHops(path);
    return { boat: ship(), ship: big(), ...(one === undefined ? {} : { [one.kind]: one.next }) };
  };
  /**
   * After a move along `path` (the game's order: destination first). The ship follows a sea crossing it was boarded
   * for. Standing on the sea away from it (a move with the rules off) brings it over: on the sea you are aboard.
   */
  const afterMove = (path) => {
    const after = byModes(path);
    if (after !== undefined) {
      if (after.ship !== big()) setVessel('ship', after.ship, 'moved');
      if (after.boat !== ship()) setVessel('boat', after.boat, 'moved');
      snapToPlayer();
      return;
    }
    // The rules off (1.8.1): a hop is the game's, free, and the vessels waiting at the quay go with you, so the hold
    // is at the port you reach (a player's report: at Snow Covered Pier the board found none until a step into the sea).
    if (!enabled() && ship() !== undefined) {
      const recs = path.map((hex, i) => ({ ...recOf(hex), hop: i < path.length - 1 && isHop(path[i + 1], hex), hex })).reverse();
      if (recs.some((r) => r.hop)) {
        const b0 = ship();
        const s0 = big() ?? null;
        const after = shipModel.vesselsAfterLooseMove(recs, b0, s0, (rec) => dockOf(rec.hex));
        // The boat first: the big ship's move then carries a boat aboard to its hex (setVessel).
        if (after.boat !== b0) setVessel('boat', after.boat, 'went with the hop');
        if (after.ship !== s0) setVessel('ship', after.ship, 'went with the hop');
        try { tellLeftBehind(recs, after); } catch (e) { log('left-behind notice failed', e); }
        snapToPlayer();
        return;
      }
    }
    const one = byHops(path);
    if (one !== undefined && one.next !== one.was) setVessel(one.kind, one.next, 'moved');
    snapToPlayer();
  };

  // ---- building -------------------------------------------------------------------------------------------------
  /** Costs of a { gp, items } spec (the dinghy, an upgrade); items the game doesn't know are left out. */
  const costsOf = (spec) => {
    const costs = new Costs(game);
    costs.addCurrency(game.gp, spec.gp);
    for (const { id, quantity } of spec.items) {
      const item = game.items.getObjectByID(id);
      if (item !== undefined) costs.addItem(item, quantity);
    }
    return costs;
  };
  /** Fishing can be had: not Adventure before Fishing is bought (the Old Hat is Fishing junk). */
  const canFish = () => { try { return game.fishing?.isUnlocked !== false; } catch { return true; } };
  const buildCosts = () => costsOf(shipModel.dinghyBuild(canFish()));
  const launchSpot = () => {
    const p = player();
    if (p === undefined || state.terrain === undefined) return undefined;
    const rec = recOf(p);
    // Only water the player has surveyed: a boat launched into fog can't be reached (and building it would reveal
    // that the fog hides water).
    return shipModel.launchSpot(rec, terrainFor(mapOf(rec)).neighbours(rec.q, rec.r).filter(charted));
  };
  /** Why the dinghy can't be built right now, or undefined. */
  const buildBlocker = () => {
    if (ship() !== null) return t('MOD_VOY_SHIP_BLOCK_HAS_SHIP');
    if (!state.active()) return t(game.tutorial?.complete === false ? 'MOD_VOY_PAGE_TUTORIAL' : 'MOD_VOY_SHIP_BLOCK_RULES_OFF'); // the tutorial, not a setting (.308, C-01)
    if (launchSpot() === undefined) return t('MOD_VOY_SHIP_BLOCK_NOT_COAST');
    if (!buildCosts().checkIfOwned()) return t('MOD_VOY_SHIP_BLOCK_NO_MATERIALS');
    return undefined;
  };
  const build = () => {
    const why = buildBlocker();
    if (why !== undefined) { notifyPlayer(skill(), why, 'danger'); return false; }
    const spot = launchSpot();
    const costs = buildCosts();
    costs.consumeCosts();
    setShip({ hull: 'dinghy', q: spot.q, r: spot.r, cond: 100, hold: [], aboard: false }, 'built');
    state.journal?.learn('dinghy');
    try { game.notifications.createSuccessNotification('voyage:ship', t('MOD_VOY_SHIP_BUILT'), ctx.getResourceUrl(HULLS.dinghy.media)); } catch {}
    return true;
  };

  // ---- upgrades (phase 4) ------------------------------------------------
  /** On or next to a port: the stores' rule, as for Navigator's Charts. */
  const atPort = () => { try { return state.stores?.loadingHere?.()?.place === 'port'; } catch { return false; } };
  /**
   * { id, hull, upgrade, blocker } for the upgrade open to a vessel's hull, or undefined (no vessel, or its last hull).
   * `kind` 'boat' (dinghy to longboat) or 'ship' (brig to galleon, build .152). Either is built at a port with the old
   * hull at the quay (on your hex or next to it).
   */
  const upgradeInfo = (kind = 'boat') => {
    const s = vessel(kind);
    const up = s == null ? undefined : shipModel.upgradeFor(s);
    if (up === undefined) return undefined;
    // The clipper is Throne of the Herald's (its level is past 99, its goods the expansion's): no upgrade without it.
    if (shipModel.TOTH_HULLS.includes(up[0]) && state.toth?.() !== true) return undefined;
    const [id, base] = up;
    // Kit's yard note (the storyline's Act I): GP off the longboat, once.
    const yard = kind === 'boat' ? Math.min(base.gp, state.story?.yardOff?.(id) ?? 0) : 0;
    const u = yard > 0 ? { ...base, gp: base.gp - yard } : base;
    const p = player();
    const word = hullWord(HULLS[s.hull]);
    let blocker;
    let why;
    if (!state.active()) blocker = t(game.tutorial?.complete === false ? 'MOD_VOY_PAGE_TUTORIAL' : 'MOD_VOY_SHIP_BLOCK_RULES_OFF');
    else {
      why = shipModel.upgradeBlocker(s, u, { level: skill()?.level ?? 1, atPort: atPort(), playerRec: p === undefined ? undefined : recOf(p), owned: costsOf(u).checkIfOwned() });
      if (why === 'level') blocker = t('MOD_VOY_UPGRADE_BLOCK_LEVEL', { level: `${u.level}` });
      else if (why === 'port') blocker = t('MOD_VOY_UPGRADE_BLOCK_PORT', { hull: word });
      else if (why === 'quay') blocker = t('MOD_VOY_UPGRADE_BLOCK_QUAY', { hull: word });
      else if (why === 'cost') blocker = t('MOD_VOY_UPGRADE_BLOCK_COST');
    }
    return { id, hull: HULLS[id], upgrade: u, blocker, why, kind, yard };
  };
  const upgrade = (kind = 'boat') => {
    const info = upgradeInfo(kind);
    if (info === undefined) return false;
    if (info.blocker !== undefined) { notifyPlayer(skill(), info.blocker, 'danger'); return false; }
    costsOf(info.upgrade).consumeCosts();
    if (info.yard > 0) state.story?.useYard?.();
    // The new hull takes the old one's place, hold and all; a boat aboard the big ship stays aboard (setVessel).
    // A careen of the old hull ends with it: the new one leaves the yard sound.
    const { careen: _old, ...old } = vessel(kind);
    setVessel(kind, { ...old, hull: info.id, cond: 100 }, `upgraded to ${info.id}`);
    // The new hull's guide page (build .174): the longboat's or the galleon's, the first time it is yours.
    state.journal?.learn(info.id);
    try { game.notifications.createSuccessNotification('voyage:ship', t('MOD_VOY_SHIP_UPGRADED', { hull: hullWord(info.hull) }), ctx.getResourceUrl(info.hull.media)); } catch {}
    return true;
  };

  // ---- the big ship (build .150) ----------------------------------------------
  /** The port you stand on or next to (a game hex), or undefined. */
  const portHex = () => {
    const p = player();
    if (p === undefined || state.terrain === undefined) return undefined;
    const rec = recOf(p);
    if (shipModel.isPort(rec)) return p;
    const n = terrainFor(mapOf(rec)).neighbours(rec.q, rec.r).find((x) => shipModel.isPort(x));
    try { return n === undefined ? undefined : game.cartography.activeMap?.getHex(new HexCoords(n.q, n.r)); } catch { return undefined; }
  };
  /** { id, hull, spec, quay, blocker } for buying the brig, or undefined once you have a big ship. */
  const buyInfo = () => {
    if (big() === undefined || big() !== null) return undefined;
    const id = 'brig';
    const spec = BIG_SHIPS[id];
    const port = portHex();
    const quay = port === undefined ? undefined : dockOf(port);
    let blocker;
    let why;
    if (!state.active()) blocker = t(game.tutorial?.complete === false ? 'MOD_VOY_PAGE_TUTORIAL' : 'MOD_VOY_SHIP_BLOCK_RULES_OFF');
    else {
      why = shipModel.buyBlocker(spec, { ship: big(), level: skill()?.level ?? 1, atPort: atPort() && port !== undefined, quay, owned: costsOf(spec).checkIfOwned() });
      if (why === 'level') blocker = t('MOD_VOY_UPGRADE_BLOCK_LEVEL', { level: `${spec.level}` });
      else if (why === 'port') blocker = t('MOD_VOY_BRIG_BLOCK_PORT');
      else if (why === 'quay') blocker = t('MOD_VOY_BRIG_BLOCK_QUAY');
      else if (why === 'cost') blocker = t('MOD_VOY_UPGRADE_BLOCK_COST');
    }
    return { id, hull: HULLS[id], spec, quay, blocker, why };
  };
  const buy = () => {
    const info = buyInfo();
    if (info === undefined) return false;
    if (info.blocker !== undefined) { notifyPlayer(skill(), info.blocker, 'danger'); return false; }
    costsOf(info.spec).consumeCosts();
    setVessel('ship', { hull: info.id, q: info.quay.q, r: info.quay.r, cond: 100, hold: [] }, 'bought');
    state.journal?.learn('brig');
    // A boat lying on the brig's new quay is hoisted aboard: two vessels never share a hex otherwise.
    const b = ship();
    if (b != null && b.aboard !== true && shipModel.sameHex(b, info.quay)) setVessel('boat', { ...b, aboard: true }, 'hoisted aboard');
    try { game.notifications.createSuccessNotification('voyage:ship', t('MOD_VOY_BRIG_BOUGHT'), ctx.getResourceUrl(info.hull.media)); } catch {}
    return true;
  };

  // ---- hull condition and repairs (phase 3d) -----------------------------------------------------
  const cond = (kind = 'boat') => shipModel.condOf(vessel(kind));
  /** After a move the stores planned: each hull keeps what the voyage left of it. `kind` 'boat' or 'ship'. */
  const setCond = (value, kind = 'boat') => {
    const s = vessel(kind);
    if (s == null || !Number.isFinite(value)) return;
    // The condition is whole points; wear of a part of one (a storm's, with the skill tree's Course) waits in `worn`
    // until it makes a whole one, so hex by hex takes what the whole way was said to.
    const { worn = 0, ...rest } = s;
    const exact = value - (value < shipModel.condOf(s) ? worn : 0);
    const next = Math.min(100, Math.max(0, value < shipModel.condOf(s) ? Math.ceil(exact - 1e-6) : Math.round(exact)));
    const left = value < shipModel.condOf(s) ? Math.round(Math.max(0, next - exact) * 1000) / 1000 : 0;
    if (next !== shipModel.condOf(s) || left !== worn) setVessel(kind, { ...rest, cond: next, ...(left > 0 && left < 1 ? { worn: left } : {}) });
  };
  /** Every log in the bank, cheapest first (by the Firemaking level it needs): timber for repairs. */
  const logStacks = () => {
    const out = [];
    try {
      [...game.firemaking.actions.allObjects].sort((a, b) => a.level - b.level).forEach((a) => {
        const qty = a.log === undefined ? 0 : game.bank.getQty(a.log);
        if (qty > 0) out.push({ item: a.log, qty });
      });
    } catch (e) { log('log stacks failed', e); }
    return out;
  };
  const pitchItem = () => { try { return game.items.getObjectByID('voyage:Pitch'); } catch { return undefined; } };
  /**
   * Where a vessel may be worked on (mended or fitted): '' here, else why not: 'port' (the big ship, away from a port
   * or from you), 'deck' (the small boat on the big ship's deck while you are not aboard her), 'beach' (the small boat
   * not beached beside you).
   */
  const workPlace = (kind = 'boat') => {
    const s = vessel(kind);
    if (s == null) return 'port';
    const p = player();
    // The vessel's own hex, read on its own map.
    const at = recOf({ q: s.q, r: s.r, ...mapPart(mapOf(s)), isWater: true });
    if (kind === 'ship') return p !== undefined && shipModel.canRepair(recOf(p), s, at, atPort() && shipModel.hexDist(recOf(p), s) <= 1) ? '' : 'port';
    if (s.aboard === true) return inVessel() === 'ship' ? '' : 'deck';
    return p !== undefined && shipModel.canRepair(recOf(p), s, at) ? '' : 'beach';
  };
  // ---- the carpenter's locker's patch (round 7) ----------------------------------------------------------------
  /** You are in the big ship, it carries a locker and is below the patch's 50%. */
  const patchable = (kind, c) => {
    if (kind !== 'ship' || inVessel() !== 'ship') return false;
    const L = state.fittingsModel?.LOCKER;
    return L !== undefined && c < L.upTo && (state.fittings?.fitOf?.('ship') ?? []).includes('locker');
  };
  /** A seasoned Bosun with the locker patches under way: the patch holds the ship at no stop. */
  const patchUnderWay = () => { try { return state.fittings?.effects?.('ship')?.patchUnderWay === true; } catch { return false; } };
  // The skill tree's quicker repairs (Into the Abyss) shorten every careen and patch.
  const repairX = () => { try { const e = state.tree?.effects?.(); return e === undefined ? 1 : state.tree.T.repairFactor(e); } catch { return 1; } };
  const patchOpt = (patch) => {
    const k = repairX();
    if (patch) return { x: (state.fittingsModel?.LOCKER?.timeX ?? 2) * k, patch: true };
    return k === 1 ? {} : { x: k };
  };
  /** A repair plan held to the patch's `to`. */
  const patchCap = (plan, c, to) => {
    const step = shipModel.REPAIR.step;
    const want = Math.max(0, Math.ceil((to - c) / step));
    const steps = Math.min(plan.steps, want);
    return { steps, want, to: Math.min(to, c + steps * step), logs: steps * shipModel.REPAIR.logs, pitch: steps * shipModel.REPAIR.pitch, full: { logs: want * shipModel.REPAIR.logs, pitch: want * shipModel.REPAIR.pitch } };
  };
  /** The vessel's careen holds it: every careen does, a patch not with a seasoned Bosun aboard. */
  const careenHolds = (v) => v?.careen != null && !(v.careen.patch === true && patchUnderWay());
  /** { cond, plan, logs, pitch, blocker, patch }: what a repair here would do, and why it can't when it can't. */
  const repairInfo = (kind = 'boat') => {
    const s = vessel(kind);
    if (s == null) return undefined;
    const logs = logStacks().reduce((n, x) => n + x.qty, 0);
    const item = pitchItem();
    const pitch = item === undefined ? 0 : game.bank.getQty(item);
    const c = shipModel.condOf(s);
    let plan = shipModel.repairPlan(c, logs, pitch);
    let blocker;
    const where = s.careen != null || c >= 100 ? '' : workPlace(kind);
    // The carpenter's locker (round 7): in the big ship away from a port, below 50%, an emergency patch to 50% only.
    const patch = where === 'port' && patchable(kind, c);
    if (patch) plan = patchCap(plan, c, state.fittingsModel.patchPlan(c, shipModel.REPAIR.step).to);
    if (s.careen != null) blocker = t('MOD_VOY_HULL_CAREENING', { left: duration(shipModel.careenLeft(s, now())) });
    else if (c >= 100) blocker = t('MOD_VOY_HULL_BLOCK_SOUND');
    else if (patch && state.clock?.running?.() === true && !patchUnderWay()) blocker = t('MOD_VOY_HULL_BLOCK_PATCH_STOP');
    else if (where === 'port' && !patch) blocker = t('MOD_VOY_HULL_BLOCK_PORT', { hull: hullWord(HULLS[s.hull]) });
    // A boat on the big ship's deck is mended there while you are aboard the big ship.
    else if (where === 'deck') blocker = t('MOD_VOY_HULL_BLOCK_DECK', { hull: hullWord(HULLS[s.hull]), ship: hullWord(HULLS[big()?.hull]) });
    else if (where === 'beach') blocker = t('MOD_VOY_HULL_BLOCK_BEACH', { hull: hullWord(HULLS[s.hull]) });
    else if (plan.steps === 0) blocker = t('MOD_VOY_HULL_BLOCK_MATERIALS', { logs: `${shipModel.REPAIR.logs}`, pitch: `${shipModel.REPAIR.pitch}`, step: `${shipModel.REPAIR.step}` });
    return { cond: c, plan, logs, pitch, blocker, patch, careen: s.careen, left: shipModel.careenLeft(s, now()), ms: shipModel.careenOf(c, plan.to, 0, patchOpt(patch)).until };
  };
  /** Repairing is careening (the flat mechanics): the materials go now, the hull mends over time, the vessel hauled out. */
  const repair = (kind = 'boat') => {
    const info = repairInfo(kind);
    if (info === undefined) return false;
    if (info.blocker !== undefined) { notifyPlayer(skill(), info.blocker, 'danger'); return false; }
    let logs = info.plan.logs;
    for (const { item, qty } of logStacks()) {
      if (logs <= 0) break;
      const n = Math.min(qty, logs);
      game.bank.removeItemQuantity(item, n, true);
      logs -= n;
    }
    game.bank.removeItemQuantity(pitchItem(), info.plan.pitch, true);
    const careen = shipModel.careenOf(info.cond, info.plan.to, now(), patchOpt(info.patch));
    setVessel(kind, { ...vessel(kind), careen }, `${info.patch ? 'patching' : 'careening'} to ${info.plan.to}%`);
    try { game.notifications.createInfoNotification('voyage:hull', t(info.patch ? 'MOD_VOY_HULL_PATCH_BEGUN' : 'MOD_VOY_HULL_CAREEN_BEGUN', { hull: hullWord(HULLS[vessel(kind).hull]), cond: `${info.plan.to}`, time: duration(careen.until - careen.at) }), ctx.getResourceUrl('assets/hull_condition.webp')); } catch {}
    return true;
  };
  /** Ends a careen: done (its time is up) or stopped early, the whole steps done kept. */
  const endCareen = (kind, stopped) => {
    const s = vessel(kind);
    if (s?.careen == null) return false;
    const { careen, ...rest } = s;
    // What the work gained, on the hull as it is now: a patch at sea doesn't undo the wear taken while it ran.
    const to = Math.min(100, shipModel.condOf(s) + Math.max(0, shipModel.careenDone(s.careen, now()) - s.careen.from));
    setVessel(kind, { ...rest, cond: to }, `careen ${stopped ? 'stopped' : 'done'} at ${to}%`);
    const key = stopped ? 'MOD_VOY_HULL_CAREEN_STOPPED' : 'MOD_VOY_HULL_REPAIRED';
    const text = t(key, { cond: `${to}`, hull: hullWord(HULLS[s.hull]) });
    try { game.notifications.createSuccessNotification('voyage:hull', text, ctx.getResourceUrl('assets/hull_condition.webp')); } catch {}
    return true;
  };
  const stopCareen = (kind = 'boat') => endCareen(kind, true);
  let careenTicks = 0;
  /** Every passive tick (online and offline), once a second: a careen whose time is up is done. */
  const careenTick = () => {
    careenTicks += 1;
    if (careenTicks < 20) return;
    careenTicks = 0;
    for (const kind of ['boat', 'ship']) { const s = vessel(kind); if (s?.careen != null && shipModel.careenLeft(s, now()) <= 0) endCareen(kind, false); }
  };
  /** The first sailed step of a move in a vessel hauled out to careen: { vessel, left }, or undefined. */
  const careenRefusal = (steps) => {
    for (const st of steps ?? []) {
      // A haul over the portage moves the vessel too.
      const sailed = st?.fastTravel === true || st?.sea === true || st?.portage === true || shipModel.SEA_CLASSES.includes(st?.cls);
      if (!sailed) continue;
      const kind = st.vessel ?? 'boat';
      const s = vessel(kind);
      if (careenHolds(s)) return { vessel: kind, left: shipModel.careenLeft(s, now()), patch: s.careen.patch === true };
      // A fitting being changed holds its vessel at the quay the same way (round 7).
      const fitting = state.fittings?.swapLeft?.(kind);
      if (fitting > 0) return { vessel: kind, left: fitting, fitting: true };
      // The boat aboard the big ship sails only with it.
      if (kind === 'boat' && s?.aboard === true && careenHolds(vessel('ship'))) return { vessel: 'ship', left: shipModel.careenLeft(vessel('ship'), now()), patch: vessel('ship').careen.patch === true };
      if (kind === 'boat' && s?.aboard === true && state.fittings?.swapLeft?.('ship') > 0) return { vessel: 'ship', left: state.fittings.swapLeft('ship'), fitting: true };
    }
    return undefined;
  };
  // The refusal and, for a careen or a patch, how to sail anyway: two parts, so the route planner can put the hint on
  // its own line (the user, 7 Dec 2026); a toast reads them as one text.
  const careenWhyParts = (r) => [
    t(r.fitting ? 'MOD_VOY_FIT_REFUSED' : r.patch ? 'MOD_VOY_HULL_PATCH_REFUSED' : 'MOD_VOY_HULL_CAREEN_REFUSED', { hull: hullWord(HULLS[vessel(r.vessel)?.hull]), left: duration(r.left) }),
    t(r.fitting ? 'MOD_VOY_FIT_STOP_HINT' : r.patch ? 'MOD_VOY_HULL_PATCH_STOP_HINT' : 'MOD_VOY_HULL_CAREEN_STOP_HINT'),
  ];
  const careenWhy = (r) => careenWhyParts(r).filter((x) => x !== '').reduce((a, b) => (/[。！？]$/.test(a) ? `${a}${b}` : `${a} ${b}`));
  const refuseCareen = (r) => notifyPlayer(skill(), careenWhy(r), 'danger');

  // ---- existing characters ----------------------------------------------------------------------
  /** The notice, in the help-popup layout: what happened, then how ships work, then any warning. */
  const notice = (sections) => {
    try {
      SwalLocale.fire({
        didRender: state.popupDidRender,
        title: t('MOD_VOY_SHIP_NOTICE_TITLE'),
        imageUrl: ctx.getResourceUrl(HULLS.dinghy.media), ...helpLayout.MSG_IMAGE, // the picture on top (.310, scan C-07)
        width: helpLayout.HELP_WIDTH,
        html: helpLayout.helpHtml(sections, { notice: true }),
        confirmButtonText: t('MOD_VOY_BUTTON_GOT_IT'),
        customClass: typeof createSwalCustomClass === 'function' ? createSwalCustomClass(SWAL_CLASS) : SWAL_CLASS,
      });
    } catch (e) { log('ship notice failed', e); }
  };
  /** Shown once the interface is up, after any other popup (the compass welcome) has been closed. */
  let pendingNotice;
  const showWhenFree = (sections, tries = 0) => {
    let busy = false;
    try { busy = typeof Swal !== 'undefined' && Swal.isVisible(); } catch {}
    if (busy && tries < 240) { setTimeout(() => showWhenFree(sections, tries + 1), 500); return; }
    notice(sections);
  };
  ctx.onInterfaceReady(() => {
    if (pendingNotice !== undefined) { const sections = pendingNotice; pendingNotice = undefined; setTimeout(() => showWhenFree(sections), 1200); }
  });
  const ruleBand = () => ({ head: t('MOD_VOY_SHIP_NOTICE_HEAD_RULE'), body: [t('MOD_VOY_SHIP_NOTICE_RULE_WATER'), t('MOD_VOY_SHIP_NOTICE_RULE_BOARD'), t('MOD_VOY_SHIP_NOTICE_RULE_ASHORE')] });
  /** The notice's bands: 'overseas' (moored on this land's coast), 'sea' (the boat under you), 'far' (and beyond reach). */
  const noticeSections = (kind) => (kind === 'overseas'
    ? [{ body: [{ html: t('MOD_VOY_SHIP_NOTICE_OVERSEAS') }] }, ruleBand()]
    : [{ body: [{ html: t('MOD_VOY_SHIP_NOTICE_AT_SEA') }] }, ruleBand(), ...(kind === 'far' ? [{ head: t('MOD_VOY_SHIP_NOTICE_HEAD_FAR'), warn: true, body: [
      { text: t('MOD_VOY_SHIP_NOTICE_FAR_REACH', { reach: `${HULLS.dinghy.reach}` }), cls: 'text-warning' },
      { text: t('MOD_VOY_SHIP_NOTICE_FAR_BACK'), cls: 'text-warning' },
      t('MOD_VOY_SHIP_NOTICE_FAR_FREE'),
    ] }] : [])]);

  /** Once per character, on the first load with ships: the free dinghy for anyone phase 2 left on the water or overseas. */
  const firstLoad = () => {
    const s = skill();
    if (s === undefined || s.futureRaw !== undefined || s.record.shipChecked || state.mode !== 'strict') return;
    const p = player();
    // The gift is for the world map's islands and start; a character loaded on the Abyss is checked on a later load.
    if (p === undefined || mapOf(p) !== undefined) return;
    s.record.shipChecked = true;
    if (s.record.boat !== null) return;
    const map = p.map;
    const rec = recOf(p);
    const spot = shipModel.freeBoatSpot(rec, map?.startingLocation, state.terrain, terrainMod.hexDistance);
    if (spot === undefined) return;
    setShip({ hull: 'dinghy', q: spot.q, r: spot.r, cond: 100, hold: [], aboard: false }, 'given');
    const far = shipModel.beyondReach(rec, { hull: 'dinghy', q: rec.q, r: rec.r }, geoNow());
    const lines = noticeSections(shipModel.isSea(rec) ? (far ? 'far' : 'sea') : 'overseas');
    pendingNotice = lines;
  };

  /**
   * A Random start (start.mjs) that put you on another landmass than the game's start: the first-load check above has
   * already run on the game's start, so the same gift is made here, with the same notice ("the boat you hired to get
   * here is yours now"). Without it a new character on an island with no trees could never leave.
   */
  const startOverseas = () => {
    const s = skill();
    if (s === undefined || s.futureRaw !== undefined || s.record.boat !== null || state.mode !== 'strict') return false;
    const p = player();
    if (p === undefined || mapOf(p) !== undefined) return false; // a Random start is on the world map only
    const rec = recOf(p);
    if (rec === undefined || shipModel.isSea(rec)) return false;
    const spot = shipModel.freeBoatSpot(rec, p.map?.startingLocation, state.terrain, terrainMod.hexDistance);
    if (spot === undefined) return false;
    setShip({ hull: 'dinghy', q: spot.q, r: spot.r, cond: 100, hold: [], aboard: false }, 'given (Random start)');
    showWhenFree(noticeSections('overseas'));
    return true;
  };

  /**
   * Keeps "on the sea means aboard" true on load, whatever moved the player since (rules off, a portal): on the sea
   * away from both vessels, the small boat comes over (the big ship when the boat rides on it).
   */
  const snapToPlayer = () => {
    // Mid-portal the player is on the new map and the vessels not yet: the portal brings them (afterPortal).
    if (state.portalSwitching !== undefined) return;
    const p = player();
    if (p === undefined) return;
    const rec = recOf(p);
    if (!shipModel.isSea(rec) || inVessel() !== undefined) return;
    // Never across maps: only a vessel on the player's map comes over.
    const here = mapOf(rec);
    const b = ship();
    if (b != null && b.aboard !== true && mapOf(b) === here) setVessel('boat', { ...b, q: rec.q, r: rec.r }, 'snapped to the player', { m: here });
    else if (big() != null && mapOf(big()) === here) setVessel('ship', { ...big(), q: rec.q, r: rec.r }, 'snapped to the player', { m: here });
  };

  // ---- the portage (the Abyss: Crimson Village's road between its two seas) ---------------------------------------
  /** The portage of the map the player is on and the player's record there, or undefined off its road. */
  const roadHere = () => {
    const p = player();
    if (p === undefined) return undefined;
    const rec = recOf(p);
    const P = geoNow(mapOf(rec))?.portage;
    return P !== undefined && shipModel.onRoad(rec, P) ? { rec, P } : undefined;
  };
  /** The vessel being hauled with you over the portage ('boat' or 'ship'): you stand on a road hex in it. */
  const hauled = () => (roadHere() === undefined ? undefined : inVessel());
  /**
   * A vessel is never left on the road (it is hauled, not afloat): one there with you when no voyage runs (stopped
   * mid-haul, a save loaded there) is moored on the nearer end's water, you stay on the road. `ahead` (a { q, r } the
   * voyage was heading for) breaks a tie. True when one moved.
   */
  const settlePortage = (ahead) => {
    const here = roadHere();
    if (here === undefined) return false;
    const kind = inVessel();
    if (kind === undefined) return false;
    const end = shipModel.portageMooring(here.rec, here.P, ahead == null ? undefined : { q: ahead.q, r: ahead.r, ...mapPart(mapOf(here.rec)) });
    if (end === undefined) return false;
    const m = mapOf(here.rec);
    setVessel(kind, { ...vessel(kind), q: end.q, r: end.r }, 'moored at the end of the portage', { m });
    // Two vessels share a hex only with the boat on the big ship's deck.
    const b = ship();
    const s = big();
    if (b != null && s != null && b.aboard !== true && shipModel.sameHex(b, s)) setVessel('boat', { ...b, aboard: true }, 'taken aboard at the portage', { m });
    return true;
  };

  // ---- the portal to the Abyss and back --------------------------------------------------------------------------
  /**
   * Where the vessels tie up on arriving at `p` (a game hex): on it when it is open sea, else a sea hex next to it (a
   * surveyed one first, so it can be boarded), else the arrival hex itself.
   */
  const arrivalSpot = (p) => {
    const rec = recOf(p);
    const m = mapOf(rec);
    if (shipModel.isSea(rec) && rec.cloud !== true) return { q: rec.q, r: rec.r, ...mapPart(m) };
    const around = terrainFor(m).neighbours(rec.q, rec.r);
    const spot = shipModel.launchSpot(rec, around.filter(charted)) ?? shipModel.launchSpot(rec, around);
    return spot !== undefined ? { q: spot.q, r: spot.r, ...mapPart(m) } : { q: rec.q, r: rec.r, ...mapPart(m) };
  };
  /**
   * Brings the vessels of `kinds` to the player on the map shown, by arrivalSpot: the big ship there with the boat on
   * its deck, or the boat alone. Nothing is ever dropped. True when one moved.
   */
  const carryToPlayer = (kinds, why) => {
    const p = player();
    if (p === undefined) return false;
    const m = mapOf(p);
    const spot = arrivalSpot(p);
    const s = big();
    const b = ship();
    let moved = false;
    if (kinds.includes('ship') && s != null) { setVessel('ship', { ...s, q: spot.q, r: spot.r }, why, { m }); moved = true; }
    const ship2 = big();
    if (kinds.includes('boat') && b != null && b.aboard !== true) {
      // Two vessels share a hex only with the boat on the big ship's deck.
      const onDeck = ship2 != null && shipModel.sameHex(ship2, spot);
      setVessel('boat', { ...b, q: spot.q, r: spot.r, aboard: onDeck }, why, { m });
      moved = true;
    }
    return moved;
  };
  let portalCarry;
  /** Before the portal's switch: every vessel will come along (the player and the vessels are always on one map). */
  const beforePortal = (dir) => { portalCarry = { to: dir === 'in' ? 'abyss' : undefined }; };
  /** After it: the vessels tie up by the arrival hex on the new map. A switch that did not happen moves nothing. */
  const afterPortal = () => {
    const c = portalCarry;
    portalCarry = undefined;
    if (c === undefined || state.mapM?.() !== c.to) return;
    try { carryToPlayer(['ship', 'boat'], c.to === 'abyss' ? 'came through to the Abyss' : 'came back through the portal'); } catch (e) { log('vessels through the portal failed', e); }
    listeners.forEach((fn) => { try { fn(); } catch (e) { log('ship listener failed', e); } });
  };
  /** Why the vessels can't come through the portal now, as a language key, or undefined. */
  const portalRefusal = () => {
    for (const kind of ['ship', 'boat']) {
      const v = vessel(kind);
      if (v == null) continue;
      if (careenHolds(v)) return 'MOD_VOY_ABYSS_BLOCKED_CAREEN';
      if (state.fittings?.swapLeft?.(kind) > 0) return 'MOD_VOY_ABYSS_BLOCKED_FITTING';
    }
    return undefined;
  };
  /**
   * On load: a vessel saved on another map than the one you load on (a save from before a portal step was finished,
   * or Into the Abyss turned off with the vessels there) comes to you. Never deleted.
   */
  const bringStrays = () => {
    const here = state.mapM?.();
    const stray = ['ship', 'boat'].filter((k) => { const v = vessel(k); return v != null && !(k === 'boat' && v.aboard === true) && mapOf(v) !== here; });
    if (stray.length > 0 && carryToPlayer(stray, 'was on the other map: brought to you')) log(`vessels moved to the map you are on: ${stray.join(', ')}`);
  };

  // ---- hex overview: why there is no path ------------------------------------------------------------------------
  const reasonFor = (hex) => {
    if (!enabled() || hex === undefined || !hex.isFullySurveyed || hex.isPlayerHere || hex.map.selectedHexPath !== undefined) return undefined;
    const to = recOf(hex);
    // With the big ship (build .150) the reasons speak of it: it takes you furthest, and the boat it carries lands
    // at its tier. A check below gives its reason only when no vessel you own gets past it.
    const s = big() ?? ship();
    const fleet = [big(), ship()].filter((v) => v != null && v.aboard !== true);
    // Fast travel between ports is sailing (3c): the hop is there only with the ship at this port's quay.
    const here = player();
    if (here !== undefined && isHop(here, hex) && !fleet.some((v) => geoNow()?.afloat?.(v) !== false && shipModel.canHop(recOf(here), to, v, dockOf(hex), geoNow()))) {
      const island = geoNow()?.islandOf(to);
      if (s === null) return t('MOD_VOY_SHIP_PATH_HOP_NO_BOAT');
      if (fleet.length > 0 && fleet.every((v) => geoNow()?.afloat?.(v) === false)) return t('MOD_VOY_SHIP_PATH_FROZEN', { hull: hullWord(HULLS[s.hull]) });
      if (island === undefined || island.tier <= HULLS[s.hull].tier) return t('MOD_VOY_SHIP_PATH_HOP_AWAY', { hull: hullWord(HULLS[s.hull]), where: whereIs(s) });
    }
    if (s === null) {
      state.journal?.learn('dinghy');
      if (shipModel.isSea(to)) return t('MOD_VOY_SHIP_PATH_NEED_BOAT_WATER');
      return t('MOD_VOY_SHIP_PATH_NEED_BOAT_LAND');
    }
    const hull = HULLS[s.hull];
    const g = geoNow();
    const island = g?.islandOf(to);
    const name = hullWord(hull);
    if (island !== undefined && island.tier > hull.tier) {
      state.journal?.learn('island');
      return t('MOD_VOY_SHIP_PATH_ISLAND_LOCKED', { hull: name, island: t(shipModel.islandNameKey(island.id)), needed: t(shipModel.tierNameKey(island.tier)) });
    }
    // A lake or a cut-off channel: walking to the ship would not help (3b check, 16 Oct 2026).
    const bodies = fleet.map((v) => g?.waterBody(v));
    if (shipModel.isSea(to) && to.cloud !== true && bodies.length > 0 && bodies.every((b) => b !== undefined && g.waterBody(to) !== b)) {
      return t('MOD_VOY_SHIP_PATH_OTHER_WATER', { hull: name });
    }
    // Winter ice (phase 5c-1): every vessel frozen in waits for the thaw.
    if (shipModel.isSea(to) && fleet.length > 0 && fleet.every((v) => g?.afloat?.(v) === false)) return t('MOD_VOY_SHIP_PATH_FROZEN', { hull: name });
    if (fleet.every((v) => shipModel.beyondReach(to, v, g))) return t('MOD_VOY_SHIP_PATH_TOO_FAR', { hull: name, reach: `${hull.reach}` });
    if (!aboard()) return t('MOD_VOY_SHIP_PATH_MOORED', { hull: name, where: whereIs(s) });
    return t('MOD_VOY_SHIP_PATH_OUT_OF_REACH', { hull: name, reach: `${hull.reach}` });
  };
  /** "3 hexes south-west of you", or "here". `short`: "3 hexes SW of you" (the panel, user feedback). */
  const whereIs = (s, short = false) => {
    const p = player();
    if (p === undefined) return t('MOD_VOY_SHIP_WHERE_UNKNOWN');
    const d = terrainMod.mapDist(p, s);
    if (!Number.isFinite(d)) return t('MOD_VOY_SHIP_WHERE_UNKNOWN');
    if (d === 0) return t('MOD_VOY_SHIP_WHERE_HERE');
    const distance = t(d === 1 ? 'MOD_VOY_HEXES_ONE' : 'MOD_VOY_HEXES_MANY', { count: `${d}` });
    return t('MOD_VOY_SHIP_WHERE_AWAY', { distance, dir: t(`MOD_VOY_DIR_${short ? 'SHORT_' : ''}${terrainMod.directionLabel(p, s)}`) });
  };
  ctx.patch(HexOverviewElement, 'displayHex').after(function (_r, hex) {
    try {
      let note = this.querySelector('.voyage-path-note');
      const reason = reasonFor(hex);
      if (reason === undefined) { note?.classList.add('d-none'); return; }
      if (note === null) {
        note = document.createElement('div');
        note.className = 'voyage-path-note font-w600 text-warning mb-1';
        this.travelBtn?.before(note);
      }
      note.textContent = reason;
      note.classList.remove('d-none');
    } catch (e) { log('path note failed', e); }
  });

  // The game's "Travelling to other hexes with Ports is free." is not so under the ship rules: a hop is a sail, paid in stores, wear and light for its straight-line hexes (the user, 18 Oct 2026: "not true anymore").
  ctx.patch(HexOverviewElement, 'updateFastTravel').after(function (_r, hex) {
    try {
      const ft = hex?.pointOfInterest?.fastTravel;
      if (!enabled() || ft === undefined || !ft.isUnlocked || this.fastTravelInfo == null) return;
      this.fastTravelInfo.textContent = t('MOD_VOY_SHIP_FAST_TRAVEL', { groupName: ft.group.name });
    } catch (e) { log('fast travel note failed', e); }
  });

  // ---- dev and page helpers ------------------------------------------------------------------------------------
  /** voyageDev.dinghyNotice(kind): the first-load notice again. */
  const demoNotice = (kind = 'overseas') => notice(noticeSections(kind));
  const api = {
    boat: ship, big, vessel, inVessel, aboard, enabled, setShip, setVessel, demoNotice,
    hullName: (s) => hullWord(HULLS[s?.hull]), stepsOf, searchRoute, afterMove, vesselsAfter, homeOf, dockOf, isHop, build, buildBlocker, buildCosts, canFish, launchSpot, whereIs, recOf,
    startOverseas, cond, setCond, workPlace, repairInfo, repair, stopCareen, careenTick, careenRefusal, careenWhy, careenWhyParts, refuseCareen, upgradeInfo, upgrade, buyInfo, buy, buyCosts: () => costsOf(BIG_SHIPS.brig),
    upgradeCosts: (kind = 'boat') => { const i = upgradeInfo(kind); return i === undefined ? undefined : costsOf(i.upgrade); },
    onChange: (fn) => listeners.push(fn),
    /** The step rule's map facts (ship-model seaIndex), or undefined before a character is loaded. */
    geo: geoNow,
    /**
     * May a road step from one game hex to the next under the ship rules? True while they are off (trader roads). With
     * two vessels a step either one could take.
     */
    allows(fromHex, toHex) {
      if (!enabled()) return true;
      const g = geoNow();
      if (g === undefined) return true;
      const from = recOf(fromHex);
      const to = recOf(toHex);
      if (shipModel.canStep(from, to, ship(), g) || (big() != null && shipModel.canStep(from, to, big(), g))) return true;
      // The portage (the Abyss): a vessel on its map is hauled along the road, onto the far end's water too.
      const pg = geoNow(mapOf(from));
      return pg?.portage !== undefined && shipModel.portageLink(from, to, pg.portage) && [ship(), big()].some((v) => v != null && mapOf(v) === mapOf(from));
    },
    /** The vessel ('boat' or 'ship') being hauled with you over the portage now, or undefined. */
    hauled,
    /** True for a road hex of its map's portage (a game hex, a record or { q, r, m? }). */
    onRoad(x) {
      if (x == null) return false;
      const rec = state.recordAt?.(x) ?? x;
      const P = geoNow(mapOf(rec))?.portage;
      return P !== undefined && shipModel.onRoad(rec, P);
    },
    /**
     * The vessel hauled on step `i` of a game path (the step into path[i], destination first, as path.voyageModes
     * has it): 'boat' or 'ship' for a step in a vessel onto a road hex of the portage, else undefined.
     */
    portageKind(path, i) {
      const mode = path?.voyageModes?.[i];
      if (mode == null || mode.hop !== undefined || (mode.m !== 'boat' && mode.m !== 'ship')) return undefined;
      const rec = recOf(path[i]);
      const g = geoNow(mapOf(rec));
      return g?.portage !== undefined && shipModel.onRoad(rec, g.portage) ? mode.m : undefined;
    },
    settlePortage,
    /**
     * Centres the map on a hex the way the game's own location search does (animateMoveToHex). Not moveToHex: that
     * sets the view without the viewport's 'moved' event, so the game never loads the artwork tiles there and
     * surveyed hexes show black. Keeps the current zoom. Waits for the map when it is still being set up.
     */
    centreOn(hex) { whenMapReady(() => { try { api.centreNow(hex); } catch (e) { console.error('[Voyage] map centre failed', e); } }); },
    whenMapReady,
    /** The same at once, once the map is ready; `zoom` when it should not stay as it is. */
    centreNow(hex, zoom = cartographyMap?.viewport?.scaled) {
      if (typeof cartographyMap === 'undefined' || cartographyMap === null) return;
      const placed = () => { const c = cartographyMap.viewport?.center; return Number.isFinite(c?.x) && Number.isFinite(c?.y); };
      // A camera with no position yet can't be animated from (the game would put NaN in it): jump instead, then clear
      // the panels as below.
      if (!placed()) {
        cartographyMap.moveToHex(hex, 1);
        if (shownMiddle() === 0 || !placed()) return;
        zoom = 1;
      }
      const scale = Number.isFinite(zoom) ? zoom : 1;
      // On a phone the Here panel lies across the top of the map: the hex goes to the middle of what is left under
      // it (the phone run, build .239): the game's own animation, its centre moved by the difference.
      const down = shownMiddle();
      if (down !== 0) {
        try {
          const vp = cartographyMap.viewport;
          const to = hex.map.getHexOrigin(hex);
          const from = vp.center;
          const position = { x: to.x, y: to.y - down / scale };
          const time = Math.max(500, (1000 * Math.hypot(position.x - from.x, position.y - from.y)) / 3500);
          vp.animate({ time, position, scale, ease: 'easeInOutSine' });
          return;
        } catch (e) { console.error('[Voyage] map centre failed', e); }
      }
      cartographyMap.animateMoveToHex(hex, scale);
    },
    /** The game hex of a vessel ('boat' by default, or 'ship') on the active map, or undefined. */
    hex: (kind = 'boat') => {
      const s = vessel(kind);
      try {
        const active = game.cartography.activeMap;
        // Only on its own map: the two maps share coordinates.
        return s && mapOf({ map: active }) === mapOf(s) ? active?.getHex(new HexCoords(s.q, s.r)) : undefined;
      } catch { return undefined; }
    },
    /** The map a vessel is on: undefined (the world map) or 'abyss'. */
    mapOf: (kind = 'boat') => mapOf(vessel(kind)),
    beforePortal,
    afterPortal,
    portalRefusal,
    loaded() {
      try { bringStrays(); } catch (e) { console.error('[Voyage] vessels on the other map not moved', e); }
      try { firstLoad(); snapToPlayer(); } catch (e) { console.error('[Voyage] ship load failed', e); }
      // A voyage under way goes on hauling; with none, a vessel on the portage's road is moored at its nearer end.
      try { if (state.clock?.running?.() !== true) settlePortage(); } catch (e) { console.error('[Voyage] portage mooring failed', e); }
      listeners.forEach((fn) => { try { fn(); } catch (e) { log('ship listener failed', e); } });
    },
    /**
     * The player was moved outside travel (dev teleport): on the sea the ship comes along. Not the first-load check,
     * which would spend the one-time free dinghy and lose its popup, shown only when the interface gets ready.
     */
    moved() {
      try { snapToPlayer(); } catch (e) { log('ship snap failed', e); }
      listeners.forEach((fn) => { try { fn(); } catch (e) { log('ship listener failed', e); } });
    },
  };
  state.ship = api;
  return api;
}
