// Couriers on the road (round 4, with Worker Folks): the Courier job, a Folk that walks a looping route and carries what
// the Folks there hold. The route rules are in courier-model.mjs; the goods stay in the courier's own Worker Folks room
// and move through its carry calls. Time comes only from the job's work(), so a strike, no Shift Slot or a guard freezes
// a courier with no code of its own here. It stays travel 'walking' for its whole duty, on land hexes only.

export function install(ctx, { state, M, W, H, N, rules, log }) {
  const t = (key, vars) => (vars === undefined ? getLangString(key) : templateLangString(key, vars));
  const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // A courier walks one map, the world map or the Abyss (`m` on its record, its bank stops carrying the same): its own
  // hexes (where it stands, its road, a packet's sea) are bare numbers on that map, read on that map's table whichever
  // is shown, and a route never crosses the portal. A Folk's place, a tent and you carry a map, so `distance` and `same`
  // keep the maps apart; `flat` measures within one route's map. Without a Worker Folks that keeps a place's map
  // (state.folksMapOk) every courier is on the world map and none is set or started from the Abyss.
  const mapOf = (h) => state.mOf?.(h);
  const distance = (a, b) => (mapOf(a) !== mapOf(b) ? Infinity : (Math.abs(a.q - b.q) + Math.abs(a.r - b.r) + Math.abs(a.q + a.r - b.q - b.r)) / 2);
  const flat = (a, b) => (Math.abs(a.q - b.q) + Math.abs(a.r - b.r) + Math.abs(a.q + a.r - b.q - b.r)) / 2;
  const same = (a, b) => a != null && b != null && a.q === b.q && a.r === b.r && mapOf(a) === mapOf(b);
  const mapsOk = () => state.folksMapOk?.() === true;
  /** A bare hex of a route as a place on its map: { q, r }, plus `m` on the Abyss. */
  const tag = (h, m) => (h == null ? h : m === 'abyss' ? { q: h.q, r: h.r, m } : { q: h.q, r: h.r });
  /** A road's hexes with their map, for what they cost and spoil: on the Abyss the same numbers are other land. */
  const onMap = (steps, m) => (m === 'abyss' ? (steps ?? []).map((s) => ({ ...s, m })) : steps);
  /** One map's terrain ('abyss', or undefined for the world map), wherever you are. */
  const tableOf = (m) => state.terrain?.for?.(m) ?? state.terrain;
  /** One map's game WorldMap, for its places' names and the game's travel prices. */
  const gameMapOf = (m) => {
    try {
      const cart = game.cartography;
      return cart?.worldMaps?.getObjectByID(tableOf(m)?.meta?.mapId ?? (m === 'abyss' ? 'voyage:Abyss' : 'melvorAoD:Melvor')) ?? cart?.activeMap;
    } catch { return undefined; }
  };
  /** The map a courier walks: its record's, else where the Folk is (your map while it is with you). */
  const courierMap = (id) => {
    const c = couriers()?.[id];
    // A deleted route binds no one once its courier is off its packet: the next one starts where the Folk stands.
    if (c !== undefined && (c.retired !== true || c.crossing !== undefined)) return M.mapOf(c);
    const f = folksApi()?.folkById(id);
    if (f === undefined) return undefined;
    return f.travel === 'with' ? state.mapM?.() : mapOf(f.place);
  };
  /** The map of a route being set: its bank stops', or before it has one, its courier's. */
  const mapFor = (id, stops) => ((stops ?? []).some((x) => x?.kind === 'bank') ? M.routeMap(stops) : courierMap(id));
  /** Why no route is set or started from the Abyss (a Worker Folks that keeps no map there). */
  const abyssText = () => t('MOD_VOY_COURIER_ABYSS', { home: state.abyss?.names?.().home ?? 'Melvor' });
  /** Why a courier can't work a route on the other map than where it stands. */
  const otherMapText = (name) => t('MOD_VOY_COURIER_OTHER_MAP', { name });
  const now = () => state.gameNow?.() ?? state.clockNow?.() ?? Date.now();

  /** Worker Folks with the carry calls, whether or not Voyage's guards are on yet. */
  const folksApi = () => {
    const a = state.folksApi?.();
    return a !== undefined && a.version >= M.COURIER_API && typeof a.carryTake === 'function' && typeof a.registerJob === 'function' ? a : undefined;
  };
  const api = () => (state.folksGuarded ? folksApi() : undefined);
  const record = () => { const s = state.voyageSkill?.(); return s !== undefined && s.futureRaw === undefined ? s.record : undefined; };
  /** The saved couriers, cleaned once per loaded record. */
  const cleaned = new WeakSet();
  const couriers = () => {
    const r = record();
    if (r === undefined) return undefined;
    if (!cleaned.has(r)) { r.couriers = M.cleanCouriers(r.couriers); cleaned.add(r); }
    return r.couriers;
  };
  const purchaseOf = (id) => { try { return game.shop.purchases.getObjectByID(id); } catch { return undefined; } };
  const bought = (id) => { const p = purchaseOf(id); try { return p !== undefined && game.shop.getPurchaseCount(p) > 0; } catch { return false; } };
  const licence = () => purchaseOf(M.LICENCE_ID);
  const owned = () => bought(M.LICENCE_ID);
  /**
   * The Licence for map `m`: the world's, and on the Abyss the Abyssal Courier's Licence too (the user, 16 Dec 2026).
   * Asked when a route is set and when a Folk takes the job; a courier already on its round goes on without it.
   */
  const licensedOn = (m) => M.licencesFor(m).every(bought);
  /** Why a route on the Abyss can't be set or started: the purchase it needs, by name. */
  const abyssLicenceText = () => t('MOD_VOY_COURIER_ABYSS_LICENCE', { name: purchaseOf(M.ABYSS_LICENCE_ID)?.name ?? "Abyssal Courier's Licence" });
  /** Why this route (its stops, or before it has a bank stop, its courier's map) can't be saved: the Licence it lacks. */
  const licenceRefusal = (id, stops) => (licensedOn(mapFor(id, stops)) ? undefined : abyssLicenceText());
  /** The job is open: the Licence bought, the rules on and Folks holding what they make. */
  const usable = () => api() !== undefined && state.active?.() === true && state.settings.haul?.() !== false && owned();
  const holds = (folk) => folk?.job === M.COURIER_JOB;
  const hasRoute = (id) => couriers()?.[id] !== undefined;
  /** Supply Contracts for map `m`: on the Abyss the Abyssal Supply Contracts too. */
  const hasContracts = (m) => M.contractsFor(m).every(bought);
  const hiringLevel = () => { try { return game.skills.getObjectByID('worker_folks:Hiring')?.level ?? 0; } catch { return 0; } };
  /** Far supply lines ride with couriers on map `m`: that map's Supply Contracts and Hiring 60. */
  const carriesLinks = (m) => usable() && hasContracts(m) && hiringLevel() >= M.CARRIED_LINK_HIRING;

  // ---- the tender (the Folk fleet): a courier in one rows its route over the water near land ---------------------------
  /** The tender this Folk crews, or undefined: with one its roads are sea roads, it takes no packet and packs no road food. */
  const tenderOf = (id) => { try { return state.fleet?.tenderOf?.(id); } catch { return undefined; } };
  const inTender = (id) => id !== undefined && tenderOf(id) !== undefined;

  // ---- where a stop is, and what is done there ---------------------------------------------------------------------
  const tents = () => { try { return state.outposts?.list?.() ?? []; } catch { return []; } };
  /**
   * A stop's hex now, as bare numbers on the route's map `m`; undefined while it is away (a Folk on its way or on the
   * other map, a tent struck). A bank stop is always there.
   */
  const stopHexOn = (m, id) => (stop) => {
    if (stop.kind === 'bank') return M.mapOf(stop) === m ? { q: stop.q, r: stop.r } : undefined;
    if (stop.kind === 'folk') {
      const f = api()?.folkById(stop.id);
      // Nothing reaches a boat over land: a Folk out in its fishing boat is away for every courier but one in a tender.
      if (f !== undefined && !inTender(id) && state.fleet?.afloat?.(f) === true) return undefined;
      return f !== undefined && f.travel === 'idle' && f.place != null && mapOf(f.place) === m ? { q: f.place.q, r: f.place.r } : undefined;
    }
    const tent = tents().find((x) => x.key === stop.key);
    return tent === undefined || mapOf(tent) !== m ? undefined : { q: tent.q, r: tent.r };
  };
  /** A stop's place now with its map, wherever it is (the editor's marks); undefined while it is away. */
  const stopPlace = (stop) => {
    if (stop.kind === 'bank') return tag(stop, M.mapOf(stop));
    if (stop.kind === 'folk') { const f = api()?.folkById(stop.id); return f !== undefined && f.travel === 'idle' && f.place != null ? f.place : undefined; }
    return tents().find((x) => x.key === stop.key);
  };
  const stopName = (stop) => {
    if (stop.kind === 'folk') return api()?.folkById(stop.id)?.name ?? '';
    if (stop.kind === 'depot') return tents().find((x) => x.key === stop.key)?.name ?? t('MOD_VOY_ROUTE_TENT_GONE');
    // A bank stop by its place's name (the port, the city), else the land it is on, on its own map.
    try {
      const poi = gameMapOf(M.mapOf(stop))?.getHex?.(new HexCoords(stop.q, stop.r))?.pointOfInterest;
      if (typeof poi?.name === 'string' && poi.name !== '') return poi.name;
    } catch {}
    return state.landWords?.(stop)?.text ?? '';
  };
  /** The tent a Folk stands by, for a route that stops there. */
  const depotOf = (folkId) => {
    const f = folksApi()?.folkById(folkId);
    return f !== undefined && f.travel === 'idle' && f.place != null ? H.depotFor(f.place, tents(), distance)?.key : undefined;
  };
  /** A supplier's linked goods ride on the stock side when this courier's route also serves the receiver. */
  const takeOptions = (a, id, supplierId) => {
    if (!carriesLinks(M.mapOf(couriers()?.[id]))) return {};
    const link = a.supplyLinks?.().find((l) => l.supplierId === supplierId);
    return link !== undefined && M.routeServes(couriers()?.[id], link.receiverId, depotOf) ? { forReceiver: link.receiverId } : {};
  };
  /** Takes what a tent's Folks hold (their town goods sit in their own rooms, never in the depot): what moved, by whom. */
  const takeFromDepot = (a, id, key) => {
    const moved = [{ key: M.depotKey(key), ms: a.carryTake(id, { depot: key }, {})?.ms ?? 0 }];
    const up = tents();
    for (const f of a.folks()) {
      if (f.id === id || f.travel !== 'idle' || f.place == null) continue;
      if (H.depotFor(f.place, up, distance)?.key === key) moved.push({ key: M.folkKey(f.id), ms: a.carryTake(id, { folk: f.id }, takeOptions(a, id, f.id))?.ms ?? 0 });
    }
    return moved;
  };
  /** At a bank stop: loads what the route's Folks use. A deleted route's leftovers go home. */
  const loadInputs = (a, id) => {
    if (!hasContracts(M.mapOf(couriers()?.[id]))) return;
    const stopHex = stopHexOn(M.mapOf(couriers()?.[id]), id);
    const stops = M.inputStops(M.routeOf(couriers()?.[id]) ?? [], { self: id, isLive: (s) => stopHex(s) !== undefined });
    const plan = a.carryInputsPlan(id, stops);
    if (plan === undefined) return;
    const inBank = (itemId) => {
      const item = game.items.getObjectByID(itemId);
      return item === undefined ? 0 : game.bank.getQty(item);
    };
    a.carryLoadInputs(id, { ...plan, take: M.capInputs(plan.take, inBank) });
  };
  /** Folk id → what it brought to the bank during a catch-up, for the Welcome Back box. Not saved. */
  const awayTally = new Map();
  const tallyAway = (id, got) => {
    const items = (got?.items ?? []).reduce((sum, x) => sum + (x.qty ?? 0), 0);
    if (items <= 0) return;
    const was = awayTally.get(id) ?? { trips: 0, items: 0, fares: 0 };
    awayTally.set(id, { ...was, trips: was.trips + 1, items: was.items + items });
  };
  const tallyFare = (id, gp) => {
    const was = awayTally.get(id) ?? { trips: 0, items: 0, fares: 0 };
    awayTally.set(id, { ...was, fares: was.fares + gp });
  };
  /**
   * The same, for a courier on the map you are not on (online): told on your way back through the portal (walks.mjs
   * shows the box). Folk id → { m, trips, items, fares }. Not saved.
   */
  const elsewhereTally = new Map();
  const awayFrom = (m) => state.abyss !== undefined && m !== state.mapM?.();
  const tallyElsewhere = (id, m, got, gp = 0) => {
    const items = (got?.items ?? []).reduce((sum, x) => sum + (x.qty ?? 0), 0);
    if (items <= 0 && !(gp > 0)) return;
    const was = elsewhereTally.get(id) ?? { m, trips: 0, items: 0, fares: 0 };
    elsewhereTally.set(id, { m, trips: was.trips + (items > 0 ? 1 : 0), items: was.items + items, fares: was.fares + gp });
  };
  const visit = (a, id, stop, offline, m) => {
    const carried = [];
    if (stop.kind === 'bank') {
      a.carryToTown?.(id);
      const got = a.carryToBank(id);
      // What found no bank slot stays aboard: said as for goods you collect.
      try { state.haul?.tellLeft?.(id, a.folkById(id)?.name ?? '', got?.left ?? []); } catch (e) { log('courier: goods left aboard not told', e); }
      if (offline) tallyAway(id, got);
      else if (awayFrom(m)) tallyElsewhere(id, m, got);
      loadInputs(a, id);
    } else if (stop.kind === 'folk') {
      const gave = hasContracts(m) ? a.carryGive(id, { folk: stop.id }, {}) : undefined;
      const took = a.carryTake(id, { folk: stop.id }, takeOptions(a, id, stop.id));
      carried.push({ key: M.folkKey(stop.id), ms: (gave?.ms ?? 0) + (took?.ms ?? 0) });
    } else {
      const gave = hasContracts(m) ? a.carryGive(id, { depot: stop.key }, {}) : undefined;
      carried.push({ key: M.depotKey(stop.key), ms: gave?.ms ?? 0 }, ...takeFromDepot(a, id, stop.key));
    }
    return { full: M.loadFull(a.room(id)), carried };
  };

  // ---- the job ------------------------------------------------------------------------------------------------------
  /** Its place on the route's map `m`: a bare hex of the route tagged with the map. */
  const standOn = (a, id, hex, m) => {
    const place = tag(hex, m);
    if (!same(a.folkById(id)?.place, place)) a.setPlace(id, place);
  };
  /** Roads on foot, whoever walks them. A search over the map is dear and the map fills in slowly: kept ten game minutes. */
  const ROAD_KEEP_MS = 600000;
  const roadMemo = new Map();
  let roadsSince = 0;
  /** The ground a courier may walk on map `m` (walks.mjs), the world map's with a walks module from before the Abyss. */
  const groundOf = (m) => state.walks?.groundOn?.(m) ?? (m === 'abyss' ? () => undefined : state.walks?.ground);
  const knownRoad = (from, hex, m, sea = false) => {
    const at = now();
    if (at < roadsSince || at - roadsSince >= ROAD_KEEP_MS || roadMemo.size >= M.ROADS_KEPT) { forgetRoads(); roadsSince = at; }
    // A tender's road is another road between the same two hexes: kept apart.
    const key = `${m ?? ''}|${from.q},${from.r}|${hex.q},${hex.r}${sea ? '|sea' : ''}`;
    if (roadMemo.has(key)) return roadMemo.get(key) ?? undefined;
    try {
      const ground = groundOf(m);
      const road = sea ? state.fleet.tenderRoad(from, hex)
        : M.roadToStop(from, hex, { ground, findAny: (x, ends) => W.findRoadToAny(x, ends, ground), distance: flat, neighbours: W.NEIGHBOURS });
      roadMemo.set(key, road ?? null);
      return road;
    } catch (e) { log('courier road failed', e); return undefined; }
  };
  /** The road at this Folk's pace on map `m`, its own copy: a kept road is shared. */
  const roadFor = (f, m) => (from, hex) => {
    // In a tender: the sea road, at the oars' own pace whoever rows. The fleet is the world map's.
    if (m !== 'abyss' && inTender(f.id)) { const row = knownRoad(from, hex, m, true); return row === undefined ? row : row.map((x) => ({ ...x })); }
    const road = knownRoad(from, hex, m);
    if (road === undefined || road.length === 0) return road;
    const paced = state.folkTraits?.pace?.(road, f, now());
    return paced === undefined || paced === road ? road.map((s) => ({ ...s })) : paced;
  };
  /** Folk id → { ms, text }: it stands waiting, and looks again after `ms`. A search over the map is too dear for every look. */
  const held = new Map();
  const NO_ROAD_MS = 60000;
  const NO_FOOD_MS = 60000;
  const NO_FARE_MS = 15000;
  const NO_SLOT_MS = 60000;

  // ---- packets: where no road goes, between two ports you know --------------------------------------------------------
  const SEA = ['water', 'shoal'];
  const known = (q, r, m) => {
    const rec = tableOf(m)?.get(q, r);
    return rec === undefined || rec.cloud === true || state.knowledge?.isKnown(rec) === false ? undefined : rec;
  };
  const isPort = (h, m) => { const rec = known(h.q, h.r, m); return rec !== undefined && Array.isArray(rec.f) && rec.f.includes('port'); };
  const seaClass = (q, r, m) => { const rec = known(q, r, m); return rec !== undefined && SEA.includes(rec.t) ? rec.t : undefined; };
  /**
   * What sailing from `start` over these hexes on map `m` costs, all in GP, every cut included. A courier carries none
   * of your Abyssal Pieces, so on the Abyss every hex is priced at its GP price (`ap: 0`), never what the game charges
   * there (pieces). Paths run destination first, as the game's.
   */
  const gameGp = (start, hexes, m) => {
    try {
      const cart = game.cartography;
      const map = gameMapOf(m);
      const path = [...hexes].reverse().concat(start).map((h) => map.getHex(new HexCoords(h.q, h.r)));
      const priced = state.travelPrice?.(path, { ap: 0 })?.gp;
      if (Number.isFinite(priced)) return priced;
      // Without the price helper: the Abyss's records carry each hex's GP price; the world map is the game's own.
      if (m === 'abyss') return hexes.reduce((n, h) => n + (Number(tableOf(m)?.get(h.q, h.r)?.gp) || 0), 0);
      return cart.getTravelCosts(path).getCurrencyQuantityArray().reduce((n, { currency, quantity }) => n + (currency === game.gp ? quantity : 0), 0);
    } catch (e) { log('packet fare failed', e); return 0; }
  };
  const findPacket = (from, hex, m) => {
    if (!isPort(hex, m)) return undefined;
    const to = landFor(hex, m);
    if (to === undefined) return undefined;
    // The sea, and the far port's own hex, which may be land.
    const sea = (q, r) => (q === hex.q && r === hex.r ? seaClass(q, r, m) ?? 'water' : seaClass(q, r, m));
    let best;
    let boarding;
    for (const [dq, dr] of [[0, 0], ...W.NEIGHBOURS]) {
      const port = { q: from.q + dq, r: from.r + dr };
      if ((port.q === hex.q && port.r === hex.r) || !isPort(port, m)) continue;
      const way = W.findRoad(port, hex, sea);
      if (way !== undefined && way.length > 0 && (best === undefined || way.length < best.length)) { best = way; boarding = port; }
    }
    if (best === undefined) return undefined;
    const hexes = best.map(({ q, r }) => ({ q, r }));
    return { to, hexes, ms: hexes.length * M.PACKET_HEX_MS, fare: M.packetFare(gameGp(boarding, hexes, m)) };
  };
  const packetMemo = new Map();
  /** The packet between two hexes of map `m`, kept: (from, hex) for the route model. */
  const packetOn = (m) => (from, hex) => {
    const key = `${m ?? ''}|${from.q},${from.r}|${hex.q},${hex.r}`;
    if (!packetMemo.has(key)) packetMemo.set(key, findPacket(from, hex, m) ?? null);
    return packetMemo.get(key) ?? undefined;
  };
  /** Takes the fare from your GP; false when you are short. */
  const payFare = (id, boat, offline, m) => {
    if (boat.fare > 0) {
      if (game.gp.amount < boat.fare) return false;
      game.gp.remove(boat.fare);
      if (offline) tallyFare(id, boat.fare);
      else if (awayFrom(m)) tallyElsewhere(id, m, undefined, boat.fare);
    }
    return true;
  };

  const work = (f, ms, info) => {
    const a = api();
    const list = couriers();
    if (a === undefined || list === undefined || state.walks === undefined) return '';
    let c = list[f.id];
    if (c === undefined) return t('MOD_VOY_COURIER_NO_ROUTE');
    const m = M.mapOf(c);
    // A route on the Abyss with no Abyss loaded (Into the Abyss off) waits, as it stands, until the map is back.
    if (m === 'abyss' && state.abyss === undefined) return otherMapText(f.name);
    // One still with you has not set off: from the Abyss with a Worker Folks that keeps no map there, or with its route
    // on the other map, nothing moves it onto its road.
    if (f.travel === 'with' && state.onAbyss?.() === true && !mapsOk()) return abyssText();
    if (f.travel === 'with' && m !== state.mapM?.()) return otherMapText(f.name);
    // A courier whose place is on the other map than its route's (an older save, a restore) stands until given a new one.
    if (f.travel !== 'with' && f.place != null && mapOf(f.place) !== m) return otherMapText(f.name);
    // In a tender (the Folk fleet): called in, the fleet rows it home; a storm over it holds it where it lies.
    const tender = m === 'abyss' ? undefined : tenderOf(f.id);
    if (tender !== undefined) { const why = state.fleet.tenderHold(f); if (why !== undefined) return why; }
    if (f.travel === 'idle') a.setTravel(f.id, 'walking');
    // Stopped by a band (round 5): it stands until the fight is answered. A hold no open fight answers any more (a
    // restored backup, say) lets it go.
    if (c.held !== undefined && state.encounters?.courierMet?.()?.id !== f.id) {
      const { held: _gone, ...rest } = c;
      c = rest;
      list[f.id] = c;
    }
    // Until its first whole round its fares come from the route. Worked out here, so the net GP/h never has to search.
    if (c.last === undefined && !(Date.now() - (loops.get(f.id)?.at ?? -Infinity) < LOOP_MS)) loopOf(f);
    const wait = held.get(f.id);
    if (wait !== undefined) {
      // Waiting is the courier's time too: its wage runs and a slow loop costs less per hour in fares.
      if (wait.ms > ms) { wait.ms -= ms; list[f.id] = M.roundTime(c, ms); return wait.text; }
      held.delete(f.id);
      // A new way or a new fare may be open by now. Waiting for food needs no new search.
      if (wait.search) forgetRoads();
    }
    const offline = info?.offline === true;
    let shortOf;
    // Healing on its round (round 5): each bank stop gives back a share of max HP; a hex walked hurt eats double road
    // food for a little more. Worker Folks clamps and saves (API v13 `heal`); without it nothing heals here.
    // A tender packs no road food: it is never far from the shore.
    const provisions = tender === undefined && state.stores?.enabled?.() === true;
    const canHeal = typeof a.heal === 'function' && f.maxHp > 0;
    let hp = f.hp ?? f.maxHp;
    let fed = 0;
    const healNow = (n, cause) => {
      if (!(n > 0)) return;
      try { const got = a.heal(f.id, n, { cause }); hp = Number.isFinite(got) ? got : hp; } catch (e) { log('courier heal failed', e); }
    };
    const flushFed = () => { const n = fed; fed = 0; if (n > 0) { hp -= n; healNow(n, 'food'); } };
    const atBank = () => {
      flushFed();
      if (canHeal) healNow(M.bankHeal(hp, f.maxHp), 'rest');
      // A bank stop rests Footsore (it never stands on one hex long enough otherwise).
      try { state.folkTraits?.report?.(f.id, 'bankRest', 1); } catch (e) { log('courier rest count failed', e); }
    };
    const out = M.walkOn(c, ms, {
      stopHex: stopHexOn(m, f.id),
      road: roadFor(f, m),
      distance: flat,
      packet: tender === undefined ? packetOn(m) : undefined,
      board: (boat) => payFare(f.id, boat, offline, m),
      pack: tender !== undefined ? undefined : (cur) => {
        const got = packRoadFood(f, cur);
        if (got.pack === undefined) shortOf = { need: got.min ?? got.need, hex: tag(M.hexOf(cur), m), have: cur.pack };
        return got.pack;
      },
      topUp: provisions ? (p, at) => topUpFood(f, p, at, m, (x) => { shortOf = x; }) : undefined,
      eat: provisions ? (p, s, at) => {
        const step = m === 'abyss' ? { ...s, m } : s;
        const cost = state.walks.stepCost(s, f);
        const plain = state.stores.packAfter(p, step, cost);
        if (!canHeal || hp >= f.maxHp) return plain;
        // Hurt, it eats double only of what the rest of the way leaves over: what the hex's walk spoils is gone first.
        const h = M.roadHeal(state.stores.packAfter(p, step, { food: 0, fuel: 0 }), cost, hp, f.maxHp, needAfter(f, at, m, step, cost));
        if (!(h.heal > 0)) return plain;
        hp += h.heal;
        fed += h.heal;
        return state.stores.packAfter(p, step, h.cost);
      } : undefined,
      visit: (stop, here) => { standOn(a, f.id, here, m); if (stop.kind === 'bank') atBank(); return visit(a, f.id, stop, offline, m); },
      // A band may stop it on a hex it enters, on land or on its packet's deep sea (round 5): online its walk holds
      // there, offline it walks on. The hex goes with its map, so the bands are the map's own.
      // No band waits on the water: a tender meets none.
      meet: tender !== undefined ? undefined : (step) => (state.encounters?.rollCourier?.({ ...step, ...tag(step, m) }, bandInfo(a, f, c)) === true ? now() : 0),
    });
    // With Provisions off a hurt courier heals as it walks, with no food to count.
    if (canHeal && !provisions) for (const _s of out.entered) { const h = M.roadHeal(undefined, { food: 0, fuel: 0 }, hp, f.maxHp).heal; hp += h; fed += h; }
    flushFed();
    if (out.done) delete list[f.id];
    else list[f.id] = out.courier;
    if (!out.done && out.courier.stops !== c.stops) loops.delete(f.id);
    // Its place never goes onto water: on a packet it is still the hex it boarded from. In a tender it does: the boat
    // lies where its courier is, and every hex rowed wears it.
    if (!out.done) standOn(a, f.id, M.hexOf(out.courier), m);
    if (out.entered.length > 0) {
      if (out.done) standOn(a, f.id, out.entered[out.entered.length - 1], m);
      const at = now();
      const night = state.stores?.nightAt?.(state.realAt?.(at) ?? at) ?? null;
      if (tender === undefined) { try { state.folkTraits?.walked?.(f.id, out.entered.map((s) => ({ cls: s.cls, ms: s.ms, night }))); } catch (e) { log('courier trait count failed', e); } }
    }
    if (tender !== undefined) { try { state.fleet.tenderMoved(f.id, out.done ? (out.entered[out.entered.length - 1] ?? M.hexOf(c)) : M.hexOf(out.courier), out.entered.length); } catch (e) { log('tender not moved', e); } }
    if (out.done) return t('MOD_VOY_COURIER_NO_ROUTE');
    const hold = (holdMs, text, search = false) => { held.set(f.id, { ms: holdMs, text, search }); return text; };
    if (out.wait === 'band') return t('MOD_VOY_COURIER_BAND');
    if (out.wait === 'noRoad') return hold(NO_ROAD_MS, t('MOD_VOY_COURIER_NO_ROAD'), true);
    if (out.wait === 'fare') return hold(NO_FARE_MS, t('MOD_VOY_COURIER_NO_FARE', { gp: N.shortNumber(out.fare) }), true);
    if (out.wait === 'food') return hold(NO_FOOD_MS, foodWaitText(shortOf));
    if (out.wait === 'bank') return hold(NO_SLOT_MS, state.haul?.leftLine?.((a.room(f.id)?.haul ?? []).map((x) => ({ itemId: x.itemId, qty: x.qty }))) ?? '');
    // Every stop within reach: the next round in a minute. Nothing is wrong, so the card shows no reason.
    if (out.wait === 'standing') return hold(M.STANDING_MS, '');
    return '';
  };

  /**
   * Why it waits for road food (round 5): the places in reach refill in a while, or can never hold enough (its route
   * needs a change), or your bank is short.
   */
  const foodWaitText = (x) => {
    const left = { food: Math.max(0, (x?.need?.food ?? 0) - (x?.have?.food ?? 0)), fuel: Math.max(0, (x?.need?.fuel ?? 0) - (x?.have?.fuel ?? 0)) };
    let why = { place: false };
    try { if (x?.hex !== undefined) why = state.stores.roadShort(x.hex, x.need, x.have); } catch (e) { log('courier food wait not read', e); }
    // A place's line says what the place lacks, not all the way needs: it may hold part of it.
    const amounts = state.stores.shortAmounts(why.short?.food ?? left.food, why.short?.fuel ?? left.fuel);
    if (why.place && why.ms === Infinity) return t('MOD_VOY_COURIER_NO_FOOD_NEVER', { amounts });
    if (why.place) return t('MOD_VOY_COURIER_NO_FOOD_PLACE', { amounts, time: state.clock?.duration?.(why.ms) ?? '' });
    return t('MOD_VOY_COURIER_NO_FOOD', { amounts });
  };

  // ---- bands on the road (round 5) -----------------------------------------------------------------------------------
  /** The load's sale value: what its room holds (haul, stock, town goods) at the game's prices, and its GP. */
  const loadWorth = (a, id) => {
    const room = a.room?.(id);
    if (room == null) return 0;
    let sum = 0;
    for (const part of [room.haul, room.stock, room.town]) for (const x of part ?? []) sum += state.encounters?.saleGp?.(x.itemId, x.qty) ?? 0;
    for (const x of room.purse ?? []) if (x.currencyId === 'melvorD:GP' && Number.isFinite(x.amount)) sum += x.amount;
    return sum;
  };
  /** Who the band meets: its deck comes from its rank and travel traits, plus the card you lent it (else your last lent). */
  const bandInfo = (a, f, c) => ({
    id: f.id, name: f.name, tier: f.tier, traits: f.traits ?? [],
    lent: c.lent ?? state.encounters?.enc?.()?.lent,
    worth: () => loadWorth(a, f.id),
  });
  /** A band beat the courier: a share of its max HP, as a walking Folk; { hp, dead }, undefined when it is gone. */
  const bandWound = (id) => {
    const a = api();
    const f = a?.folkById(id);
    if (f === undefined) return undefined;
    const hp = state.encounters?.R?.folkWound?.(f.maxHp) ?? 1;
    const r = a.hurt(id, hp, { cause: 'band' });
    if (r === undefined) return undefined;
    log(`courier ${f.name} wounded by a band: -${hp} HP${r.dead ? ', died' : ''}`);
    return { hp, dead: r.dead === true };
  };
  /**
   * The band was answered: the courier goes on. A Run stands it still for the next hex's time and drops a share of its
   * road food (the land run's share, as yours).
   */
  const bandDone = (id, done) => {
    const list = couriers();
    const c = list?.[id];
    if (c === undefined || c.held === undefined) return;
    const { held: _gone, ...rest } = c;
    let next = rest;
    if (done === 'run') {
      const drop = state.encounters?.R?.RUN_LAND_DROP ?? 0;
      // Its route deleted or set anew since, it has no road yet: a packet's hex stands for the next one's time.
      const hexMs = c.crossing !== undefined ? M.PACKET_HEX_MS : c.road[c.reached]?.ms ?? c.road[c.road.length - 1]?.ms ?? M.PACKET_HEX_MS;
      next = { ...next, lag: (next.lag ?? 0) + hexMs };
      if (next.pack !== undefined) next = { ...next, pack: { food: Math.floor(next.pack.food * (1 - drop)), fuel: next.pack.fuel * (1 - drop) } };
    }
    list[id] = M.cleanCourier(next) ?? next;
    log(`courier ${id} goes on after the band (${done})`);
  };

  /**
   * Why this Folk can't set off now: one with you while you are under way or on the water; one whose saved route is on
   * the other map than where it stands (it would have to cross the portal alone).
   */
  const refusal = (f) => {
    const c = couriers()?.[f.id];
    const here = f.travel === 'with' ? state.mapM?.() : f.place == null ? undefined : mapOf(f.place);
    if (c !== undefined && c.retired !== true && (f.travel === 'with' || f.place != null) && M.mapOf(c) !== here) return otherMapText(f.name);
    // Taking the job on the Abyss (where it stands, or its route) needs the Abyss's own Licence.
    // (With a Worker Folks that keeps no map, the reason below says why nobody works the Abyss at all.)
    if (mapsOk() && (f.travel === 'with' || f.place != null) && !licensedOn(here)) return abyssLicenceText();
    if (f.travel !== 'with') return '';
    // It would step off on your hex, and an older Worker Folks keeps no place on the Abyss.
    if (state.onAbyss?.() === true && !mapsOk()) return abyssText();
    const busy = state.crew?.busy?.();
    if (busy !== undefined) return busy;
    return state.crew?.ashoreRefusal?.() !== undefined ? t('MOD_VOY_WALK_AT_SEA') : '';
  };
  /** The card's place line. What it is doing goes on the line above (nextText, or the job's wait reason). */
  const whereText = () => t('MOD_VOY_COURIER_CARD');
  /** A Folk stop out in a boat of the fleet, which no courier on foot reaches. */
  const outInBoat = (stop) => {
    if (stop?.kind !== 'folk') return false;
    try { const x = api()?.folkById(stop.id); return x !== undefined && state.fleet?.afloat?.(x) === true; } catch { return false; }
  };
  /**
   * A courier on foot with nowhere to go but its banks, one of its stops out in a boat: that Folk's name. It would
   * stand at the bank with no word of why, so its line says what reaches the boat.
   */
  const boatWait = (f) => {
    const c = couriers()?.[f.id];
    if (c === undefined || inTender(f.id)) return undefined;
    const rest = c.stops.filter((s) => s.kind !== 'bank');
    const out = rest.find(outInBoat);
    if (out === undefined) return undefined;
    const where = stopHexOn(M.mapOf(c), f.id);
    return rest.some((s) => where(s) !== undefined) ? undefined : api()?.folkById(out.id)?.name;
  };
  const nextText = (f) => {
    const c = couriers()?.[f.id];
    if (c === undefined) return t('MOD_VOY_COURIER_NO_ROUTE');
    if (c.crossing !== undefined) return t('MOD_VOY_COURIER_ON_PACKET', { to: stopName(c.stops[c.next]) });
    const boat = c.retired === true ? undefined : boatWait(f);
    if (boat !== undefined) return t('MOD_VOY_COURIER_AFLOAT', { name: boat });
    return t(c.retired === true ? 'MOD_VOY_COURIER_UNLOADING' : 'MOD_VOY_COURIER_NEXT', { to: stopName(c.stops[c.next]) });
  };

  // ---- the route as the editor and the card read it --------------------------------------------------------------
  /** The land hex a courier stands on for a stop on map `m`: the hex itself, else land next to it (a port's own hex is often water). */
  const landFor = (hex, m) => {
    const ground = groundOf(m);
    if (ground === undefined) return undefined;
    for (const [dq, dr] of [[0, 0], ...W.NEIGHBOURS]) {
      if (ground(hex.q + dq, hex.r + dr) !== undefined) return { q: hex.q + dq, r: hex.r + dr };
    }
    return undefined;
  };
  const forgetRoads = () => { roadMemo.clear(); packetMemo.clear(); supplyMemo.clear(); };
  /**
   * Hexes where a courier can top up its road food (round 5): a place to load in reach, as for your stores. Kept a
   * while, as the roads are: the places you know grow as the map fills in.
   */
  const supplyMemo = new Map();
  const isSupply = (hex, m) => {
    const key = `${m ?? ''}|${hex.q},${hex.r}`;
    const was = supplyMemo.get(key);
    const at = Date.now();
    if (was !== undefined && at - was.at < LOOP_MS) return was.on;
    let on = false;
    try { on = (state.stores?.sourcesAt?.(tag(hex, m)) ?? []).length > 0; } catch {}
    if (supplyMemo.size > 4096) supplyMemo.clear();
    supplyMemo.set(key, { on, at });
    return on;
  };
  const stretchOpts = (f, m) => ({ stopHex: stopHexOn(m, f.id), road: roadFor(f, m), packet: m !== 'abyss' && inTender(f.id) ? () => undefined : packetOn(m), distance: flat });
  /** A road's food and fuel for this Folk on map `m`. */
  const packFor = (steps, f, m) => state.walks.packFor(onMap(steps, m), f);
  /** What it still walks to its next bank stop: this leg's hexes from index `from` on, then the way after the leg. */
  const restOf = (f, at, from, m) => [...at.road.slice(from), ...M.stretchSteps({ ...at, reached: at.road.length, into: 0 }, stretchOpts(f, m))];
  /**
   * Folk id → { road, reached, need }: the food the rest of its way needed after a hex. The whole way is worked out at the
   * first hurt hex of a leg; each hex after it only takes its own cost off, so a long catch-up pays for one look a leg.
   */
  const needs = new Map();
  /** The food the way needs after the hex just entered (`at`, the courier on it; `step` the hex with its map, `cost` its plain cost). */
  const needAfter = (f, at, m, step, cost) => {
    const was = needs.get(f.id);
    const before = was !== undefined && was.road === at.road && was.reached === at.reached - 1 ? was.need : packFor(restOf(f, at, at.reached - 1, m), f, m).food;
    const need = state.stores.packAfter({ food: before, fuel: 0 }, step, { food: cost.food, fuel: 0 }).food;
    needs.set(f.id, { road: at.road, reached: at.reached, need });
    return need;
  };
  /**
   * Whether a route's road food can ever be packed (round 5, the .711 check: Milo stood at its bank stop for good): for
   * each bank stop, the way to the next one split where it can top up, against what the places there hold when full.
   * Undefined, or { at, short, hex }: the bank stop it could never leave, by how much, and where it would stand.
   */
  const foodCheck = (id, stops) => {
    if (state.stores?.enabled?.() !== true || !Array.isArray(stops) || stops.length < 2) return undefined;
    const f = folksApi()?.folkById(id);
    if (f === undefined) return undefined;
    const m = mapFor(id, stops);
    // A tender packs no road food.
    if (m !== 'abyss' && inTender(id)) return undefined;
    const stopHex = stopHexOn(m, id);
    const supply = (h) => isSupply(h, m);
    for (let i = 0; i < stops.length; i++) {
      if (stops[i].kind !== 'bank') continue;
      const hex = stopHex(stops[i]);
      if (hex === undefined) continue;
      const from = landFor(hex, m) ?? hex;
      const steps = M.stretchSteps({ stops, next: (i + 1) % stops.length, from, road: [], reached: 0, into: 0 }, stretchOpts(f, m));
      if (steps.length === 0) continue;
      const parts = M.stretchParts(steps, supply);
      const points = parts.map((part, k) => ({ need: packFor(part, f, m), stock: state.stores.fullStockAt(tag(k === 0 ? from : parts[k - 1][parts[k - 1].length - 1], m)) }));
      const miss = M.stretchFits(points);
      if (miss !== undefined) return { at: i, short: miss.short, hex: tag(miss.at === 0 ? from : parts[miss.at - 1][parts[miss.at - 1].length - 1], m) };
    }
    return undefined;
  };
  /** The route's legs as the editor shows them, on its bank stops' map. */
  const preview = (id, stops) => {
    const f = folksApi()?.folkById(id);
    if (f === undefined) return undefined;
    const m = mapFor(id, stops);
    const sea = m !== 'abyss' && inTender(id);
    const p = M.previewRoute(stops, { stopHex: stopHexOn(m, id), standOn: (h) => (sea ? state.fleet.tenderStand(h) : landFor(h, m)), road: roadFor(f, m), packet: sea ? () => undefined : packetOn(m) });
    // A stop out in a boat is not on its way anywhere: the editor says what would reach it. The leg on from it was
    // never walked to: it is measured from the stop before, so it says nothing ("Next door" under the boat's Folk).
    if (!inTender(id)) {
      for (const leg of p.legs) {
        if (leg.state === 'away' && (outInBoat(stops[leg.from]) || outInBoat(stops[leg.to]))) leg.afloat = true;
        else if (leg.state !== 'noRoad' && outInBoat(stops[leg.from])) leg.unreached = true;
      }
    }
    return p;
  };
  /**
   * The road food for the way to its next bank stop, from the bank where it stands: { pack, need }, `pack` undefined when
   * the bank or the place is short. With Provisions off it needs none.
   */
  const packRoadFood = (f, c) => {
    const none = { food: 0, fuel: 0 };
    if (state.stores?.enabled?.() !== true) return { pack: c.pack ?? none, need: none };
    const m = M.mapOf(c);
    const steps = M.stretchSteps(c, stretchOpts(f, m));
    const need = packFor(steps, f, m);
    // As much as the bank and the places give for the whole way, but at least to the first hex where it can top up
    // (round 5: a stretch longer than the places here hold no longer keeps it at the bank for good).
    const min = packFor(M.stretchParts(steps, (h) => isSupply(h, m))[0], f, m);
    // Hurt, it packs the extra food its healing eats on the first hexes (round 5); a bank short of that packs the plain
    // road food, so healing never keeps it waiting.
    const a = api();
    const now = a?.folkById(f.id) ?? f;
    const n = typeof a?.heal === 'function' && Array.isArray(steps) ? M.roadHealHexes(now.hp ?? now.maxHp, now.maxHp) : 0;
    if (n > 0) {
      const extra = packFor(steps.slice(0, n), f, m);
      const more = state.stores.packRoad(tag(M.hexOf(c), m), { ...need, food: need.food + extra.food * (M.ROAD_HEAL_FOOD - 1) }, c.pack);
      if (more !== undefined) return { pack: more, need, min };
    }
    return { pack: state.stores.packRoad(tag(M.hexOf(c), m), need, c.pack, min), need, min };
  };
  /**
   * On a hex where it can load (round 5), it tops its pack up to what the rest of the way to its next bank stop needs,
   * from the bank at the places' rates and stocks. Undefined when it can't get at least to the next such hex: it waits
   * there. `at` the courier standing on the hex.
   */
  const topUpFood = (f, p, at, m, short) => {
    const here = tag(M.hexOf(at), m);
    if (!isSupply(here, m)) return p;
    const rest = restOf(f, at, at.reached, m);
    if (rest.length === 0) return p;
    const need = packFor(rest, f, m);
    if (p.food >= need.food - 1e-6 && p.fuel >= need.fuel - 0.005) return p;
    const min = packFor(M.stretchParts(rest, (h) => isSupply(h, m))[0], f, m);
    const got = state.stores.packRoad(here, need, p, min);
    if (got === undefined) { short({ need: min, hex: here, have: p }); return undefined; }
    if (got.food > p.food + 0.5 || got.fuel > p.fuel + 0.005) log(`courier ${f.name} topped up its road food at (${here.q},${here.r}): ${Math.round(p.food)} -> ${Math.round(got.food)} food`);
    return got;
  };
  /** Folk id → its last worked-out round trip. Worked out again when a stop moves, or after a while as the map fills in. */
  const loops = new Map();
  const LOOP_MS = 600000;
  /** Its round trip: { ms, fares }, undefined with a leg that has no way. */
  const loopOf = (f) => {
    const c = couriers()?.[f.id];
    if (c === undefined) return undefined;
    const key = JSON.stringify([c.stops, c.stops.map(stopHexOn(M.mapOf(c), f.id)), inTender(f.id)]);
    const was = loops.get(f.id);
    const at = Date.now();
    if (was?.key === key && at - was.at < LOOP_MS) return was.loop;
    const p = preview(f.id, c.stops);
    const loop = p === undefined || p.noRoad ? undefined : { ms: p.ms, fares: p.fares };
    loops.set(f.id, { key, loop, at });
    return loop;
  };
  const badgeText = (f) => {
    const c = couriers()?.[f.id];
    return c === undefined ? t('MOD_VOY_COURIER_NO_ROUTE') : t('MOD_VOY_COURIER_BADGE', { count: `${(c.pending ?? c.stops).length}` });
  };
  const effectLines = (f) => {
    if (couriers()?.[f.id] === undefined) return [{ before: t('MOD_VOY_COURIER_SET_ROUTE'), tone: 'bad' }];
    const loop = loopOf(f);
    if (loop === undefined) return [];
    const line = (key, name, value) => { const [before, after = ''] = t(key, { [name]: '\u0001' }).split('\u0001'); return { before, value, after }; };
    const out = [line('MOD_VOY_COURIER_LOOP', 'time', state.clock?.duration?.(loop.ms) ?? '')];
    if (loop.fares > 0) out.push(line('MOD_VOY_COURIER_FARES', 'gp', N.shortNumber(loop.fares)));
    return out;
  };
  /** Every Folk on the job or with a saved route, for the Crew block: where it is heading, or what it waits for. */
  const rows = () => {
    const a = folksApi();
    if (a === undefined || !usable()) return [];
    return a.folks().filter((f) => holds(f) || hasRoute(f.id))
      .map((f) => {
        if (!holds(f)) return { folk: f, line: t('MOD_VOY_COURIER_OFF_JOB'), warn: false };
        // Stuck on its way, the row says why, as its card does: "Next stop" alone read as if it walked.
        const stuck = couriers()?.[f.id]?.held !== undefined ? t('MOD_VOY_COURIER_BAND') : held.get(f.id)?.text ?? '';
        return { folk: f, line: stuck !== '' ? stuck : nextText(f), warn: stuck !== '' || !hasRoute(f.id) || boatWait(f) !== undefined };
      });
  };
  /** For the map: each courier on the job, its hex and what is left of this leg. */
  const routes = () => {
    const a = folksApi();
    const list = couriers();
    if (a === undefined || list === undefined) return [];
    const out = [];
    for (const [id, c] of Object.entries(list)) {
      if (!holds(a.folkById(id))) continue;
      // `at` with its map, so the map draws only the couriers of the map shown.
      if (c.crossing !== undefined) out.push({ id, at: tag(M.crossingAt(c), M.mapOf(c)), ahead: M.crossingAhead(c) });
      else out.push({ id, at: tag(M.hexOf(c), M.mapOf(c)), ahead: c.road.slice(c.reached).map((h) => ({ q: h.q, r: h.r })) });
    }
    return out;
  };
  const onPacket = (id) => couriers()?.[id]?.crossing !== undefined;
  /** What a tapped hex (with its map) offers this courier as a stop. A bank stop has to be a place you know. */
  const stopsHere = (id, hex) => {
    const a = folksApi();
    if (a === undefined) return [];
    const isBank = (h) => {
      const rec = state.recordAt?.(h);
      return rec !== undefined && rules.isTradePlace(rec) && state.knowledge?.isKnown(rec) !== false;
    };
    return M.stopsAt(hex, { folks: a.folks(), tents: tents(), isBank, self: id });
  };
  /** Why you can't change this route from where you stand: at a bank place, or within a hex of the courier, you can. */
  const editRefusal = (id) => {
    const f = folksApi()?.folkById(id);
    if (f === undefined) return '';
    // With a Worker Folks that keeps no map, routes are world hexes: none is set from the Abyss (a tap there has no
    // stop, a Folk with you no place to start).
    if (state.onAbyss?.() === true && !mapsOk()) return abyssText();
    const pos = state.position();
    // On a packet it is out at sea, whatever hex it boarded from.
    if (f.travel === 'with' || (!onPacket(id) && pos != null && f.place != null && distance(pos, f.place) <= M.STOP_REACH)) return undefined;
    const rec = pos == null ? undefined : state.recordAt?.(pos);
    // A bank place on the courier's own map: its route is set from there.
    if (rec !== undefined && mapOf(pos) === courierMap(id) && H.isBankPlace(rec, tableOf(mapOf(pos))?.neighbours(rec.q, rec.r) ?? [], rules.isTradePlace)) return undefined;
    return t('MOD_VOY_ROUTE_TOO_FAR', { name: f.name });
  };

  // ---- Welcome Back: one line, under the game's own: the courier by name, or all of them summed ----------------------
  /** One courier's line, as html: its trips to the bank, the items, the fares. Undefined for a Folk that is gone. */
  const tallyLine = (id, x, plain = false) => sumLine(folksApi()?.folkById(id)?.name, x, plain);
  const sumLine = (name, x, plain = false) => {
    if (name === undefined) return undefined;
    const media = esc(ctx.getResourceUrl('assets/couriers_licence.webp'));
    const good = (s) => `<span class="text-success">${esc(s)}</span>`;
    const who = plain ? `<b>${esc(name)}</b>` : `<span class="text-nowrap"><img class="skill-icon-xs" src="${media}" alt=""> ${esc(name)}</span>`;
    const gp = good(N.shortNumber(x.fares));
    return x.trips === 0 ? t('MOD_VOY_COURIER_OFFLINE_FARES_ONLY', { name: who, gp }) : t(x.fares > 0 ? 'MOD_VOY_COURIER_OFFLINE_FARES' : 'MOD_VOY_COURIER_OFFLINE', {
      name: who,
      trips: good(t(x.trips === 1 ? 'MOD_VOY_COURIER_TRIPS_ONE' : 'MOD_VOY_COURIER_TRIPS', { n: numberWithCommas(x.trips) })),
      items: good(t(x.items === 1 ? 'MOD_VOY_COURIER_ITEMS_ONE' : 'MOD_VOY_COURIER_ITEMS', { n: numberWithCommas(x.items) })),
      gp,
    });
  };
  (state.awayTellers ??= []).push(() => {
    const all = [...awayTally];
    awayTally.clear();
    if (all.length === 0) return [];
    const html = all.length === 1 ? tallyLine(...all[0]) : sumLine(t('MOD_VOY_COURIER_HEAD'), M.sumTallies(all.map(([, x]) => x)));
    return html === undefined ? [] : [html];
  });
  /**
   * The rows of the couriers that worked map `to` while you were on the other one, taken (walks.mjs shows them):
   * { media: the Folk's portrait, or the licence; html }.
   */
  const elsewhereLines = (to) => {
    const out = [];
    for (const [id, x] of [...elsewhereTally]) {
      if (x.m !== to) continue;
      elsewhereTally.delete(id);
      const html = tallyLine(id, x, true);
      if (html !== undefined && out.length < 12) { const face = folksApi()?.folkById(id)?.portrait; out.push({ media: face || ctx.getResourceUrl('assets/couriers_licence.webp'), face: !!face, html }); }
    }
    return out;
  };

  // ---- on and off the job --------------------------------------------------------------------------------------------
  const startDuty = (a, folk) => {
    const list = couriers();
    let was = list?.[folk.id];
    // A packet it was on has come in meanwhile: it starts from the far shore, on its route's map.
    const from = was?.crossing !== undefined ? tag(was.crossing.to, M.mapOf(was)) : folk.travel === 'with' ? state.position() : folk.place;
    if (from == null) return;
    const m = mapOf(from);
    // What a deleted route on the other map left is over: it doesn't keep the Folk off the job here.
    if (was?.retired === true && was.crossing === undefined && M.mapOf(was) !== m) { delete list[folk.id]; was = undefined; }
    // Given the job on the Abyss with a Worker Folks that keeps no map there, or away from its route's map (its refusal
    // should have stopped both): it stays as it is, off the job, and its place never crosses the portal.
    if ((m === 'abyss' && !mapsOk()) || (was !== undefined && M.mapOf(was) !== m)) {
      log(`courier ${folk.name}: not started (${m === 'abyss' && !mapsOk() ? 'on the Abyss' : 'its route is on the other map'})`);
      queueMicrotask(() => { try { a.setJob(folk.id, null); } catch (e) { log('courier job not undone', e); } });
      return;
    }
    standOn(a, folk.id, from, m);
    if (folk.travel !== 'walking') a.setTravel(folk.id, 'walking');
    if (was !== undefined) list[folk.id] = M.resume(was, { q: from.q, r: from.r });
    held.delete(folk.id);
  };
  /** Off the job it stands on its hex; the route stays saved for when it takes the job again. */
  const endDuty = (a, folk) => {
    const list = couriers();
    const was = list?.[folk.id];
    if (was !== undefined) {
      // Off the job mid-crossing it lands at the far port at once: nothing moves it any more.
      const c = M.land(was);
      list[folk.id] = M.startLeg(c, M.hexOf(c), []);
      if (was.crossing !== undefined) standOn(a, folk.id, M.hexOf(c), M.mapOf(c));
    }
    held.delete(folk.id);
    if (a.folkById(folk.id)?.travel === 'walking') a.setTravel(folk.id, 'idle');
    // Out in a tender: off the job it rows it home.
    try { state.fleet?.dutyEnded?.(folk.id); } catch (e) { log('tender not called in', e); }
  };
  const forget = (id) => {
    const list = couriers();
    if (list !== undefined) delete list[id];
    held.delete(id);
    loops.delete(id);
    partsMemo.delete(id);
    needs.delete(id);
    awayTally.delete(id);
    elsewhereTally.delete(id);
    linksChanged();
  };

  /** The haul or the rules went off: every courier leaves the job first, so its load empties as any Folk's. */
  const standDown = () => {
    const a = folksApi();
    if (a === undefined) return;
    const list = couriers();
    for (const f of a.folks()) {
      if (!holds(f)) continue;
      try {
        // Ashore first: a Folk on a packet takes no orders.
        if (list?.[f.id]?.crossing !== undefined) { list[f.id] = M.land(list[f.id]); standOn(a, f.id, M.hexOf(list[f.id]), M.mapOf(list[f.id])); }
        a.setJob(f.id, null);
      } catch (e) { log('courier stand-down failed', e); }
    }
  };

  /** Gives a Folk a route: an edit to a running route waits for its next bank stop. */
  /** A route changed: Worker Folks asks again which lines are carried, and those no route serves any more are cut. */
  const linksChanged = () => {
    try { folksApi()?.refreshLinks?.(); state.haul?.checkLinks?.(); } catch (e) { log('courier links refresh failed', e); }
  };
  /** A far supply line this route can carry now. */
  const carries = (supplierId, receiverId) => {
    const list = couriers();
    return M.carriersOf(list, supplierId, receiverId, depotOf).some((id) => carriesLinks(M.mapOf(list[id])));
  };
  /** The same, by a courier on the job now: one on strike or at other work fetches nothing until it takes the job again. */
  const fetches = (supplierId, receiverId) => {
    const list = couriers();
    const a = folksApi();
    return M.carriersOf(list, supplierId, receiverId, depotOf).some((id) => carriesLinks(M.mapOf(list[id])) && holds(a?.folkById(id)));
  };
  /** One route serves both Folks, whether or not the line can ride with it yet. */
  const servesBoth = (supplierId, receiverId) => usable() && M.carrierOf(couriers(), supplierId, receiverId, depotOf) !== undefined;
  /** A courier's parts by Folk and tent, kept until its last round or its route changes. */
  const partsMemo = new Map();
  const partsOf = (id, c) => {
    const route = M.routeOf(c);
    const was = partsMemo.get(id);
    if (was?.last === c.last && was?.route === route) return was.parts;
    const parts = M.routeParts(c);
    partsMemo.set(id, { last: c.last, route, parts });
    return parts;
  };
  /** How many Folks stand by each tent, counted at most once a second. */
  const TENT_COUNT_MS = 1000;
  let tentCounts;
  let tentCountsAt = 0;
  const membersAt = (a, key) => {
    const at = Date.now();
    if (tentCounts === undefined || at < tentCountsAt || at - tentCountsAt >= TENT_COUNT_MS) {
      const up = tents();
      tentCounts = new Map();
      for (const f of a.folks()) {
        if (f.travel !== 'idle' || f.place == null) continue;
        const at2 = H.depotFor(f.place, up, distance)?.key;
        if (at2 !== undefined) tentCounts.set(at2, (tentCounts.get(at2) ?? 0) + 1);
      }
      tentCountsAt = at;
    }
    return tentCounts.get(key) ?? 1;
  };
  /**
   * For Worker Folks: the couriers on the job whose routes serve this Folk, with its share of each and that courier's
   * whole fares per hour. Asked often, so it does no search: the numbers are kept from the job's own looks. It answers
   * while Voyage is still loading too, or a served Folk would set off on a Township run of its own.
   */
  const routeShare = (view) => {
    const a = folksApi();
    if (a === undefined || view?.id === undefined) return null;
    const list = couriers();
    const served = M.couriersServing(list, view.id, depotOf).filter((id) => holds(a.folkById(id)));
    if (served.length === 0) return null;
    const tent = depotOf(view.id);
    return served.map((courierId) => {
      const c = list[courierId];
      return {
        courierId,
        share: M.folkPart(partsOf(courierId, c), view.id, tent, tent === undefined ? 1 : membersAt(a, tent)),
        faresPerHour: M.faresPerHour(c, loops.get(courierId)?.loop),
      };
    });
  };
  const setRoute = (id, stops) => {
    const a = folksApi();
    const f = a?.folkById(id);
    const list = couriers();
    const problem = M.routeProblem(stops);
    if (problem !== undefined || f === undefined || list === undefined) return problem ?? 'unknown';
    const clean = stops.map(M.cleanStop);
    const c = list[id];
    // A route stays on one map, the one its courier walks: its bank stops are there.
    const routeM = M.routeMap(clean);
    if (mapsOk() && !licensedOn(routeM)) return 'licence';
    if (c === undefined || c.retired === true) {
      // A courier still on the packet of a deleted route lands on its route's map; else it starts where it stands.
      const from = c?.crossing !== undefined ? tag(c.crossing.to, M.mapOf(c)) : f.travel === 'with' ? state.position() : f.place;
      if (from == null) return 'unknown';
      if (mapOf(from) === 'abyss' && !mapsOk()) return 'abyss';
      if (mapOf(from) !== routeM) return 'otherMap';
      // A courier still on the packet of a deleted route stays on it, and keeps its food. One a band holds stays held
      // until the fight is answered, with the card it was dealt; the time it still has to stand stays too.
      const kept = Object.fromEntries(['crossing', 'pack', 'lag', ...(c?.held === undefined ? [] : ['held', 'lent'])].filter((k) => c?.[k] !== undefined).map((k) => [k, c[k]]));
      list[id] = { ...M.newCourier(clean, { q: from.q, r: from.r }, routeM), ...kept };
    } else if (M.mapOf(c) !== routeM) return 'otherMap';
    else list[id] = { ...c, pending: clean };
    held.delete(id);
    linksChanged();
    return undefined;
  };
  /**
   * The card you lend a courier for the bands of its road (round 5): one of your deck's that a Folk may carry, offered
   * first next time. Refused while a band holds it: that fight was dealt its deck already.
   */
  const setLent = (id, card) => {
    const list = couriers();
    const c = list?.[id];
    if (c === undefined || c.held !== undefined || c.lent === card) return false;
    if (!(state.encounters?.lendables?.().cards ?? []).some((x) => x.id === card)) return false;
    list[id] = { ...c, lent: card };
    try { state.encounters?.rememberLent?.(card); } catch {}
    log(`courier ${id} carries ${card} for its bands`);
    return true;
  };
  /** Deletes a route: on the job it goes to the nearest of its bank stops and unloads; off it, the route is just gone. */
  const deleteRoute = (id) => {
    const list = couriers();
    const c = list?.[id];
    if (c === undefined) return false;
    const f = folksApi()?.folkById(id);
    if (holds(f)) list[id] = M.retire(c, flat, M.wayMsBy(stretchOpts(f, M.mapOf(c))));
    else delete list[id];
    // What it waited for (food, a road, a fare) was the route's.
    held.delete(id);
    linksChanged();
    return true;
  };

  let registered = false;
  const register = () => {
    if (registered) return;
    const a = folksApi();
    if (a === undefined) return;
    try {
      a.registerJob({
        id: M.COURIER_JOB,
        name: () => t('MOD_VOY_COURIER_JOB'),
        media: () => ctx.getResourceUrl('assets/couriers_licence.webp'),
        everyMs: () => M.LOOK_MS,
        work,
        unlocked: usable,
        lockText: () => t('MOD_VOY_COURIER_LOCK', { name: licence()?.name ?? '' }),
        refusal,
        describe: (f) => [nextText(f)],
        working: (f) => nextText(f),
        badge: badgeText,
        effects: effectLines,
        travels: true,
        shared: true,
        roomScale: M.LOAD_SCALE,
      });
      registered = true;
      a.registerRouteShare?.(routeShare);
      a.on('folkJobChanged', ({ folk, previous, jobId }) => {
        try {
          if (jobId === M.COURIER_JOB) startDuty(a, folk);
          else if (previous === M.COURIER_JOB) endDuty(a, folk);
        } catch (e) { log('courier job change failed', e); }
      });
      // Brought aboard, it is one of your crew again and no longer on the road.
      a.on('folkMoved', ({ folk }) => {
        try { if (holds(folk) && folk.travel === 'with') a.setJob(folk.id, null); } catch (e) { log('courier move failed', e); }
      });
      for (const name of ['folkFired', 'folkDied']) a.on(name, ({ folk }) => { if (folk?.id !== undefined) forget(folk.id); });
    } catch (e) { console.error('[Voyage] the Courier job failed to register', e); }
  };
  // After every mod's own load step (Worker Folks' jobs exist by then), before the first game tick of a character.
  ctx.onCharacterSelectionLoaded(register);
  ctx.onCharacterLoaded(register);

  /** What this code holds between looks, counted, with anything uncapped or left by a gone Folk named in `problems`. */
  const kept = () => M.keptReport({
    roads: roadMemo,
    packets: packetMemo,
    perCourier: { held, loops, parts: partsMemo, needs, awayTally },
    tentCounts,
    tents: tents().length,
    couriers: couriers() ?? {},
    folkIds: (folksApi()?.folks() ?? []).map((f) => f.id),
  });

  return {
    kept,
    holds, hasRoute, whereText, standDown, setRoute, setLent, deleteRoute, all: () => couriers(), usable,
    rows, routes, stopName, stopsHere, editRefusal, licenceRefusal, preview, foodCheck, forgetRoads, onPacket, carries, fetches, servesBoth,
    courierMap, stopPlace, elsewhereLines,
    /** The fleet put this courier down on `hex` (it took a tender, or its tender was beached): its leg starts there anew. */
    relocate: (id, hex) => {
      const all = couriers();
      const c = all?.[id];
      if (c !== undefined && hex != null) all[id] = M.startLeg(M.land(c), { q: hex.q, r: hex.r }, []);
      held.delete(id);
      loops.delete(id);
      needs.delete(id);
    },
    bandWound, bandDone, loadWorth: (id) => { const a = api(); return a === undefined ? 0 : loadWorth(a, id); },
    /** The sea hex a courier's packet is on (where a band holds it), or undefined ashore: where its cairn is left. */
    seaHexOf: (id) => { const c = couriers()?.[id]; return c?.crossing === undefined ? undefined : tag(M.crossingAt(c), M.mapOf(c)); },
    /** A road moment's answer (round 5): `fn(courier)` gives the changed courier, kept when the save can read it. */
    edit: (id, fn) => {
      const all = couriers();
      const c = all?.[id];
      if (c === undefined) return false;
      const next = M.cleanCourier(fn(c));
      if (next === undefined) return false;
      all[id] = next;
      return true;
    },
  };
}
