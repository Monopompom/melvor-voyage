// The Folk fleet in the game: boats built for Folks. A fishing boat takes the Folk on Fishing out to a sea hex within
// reach of its landing; the Folk stands there, in the boat, and fishes what that water holds. The boat wears as it
// fishes, shelters in a storm and rows home when it is called in or worn out. Worker Folks keeps the Folk (its place is
// the boat's hex); the rules are pure (src/fleet-model.mjs). Without Worker Folks there is no fleet.

// Modal buttons as the rest of Voyage's: confirm green, cancel blue outline.
const SWAL_CLASS = { popup: 'voyage-ui', confirmButton: 'btn btn-success m-1', cancelButton: 'btn btn-outline-info m-1' };
const FISHING = 'melvorD:Fishing';
const COURIER_JOB = 'voyage:Courier';
const MEDIA = { fishing: 'assets/hull_fishing_boat.webp', tender: 'assets/hull_tender.webp' };
const KIND_KEY = { fishing: 'MOD_VOY_FLEET_KIND_FISHING', tender: 'MOD_VOY_FLEET_KIND_TENDER' };
const BLURB_KEY = { fishing: 'MOD_VOY_FLEET_BLURB_FISHING', tender: 'MOD_VOY_FLEET_BLURB_TENDER' };

export function install(ctx, { state, F, shipModel, terrainMod, helpLayout, menuPlace, shortNumber, log }) {
  const t = (key, vars) => (vars === undefined ? getLangString(key) : templateLangString(key, vars));
  const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const api = () => (state.folksGuarded ? state.folksApi?.() : undefined);
  const record = () => { const s = state.voyageSkill?.(); return s !== undefined && s.futureRaw === undefined ? s.record : undefined; };
  /** The fleet is open: the rules on, Worker Folks there, the skill's save readable. */
  const on = () => state.active?.() === true && api() !== undefined && record() !== undefined;
  const now = () => state.gameNow?.() ?? state.clockNow?.() ?? Date.now();
  const offline = () => { try { return game._isInOnlineLoop === false; } catch { return false; } };
  const duration = (ms) => state.clock?.duration?.(ms) ?? `${Math.ceil(ms / 60000)} min`;
  const level = () => state.voyageSkill?.()?.level ?? 1;
  const kindName = (kind) => t(KIND_KEY[kind] ?? KIND_KEY.fishing);
  const media = (kind) => ctx.getResourceUrl(MEDIA[kind] ?? MEDIA.fishing);

  // ---- the water ---------------------------------------------------------------------------------------------------------
  // The fleet is the world map's: every fish of the Abyss is caught from its shores.
  const world = () => (typeof state.terrain?.for === 'function' ? state.terrain.for(undefined) : state.terrain);
  const onWorld = (h) => h != null && state.mOf?.(h) !== 'abyss';
  /** A hex a boat is sent over: only water you know, so a row never shows what the fog hides. */
  const get = (q, r) => { const rec = world()?.get(q, r); return rec !== undefined && (state.knowledge?.isKnown?.(rec) ?? true) ? rec : undefined; };
  /** Every hex, known or not: a boat on its way home is never left out for want of a chart. */
  const getAny = (q, r) => world()?.get(q, r);
  const nbs = (h) => world()?.neighbours(h.q, h.r) ?? [];
  const dist = (a, b) => (a == null || b == null ? Infinity : terrainMod.mapDist(a, b));
  const same = (a, b) => a != null && b != null && a.q === b.q && a.r === b.r;
  const hexesText = (n) => t(n === 1 ? 'MOD_VOY_HEXES_ONE' : 'MOD_VOY_HEXES_MANY', { count: `${n}` });

  // ---- the save ------------------------------------------------------------------------------------------------------------
  let rawSeen;
  let clean = [];
  /** The boats in the save, cleaned once for each list written. */
  const fleet = () => { const raw = record()?.fleet; if (raw !== rawSeen) { rawSeen = raw; clean = F.cleanFleet(raw); } return clean; };
  const setFleet = (next) => { const r = record(); if (r === undefined) return; const list = F.cleanFleet(next); r.fleet = list; rawSeen = list; clean = list; };
  const byId = (id) => fleet().find((b) => b.id === id);
  const put = (boat) => setFleet(fleet().map((b) => (b.id === boat.id ? boat : b)));
  const changed = () => {
    try { const s = state.voyageSkill?.(); if (s !== undefined) s.renderQueue.page = true; } catch {}
    try { state.herePanel?.render?.(); } catch {}
    try { state.overlay?.folksChanged?.(); } catch {}
    try { state.markers?.refresh?.(); } catch {}
    try { api()?.refresh(); } catch {}
  };

  // ---- notices -------------------------------------------------------------------------------------------------------------
  // What happened while away waits for the Welcome Back box, one line a boat at most.
  let away = new Map();
  const awayLine = (kind, text, tone) => `<img class="skill-icon-xs mr-1" src="${esc(media(kind))}" alt=""><span class="${tone === 'danger' ? 'text-warning' : ''}">${esc(text)}</span>`;
  (state.awayTellers ??= []).push(() => { const lines = [...away.values()]; away = new Map(); return lines; });
  const notify = (boat, text, tone = 'info') => {
    if (offline()) { away.set(boat.id, awayLine(boat.kind, text, tone)); return; }
    try {
      if (tone === 'danger') game.notifications.createErrorNotification('voyage:fleet', text);
      else if (tone === 'success') game.notifications.createSuccessNotification('voyage:fleet', text, media(boat.kind));
      else game.notifications.createInfoNotification('voyage:fleet', text, media(boat.kind));
    } catch {}
  };
  const refuse = (text) => { state.refused?.(text); return false; };

  // ---- building ------------------------------------------------------------------------------------------------------------
  const costsOf = (spec) => {
    const costs = new Costs(game);
    costs.addCurrency(game.gp, spec.gp);
    for (const { id, quantity } of spec.items) { const item = game.items.getObjectByID(id); if (item !== undefined) costs.addItem(item, quantity); }
    return costs;
  };
  const atPort = () => { try { return state.stores?.loadingHere?.()?.place === 'port'; } catch { return false; } };
  /** Where a boat built here would lie: the land you stand on or beside, with water next to it a boat may lie on. */
  const landingNear = () => {
    const p = state.position();
    if (p === undefined || !onWorld(p)) return undefined;
    return [world()?.get(p.q, p.r), ...nbs(p)].find((rec) => rec !== undefined && get(rec.q, rec.r) !== undefined && F.isLanding(rec, nbs(rec).filter((n) => get(n.q, n.r) !== undefined)));
  };
  /**
   * The next boat of `kind` the Shipwright builds: { kind, price, blocker, why }, or undefined when there is none to
   * offer (no Worker Folks, or every boat of the kind is built).
   */
  const buildInfo = (kind) => {
    if (api() === undefined || record() === undefined) return undefined;
    const block = F.buildBlocker(kind, fleet(), level());
    if (block?.why === 'full') return undefined;
    const price = F.priceOf(kind, F.ownedOf(fleet(), kind));
    let blocker;
    let why;
    if (state.active?.() !== true) { why = 'rules'; blocker = t(game.tutorial?.complete === false ? 'MOD_VOY_PAGE_TUTORIAL' : 'MOD_VOY_FLEET_BLOCK_RULES_OFF'); }
    else if (block?.why === 'level') { why = 'level'; blocker = t('MOD_VOY_UPGRADE_BLOCK_LEVEL', { level: `${block.level}` }); }
    else if (!atPort() || landingNear() === undefined) { why = 'port'; blocker = t('MOD_VOY_FLEET_BLOCK_PORT'); }
    else if (!costsOf(price).checkIfOwned()) { why = 'cost'; blocker = t('MOD_VOY_UPGRADE_BLOCK_COST'); }
    return { kind, price, blocker, why };
  };
  const build = (kind) => {
    const info = buildInfo(kind);
    if (info === undefined) return false;
    if (info.blocker !== undefined) return refuse(info.blocker);
    const landing = landingNear();
    costsOf(info.price).consumeCosts();
    const boat = F.newBoat(fleet(), kind, landing);
    setFleet([...fleet(), boat]);
    log(`${kind} boat ${boat.id} built, beached at (${landing.q},${landing.r})`);
    notify(boat, t('MOD_VOY_FLEET_BUILT', { kind: kindName(kind) }), 'success');
    changed();
    return true;
  };

  // ---- mending -------------------------------------------------------------------------------------------------------------
  const logStacks = () => {
    const out = [];
    try {
      [...game.firemaking.actions.allObjects].sort((a, b) => a.level - b.level).forEach((a) => {
        const qty = a.log === undefined ? 0 : game.bank.getQty(a.log);
        if (qty > 0) out.push({ item: a.log, qty });
      });
    } catch (e) { log('fleet log stacks failed', e); }
    return out;
  };
  const pitchItem = () => { try { return game.items.getObjectByID('voyage:Pitch'); } catch { return undefined; } };
  /** What mending a boat here would do, and why it can't when it can't: { cond, plan, blocker, ms }. */
  const repairInfo = (id) => {
    const b = byId(id);
    if (b === undefined) return undefined;
    const logs = logStacks().reduce((n, x) => n + x.qty, 0);
    const item = pitchItem();
    const plan = shipModel.repairPlan(b.cond, logs, item === undefined ? 0 : game.bank.getQty(item));
    let blocker;
    if (b.careen !== undefined) blocker = t('MOD_VOY_HULL_CAREENING', { left: duration(Math.max(0, b.careen.until - now())) });
    else if (b.cond >= 100) blocker = t('MOD_VOY_HULL_BLOCK_SOUND');
    else if (!F.isBeached(b) || b.row !== undefined) blocker = t('MOD_VOY_FLEET_BLOCK_OUT');
    else if (dist(state.position(), b.home) > 1) blocker = t('MOD_VOY_FLEET_NEAR_LANDING');
    else if (plan.steps === 0) blocker = t('MOD_VOY_HULL_BLOCK_MATERIALS', { logs: `${shipModel.REPAIR.logs}`, pitch: `${shipModel.REPAIR.pitch}`, step: `${shipModel.REPAIR.step}` });
    return { cond: b.cond, plan, blocker, ms: shipModel.careenOf(b.cond, plan.to, 0).until };
  };
  /** Mending is careening, as a vessel's: the logs and Pitch go now, the boat lies hauled out while it mends. */
  const repair = (id) => {
    const info = repairInfo(id);
    if (info === undefined) return false;
    if (info.blocker !== undefined) return refuse(info.blocker);
    let logs = info.plan.logs;
    for (const { item, qty } of logStacks()) {
      if (logs <= 0) break;
      const n = Math.min(qty, logs);
      game.bank.removeItemQuantity(item, n, true);
      logs -= n;
    }
    game.bank.removeItemQuantity(pitchItem(), info.plan.pitch, true);
    const b = byId(id);
    const careen = shipModel.careenOf(info.cond, info.plan.to, now());
    put({ ...b, careen: { at: careen.at, until: careen.until, from: careen.from, to: careen.to } });
    log(`fleet boat ${id} careening to ${info.plan.to}%`);
    notify(b, t('MOD_VOY_FLEET_MEND_BEGUN', { kind: kindName(b.kind), cond: `${info.plan.to}`, time: duration(careen.until - careen.at) }));
    changed();
    return true;
  };
  const mendDone = (b) => {
    const { careen, ...rest } = b;
    put({ ...rest, cond: careen.to });
    log(`fleet boat ${b.id} mended to ${careen.to}%`);
    notify(b, t('MOD_VOY_FLEET_MEND_DONE', { kind: kindName(b.kind), cond: `${careen.to}` }), 'success');
    changed();
  };

  // ---- who is in a boat ----------------------------------------------------------------------------------------------------
  const boatOf = (folkId) => F.boatOf(fleet(), folkId);
  /** The Folk stands in its fishing boat out on the water (not rowing, not beached). */
  const afloat = (folk) => { const b = folk == null ? undefined : boatOf(folk.id); return b !== undefined && b.kind === 'fishing' && b.row === undefined && !F.isBeached(b) && same(b, folk.place); };
  /** The tender this Folk crews (on its landing or out), or undefined. */
  const tenderOf = (folkId) => { const b = folkId == null ? undefined : boatOf(folkId); return b !== undefined && b.kind === 'tender' ? b : undefined; };
  /** The Folk is out on the water in a boat of any kind, rowing or lying there. */
  const atSea = (folk) => { const b = folk == null ? undefined : boatOf(folk.id); return b !== undefined && (b.row !== undefined || !F.isBeached(b)); };
  /** The Folk is rowing its boat now. */
  const rowing = (folk) => { const b = folk == null ? undefined : boatOf(folk.id); return b !== undefined && b.row !== undefined; };
  const landingWords = (b) => state.ship?.whereIs?.({ q: b.home.q, r: b.home.r }) ?? '';

  // ---- putting out -----------------------------------------------------------------------------------------------------------
  /** The Folks that may take a boat out from its landing now: with you, or standing idle within a hex of it. */
  const hands = (b) => {
    const a = api();
    if (a === undefined) return [];
    const near = (f) => f.place != null && onWorld(f.place) && dist(b.home, f.place) <= 1;
    // A tender is also taken by a courier on its round (walking, as Worker Folks keeps it) while it stands by the landing.
    // A fishing boat is not for a courier with a route to walk; a route kept from a job it no longer holds bars nobody.
    const onRoute = (f) => state.couriers?.holds?.(f) === true && state.couriers?.hasRoute?.(f.id) === true;
    const onRound = (f) => b.kind === 'tender' && f.travel === 'walking' && f.job === COURIER_JOB && state.couriers?.onPacket?.(f.id) !== true && !rowing(f) && near(f);
    return a.folks().filter((f) => boatOf(f.id) === undefined && (b.kind === 'tender' || !onRoute(f))
      && (f.travel === 'with' || (f.travel === 'idle' && near(f)) || onRound(f)));
  };
  const fishes = () => {
    try { return game.fishing.actions.allObjects.filter((x) => (x.realm === undefined || x.realm.id === 'melvorD:Melvor') && x.level <= game.fishing.level); } catch { return []; }
  };
  /**
   * What a boat can be rowed out for from its landing: each fish this water holds with the nearest hex it is caught on,
   * nearest first: [{ fish, hex, d, ms }]. `folk` is who would fish.
   */
  const waters = (b, folk) => {
    // Along the coast too: past ROW_MAX the boat takes a new landing by that water (`land`), found only where there is one.
    const spots = [...F.rowSpots(b.home, get, F.MOVE_MAX).values()];
    const lands = new Map();
    const landOf = (s) => { const k = `${s.q},${s.r}`; if (!lands.has(k)) lands.set(k, F.landingFor(s, get)); return lands.get(k); };
    const out = [];
    for (const fish of fishes()) {
      const hex = spots.find((s) => { try { return (s.d <= F.ROW_MAX || landOf(s) !== undefined) && state.folkWorkAt?.(folk, FISHING, fish, { q: s.q, r: s.r }) === undefined; } catch { return false; } });
      if (hex !== undefined) out.push({ fish, hex: { q: hex.q, r: hex.r }, d: hex.d, ms: hex.d * F.ROW_MS, land: hex.d <= F.ROW_MAX ? undefined : landOf(hex) });
    }
    return out.sort((x, y) => y.fish.level - x.fish.level);
  };
  /** Why a boat can't be put out now, or undefined. */
  const outRefusal = (b) => {
    if (!on()) return t('MOD_VOY_FLEET_BLOCK_RULES_OFF');
    if (b.careen !== undefined) return t('MOD_VOY_HULL_CAREENING', { left: duration(Math.max(0, b.careen.until - now())) });
    if (b.row !== undefined || !F.isBeached(b) || b.crew !== null) return '';
    if (b.cond <= 0) return t('MOD_VOY_FLEET_NEEDS_REPAIR', { kind: kindName(b.kind) });
    const busy = state.crew?.busy?.();
    if (busy !== undefined) return busy;
    if (dist(state.position(), b.home) > 1) return t('MOD_VOY_FLEET_NEAR_LANDING');
    if (hands(b).length === 0) return t('MOD_VOY_FLEET_NO_FOLK');
    return undefined;
  };
  /** Sends `folkId` out in boat `id` to fish `fishId`. False, with a notice, when refused. */
  const putOut = (id, folkId, fishId) => {
    const b = byId(id);
    if (b === undefined) return false;
    const why = outRefusal(b);
    if (why !== undefined) return why === '' ? false : refuse(why);
    const a = api();
    const f = hands(b).find((x) => x.id === folkId);
    if (f === undefined) return refuse(t('MOD_VOY_FLEET_NO_FOLK'));
    const w = waters(b, f).find((x) => x.fish.id === fishId);
    const road = w === undefined ? undefined : F.rowRoad(b.home, w.hex, get, { max: F.MOVE_MAX });
    if (road === undefined || road.length === 0) return refuse(t('MOD_VOY_FLEET_NO_FISH'));
    a.setPlace(folkId, { q: b.home.q, r: b.home.r });
    if (!a.setTravel(folkId, 'walking')) return false;
    put({ ...b, crew: folkId, row: { road: road.map((s) => ({ q: s.q, r: s.r, ms: s.ms })), start: now(), to: 'out', act: fishId, ...(w.land === undefined ? {} : { land: w.land }) } });
    log(`${f.name} rows boat ${id} out to (${w.hex.q},${w.hex.r}) for ${fishId}: ${road.length} hexes`);
    notify(b, t('MOD_VOY_FLEET_OUT_SENT', { name: f.name, fish: w.fish.name, time: duration(w.ms) }), 'success');
    changed();
    return true;
  };

  // ---- the tender ------------------------------------------------------------------------------------------------------------
  // A Folk who takes the tender rows its Courier route over the water near land instead of walking a road: the Courier
  // job asks here for its roads and tells where it has rowed. Off the job, or with no route, it waits on the landing.
  /** Hands tender `id` to `folkId`, standing by its landing. False, with a notice, when refused. */
  const takeTender = (id, folkId) => {
    const b = byId(id);
    if (b === undefined || b.kind !== 'tender') return false;
    const why = outRefusal(b);
    if (why !== undefined) return why === '' ? false : refuse(why);
    const a = api();
    const f = hands(b).find((x) => x.id === folkId);
    if (f === undefined) return refuse(t('MOD_VOY_FLEET_NO_FOLK'));
    a.setPlace(folkId, { q: b.home.q, r: b.home.r });
    if (f.travel === 'with' && !a.setTravel(folkId, 'idle')) return false;
    put({ ...b, crew: folkId });
    try { state.couriers?.relocate?.(folkId, b.home); } catch (e) { log('tender courier not moved', e); }
    log(`${f.name} takes tender ${id} at (${b.home.q},${b.home.r})`);
    notify(b, t('MOD_VOY_FLEET_TENDER_TAKEN', { name: f.name }), 'success');
    changed();
    return true;
  };
  const sea = F.seaGround(get);
  /** A tender's road from `from` to within a hex of `hex`, over the water a boat may lie on: [] in reach, undefined with none. */
  const tenderRoad = (from, hex) => F.tenderRoad(from, hex, sea);
  /** The water a tender lies on to serve a stop on `hex`: the hex itself, else water beside it. */
  const tenderStand = (hex) => F.tenderStand(hex, sea);
  /** Why a courier in a tender does not row its route now (rowing home, hauled out, worn out, a storm); undefined when it may. */
  const tenderHold = (folk) => {
    const b = tenderOf(folk?.id);
    if (b === undefined) return undefined;
    if (b.row !== undefined) return whereText(folk);
    if (b.careen !== undefined) return t('MOD_VOY_HULL_CAREENING', { left: duration(Math.max(0, b.careen.until - now())) });
    if (b.cond <= 0) return t('MOD_VOY_FLEET_NEEDS_REPAIR', { kind: kindName(b.kind) });
    if (!F.isBeached(b) && stormOver(b) !== undefined) return t('MOD_VOY_FLEET_TENDER_STORM');
    return undefined;
  };
  /** The Courier job moved its Folk: the tender lies where its courier is, and each hex rowed wears it. */
  const tenderMoved = (folkId, hex, hexes) => {
    const b = tenderOf(folkId);
    if (b === undefined || b.row !== undefined || hex == null) return;
    let next = hexes > 0 ? F.afterRowing(b, hexes) : b;
    if (!same(next, hex)) next = { ...next, q: hex.q, r: hex.r };
    if (next === b) return;
    put(next);
    if (F.mustComeIn(next)) { callIn(b.id, { auto: true, text: t('MOD_VOY_FLEET_WORN_HOME', { name: api()?.folkById(folkId)?.name ?? '' }) }); return; }
    // Seen on the map as it goes; the page's line reads the same until something else changes.
    if (!offline()) { try { state.markers?.refresh?.(); } catch {} }
  };
  /** Sent away on foot from a tender that lies on its landing: it has stepped out, and the tender is free again. */
  const steppedOut = (folkId) => {
    const b = tenderOf(folkId);
    if (b === undefined || !F.isBeached(b) || b.row !== undefined) return;
    put({ ...b, crew: null });
    log(`fleet boat ${b.id} left on its landing: its Folk walked away`);
    changed();
  };
  /** Off the Courier job while out: it rows the tender home. */
  const dutyEnded = (folkId) => {
    const b = tenderOf(folkId);
    if (b !== undefined && b.row === undefined && !F.isBeached(b)) callIn(b.id, { auto: true });
  };

  // ---- rowing --------------------------------------------------------------------------------------------------------------
  /** The Folk arriving at its water now (its work is given from afar: the guards let it through), and what it came for. */
  let arrivingId;
  let arrivingAction;
  /** The boat lies on its landing again, with nobody in it; a Folk still out there is set ashore on the landing. */
  const beach = (b, why) => {
    const a = api();
    const f = b.crew === null ? undefined : a?.folkById(b.crew);
    const { row: _row, storm: _storm, held: _held, ...rest } = b;
    put({ ...rest, q: b.home.q, r: b.home.r, crew: null });
    // Only a Folk still in this boat comes ashore with it: one rowing it, or standing on its hex. One that walked away
    // from a tender on its landing, or that another hand moved, keeps its place and its walk.
    const aboard = f !== undefined && f.travel !== 'with' && (b.row !== undefined || same(f.place, b));
    if (aboard && (f.travel === 'walking' || !same(f.place, b.home))) { a.setPlace(f.id, { q: b.home.q, r: b.home.r }); a.setTravel(f.id, 'idle'); }
    if (aboard && b.kind === 'tender') { try { state.couriers?.relocate?.(f.id, b.home); } catch (e) { log('tender courier not moved', e); } }
    log(`fleet boat ${b.id} beached: ${why}`);
    changed();
  };
  /**
   * Calls a boat in: it rows home from where it lies. `auto` (worn out, its Folk's work taken away) skips the "stand
   * near it" rule. Where no water joins it to its landing (ice), its Folk walks it home at once.
   */
  const callIn = (id, { auto = false, text } = {}) => {
    const b = byId(id);
    if (b === undefined || b.row?.to === 'home') return false;
    if (F.isBeached(b) && b.row === undefined && b.crew === null) return false;
    if (!auto && dist(state.position(), b) > 1 && dist(state.position(), b.home) > 1) return refuse(t('MOD_VOY_FLEET_NEAR_BOAT'));
    // A tender on its landing with its courier in it: the courier steps out.
    if (F.isBeached(b) && b.row === undefined) { beach(b, 'called in on its landing'); return true; }
    const a = api();
    const f = b.crew === null ? undefined : a?.folkById(b.crew);
    const road = F.rowHome(b, getAny);
    if (f === undefined || road === undefined || road.length === 0) { beach(b, 'called in, no row'); return true; }
    // The row is written before the Folk is set rowing: Worker Folks tells at once of the work it loses and of its
    // move, and both are this row's own, not a Folk leaving its boat.
    const leg = F.rowLeg(road);
    put({ ...b, row: { road: leg.road.map((s) => ({ q: s.q, r: s.r, ms: s.ms })), start: now(), to: 'home', act: null, ...(leg.rest > 0 ? { rest: leg.rest } : {}) } });
    if (f.travel !== 'walking' && !a.setTravel(f.id, 'walking')) { beach(byId(id) ?? b, 'called in, could not row'); return true; }
    log(`${f.name} rows boat ${id} home: ${road.length} hexes`);
    notify(b, text ?? t('MOD_VOY_FLEET_HOME_SENT', { name: f.name, time: duration(road.length * F.ROW_MS) }));
    changed();
    return true;
  };
  const arriveOut = (b, f) => {
    const a = api();
    const last = b.row.road[b.row.road.length - 1];
    const dest = { q: last.q, r: last.r };
    const { row, ...rest } = b;
    // The Folk is set down while the row is still on the record: Worker Folks tells of the move at once, and it is
    // this row's own arrival, not a Folk leaving its boat.
    a.setPlace(f.id, dest);
    a.setTravel(f.id, 'idle');
    // Rowed along the coast: it is called in to the landing by this water from now on.
    put({ ...rest, q: dest.q, r: dest.r, ...(row.land === undefined ? {} : { home: { q: row.land.q, r: row.land.r } }) });
    let fish;
    try { fish = game.fishing.actions.getObjectByID(row.act); } catch { fish = undefined; }
    const skill = game.fishing;
    const holder = a.skills().find((s) => s.id === FISHING)?.holder ?? null;
    const why = fish === undefined ? t('MOD_VOY_FLEET_NO_FISH') : state.folkWorkAt?.(a.folkById(f.id), FISHING, fish, dest);
    if (why !== undefined) { callIn(b.id, { auto: true, text: t('MOD_VOY_FLEET_ARRIVED_CANT', { name: f.name, why }) }); return; }
    let started = false;
    arrivingId = f.id;
    arrivingAction = fish;
    try {
      // Started through the skill's own buttons, as a walk's arrival does. You on Fishing yourself: giving it to the
      // Folk stops your run (Worker Folks), as the popup said.
      const pl = state.planner;
      if ((holder === f.id || a.assign(f.id, FISHING)) && pl?.startable?.(FISHING) && !skill.isActive) started = pl.startAction(FISHING, fish) === true;
    } catch (e) { log('fleet arrival failed', e); } finally { arrivingId = undefined; arrivingAction = undefined; }
    if (a.folkById(f.id)?.skillId !== FISHING) { callIn(b.id, { auto: true, text: t('MOD_VOY_FLEET_ARRIVED_CANT', { name: f.name, why: t('MOD_VOY_WALK_REFUSED', { skill: skill.name }) }) }); return; }
    log(`${f.name} fishes ${row.act} from boat ${b.id} at (${dest.q},${dest.r}), started ${started}`);
    notify(b, t(started ? 'MOD_VOY_FLEET_ARRIVED' : 'MOD_VOY_FLEET_ARRIVED_HOLDS', { name: f.name, fish: fish.name }), 'success');
    changed();
  };
  const arriveHome = (b, f) => {
    const a = api();
    const { row: _row, storm: _storm, held: _held, ...rest } = b;
    put({ ...rest, q: b.home.q, r: b.home.r, crew: null });
    a.setPlace(f.id, { q: b.home.q, r: b.home.r });
    a.setTravel(f.id, 'idle');
    if (b.kind === 'tender') { try { state.couriers?.relocate?.(f.id, b.home); } catch (e) { log('tender courier not moved', e); } }
    log(`${f.name} beached boat ${b.id}`);
    notify(b, t('MOD_VOY_FLEET_HOME', { name: f.name }));
    changed();
  };
  /** A long row home goes in legs: at a leg's end short of the landing the next begins where it ended. True when it rows on. */
  const rowOn = (b, f) => {
    const last = b.row.road[b.row.road.length - 1];
    if (same(last, b.home)) return false;
    const here = { ...b, q: last.q, r: last.r };
    const road = F.rowHome(here, getAny);
    if (road === undefined || road.length === 0) return false;
    const leg = F.rowLeg(road);
    const start = b.row.start + b.row.road.reduce((n, x) => n + x.ms, 0);
    put({ ...here, row: { road: leg.road.map((s) => ({ q: s.q, r: s.r, ms: s.ms })), start, to: 'home', act: null, ...(leg.rest > 0 ? { rest: leg.rest } : {}) } });
    api().setPlace(f.id, { q: last.q, r: last.r });
    log(`fleet boat ${b.id} rows on home from (${last.q},${last.r}): ${road.length} hexes left`);
    return true;
  };
  const stepRow = (b, at) => {
    const a = api();
    const f = a.folkById(b.crew);
    if (f === undefined) { beach(b, 'its Folk is gone'); return; }
    // Worker Folks set it back (an assignment, or the mod without Voyage for a while): the row is over, on the landing.
    if (f.travel !== 'walking') { beach(b, 'its row ended outside Voyage'); return; }
    const pos = F.rowAt(b.row, at);
    if (pos.done) { if (b.row.to === 'out') arriveOut(b, f); else if (!rowOn(b, f)) arriveHome(b, f); return; }
    if (pos.at !== undefined && !same(pos.at, b)) {
      put({ ...b, q: pos.at.q, r: pos.at.r });
      a.setPlace(f.id, { q: pos.at.q, r: pos.at.r });
      changed();
    }
  };

  // ---- wear, storms and ice ---------------------------------------------------------------------------------------------------
  /** The storm over a boat now, or undefined. */
  // The boats lie on the world map: its storms, whichever map you are on.
  const stormOver = (b) => { try { return state.weather?.stormAt?.(b.q, b.r, undefined, 'world'); } catch { return undefined; } };
  const frozenIn = (b) => world()?.get(b.q, b.r)?.ice === true;
  /** One storm takes its toll once: the boat keeps the storm's mark while it is out, through a reload too. */
  const weather = (b) => {
    const st = stormOver(b);
    if (st === undefined) return;
    const key = `${st.k}:${st.born}`;
    if (b.storm === key) return;
    const next = { ...F.afterStorm(b), storm: key };
    put(next);
    const name = api()?.folkById(b.crew)?.name ?? '';
    log(`a storm over fleet boat ${b.id}: ${b.cond}% -> ${next.cond}%`);
    if (F.mustComeIn(next)) callIn(b.id, { auto: true, text: t('MOD_VOY_FLEET_WORN_HOME', { name }) });
    else notify(b, t('MOD_VOY_FLEET_STORM', { name, n: `${F.STORM_WEAR}` }), 'danger');
    changed();
  };
  /**
   * A storm or ice over a fishing boat stops its Folk's fishing where it lies, as the Worker box's Stop does (Worker
   * Folks asks its work guard only at a start): the Folk keeps Fishing, the boat keeps what it fished (`held`), and
   * the fishing starts again by itself once the water is clear.
   */
  const RESTART_RETRY_MS = 5 * 60000;
  const restartTried = new Map();
  const waterWork = (b) => {
    if (b === undefined || b.kind !== 'fishing' || b.crew === null || b.row !== undefined || F.isBeached(b)) return;
    const a = api();
    const f = a?.folkById(b.crew);
    if (f === undefined || f.skillId !== FISHING) return;
    const skill = game.fishing;
    const blocked = frozenIn(b) || stormOver(b) !== undefined;
    if (blocked) {
      // The Folk's run beside your own action; your own Fishing is yours to stop.
      if (!skill.isActive || game.activeAction === skill) return;
      const fishId = skill.activeFish?.id;
      if (!skill.stop()) return;
      if (typeof fishId === 'string') put({ ...b, held: fishId });
      log(`${f.name} stops fishing from boat ${b.id}: ${frozenIn(b) ? 'ice' : 'a storm'}`);
      changed();
      return;
    }
    if (b.held === undefined) return;
    const { held: _held, ...rest } = b;
    // Started by hand meanwhile: nothing is left to start again.
    if (skill.isActive) { restartTried.delete(b.id); put(rest); changed(); return; }
    // A start that was refused is tried again, a few minutes apart: the boat keeps what it fished until one takes.
    const last = restartTried.get(b.id);
    if (last !== undefined && now() - last < RESTART_RETRY_MS && now() >= last) return;
    let fish;
    try { fish = game.fishing.actions.getObjectByID(b.held); } catch { fish = undefined; }
    if (fish === undefined) { restartTried.delete(b.id); put(rest); changed(); return; }
    arrivingId = f.id;
    arrivingAction = fish;
    let started = false;
    try { const pl = state.planner; if (pl?.startable?.(FISHING)) started = pl.startAction(FISHING, fish) === true; } catch (e) { log('fleet restart failed', e); } finally { arrivingId = undefined; arrivingAction = undefined; }
    log(`${f.name} fishes ${b.held} again from boat ${b.id}, started ${started}`);
    if (!started) { restartTried.set(b.id, now()); return; }
    restartTried.delete(b.id);
    put(rest);
    changed();
  };
  /** Why the Folk in a boat does no work now (a storm over it), for Worker Folks' work guard; undefined otherwise. */
  const workRefusal = (folk) => {
    if (!afloat(folk)) return undefined;
    const b = boatOf(folk.id);
    if (frozenIn(b)) return { reason: t('MOD_VOY_FLEET_ICE_HOLD') };
    return stormOver(b) === undefined ? undefined : { reason: t('MOD_VOY_FLEET_STORM_HOLD') };
  };
  /** The share of its speed a worn boat leaves its Folk's Fishing; 1 for anyone else. */
  const rate = (skillId, folk) => (skillId === FISHING && folk != null && afloat(folk) ? F.wornRate(boatOf(folk.id)) : 1);
  /** A Fishing action done in the boat: its time wears the hull, and a hull at 0% rows home. */
  const fished = (folk, ms) => {
    const b = boatOf(folk?.id);
    if (b === undefined || b.row !== undefined || F.isBeached(b)) return;
    const next = F.afterFishing(b, ms);
    if (next.cond === b.cond) { put(next); return; }
    put(next);
    if (F.mustComeIn(next)) callIn(b.id, { auto: true, text: t('MOD_VOY_FLEET_WORN_HOME', { name: folk.name }) });
    else if (next.cond < F.WORN_COND && b.cond >= F.WORN_COND) notify(b, t('MOD_VOY_FLEET_WORN', { name: folk.name, cond: `${next.cond}` }), 'danger');
    changed();
  };

  // ---- the clock (the Voyage skill's passive tick, online and offline) ------------------------------------------------------
  let checked = false;
  /**
   * Once a character: a boat and its Folk must agree. A boat whose Folk is gone, or stands elsewhere, lies on its
   * landing again; a Folk left mid-row is set ashore there. A restore or another mod can leave either behind.
   */
  const reconcile = () => {
    const a = api();
    for (const b of fleet()) {
      if (b.crew === null) { if (!F.isBeached(b)) beach(b, 'out with nobody in it'); continue; }
      const f = a.folkById(b.crew);
      if (f === undefined) beach(b, 'its Folk is gone');
      // A tender lies where its courier is, on its landing or out; the courier walks (rows) or waits.
      else if (b.kind === 'tender') { if (b.row !== undefined ? f.travel !== 'walking' : f.travel === 'with' || !same(f.place, b)) beach(b, 'its courier is not in it'); }
      else if (b.row !== undefined ? f.travel !== 'walking' : F.isBeached(b) || f.travel !== 'idle' || !same(f.place, b)) beach(b, 'its Folk is not in it');
    }
    // A Folk left on the water with no boat under it (a backup put back, a save of Voyage's alone reset): set ashore
    // on the nearest land, as nobody stands on the water without one. A port's own hex is water with a quay: a Folk
    // there stands on the quay and stays.
    if (state.active?.() !== true) return;
    for (const f of a.folks()) {
      if (f.travel === 'with' || f.place == null || !onWorld(f.place) || boatOf(f.id) !== undefined) continue;
      const rec = getAny(f.place.q, f.place.r);
      if (!shipModel.isSea(rec) || shipModel.isPort(rec)) continue;
      const land = F.ashoreFrom(f.place, getAny);
      if (land === undefined) continue;
      a.setPlace(f.id, land);
      if (f.travel === 'walking' && f.job === COURIER_JOB) { try { state.couriers?.relocate?.(f.id, land); } catch (e) { log('courier not moved ashore', e); } }
      console.warn(`[Voyage] ${f.name} stood on the water at (${f.place.q},${f.place.r}) with no boat: set ashore at (${land.q},${land.r})`);
    }
  };
  let ticks = 0;
  const tick = () => {
    ticks += 1;
    if (ticks < 20) return;
    ticks = 0;
    if (api() === undefined || record() === undefined) return;
    // With no boat too: a save put back without its fleet can leave a Folk out on the water.
    if (!checked) { checked = true; try { reconcile(); } catch (e) { log('fleet check failed', e); } }
    const raw = record().fleet;
    if (!Array.isArray(raw) || raw.length === 0) return;
    const at = now();
    for (const id of fleet().map((b) => b.id)) {
      const b = byId(id);
      if (b === undefined) continue;
      if (b.careen !== undefined) { if (at >= b.careen.until) mendDone(b); }
      else if (b.row !== undefined) stepRow(b, at);
      else if (b.crew !== null && !F.isBeached(b)) { weather(b); waterWork(byId(id)); }
    }
    if (!offline() && fleet().some((b) => b.row !== undefined || b.careen !== undefined)) { try { const s = state.voyageSkill?.(); if (s !== undefined) s.renderQueue.page = true; } catch {} }
  };

  // ---- Worker Folks' events -----------------------------------------------------------------------------------------------------
  let listening = false;
  const listen = () => {
    const a = api();
    if (listening || a === undefined || typeof a.on !== 'function') return;
    listening = true;
    checked = false;
    // Fishing given to another Folk, or taken away: the boat comes in. Its own arrival gives it Fishing: nothing to do.
    a.on('folkAssigned', ({ folk, skillId }) => {
      try {
        const b = boatOf(folk?.id);
        if (b === undefined || skillId === FISHING || arrivingId === folk.id || F.isBeached(b) || b.row !== undefined) return;
        callIn(b.id, { auto: true });
      } catch (e) { log('fleet assignment failed', e); }
    });
    for (const name of ['folkFired', 'folkDied']) a.on(name, ({ folk }) => { try { const b = boatOf(folk?.id); if (b !== undefined) beach(b, name); } catch (e) { log('fleet crew loss failed', e); } });
    // Brought aboard, or moved by another hand: it has left its boat.
    a.on('folkMoved', ({ folk }) => {
      try {
        const b = boatOf(folk?.id);
        if (b === undefined) return;
        // A tender's courier moves with its boat at every look; only one brought back to you has left it.
        if (b.kind === 'tender') { if (folk.travel === 'with') beach(b, 'its courier came along'); return; }
        if (b.row !== undefined || F.isBeached(b)) return;
        if (folk.travel !== 'idle' || !same(folk.place, b)) beach(b, 'its Folk left it');
      } catch (e) { log('fleet move failed', e); }
    });
    a.on('folkActionDone', ({ folk, intervalMs }) => { try { if (folk?.skillId === FISHING && Number.isFinite(intervalMs)) fished(folk, intervalMs); } catch (e) { log('fleet wear failed', e); } });
  };
  ctx.onCharacterSelectionLoaded(listen);
  ctx.onCharacterLoaded(() => { listen(); checked = false; rawSeen = undefined; });

  // ---- words ---------------------------------------------------------------------------------------------------------------------
  /** What a boat is doing, in a line: { text, tone } ('warning' for what wants you). */
  const stateOf = (b) => {
    const a = api();
    const f = b.crew === null ? undefined : a?.folkById(b.crew);
    const at = now();
    if (b.careen !== undefined) return { text: t('MOD_VOY_FLEET_ST_MENDING', { time: duration(Math.max(0, b.careen.until - at)) }), tone: '' };
    if (b.row !== undefined) return { text: t(b.row.to === 'out' ? 'MOD_VOY_FLEET_ST_ROWING_OUT' : 'MOD_VOY_FLEET_ST_ROWING_HOME', { name: f?.name ?? '', time: duration(F.rowLeft(b.row, at)) }), tone: '' };
    if (b.kind === 'tender' && b.crew !== null && f !== undefined) {
      if (b.cond <= 0) return { text: t('MOD_VOY_FLEET_ST_WORN_OUT'), tone: 'warning' };
      if (!F.isBeached(b) && frozenIn(b)) return { text: t('MOD_VOY_FLEET_ST_ICE'), tone: 'warning' };
      if (!F.isBeached(b) && stormOver(b) !== undefined) return { text: t('MOD_VOY_FLEET_ST_STORM'), tone: 'warning' };
      const working = state.couriers?.holds?.(f) === true && state.couriers?.hasRoute?.(f.id) === true;
      return working ? { text: t('MOD_VOY_FLEET_ST_TENDING', { name: f.name }), tone: '' } : { text: t('MOD_VOY_FLEET_ST_NO_ROUTE', { name: f.name }), tone: 'warning' };
    }
    if (F.isBeached(b)) return b.cond <= 0 ? { text: t('MOD_VOY_FLEET_ST_WORN_OUT'), tone: 'warning' } : { text: t('MOD_VOY_FLEET_ST_BEACHED', { where: landingWords(b) }), tone: '' };
    if (frozenIn(b)) return { text: t('MOD_VOY_FLEET_ST_ICE'), tone: 'warning' };
    if (stormOver(b) !== undefined) return { text: t('MOD_VOY_FLEET_ST_STORM'), tone: 'warning' };
    let fish;
    try { fish = f?.skillId === FISHING && game.fishing.isActive ? game.fishing.activeFish?.name ?? game.fishing.activeFishingArea?.name : undefined; } catch { fish = undefined; }
    if (fish !== undefined) return { text: t('MOD_VOY_FLEET_ST_FISHING', { name: f.name, fish }), tone: '' };
    return { text: t('MOD_VOY_FLEET_ST_IDLE', { name: f?.name ?? '' }), tone: 'warning' };
  };
  /** A Folk's place in words while it is in a boat (the card's line), or undefined. */
  const whereText = (folk) => {
    const b = boatOf(folk?.id);
    if (b === undefined) return undefined;
    // The card and the courier's row already carry the name.
    if (b.row !== undefined) return t(b.row.to === 'out' ? 'MOD_VOY_FLEET_FOLK_ROWING_OUT' : 'MOD_VOY_FLEET_FOLK_ROWING_HOME', { time: duration(F.rowLeft(b.row, now())) });
    if (F.isBeached(b)) return undefined;
    return t('MOD_VOY_FLEET_FOLK_AT', { where: state.ship?.whereIs?.({ q: b.q, r: b.r }) ?? '' });
  };
  /** Why a rowing Folk takes no order (its card's foot line, a refused order's toast); undefined when it is not rowing. */
  const rowingText = (folk) => (boatOf(folk?.id)?.row === undefined ? undefined : t('MOD_VOY_FLEET_ROW_BUSY'));
  /** Why a Folk in a boat takes no order but its own Fishing; undefined for anyone else, and for that. */
  const orderRefusal = (folk, { action, skillId, jobId }) => {
    if (rowing(folk)) return { reason: rowingText(folk) };
    // Out in a tender: the Courier job and nothing else, until it is called in. Taking the job away rows it home.
    const tb = tenderOf(folk?.id);
    if (tb !== undefined) {
      if (F.isBeached(tb)) return undefined;
      const other = (action === 'assign' && skillId != null) || (action === 'job' && jobId != null && jobId !== COURIER_JOB);
      return other ? { reason: t('MOD_VOY_FLEET_CALL_IN_FIRST', { name: folk.name }) } : undefined;
    }
    if (!afloat(folk)) return undefined;
    if (action === 'assign' && (skillId === FISHING || skillId === null || skillId === undefined)) return undefined;
    if (action === 'assign' || action === 'job') return { reason: t('MOD_VOY_FLEET_CALL_IN_FIRST', { name: folk.name }) };
    return undefined;
  };

  // ---- the Put out popup -----------------------------------------------------------------------------------------------------------
  /** A tender's: who takes it. Its route is the Folk's own Courier route, set where every route is. */
  const askTender = (b, folks, done) => {
    const who = folks.map((f) => ({ value: f.id, label: f.name, media: f.portrait }));
    const first = folks.find((f) => state.couriers?.hasRoute?.(f.id) === true) ?? folks[0];
    const html = helpLayout.msgHtml([esc(t('MOD_VOY_FLEET_TENDER_TEXT'))])
      + `<div class="voyage-section voyage-crew-work mt-2"><div id="voyage-fleet-who-label" class="font-w600 mb-1">${esc(t('MOD_VOY_FLEET_OUT_WHO'))}</div>${helpLayout.pickHtml('voyage-fleet-who', 'voyage-fleet-who-label', who, first.id)}</div>`;
    const cls = { ...SWAL_CLASS, popup: 'voyage-ui voyage-popup-fit' };
    SwalLocale.fire({
      didRender: state.popupDidRender,
      customClass: typeof createSwalCustomClass === 'function' ? createSwalCustomClass(cls) : cls,
      title: helpLayout.titleName(kindName(b.kind)),
      html,
      imageUrl: media(b.kind),
      ...helpLayout.MSG_IMAGE,
      showCancelButton: true,
      confirmButtonText: t('MOD_VOY_FLEET_PUT_OUT'),
      cancelButtonText: t('MOD_VOY_FLEET_CANCEL'),
      didOpen: (el) => { helpLayout.bindPick(el, 'voyage-fleet-who'); helpLayout.followMenus(Swal.getHtmlContainer(), menuPlace, log); },
      preConfirm: () => document.getElementById('voyage-fleet-who')?.value ?? '',
    }).then((r) => {
      if (!r.isConfirmed) return;
      try { if (takeTender(b.id, r.value)) done?.(); } catch (e) { log('tender not taken', e); }
    });
  };
  const askOut = (id, done) => {
    const b = byId(id);
    if (b === undefined) return;
    const why = outRefusal(b);
    if (why !== undefined) { if (why !== '') refuse(why); return; }
    const folks = hands(b);
    if (b.kind === 'tender') { askTender(b, folks, done); return; }
    const list = waters(b, folks[0]);
    // Winter ice by the landing: the reason is the ice, not the fish.
    if (list.length === 0) { refuse(t(nbs(b.home).some((r) => r?.ice === true) ? 'MOD_VOY_FLEET_ICE_SHORE' : 'MOD_VOY_FLEET_NO_FISH')); return; }
    const holder = api().skills().find((s) => s.id === FISHING)?.holder ?? null;
    const who = folks.map((f) => ({ value: f.id, label: f.name, media: f.portrait }));
    const what = list.map((w) => ({ value: w.fish.id, label: t('MOD_VOY_FLEET_OUT_CHOICE', { fish: w.fish.name, hexes: hexesText(w.d), time: duration(w.ms) }), media: w.fish.media }));
    const first = folks.find((f) => f.id === holder) ?? folks[0];
    // The boat's name is a name: "Fishing" in it is not the skill, so it takes no skill icon.
    const lines = [esc(t('MOD_VOY_FLEET_OUT_TEXT', { kind: '\u0001' })).replace('\u0001', `<span data-no-skill-names>${esc(kindName(b.kind))}</span>`)];
    if (list.some((w) => w.land !== undefined)) lines.push(esc(t('MOD_VOY_FLEET_OUT_MOVES', { hexes: hexesText(F.ROW_MAX) })));
    try { if (game.fishing.isActive && holder === null) lines.push(esc(t('MOD_VOY_FLEET_OUT_YOURS'))); } catch {}
    const html = helpLayout.msgHtml(lines)
      + `<div class="voyage-section voyage-crew-work mt-2"><div id="voyage-fleet-who-label" class="font-w600 mb-1">${esc(t('MOD_VOY_FLEET_OUT_WHO'))}</div>${helpLayout.pickHtml('voyage-fleet-who', 'voyage-fleet-who-label', who, first.id)}</div>`
      + `<div class="voyage-section voyage-crew-work mt-2"><div id="voyage-fleet-what-label" class="font-w600 mb-1">${esc(t('MOD_VOY_FLEET_OUT_WHAT'))}</div>${helpLayout.pickHtml('voyage-fleet-what', 'voyage-fleet-what-label', what, what[0].value)}</div>`;
    const cls = { ...SWAL_CLASS, popup: 'voyage-ui voyage-popup-fit' };
    SwalLocale.fire({
      didRender: state.popupDidRender,
      customClass: typeof createSwalCustomClass === 'function' ? createSwalCustomClass(cls) : cls,
      title: t('MOD_VOY_FLEET_OUT_TITLE'),
      html,
      imageUrl: media(b.kind),
      ...helpLayout.MSG_IMAGE,
      showCancelButton: true,
      confirmButtonText: t('MOD_VOY_FLEET_PUT_OUT'),
      cancelButtonText: t('MOD_VOY_FLEET_CANCEL'),
      didOpen: (el) => { helpLayout.bindPick(el, 'voyage-fleet-who'); helpLayout.bindPick(el, 'voyage-fleet-what'); helpLayout.followMenus(Swal.getHtmlContainer(), menuPlace, log); },
      preConfirm: () => ({ who: document.getElementById('voyage-fleet-who')?.value ?? '', what: document.getElementById('voyage-fleet-what')?.value ?? '' }),
    }).then((r) => {
      if (!r.isConfirmed) return;
      try { if (putOut(id, r.value.who, r.value.what)) done?.(); } catch (e) { log('put out failed', e); }
    });
  };

  // ---- the Repair popup -------------------------------------------------------------------------------------------------------------
  /** Repairing asks first: what it takes, how far it mends and how long the boat lies hauled out. */
  const askMend = (id, done) => {
    const b = byId(id);
    const info = repairInfo(id);
    if (b === undefined || info === undefined) return;
    if (info.blocker !== undefined) { refuse(info.blocker); return; }
    const whole = (n) => { try { return numberWithCommas(n); } catch { return `${n}`; } };
    const stacks = logStacks();
    const pitch = pitchItem();
    const rows = [helpLayout.costHtml(stacks[0]?.item.media ?? '', shortNumber(info.plan.logs), false, t('MOD_VOY_PAGE_HULL_LOGS'), whole(info.plan.logs))];
    if (pitch !== undefined) rows.push(helpLayout.costHtml(pitch.media, shortNumber(info.plan.pitch), false, pitch.name, whole(info.plan.pitch)));
    SwalLocale.fire({
      didRender: state.popupDidRender,
      customClass: typeof createSwalCustomClass === 'function' ? createSwalCustomClass(SWAL_CLASS) : SWAL_CLASS,
      title: helpLayout.titleName(kindName(b.kind)),
      html: helpLayout.msgHtml([esc(t('MOD_VOY_FLEET_MEND_TEXT'))]) + helpLayout.priceBand(rows),
      imageUrl: media(b.kind),
      ...helpLayout.MSG_IMAGE,
      showCancelButton: true,
      confirmButtonText: t('MOD_VOY_PAGE_HULL_REPAIR_TIME', { cond: `${info.plan.to}`, time: duration(info.ms) }),
      cancelButtonText: t('MOD_VOY_FLEET_CANCEL'),
    }).then((r) => {
      if (!r.isConfirmed) return;
      try { if (repair(id)) done?.(); } catch (e) { log('fleet repair failed', e); }
    });
  };
  /** Building asks first, as every purchase on the page does (the game's own purchase confirmations setting decides). */
  const askBuild = (kind, done) => {
    const info = buildInfo(kind);
    if (info === undefined) return;
    if (info.blocker !== undefined) { refuse(info.blocker); return; }
    helpLayout.confirmBuy({ name: kindName(kind), picture: media(kind), didRender: state.popupDidRender, costs: costsOf(info.price), num: shortNumber, build: true }, () => {
      try { if (build(kind)) done?.(); } catch (e) { log('fleet build failed', e); }
    });
  };

  // ---- the Voyage page ---------------------------------------------------------------------------------------------------------------
  const section = (html) => `<div class="voyage-section">${html}</div>`;
  const button = (what, cls, label, { id, kind, why } = {}) => {
    const at = `${id === undefined ? '' : ` data-id="${esc(id)}"`}${kind === undefined ? '' : ` data-kind="${esc(kind)}"`}`;
    return why === undefined ? `<button type="button" class="btn ${cls}" data-voyage-fleet="${what}"${at}>${esc(label)}</button>`
      : `<button type="button" class="btn ${cls.includes('btn-sm') ? 'btn-sm ' : ''}btn-outline-secondary disabled" data-voyage-fleet="${what}"${at} aria-disabled="true" data-why="${esc(why)}">${esc(label)}</button>`;
  };
  const cost = (itemMedia, need, have, name, itemId) => {
    const wide = t('MOD_VOY_PAGE_HAVE', { count: '' }).startsWith('（');
    const tip = `${name}${wide ? '' : ' '}${t('MOD_VOY_PAGE_HAVE', { count: shortNumber(have) })}`;
    return `<span class="voyage-cost voyage-cost-cell" title="${esc(tip)}"${itemId ? ` data-tip-item="${esc(itemId)}"` : ` data-tip-media="${esc(itemMedia)}"`}><img src="${itemMedia}" alt="">`
      + `<b class="${have >= need ? 'voyage-cost-ok' : 'text-danger'}">${shortNumber(need)}</b>${itemId ? `<span class="voyage-cost-name">${esc(name)}</span>` : ''}</span>`;
  };
  /** A boat the Shipwright builds next, as his other offers: its cost and why not yet. */
  const offerHtml = (info) => {
    const costs = [cost(game.gp.media, info.price.gp, game.gp.amount, game.gp.name)];
    for (const { id, quantity } of info.price.items) { const it = game.items.getObjectByID(id); if (it !== undefined) costs.push(cost(it.media, quantity, game.bank.getQty(it), it.name, it.id)); }
    return section(`<div class="d-flex align-items-center"><img class="voyage-hull-icon mr-2" src="${media(info.kind)}" alt="">`
      + `<div><div class="voyage-big-head my-0">${esc(t('MOD_VOY_FLEET_BUILD_HEAD', { kind: kindName(info.kind) }))}</div><div>${esc(t(BLURB_KEY[info.kind] ?? BLURB_KEY.fishing))}</div></div></div>`
      + `<div class="voyage-cost-cells mt-2">${costs.join('')}</div>`
      + (info.blocker === undefined ? `<div class="voyage-hold-main">${button('build', 'btn-success', t('MOD_VOY_FLEET_BUILD_BUTTON'), { kind: info.kind })}</div>`
        : info.why === 'cost' ? '' : `<div class="text-warning mt-2">${esc(info.blocker)}</div>`));
  };
  /** The Shipwright's offers: [{ html, ready }], the boats still to build. */
  const offers = () => F.FLEET_KINDS.map(buildInfo).filter((x) => x !== undefined).map((info) => ({ html: offerHtml(info), ready: info.blocker === undefined }));
  /** A boat's line in the Ship block: what it is doing, its condition, and what you can tell it. */
  const rowHtml = (b) => {
    const st = stateOf(b);
    const out = outRefusal(b);
    const mend = repairInfo(b.id);
    const buttons = [];
    if (F.isBeached(b) && b.row === undefined && b.careen === undefined && b.crew === null) buttons.push(button('out', 'btn-sm btn-outline-success', t('MOD_VOY_FLEET_PUT_OUT'), { id: b.id, why: out === '' ? undefined : out }));
    if ((!F.isBeached(b) || b.crew !== null) && b.row?.to !== 'home') buttons.push(button('in', 'btn-sm btn-outline-info', t('MOD_VOY_FLEET_CALL_IN'), { id: b.id }));
    if (b.cond < 100 && b.careen === undefined) buttons.push(button('mend', 'btn-sm btn-outline-info', t('MOD_VOY_FLEET_MEND'), { id: b.id, why: mend?.blocker }));
    if (dist(state.position(), b) > 0) buttons.push(button('find', 'btn-sm btn-outline-info', t('MOD_VOY_PAGE_FIND_SHIP'), { id: b.id }));
    const condCls = b.cond < F.WORN_COND ? 'text-warning' : 'text-muted';
    return section(`<div class="voyage-row"><div class="d-flex align-items-center"><img class="voyage-hull-icon mr-2" src="${media(b.kind)}" alt="">`
      + `<div><div><b>${esc(kindName(b.kind))}</b>${esc(t('MOD_VOY_COLON'))}<span class="${st.tone === 'warning' ? 'text-warning' : ''}">${esc(st.text)}</span></div>`
      + `<div class="${condCls}">${esc(t('MOD_VOY_FLEET_COND', { cond: `${b.cond}` }))}</div></div></div>`
      + `${buttons.length > 1 ? `<div class="voyage-row-acts">${buttons.join('')}</div>` : buttons.join('')}</div>`);
  };
  /**
   * The boats' lines, under the vessels'; '' with none built. Without Worker Folks there is nobody to row them or to
   * name in them: they wait in the save, off the page as off the map.
   */
  const html = () => { if (api() === undefined) return ''; try { const rows = fleet().map(rowHtml).join(''); return rows === '' ? '' : `<div class="voyage-fleet-rows">${rows}</div>`; } catch (e) { log('fleet rows failed', e); return ''; } };
  const signature = () => { try { return `${api() === undefined ? 0 : 1};` + fleet().map((b) => `${b.id}${b.q},${b.r},${b.cond},${b.crew},${b.row?.to ?? ''},${b.careen?.until ?? ''}`).join(';') + `|${fleet().filter((b) => !F.isBeached(b)).map((b) => (stormOver(b) === undefined ? 0 : 1)).join('')}`; } catch { return ''; } };
  const find = (b) => {
    try {
      state.openPage(game.pages.getObjectByID('melvorAoD:Cartography'));
      setTimeout(() => { try { state.ship?.centreOn?.({ q: b.q, r: b.r }); } catch (e) { log('fleet map centre failed', e); } }, 100);
    } catch (e) { log('fleet find failed', e); }
  };
  /** A click in the Ship block; true when it was one of the fleet's. */
  const onClick = (e, done) => {
    const el = e.target instanceof Element ? e.target.closest('[data-voyage-fleet]') : null;
    if (el === null) return false;
    if (el.getAttribute('aria-disabled') === 'true') { state.refused?.(el.dataset.why); return true; }
    const id = el.dataset.id;
    const what = el.dataset.voyageFleet;
    if (what === 'build') askBuild(el.dataset.kind, done);
    else if (what === 'out') askOut(id, done);
    else if (what === 'in') { if (callIn(id)) done?.(); }
    else if (what === 'mend') askMend(id, done);
    else if (what === 'find') { const b = byId(id); if (b !== undefined) find(b); }
    return true;
  };

  const out = {
    list: fleet, byId, boatOf, afloat, rowing, atSea, on,
    tenderOf, tenderRoad, tenderStand, tenderHold, tenderMoved, dutyEnded, steppedOut, takeTender,
    buildInfo, build, repairInfo, repair, hands, waters, outRefusal, putOut, askOut, callIn, tick,
    arriving: () => arrivingId, arrivingAction: () => arrivingAction,
    orderRefusal, workRefusal, rate, whereText, rowingText, stateOf,
    offers, html, signature, onClick, media, kindName, askBuild, askMend,
    /** For the map: each boat's hex, kind and whether it is out, rowing or beached. */
    marks: () => fleet().map((b) => ({ id: b.id, kind: b.kind, q: b.q, r: b.r, state: b.row !== undefined ? 'rowing' : F.isBeached(b) ? 'beached' : b.kind === 'tender' ? 'rowing' : 'out' })),
    /** For the dev hooks: a free boat on the landing beside you, a boat's condition set, the fleet emptied. */
    dev: {
      give(kind = 'fishing') {
        const landing = landingNear();
        if (record() === undefined || landing === undefined) return 'no landing beside you (stand on a coast you know)';
        if (F.buildBlocker(kind, fleet(), 120)?.why === 'full') return `every ${kind} boat is built`;
        const boat = F.newBoat(fleet(), kind, landing);
        setFleet([...fleet(), boat]);
        changed();
        return boat;
      },
      cond(id, n) { const b = byId(id); if (b === undefined) return `no boat ${id}`; put({ ...b, cond: Math.max(0, Math.min(100, Math.floor(n))) }); changed(); return byId(id); },
      clear() { for (const b of fleet()) if (!F.isBeached(b) || b.row !== undefined) beach(b, 'dev clear'); setFleet([]); changed(); return 'no boats'; },
    },
    /** Checks the boats against their Folks again (a restore put the save back). */
    recheck: () => { checked = false; rawSeen = undefined; },
  };
  state.fleet = out;
  return out;
}
