// Standing routes, the game side: a saved loop of stops that sails and works by itself. The rules are in
// routes-model.mjs.
//
// A route runs on the Voyage skill's passive tick, online and in the offline catch-up alike. Each leg is an ordinary
// voyage (voyage-clock.mjs setOff, marked `rt`), planned as the planner's Set off plans it, so the fares, stores, wear,
// storms and bands are all paid on every lap. At a stop it loads the stores, mends the hull, starts the work through the
// game's own methods, and leaves when the stay is over or the work ended by itself.
//
// It never argues with the player: whatever they start, stop or sail themselves holds the route where it stands, and
// Resume goes on from there.

/** A leg refused with no clear reason is tried again this long before the route is held. */
const BUSY_PATIENCE_MS = 10 * 60000;
const INPUT_EVENTS = new Set(['click', 'dblclick', 'auxclick', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'touchend', 'keydown', 'keyup', 'keypress', 'submit', 'change', 'input']);

export function install(ctx, { state, M, C, helpLayout, shortNumber, log }) {
  const t = (key, vars) => (vars === undefined ? getLangString(key) : templateLangString(key, vars));
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const skill = () => state.voyageSkill?.();
  const usable = () => { const s = skill(); return s !== undefined && s.futureRaw === undefined; };
  const clock = () => state.clock;
  const now = () => state.gameNow();
  const offlineNow = () => { try { return game._isInOnlineLoop === false; } catch { return false; } };
  const map = () => game.cartography?.activeMap;
  const here = () => map()?.playerPosition;
  const hexAt = (h) => { try { return map()?.getHex(new HexCoords(h.q, h.r)); } catch { return undefined; } };
  const shownM = () => state.mapM?.();
  const notify = (text, kind) => {
    if (offlineNow()) return;
    try {
      if (kind === 'danger') game.notifications.createErrorNotification('voyage:route', text);
      else game.notifications.createSuccessNotification('voyage:route', text, ctx.getResourceUrl('assets/route_book.webp'));
    } catch {}
  };

  // ---- the save ----------------------------------------------------------------------------------------------------
  // Cleaned once when the record's object changes (a load), then kept as is.
  let seen;
  const rec = () => {
    if (!usable()) return undefined;
    const s = skill();
    if (s.record.routes !== seen || seen === undefined) { seen = M.cleanRoutes(s.record.routes, C.cleanChoice); s.record.routes = seen; }
    return seen;
  };
  const run = () => rec()?.run ?? null;
  const changed = () => {
    try { skill().renderQueue.page = true; } catch {}
    try { game.scheduleSave(); } catch {}
  };
  const setRun = (next) => { const r = rec(); if (r !== undefined) { r.run = next; changed(); } };

  // ---- telling the player's hand from the game's -------------------------------------------------------------------
  // The game stops an action the same way whether the player pressed Stop or the ore ran out: a stop with a click or a
  // key behind it is the player's.
  let own = false;
  let stoppedByPlayer = false;
  let died = false;
  const mine = (fn) => { const was = own; own = true; try { return fn(); } finally { own = was; } };
  const playerInput = () => { const ev = window.event; return ev !== undefined && ev !== null && ev.isTrusted === true && INPUT_EVENTS.has(ev.type); };
  try {
    ctx.patch(Game, 'clearActiveAction').before(function () {
      try { if (!own && game.activeAction !== undefined && game.activeAction !== skill() && playerInput()) stoppedByPlayer = true; } catch {}
    });
    ctx.patch(CombatManager, 'onPlayerDeath').after(function () { died = true; });
  } catch (e) { log('routes: the player\'s stop is not told apart', e); }

  // ---- words -------------------------------------------------------------------------------------------------------
  const stopName = (stop) => { const g = hexOnMap(stop, stop.m); return g === undefined ? `(${stop.q},\u00a0${stop.r})` : clock()?.nameOfHex?.(g) ?? ''; };
  /** The game hex of a stop on its own map, shown or not. */
  function hexOnMap(h, m) {
    try {
      const wm = m === shownM() ? map() : m === 'abyss' ? state.abyss?.map : game.cartography.worldMaps.getObjectByID('melvorAoD:Melvor');
      return wm?.getHex(new HexCoords(h.q, h.r));
    } catch { return undefined; }
  }
  const nameAt = (route, i) => stopName({ ...route.stops[i], m: M.mapOf(route) });
  /** "Old Mine → Port Avern → …", in the player's language. */
  const routeName = (route) => route.stops.map((_, i) => nameAt(route, i)).join(' →\u00a0');
  /** A fare in icons and figures: GP, and on the Abyss its pieces first. */
  const fareHtml = ({ gp = 0, ap = 0 }) => [[ap, state.apCurrency?.()], [gp, game.gp]].filter(([n, coin]) => n > 0 && coin !== undefined)
    .map(([n, coin]) => `<span class="text-nowrap"><img class="skill-icon-xxs" src="${esc(coin.media)}" alt="${esc(coin.name)}"> ${esc(shortNumber(n))}</span>`).join(' ');
  const heldText = (why) => t(`MOD_VOY_ROUTE_HELD_${String(why).toUpperCase()}`);
  /** Why the stops passed by could not work, a line each. */
  const noteTexts = (r) => (r?.notes ?? []).filter((n) => r.stops[n.i]?.c !== undefined)
    .map((n) => t('MOD_VOY_ROUTE_PASSED', { place: nameAt(r, n.i), what: clock()?.labelOf?.(r.stops[n.i].c) ?? '', why: clock()?.reasonText?.(n, r.stops[n.i].c) ?? t(n.wk) }));

  // ---- held ----------------------------------------------------------------------------------------------------------
  const hold = (why, base = run()) => {
    if (base === null || base.st === 'held') return;
    setRun(M.hold(base, why, now()));
    log(`route held at stop ${base.i + 1}: ${why}`);
    notify(t('MOD_VOY_ROUTE_HELD_TOAST', { why: heldText(why) }), 'danger');
  };

  // ---- at a stop -----------------------------------------------------------------------------------------------------
  const mend = () => {
    for (const kind of ['boat', 'ship']) {
      try {
        const info = state.ship?.repairInfo?.(kind);
        if (info === undefined || info.blocker !== undefined || info.patch === true || info.cond > M.MEND_AT || info.plan.steps < 1) continue;
        state.ship.repair(kind);
      } catch (e) { log('routes: mending failed', e); }
    }
  };
  const atStop = (r) => {
    const stop = r.stops[r.i];
    // A passenger bound for here pays and leaves its berth first: the next leg may need both.
    try { state.tasks?.settle?.(); } catch (e) { log('routes: passenger not settled', e); }
    try { clock().loadHere(); } catch (e) { log('routes: loading failed', e); }
    if (r.mend) mend();
    stoppedByPlayer = false;
    died = false;
    let why;
    if (stop.c !== undefined) why = mine(() => clock().startWork(stop.c));
    const started = stop.c !== undefined && why === undefined;
    const next = M.reachStop(r, { now: now(), started, missed: why !== undefined });
    next.notes = M.noteStop(r.notes, r.i, why);
    if (why !== undefined) away?.idle.add(r.i);
    setRun(next);
    log(`route: stop ${r.i + 1} of ${r.stops.length}, lap ${r.lap}, ${started ? 'working' : why === undefined ? 'passing through' : `can't work (${why.wk})`}`);
    if (why !== undefined && M.nothingWorks(next)) hold('idle');
  };
  const finish = (r) => {
    const last = M.leaveStop(r, now());
    if (away !== undefined) away.last = last;
    setRun(null);
    log(`route finished: ${last.tot.laps} laps`);
    notify(t('MOD_VOY_ROUTE_DONE_TOAST', { laps: lapsText(last.tot.laps) }));
  };

  /** What runs while the route waits without work of its own: something else begun meanwhile is the player's. */
  let waitSeen;

  // ---- to the next stop ----------------------------------------------------------------------------------------------
  /** Waits to sail; what runs as the wait begins is known, so anything begun after it is the player's. */
  const waitFor = (r, why, at, until) => { waitSeen ??= game.activeAction?.id ?? ''; setRun(M.waitAt(r, why, at, until)); };
  /** Sails for the next stop, or waits, or is held. `r` is at a stop (here) or on the way to one. */
  const depart = (r) => {
    const at = now();
    const bound = r.here === true ? M.leaveStop(r, at) : r;
    const c = clock();
    if (state.encounters?.fightOpen?.() === true) { waitFor(r, 'band', at); return; }
    if (state.adrift?.isAdrift?.() === true) { hold('adrift', bound); return; }
    const dest = hexAt(bound.stops[bound.i]);
    const plan = state.planner?.legTo?.(dest) ?? { why: 'noway' };
    if (plan.why === 'here') { atStop(bound); return; }
    if (plan.wait !== undefined) { waitFor(r, 'yard', at, at + Math.min(M.RETRY_MS, Math.max(1000, plan.ms ?? 0))); return; }
    if (plan.why !== undefined) { hold(plan.why, bound); return; }
    if (at - (r.since ?? at) < M.STORM_PATIENCE_MS) {
      const info = c.routeInfo(plan.path);
      const storm = (info?.storms?.length ?? 0) > 0 ? c.stormWait(plan.path, info) : undefined;
      if (storm !== undefined) { waitFor(r, 'storm', at, Math.min(storm.at, (r.since ?? at) + M.STORM_PATIENCE_MS)); return; }
    }
    if (plan.depart) c.loadHere();
    const work = bound.stops[bound.i].c;
    const ok = c.canLeave(plan.path, plan.loads) && mine(() => c.setOff({ path: plan.path, name: c.nameOfHex(dest), chain: work === undefined ? [] : [work], loads: plan.loads, rt: true }));
    if (ok) { legEnd = undefined; setRun(M.setSail(bound)); return; }
    if (at - (r.tried ?? at) >= BUSY_PATIENCE_MS) hold('refused', bound);
    else waitFor(r, 'busy', at);
  };
  /** The leg under way ended (voyage-clock.mjs): read on the next tick. */
  let legEnd;
  const legEnded = (e) => {
    const r = run();
    if (r === null) return;
    legEnd = e;
    setRun(M.addLeg(r, e));
  };

  // ---- the tick ------------------------------------------------------------------------------------------------------
  let ticks = 0;
  const tick = () => {
    const r = run();
    if (offlineNow() && away === undefined) away = { tot: r === null ? undefined : { ...r.tot }, had: r !== null && r.st !== 'held', idle: new Set() };
    if (r === null || r.st === 'held') return;
    ticks += 1;
    const c = clock();
    if (r.st === 'go' && c.onLeg()) return;
    // At a stop it looks once a second; when it wants to be off, every tick (the gap between two monsters is short).
    if (r.st !== 'go' && now() < r.until && ticks < 20) return;
    ticks = 0;
    if (c.on() !== true) { hold('untimed'); return; }
    if (M.mapOf(r) !== shownM()) { hold('map'); return; }
    // Another voyage of the player's, or one set to leave once a storm has passed.
    if (c.running() || c.waitingStorm?.() !== undefined) { hold('course'); return; }
    if (r.st === 'go') {
      const e = legEnd;
      legEnd = undefined;
      if (e !== undefined && e.how !== 'arrived') { hold(e.how === 'adrift' ? 'adrift' : e.how !== 'refused' ? 'course' : e.wk === 'MOD_VOY_WX_WHY_ICE' ? 'noway' : 'refused'); return; }
      if (M.sameHex(here(), r.stops[r.i])) atStop(r); else depart(r);
      return;
    }
    // At a stop (or waiting to sail from one, or from where the route was set going).
    if (r.here === true && !M.sameHex(here(), r.stops[r.i])) { hold('course'); return; }
    if (died) { died = false; hold('died'); return; }
    const stop = r.stops[r.i];
    const w = r.on === true ? c.workNow(stop.c) : undefined;
    if (r.on === true) {
      if (w.running) stoppedByPlayer = false;
      else if (stoppedByPlayer || game.activeAction !== undefined) { stoppedByPlayer = false; hold('player'); return; }
      if (!M.stayOver(r, { now: now(), ...w })) return;
    } else if (r.st === 'wait') {
      const doing = game.activeAction?.id ?? '';
      if (waitSeen === undefined) waitSeen = doing;
      else if (doing !== '' && doing !== waitSeen) { waitSeen = undefined; hold('player'); return; }
    }
    // The work is over while the route still waits: its time is counted now, not at the end of the wait.
    const idle = r.on === true && !w.running;
    if (r.st === 'wait' && now() < r.until) { if (idle) setRun(M.restStop(r, now())); return; }
    waitSeen = undefined;
    if (r.here === true && M.nextStop(r).over) { finish(r); return; }
    depart(idle ? M.restStop(r, now()) : r);
  };

  // ---- the player's buttons ------------------------------------------------------------------------------------------
  /** Why route `r` can't be set going now, a language key, or undefined. */
  const startBlocker = (r) => {
    if (r === undefined) return 'MOD_VOY_ROUTE_BLOCK_GONE';
    if (M.routeProblem(r.stops) !== undefined) return `MOD_VOY_ROUTE_BLOCK_${M.routeProblem(r.stops).toUpperCase()}`;
    if (clock()?.on?.() !== true) return 'MOD_VOY_ROUTE_BLOCK_UNTIMED';
    if (M.mapOf(r) !== shownM()) return 'MOD_VOY_ROUTE_BLOCK_MAP';
    if (state.encounters?.fightOpen?.() === true) return 'MOD_VOY_ENC_FIRST';
    if (state.adrift?.isAdrift?.() === true || clock().towing?.() === true) return 'MOD_VOY_ROUTE_HELD_ADRIFT';
    if (clock().running()) return 'MOD_VOY_ROUTE_BLOCK_SAILING';
    if (r.stops.some((s) => hexAt(s)?.isFullySurveyed !== true)) return 'MOD_VOY_ROUTE_HELD_UNCHARTED';
    return undefined;
  };
  const go = (next) => {
    legEnd = undefined;
    waitSeen = undefined;
    stoppedByPlayer = false;
    died = false;
    try { clock().cancelWait?.(); } catch {}
    setRun(next);
    if (M.sameHex(here(), next.stops[next.i])) atStop(next); else depart(next);
  };
  const start = (id) => {
    const r = rec()?.list.find((x) => x.id === id);
    const why = startBlocker(r);
    if (why !== undefined) { notify(t(why), 'danger'); return false; }
    log(`route ${id} set going: ${r.stops.length} stops, laps ${r.laps || 'until stopped'}`);
    go(M.startRun(r, here(), now()));
    return true;
  };
  const resume = () => {
    const r = run();
    if (r === null || r.st !== 'held') return false;
    const why = startBlocker(r);
    if (why !== undefined) { notify(t(why), 'danger'); return false; }
    log('route resumed');
    go(M.resumeRun(r, here(), now()));
    return true;
  };
  /** Ends the route: a leg under way stops where it is, work at a stop goes on. */
  const stop = () => {
    const r = run();
    if (r === null) return;
    // A band holds the leg: it is answered first, as for Stop here.
    if (clock()?.onLeg?.() && state.encounters?.fightOpen?.() === true) { state.encounters.refuse(); return; }
    setRun(null);
    if (clock()?.onLeg?.()) clock().stopHere();
    log('route ended by the player');
  };
  /** Saves a route from the editor; false when five are kept already. The one under way keeps the stops it set off with. */
  const save = (route) => {
    const r = rec();
    const clean = r === undefined ? undefined : M.cleanRoute({ ...route, id: route.id ?? M.freeId(r.list) }, C.cleanChoice);
    if (clean === undefined) return undefined;
    const list = M.saveRoute(r.list, clean);
    if (list === r.list) return undefined;
    r.list = list;
    changed();
    return clean.id;
  };
  const remove = (id) => { const r = rec(); if (r === undefined) return; r.list = r.list.filter((x) => x.id !== id); changed(); };

  // ---- the Route Book ------------------------------------------------------------------------------------------------
  const atPort = () => { try { return state.stores?.loadingHere?.()?.place === 'port'; } catch { return false; } };
  const bookCosts = () => {
    const costs = new Costs(game);
    costs.addCurrency(game.gp, M.ROUTE_BOOK.gp);
    for (const { id, quantity } of M.ROUTE_BOOK.items) { const it = game.items.getObjectByID(id); if (it !== undefined) costs.addItem(it, quantity); }
    return costs;
  };
  const owned = () => rec()?.owned === true;
  const bookBlocker = () => {
    if (!usable()) return 'owned';
    const items = {};
    for (const { id } of M.ROUTE_BOOK.items) { const it = game.items.getObjectByID(id); items[id] = it === undefined ? 0 : game.bank.getQty(it); }
    return M.bookBlocker({ owned: owned(), charts: skill().record.navigator === true, level: skill().level, atPort: atPort(), gp: game.gp.amount, items });
  };
  const buy = () => {
    if (bookBlocker() !== undefined) return;
    const costs = bookCosts();
    helpLayout.confirmBuy({ name: t('MOD_VOY_ROUTE_BOOK'), picture: ctx.getResourceUrl('assets/route_book.webp'), didRender: state.popupDidRender, costs, num: shortNumber }, () => {
      if (bookBlocker() !== undefined || !costs.checkIfOwned()) return;
      costs.consumeCosts();
      rec().owned = true;
      log('Route Book bought');
      try { state.journal?.learn?.('routes'); } catch {}
      notify(t('MOD_VOY_ROUTE_BOOK_BOUGHT'));
      changed();
    });
  };

  // ---- Welcome Back --------------------------------------------------------------------------------------------------
  const lapsText = (n) => t(n === 1 ? 'MOD_VOY_ROUTE_LAPS_ONE' : 'MOD_VOY_ROUTE_LAPS', { n: `${n}` });
  const whereText = (r) => {
    const place = nameAt(r, r.i);
    if (r.st === 'held') return t('MOD_VOY_ROUTE_NOW_HELD', { why: heldText(r.why) });
    if (r.st === 'go') return t('MOD_VOY_ROUTE_NOW_GO', { place });
    if (r.st === 'wait') return t(`MOD_VOY_ROUTE_NOW_WAIT_${(r.why ?? 'busy').toUpperCase()}`, { place });
    return t('MOD_VOY_ROUTE_NOW_WORK', { place });
  };
  // What the route had done when the catch-up began: { tot, had }; `idle` the stops it could not work at since, `last`
  // the route finished in it.
  let away;
  try {
    ctx.patch(Game, 'enterOfflineLoop').before(function () { away = undefined; });
    ctx.patch(Game, 'exitOfflineLoop').before(function () {
      const a = away;
      away = undefined;
      try {
        if (a?.had !== true) return;
        const r = run();
        const from = r ?? a.last;
        if (from === undefined || from === null) return;
        const d = M.totalsSince(from, a.tot);
        const icon = `<img class="skill-icon-xs" src="${esc(ctx.getResourceUrl('assets/route_book.webp'))}" alt="">`;
        // One short line, and none when there is nothing to tell: the rest is on the Voyage page.
        const idle = a.idle.size;
        if (r !== null && r.st !== 'held' && d.laps === 0 && idle === 0) return;
        const laps = `<span class="text-success">${esc(lapsText(d.laps))}</span>`;
        const line = r === null ? t('MOD_VOY_ROUTE_AWAY_DONE', { laps }) : r.st === 'held' ? t('MOD_VOY_ROUTE_AWAY_HELD', { why: `<span class="text-danger">${esc(heldText(r.why))}</span>` })
          : idle > 0 ? t(d.laps > 0 ? 'MOD_VOY_ROUTE_AWAY_IDLE' : 'MOD_VOY_ROUTE_AWAY_STOPS', { laps, n: `${idle}` }) : t('MOD_VOY_ROUTE_AWAY_LAPS', { laps });
        state.weather?.tellAway?.(`${icon} ${line}`, { first: true });
      } catch (e) { log('routes: away line failed', e); }
    });
  } catch (e) { log('routes: Welcome Back not patched', e); }

  const api = {
    M, tick, legEnded, start, resume, stop, save, remove, owned, buy, bookBlocker, startBlocker, routeName, nameAt, heldText, fareHtml, noteTexts, whereText, lapsText, hexOnMap,
    run, list: () => rec()?.list ?? [],
    /** A route is set going and not held. */
    running: () => { const r = run(); return r !== null && r.st !== 'held'; },
    /** The share of its Voyage XP a step pays now: a route's own legs from the second lap pay less. */
    xpShare: () => (clock()?.onLeg?.() === true ? M.xpShare(run()) : 1),
  };
  state.routes = api;
  return api;
}
