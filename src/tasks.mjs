// Voyage tasks (phase 4): the harbour board's Notices tab. Each port posts NOTICES a season (with the
// cargo, every 72 hours): set foot on a place you have not found, or bring goods gathered after you take the task to a
// port you know. Where no place is left to find, a passenger to a place you have found instead (round 8): they ride
// with you, a berth in every vessel (crew.mjs), and pay their fare when you stand on the place. One task at a time,
// Slayer style; Drop it is free, but the next Take waits an hour. The rules are pure
// (tasks-model.mjs); this module reads the game and draws.
//
// The save: `record.tasks` (v14), `{ boards: { [poi]: { s: season, list } }, cur, wait }`.
//
// Two maps (Into the Abyss; the user, 16 Dec 2026): the Abyss's harbour boards post too (cargo.mjs's harbours), once
// the Abyssal realm is open. Their Reach notices lead to Abyss places and, a third of the time, to world places through
// the portal; a world board posts some into the Abyss from then on too, so tasks run both ways. A Reach place keeps its map (`m: 'abyss'`); a
// notice across the maps (`x`) pays more for the way; the Abyss's hexes of a trip pay Abyssal Pieces (`ap`). Every
// hex is read on its own map, whichever is shown.

/** The skills whose gathered goods a Bring task may ask for: their actions each have one product. */
const BRING_SKILLS = ['melvorD:Mining', 'melvorD:Woodcutting', 'melvorD:Fishing'];
const NO_TASKS = ['FakePort'];
/** A passenger: a figure with a travelling bag, in the pin's line. */
const PASSENGER = '<svg aria-hidden="true" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="20" cy="10" r="5"></circle><path d="M20 15v14m0 0-6 14m6-14 6 14m-6-24-8 9m8-9 7 6"></path><rect x="29" y="24" width="11" height="13" rx="2"></rect><path d="M32 24v-3h5v3"></path></svg>';
const PIN = '<svg aria-hidden="true" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M24 44s14-13 14-24a14 14 0 0 0-28 0c0 11 14 24 14 24z"></path><circle cx="24" cy="20" r="5"></circle></svg>';

/** Chinese and Japanese break between any two characters: a place name stays whole on its line. */
const tieCjk = (x) => String(x).replace(/[\u3040-\u30ff\u4e00-\u9fff](?=[\u3040-\u30ff\u4e00-\u9fff])/g, '$&\u2060');

export function install(ctx, { state, TM, CM, M, shipModel, terrainMod, stranded, hexes, shortNumber, log }) {
  const t = (key, vars) => (vars === undefined ? getLangString(key) : templateLangString(key, vars));
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  /** Item counts of a task, small and exact; its GP and XP go through shortNumber (2.5M). */
  const qty = (n) => numberWithCommas(n);
  const skill = () => state.voyageSkill?.();
  const usable = () => { const s = skill(); return s !== undefined && s.futureRaw === undefined; };
  const notify = (text, kind = 'success') => { try { notifyPlayer(skill(), text, kind); } catch {} };
  const worldMap = () => { try { return game.cartography.worldMaps.getObjectByID('melvorAoD:Melvor'); } catch { return undefined; } };
  /** The game map of `m` ('abyss' or undefined for the world map). */
  const mapOn = (m) => (m === 'abyss' ? state.abyss?.map : worldMap());
  const liveHex = (q, r, m) => { try { return mapOn(m)?.getHex(new HexCoords(q, r)); } catch { return undefined; } };
  /** The world map's table (the ports, places and islands here are all on it). */
  const world = () => (state.terrain?.for === undefined ? state.terrain : state.terrain.for(undefined));
  const portName = (poi) => state.cargo?.portName?.(poi) ?? poi.replace(/([a-z])([A-Z])/g, '$1 $2');
  const worldPorts = hexes.filter((h) => h.cloud !== true && (h.f ?? []).includes('port') && !NO_TASKS.includes(h.poi)).map((h) => ({ poi: h.poi, q: h.q, r: h.r }));
  // The Crimson Village's quay joins the world's ports (cargo.mjs knows it; installed before this module).
  const ports = [...worldPorts, ...(state.cargo?.allPorts?.() ?? []).filter((p) => p.m === 'abyss')];
  const portRec = new Map(ports.map((p) => [p.poi, p]));
  const knownPort = (p) => (p.m === 'abyss' ? state.cargo?.knownPort?.(p.poi) === true : liveHex(p.q, p.r)?.pointOfInterest?.isDiscovered === true);
  /** Hexes between two places on either map, the portal's step counted (the plain distance without Into the Abyss). */
  const dist = (a, b) => (state.abyss?.crossDist === undefined ? TM.hexDist(a, b) : state.abyss.crossDist(a, b));

  // ---- the save ------------------------------------------------------------------------------------------------
  let cleanedFor;
  const data = () => {
    if (!usable()) return undefined;
    const rec = skill().record;
    if (cleanedFor !== rec) { rec.tasks = TM.cleanTasks(rec.tasks); cleanedFor = rec; }
    return rec.tasks;
  };
  const changed = () => { const s = skill(); if (s !== undefined) s.renderQueue.page = true; state.onSettingsChange(); };

  // ---- what a board may ask --------------------------------------------------------------------------------------
  /** Island tiers by landmass (ship-model ISLANDS): a place on a bigger hull's island waits for that hull. */
  const islandTier = (() => {
    const byLandmass = new Map();
    return (rec) => {
      const w = world();
      if (w === undefined || rec === undefined) return 1;
      if (byLandmass.size === 0) {
        for (const island of shipModel.ISLANDS) {
          const a = w.poi(island.anchor);
          if (a !== undefined) byLandmass.set(w.landmass(a.q, a.r), island.tier);
        }
      }
      // The island tiers are the world's: the Abyss's places wait for no hull.
      return rec.m === 'abyss' || shipModel.isSea(rec) ? 1 : byLandmass.get(w.landmass(rec.q, rec.r)) ?? 1;
    };
  })();
  const myTier = () => Math.max(1, shipModel.tierOf(state.ship?.vessel?.('boat')), shipModel.tierOf(state.ship?.vessel?.('ship')));
  /**
   * Places that your hulls can land on, for the board of `post`: { unfound, found }, each [{ poi, q, r, m? }] (the
   * table's POI key). Those of the post's map, and across the portal: from the Crimson Village always, from a world
   * port once you have been to the Abyss. Unfound ones are for Reach notices; found ones for passengers.
   */
  const places = (post) => {
    const out = [];
    const found = [];
    const tier = myTier();
    const onAbyssBoard = post?.m === 'abyss';
    const tables = [[hexes, undefined]];
    const abyssHexes = state.abyss?.table?.hexes;
    // Abyss places on a world board once the Abyss is open to you (its realm), not before; an Abyss board's notices
    // lead to both maps.
    if (Array.isArray(abyssHexes) && (onAbyssBoard || state.abyss?.open?.() === true)) tables.push([abyssHexes, 'abyss']);
    for (const [list, m] of tables) {
      for (const h of list) {
        if (h.poi === undefined || h.cloud === true || islandTier(h) > tier) continue;
        const poi = liveHex(h.q, h.r, m)?.pointOfInterest;
        if (poi === undefined || poi.hidden !== undefined) continue;
        (poi.isDiscovered ? found : out).push(m === 'abyss' ? { poi: h.poi, q: h.q, r: h.r, m } : { poi: h.poi, q: h.q, r: h.r });
      }
    }
    return { unfound: out, found };
  };
  /** Goods you could gather now: [{ id, price, interval, zone }], zone = the hexes where they can be had. */
  const goods = () => {
    const out = [];
    for (const id of BRING_SKILLS) {
      const sk = game.skills.getObjectByID(id);
      if (sk === undefined || sk.isUnlocked === false) continue;
      sk.actions.forEach((a) => {
        const item = a.product;
        if (item === undefined || (a.level ?? 1) > sk.level || (a.abyssalLevel ?? 0) > 0 || (a.realm !== undefined && a.realm.id !== 'melvorD:Melvor')) return;
        if (item.sellsFor?.currency !== game.gp) return;
        const zone = (state.zoneCandidates?.(a.id) ?? []).map((rec) => terrainMod.at(rec));
        const interval = a.baseInterval ?? (a.baseMinInterval !== undefined ? (a.baseMinInterval + a.baseMaxInterval) / 2 : sk.baseInterval ?? 3000);
        out.push({ id: item.id, price: item.sellsFor.quantity, interval, zone });
      });
    }
    return out;
  };
  const seedOf = () => { try { return game.characterName ?? 'captain'; } catch { return 'captain'; } };
  /**
   * What sailing or walking from the port `from` to `to` ({ q, r, m? }) costs by the game's own travel prices:
   * { gp, ap }, the Abyss's hexes priced in Abyssal Pieces only. The cheapest road by the trader's search
   * (src/stranded.mjs), the ship rules as travel has them, fog ignored; across the maps, each side's road to its portal
   * (the step through is free). Null when there is no way for your hulls (the place is not posted); undefined when it
   * can't tell (the task pays its floor).
   */
  const legCost = (m, from, to) => {
    const cart = game.cartography;
    const map = mapOn(m);
    const a = map?.getHex(new HexCoords(from.q, from.r));
    const b = map?.getHex(new HexCoords(to.q, to.r));
    if (a === undefined || b === undefined || stranded === undefined) return undefined;
    if (a === b) return { gp: 0, ap: 0 };
    const neighbours = (hex) => {
      const out = [];
      HexCoords.axialDirVectors.forEach((_, i) => {
        const n = map.getHex(HexCoords.axialNeighbor(hex, i));
        if (n !== undefined && (state.ship?.allows?.(hex, n) ?? true)) out.push(n);
      });
      return out;
    };
    const mult = cart.travelCostMultiplier;
    const found = stranded.cheapestRoute(a, { neighbours, stepCost: (h) => h.getCombinedCost(mult), isGoal: (h) => h === b, key: (h) => `${h.q},${h.r}` });
    if (found === undefined) return null;
    const price = state.travelPrice?.(found.path, { ap: Infinity });
    if (price !== undefined) return { gp: price.gp, ap: price.ap };
    return { gp: cart.getTravelCosts(found.path).getCurrencyQuantityArray().reduce((sum, { currency, quantity }) => sum + (currency === game.gp ? quantity : 0), 0), ap: 0 };
  };
  const tripCost = (from, to) => {
    try {
      const ma = from.m === 'abyss' ? 'abyss' : undefined;
      const mb = to.m === 'abyss' ? 'abyss' : undefined;
      if (ma === mb) return legCost(ma, from, to);
      if (state.abyss === undefined) return null;
      const one = legCost(ma, from, state.abyss.portalOf(ma));
      const two = legCost(mb, state.abyss.portalOf(mb), to);
      if (one === null || two === null) return null;
      if (one === undefined || two === undefined) return undefined;
      return { gp: one.gp + two.gp, ap: one.ap + two.ap };
    } catch (e) { log('task trip cost failed', e); return undefined; }
  };
  /**
   * The calm time of the road from the port `from` to `to` ({ q, r, m? }) with the vessels you own (the deadline
   * doesn't follow today's wind), as cargo times its lanes; across the maps each side's road to its portal, the step
   * through free. Undefined when no road is known (the deadline falls back to the plain trip). Kept per pair while
   * your hulls, the terrain and the pace stand: the board is drawn often.
   */
  const roadMemo = new Map();
  let roadStamp;
  const hullKey = (v) => (v == null ? '-' : `${shipModel.tierOf(v)}:${v.q},${v.r},${v.cond}`);
  const roadMs = (from, to) => {
    try {
      const stamp = `${state.terrain?.version}|${hullKey(state.ship?.vessel?.('boat'))}|${hullKey(state.ship?.vessel?.('ship'))}|${state.clock?.landHexMs?.()}|${state.land?.tier?.()}|${game.cartography.activeMap?.id}`;
      if (stamp !== roadStamp) { roadStamp = stamp; roadMemo.clear(); }
      const k = `${from.poi}|${to.q},${to.r},${to.m ?? ''}`;
      if (roadMemo.has(k)) return roadMemo.get(k);
      const leg = (m, x, y) => {
        const a = liveHex(x.q, x.r, m);
        const b = liveHex(y.q, y.r, m);
        if (a === undefined || b === undefined) return undefined;
        const path = a.map.computePath(a, b);
        if (!Array.isArray(path) || path.length < 2) return undefined;
        const info = state.clock?.routeInfo?.(path);
        return info !== undefined && info.calm > 0 ? info.calm : undefined;
      };
      const ma = from.m === 'abyss' ? 'abyss' : undefined;
      const mb = to.m === 'abyss' ? 'abyss' : undefined;
      let ms;
      // Routes on one map are searched on the shown map only, as cargo's lanes are.
      if (ma === mb) ms = mapOn(ma) === game.cartography.activeMap ? leg(ma, from, to) : undefined;
      else if (state.abyss !== undefined) {
        const one = leg(ma, from, state.abyss.portalOf(ma));
        const two = leg(mb, state.abyss.portalOf(mb), to);
        ms = one !== undefined && two !== undefined ? one + two : undefined;
      }
      roadMemo.set(k, ms);
      return ms;
    } catch (e) { log('task road time failed', e); return undefined; }
  };
  /** When the notice `n` of the port `poi`, taken at `now`, is due (0: none); a passenger timed on the road. */
  const dueOf = (n, poi, now) => {
    const hexMs = state.clock?.landHexMs?.();
    const p = portRec.get(poi);
    return TM.dueAt(n, hexMs, now, n.k === 'pass' && hexMs !== undefined && p !== undefined ? roadMs(p, n) : undefined);
  };
  /** A port's notices this season, posted on the first look. */
  const board = (poi) => {
    const d = data();
    const p = portRec.get(poi);
    if (d === undefined || p === undefined) return [];
    const s = M.seasonOf(Date.now());
    const b = d.boards[poi];
    if (b !== undefined && b.s === s) {
      // A place found since (by another board's notice, or a map): nothing to find there any more, the notice comes down.
      const list = b.list.filter((n) => n.k !== 'reach' || liveHex(n.q, n.r, n.m)?.pointOfInterest?.isDiscovered !== true);
      if (list.length < b.list.length) b.list = list;
      return b.list;
    }
    const { unfound, found: foundPlaces } = places(p);
    const list = TM.makeNotices(p, s, { places: unfound, foundPlaces, goods: goods(), ports: ports.filter(knownPort), costOf: (place) => tripCost(p, place), dist }, M.rng(M.hash(`${seedOf()}|${poi}|${s}|tasks`)));
    d.boards[poi] = { s, list };
    changed();
    return list;
  };

  // ---- the task --------------------------------------------------------------------------------------------------
  const found = (id) => { try { return game.stats.itemFindCount(game.items.getObjectByID(id)); } catch { return 0; } };
  const bankQty = (id) => { try { return game.bank.getQty(game.items.getObjectByID(id)); } catch { return 0; } };
  const here = () => state.cargo?.portHere?.()?.poi;
  const pay = (task, why, rumour = true, vars = {}) => {
    // The map the task ends on: its place may be behind you by now (a catch-up).
    const m = abyssEnd(task) ? 'abyss' : undefined;
    // The gear's cargo pay (gear.mjs) goes on a task's GP too.
    let gp = task.gp;
    try { gp = state.gear?.payOf?.(gp) ?? gp; } catch {}
    game.gp.add(gp);
    // The Abyss's part of a trip pays its own coin.
    let ap = 0;
    if (task.ap > 0) try { const coin = state.apCurrency?.(); if (coin != null) { coin.add(task.ap); ap = task.ap; } } catch (e) { log('task pieces failed', e); }
    // Handed in on the Abyss, a task pays abyssal Voyage XP (the skill tree's points), as its hexes do.
    let paid = { xp: task.xp, abyssal: false };
    // A late task pays no XP, and says which XP it missed.
    try { paid = task.xp > 0 ? skill().payXP(task.xp, m) : skill().jobXP(0, m); } catch (e) { log('task XP failed', e); }
    let extra = ap > 0 ? ` ${t('MOD_VOY_TASK_AND_AP', { ap: shortNumber(ap) })}` : '';
    if (rumour && Math.random() < CM.TASK_RUMOUR) {
      const item = state.charts?.giveRumour?.();
      if (item !== undefined) extra += ` ${t('MOD_VOY_TASK_AND_RUMOUR', { name: item.name })}`;
    }
    const abyssKey = { MOD_VOY_TASK_HANDED_IN_LATE: 'MOD_VOY_TASK_HANDED_IN_LATE_ABYSS', MOD_VOY_TASK_HANDED_IN: 'MOD_VOY_TASK_HANDED_IN_ABYSS', MOD_VOY_TASK_REACHED: 'MOD_VOY_TASK_REACHED_ABYSS', MOD_VOY_TASK_PASS_DONE: 'MOD_VOY_TASK_PASS_DONE_ABYSS', MOD_VOY_TASK_PASS_LATE_DONE: 'MOD_VOY_TASK_PASS_LATE_DONE_ABYSS' };
    notify(`${t(paid.abyssal ? abyssKey[why] ?? why : why, { ...vars, gp: shortNumber(gp), xp: shortNumber(paid.xp) })}${extra}`);
    log(`task ${task.id} done: ${gp} GP, ${paid.xp} ${paid.abyssal ? 'abyssal ' : ''}XP${extra}`);
    try { state.story?.note?.({ k: 'notice' }); } catch (e) { log('story notice failed', e); }
  };
  const waitText = (ms) => state.clock?.duration?.(ms) ?? `${Math.ceil(ms / 60000)}m`;
  const take = (id, poi) => {
    const d = data();
    if (d === undefined || here() !== poi || d.cur !== null) return false;
    const wait = TM.waitLeft(d.wait, Date.now());
    if (wait > 0) { notify(t('MOD_VOY_TASK_WAIT', { time: waitText(wait) }), 'danger'); return false; }
    const list = board(poi);
    const n = list.find((x) => x.id === id);
    if (n === undefined) return false;
    const noBerth = n.k === 'pass' ? berthWhy() : undefined;
    if (noBerth !== undefined) { notify(noBerth, 'danger'); return false; }
    const now = Date.now();
    d.cur = TM.takeTask(n, poi, n.k === 'bring' ? found(n.item) : 0, now, dueOf(n, poi, now));
    d.boards[poi].list = list.filter((x) => x.id !== id);
    changed();
    notify(n.k === 'pass' ? t('MOD_VOY_TASK_PASS_TAKEN', { name: n.name }) : t('MOD_VOY_TASK_TAKEN'), 'info');
    try { state.journal?.learn('notices'); } catch {}
    try { state.journal?.portUsed?.(poi, 'take', portRec.get(poi)); } catch (e) { log('journal port failed', e); }
    log(`task ${id} taken at ${poi}`);
    checkReach();
    return true;
  };
  const handIn = (poi) => {
    const d = data();
    const cur = d?.cur;
    if (cur == null || here() !== poi || !TM.canHandIn(cur, found(cur.item), bankQty(cur.item), poi)) return false;
    game.bank.removeItemQuantity(game.items.getObjectByID(cur.item), cur.n, false);
    d.cur = null;
    changed();
    try { state.journal?.portUsed?.(poi, 'hand', portRec.get(poi)); } catch (e) { log('journal port failed', e); }
    // Late (the deadline): the goods once, no pay for the way, no XP, no rumour.
    if (TM.isLate(cur, Date.now())) pay({ ...cur, gp: TM.lateGp(cur), xp: 0 }, 'MOD_VOY_TASK_HANDED_IN_LATE', false);
    else pay(cur, 'MOD_VOY_TASK_HANDED_IN');
    return true;
  };
  let dropAsk = false;
  const drop = () => {
    const d = data();
    if (d?.cur == null) return false;
    log(`task ${d.cur.id} dropped`);
    const was = d.cur;
    d.cur = null;
    d.wait = Date.now() + TM.WAIT_MS;
    changed();
    // A passenger goes ashore where you stand.
    notify(was.k === 'pass' ? t('MOD_VOY_TASK_PASS_DROPPED', { name: was.name }) : t('MOD_VOY_TASK_DROPPED'), 'info');
    return true;
  };
  /**
   * The task whose place a move stood on, and the time it was then: { id, at }. A catch-up sails many hexes before the
   * check runs, so each move notes it (a compare of three fields) and the check pays it once.
   */
  let passed;
  const notePassed = () => {
    const cur = data()?.cur;
    if (cur == null || (cur.k !== 'reach' && cur.k !== 'pass') || passed?.id === cur.id) return;
    const pos = state.position?.();
    if (pos == null || pos.q !== cur.q || pos.r !== cur.r || !terrainMod.sameHex(pos, cur)) return;
    passed = { id: cur.id, at: state.clockNow?.() ?? Date.now() };
  };
  /** A Reach task is done the moment you stand on its place; a passenger is set down there and pays. */
  const checkReach = () => {
    notePassed();
    const was = passed;
    passed = undefined;
    const d = data();
    const cur = d?.cur;
    if (cur == null || was?.id !== cur.id) return;
    d.cur = null;
    changed();
    if (cur.k === 'reach') { pay(cur, 'MOD_VOY_TASK_REACHED'); return; }
    // The storyline's passenger pays nothing here: the story's own scene follows.
    if (state.story?.isStoryPass?.(cur.id) === true) { notify(t('MOD_VOY_STORY_PASS_DONE', { name: cur.name, place: placeName(cur) })); state.story.passArrived(cur); return; }
    const vars = { name: cur.name, place: placeName(cur) };
    // Late (timed travel): half the fare, no XP, no rumour.
    if (TM.isLate(cur, was.at)) pay({ ...cur, ...TM.lateFare(cur), xp: 0 }, 'MOD_VOY_TASK_PASS_LATE_DONE', false, vars);
    else pay(cur, 'MOD_VOY_TASK_PASS_DONE', true, vars);
    // A paying passenger of the storyline (Mara, III.4): her fare as anyone's, then the story's scene.
    try { state.story?.passArrived?.(cur); } catch (e) { log('story passenger failed', e); }
  };
  /** Pays a place reached earlier in this burst of moves now: a passenger set down leaves its berth before a route plans on. */
  const settle = () => { if (passed !== undefined) checkReach(); };
  /** A passenger's place by the game's own name for it (found, so known). */
  const placeName = (n) => {
    let name;
    try { name = liveHex(n.q, n.r, n.m)?.pointOfInterest?.name; } catch {}
    return name ?? n.poi.replace(/([a-z])([A-Z])/g, '$1 $2');
  };
  /** Why a passenger can't come aboard now, or undefined: every berth of your biggest vessel already taken. */
  const berthWhy = () => {
    const most = Math.max(state.crew?.berthsFor?.('boat') ?? 0, state.crew?.berthsFor?.('ship') ?? 0);
    if (!(most > 0)) return undefined;
    return (state.crew?.taken?.() ?? 0) >= most ? t('MOD_VOY_TASK_PASS_NO_BERTH') : undefined;
  };
  /** The goods of a Bring task all gathered: said once. */
  let toldDone;
  const checkGathered = () => {
    const cur = data()?.cur;
    if (cur == null || cur.k !== 'bring' || toldDone === cur.id) return;
    if (TM.progressOf(cur, found(cur.item)) < cur.n) return;
    toldDone = cur.id;
    notify(t('MOD_VOY_TASK_GATHERED', { port: portName(cur.to) }), 'info');
  };
  // Where travel, portals and the dev teleport all land ('travel' fires before the position changes, gate.mjs).
  // One deferred check per burst of moves (build .401): a catch-up replays a voyage hex by hex inside one run of ticks.
  let reachQueued = false;
  try { ctx.patch(WorldMap, 'setPlayerPosition').after(() => { try { notePassed(); } catch (e) { log('task place not noted', e); } if (reachQueued) return; reachQueued = true; setTimeout(() => { reachQueued = false; checkReach(); }, 0); }); } catch (e) { log('task travel hook failed', e); }
  ctx.onCharacterLoaded(() => {
    cleanedFor = undefined;
    passed = undefined;
    setTimeout(checkReach, 0);
  });
  try {
    ctx.patch(GatheringSkill, 'addActionRewards').after(function () {
      try { if (BRING_SKILLS.includes(this.id)) checkGathered(); } catch (e) { log('task check failed', e); }
    });
  } catch (e) { log('task gather hook failed', e); }

  // ---- drawing -------------------------------------------------------------------------------------------------
  const icon = (src) => (src ? `<img class="voyage-skill-name-icon" src="${src}" alt="">` : '');
  const button = (cls, label, attrs, why) => (why === undefined
    ? `<button type="button" class="btn ${cls}" ${attrs}>${esc(label)}</button>`
    // The reason is in the row already (or under the list), so the greyed button keeps it as its tooltip only (the
    // user, 29 Oct 2026). aria-disabled, not disabled: a disabled button gets no pointer events, no tooltip.
    : `<button type="button" class="btn btn-outline-secondary disabled" aria-disabled="true" title="${esc(why)}">${esc(label)}</button>`);
  const dirWord = (dir) => (dir ? getLangString(`MOD_VOY_DIR_${dir}`) : '');
  /** "about 18 hexes south-east" from where you stand, inside a sentence; `line`: on a line of its own, "About ...". */
  const way = (to, line = false) => {
    const pos = state.position?.();
    if (pos === undefined) return '';
    const d = terrainMod.mapDist(pos, to);
    // On the other map: the hexes there, the portal's step counted.
    if (!Number.isFinite(d)) {
      const x = dist(pos, to);
      return Number.isFinite(x) ? t(line ? 'MOD_VOY_TASK_WAY_CROSS_LINE' : 'MOD_VOY_TASK_WAY_CROSS', { n: `${x}` }) : '';
    }
    return d === 0 ? t('MOD_VOY_TASK_HERE') : t(line ? (d === 1 ? 'MOD_VOY_TASK_WAY_LINE_ONE' : 'MOD_VOY_TASK_WAY_LINE') : d === 1 ? 'MOD_VOY_TASK_WAY_ONE' : 'MOD_VOY_TASK_WAY', { n: `${d}`, dir: dirWord(terrainMod.directionLabel(pos, to)) });
  };
  const art = (n) => {
    if (n.k === 'reach') return `<span class="voyage-cargo-art voyage-task-pin">${PIN}</span>`;
    if (n.k === 'pass') return `<span class="voyage-cargo-art voyage-task-pin">${PASSENGER}</span>`;
    const item = game.items.getObjectByID(n.item);
    return `<span class="voyage-cargo-art"><img class="voyage-cargo-box" src="${item?.media ?? ''}" alt=""></span>`;
  };
  const what = (n) => {
    if (n.k === 'reach') return `<b>${esc(t('MOD_VOY_TASK_REACH'))}</b>`;
    if (n.k === 'pass') return t('MOD_VOY_TASK_PASS', { name: `<b>${esc(n.name)}</b>`, place: `<b>${esc(tieCjk(placeName(n)))}</b>` });
    const item = game.items.getObjectByID(n.item);
    return t('MOD_VOY_TASK_BRING', { n: qty(n.n), item: `<b>${esc(item?.name ?? n.item)}</b>`, port: `<b>${esc(tieCjk(portName(n.to)))}</b>` });
  };
  /** The Abyss's coin as a pay line, named as the lines beside it (its icon, then the amount in green), or '' for none. */
  const apLine = (ap) => {
    if (!(ap > 0)) return '';
    let media = '';
    try { media = state.apCurrency?.()?.media ?? ''; } catch {}
    return `<div>${icon(media)}${t('MOD_VOY_AP_AMOUNT', { n: `<b class="text-success">${shortNumber(ap)}</b>` })}</div>`;
  };
  const payBlock = (n) => `<div class="voyage-cargo-pay"><div>${icon(game.gp.media)}${t('MOD_VOY_ENC_GP', { gp: `<b class="text-success">${shortNumber(n.gp)}</b>` })}</div>` +
    apLine(n.ap) +
    xpLine(n) + '</div>';
  /** The task's XP as its board shows it: abyssal XP at the job scale when it ends on the Abyss. */
  const xpLine = (n) => {
    let job = { xp: n.xp, abyssal: false };
    try { job = skill().jobXP(n.xp, abyssEnd(n) ? 'abyss' : undefined); } catch {}
    return `<div>${icon(skill()?.media)}<b class="text-success">${shortNumber(job.xp)}</b> <span data-no-skill-names>${esc(t(job.abyssal ? 'MOD_VOY_CARGO_AXP' : 'MOD_VOY_CARGO_XP'))}</span></div>`;
  };
  /** A task ends on the Abyss: a Reach place there, or a Bring to an Abyss harbour. */
  const abyssEnd = (n) => (n.k === 'reach' || n.k === 'pass' ? n.m === 'abyss' : ports.find((p) => p.poi === n.to)?.m === 'abyss');
  const row = (n, lines, act, cls = '') => `<div class="voyage-cargo-row ${cls}">${art(n)}<div class="voyage-cargo-mid">${lines.join('')}</div>${payBlock(n)}<div class="voyage-cargo-act">${act}</div></div>`;

  /** The task's deadline line: the time left, or late in red; '' with none. */
  // The deadline as a chip on the row, the cargo board's (the rule in the late chip's tooltip; the UI/UX review).
  const dueChip = (key, vars, cls, tip) => `<div class="voyage-clock-chips"><span class="voyage-travel-chip ${cls}"${tip === undefined ? '' : ` title="${esc(tip)}"`}><i class="fa fa-hourglass-half mr-1" aria-hidden="true"></i>${esc(t(key, vars))}</span></div>`;
  const dueLine = (cur) => {
    if (!(cur.due > 0)) return '';
    if (TM.isLate(cur, Date.now())) return dueChip('MOD_VOY_CARGO_LATE_CHIP', {}, 'voyage-chip-hot', t(cur.k === 'pass' ? 'MOD_VOY_TASK_PASS_LATE' : 'MOD_VOY_TASK_LATE'));
    return dueChip('MOD_VOY_CARGO_DUE_IN', { time: state.clock?.duration?.(cur.due - Date.now()) ?? '' }, 'voyage-chip-warn');
  };
  const curRow = (cur, poi) => {
    const lines = [`<div>${what(cur)}</div>`, dueLine(cur)];
    const acts = [];
    if (cur.k === 'reach' || cur.k === 'pass') {
      lines.push(`<div>${esc(way(cur, true))}</div>`, `<div class="text-muted">${esc(t(cur.k === 'pass' ? 'MOD_VOY_TASK_PASS_NOTE' : 'MOD_VOY_TASK_REACH_NOTE'))}</div>`);
      // The way there planned, on either map (through the portal for one on the other: planner.mjs).
      if (state.planner?.open?.()) acts.push(button('btn-outline-info', t('MOD_VOY_CARGO_PLAN'), 'data-task="plan"'));
    } else {
      const got = TM.progressOf(cur, found(cur.item));
      const pct = cur.n > 0 ? Math.max(0, Math.min(100, Math.round((100 * got) / cur.n))) : 0;
      lines.push(`<div class="voyage-task-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${cur.n}" aria-valuenow="${got}"><div style="width:${pct}%"></div></div>`);
      lines.push(`<div class="text-muted">${esc(t('MOD_VOY_TASK_GOT', { got: qty(got), n: qty(cur.n) }))}</div>`);
      if (poi === cur.to) {
        const bank = bankQty(cur.item);
        const why = got < cur.n ? t('MOD_VOY_TASK_NOT_YET') : bank < cur.n ? t('MOD_VOY_TASK_NOT_IN_BANK', { n: qty(cur.n) }) : undefined;
        if (why !== undefined) lines.push(`<div class="text-warning">${esc(why)}</div>`);
        acts.push(button('btn-outline-success', t('MOD_VOY_TASK_HAND_IN'), 'data-task="hand-in"', why));
      } else lines.push(`<div class="text-muted">${esc(t('MOD_VOY_TASK_HAND_AT', { port: portName(cur.to) }))}</div>`);
    }
    if (dropAsk) {
      lines.push(`<div class="text-warning">${esc(t('MOD_VOY_TASK_DROP_SURE'))}</div>`);
      // A pair: Keep it first, Drop it last.
      acts.push(button('btn-outline-info', t('MOD_VOY_CARGO_DROP_NO'), 'data-task="drop-no"'), button('btn-danger', t('MOD_VOY_CARGO_DROP_YES'), 'data-task="drop-yes"'));
    } else acts.push(button('btn-outline-danger', t('MOD_VOY_CARGO_DROP'), 'data-task="drop"'));
    const late = !TM.isLate(cur, Date.now()) ? cur : cur.k === 'pass' ? { ...cur, ...TM.lateFare(cur), xp: 0 } : { ...cur, gp: TM.lateGp(cur), xp: 0 };
    return row(late, lines, acts.join(''), 'voyage-task-cur');
  };
  const noticeRow = (n, poi, why) => {
    const lines = [`<div>${what(n)}</div>`];
    // A passenger with no berth free: why this Take is greyed, in the row (the one-task reason stays above the list).
    const noBerth = why === undefined && n.k === 'pass' ? berthWhy() : undefined;
    if (n.k === 'reach') lines.push(`<div class="text-muted">${esc(t('MOD_VOY_TASK_REACH_LINE', { way: way(n) }))}</div>`);
    else if (n.k === 'pass') {
      lines.push(`<div class="text-muted">${esc(t('MOD_VOY_TASK_PASS_LINE', { way: way(n) }))}</div>`);
      if (noBerth !== undefined) lines.push(`<div class="text-warning">${esc(noBerth)}</div>`);
    } else lines.push(`<div class="text-muted">${esc(t(n.to === poi ? 'MOD_VOY_TASK_BRING_HERE' : 'MOD_VOY_TASK_BRING_THERE', { port: portName(n.to) }))}</div>`);
    const due = dueOf(n, poi, 0);
    const pass = n.k === 'pass';
    if (due > 0) lines.push(dueChip(pass ? 'MOD_VOY_TASK_PASS_DUE_CHIP' : 'MOD_VOY_TASK_DUE_CHIP', { time: state.clock?.duration?.(due) ?? '' }, 'voyage-chip-warn', t(pass ? 'MOD_VOY_TASK_PASS_DUE_WITHIN' : 'MOD_VOY_TASK_DUE_WITHIN', { time: state.clock?.duration?.(due) ?? '' })));
    return row(n, lines, button('btn-outline-success', t('MOD_VOY_TASK_TAKE'), `data-task="take" data-id="${esc(n.id)}"`, why ?? noBerth));
  };
  /**
   * The rival captain's Wanted notice (round 5), on top of every board once you have met him, while he sails (gone
   * while he refits after a defeat, back when he is):
   * his name, the sea he was last seen on, his captain's cards, the bounty. Nothing to take: beating him pays it.
   */
  const wantedRow = () => {
    let r;
    try { r = state.encounters?.rivalView?.(); } catch {}
    if (r === undefined || !(r.met > 0) || r.out !== true) return '';
    let sea = r.lastSea;
    try { sea = state.charts?.seaName?.(r.lastSea) ?? r.lastSea; } catch {}
    const lines = [
      `<div><b>${esc(t('MOD_VOY_TASK_WANTED_WHO', { name: t('MOD_VOY_BAND_RIVAL') }))}</b></div>`,
      sea === '' ? '' : `<div class="text-muted">${esc(t('MOD_VOY_TASK_WANTED_SEEN', { sea }))}</div>`,
      `<div class="text-muted">${esc(t('MOD_VOY_TASK_WANTED_CARDS', { n: `${r.deck.length}` }))}</div>`,
      `<div class="text-muted">${esc(t('MOD_VOY_TASK_WANTED_NOTE'))}</div>`,
    ];
    const art = `<span class="voyage-cargo-art"><img class="voyage-cargo-box" src="${esc(ctx.getResourceUrl('assets/trophy_tricorn.webp'))}" alt=""></span>`;
    const pay = `<div class="voyage-cargo-pay"><div>${icon(game.gp.media)}${t('MOD_VOY_ENC_GP', { gp: `<b class="text-success" title="${esc(numberWithCommas(r.bounty))}">${shortNumber(r.bounty)}</b>` })}</div></div>`;
    return `<div class="voyage-cargo-head">${esc(t('MOD_VOY_TASK_WANTED'))}</div><div class="voyage-cargo-row">${art}<div class="voyage-cargo-mid">${lines.join('')}</div>${pay}<div class="voyage-cargo-act"></div></div>`;
  };
  /** The Notices tab of the port `poi`'s harbour board. */
  const html = (poi) => {
    const d = data();
    if (d === undefined) return `<div class="text-warning">${esc(t('MOD_VOY_PAGE_NO_SHIP'))}</div>`;
    if (NO_TASKS.includes(poi)) return `<div class="voyage-cargo-empty">${esc(t('MOD_VOY_CARGO_FAKE'))}</div>`;
    let out = wantedRow();
    // Word from the harbours (round 6, src/happenings.mjs): the shortages and festivals heard of here.
    try { out += state.happenings?.boardHtml?.() ?? ''; } catch {}
    if (d.cur !== null) out += `<div class="voyage-cargo-head">${esc(t('MOD_VOY_TASK_YOURS'))}</div>${curRow(d.cur, poi)}`;
    out += `<div class="voyage-cargo-head">${esc(t('MOD_VOY_TASK_POSTED'))}</div>`;
    const list = board(poi);
    const wait = TM.waitLeft(d.wait, Date.now());
    const why = d.cur !== null ? t('MOD_VOY_TASK_ONE') : wait > 0 ? t('MOD_VOY_TASK_WAIT', { time: waitText(wait) }) : undefined;
    // Why every Take is greyed, under the head and above the rows it greys, not after the list (the UI/UX review).
    if (why !== undefined && list.length > 0) out += `<div class="voyage-cargo-rule text-warning">${esc(why)}</div>`;
    out += list.length === 0 ? `<div class="voyage-cargo-empty">${esc(t('MOD_VOY_TASK_NONE'))}</div>` : list.map((n) => noticeRow(n, poi, why)).join('');
    return `${out}<div class="voyage-cargo-foot text-muted">${esc(t('MOD_VOY_TASK_FOOT', { when: state.cargo?.untilNext?.() ?? '' }))}</div>`;
  };
  const onClick = (b, poi) => {
    const w = b.dataset.task;
    if (w === 'take') take(b.dataset.id, poi);
    else if (w === 'hand-in') handIn(poi);
    else if (w === 'drop') dropAsk = true;
    else if (w === 'drop-no') dropAsk = false;
    else if (w === 'drop-yes') { dropAsk = false; drop(); }
    else if (w === 'plan') {
      const cur = data()?.cur;
      // The place is still unfound: the plan is named for the task, not the place.
      if (cur?.k === 'reach') state.planner?.planTo?.({ name: t('MOD_VOY_TASK_REACH'), hexes: [terrainMod.at(cur)] });
      // A passenger's place is known: the plan carries its name.
      else if (cur?.k === 'pass') state.planner?.planTo?.({ name: placeName(cur), hexes: [terrainMod.at(cur)] });
    }
  };
  /** The task on the Voyage page's Hold block, beside the cargo runs: one line, or ''. */
  const errandHtml = () => {
    const cur = data()?.cur;
    if (cur == null) return '';
    const status = cur.k === 'reach' || cur.k === 'pass' ? way(cur, true)
      : t('MOD_VOY_TASK_GOT', { got: qty(TM.progressOf(cur, found(cur.item))), n: qty(cur.n) });
    return `<div class="voyage-errand">${art(cur).replace('voyage-cargo-art', 'voyage-cargo-art voyage-cargo-art-sm')}<div class="voyage-cargo-mid"><div>${what(cur)}</div>${dueLine(cur)}<div class="text-muted">${esc(status)}</div></div></div>`;
  };
  /** The notice taken, in plain words for the Here panel's harbour line (.309, scan B-29). */
  const errandWords = () => {
    const cur = data()?.cur;
    if (cur == null) return '';
    // After the harbour line's colon, so lower case (the notice board's headline keeps its capital).
    if (cur.k === 'reach') return t('MOD_VOY_TASK_REACH_AFTER');
    if (cur.k === 'pass') return t('MOD_VOY_TASK_PASS_AFTER', { name: cur.name, place: placeName(cur) });
    const item = game.items.getObjectByID(cur.item);
    return t('MOD_VOY_TASK_BRING_AFTER', { n: qty(cur.n), item: item?.name ?? cur.item, port: portName(cur.to) });
  };
  /** The passenger you carry ({ name }), or undefined: crew.mjs gives it a berth. */
  const passenger = () => { const cur = data()?.cur; return cur?.k === 'pass' ? { name: cur.name } : undefined; };
  /** The dev console's voyageDev.passenger(): this port's first notice becomes a passenger (a map still in fog). */
  const devPassenger = () => {
    const poi = here();
    const p = portRec.get(poi);
    const d = data();
    if (p === undefined || d === undefined) return 'stand on a port with a board first';
    const list = board(poi);
    const n = TM.makePassenger(p, places(p).found, Math.random, `${poi}.${M.seasonOf(Date.now())}.dev${Date.now() % 100000}`, (place) => tripCost(p, place), dist);
    if (n === undefined) return 'no found place 10 to 30 hexes off that your hulls reach';
    d.boards[poi].list = [n, ...list.filter((x) => x.k !== 'reach' && x.k !== 'pass')];
    changed();
    return n;
  };
  /**
   * The storyline's passenger (src/story.mjs): why it can't be taken at `poi` now ('' when it can), by the board's own
   * rules: one task at a time, the wait after a drop, a berth free.
   */
  const storyWhy = (poi) => {
    const d = data();
    // poi null: a sea hex the story itself checked (the watch, III.4).
    if (d === undefined || (poi !== null && here() !== poi)) return t('MOD_VOY_STORY_KIT_NOT_HERE');
    if (d.cur !== null) return t('MOD_VOY_TASK_ONE');
    const wait = TM.waitLeft(d.wait, Date.now());
    if (wait > 0) return t('MOD_VOY_TASK_WAIT', { time: waitText(wait) });
    return berthWhy() ?? '';
  };
  /** Takes the storyline's passenger `task` at `poi` (no deadline, no fare): true when taken. */
  const takeStory = (task, poi) => {
    const why = storyWhy(poi);
    if (why !== '') { notify(why, 'danger'); return false; }
    data().cur = TM.takeTask(task, poi, 0, Date.now(), 0);
    changed();
    notify(t('MOD_VOY_TASK_PASS_TAKEN', { name: task.name }), 'info');
    log(`story passenger ${task.id} taken at ${poi}`);
    checkReach();
    return true;
  };
  /**
   * The storyline's paying passenger from a sea hex (Mara at the watch, III.4): an ordinary passenger's fare, XP and
   * deadline to the port `spec.to`, quoted from `from` ({ q, r }) by the way your hulls go; undefined when the port is
   * unknown. The fare is the floor for the distance when no way is found.
   */
  const storyFare = (spec, from) => {
    const to = portRec.get(spec.to);
    if (to === undefined || !knownPort(to)) return undefined;
    const src = { poi: 'watch', q: from.q, r: from.r };
    const n = TM.makePassenger(src, [to], () => 0, spec.id, (place) => tripCost(src, place), dist);
    const d = dist(src, to);
    const out = n ?? { id: spec.id, k: 'pass', poi: to.poi, q: to.q, r: to.r, hexes: d, gp: TM.passGp(undefined, d), xp: Math.round(d * TM.PASS_PAY.xp) };
    return { ...out, name: spec.name, src };
  };
  /** Takes the storyline's paying passenger (storyFare) at a sea hex the story checked: true when taken. */
  const takeStoryFare = (spec, from) => {
    const why = storyWhy(null);
    if (why !== '') { notify(why, 'danger'); return false; }
    const f = storyFare(spec, from);
    if (f === undefined) { notify(t('MOD_VOY_STORY_KIT_NOT_HERE'), 'danger'); return false; }
    const { src, ...n } = f;
    const now = Date.now();
    const hexMs = state.clock?.landHexMs?.();
    const due = TM.dueAt(n, hexMs, now, hexMs !== undefined ? roadMs(src, n) : undefined);
    data().cur = TM.takeTask(n, src.poi, 0, now, due);
    changed();
    notify(t('MOD_VOY_TASK_PASS_TAKEN', { name: n.name }), 'info');
    log(`story passenger ${n.id} taken at ${from.q},${from.r}`);
    return true;
  };
  const api = { html, onClick, settle, errandHtml, errandWords, passenger, devPassenger, resetAsk: () => { dropAsk = false; }, has: () => data()?.cur != null, cur: () => data()?.cur ?? null, storyWhy, takeStory, storyFare, takeStoryFare };
  state.tasks = api;
  return api;
}
