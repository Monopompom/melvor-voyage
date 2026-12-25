// Plan a voyage (build .119): the planner block on the Voyage page, Set off and the action on arrival.
// The rules are in src/plan-model.mjs. The route is the game's own A* (WorldMap.computePath), which Voyage's ship
// filter already bends to the ship rules (src/ship.mjs), so one path walks to the ship, boards, sails, lands and walks
// on. Each leg is an ordinary Cartography.movePlayer (setup.mjs's patch: GP, stores, hull, XP), so the autopilot
// saves clicks, never costs. Set off needs Navigator's Charts (save v9 `navigator`); the planning itself is free.
//
// Ways in: state.planner.planTo(target) from the journal's entries and places and from the lock popups (gate.mjs).
// A target is { name, media?, hexes: [{ q, r }], arrival? } with `arrival` one of { kind: 'action', skillId, action }
// or { kind: 'area', area }; the planner heads for the nearest of `hexes` by route. `home: true` marks the trip home.
//
// Home port (save v29 `home`, `recent`): a place on the map set as home from the map's panel, one click from a plan on
// the page and in the panel; and the last places set off for, kept as ids (voyage-model.mjs recentEntry) and planned
// again from the empty block.
//
// Two maps (the Abyss): a target's hexes, the home and the recent places keep their map (`m: 'abyss'` on the Abyss).
// A target with hexes on the map you are on is planned there. One wholly on the other map is planned through the portal
// (the user, 16 Dec 2026: "it counts route till the portal to Abyss and then on the other side up untill task location
// in the Abyss"): this map's way to its portal (on it or next to it), the step through, the other map's way from where
// the step puts you (the Swirling Gate going in, the hex you stepped in from coming out). The far leg is an estimate:
// it is priced with the vessels where the portal will leave them and the cheapest way, and planned again once across.
// Set off sails the first leg, steps through (abyss.mjs step: refused in a raid, under way, with a hull hauled out),
// then sails the rest; the arrival pick starts at the end. The crossing under way is kept in the save beside its
// voyage (record.crossing), so a reload on the way to the portal, or time away past it, goes on with the rest.

const VOYAGE_PAGE = 'voyage:Voyage';
const CARTOGRAPHY_PAGE = 'melvorAoD:Cartography';
/** Candidate hexes priced by route (the nearest by straight distance first): enough to find the shortest way. */
const CANDIDATES = 6;
/** How long a computed plan is trusted without its inputs moving (the page reads it per render). */
const PLAN_MEMO_MS = 1000;
/** How long a route chosen by time or hexes is kept while nothing it depends on moves: it searches the whole map. */
const ROUTE_MEMO_MS = 30000;

export function install(ctx, { state, model, planModel: P, storesModel: S, supplyModel, terrainMod, helpLayout, shortNumber, log }) {
  /** No space after full-width punctuation (Chinese, Japanese): "拠点：" runs straight on. */
  const gap = (s) => (/[。！？：、）」]$/.test(s) ? '' : ' ');
  const t = (key, vars) => (vars === undefined ? getLangString(key) : templateLangString(key, vars));
  const { pctOf } = helpLayout;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const skill = () => state.voyageSkill?.();
  const usable = () => { const s = skill(); return s !== undefined && s.futureRaw === undefined; };
  /** Planning is open from Voyage level PLAN_LEVEL (build .133); Set off needs Navigator's Charts on top. */
  const open = () => usable() && skill().level >= model.PLAN_LEVEL;
  const owned = () => usable() && skill().record.navigator === true;
  const live = () => game.cartography?.activeMap;
  const isShown = (m) => (m === 'abyss') === (state.onAbyss?.() === true);
  /** The game hex of a saved hex on the map shown now; undefined for one on the other map. */
  const liveHex = (q, r, m) => { if (!isShown(m)) return undefined; try { return live()?.getHex(new HexCoords(q, r)); } catch { return undefined; } };
  /** The game hex of a saved hex on its own map, shown or not (a name, a picture). */
  const mapOfM = (m) => { try { return m === 'abyss' ? state.abyss?.map : game.cartography?.worldMaps.getObjectByID('melvorAoD:Melvor'); } catch { return undefined; } };
  const hexOn = (q, r, m) => { try { return mapOfM(m)?.getHex(new HexCoords(q, r)); } catch { return undefined; } };
  /** A map's own name in the player's language ("Melvor", "The Abyss"). */
  const mapName = (m) => mapOfM(m)?.name ?? '';
  /** Coordinates in a name saved before build .587 keep a plain space: made unbreakable where shown. */
  const nb = (s) => String(s).replace(/\((-?\d+), (-?\d+)\)/g, '($1,\u00a0$2)');
  const at = (hex) => { try { const o = hex.to_oddq(); return `(${o.col},\u00a0${o.row})`; } catch { return `(${hex.q},\u00a0${hex.r})`; } };

  /** The planned voyage: the target and the chosen arrival ('none', 'go', or 'm:<monster id>'). */
  let target;
  let arrivalPick;

  // ---- the route ---------------------------------------------------------------------------------------------------
  /** The route choice in force (round 4): 'cheap' (the game's own way), 'fast' or 'hexes'. */
  const routeBy = () => P.routeByNow(model.cleanRouteBy(skill()?.record?.routeBy), { rules: state.ship?.enabled?.() === true, timed: state.clock?.on?.() === true });
  /** True while the planner asks the game for its cheapest route: computePath then answers it, not the plan. */
  let cheapest = false;
  let routeMemo;
  /** What a chosen route depends on: the place, the target, the vessels, the charts, the mount and the winds. */
  const routeKey = (by) => {
    const map = live();
    const from = map?.playerPosition;
    const sh = state.ship;
    const b = sh?.boat?.();
    const g = sh?.big?.();
    let surveyed = 0;
    for (const h of target.hexes) if (hexOn(h.q, h.r, h.m)?.isFullySurveyed === true) surveyed++; // the other map's too: a plan through the portal
    return `${by}|${map?.id}|${from?.q},${from?.r}|${targetId(target)}|${surveyed}|${b?.q},${b?.r},${b?.cond},${b?.aboard}|${g?.q},${g?.r},${g?.cond}|${state.terrain?.version}|${state.knowledge?.version}|${state.land?.speed?.()}|${state.gear?.pace?.()}|${state.weather?.key?.() ?? ''}|${state.weather?.windKey?.() ?? ''}`;
  };
  /** The nearest of the target's hexes by route: { dest, path (game order: destination first) } or a reason. */
  const route = () => {
    const map = live();
    const from = map?.playerPosition;
    if (map === undefined || from === undefined) return { why: 'noway' };
    const hexes = target.hexes.map((h) => liveHex(h.q, h.r, h.m)).filter((h) => h !== undefined);
    const by = routeBy();
    return routeTo(map, from, hexes, by, by === 'cheap' ? undefined : routeKey(by));
  };
  /**
   * The nearest of `hexes` (game hexes of `map`) by route from `from`, by the measure `by`: { dest, path } or a reason.
   * `key` memoises a chosen route's search (routeKey); the cheapest is the game's own computePath, on any map.
   */
  const routeTo = (map, from, hexes, by, key) => {
    if (hexes.some((h) => h === from)) return { why: 'here', dest: from };
    if (key !== undefined && routeMemo?.key === key && performance.now() - routeMemo.at < ROUTE_MEMO_MS) return routeMemo.value;
    const near = hexes.filter((h) => h.isFullySurveyed)
      .sort((a, b) => terrainMod.hexDistance(from, a) - terrainMod.hexDistance(from, b)).slice(0, CANDIDATES);
    let best;
    const was = cheapest;
    cheapest = true;
    try {
      for (const h of near) {
        let path;
        try { path = map.computePath(from, h); } catch (e) { log('plan path failed', e); }
        if (Array.isArray(path) && path.length > 1 && (best === undefined || path.length < best.path.length)) best = { dest: h, path };
      }
    } finally { cheapest = was; }
    if (best === undefined) return { why: hexes.length > 0 && near.length === 0 ? 'uncharted' : 'noway' };
    if (by === 'cheap') return best;
    let other;
    try { other = state.ship.searchRoute(map, from, near, by); } catch (e) { log('chosen route failed; the cheapest', e); }
    const value = P.pickRoute(best, other, by === 'fast' ? (r) => state.clock.routeMs(r.path) : (r) => r.path.length);
    routeMemo = { key, at: performance.now(), value };
    return value;
  };
  /**
   * The game's computePath asking for the way to the planned place: the chosen route (a copy, the game keeps it), so
   * the map draws and travels what the plan shows. Undefined leaves the question to the game.
   */
  const pathFor = (map, start, goal) => {
    if (cheapest || target === undefined || map !== live() || start !== map.playerPosition || routeBy() === 'cheap') return undefined;
    const goalAt = terrainMod.at(goal, state.mOf(goal));
    let r;
    if (target.hexes.some((h) => terrainMod.sameHex(h, goalAt))) r = route();
    else {
      // A plan through the portal: its first leg, when the goal is the hex by the portal it heads for.
      const c = crossing();
      if (c === undefined || !c.ring.some((h) => terrainMod.sameHex(h, goalAt))) return undefined;
      r = routeToPortal(c);
    }
    if (r.path === undefined || r.dest !== goal) return undefined;
    const path = [...r.path];
    if (r.path.voyageModes !== undefined) path.voyageModes = [...r.path.voyageModes];
    return path;
  };
  /** Sets the route choice; the map's selected way follows when it shows the planned place. */
  const chooseRoute = (by) => {
    const r = record();
    if (r === undefined || !P.routeChoices({ rules: state.ship?.enabled?.() === true, timed: state.clock?.on?.() === true }).includes(by)) return;
    r.routeBy = by;
    planMemo = undefined;
    routeMemo = undefined;
    try {
      const plan = compute();
      const map = live();
      if (plan?.dest?.isSelected === true) {
        map._pathToSelected = map.computePath(map.playerPosition, plan.dest);
        game.cartography.renderQueue.hexPath = true;
      }
    } catch (e) { log('selected route not updated', e); }
    refresh();
  };

  /**
   * The plan: { why } when there is no way, else { dest, path, walk (start first), steps, split, costs, counts }.
   * Without provisions (setting off, no skill) the whole way is one leg.
   */
  /**
   * What the plan depends on: the map and where you stand, the target and how many of its hexes are surveyed, your
   * vessels, the terrain and knowledge versions, the stores and what the bank could load, the crew, the mount. The
   * route itself reads none of the GP or bank totals the page's signature watches.
   */
  // Each target its own number in the key (build .519): the name and the hex count alone let two targets that share
  // them share one plan within PLAN_MEMO_MS.
  const targetIds = new WeakMap();
  let targetSerial = 0;
  const targetId = (t) => {
    let id = targetIds.get(t);
    if (id === undefined) { id = ++targetSerial; targetIds.set(t, id); }
    return id;
  };
  const planKey = () => {
    const map = live();
    const from = map?.playerPosition;
    const sh = state.ship;
    const b = sh?.boat?.();
    const g = sh?.big?.();
    const st = state.stores;
    let surveyed = 0;
    for (const h of target.hexes) if (hexOn(h.q, h.r, h.m)?.isFullySurveyed === true) surveyed++; // the other map's too: a plan through the portal
    const bank = st?.enabled?.() === true ? st.loadable().map((x) => `${x.item.id}:${x.qty}`).join(',') : '';
    const have = st?.stores?.();
    return `${map?.id}|${from?.q},${from?.r}|${targetId(target)}|${surveyed}|${b?.q},${b?.r},${b?.cond},${b?.aboard}|${g?.q},${g?.r},${g?.cond}|${state.terrain?.version}|${state.knowledge?.version}|${have?.food},${have?.fuel}|${bank}|${state.crew?.count?.()}|${state.land?.tier?.()}|${sh?.enabled?.()}|${st?.supplyVersion?.() ?? 0}|${routeBy()}`;
  };
  // The last plan, kept while its key stands and for PLAN_MEMO_MS (build .401): the page computed it per render, up to
  // six route searches each, and a GP tick redrew the page.
  let planMemo;
  const compute = () => {
    if (target === undefined) return undefined;
    let key;
    try { key = planKey(); } catch (e) { log('plan key failed', e); }
    const now = performance.now();
    if (key !== undefined && planMemo?.key === key && now - planMemo.at < PLAN_MEMO_MS) return planMemo.value;
    const value = computeNow();
    planMemo = { key, at: now, value };
    return value;
  };
  const computeNow = () => {
    const c = crossing();
    if (c !== undefined) return crossPlan(c);
    const r = route();
    if (r.path === undefined) return r;
    return planLeg(r);
  };
  /**
   * One leg's plan along a route `r` ({ dest, path }): { ...r, walk, steps, split, costs, counts, refused, refusedHint }.
   * `start` (the far leg of a plan through the portal): { have (the stores and hulls it starts with), bank (what is
   * left to load), wait (ms from now until it begins) }; by default the stores and the bank as they are now.
   */
  const planLeg = (r, start) => {
    const walk = [...r.path].reverse();
    const n = walk.length - 1;
    // A timed trip meets the storms its schedule says, not the ones over the way now.
    const timed = state.clock?.on?.() === true;
    let steps;
    try { steps = timed ? state.clock.stepsAhead?.(r.path, start?.wait) : undefined; } catch (e) { log('plan schedule failed', e); }
    steps ??= state.ship?.stepsOf?.(r.path) ?? [];
    const st = state.stores;
    let split = { ok: true, legs: [{ from: 0, to: n }] };
    if (st?.enabled?.() === true && steps.length === n) {
      // Hull condition: the boat's, or with the big ship (build .150) each vessel's own.
      const sh = state.ship;
      const on = sh?.boat?.() != null && sh.enabled();
      const have = start?.have ?? { ...st.stores(), ...(!on ? {} : sh.big?.() != null ? { conds: { boat: sh.cond('boat'), ship: sh.cond('ship') } } : { cond: sh.cond('boat') }) };
      const cap = st.capacity();
      const bank = start?.bank ?? st.loadable().map((x) => ({ id: x.item.id, kind: x.kind, unit: x.unit, qty: x.qty }));
      // A timed trip pays hex by hex, each one a move of its own (voyage-clock.mjs hexRefusal): a leg must stand that
      // too. The way on from `from` with `h` is asked once; a leg ending before the hex it fails at is good.
      let asked;
      const price = (h, from, to) => {
        const p = st.priceSteps(h, steps.slice(from, to), walk[to]);
        if (!p.ok || !timed || state.clock.hexRefusal === undefined) return p;
        if (asked?.h !== h || asked.from !== from) asked = { h, from, bad: state.clock.hexRefusal(steps.slice(from), walk.slice(from), h) };
        return asked.bad !== undefined && from + asked.bad.at < to ? asked.bad : p;
      };
      // Local supply (4.4a): each stop's stock as it will be on arrival, the route's own step times with Timed travel
      // (now with it off: the trip is one move). Set off checks again when it is pressed.
      let arrive;
      if (st.supplyOn?.() === true && timed) {
        try {
          const ms = state.clock.routeInfo(r.path)?.stepMs;
          if (Array.isArray(ms)) { arrive = [0]; for (const x of ms) arrive.push(arrive[arrive.length - 1] + x); }
        } catch (e) { log('plan arrival times failed', e); }
      }
      const t0 = (state.gameNow?.() ?? Date.now()) + (start?.wait ?? 0);
      // A place in reach of two stops gives once (build .520): the second stop finds what the first took gone. Taken
      // off the stock on arrival, which counts the refill since the first stop as lost (it plans a little short).
      const loadAt = (i, h, stock, taken) => {
        const rates = st.loadingAtHex(walk[i]);
        if (rates === undefined) return undefined;
        const sources = st.sourcesAt?.(walk[i], t0 + (arrive?.[i] ?? 0))
          ?.map((s) => (taken?.[s.key] === undefined ? s : { ...s, stock: { food: s.stock.food - taken[s.key].food, fuel: s.stock.fuel - taken[s.key].fuel } }));
        const from = sources !== undefined && sources.length > 0 && supplyModel !== undefined ? sources : rates;
        return { ...P.simulateLoad(S, h, cap, from, stock, supplyModel?.planLoad), place: rates.place };
      };
      split = P.splitLegs(n, have, bank, price, loadAt);
    }
    let costs;
    try { costs = game.cartography.getTravelCosts(r.path); } catch {}
    // The portage's road hexes (the Abyss) are hauled, not walked: their own count, as the Set off popup's chips (17 Dec
    // 2026: the Route row read "3 on land" where the popup read "1 on land · 2 hauled").
    const counts = { land: 0, sea: 0, hops: 0, portage: 0, wear: 0, wears: { boat: 0, ship: 0 } };
    for (const s of steps) {
      if (s.fastTravel) counts.hops++;
      else if (s.sea) counts.sea++;
      else if (s.portage === true) counts.portage++;
      else counts.land++;
      counts.wear += S.wearOf(s);
      counts.wears[s.vessel === 'ship' ? 'ship' : 'boat'] += S.wearOf(s);
    }
    if (steps.length !== n) { counts.land = n; counts.portage = 0; }
    // The crew's berths and a hull hauled out to careen (build .386): refused here, with the reason, never mid-sea.
    let refused;
    try { const b = state.crew?.berthRefusal?.(steps); if (b !== undefined) refused = state.crew.berthWhy?.(b); } catch (e) { log('plan berth check failed', e); }
    let refusedHint;
    try {
      if (refused === undefined) {
        const c = state.ship?.careenRefusal?.(steps);
        if (c !== undefined) { const parts = state.ship.careenWhyParts?.(c) ?? [state.ship.careenWhy?.(c), '']; refused = parts[0]; refusedHint = parts[1] || undefined; }
      }
    } catch (e) { log('plan careen check failed', e); }
    return { ...r, walk, steps, split, costs, counts, refused, refusedHint };
  };

  // ---- through the portal ------------------------------------------------------------------------------------------
  /** The way across for the target (plan-model crossingFor) with the hexes this map's portal is used from, or undefined. */
  const crossing = () => {
    const a = state.abyss;
    if (a === undefined || target === undefined) return undefined;
    const m = state.mapM?.();
    const c = P.crossingFor(target.hexes, m, true);
    return c === undefined ? undefined : { ...c, from: m, ring: P.portalRing(m === 'abyss' ? a.GATE : a.PORTAL, m) };
  };
  /** This map's way to the nearest hex its portal is used from, by the route choice in force. */
  const routeToPortal = (c) => {
    const map = live();
    const from = map?.playerPosition;
    if (map === undefined || from === undefined) return { why: 'noway' };
    const hexes = c.ring.map((h) => liveHex(h.q, h.r, h.m)).filter((h) => h !== undefined);
    const by = routeBy();
    return routeTo(map, from, hexes, by, by === 'cheap' ? undefined : `${routeKey(by)}|portal`);
  };
  /** Where the step puts you on the other map (a game hex): the Swirling Gate going in, the hex you stepped in from coming out. */
  const arrivalOf = (c) => {
    try {
      const other = mapOfM(c.to);
      return c.dir === 'in' ? other?.getHex(new HexCoords(state.abyss.GATE.q, state.abyss.GATE.r)) : other?.playerPosition;
    } catch { return undefined; }
  };
  /**
   * Runs `fn` with the vessels where the portal will leave them by `hex` (as ship.mjs carries them: on it at sea, else
   * the sea beside it), so the far map's pathing and pricing find them there. Put back afterwards in the same call:
   * nothing is told, drawn or saved in between.
   */
  const withVesselsBy = (hex, fn) => {
    const r = record();
    const sh = state.ship;
    if (r === undefined || hex === undefined || sh?.enabled?.() !== true || (r.boat == null && r.ship == null)) return fn();
    let spot;
    try {
      const rec = sh.recOf(hex);
      spot = terrainMod.isSea(rec) && rec.cloud !== true ? rec : sh.dockOf?.(hex) ?? rec;
    } catch (e) { log('far-side vessels failed', e); return fn(); }
    const boat = r.boat;
    const ship = r.ship;
    const next = P.vesselsAt(boat, ship, { q: spot.q, r: spot.r, ...(state.mOf(hex) === 'abyss' ? { m: 'abyss' } : {}) });
    try {
      if (boat != null) r.boat = next.boat;
      if (ship != null) r.ship = next.ship;
      return fn();
    } finally {
      if (boat != null) r.boat = boat;
      if (ship != null) r.ship = ship;
    }
  };
  /** What the bank still holds to load after a leg's loadings (the last one's), or undefined when it loads nothing. */
  const bankAfter = (leg) => {
    const loads = [leg.split.depart, ...leg.split.legs.map((l) => l.load)].filter((l) => l !== undefined);
    return loads.length === 0 ? undefined : loads[loads.length - 1].bank;
  };
  /** A leg's time and hungry surcharge with Timed travel, and what the stores lose on the way: { ms, stepMs, hungry, rot }. */
  const legTimes = (leg) => {
    const out = { ms: 0, stepMs: undefined, hungry: { gp: 0, ap: 0, hexes: 0 }, rot: undefined };
    const clock = state.clock;
    if (leg?.path === undefined || clock?.on?.() !== true) return out;
    try {
      const info = clock.routeInfo(leg.path);
      out.ms = info.ms;
      out.stepMs = info.stepMs;
      out.hungry = { gp: info.hungryGp ?? 0, ap: info.hungryAp ?? 0, hexes: info.plan?.plan?.hungry?.length ?? 0 };
    } catch (e) { log('plan time failed', e); }
    try { if (leg.split.ok && out.stepMs !== undefined) out.rot = state.stores?.spoilAhead?.(leg.path, out.stepMs, leg.split); } catch (e) { log('plan spoilage failed', e); }
    return out;
  };
  /**
   * The plan through the portal: { cross: { dir, to, from, near (this map's leg, undefined when you stand by the
   * portal), far (the other map's, undefined when you arrive on the target), nearTimes, farTimes, arrival }, dest (the
   * near leg's end), path (its route), costs and counts of both legs, split { ok, why, have }, refused }; or { why,
   * cross: { failed: 'near' | 'far' } } when a leg has no way.
   */
  const crossPlan = (c) => {
    const map = live();
    const from = map?.playerPosition;
    if (map === undefined || from === undefined) return { why: 'noway' };
    const rA = routeToPortal(c);
    if (rA.path === undefined && rA.why !== 'here') return { why: rA.why, dest: undefined, cross: { ...c, failed: 'near' } };
    const near = rA.path === undefined ? undefined : planLeg(rA);
    const nearTimes = legTimes(near);
    const arrival = arrivalOf(c);
    const other = mapOfM(c.to);
    if (arrival === undefined || other === undefined) return { why: 'noway', dest: near?.dest ?? from, cross: { ...c, failed: 'far' } };
    let far;
    let farTimes;
    const was = cheapest;
    try {
      withVesselsBy(arrival, () => {
        const hexes = c.hexes.map((h) => hexOn(h.q, h.r, h.m)).filter((h) => h !== undefined);
        const rB = routeTo(other, arrival, hexes, 'cheap');
        if (rB.path === undefined) { far = rB; return; }
        const start = near === undefined ? undefined : near.split.ok ? { have: near.split.have, bank: bankAfter(near), wait: nearTimes.ms } : undefined;
        far = planLeg(rB, start);
        farTimes = legTimes(far);
      });
    } catch (e) { log('far leg failed', e); far = { why: 'noway' }; } finally { cheapest = was; }
    if (far.path === undefined && far.why !== 'here') return { why: far.why, dest: near?.dest ?? from, cross: { ...c, failed: 'far' } };
    if (far.path === undefined) far = undefined;
    const legs = [near, far].filter((l) => l !== undefined);
    // Both legs' prices in one Costs: the Cost row's totals and the purse check.
    const cur = legs.reduce((acc, l) => P.addQuantities(acc, l.costs?.getCurrencyQuantityArray?.() ?? [], 'currency'), []);
    const items = legs.reduce((acc, l) => P.addQuantities(acc, l.costs?.getItemQuantityArray?.() ?? [], 'item'), []);
    let costs;
    try {
      costs = new Costs(game);
      for (const { currency, quantity } of cur) if (quantity > 0) costs.addCurrency(currency, quantity);
      for (const { item, quantity } of items) if (quantity > 0) costs.addItem(item, quantity);
    } catch (e) { log('crossing costs failed', e); costs = undefined; }
    const bad = legs.find((l) => !l.split.ok);
    const split = { ok: bad === undefined, why: bad?.split.why, have: (far ?? near)?.split.have, legs: [] };
    const refusedBy = legs.find((l) => l.refused !== undefined);
    return { cross: { ...c, near, far, nearTimes, farTimes: farTimes ?? legTimes(undefined), arrival }, dest: near?.dest ?? from, path: near?.path,
      costs, counts: P.addCounts(near?.counts, far?.counts), split, refused: refusedBy?.refused, refusedHint: refusedBy?.refusedHint };
  };

  // ---- arrival -----------------------------------------------------------------------------------------------------
  const isRunning = (skillId, a) => {
    try {
      switch (skillId) {
        case 'melvorD:Woodcutting': return game.woodcutting.activeTrees.has(a);
        case 'melvorD:Mining': return game.mining.isActive && game.mining.selectedRock === a;
        case 'melvorD:Fishing': return game.fishing.isActive && game.fishing.activeFish === a;
        case 'melvorD:Thieving': return game.thieving.isActive && game.thieving.currentNPC === a;
        case 'melvorD:Astrology': return game.astrology.isActive && game.astrology.studiedConstellation === a;
        case 'melvorAoD:Archaeology': return game.archaeology.isActive && game.archaeology.currentDigSite === a;
        default: return false;
      }
    } catch { return false; }
  };
  /** Starts a zoned action through the game's own buttons' methods; true when it runs afterwards. */
  const startAction = (skillId, a) => {
    if (isRunning(skillId, a)) return true;
    switch (skillId) {
      case 'melvorD:Woodcutting': game.woodcutting.selectTree(a); break;
      case 'melvorD:Mining': game.mining.onRockClick(a); break;
      case 'melvorD:Fishing': {
        const area = game.fishing.areas.find((x) => x.fish.includes(a));
        if (area === undefined) return false;
        game.fishing.onAreaFishSelection(area, a);
        game.fishing.onAreaStartButtonClick(area);
        break;
      }
      case 'melvorD:Thieving': {
        const area = game.thieving.areas.find((x) => x.npcs.includes(a));
        if (area === undefined) return false;
        game.thieving.startThieving(area, a);
        break;
      }
      case 'melvorD:Astrology': game.astrology.studyConstellationOnClick(a); break;
      case 'melvorAoD:Archaeology': game.archaeology.startDigging(a); break;
      default: return false;
    }
    return isRunning(skillId, a);
  };
  const startable = (skillId) => ['melvorD:Woodcutting', 'melvorD:Mining', 'melvorD:Fishing', 'melvorD:Thieving', 'melvorD:Astrology', 'melvorAoD:Archaeology'].includes(skillId);
  const isDungeon = (area) => { try { return game.dungeons.getObjectByID(area.id) === area; } catch { return false; } };
  // The game's combatAreas holds its dungeons, strongholds and Abyss depths too; only combat and slayer areas pick a monster.
  const isFightArea = (area) => {
    try {
      if (game.combatAreas.getObjectByID(area.id) !== area && game.slayerAreas.getObjectByID(area.id) !== area) return false;
      return ![game.dungeons, game.strongholds, game.abyssDepths].some((r) => r?.getObjectByID(area.id) === area);
    } catch { return false; }
  };
  // What the game would refuse on arrival (build .130), asked quietly with the game's own tests:
  // the ones selectMonster / selectDungeon run (combatManager.js v1.3.1) and a skill action's level. Voyage's own
  // location gate is left out (game.checkRequirement, not checkAreaEntryRequirements): you will be there. Each returns
  // the reason as HTML, or undefined when the game would start it.
  const reqHtml = (r) => {
    // The icon, Level and number on one line (build .587, the user).
    try { const span = document.createElement('span'); span.append(...r.getNodes('skill-icon-xs mx-1')); return `<span class="text-nowrap">${span.innerHTML}</span>`; } catch { return esc(t('MOD_VOY_PLAN_REFUSE_AREA')); }
  };
  const areaRefusal = (area) => {
    const c = game.combat;
    const slayerReq = typeof SlayerArea !== 'undefined' && area instanceof SlayerArea ? area.slayerLevelRequired : 0;
    const failed = (area.entryRequirements ?? []).find((r) => !game.checkRequirement(r, false, slayerReq));
    if (failed !== undefined) return reqHtml(failed);
    if (c.isDamageTypeBlockedFromArea(c.player.damageType, area)) return esc(t('MOD_VOY_PLAN_REFUSE_AREA_DAMAGE', { type: c.player.damageType.name }));
    return undefined;
  };
  const monsterRefusal = (m, area) => {
    const c = game.combat;
    if (!game.tutorial.complete && !game.tutorial.allowedMonsters.has(m)) return esc(t('MOD_VOY_PLAN_REFUSE_TUTORIAL'));
    return areaRefusal(area) ?? (c.isDamageTypeBlockedFromMonster(c.player.damageType, m) ? esc(t('MOD_VOY_PLAN_REFUSE_IMMUNE', { type: c.player.damageType.name })) : undefined);
  };
  /** The Folk a start of this skill would go to (Worker Folks), or undefined: then it is yours. */
  const folkOn = (skillId) => { if (!state.folksGuarded) return undefined; try { return state.folksApi?.()?.workerOf?.(skillId); } catch { return undefined; } };
  const actionRefusal = (sk, action) => {
    if (sk === undefined) return undefined;
    if (!sk.isUnlocked) return esc(t('MOD_VOY_PLAN_REFUSE_LEVEL', { skill: sk.name, level: action.level ?? 1 }));
    // A Folk holding the skill gets the start, not you (build .587).
    const folk = folkOn(sk.id);
    if (folk !== undefined) return esc(t('MOD_VOY_CLOCK_WHY_FOLK', { folk: folk.name, skill: sk.name }));
    if ((action.level ?? 0) > sk.level) return esc(t('MOD_VOY_PLAN_REFUSE_LEVEL', { skill: sk.name, level: action.level }));
    if ((action.abyssalLevel ?? 0) > (sk.abyssalLevel ?? 0)) return esc(t('MOD_VOY_PLAN_REFUSE_ABYSSAL', { skill: sk.name, level: action.abyssalLevel }));
    // A dig site digs only with a map that has charges and a tool picked (Archaeology.canExcavate).
    if (sk.id === 'melvorAoD:Archaeology' && !sk.canExcavate(action)) return esc(t('MOD_VOY_PLAN_REFUSE_DIG', { name: action.name }));
    return undefined;
  };
  const refusal = (fn) => { try { return fn(); } catch (e) { log('arrival check failed', e); return undefined; } };
  /** A reason as a sentence of its own: first letter up (build .386; CSS ::first-letter bit a name's first letter). */
  const capFirst = (s) => (typeof s === 'string' ? s.charAt(0).toUpperCase() + s.slice(1) : s);
  /** A refusal's words without its marks and icons, for a tooltip and a toast. */
  const plainWhy = (html) => { const d = document.createElement('div'); d.innerHTML = capFirst(String(html ?? '')); return d.textContent.trim(); };
  /** What can be started on arrival: [{ value, label, media?, why? }], 'none' first; `why`: the game would refuse it. */
  const arrivalOptions = () => {
    const out = [{ value: 'none', label: t('MOD_VOY_PLAN_ARRIVAL_NONE') }];
    const a = target?.arrival;
    if (a?.kind === 'action' && a.action !== undefined && startable(a.skillId)) {
      const sk = game.skills.getObjectByID(a.skillId);
      out.push({ value: 'go', label: t('MOD_VOY_PLAN_ARRIVAL_ACTION', { skill: sk?.name ?? a.skillId, name: a.action.name ?? a.action.id }), media: a.action.media ?? sk?.media, why: refusal(() => actionRefusal(sk, a.action)) });
    } else if (a?.kind === 'area' && isDungeon(a.area)) {
      out.push({ value: 'go', label: t('MOD_VOY_PLAN_ARRIVAL_DUNGEON', { name: a.area.name }), media: a.area.media, why: refusal(() => areaRefusal(a.area)) });
    } else if (a?.kind === 'area' && isFightArea(a.area)) {
      const seen = new Set();
      for (const m of a.area.monsters ?? []) {
        if (m === undefined || seen.has(m.id)) continue;
        seen.add(m.id);
        out.push({ value: `m:${m.id}`, label: t('MOD_VOY_PLAN_ARRIVAL_FIGHT', { name: m.name }), media: m.media, why: refusal(() => monsterRefusal(m, a.area)) });
      }
    }
    return out;
  };
  /** The pick in force: the chosen one when the game allows it, else the first it allows, else 'none'. */
  const arrivalNow = (opts = arrivalOptions()) => {
    const ok = opts.filter((o) => o.why === undefined);
    return ok.some((o) => o.value === arrivalPick) ? arrivalPick : (ok[1]?.value ?? 'none');
  };
  /** The refusal to flag under the verdict: the chosen pick's, or the first one's when every choice is refused. */
  const arrivalWarning = (opts) => {
    const asked = opts.find((o) => o.value === arrivalPick && o.why !== undefined);
    if (asked !== undefined) return asked;
    const rest = opts.slice(1);
    return rest.length > 0 && rest.every((o) => o.why !== undefined) ? rest[0] : undefined;
  };
  const arrive = () => {
    const pick = arrivalNow();
    const a = target?.arrival;
    if (pick === 'none' || a === undefined) return;
    try {
      if (a.kind === 'action') {
        if (!startAction(a.skillId, a.action)) notify(t('MOD_VOY_PLAN_START_FAILED', { name: a.action.name ?? a.action.id }), 'danger');
      } else if (pick === 'go' && isDungeon(a.area)) game.combat.selectDungeon(a.area);
      else if (pick.startsWith('m:')) {
        const m = (a.area.monsters ?? []).find((x) => x?.id === pick.slice(2));
        if (m !== undefined) game.combat.selectMonster(m, a.area);
      }
    } catch (e) { log('arrival action failed', e); notify(t('MOD_VOY_PLAN_START_FAILED', { name: a.action?.name ?? a.area?.name ?? '' }), 'danger'); }
  };

  /** The arrival pick as a ship's clock choice (clock-model cleanChoice), or undefined for none. */
  const pickChoice = () => {
    const pick = arrivalNow();
    const a = target?.arrival;
    if (pick === 'none' || a === undefined) return undefined;
    if (a.kind === 'action' && a.action !== undefined) return { k: 'skill', skill: a.skillId, action: a.action.id };
    if (pick === 'go' && isDungeon(a.area)) return { k: 'dungeon', area: a.area.id };
    if (pick.startsWith('m:')) return { k: 'fight', area: a.area.id, monster: pick.slice(2) };
    return undefined;
  };

  // ---- Set off -----------------------------------------------------------------------------------------------------
  const notify = (text, kind = 'success') => {
    try {
      const media = ctx.getResourceUrl('assets/ship_stores.webp');
      if (kind === 'danger') game.notifications.createErrorNotification('voyage:plan', text);
      else game.notifications.createSuccessNotification('voyage:plan', text, media);
    } catch {}
  };
  /** Loads at the player's place from the bank, best food then fuel, up to the stores limit (the stores block's Load). */
  const loadHere = () => {
    const st = state.stores;
    for (const x of st.loadable()) { try { st.load(x.item, x.qty); } catch (e) { log('plan loading failed', e); } }
  };
  /**
   * What a trip still has to do as it sets off, in a form the save keeps: a wait for a storm to pass may outlive a reload
   * (voyage-clock.mjs `waiting`). { load (load here first), to (the target as a recent place), home?, cross? (through
   * the portal: { dir, to }) }; departed() does it.
   */
  const departOf = (load, cross) => {
    const { home, ...rest } = target;
    const to = model.recentEntry({ ...rest, pick: arrivalPick });
    return { ...(load ? { load: true } : {}), ...(to === undefined ? {} : { to }), ...(home === true ? { home: true } : {}), ...(cross === undefined ? {} : { cross: { dir: cross.dir, to: cross.to } }) };
  };
  /** The voyage of `d` (departOf) set off after its wait: the plan is done with, and a crossing goes on at the portal. */
  const departed = (d) => {
    const e = model.cleanRecentEntry(d?.to);
    if (e === undefined) return;
    const now = target === undefined ? undefined : model.recentEntry({ ...target, home: undefined });
    const same = now !== undefined && model.sameRecent(now, e);
    const go = same ? target : { ...targetOf(e), ...(d.home === true ? { home: true } : {}) };
    remember(go);
    if (d.cross !== null && typeof d.cross === 'object' && (d.cross.dir === 'in' || d.cross.dir === 'out')) {
      setPending({ target: go, pick: e.pick, dir: d.cross.dir, to: d.cross.to === 'abyss' ? 'abyss' : undefined, timed: true, began: state.clock?.began?.() });
    }
    // Another place planned meanwhile stays planned.
    if (same) target = undefined;
    try { game.cartography.render(); } catch {}
    refresh();
  };
  const sail = () => {
    const plan = compute();
    if (plan?.cross !== undefined) { sailCross(plan); return; }
    if (plan?.path === undefined || !plan.split.ok || plan.refused !== undefined || !owned() || !(plan.costs?.checkIfOwned() ?? true)) return;
    const name = target.name;
    // Timed travel (phase 5a): the whole route becomes one voyage, loading at the planned stops, the pick started on
    // arrival, then what you were doing (voyage-clock.mjs). It goes through the one Set off popup, the map's Travel's
    // (build .386; the user, 21 Oct 2026: the block's own Set off skipped berths, careening, the purse, the storm wait
    // and the arrival picks, and sailed through a storm without a word).
    const clock = state.clock;
    if (clock?.on?.() === true && typeof clock.confirmSetOff === 'function') {
      const loads = plan.split.legs.filter((leg) => leg.load !== undefined).map((leg) => leg.to);
      clock.confirmSetOff(plan.path, () => sailLegs(plan, name), undefined, {
        name,
        loads,
        split: plan.split,
        prefer: pickChoice(),
        depart: departOf(plan.split.depart !== undefined),
        started: () => {
          remember(target);
          if (plan.split.depart !== undefined) loadHere();
          target = undefined;
          try { game.cartography.render(); } catch {}
          refresh();
        },
      });
      return;
    }
    sailLegs(plan, name);
  };
  /**
   * The map's Travel to the planned place keeps the plan (build .420, the user: "inherit those actions when clicking
   * the 'Show on the map' and then 'Travel' buttons"): the clock's Set off `extra`, or undefined for a trip elsewhere.
   * The On arrival pick goes first. On the plan's own route, when the block's Set off could sail it (Navigator's
   * Charts, the stores, the costs), its stops apply too, loading here first as that Set off does. Setting off clears
   * the plan.
   */
  const forTravel = (path) => {
    if (!open() || target === undefined) return undefined;
    const plan = compute();
    const how = P.travelHandover(target.hexes, path, plan?.path, state.mOf(path?.[0]));
    if (how === 'none') return undefined;
    const stops = how === 'route' && plan.split?.ok === true && plan.refused === undefined && owned() && (plan.costs?.checkIfOwned() ?? true);
    return {
      name: target.name,
      ...(stops ? { loads: plan.split.legs.filter((leg) => leg.load !== undefined).map((leg) => leg.to), split: plan.split } : {}),
      prefer: pickChoice(),
      depart: departOf(stops && plan.split.depart !== undefined),
      started: () => {
        remember(target);
        if (stops && plan.split.depart !== undefined) loadHere();
        target = undefined;
        try { game.cartography.render(); } catch {}
        refresh();
      },
    };
  };
  /**
   * The map's Travel with Timed travel off (the user, 3 Nov 2026: "can we fix this too?"): to the planned place it
   * keeps the plan as the timed one does. On the plan's own route, when its Set off could sail it, it sails as that
   * Set off does (the stops, the pick on arrival); on another route to a planned hex the map's Travel goes, then the
   * pick starts there. `travel` is the map's own Travel. True once it went (the plan cleared on arrival); undefined
   * for a trip elsewhere, which is left to the caller.
   */
  const travelInstant = (path, travel) => {
    if (!open() || target === undefined) return undefined;
    const plan = compute();
    const how = P.travelHandover(target.hexes, path, plan?.path, state.mOf(path?.[0]));
    if (how === 'none') return undefined;
    if (how === 'route' && plan.split?.ok === true && plan.refused === undefined && owned() && (plan.costs?.checkIfOwned() ?? true)) {
      sailLegs(plan, target.name);
      return true;
    }
    const dest = path[0];
    const name = target.name;
    remember(target);
    travel();
    // Refused or stopped short (the stores, the purse, a berth): the plan stays for another try.
    if (live()?.playerPosition !== dest) return true;
    log(`travelled to ${name} by the map`);
    notify(t('MOD_VOY_PLAN_ARRIVED', { name }));
    arrive();
    target = undefined;
    refresh();
    return true;
  };
  /**
   * The instant way (Timed travel off): leg by leg through movePlayer, loading here first and at the planned stops.
   * `then` (a plan through the portal): called at the leg's end instead of the arrival, the plan handed to it.
   */
  const sailLegs = (plan, name, then) => {
    const cart = game.cartography;
    remember(then === undefined ? target : pending?.target ?? target);
    if (plan.split.depart !== undefined) loadHere();
    for (const leg of plan.split.legs) {
      const path = P.legPath(plan.walk, leg.from, leg.to, plan.path.voyageModes);
      try { cart.movePlayer(path, false); } catch (e) { log('plan leg failed', e); }
      if (cart.activeMap?.playerPosition !== plan.walk[leg.to]) {
        notify(t('MOD_VOY_PLAN_STOPPED', { at: at(cart.activeMap?.playerPosition ?? plan.walk[leg.from]) }), 'danger');
        // A crossing stopped short keeps its plan in the block, to be set off again from here.
        if (then !== undefined && pending !== undefined) { target = pending.target; arrivalPick = pending.pick; setPending(undefined); }
        try { cart.render(); } catch {}
        refresh();
        return;
      }
      if (leg.load !== undefined) loadHere();
    }
    try { cart.render(); } catch {}
    if (then !== undefined) { log(`sailed to the portal in ${plan.split.legs.length} leg(s)`); target = undefined; then(); return; }
    log(`sailed to ${name} in ${plan.split.legs.length} leg(s)`);
    notify(t('MOD_VOY_PLAN_ARRIVED', { name }));
    arrive();
    target = undefined;
    refresh();
  };

  // ---- Set off through the portal ---------------------------------------------------------------------------------
  /**
   * A crossing under way, until it is through the portal: { target, pick, dir, to, timed, began } (timed: the near leg is
   * a Timed travel voyage, so its end is heard through the state listeners; `began` tells that voyage from another). A
   * timed one is kept in the save too (record.crossing, voyage-model cleanCrossing); the others are over in one go.
   */
  let pending;
  const setPending = (go) => {
    pending = go;
    const r = record();
    if (r === undefined) return;
    let kept = null;
    if (go?.timed === true) {
      const { home, ...rest } = go.target;
      kept = model.cleanCrossing({ to: model.recentEntry({ ...rest, pick: go.pick }), home, dir: go.dir, m: go.to, began: go.began });
    }
    r.crossing = kept;
  };
  /** The crossing the save was made in, taken up again as the character loads: before time away is played out. */
  ctx.onCharacterLoaded?.(() => {
    try {
      const c = model.cleanCrossing(record()?.crossing);
      if (c === null) return;
      const go = { ...targetOf({ ...c.to, name: recentName(c.to) }), ...(c.home ? { home: true } : {}) };
      setPending({ target: go, pick: c.to.pick, dir: c.dir, to: c.m, timed: true, began: c.began });
      log(`crossing to ${go.name} taken up again`);
    } catch (e) { log('crossing not taken up again', e); }
  });
  // Its voyage may have ended while you were away, or in the moment before the save.
  ctx.onInterfaceReady?.(() => { if (pending?.timed === true) { clearTimeout(crossTimer); crossTimer = setTimeout(continueCross, 0); } });
  const crossOk = (plan) => plan.cross.failed === undefined && plan.split.ok && plan.refused === undefined && owned() && (plan.costs?.checkIfOwned() ?? true);
  /** Set off on a plan through the portal: the near leg (the Set off popup with Timed travel), then continueCross. */
  const sailCross = (plan) => {
    if (!crossOk(plan)) return;
    const X = plan.cross;
    const go = { target, pick: arrivalPick, dir: X.dir, to: X.to };
    const near = X.near;
    const portal = portalNames(X).from;
    if (near === undefined) {
      // By the portal already: the step, then the far side.
      setPending(go);
      remember(target);
      target = undefined;
      refresh();
      continueCross();
      return;
    }
    const clock = state.clock;
    if (clock?.on?.() === true && typeof clock.confirmSetOff === 'function') {
      const loads = near.split.legs.filter((leg) => leg.load !== undefined).map((leg) => leg.to);
      clock.confirmSetOff(near.path, () => { setPending(go); sailLegs(near, portal, continueCross); }, undefined, {
        name: portal,
        loads,
        split: near.split,
        depart: departOf(near.split.depart !== undefined, go),
        started: () => {
          remember(go.target);
          if (near.split.depart !== undefined) loadHere();
          setPending({ ...go, timed: true, began: clock.began?.() });
          target = undefined;
          try { game.cartography.render(); } catch {}
          refresh();
        },
      });
      return;
    }
    setPending(go);
    sailLegs(near, portal, continueCross);
  };
  let crossRetries = 0;
  let crossTimer;
  let crossStepping = false;
  /**
   * What a crossing under way does next (plan-model crossNext): waits while a voyage runs or the game catches up time
   * away, steps through by the portal (abyss.mjs step, which says why when it refuses: the plan then stays in the block
   * to try again), plans and sails the rest once across, or is given up when the voyage stopped short elsewhere.
   */
  const continueCross = () => {
    const go = pending;
    if (go === undefined || crossStepping) return;
    const a = state.abyss;
    if (a === undefined) { setPending(undefined); return; }
    let offline = false;
    try { offline = game._isInOnlineLoop === false; } catch {}
    let near = false;
    try { near = a.portalHere() === go.dir; } catch {}
    const next = P.crossNext({ pending: go, running: state.clock?.running?.() === true, offline, m: state.mapM?.(), near });
    if (next === 'wait') {
      if (offline && crossRetries++ < 600) { clearTimeout(crossTimer); crossTimer = setTimeout(continueCross, 1000); }
      return;
    }
    crossRetries = 0;
    if (next === 'drop') {
      setPending(undefined);
      log('crossing given up: the voyage stopped short of the portal');
      // The plan goes back to the block, unless another was made meanwhile, and says so.
      if (target === undefined) {
        target = go.target;
        arrivalPick = go.pick;
        notify(t('MOD_VOY_PLAN_CROSS_SHORT', { name: target.name }), 'danger');
      }
      refresh();
      return;
    }
    if (next === 'on') { setPending(undefined); onOtherSide(go); return; }
    crossStepping = true;
    Promise.resolve().then(() => a.step(go.dir)).then((ok) => {
      setPending(undefined);
      if (ok === true && state.mapM?.() === go.to) { onOtherSide(go); return; }
      // Refused (a raid, a hull hauled out): step() said why; the plan waits in the block.
      target = go.target;
      arrivalPick = go.pick;
      refresh();
    }).catch((e) => { setPending(undefined); log('portal step failed', e); target = go.target; arrivalPick = go.pick; refresh(); })
      .finally(() => { crossStepping = false; });
  };
  /** Through the portal: the rest of the way planned on this map and sailed, or left in the block with its reason. */
  const onOtherSide = (go) => {
    target = go.target;
    arrivalPick = go.pick;
    planMemo = undefined;
    routeMemo = undefined;
    const name = target.name;
    let plan;
    try { plan = compute(); } catch (e) { log('far leg plan failed', e); }
    if (plan?.why === 'here') {
      log(`through the portal at ${name}`);
      notify(t('MOD_VOY_PLAN_ARRIVED', { name }));
      arrive();
      target = undefined;
      refresh();
      return;
    }
    if (plan !== undefined && plan.cross === undefined && plan.path !== undefined && plan.split?.ok === true && plan.refused === undefined && owned() && (plan.costs?.checkIfOwned() ?? true)) {
      sailOn(plan, name);
      return;
    }
    notify(t('MOD_VOY_PLAN_CROSS_WAITS', { name }), 'danger');
    refresh();
  };
  /**
   * The far leg set off without asking again: with Timed travel a voyage with the arrival pick as its start (the Set
   * off popup only when storms lie ahead, for its wait, or when the clock refuses), else leg by leg.
   */
  const sailOn = (plan, name) => {
    const clock = state.clock;
    if (clock?.on?.() !== true) { sailLegs(plan, name); return; }
    let storms = false;
    try { storms = (clock.routeInfo(plan.path)?.storms?.length ?? 0) > 0; } catch (e) { log('far leg storms failed', e); }
    const choice = pickChoice();
    const loads = plan.split.legs.filter((leg) => leg.load !== undefined).map((leg) => leg.to);
    if (!storms && typeof clock.setOff === 'function' && clock.setOff({ path: plan.path, name, chain: choice === undefined ? [] : [choice], loads })) {
      remember(target);
      if (plan.split.depart !== undefined) loadHere();
      target = undefined;
      try { game.cartography.render(); } catch {}
      refresh();
      return;
    }
    sail();
  };
  // A Timed travel voyage to the portal ends: the crossing goes on once the voyage's own ending is done.
  try {
    state.listeners?.push?.(() => {
      if (pending?.timed !== true) return;
      if (state.clock?.running?.() === true) {
        // Another course set: the way to the portal is given up with the voyage it belonged to.
        if (state.clock.began?.() !== pending.began) { setPending(undefined); log('crossing given up: another course set'); }
        return;
      }
      clearTimeout(crossTimer);
      crossTimer = setTimeout(continueCross, 0);
    });
  } catch (e) { log('crossing listener failed', e); }

  // ---- Navigator's Charts ------------------------------------------------------------------------------------------
  const pitch = () => game.items.getObjectByID('voyage:Pitch');
  const atPort = () => state.stores?.loadingHere?.()?.place === 'port';
  const navCosts = () => {
    const costs = new Costs(game);
    costs.addCurrency(game.gp, P.NAVIGATOR.gp);
    for (const { id, quantity } of P.NAVIGATOR.items) { const it = game.items.getObjectByID(id); if (it !== undefined) costs.addItem(it, quantity); }
    return costs;
  };
  const navBlocker = () => {
    if (!usable()) return 'owned';
    const items = {};
    for (const { id } of P.NAVIGATOR.items) { const it = game.items.getObjectByID(id); items[id] = it === undefined ? 0 : game.bank.getQty(it); }
    return P.navigatorBlocker({ owned: owned(), level: skill().level, atPort: atPort(), gp: game.gp.amount, items });
  };
  const buy = () => {
    if (navBlocker() !== undefined) return;
    const costs = navCosts();
    if (!costs.checkIfOwned()) return;
    // Asks first, by the game's shop-confirm setting (build .386; the user, 21 Oct 2026: 300,000 GP went at once).
    // The charts' own art on top (build .398): the cover map drew nothing at the popup's 64 px (the user, 22 Oct 2026).
    helpLayout.confirmBuy({ name: t('MOD_VOY_PLAN_NAV_TITLE'), picture: ctx.getResourceUrl('assets/sea_chart.webp'), didRender: state.popupDidRender, costs, num: shortNumber }, () => buyNow(costs));
  };
  const buyNow = (costs) => {
    if (navBlocker() !== undefined || !costs.checkIfOwned()) return;
    costs.consumeCosts();
    skill().record.navigator = true;
    log('Navigator\'s Charts bought');
    notify(t('MOD_VOY_PLAN_NAV_BOUGHT'));
    refresh();
  };

  // ---- the block ---------------------------------------------------------------------------------------------------
  const refresh = () => { const s = skill(); if (s !== undefined) s.renderQueue.page = true; };
  const section = (html) => `<div class="voyage-section">${html}</div>`;
  /** "(you have …)" in a full-width bracket (Chinese, Japanese), which brings its own space: no word space or margin. */
  const wideBracket = () => t('MOD_VOY_PAGE_HAVE', { count: '' }).startsWith('（');
  // A cost as the Voyage page writes it (the UI/UX scan, 15 Dec 2026): the amount green or red, what you have in the tooltip.
  const costIcon = (media, need, have, title, itemId, named = false) => {
    const tip = `${title}${wideBracket() ? '' : ' '}${t('MOD_VOY_PAGE_HAVE', { count: shortNumber(have) })}`;
    return `<span class="voyage-cost${named ? ' voyage-cost-cell' : ''}" title="${esc(tip)}"${itemId ? ` data-tip-item="${esc(itemId)}"` : ` data-tip-media="${esc(media)}"`}><img src="${media}" alt="">`
      + `<b class="${have >= need ? 'voyage-cost-ok' : 'text-danger'}">${shortNumber(need)}</b>${named && itemId ? `<span class="voyage-cost-name">${esc(title)}</span>` : ''}</span>`;
  };
  const amounts = (food, fuel) => state.stores?.amounts?.(food, fuel) ?? '';
  const stopName = (hex, place) => {
    const poi = hex.pointOfInterest;
    const name = poi !== undefined && poi.isDiscovered ? poi.name : t(`MOD_VOY_STORES_PLACE_${String(place).toUpperCase()}`);
    return `${name} ${at(hex)}`;
  };
  const hexesText = (n) => t(n === 1 ? 'MOD_VOY_HEXES_ONE' : 'MOD_VOY_HEXES_MANY', { count: `${n}` });
  const loadText = (l) => {
    const food = l.used.filter((u) => u.kind === 'food').reduce((s, u) => s + u.added, 0);
    const fuel = l.used.filter((u) => u.kind === 'fuel').reduce((s, u) => s + u.added, 0);
    return amounts(food, S.roundFuel(fuel));
  };
  /** A route's hexes as the Route row writes them; counts of zero drop out ("1 fast travel hop", not "0 on land · 0 at sea · 1 fast travel hop"; the UI/UX review). */
  const routeBits = (c) => {
    const parts = [];
    if (c.land > 0 || (c.sea === 0 && c.hops === 0 && !(c.portage > 0))) parts.push(`<span class="voyage-plan-bit"><i class="fa fa-shoe-prints"></i>${esc(t('MOD_VOY_PLAN_LAND', { count: `${c.land}` }))}</span>`);
    if (c.sea > 0) parts.push(`<span class="voyage-plan-bit"><i class="fa fa-water"></i>${esc(t('MOD_VOY_PLAN_SEA', { count: `${c.sea}` }))}</span>`);
    if (c.portage > 0) parts.push(`<span class="voyage-plan-bit"><i class="fa fa-ship"></i>${esc(t('MOD_VOY_PORTAGE_CHIP', { count: `${c.portage}` }))}</span>`);
    if (c.hops > 0) parts.push(`<span class="voyage-plan-bit"><i class="fa fa-ship"></i>${esc(t(c.hops === 1 ? 'MOD_VOY_PLAN_HOP' : 'MOD_VOY_PLAN_HOPS', { count: `${c.hops}` }))}</span>`); // one hop, singular (.308, A-23)
    return parts.join('');
  };
  /** The two portals of a crossing in the player's language: `from` the one you step through, `to` the one you come out of. */
  const portalNames = (X) => {
    let n = {};
    try { n = state.abyss.names(); } catch {}
    return X.dir === 'in' ? { from: n.portal ?? '', to: n.gate ?? '' } : { from: n.gate ?? '', to: n.portal ?? '' };
  };
  /** One leg of a crossing as its map's row: its hexes, its time with Timed travel, its price. */
  const legValue = (leg, times) => {
    const price = [];
    try {
      for (const { currency, quantity } of leg.costs?.getCurrencyQuantityArray?.() ?? []) if (quantity > 0) price.push(costIcon(currency.media, quantity, currency.amount, currency.name));
      for (const { item, quantity } of leg.costs?.getItemQuantityArray?.() ?? []) if (quantity > 0) price.push(costIcon(item.media, quantity, game.bank.getQty(item), item.name, item.id));
    } catch {}
    let time = '';
    try { if (times.ms > 0) time = `<span class="voyage-plan-bit">${helpLayout.timeHtml(state.clock.duration(times.ms))}</span>`; } catch {}
    return routeBits(leg.counts) + time + price.join('');
  };
  /**
   * The ledger's rows for a plan through the portal: this map's leg under its map's name, the portal, the other map's
   * leg (an estimate, said under it). `row(label, value)` is the ledger's.
   */
  const crossRows = (X, row) => {
    const n = portalNames(X);
    let out = '';
    if (X.near !== undefined) out += row(mapName(X.from), legValue(X.near, X.nearTimes));
    out += row(t('MOD_VOY_PLAN_ROW_PORTAL'), `<span><i class="fa fa-circle-notch text-info mr-1" aria-hidden="true"></i>${esc(t('MOD_VOY_PLAN_PORTAL_STEP', { from: n.from, to: n.to }))}</span>`);
    if (X.far !== undefined) out += row(mapName(X.to), legValue(X.far, X.farTimes) + `<div class="voyage-plan-by-note text-muted">${esc(t('MOD_VOY_PLAN_CROSS_ESTIMATE'))}</div>`);
    return out;
  };
  /** Two legs' spoilage ({ food, fuel }) added up; undefined when neither loses anything. */
  const addRot = (a, b) => (a === undefined && b === undefined ? undefined : { food: (a?.food ?? 0) + (b?.food ?? 0), fuel: (a?.fuel ?? 0) + (b?.fuel ?? 0) });
  const VERDICT = { food: 'FOOD', fuel: 'FUEL', ashore: 'ASHORE', deep: 'HULL', hull: 'HULL', hullAshore: 'HULL', noway: 'NOWAY', uncharted: 'UNCHARTED', here: 'HERE' };

  /** Navigator's Charts for sale: drawn in the Ship block's Shipwright row since build .205 (was under the plan). */
  const navHtml = () => {
    if (owned()) return '';
    const why = navBlocker();
    const costs = [costIcon(game.gp.media, P.NAVIGATOR.gp, game.gp.amount, game.gp.name, undefined, true)];
    for (const { id, quantity } of P.NAVIGATOR.items) { const it = game.items.getObjectByID(id); if (it !== undefined) costs.push(costIcon(it.media, quantity, game.bank.getQty(it), it.name, it.id, true)); }
    // A cost short says nothing more (the user, 7 Dec 2026): the red amount says it. The level line only while below it.
    const reason = why === 'level' ? t('MOD_VOY_PLAN_NAV_WHY_LEVEL', { level: `${P.NAVIGATOR.level}` }) : why === 'port' ? t('MOD_VOY_PLAN_NAV_WHY_PORT') : '';
    // The Ship block's one sub-heading look (.309, scan A-19/A2-10); one line for what the charts do (the UI/UX scan).
    return section(`<div class="voyage-big-head my-0"><i class="fa fa-map mr-2" aria-hidden="true"></i>${esc(t('MOD_VOY_PLAN_NAV_TITLE'))}</div>` +
      `<div class="mb-2" title="${esc(t('MOD_VOY_PLAN_NAV_NEED', { level: `${P.NAVIGATOR.level}` }))}">${esc(t('MOD_VOY_PLAN_NAV_SHORT'))}</div>` +
      `<div class="voyage-cost-cells">${costs.join('')}</div>` +
      (why === undefined
        ? `<div class="voyage-hold-main"><button type="button" class="btn btn-success" data-voyage-plan="buy">${esc(t('MOD_VOY_PLAN_NAV_BUY'))}</button></div>`
        : reason === '' ? '' : `<div class="text-warning mt-2">${esc(reason)}</div>`));
  };

  const html = () => {
    if (!open()) return '';
    // The empty block gives a way to a plan: the journal's pages have Plan voyage (.308, scan A-06/A2-09).
    if (target === undefined) return homeSection() + recentSection() + section(`<div class="voyage-empty text-muted">${esc(t('MOD_VOY_PLAN_EMPTY'))}</div><div class="voyage-hold-main"><button type="button" class="btn btn-outline-info" data-voyage-plan="journal">${esc(t('MOD_VOY_PLAN_OPEN_JOURNAL'))}</button></div>`); // the one empty-state form (.309, scan A-21)
    const plan = compute();
    const media = target.media ? `<img class="voyage-plan-icon mr-2" src="${esc(target.media)}" alt="">` : '';
    // Through the portal (the Abyss): the far leg's end is where you are headed, the near leg's only the portal.
    const X = plan.cross;
    const shownDest = X === undefined ? plan.dest : X.far?.dest;
    // Not after a bare hex: its name already is the coordinates (.308, scan A2-17).
    const destAt = shownDest !== undefined && !nb(target.name).endsWith(at(shownDest)) ? ` <span class="text-muted">${at(shownDest)}</span>` : '';
    let out = section(`<div class="voyage-row"><div class="d-flex align-items-center">${media}<div><small class="text-muted d-block">${esc(t('MOD_VOY_PLAN_TO'))}</small><b>${esc(nb(target.name))}</b>${destAt}</div></div>` +
      `<button type="button" class="btn btn-sm btn-outline-info" data-voyage-plan="clear">${esc(t('MOD_VOY_PLAN_CLEAR'))}</button></div>`);
    if (plan.path === undefined && (X === undefined || X.failed !== undefined)) {
      // Uncharted: where to survey, with the map; a target with no hex on this map says so (.309, scan A2-27).
      const onMap = target.hexes.map((h) => liveHex(h.q, h.r, h.m)).filter((h) => h !== undefined);
      let verdict = t(`MOD_VOY_PLAN_VERDICT_${VERDICT[plan.why] ?? 'NOWAY'}`);
      let more = '';
      if (X !== undefined) {
        // Through the portal with no way on one side: the verdict, and which side it is.
        const n = portalNames(X);
        more = `<div class="text-muted mt-1">${esc(t('MOD_VOY_PLAN_CROSS_VIA', { portal: n.from, map: mapName(X.failed === 'near' ? X.from : X.to) }))}</div>`;
      } else if (plan.why === 'uncharted' && onMap.length > 0) {
        verdict = t('MOD_VOY_PLAN_VERDICT_UNCHARTED_AT', { at: at(onMap[0]) });
        more = `<div class="voyage-plan-buttons mt-2"><button type="button" class="btn btn-outline-info" data-voyage-plan="map">${esc(t('MOD_VOY_PLAN_SHOW_MAP'))}</button></div>`;
      } else if (onMap.length === 0 && target.hexes.length > 0) verdict = t('MOD_VOY_PLAN_VERDICT_OFF_MAP', { name: target.name });
      out += section(`<div class="font-w600 ${plan.why === 'here' ? 'text-success' : 'text-danger'}">${esc(verdict)}</div>${more}`);
      return out;
    }
    // The plan as a small ledger (the user, build .124: "give some love to that text"): a label, then the value;
    // food, fuel and hull read "now → on arrival", amber or red when they arrive low.
    const c = plan.counts;
    const sp = plan.split;
    const row = (label, value) => `<div class="voyage-plan-label">${esc(label)}</div><div class="voyage-plan-value">${value}</div>`;
    const icon = (path, alt) => `<img class="voyage-plan-ico" src="${ctx.getResourceUrl(path)}" alt="${esc(alt)}">`;
    const arrow = `<span class="voyage-plan-arrow" aria-hidden="true">→</span>`;
    // The arrow and the value after it wrap as one, so the arrow never ends a line.
    const then = (html) => `<span class="voyage-plan-then">${arrow}${html}</span>`;
    const tone = (v, low) => (v <= 0 ? 'text-danger' : v < low ? 'text-warning' : '');
    // The route choice (round 4): the ship rules' own; the pressed one filled, the game's cheapest way by default.
    const choices = P.routeChoices({ rules: state.ship?.enabled?.() === true, timed: state.clock?.on?.() === true });
    const by = routeBy();
    const BY_LABEL = { cheap: 'MOD_VOY_PLAN_BY_CHEAP', fast: 'MOD_VOY_PLAN_BY_FAST', hexes: 'MOD_VOY_PLAN_BY_HEXES' };
    const BY_SAME = { fast: 'MOD_VOY_PLAN_BY_SAME_FAST', hexes: 'MOD_VOY_PLAN_BY_SAME_HEXES' };
    const byNote = by !== 'cheap' && plan.same === true ? `<div class="voyage-plan-by-note text-muted">${esc(t(BY_SAME[by]))}</div>` : '';
    let rows = choices.length === 0 ? '' : row(t('MOD_VOY_PLAN_ROW_BY'), `<div class="voyage-plan-by" role="group" aria-label="${esc(t('MOD_VOY_PLAN_ROW_BY'))}">${choices.map((c) =>
      `<button type="button" class="btn btn-sm btn-outline-info${c === by ? ' active' : ''}" lang="${esc(typeof setLang === 'string' ? setLang : 'en')}" aria-pressed="${c === by}" data-voyage-plan="by" data-by="${c}">${esc(t(BY_LABEL[c]))}</button>`).join('')}</div>${byNote}`);
    const clock = state.clock;
    let stepMs;
    let hungry = { gp: 0, ap: 0, hexes: 0 };
    if (X !== undefined) {
      // Through the portal: one row per map (its way, price and time), the portal's row between them; the Time and
      // Cost rows below are the totals.
      rows += crossRows(X, row);
      if (clock?.on?.() === true) {
        const ms = X.nearTimes.ms + X.farTimes.ms;
        hungry = ['gp', 'ap', 'hexes'].reduce((h, k) => ({ ...h, [k]: X.nearTimes.hungry[k] + X.farTimes.hungry[k] }), {});
        try { rows += row(t('MOD_VOY_PLAN_ROW_TIME'), `${helpLayout.timeHtml(clock.duration(ms))}<span class="text-muted ml-2">${esc(t('MOD_VOY_CLOCK_ARRIVE_AT', { time: clock.clockAt(Date.now() + ms) }))}</span>`); } catch (e) { log('plan time failed', e); }
      }
    } else rows += row(t('MOD_VOY_PLAN_ROW_ROUTE'), routeBits(c));
    // Timed travel (phase 5a): how long the route takes and when you arrive.
    if (X === undefined && clock?.on?.() === true) {
      try {
        const info = clock.routeInfo(plan.path);
        const ms = info.ms;
        stepMs = info.stepMs;
        // Hexes walked hungry cost more GP: counted in the Cost row, as Set off counts them.
        hungry = { gp: info.hungryGp ?? 0, ap: info.hungryAp ?? 0, hexes: info.plan?.plan?.hungry?.length ?? 0 };
        rows += row(t('MOD_VOY_PLAN_ROW_TIME'), `${helpLayout.timeHtml(clock.duration(ms))}<span class="text-muted ml-2">${esc(t('MOD_VOY_CLOCK_ARRIVE_AT', { time: clock.clockAt(Date.now() + ms) }))}</span>`);
      } catch (e) { log('plan time failed', e); }
    }
    const legs = [];
    // Through the portal the stops of both legs, in order; the far leg's loading where you arrive is a stop there.
    const stopsOf = (p, first) => {
      if (p?.split === undefined) return;
      if (p.split.depart !== undefined) {
        legs.push(first ? `<li>${esc(t('MOD_VOY_PLAN_DEPART'))} <span class="text-success d-block">${esc(loadText(p.split.depart))}</span></li>`
          : `<li>${esc(t('MOD_VOY_PLAN_STOP', { place: stopName(p.walk[0], p.split.depart.place) }))} <span class="text-success d-block">${esc(loadText(p.split.depart))}</span></li>`);
      }
      p.split.legs.forEach((leg) => {
        if (leg.load !== undefined) legs.push(`<li>${esc(t('MOD_VOY_PLAN_STOP', { place: stopName(p.walk[leg.to], leg.load.place) }))} <span class="text-success d-block">${esc(loadText(leg.load))}</span></li>`);
      });
    };
    if (X === undefined) stopsOf(plan, true);
    else { stopsOf(X.near, true); stopsOf(X.far, false); }
    rows += row(t('MOD_VOY_PLAN_ROW_STOPS'), legs.length === 0 ? `<span class="text-muted">${esc(t('MOD_VOY_PLAN_ONE_GO'))}</span>` : `<ol class="voyage-plan-legs mb-0">${legs.join('')}</ol>`);
    // Costs: the game's travel costs (on the Abyss its pieces first and GP for the rest, land.mjs).
    const costParts = [];
    const apc = state.apCurrency?.();
    try {
      for (const { currency, quantity } of plan.costs?.getCurrencyQuantityArray() ?? []) {
        const need = quantity + (currency === game.gp ? hungry.gp : apc !== undefined && currency === apc ? hungry.ap : 0);
        if (need > 0) costParts.push(costIcon(currency.media, need, currency.amount, currency.name));
      }
      for (const { item, quantity } of plan.costs?.getItemQuantityArray() ?? []) if (quantity > 0) costParts.push(costIcon(item.media, quantity, game.bank.getQty(item), item.name, item.id));
    } catch {}
    const hungryWords = { hexes: t(hungry.hexes === 1 ? 'MOD_VOY_CLOCK_HEX_ONE' : 'MOD_VOY_CLOCK_HEX_MANY', { count: `${hungry.hexes}` }), pct: `${Math.round(S.HUNGRY_GP * 100)}` };
    const hungryNote = hungry.ap > 0 && clock?.priceText !== undefined
      ? `<div class="text-warning voyage-plan-note">${esc(t('MOD_VOY_CLOCK_HUNGRY_COST', { cost: clock.priceText({ gp: hungry.gp, ap: hungry.ap }), ...hungryWords }))}</div>`
      : hungry.gp > 0 ? `<div class="text-warning voyage-plan-note">${esc(t('MOD_VOY_CLOCK_HUNGRY_GP', { gp: shortNumber(hungry.gp), ...hungryWords }))}</div>` : '';
    // Some Abyss hexes paid in GP for want of pieces: one line says so.
    let topUpNote = '';
    try { if ((X === undefined ? [plan.path] : [X.near?.path, X.far?.path]).some((p) => p !== undefined && (state.travelPrice?.(p)?.topUp ?? 0) > 0)) topUpNote = `<div class="text-warning voyage-plan-note">${esc(t('MOD_VOY_TRAVEL_TOPUP'))}</div>`; } catch (e) { log('plan top-up line failed', e); }
    if (costParts.length > 0) rows += row(t('MOD_VOY_PLAN_ROW_COST'), costParts.join('') + topUpNote + hungryNote);
    // The stores and the hull, now and on arrival.
    const st = state.stores;
    if (st?.enabled?.() === true) {
      const have = st.stores();
      // Spoilage (4.4b): what the stores lose on the way, a timed trip only (an instant one takes no game time). The
      // floors keep every leg paid, so it only lowers what arrives.
      const rot = X !== undefined ? addRot(X.nearTimes.rot, X.farTimes.rot) : sp.ok && stepMs !== undefined ? st.spoilAhead?.(plan.path, stepMs, sp) : undefined;
      const end = !sp.ok ? undefined : rot === undefined ? sp.have : { ...sp.have, food: Math.max(0, sp.have.food - rot.food), fuel: S.roundFuel(Math.max(0, sp.have.fuel - rot.fuel)) };
      const hp = (n) => esc(t('MOD_VOY_PLAN_FOOD', { count: st.hp(n) }));
      // The Stores block's number form, with the unit (.308, scan A2-18).
      const fuel = (n) => esc(t('MOD_VOY_UNIT_FUEL', { n: st.fuelText(S.roundFuel(n)) }));
      rows += `<div></div><div class="voyage-plan-when">${esc(t(end === undefined ? 'MOD_VOY_PLAN_WHEN_NOW' : 'MOD_VOY_PLAN_WHEN'))}</div>`;
      rows += row(t('MOD_VOY_PLAN_ROW_FOOD'), `${icon('assets/ration.webp', t('MOD_VOY_PLAN_ROW_FOOD'))}${hp(have.food)}${end === undefined ? '' : then(`<span class="${tone(end.food, S.LOW.food)}">${hp(end.food)}</span>`)}`);
      rows += row(t('MOD_VOY_PLAN_ROW_FUEL'), `${icon('assets/fuel.webp', t('MOD_VOY_PLAN_ROW_FUEL'))}${fuel(have.fuel)}${end === undefined ? '' : then(`<span class="${tone(end.fuel, S.LOW.fuel)}">${fuel(end.fuel)}</span>`)}`);
      if (rot !== undefined) rows += row(t('MOD_VOY_PLAN_ROW_SPOIL'), `<span class="text-warning"><i class="fa fa-hourglass-half mr-1" aria-hidden="true"></i>${esc(t('MOD_VOY_PLAN_SPOIL', { amounts: st.spoilText(rot.food, rot.fuel) }))}</span>`);
      // One hull row per vessel that wears on the way; named when you own two (build .150).
      const sh = state.ship;
      const two = sh?.big?.() != null;
      for (const kind of ['ship', 'boat']) {
        const wear = c.wears[kind];
        if (!(wear > 0) || !sh?.enabled?.() || sh.vessel(kind) == null) continue;
        const cond = sh.cond(kind);
        const after = Math.max(0, cond - wear);
        // "Galleon hull", as the Stores block names it (.308, scan A2-19).
        const label = two ? t('MOD_VOY_PLAN_ROW_HULL_OF', { hull: capFirst(sh.hullName(sh.vessel(kind))) }) : t('MOD_VOY_PLAN_ROW_HULL');
        rows += row(label, `${icon('assets/hull_condition.webp', t('MOD_VOY_PLAN_ROW_HULL'))}${pctOf(Math.round(cond))}${then(`<span class="${after <= 0 ? 'text-danger' : after < 50 ? 'text-warning' : ''}">${pctOf(Math.round(after))}</span>`)}`);
      }
    }
    const gpOk = plan.costs?.checkIfOwned() ?? true;
    // Short of the way ashore from a hex on the way, not from where the trip ends: which hex it is.
    const shortAt = !sp.ok && sp.why === 'ashore' && sp.at !== undefined && plan.steps !== undefined && sp.at < plan.steps.length - 1 ? sp.at + 1 : undefined;
    const verdictKey = !sp.ok ? `MOD_VOY_PLAN_VERDICT_${VERDICT[sp.why] ?? 'SHORT'}` : !gpOk ? 'MOD_VOY_PLAN_VERDICT_COSTS' : owned() ? 'MOD_VOY_PLAN_VERDICT_OK' : 'MOD_VOY_PLAN_VERDICT_CLEAR';
    const good = sp.ok && gpOk && plan.refused === undefined;
    // A crew the vessels have no berths for, or a hull hauled out: the refusal is the verdict (build .386).
    const verdict = plan.refused ?? (shortAt === undefined ? t(verdictKey) : t('MOD_VOY_PLAN_VERDICT_ASHORE_AT', { hexes: hexesText(shortAt) }));
    // On arrival: what the game would refuse is flagged in amber under the verdict (a hint; Set off still goes).
    const opts = arrivalOptions();
    const pick = arrivalNow(opts);
    const warn = arrivalWarning(opts);
    // A refused pick you asked for is named; with every choice refused and none asked for, the line says nothing can
    // start rather than naming one the select doesn't show (build .587, the user).
    let warnHtml = '';
    if (warn !== undefined) {
      const asked = warn.value === arrivalPick;
      const lead = t(asked ? 'MOD_VOY_PLAN_REFUSE_WARN' : 'MOD_VOY_PLAN_REFUSE_WARN_ALL', { name: warn.label });
      warnHtml = `<div class="text-warning mb-2">${esc(lead)} ${warn.why}</div>`;
    }
    // A hull hauled out: how to sail anyway goes on its own line under the refusal (the user, 7 Dec 2026).
    const hint = plan.refused !== undefined && plan.refusedHint !== undefined ? `<span class="d-block font-w400 mt-1">${esc(plan.refusedHint)}</span>` : '';
    out += section(`<div class="font-w600 mb-2 ${good ? 'text-success' : 'text-danger'}">${esc(verdict)}${hint}</div>${warnHtml}` +
      `<div class="voyage-plan-ledger">${rows}</div>`);
    // Then the buttons: Set off green, the rest blue outline (confirm green, navigation blue).
    if (opts.length > 1) {
      // The game's own dropdown (Bootstrap's data-toggle, as the game's menus), not the browser's select: each choice
      // with its icon, the picked one shown on the toggle. A choice the game would refuse is greyed out, can't be
      // picked and says why.
      const face = (o) => `${o.media === undefined ? '<i class="fa fa-flag voyage-plan-pick-ico" aria-hidden="true"></i>' : `<img class="voyage-plan-pick-ico" src="${esc(o.media)}" alt="">`}<span>${esc(o.label)}</span>`;
      const item = (o) => o.why === undefined
        ? `<a class="dropdown-item pointer-enabled${o.value === pick ? ' active' : ''}" role="button" data-voyage-plan="pick" data-pick="${esc(o.value)}">${face(o)}</a>`
        : `<a class="dropdown-item voyage-plan-refused" role="button" aria-disabled="true" data-voyage-plan="refused" data-why="${esc(plainWhy(o.why))}" title="${esc(plainWhy(o.why))}"><span class="voyage-plan-refused-name">${face(o)}</span></a>`;
      const cur = opts.find((o) => o.value === pick) ?? opts[0];
      out += section(`<div class="font-w600 mb-1" id="voyage-plan-arrival-label">${esc(t('MOD_VOY_PLAN_ARRIVAL'))}</div>` +
        helpLayout.dropdownHtml({ id: 'voyage-plan-arrival', labelId: 'voyage-plan-arrival-label', face: face(cur), items: opts.map(item).join('') }));
    }
    const sailBtn = owned() && good ? `<button type="button" class="btn btn-success" data-voyage-plan="sail">${esc(t('MOD_VOY_PLAN_SAIL'))}</button>` : '';
    // A pair: right-aligned, the outline first and the green last.
    out += `<div class="voyage-plan-buttons"><button type="button" class="btn btn-outline-info" data-voyage-plan="map">${esc(t('MOD_VOY_PLAN_SHOW_MAP'))}</button>${sailBtn}</div>`;
    return out;
  };

  /** Opens the map on the destination with the route selected, so the map's own Travel can take you (one leg). */
  const showMap = () => {
    const plan = compute();
    // An uncharted place has no way to it yet: the map opens on the hex its verdict names.
    const dest = plan?.dest ?? (plan?.why === 'uncharted' ? target?.hexes.map((h) => liveHex(h.q, h.r, h.m)).find((h) => h !== undefined) : undefined);
    if (dest === undefined) return;
    try { state.openPage(game.pages.getObjectByID(CARTOGRAPHY_PAGE)); } catch (e) { log('plan map page failed', e); }
    setTimeout(() => {
      try {
        const cart = game.cartography;
        if (!dest.isSelected && state.routePanel?.busy?.() !== true) cart.onHexTap(dest);
        state.ship?.centreOn?.(dest);
      } catch (e) { log('plan map select failed', e); }
    }, 150);
  };

  const onClick = (e) => {
    const b = e.target instanceof Element ? e.target.closest('[data-voyage-plan]') : null;
    if (b === null) return;
    const what = b.dataset.voyagePlan;
    if (what === 'clear') { target = undefined; refresh(); }
    else if (what === 'pick') { arrivalPick = b.dataset.pick; refresh(); }
    else if (what === 'refused') state.refused?.(b.dataset.why);
    else if (what === 'by') chooseRoute(b.dataset.by);
    else if (what === 'sail') sail();
    else if (what === 'map') showMap();
    else if (what === 'buy') buy();
    else if (what === 'home') planHome();
    else if (what === 'recent') fromRecent(Number(b.dataset.i));
    else if (what === 'journal') { try { state.journal?.open({ tab: 'places' }); } catch (err) { log('journal open failed', err); } }
  };

  /** Plans a voyage to `target` and opens the Voyage page on the planner. */
  const planTo = (next) => {
    if (!open() || next === undefined || !Array.isArray(next.hexes) || next.hexes.length === 0) return false;
    // A new plan gives up a crossing under way: the voyage to the portal ends there.
    setPending(undefined);
    target = next;
    arrivalPick = next.pick;
    refresh();
    showBlock();
    return true;
  };
  /** Opens the Voyage page at the planner block. */
  const showBlock = () => {
    try { state.openPage(game.pages.getObjectByID(VOYAGE_PAGE)); } catch (e) { log('plan page failed', e); }
    state.pageLayout?.unfold('plan-block'); // a folded plan opens when a plan is set (build .203)
    scrollSoon(20);
  };
  /**
   * Scrolls to the plan, after a popup in front of it is gone: a closing one puts the page back where it was, and the
   * button that opened it in view. `left`: tenths of a second to wait for it.
   */
  const scrollSoon = (left, closed = false) => {
    setTimeout(() => {
      try {
        if (left > 0 && document.querySelector('.swal2-container') !== null) { scrollSoon(left - 1, true); return; }
        if (closed) { scrollSoon(0); return; }
        document.querySelector('#voyage-container [data-voyage="plan-block"]')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      } catch (e) { log('plan not scrolled to', e); }
    }, 100);
  };
  /** A target for a zoned action: the hexes where the journal found it, else the known hexes of its zone, else `hexes`. */
  const forAction = (skillId, action, hexes = [], name) => {
    if (!open()) return undefined;
    const known = (h) => state.knowledge?.isKnown(h) !== false;
    let to = [];
    if (action !== undefined) {
      const found = state.journal?.foundHexes?.(action.id) ?? [];
      to = found.length > 0 ? found : (state.zonesOn?.() ? (state.zoneCandidates?.(action.id) ?? []).filter(known) : []);
    }
    if (to.length === 0) to = hexes;
    return { name: name ?? action?.name ?? game.skills.getObjectByID(skillId)?.name ?? skillId, media: action?.media, hexes: to.map((h) => terrainMod.at(h, state.mOf(h))), arrival: action === undefined ? undefined : { kind: 'action', skillId, action } };
  };
  /** A target for a combat area, slayer area or dungeon: its known places on the map. */
  const forArea = (area, monster) => {
    if (!open()) return undefined;
    // Looked up on the area's own map: from the other one the way goes through the portal.
    const table = state.terrain?.for?.(state.abyss?.isAbyssArea?.(area.id) === true ? 'abyss' : undefined) ?? state.terrain;
    const places = (table?.placesFor(area.id) ?? []).filter((h) => state.knowledge?.isKnown(h) !== false);
    return { name: area.name ?? area.id, media: area.media, hexes: places.map((h) => terrainMod.at(h, state.mOf(h))), arrival: { kind: 'area', area },
      pick: monster === undefined ? undefined : `m:${monster.id}` };
  };

  // ---- home port and recent places (save v29) -------------------------------------------------------------------
  const record = () => (usable() ? skill().record : undefined);
  /** Hexes from a game hex to a saved one as the crow flies; on the other map through the portal (its step one hex). */
  const distTo = (from, h) => (state.abyss?.crossDist !== undefined ? state.abyss.crossDist(from, h) : terrainMod.mapDist(from, h));
  /** A discovered place on the map: what can be home. */
  const placeOf = (hex) => { const poi = hex?.pointOfInterest; return poi !== undefined && poi.isDiscovered === true ? poi : undefined; };
  /**
   * The home: { q, r, m, name, media, here, distance, away } (distance in hexes as the crow flies; `away` the other
   * map's name while the home is there), or undefined.
   */
  const home = () => {
    if (!open()) return undefined;
    const h = model.cleanHome(record()?.home);
    if (h === null) return undefined;
    const hex = hexOn(h.q, h.r, h.m);
    const poi = placeOf(hex);
    const from = live()?.playerPosition;
    const d = from === undefined ? undefined : distTo(from, h);
    const away = isShown(h.m) ? undefined : mapName(h.m);
    return { q: h.q, r: h.r, m: h.m, name: poi?.name ?? (hex === undefined ? `(${h.q},\u00a0${h.r})` : at(hex)), media: poi?.media,
      here: from !== undefined && terrainMod.sameHex(from, h), distance: Number.isFinite(d) ? d : undefined, away };
  };
  /** Whether the place you stand on can be made home now: 'home' (it is), true, or false (no place here). */
  const homeHere = () => {
    if (!open()) return false;
    const pos = live()?.playerPosition;
    if (placeOf(pos) === undefined) return false;
    const h = model.cleanHome(record()?.home);
    return h !== null && terrainMod.sameHex(h, pos) ? 'home' : true;
  };
  /** Makes the place you stand on home (the map panel's Make home). */
  const setHome = () => {
    if (homeHere() !== true) return false;
    const pos = live().playerPosition;
    record().home = terrainMod.at(pos, state.mOf(pos));
    notify(t('MOD_VOY_HOME_SET', { name: placeOf(pos).name }));
    log(`home set at ${at(pos)}`);
    refresh();
    try { state.onSettingsChange?.(); } catch {}
    return true;
  };
  /** Plans the way home and opens the planner. */
  const planHome = () => {
    const h = home();
    if (h === undefined || h.here) return false;
    return planTo({ name: h.name, media: h.media, hexes: [terrainMod.at(h, h.m)], home: true });
  };
  /** A saved place in the language shown now: its action or area, else the place on its one hex, else the saved words. */
  const recentName = (e) => {
    try {
      const a = e.arrival;
      const live = a?.kind === 'action' ? game.skills.getObjectByID(a.skillId)?.actions?.getObjectByID(a.actionId)
        : a?.kind === 'area' ? (game.combatAreas.getObjectByID(a.areaId) ?? game.slayerAreas.getObjectByID(a.areaId) ?? game.dungeons.getObjectByID(a.areaId))
          : e.hexes.length === 1 ? placeOf(hexOn(e.hexes[0].q, e.hexes[0].r, e.hexes[0].m)) : undefined;
      return live?.name || e.name;
    } catch { return e.name; }
  };
  const recent = () => (open() ? model.cleanRecent(record()?.recent).map((e) => ({ ...e, name: recentName(e) })) : []);
  /** Puts the target set off for at the top of the recent list (the trip home is not listed). */
  const remember = (tg) => {
    const r = record();
    if (r === undefined || tg === undefined) return;
    try { r.recent = model.addRecent(r.recent, model.recentEntry(tg)); } catch (e) { log('recent place failed', e); }
  };
  /** A recent place as a target: its action or area found by id; gone (a mod off), the place without it. */
  const targetOf = (e) => {
    let arrival;
    let media;
    try {
      if (e.arrival?.kind === 'action') {
        const action = game.skills.getObjectByID(e.arrival.skillId)?.actions?.getObjectByID(e.arrival.actionId);
        if (action !== undefined) { arrival = { kind: 'action', skillId: e.arrival.skillId, action }; media = action.media; }
      } else if (e.arrival?.kind === 'area') {
        const id = e.arrival.areaId;
        const area = game.combatAreas.getObjectByID(id) ?? game.slayerAreas.getObjectByID(id) ?? game.dungeons.getObjectByID(id);
        if (area !== undefined) { arrival = { kind: 'area', area }; media = area.media; }
      }
    } catch (err) { log('recent place lookup failed', err); }
    if (media === undefined && e.hexes.length === 1) media = placeOf(hexOn(e.hexes[0].q, e.hexes[0].r, e.hexes[0].m))?.media;
    return { name: e.name, media, hexes: e.hexes, arrival, pick: arrival === undefined ? undefined : e.pick };
  };
  /** Plans a recent place again. */
  const fromRecent = (i) => {
    const e = recent()[i];
    return e === undefined ? false : planTo(targetOf(e));
  };
  const awayText = (n) => (n === undefined ? '?' : hexesText(n));
  /** The empty block's home row: the home and Plan home, or how to set one. */
  const homeSection = () => {
    const h = home();
    const label = `<span class="voyage-plan-home-label">${esc(t('MOD_VOY_PLAN_HOME_LABEL'))}</span>${gap(t('MOD_VOY_PLAN_HOME_LABEL'))}`;
    if (h === undefined) return section(`<div>${label}<span class="text-muted">${esc(t('MOD_VOY_PLAN_HOME_NONE'))}</span></div>`);
    const icon = h.media ? `<img class="voyage-plan-icon mr-2" src="${esc(h.media)}" alt="">` : '';
    const far = h.here ? t('MOD_VOY_PLAN_HOME_HERE') : h.away !== undefined ? t('MOD_VOY_PLAN_HOME_OTHER_MAP', { map: h.away }) : t('MOD_VOY_PLAN_HOME_AWAY', { hexes: awayText(h.distance) });
    const where = `<div class="d-flex align-items-center">${icon}<div>${label}<b>${esc(nb(h.name))}</b> <span class="text-muted">· ${esc(far)}</span></div></div>`;
    // A home on the other map is planned through the portal; without the portal (no Into the Abyss) the line only says where.
    if (h.here || (h.away !== undefined && state.abyss === undefined)) return section(where);
    return section(`<div class="voyage-row">${where}<button type="button" class="btn btn-sm btn-outline-info" data-voyage-plan="home">${esc(t('MOD_VOY_PLAN_HOME_BUTTON'))}</button></div>`);
  };
  /** The empty block's recent places: one button each, newest first. */
  const recentSection = () => {
    const list = recent();
    if (list.length === 0) return '';
    const btns = list.map((e, i) => `<button type="button" class="btn btn-sm btn-outline-info" data-voyage-plan="recent" data-i="${i}">${esc(nb(e.name))}</button>`).join('');
    return section(`<div class="font-w600 mb-2">${esc(t('MOD_VOY_PLAN_RECENT'))}</div><div class="voyage-plan-recent">${btns}</div>`);
  };

  // The refusals are in it, so gear or a damage type change redraws the block.
  const signature = () => `${target?.name}|${target?.hexes?.length}|${arrivalPick}|${routeBy()}|${owned()}|${JSON.stringify(record()?.home ?? null)}|${recent().map((e) => e.name).join(',')}|${target === undefined ? '' : arrivalOptions().map((o) => o.why === undefined ? 1 : 0).join('')}`;
  /** For the mini panel: the target and its straight distance from you, or undefined. */
  const summary = () => {
    if (!open() || target === undefined) return undefined;
    const from = live()?.playerPosition;
    if (from === undefined) return undefined;
    const d = Math.min(...target.hexes.map((h) => distTo(from, h)));
    return { name: target.name, media: target.media, distance: Number.isFinite(d) ? d : undefined };
  };
  const reopen = () => { if (target === undefined) return false; showBlock(); return true; };
  // ---- a standing route's legs (routes.mjs) ------------------------------------------------------------------------
  /**
   * The way from where you stand to a stop, planned as Set off plans it: { path, loads, depart } when it can be sailed
   * now; { wait: 'yard', ms } while a hull is being worked on; else { why } ('here', or a reason a route is held for).
   */
  const legTo = (hex) => {
    const map = live();
    const from = map?.playerPosition;
    if (map === undefined || from === undefined || hex === undefined) return { why: 'noway' };
    const r = routeTo(map, from, [hex], routeBy());
    if (r.path === undefined) return { why: r.why };
    const plan = planLeg(r);
    if (plan.refused !== undefined) {
      const c = state.ship?.careenRefusal?.(plan.steps);
      return c !== undefined ? { wait: 'yard', ms: c.left } : { why: 'berth' };
    }
    if (!plan.split.ok) return { why: { food: 'food', ashore: 'food', fuel: 'fuel' }[plan.split.why] ?? 'hull' };
    if (plan.costs?.checkIfOwned?.() === false) return { why: 'gp' };
    return { path: plan.path, loads: plan.split.legs.filter((leg) => leg.load !== undefined).map((leg) => leg.to), depart: plan.split.depart !== undefined };
  };
  /** What the way between two stops takes with the vessels where the record has them: { ms, gp, ap, food, fuel, wear, hexes, path }, or undefined with no way. */
  const legFrom = (from, to) => {
    const map = live();
    if (map === undefined || from === undefined || to === undefined) return undefined;
    const r = routeTo(map, from, [to], routeBy());
    if (r.path === undefined) return undefined;
    const steps = state.ship?.stepsOf?.(r.path) ?? [];
    let need = { food: 0, fuel: 0 };
    try { if (state.stores?.enabled?.() === true) need = state.stores.needOf(steps); } catch (e) { log('leg stores failed', e); }
    let info = {};
    try { info = state.clock?.routeInfo?.(r.path) ?? {}; } catch (e) { log('leg time failed', e); }
    return { ms: info.ms ?? 0, gp: info.gp ?? 0, ap: info.ap ?? 0, food: need.food, fuel: need.fuel, wear: steps.reduce((n, s) => n + S.wearOf(s), 0), hexes: info.hexes ?? r.path.length - 1, path: r.path };
  };
  /**
   * The legs of a loop, each stop to the next and the last back to the first, with the vessels carried along it: a stop
   * inland leaves them at the coast they were left at. It starts at the first stop with a berth and goes round twice,
   * so every leg finds them where the lap before left them. Nothing is moved: the record is put back in the same call.
   */
  const loopLegs = (hexes) => {
    const n = hexes.length;
    const berth = (h) => { try { const rec = state.ship.recOf(h); return terrainMod.isSea(rec) || state.ship.dockOf(h) !== undefined; } catch { return false; } };
    const first = Math.max(0, hexes.findIndex((h) => h !== undefined && berth(h)));
    const r = record();
    const moves = r !== undefined && state.ship?.enabled?.() === true;
    const round = () => {
      const legs = new Array(n);
      for (let k = 0; k < n * (moves ? 2 : 1); k++) {
        const i = (first + k) % n;
        const from = hexes[i];
        const to = hexes[(i + 1) % n];
        legs[i] = from === to ? undefined : legFrom(from, to);
        if (!moves || legs[i] === undefined) continue;
        const after = state.ship.vesselsAfter(legs[i].path);
        if (r.boat != null) r.boat = after.boat;
        if (r.ship != null) r.ship = after.ship;
      }
      return legs;
    };
    const boat = r?.boat;
    const ship = r?.ship;
    try { return berth(hexes[first]) ? withVesselsBy(hexes[first], round) : round(); } finally {
      if (moves && boat != null) r.boat = boat;
      if (moves && ship != null) r.ship = ship;
    }
  };

  // startAction and startable: a Folk arriving from a walk (6d) starts its resource the same way.
  const api = { pathFor, planTo, forAction, forArea, home, homeHere, setHome, planHome, recent, fromRecent, forTravel, departed, travelInstant, html, onClick, signature, open, owned, summary, reopen, navHtml, startAction, startable, isRunning, legTo, loopLegs, navReady: () => navBlocker() === undefined, NAV: P.NAVIGATOR, PLAN_LEVEL: model.PLAN_LEVEL };
  state.planner = api;
  return api;
}
