// Cargo runs (phase 4): the harbour board at each port and the runs you carry. Ports post requests
// for game goods packed in a Sack or a Crate (Crafting); Load packs them from the bank into the hold of a vessel moored
// here, Deliver hands them over at the port that wants them for GP and Voyage XP. The rules are pure
// (cargo-model.mjs); this module reads the game (items found, dungeons cleared, the bank) and draws the board, the
// Errands block on the Voyage page and the Here panel's harbour line.
//
// The save: `record.cargo` (v13), `{ boards: { [poi]: { s: season, reqs } }, runs }`; packed cargo sits in the vessel
// holds as `{ id, qty: 50, cargo: run id, c: 'sack' | 'crate' }`, one entry a slot.
//
// With Into the Abyss the Abyss has harbours too: its piers on the sea the vessels reach from the portal (the Swirling
// Gate, Smoggy Plain, the Crimson Village's quay). Once the Abyssal realm is open their boards post, and runs join them
// with each other and with the world's ports through the portal: the vessels come through with you.

const SWAL_CLASS = { popup: 'voyage-ui voyage-board-popup', confirmButton: 'btn btn-success m-1', cancelButton: 'btn btn-outline-info m-1' };
const CONTAINER_ITEM = { sack: 'voyage:Sack', crate: 'voyage:Crate' };
const CONTAINER_ART = { sack: 'assets/sack.webp', crate: 'assets/crate.webp' };
/** Request table weights: the trades the game gives little reason to work count double (the user,
 * 18 Oct 2026: push players back to those skills); every other trade once, Astrology's dusts too. */
const HEAVY_SKILLS = ['melvorD:Smithing', 'melvorD:Crafting', 'melvorD:Farming', 'melvorD:Firemaking'];
// Build .204: the real ids (Charcoal comes with Throne of the Herald; without it the item is missing and skipped).
const FIREMAKING_GOODS = ['melvorTotH:Charcoal', 'melvorF:Ash'];
const DUSTS = ['melvorF:Stardust', 'melvorF:Golden_Stardust'];
/** Goods that go in sacks: crops and herbs (Farming), runes, ash and stardust. Everything else: crates. */
const SOFT_SKILLS = ['melvorD:Farming'];

/** Chinese and Japanese break between any two characters: a place name stays whole on its line. */
const tieCjk = (x) => String(x).replace(/[\u3040-\u30ff\u4e00-\u9fff](?=[\u3040-\u30ff\u4e00-\u9fff])/g, '$&\u2060');

export function install(ctx, { state, M, shipModel, hexes, dungeonIds, shortNumber, log }) {
  const t = (key, vars) => (vars === undefined ? getLangString(key) : templateLangString(key, vars));
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  /** Item counts of one errand, small and exact; GP, XP and what the bank holds go through shortNumber (2.5M). */
  const qty = (n) => numberWithCommas(n);
  const skill = () => state.voyageSkill?.();
  const usable = () => { const s = skill(); return s !== undefined && s.futureRaw === undefined; };

  // ---- the map: lanes, regions, port names ---------------------------------------------------------------------
  // Two maps (Into the Abyss): the world's ports, and the Abyss's harbours, its piers on the sea the vessels sail
  // (cargo-model harboursOf), whose records keep `m: 'abyss'`. Runs between the Abyss's harbours sail its sea
  // (abyssLanes); runs between a world port and a harbour sail through the portal (crossLanes).
  // Saved runs and boards name their ports by id, and no world port shares a harbour's id, so they need no map field.
  /** The portage at Crimson Village (the Abyss table's meta): its road counts as sea for the lanes. */
  const portage = () => { try { return state.abyss?.table?.meta?.portage; } catch { return undefined; } };
  const harbours = (() => {
    try { return state.abyss === undefined ? [] : M.harboursOf(state.abyss.table?.hexes ?? [], state.abyss.GATE, M.ABYSS_TOWNS, portage()); } catch (e) { log('abyss harbour failed', e); return []; }
  })();
  const TOWN_NAMES = { CrimsonVillage: 'MOD_VOY_ABYSS_TOWN_CrimsonVillage' };
  let lanes;
  let regionMap;
  const lanesNow = () => {
    if (lanes !== undefined) return lanes;
    lanes = M.laneDistances(hexes);
    if (harbours.length > 0) {
      try {
        for (const [from, to] of Object.entries(M.abyssLanes(state.abyss.table.hexes, harbours, portage()))) lanes[from] = { ...(lanes[from] ?? {}), ...to };
      } catch (e) { log('lanes on the Abyss failed', e); }
      try {
        const cross = M.crossLanes(hexes, state.abyss.PORTAL, state.abyss.table.hexes, state.abyss.GATE, harbours, portage());
        for (const [from, to] of Object.entries(cross)) lanes[from] = { ...(lanes[from] ?? {}), ...to };
      } catch (e) { log('lanes through the portal failed', e); }
    }
    return lanes;
  };
  const regionsNow = () => (regionMap ??= M.regions(hexes));
  const portRec = new Map([...M.portsOf(hexes), ...harbours].map((p) => [p.poi, p]));
  const isHarbour = (poi) => portRec.get(poi)?.m === 'abyss';
  /** What a job's XP pays when delivered at port `to`: abyssal XP at an Abyss harbour (voyage-skill jobXP). */
  const jobXP = (xp, to) => { try { return skill().jobXP(xp, isHarbour(to) ? 'abyss' : undefined); } catch { return { xp, abyssal: false }; } };
  /** Whether a run between two ports goes through the portal. */
  const crosses = (a, b) => (portRec.get(a)?.m === 'abyss') !== (portRec.get(b)?.m === 'abyss');
  // A port's hexes are read on its own map's table and game map, wherever the player stands.
  const worldTable = () => state.terrain?.for?.(undefined) ?? state.terrain;
  const tableOf = (p) => (p?.m === 'abyss' ? state.terrain?.for?.('abyss') ?? state.abyss?.terrain : worldTable());
  const worldMap = () => { try { const w = game.cartography.worldMaps?.getObjectByID(worldTable()?.meta?.mapId); return w ?? game.cartography.activeMap; } catch { return undefined; } };
  const mapOfPort = (p) => (p?.m === 'abyss' ? state.abyss?.map : worldMap());
  const abyss = () => state.onAbyss?.() === true;
  const gameHex = (p) => { try { return mapOfPort(p)?.getHex(new HexCoords(p.q, p.r)); } catch { return undefined; } };
  /** A port's name as the game has it ("Frost Drift Port"); the table key spaced out when the game has none. */
  const portName = (poi) => {
    if (TOWN_NAMES[poi] !== undefined) return t(TOWN_NAMES[poi]);
    const p = portRec.get(poi);
    const name = p === undefined ? undefined : gameHex(p)?.pointOfInterest?.name;
    return name ?? poi.replace(/([a-z])([A-Z])/g, '$1 $2');
  };
  /** The saved coordinate of a port: { q, r }, with `m: 'abyss'` on the Abyss. */
  const coordOf = (p) => (p.m === 'abyss' ? { q: p.q, r: p.r, m: 'abyss' } : { q: p.q, r: p.r });
  /** The harbour you stand at or next to on the Abyss (its quay, or the town itself), as a port record. */
  const harbourNear = (pos) => {
    const at = { q: pos.q, r: pos.r, m: 'abyss' };
    const h = harbours.find((x) => M.hexDist(at, x) <= 1 || M.hexDist(at, x.town) <= 1);
    return h === undefined ? undefined : { ...(state.recordAt?.(coordOf(h)) ?? {}), ...h };
  };
  /**
   * "Needs a bigger hull" (phase 4 wrap-up): the warning line for a way from the port `from` to `to`
   * that no hull you own can sail today, or ''. The tier a lane needs is fixed by the map, so it is kept per pair.
   */
  const laneTiers = new Map();
  let laneStamp;
  const hullWarning = (from, to) => {
    try {
      const geo = state.ship?.geo?.();
      const a = portRec.get(from);
      const b = portRec.get(to);
      // The hull tiers are the world's islands and seas: a lane on the Abyss, or through the portal, is not measured.
      if (geo === undefined || a === undefined || b === undefined || state.ship?.enabled?.() === false || abyss() || a.m === 'abyss' || b.m === 'abyss') return '';
      // Ice and the weather's layer move the map (build .401): the pairs are forgotten with the terrain's version.
      if (laneStamp !== state.terrain?.version) { laneStamp = state.terrain?.version; laneTiers.clear(); }
      const k = `${from}|${to}`;
      if (!laneTiers.has(k)) laneTiers.set(k, shipModel.laneTier(worldTable().get(a.q, a.r), worldTable().get(b.q, b.r), worldTable(), geo));
      const need = laneTiers.get(k);
      const vessels = [state.ship.vessel('boat'), state.ship.vessel('ship')].filter((v) => v != null);
      const mine = vessels.reduce((best, v) => (shipModel.tierOf(v) > shipModel.tierOf(best) ? v : best), vessels[0]);
      if (need === undefined || mine === undefined || shipModel.tierOf(mine) >= need) return '';
      const needName = t(shipModel.tierNameKey(need));
      const mineName = t(shipModel.tierNameKey(shipModel.tierOf(mine)));
      const toRec = worldTable().get(b.q, b.r);
      const island = shipModel.isSea(toRec) ? undefined : geo.islandOf(toRec);
      const text = island !== undefined && island.tier > shipModel.tierOf(mine)
        ? t('MOD_VOY_CARGO_NEEDS_HULL_ISLAND', { port: portName(to), island: t(shipModel.islandNameKey(island.id)), need: needName })
        : t('MOD_VOY_CARGO_NEEDS_HULL', { need: needName, hull: mineName, reach: `${shipModel.reachOf(mine)}` });
      return `<div class="text-warning voyage-cargo-hull">${esc(text)}</div>`;
    } catch (e) { log('hull warning failed', e); return ''; }
  };
  /** The port you stand on or next to: its table record, or undefined. */
  const portHere = () => {
    const pos = state.position?.();
    if (pos === undefined || state.terrain === undefined) return undefined;
    if (state.mOf?.(pos) === 'abyss') return harbourNear(pos);
    if (abyss()) return undefined;
    const rec = state.recordAt(pos);
    if (rec === undefined) return undefined;
    if (shipModel.isPort(rec)) return rec;
    return state.terrain.neighbours(rec.q, rec.r).find((x) => shipModel.isPort(x));
  };

  // ---- dungeons ------------------------------------------------------------------------------------------------
  const dungeonOf = (name) => { try { return game.dungeons.getObjectByID(dungeonIds[name]); } catch { return undefined; } };
  const cleared = (name) => {
    const d = dungeonOf(name);
    try { return d === undefined ? 0 : game.combat.getDungeonCompleteCount(d); } catch { return 0; }
  };
  // The Abyss's harbours open with the Abyss (its realm): a world port's dungeon rule is no rule there.
  const isOpen = (poi) => (isHarbour(poi) ? state.abyss?.open?.() === true : M.portOpen(poi, regionsNow(), cleared));
  /** The port posts requests: a real port on a sea lane, with a dungeon near it cleared. */
  const posts = (poi) => !M.NO_CARGO.includes(poi) && Object.keys(lanesNow()[poi] ?? {}).length > 0 && isOpen(poi);
  /**
   * A port found on the map. Requests go only to these (the user, 18 Oct 2026: "only one port - no trades"). The
   * Crimson Village has no point of interest of the game's: it is found once its quay or the town is known (surveyed
   * or stood by), so world boards post runs into the Abyss only after you have been there.
   */
  const knownPort = (poi) => {
    const p = portRec.get(poi);
    if (p === undefined) return false;
    // Before the Abyssal realm is open, the Abyss's harbours neither post nor take runs.
    if (p.m === 'abyss' && state.abyss?.open?.() !== true) return false;
    if (p.m === 'abyss') { try { return state.knowledge?.isKnown(coordOf(p)) === true || state.knowledge?.isKnown(p.town) === true; } catch { return false; } }
    return gameHex(p)?.pointOfInterest?.isDiscovered === true;
  };
  /** The lanes from every port, to the found ports only. */
  const lanesKnown = () => Object.fromEntries(Object.entries(lanesNow()).map(([from, to]) => [from, Object.fromEntries(Object.entries(to).filter(([poi]) => knownPort(poi)))]));
  /** The port can trade: some found port lies FLOOR hexes or more off by lane. */
  const hasPartner = (poi) => Object.entries(lanesNow()[poi] ?? {}).some(([o, d]) => d >= M.FLOOR && !M.NO_CARGO.includes(o) && knownPort(o));

  // The second port found writes the trade guide page (the user, 18 Oct 2026: "trigger to the second port"); a
  // character that knows two already learns it quietly on load.
  const portsFound = () => [...portRec.keys()].filter((poi) => !M.NO_CARGO.includes(poi) && knownPort(poi)).length;
  const checkPorts = (quiet) => { try { if (usable() && portsFound() >= 2) state.journal?.learn('ports', quiet); } catch (e) { log('ports guide failed', e); } };
  ctx.onCharacterLoaded(() => {
    checkPorts(true);
    try { game.cartography?.on('poiDiscovered', () => setTimeout(() => checkPorts(false), 0)); } catch (e) { log('ports hook failed', e); }
  });

  // ---- the save ------------------------------------------------------------------------------------------------
  let cleanedFor;
  /** The cargo record, checked once a character load. */
  const data = () => {
    if (!usable()) return undefined;
    const rec = skill().record;
    if (cleanedFor !== rec) {
      rec.cargo = M.cleanCargo(rec.cargo);
      cleanedFor = rec;
      // A run that lost crates before the holds and the runs were kept in step can be loaded again.
      recount();
    }
    return rec.cargo;
  };
  /** Each run's packed count set to what was delivered and what the holds have (after crates went overboard or were taken). */
  const recount = () => {
    const rec = usable() ? skill().record : undefined;
    if (rec === undefined || cleanedFor !== rec) return; // not read yet: the first read counts them
    const aboard = [rec.boat, rec.ship].flatMap((v) => (Array.isArray(v?.hold) ? v.hold : []));
    // Written on the run itself: a delivery or a load may hold it.
    M.recount(rec.cargo.runs, aboard).forEach((r, i) => { rec.cargo.runs[i].packed = r.packed; });
  };
  const changed = () => {
    const s = skill();
    if (s !== undefined) s.renderQueue.page = true;
    state.onSettingsChange();
  };

  // ---- the request table -----------------------------------------------------------------------------------------
  const made = (item) => { try { return game.stats.itemFindCount(item) > 0 || game.bank.getQty(item) > 0; } catch { return true; } };
  /** A recipe you could work now: within your level, no abyssal level, a summoning tablet only once its mark is found. */
  const workable = (sk, a) => {
    if (a.abyssalLevel > 0 || (a.realm !== undefined && a.realm.id !== 'melvorD:Melvor')) return false;
    if (typeof a.level === 'number' && a.level > sk.level) return false;
    if (sk.id === 'melvorD:Summoning' && typeof sk.getMarkCount === 'function' && sk.getMarkCount(a) <= 0) return false;
    return true;
  };
  /** The goods a port may ask for: what you could make now in the skills you have unlocked,
   * [{ id, weight, lean, soft, price, g }] (`g`: the trade they come from; `weight`: the trade's, shared among its goods
   * by byTrade; `lean`: NEW_LEAN for goods you have never had, so the boards lean towards them). */
  const candidates = () => {
    const out = new Map();
    // `lv`: your level in the trade, for the request's size (cargo-model sizeShare).
    const levelIn = (id) => { try { return game.skills.getObjectByID(id)?.level ?? 1; } catch { return 1; } };
    const add = (item, weight, soft, g) => {
      if (item === undefined || item.namespace === 'voyage' || item.sellsFor?.currency !== game.gp) return;
      const had = out.get(item.id);
      if (had !== undefined && had.weight >= weight) return;
      out.set(item.id, { id: item.id, weight, lean: made(item) ? 1 : M.NEW_LEAN, soft: soft || item.type === 'Rune', price: item.sellsFor.quantity, g, lv: levelIn(g) });
    };
    const unlocked = (id) => { const sk = game.skills.getObjectByID(id); return sk !== undefined && sk.isUnlocked !== false; };
    for (const sk of game.skills.allObjects) {
      if (sk.namespace === 'voyage' || sk.actions === undefined || sk.isUnlocked === false) continue;
      const weight = HEAVY_SKILLS.includes(sk.id) ? 2 : 1;
      const soft = SOFT_SKILLS.includes(sk.id);
      try {
        sk.actions.forEach((a) => {
          if (!workable(sk, a)) return;
          if (a.product !== undefined) add(a.product, weight, soft, sk.id);
          // Herblore makes the highest tier its mastery has reached.
          if (Array.isArray(a.potions)) add(a.potions[typeof sk.getPotionTier === 'function' ? sk.getPotionTier(a) : 0], weight, soft, sk.id);
        });
      } catch (e) { log(`cargo goods of ${sk.id} failed`, e); }
    }
    if (unlocked('melvorD:Firemaking')) FIREMAKING_GOODS.forEach((id) => add(game.items.getObjectByID(id), 2, id === 'melvorF:Ash', 'melvorD:Firemaking'));
    if (unlocked('melvorD:Astrology')) DUSTS.forEach((id) => add(game.items.getObjectByID(id), 1, true, 'melvorD:Astrology'));
    return M.byTrade([...out.values()].sort((a, b) => (a.id < b.id ? -1 : 1)));
  };

  // ---- holds ---------------------------------------------------------------------------------------------------
  const vessel = (kind) => state.ship?.vessel?.(kind);
  const holdOf = (kind) => vessel(kind)?.hold ?? [];
  const slotsOf = (kind) => state.hold?.slots(kind) ?? 0;
  /** The vessels whose holds you reach now (on or next to them), the big ship first. */
  const reachable = () => (usable() ? state.hold?.kinds().filter((k) => state.hold.reachable(k)) ?? [] : []);
  const freeOf = (kind) => Math.max(0, slotsOf(kind) - holdOf(kind).length);
  /** Your holds' slots combined, for request sizes (the user, 18 Oct 2026: "x3 of ships' cargo slots (combined)"; it
   * was the biggest hold until build .205). Never under the dinghy's 6. */
  const maxSlots = () => Math.max(6, (state.hold?.kinds() ?? []).reduce((n, k) => n + slotsOf(k), 0));
  const setHold = (kind, next) => state.ship.setVessel(kind, { ...vessel(kind), hold: next });
  /** Sacks or crates of a run in every hold, and in the ones you reach. */
  const packedIn = (run, kinds) => kinds.reduce((n, k) => n + M.inHold(holdOf(k), run.id), 0);
  const allKinds = () => state.hold?.kinds() ?? [];

  // ---- boards --------------------------------------------------------------------------------------------------
  const seedOf = () => { try { return game.characterName ?? 'captain'; } catch { return 'captain'; } };
  /** The boards posted this season: { [poi]: reqs }. */
  const thisSeason = (c, s) => Object.fromEntries(Object.entries(c.boards).filter(([, b]) => b.s === s).map(([poi, b]) => [poi, b.reqs]));
  /**
   * A port's board this season. The first look of a season posts every open port's board together, in a fixed order,
   * so the season's glut (cargo-model weigh) is the same whichever harbour you visit first (build .205). A port that
   * opens later, or finds a port to trade with, posts on its own first look, after all the rest. A port with nothing
   * to post tries again next time.
   */
  const board = (poi) => {
    const c = data();
    if (c === undefined) return [];
    const s = M.seasonOf(Date.now());
    const b = c.boards[poi];
    if (b !== undefined && b.s === s) return b.reqs;
    if (!posts(poi)) return [];
    const ports = c.posted === s ? [poi] : [...portRec.keys()].filter(posts);
    const fresh = M.postSeason(ports, s, candidates(), lanesKnown(), maxSlots(), seedOf(), { boards: thisSeason(c, s), recent: M.recentGoods(c.sent, s) });
    for (const [p, reqs] of Object.entries(fresh)) c.boards[p] = { s, reqs };
    if (c.posted !== s || Object.keys(fresh).length > 0) { c.posted = s; changed(); }
    return c.boards[poi]?.s === s ? c.boards[poi].reqs : [];
  };
  const untilNext = () => {
    const ms = (M.seasonOf(Date.now()) + 1) * M.SEASON_MS - Date.now();
    const h = Math.max(1, Math.ceil(ms / 3600000));
    const w = M.untilText(h);
    return t(w.key, w.vars);
  };

  /** A dungeon clear: a chance of one more request at a port near it whose board has room (a full board stays as it is, silently). */
  const restock = (dungeon) => {
    const c = data();
    if (c === undefined || dungeon === undefined) return;
    const name = Object.keys(dungeonIds).find((n) => dungeonIds[n] === dungeon.id);
    if (name === undefined || Math.random() >= M.RESTOCK) return;
    const ports = M.portsNear(name, regionsNow()).filter((p) => !M.NO_CARGO.includes(p) && Object.keys(lanesNow()[p] ?? {}).length > 0 && M.hasRoom(board(p)));
    if (ports.length === 0) return;
    const poi = ports[Math.floor(Math.random() * ports.length)];
    const reqs = board(poi);
    const s = M.seasonOf(Date.now());
    // The board's own trades and the season's goods weigh less, as when the boards were posted.
    const goods = candidates();
    const season = Object.values(thisSeason(c, s)).flatMap((list) => list.map((q) => q.item));
    const cut = M.weigh(goods, { board: reqs.map((q) => M.groupOfItem(goods, q.item)), season, recent: M.recentGoods(c.sent, s) });
    const req = M.makeRequest(poi, cut, lanesKnown(), maxSlots(), M.rng(Math.floor(Math.random() * 2 ** 32)), `${poi}.${s}.r${Date.now() % 1e7}`);
    if (req === undefined) return;
    if (c.boards[poi]?.s === s) c.boards[poi].reqs.push(req); else c.boards[poi] = { s, reqs: [...reqs, req] };
    changed();
    try { game.notifications.createInfoNotification('voyage:cargo', t('MOD_VOY_CARGO_RESTOCK', { port: portName(poi) }), ctx.getResourceUrl(CONTAINER_ART[req.c])); } catch {}
    log(`cargo restock at ${poi} after ${name}`);
  };

  // ---- actions -------------------------------------------------------------------------------------------------
  const containerItem = (c) => game.items.getObjectByID(CONTAINER_ITEM[c]);
  const bankQty = (item) => (item === undefined ? 0 : game.bank.getQty(item));
  const notify = (text, kind = 'danger') => { try { notifyPlayer(skill(), text, kind); } catch {} };

  /** Why `run` (or a request about to become one) can't load more now, or undefined; `k` is how many would. */
  /**
   * Why no hold is in reach at this port: the winter ice (1.8.1, a player's report: at Snow Covered Pier "bring your
   * boat" could not be done until Spring), with the time to the thaw, or else the boat is simply elsewhere.
   */
  const noHoldWhy = (poi) => {
    try {
      const p = portRec.get(poi);
      // In the Crimson Village itself, when its quay lies apart on the sea the vessels sail: where to moor.
      const pos = state.position?.();
      if (p?.m === 'abyss' && pos !== undefined && M.hexDist({ q: pos.q, r: pos.r, m: state.mOf?.(pos) }, p) > 1) {
        return t('MOD_VOY_CARGO_QUAY_AWAY', { n: `${M.hexDist({ q: pos.q, r: pos.r, m: 'abyss' }, p)}` });
      }
      const rec = p === undefined ? undefined : state.recordAt?.(coordOf(p)) ?? p;
      if (rec !== undefined && shipModel.frozenQuay(rec, tableOf(p)?.neighbours(p.q, p.r) ?? [])) {
        const wx = state.weather?.season?.();
        const ms = Number(wx?.msLeft);
        if (Number.isFinite(ms) && ms > 0) return t('MOD_VOY_CARGO_ICED', { time: state.clock?.duration?.(ms) ?? '' });
        return t('MOD_VOY_CARGO_ICED_SOON');
      }
    } catch (e) { log('iced-in check failed', e); }
    return t('MOD_VOY_CARGO_NO_VESSEL');
  };
  const loadInfo = (run, poi) => {
    const goods = game.items.getObjectByID(run.item);
    const box = containerItem(run.c);
    const kinds = reachable();
    const free = kinds.reduce((n, k) => n + freeOf(k), 0);
    const have = bankQty(goods);
    const empties = bankQty(box);
    const k = M.loadable(run, have, empties, free);
    let why;
    let whyHtml;
    if (run.from !== poi) why = t('MOD_VOY_CARGO_LOAD_AT', { port: portName(run.from) });
    else if (kinds.length === 0) why = noHoldWhy(poi);
    else if (empties <= 0) why = t(run.c === 'sack' ? 'MOD_VOY_CARGO_NEED_SACKS' : 'MOD_VOY_CARGO_NEED_CRATES');
    else if (have < M.PER_CONTAINER) {
      // The row shows the goods' icon before their name and the count in red ("a count ... red when the bank
      // holds too few"); the button's tooltip keeps the plain words.
      const vars = { n: qty(M.PER_CONTAINER), what: containerWord(run.c, 1) };
      why = t('MOD_VOY_CARGO_NEED_GOODS', { ...vars, item: goods?.name ?? run.item, have: shortNumber(have) });
      whyHtml = t('MOD_VOY_CARGO_NEED_GOODS', { ...vars, item: `${goods === undefined ? '' : icon(goods.media)}${esc(goods?.name ?? run.item)}`, have: `<span class="text-danger font-w600">${shortNumber(have)}</span>` });
    } else if (free <= 0) why = t('MOD_VOY_CARGO_HOLD_FULL');
    // A load short of the rest: the hold's room, the empty containers or the goods stop it (in that order on a tie).
    const limit = why !== undefined || k >= run.n - run.packed ? undefined
      : k === free ? 'space' : k === empties ? 'empties' : 'goods';
    return { k: why === undefined ? k : 0, why, whyHtml: whyHtml ?? (why === undefined ? undefined : esc(why)), limit, goods, box, kinds };
  };

  /** Packs `k` containers of a run into the holds you reach (the big ship's first). */
  const pack = (run, info) => {
    let left = info.k;
    for (const kind of info.kinds) {
      const n = Math.min(left, freeOf(kind));
      if (n <= 0) continue;
      setHold(kind, M.load(holdOf(kind), run, n));
      left -= n;
    }
    const k = info.k - left;
    game.bank.removeItemQuantity(info.goods, k * M.PER_CONTAINER, false);
    game.bank.removeItemQuantity(info.box, k, false);
    run.packed += k;
    return k;
  };

  /** The journal's Ports used (phase 4 wrap-up): a deed at the port `poi`. */
  const usedPort = (poi, deed) => { try { state.journal?.portUsed?.(poi, deed, portRec.get(poi)); } catch (e) { log('journal port failed', e); } };
  /**
   * One crossing of the lane from port `from` to the request's port as time (build .387): the road between them with
   * the vessels you own, in calm (the deadline doesn't follow today's wind); undefined when no road is known.
   */
  // Kept per pair (build .401) while your hulls and the terrain stand: the board drew 4-6 rows, each one route search.
  const crossMemo = new Map();
  let crossStamp;
  const hullKey = (v) => (v == null ? '-' : `${shipModel.tierOf(v)}:${v.q},${v.r},${v.cond}`);
  const crossMs = (from, to) => {
    try {
      const stamp = `${abyss()}|${state.terrain?.version}|${hullKey(state.ship?.vessel?.('boat'))}|${hullKey(state.ship?.vessel?.('ship'))}|${state.clock?.seaHexMs?.()}|${state.land?.tier?.()}`;
      if (stamp !== crossStamp) { crossStamp = stamp; crossMemo.clear(); }
      const k = `${from}|${to}`;
      if (crossMemo.has(k)) return crossMemo.get(k);
      const a = portRec.get(from);
      const b = portRec.get(to);
      const ha = a === undefined ? undefined : gameHex(a);
      const hb = b === undefined ? undefined : gameHex(b);
      if (ha === undefined || hb === undefined) return undefined;
      /** The calm time of the road between two game hexes of one map, or undefined. */
      const leg = (x, y) => {
        const path = x.map.computePath(x, y);
        if (!Array.isArray(path) || path.length < 2) return undefined;
        const info = state.clock?.routeInfo?.(path);
        return info !== undefined && info.calm > 0 ? info.calm : undefined;
      };
      let ms;
      if (ha.map === hb.map) {
        // Routes on one map are searched on the shown map only: from the Abyss a world lane has no crossing time.
        if (ha.map !== game.cartography.activeMap) return undefined;
        ms = leg(ha, hb);
      } else if (state.abyss !== undefined) {
        // Through the portal: each side's road to its portal, the step through free.
        const portalOn = (h) => { const p = state.abyss.portalOf(h.map === state.abyss.map ? 'abyss' : undefined); return h.map.getHex(new HexCoords(p.q, p.r)); };
        const one = leg(ha, portalOn(ha));
        const two = leg(portalOn(hb), hb);
        ms = one !== undefined && two !== undefined ? one + two : undefined;
      }
      crossMemo.set(k, ms);
      return ms;
    } catch (e) { log('lane crossing failed', e); return undefined; }
  };
  /** When a request taken at `now` at port `from` is due (the deadline, 0 with timed travel off). */
  const dueFrom = (req, now, from) => { const hexMs = state.clock?.seaHexMs?.(); return M.dueAt(req, maxSlots(), hexMs, now, hexMs === undefined ? undefined : crossMs(from, req.to)); };
  /** The run's deadline as a chip on its row: the time left in amber, or "Late · no XP" in red (the rule itself once
   * under the list's head and in the chip's tooltip); '' with none. */
  const dueChip = (key, vars, cls, tip) => `<span class="voyage-travel-chip ${cls}"${tip === undefined ? '' : ` title="${esc(tip)}"`}><i class="fa fa-hourglass-half mr-1" aria-hidden="true"></i>${esc(t(key, vars))}</span>`;
  const dueLine = (run) => {
    if (!(run.due > 0)) return '';
    if (M.isLate(run, Date.now())) return `<div class="voyage-clock-chips">${dueChip('MOD_VOY_CARGO_LATE_CHIP', {}, 'voyage-chip-hot', t('MOD_VOY_CARGO_LATE'))}</div>`;
    return `<div class="voyage-clock-chips">${dueChip('MOD_VOY_CARGO_DUE_IN', { time: state.clock?.duration?.(run.due - Date.now()) ?? '' }, 'voyage-chip-warn')}</div>`;
  };
  /** Takes a request off this port's board and loads what fits. */
  const take = (reqId) => {
    const c = data();
    const poi = portHere()?.poi;
    if (c === undefined || poi === undefined) return false;
    if (c.runs.length >= M.MAX_RUNS) { notify(t('MOD_VOY_CARGO_MAX_RUNS', { n: `${M.MAX_RUNS}` })); return false; }
    const reqs = board(poi);
    const req = reqs.find((q) => q.id === reqId);
    if (req === undefined) return false;
    const run = M.takeRun(req, poi, dueFrom(req, Date.now(), poi));
    const info = loadInfo(run, poi);
    if (info.why !== undefined || info.k <= 0) { notify(info.why ?? t('MOD_VOY_CARGO_HOLD_FULL')); return false; }
    const k = pack(run, info);
    c.boards[poi].reqs = reqs.filter((q) => q.id !== reqId);
    c.runs.push(run);
    changed();
    usedPort(poi, 'load');
    notify(t('MOD_VOY_CARGO_LOADED', { n: `${k}`, what: containerWord(run.c, k), port: portName(run.to) }), 'success');
    log(`cargo ${run.id}: took, loaded ${k}`);
    return true;
  };
  /**
   * The storyline's run (src/story.mjs, II.1): one crate of `item` from this port to `to`, paid as a posted run of its
   * lane (the goods at twice their price, the hexes, the deadline), never on a board. Why it can't be taken now ('' when
   * it can), by the board's own rules: the port, three runs, a crate, 50 of the goods, a hold in reach with room.
   */
  const storyReq = (spec) => {
    const goods = game.items.getObjectByID(spec.item);
    const from = portHere()?.poi;
    const hexes = (from === undefined ? undefined : lanesNow()[from]?.[spec.to]) ?? M.FLOOR;
    const price = goods?.sellsFor?.currency === game.gp ? goods.sellsFor.quantity : 0;
    return { id: spec.id, item: spec.item, c: 'crate', n: 1, to: spec.to, hexes, ...M.payPer(price, hexes) };
  };
  const storyWhy = (spec) => {
    const c = data();
    const poi = portHere()?.poi;
    if (c === undefined || poi !== spec.from) return t('MOD_VOY_CARGO_LOAD_AT', { port: portName(spec.from) });
    if (c.runs.some((r) => r.id === spec.id)) return '';
    if (c.runs.length >= M.MAX_RUNS) return t('MOD_VOY_CARGO_MAX_RUNS', { n: `${M.MAX_RUNS}` });
    const req = storyReq(spec);
    return loadInfo(M.takeRun(req, poi, 0), poi).why ?? '';
  };
  /** Takes the storyline's run and loads its crate: true when taken. */
  const takeStory = (spec) => {
    const c = data();
    const poi = portHere()?.poi;
    if (c === undefined || poi !== spec.from || c.runs.some((r) => r.id === spec.id)) return false;
    const why = storyWhy(spec);
    if (why !== '') { notify(why); return false; }
    const req = storyReq(spec);
    const run = M.takeRun(req, poi, dueFrom(req, Date.now(), poi));
    const info = loadInfo(run, poi);
    if (info.why !== undefined || info.k <= 0) { notify(info.why ?? t('MOD_VOY_CARGO_HOLD_FULL')); return false; }
    const k = pack(run, info);
    c.runs.push(run);
    changed();
    usedPort(poi, 'load');
    notify(t('MOD_VOY_CARGO_LOADED', { n: `${k}`, what: containerWord(run.c, k), port: portName(run.to) }), 'success');
    log(`cargo ${run.id}: story run taken, loaded ${k}`);
    return true;
  };
  /** Whether a run of this id is held (taken, not yet finished). */
  const hasRun = (id) => data()?.runs.some((r) => r.id === id) === true;
  /** Loads more of a run you hold (its later loads), at the port that posted it. */
  const loadMore = (runId) => {
    const c = data();
    const run = c?.runs.find((r) => r.id === runId);
    const poi = portHere()?.poi;
    if (run === undefined || poi === undefined) return false;
    const info = loadInfo(run, poi);
    if (info.why !== undefined || info.k <= 0) { notify(info.why ?? t('MOD_VOY_CARGO_HOLD_FULL')); return false; }
    const k = pack(run, info);
    changed();
    usedPort(poi, 'load');
    notify(t('MOD_VOY_CARGO_LOADED', { n: `${k}`, what: containerWord(run.c, k), port: portName(run.to) }), 'success');
    return true;
  };
  /** Hands over every sack or crate of a run in the holds you reach, at the port that wants it. */
  const deliver = (runId) => {
    const c = data();
    const run = c?.runs.find((r) => r.id === runId);
    if (run === undefined || portHere()?.poi !== run.to) return false;
    let k = 0;
    let gp = 0;
    let xp = 0;
    const now = Date.now();
    const late = M.isLate(run, now);
    for (const kind of reachable()) {
      const d = M.deliver(holdOf(kind), run, now);
      if (d.k <= 0) continue;
      setHold(kind, d.hold);
      k += d.k; gp += d.gp; xp += d.xp;
    }
    if (k <= 0) return false;
    run.done += k;
    // The good steps back on the boards for a while (cargo-model RECENT).
    c.sent = M.noteSent(c.sent, run.item, M.seasonOf(Date.now()));
    // The gear's cargo pay (gear.mjs) goes on the GP, not the XP.
    try { gp = state.gear?.payOf?.(gp) ?? gp; } catch {}
    // A blockade on the sea of either port (round 6): the run pays more while it holds.
    try { gp = state.happenings?.cargoPay?.(run, gp) ?? gp; } catch {}
    game.gp.add(gp);
    // Delivered on the Abyss, the run pays abyssal Voyage XP (the skill tree's points) at the job scale.
    let paid = { xp, abyssal: false };
    const xpWas = skill()?.xp ?? 0;
    const axWas = skill()?.abyssalXP ?? 0;
    if (xp > 0) try { paid = skill().payXP(xp, state.abyss?.here?.() === 'abyss' ? 'abyss' : undefined); } catch (e) { log('cargo XP failed', e); }
    // On the receipt of the voyage that ended here: the XP really gained, abyssal XP apart.
    try { state.clock?.paid?.(gp, Math.max(0, (skill()?.xp ?? 0) - xpWas), Math.max(0, (skill()?.abyssalXP ?? 0) - axWas)); } catch {}
    const runDone = M.finished(run);
    if (runDone) c.runs = c.runs.filter((r) => r !== run);
    // Now and then the port's sea chart comes with the pay.
    try { state.charts?.rollDelivery?.(run.to); } catch (e) { log('delivery chart failed', e); }
    // And a wrecked sea's port now and then a treasure map (round 6, src/treasure.mjs).
    try { state.treasure?.rollWreck?.(run.to); } catch (e) { log('delivery map failed', e); }
    changed();
    usedPort(run.to, 'deliver');
    if (runDone) { try { state.story?.note?.({ k: 'cargo', id: run.id }); } catch (e) { log('story cargo failed', e); } }
    const key = late ? 'MOD_VOY_CARGO_DELIVERED_LATE' : M.finished(run) ? 'MOD_VOY_CARGO_DELIVERED_DONE' : 'MOD_VOY_CARGO_DELIVERED';
    const abyssLate = late && state.abyss?.here?.() === 'abyss' && skill()?.hasAbyssalLevels === true;
    const abyssKey = { MOD_VOY_CARGO_DELIVERED_LATE: 'MOD_VOY_CARGO_DELIVERED_LATE_ABYSS', MOD_VOY_CARGO_DELIVERED_DONE: 'MOD_VOY_CARGO_DELIVERED_DONE_ABYSS', MOD_VOY_CARGO_DELIVERED: 'MOD_VOY_CARGO_DELIVERED_ABYSS' };
    notify(t(paid.abyssal || abyssLate ? abyssKey[key] : key, { n: `${k}`, what: containerWord(run.c, k), gp: shortNumber(gp), xp: shortNumber(paid.xp) }), late ? 'info' : 'success');
    log(`cargo ${run.id}: delivered ${k} for ${gp} GP, ${paid.xp} ${paid.abyssal ? 'abyssal ' : ''}XP${late ? ' (late)' : ''}`);
    return true;
  };
  /** What dropping a run fetches, and why it can't be dropped here: { gp, k, why }. */
  const dropInfo = (run) => {
    const near = packedIn(run, reachable());
    const all = packedIn(run, allKinds());
    const why = all > near ? t('MOD_VOY_CARGO_DROP_AWAY') : undefined;
    return { k: near, gp: near * M.salePer(run), why };
  };
  /** Gives a run up at a harbour board: its packed cargo sells for a share of the pay (cargo-model salePer), the rest is forgotten. */
  const drop = (runId) => {
    const c = data();
    const run = c?.runs.find((r) => r.id === runId);
    if (run === undefined || portHere() === undefined) return false;
    const info = dropInfo(run);
    if (info.why !== undefined) { notify(info.why); return false; }
    let gp = 0;
    for (const kind of reachable()) {
      const s = M.sellOff(holdOf(kind), run);
      if (s.k > 0) { setHold(kind, s.hold); gp += s.gp; }
    }
    if (gp > 0) game.gp.add(gp);
    c.runs = c.runs.filter((r) => r !== run);
    changed();
    notify(t('MOD_VOY_CARGO_DROPPED', { gp: shortNumber(gp) }), 'info');
    log(`cargo ${run.id}: dropped for ${gp} GP`);
    return true;
  };

  // ---- drawing -------------------------------------------------------------------------------------------------
  const WORDS = { sack: ['MOD_VOY_CARGO_SACK', 'MOD_VOY_CARGO_SACKS'], crate: ['MOD_VOY_CARGO_CRATE', 'MOD_VOY_CARGO_CRATES'] };
  const containerWord = (c, n) => t(WORDS[c][n === 1 ? 0 : 1]);
  const PART_LOAD = { space: 'MOD_VOY_CARGO_LOADS_SPACE', empties: 'MOD_VOY_CARGO_LOADS_EMPTIES', goods: 'MOD_VOY_CARGO_LOADS_GOODS' };
  /** A load short of the rest, and what stops the rest: "2 crates fit in the hold now. ...". */
  const partLoad = (info, c) => t(PART_LOAD[info.limit], { k: `${info.k}`, what: containerWord(c, info.k) });
  const art = (c, item, cls = 'voyage-cargo-art') => `<span class="${cls}"><img class="voyage-cargo-box" src="${ctx.getResourceUrl(CONTAINER_ART[c])}" alt="">` +
    (item !== undefined ? `<img class="voyage-cargo-goods" src="${item.media}" alt="">` : '') + '</span>';
  /** "Ash × 100, in 2 sacks". */
  const whatLine = (q, item) => `<b>${esc(item?.name ?? q.item)}</b> <span class="text-muted">× ${qty(q.n * M.PER_CONTAINER)}${esc(getLangString('MOD_VOY_GATE_LIST_SEP'))}${esc(t('MOD_VOY_CARGO_IN', { n: `${q.n}`, what: containerWord(q.c, q.n) }))}</span>`;
  /** A request's pay, or what a run still pays (its sacks or crates not yet delivered). */
  /** A small icon before a name or a value in a line of text (icon, then name). */
  const icon = (src) => (src ? `<img class="voyage-skill-name-icon" src="${src}" alt="">` : '');
  /** A request's pay, or what a run still pays (its sacks or crates not yet delivered): each value after its icon, in
   * green as a reward (the user, 18 Oct 2026: "icons, coloring"). */
  // A run's pay is what its sacks or crates still to deliver bring, said as "for N left", the same basis as the Errands
  // block's (the UI/UX review, 7 Dec 2026); a late run has no XP line.
  const payBlock = (q) => {
    const left = q.n - (q.done ?? 0);
    const job = jobXP(left * q.xp, q.to);
    const run = q.done !== undefined;
    const basis = run ? (q.n > 1 ? t('MOD_VOY_CARGO_FOR_LEFT', { k: `${left}`, what: containerWord(q.c, left) }) : '')
      : q.n > 1 ? t('MOD_VOY_CARGO_PER', { what: containerWord(q.c, 1) }) : '';
    return `<div class="voyage-cargo-pay"><div>${icon(game.gp.media)}${t('MOD_VOY_ENC_GP', { gp: `<b class="text-success">${shortNumber(left * q.gp)}</b>` })}</div>` +
      (q.xp > 0 ? `<div>${icon(skill()?.media)}<b class="text-success">${shortNumber(job.xp)}</b> <span data-no-skill-names>${esc(t(job.abyssal ? 'MOD_VOY_CARGO_AXP' : 'MOD_VOY_CARGO_XP'))}</span></div>` : '') +
      (basis !== '' ? `<div class="text-muted">${esc(basis)}</div>` : '') + '</div>';
  };
  const button = (cls, label, attrs, why) => (why === undefined
    ? `<button type="button" class="btn ${cls}" ${attrs}>${esc(label)}</button>`
    // The reason is on the row's left already (with the goods' icon), so the greyed button keeps it as its tooltip
    // only (the user, 29 Oct 2026). aria-disabled, not disabled: a disabled button gets no pointer events, no tooltip.
    : `<button type="button" class="btn btn-outline-secondary disabled" aria-disabled="true" title="${esc(why)}">${esc(label)}</button>`);
  const row = (artHtml, mid, pay, act, cls = '') => `<div class="voyage-cargo-row ${cls}">${artHtml}<div class="voyage-cargo-mid">${mid}</div>${pay}<div class="voyage-cargo-act">${act}</div></div>`;

  /** Pending "drop?" confirmation: the run id whose Drop was pressed once. */
  let dropAsk;
  const runRow = (run, poi) => {
    const item = game.items.getObjectByID(run.item);
    const aboard = packedIn(run, allKinds());
    const near = packedIn(run, reachable());
    const lines = [`<div>${whatLine(run, item)}</div>`];
    const acts = [];
    let cls = '';
    if (run.to === poi && near > 0) {
      cls = 'voyage-cargo-here';
      lines.push(`<div>${esc(t('MOD_VOY_CARGO_FOR_HERE', { port: portName(run.from) }))}</div>`);
      acts.push(button('btn-outline-success', t('MOD_VOY_CARGO_DELIVER'), `data-cargo="deliver" data-run="${esc(run.id)}"`));
    } else {
      lines.push(`<div>${t(crosses(run.from, run.to) ? 'MOD_VOY_CARGO_TO_CROSS' : 'MOD_VOY_CARGO_TO', { port: `<b>${esc(portName(run.to))}</b>`, hexes: `${run.hexes}` })}</div>`);
      lines.push(hullWarning(run.from, run.to));
      if (run.to === poi && aboard > 0) lines.push(`<div class="text-warning">${esc(t('MOD_VOY_CARGO_BRING_HOLD'))}</div>`);
      if (run.packed < run.n && run.from === poi) {
        const info = loadInfo(run, poi);
        if (info.limit !== undefined) lines.push(`<div class="text-info">${esc(partLoad(info, run.c))}</div>`);
        if (info.why !== undefined) lines.push(`<div class="text-warning">${info.whyHtml}</div>`);
        acts.push(button('btn-outline-success', info.k > 0 ? t('MOD_VOY_CARGO_LOAD_N', { k: `${info.k}` }) : t('MOD_VOY_CARGO_LOAD'), `data-cargo="more" data-run="${esc(run.id)}"`, info.k > 0 ? undefined : info.why));
      }
    }
    lines.push(dueLine(run));
    lines.push(`<div class="text-muted">${esc(progress(run, aboard, run.from === poi))}</div>`);
    const d = dropInfo(run);
    if (dropAsk === run.id) {
      // The question sits right above Keep it / Drop it, not above the reward lines (.308, scan B-70).
      acts.push(`<div class="text-warning voyage-cargo-ask">${esc(d.why ?? t(d.k > 0 ? 'MOD_VOY_CARGO_DROP_SURE_SELL' : 'MOD_VOY_CARGO_DROP_SURE', { k: `${d.k}`, what: containerWord(run.c, d.k), gp: shortNumber(d.gp) }))}</div>`);
      // A pair: Keep it first, Drop it last (build .209).
      acts.push(button('btn-outline-info', t('MOD_VOY_CARGO_DROP_NO'), 'data-cargo="drop-no"'));
      if (d.why === undefined) acts.push(button('btn-danger', t('MOD_VOY_CARGO_DROP_YES'), `data-cargo="drop-yes" data-run="${esc(run.id)}"`));
    } else {
      acts.push(button('btn-outline-danger', t('MOD_VOY_CARGO_DROP'), `data-cargo="drop" data-run="${esc(run.id)}"`));
    }
    // Late, what is left pays the goods once (cargo-model latePer), no XP.
    return row(art(run.c, item), lines.join(''), payBlock(M.isLate(run, Date.now()) ? { ...run, gp: M.latePer(run), xp: 0 } : run), acts.join(''), cls);
  };
  /** "2 of 10 delivered · 4 in the hold"; `atFrom`: you stand where the next load is, so that goes unsaid. */
  const progress = (run, aboard, atFrom = false) => {
    const parts = [];
    if (run.n > 1 || run.done > 0) parts.push(t('MOD_VOY_CARGO_DONE_OF', { done: `${run.done}`, n: `${run.n}` }));
    parts.push(aboard > 0 ? t('MOD_VOY_CARGO_ABOARD', { k: `${aboard}`, what: containerWord(run.c, aboard) }) : run.packed < run.n && !atFrom ? t('MOD_VOY_CARGO_TO_LOAD', { port: portName(run.from) }) : '');
    return parts.filter(Boolean).join(' ·\u00a0');
  };
  const requestRow = (req, poi, full) => {
    const item = game.items.getObjectByID(req.item);
    const run = M.takeRun(req, poi);
    const info = loadInfo(run, poi);
    const why = full ? t('MOD_VOY_CARGO_MAX_RUNS', { n: `${M.MAX_RUNS}` }) : info.why;
    const lines = [`<div>${whatLine(req, item)}</div>`, `<div>${t(crosses(poi, req.to) ? 'MOD_VOY_CARGO_TO_CROSS' : 'MOD_VOY_CARGO_TO', { port: `<b>${esc(portName(req.to))}</b>`, hexes: `${req.hexes}` })}</div>`, hullWarning(poi, req.to)];
    const due = dueFrom(req, 0, poi);
    if (due > 0) lines.push(`<div class="voyage-clock-chips">${dueChip('MOD_VOY_CARGO_DUE_CHIP', { time: state.clock?.duration?.(due) ?? '' }, 'voyage-chip-warn')}</div>`);
    if (why === undefined && info.limit !== undefined) lines.push(`<div class="text-info">${esc(partLoad(info, req.c))}</div>`);
    if (why !== undefined) lines.push(`<div class="text-warning">${full ? esc(why) : info.whyHtml}</div>`);
    const label = why === undefined && info.k < req.n ? t('MOD_VOY_CARGO_LOAD_N', { k: `${info.k}` }) : t('MOD_VOY_CARGO_LOAD');
    return row(art(req.c, item), lines.join(''), payBlock(req), button('btn-outline-success', label, `data-cargo="take" data-req="${esc(req.id)}"`, why));
  };

  /** The Cargo tab's hold bar: what every Take and Load reads, so it stands with the tabs above the list. */
  const holdBarHtml = (poi) => {
    const c = data();
    if (c === undefined) return '';
    const kinds = reachable();
    const free = kinds.reduce((n, k) => n + freeOf(k), 0);
    const slots = kinds.reduce((n, k) => n + slotsOf(k), 0);
    const holdText = kinds.length === 0 ? `<span class="text-warning">${esc(noHoldWhy(poi))}</span>`
      : `<span><b>${esc(t('MOD_VOY_CARGO_HOLD_LABEL', { hull: kinds.map((k) => state.hold.hullName(k)).join(' + ') }))}</b>${/：$/.test(t('MOD_VOY_CARGO_HOLD_LABEL', { hull: '' })) ? '' : ' '}${esc(t('MOD_VOY_CARGO_FREE', { free: `${free}`, slots: `${slots}` }))}</span>`;
    const empties = `<span>${esc(t('MOD_VOY_CARGO_EMPTIES'))} <img class="voyage-cargo-mini" src="${ctx.getResourceUrl(CONTAINER_ART.sack)}" alt="${esc(t('MOD_VOY_CARGO_EMPTY_SACKS'))}" title="${esc(t('MOD_VOY_CARGO_EMPTY_SACKS'))}"><b>${shortNumber(bankQty(containerItem('sack')))}</b>` +
      ` <img class="voyage-cargo-mini" src="${ctx.getResourceUrl(CONTAINER_ART.crate)}" alt="${esc(t('MOD_VOY_CARGO_EMPTY_CRATES'))}" title="${esc(t('MOD_VOY_CARGO_EMPTY_CRATES'))}"><b>${shortNumber(bankQty(containerItem('crate')))}</b></span>`;
    return `<div class="voyage-cargo-bar">${holdText}${empties}${posts(poi) ? `<span class="text-muted">${esc(t('MOD_VOY_CARGO_NEXT', { when: untilNext() }))}</span>` : ''}</div>`;
  };
  /** The board's Cargo page for the port `poi` (its hold bar is holdBarHtml, above the list). */
  const boardHtml = (poi) => {
    const c = data();
    if (c === undefined) return `<div class="text-warning">${esc(t('MOD_VOY_PAGE_NO_SHIP'))}</div>`;
    const open = posts(poi);
    let html = '';
    // Each rule once, under its list's head, only when a row needs it (the UI/UX review, 7 Dec 2026).
    const rule = (key) => `<div class="voyage-cargo-rule text-muted">${esc(t(key))}</div>`;
    const anyLate = c.runs.some((r) => r.due > 0 && M.isLate(r, Date.now()));
    if (c.runs.length > 0) html += `<div class="voyage-cargo-head">${esc(t('MOD_VOY_CARGO_YOUR_RUNS', { n: `${c.runs.length}`, max: `${M.MAX_RUNS}` }))}</div>` + (anyLate ? rule('MOD_VOY_CARGO_LATE_RULE') : '') + c.runs.map((r) => runRow(r, poi)).join('');
    const timed = open && !M.NO_CARGO.includes(poi) && board(poi).some((q) => dueFrom(q, 0, poi) > 0);
    // An empty board says one thing (the UI/UX scan, 15 Dec 2026): no list head over nothing, no Load rule with nothing to load.
    const listed = open && !M.NO_CARGO.includes(poi) && Object.keys(lanesNow()[poi] ?? {}).length > 0 && board(poi).length > 0;
    if (listed || c.runs.length > 0) html += `<div class="voyage-cargo-head">${esc(t('MOD_VOY_CARGO_WANTED'))}</div>` + (timed ? rule('MOD_VOY_CARGO_STORM_RULE') : '');
    if (M.NO_CARGO.includes(poi)) html += `<div class="voyage-cargo-empty">${esc(t('MOD_VOY_CARGO_FAKE'))}</div>`;
    else if (Object.keys(lanesNow()[poi] ?? {}).length === 0) html += `<div class="voyage-cargo-empty">${esc(t('MOD_VOY_CARGO_NO_LANE'))}</div>`;
    else if (!open) {
      const near = (regionsNow()[poi] ?? []).map((n) => dungeonOf(n)?.name).filter(Boolean);
      // Names in bold, three at most, the rest a count (.308, scan B-40).
      const named = near.slice(0, 3).map((n) => `<b>${esc(n)}</b>`).join(getLangString('MOD_VOY_GATE_LIST_SEP')) + (near.length > 3 ? esc(t('MOD_VOY_CARGO_CLOSED_MORE', { n: `${near.length - 3}` })) : '');
      html += `<div class="voyage-cargo-empty">${near.length > 0 ? esc(t('MOD_VOY_CARGO_CLOSED', { dungeons: '\u0001' })).replace('\u0001', named) : esc(t('MOD_VOY_CARGO_CLOSED_NONE'))}</div>`;
    } else if (!hasPartner(poi) && board(poi).length === 0) html += `<div class="voyage-cargo-empty">${esc(t('MOD_VOY_CARGO_NO_PARTNER'))}</div>`;
    else {
      const reqs = board(poi);
      html += reqs.length === 0 ? `<div class="voyage-cargo-empty">${esc(t('MOD_VOY_CARGO_NONE_LEFT', { when: untilNext() }))}</div>`
        : reqs.map((q) => requestRow(q, poi, c.runs.length >= M.MAX_RUNS)).join('');
    }
    return listed ? `${html}<div class="voyage-cargo-foot text-muted">${esc(t('MOD_VOY_CARGO_FOOT'))}</div>` : html;
  };

  let openPoi;
  // The board's tabs (phase 4): Cargo, Notices (Voyage tasks, src/tasks.mjs), Sea charts (src/charts.mjs). The row
  // shows once a second tab exists; the tab picked stays while the board is open.
  const TABS = [
    { id: 'cargo', key: 'MOD_VOY_BOARD_TAB_CARGO', html: (poi) => boardHtml(poi), bar: (poi) => holdBarHtml(poi), art: () => ctx.getResourceUrl(CONTAINER_ART.crate) },
    { id: 'notices', key: 'MOD_VOY_BOARD_TAB_NOTICES', html: (poi) => state.tasks?.html(poi), on: () => state.tasks !== undefined, art: () => ctx.getResourceUrl('assets/rumour_sailor.webp') },
    { id: 'charts', key: 'MOD_VOY_BOARD_TAB_CHARTS', html: (poi) => state.charts?.html(poi), on: () => state.charts !== undefined, art: () => ctx.getResourceUrl('assets/sea_chart.webp') },
    // Port Slayer contracts (4.35, src/contracts.mjs): while Slayer is unlocked and the combat gate is on.
    { id: 'slayer', key: 'MOD_VOY_BOARD_TAB_SLAYER', html: (poi) => state.contracts?.html(poi), on: () => state.contracts?.shown?.() === true, art: () => game.slayer?.media },
  ];
  let tab = 'cargo';
  // The tabs and the Cargo hold bar stand above the list, out of its scrolling, so they never scroll away; the list
  // is the board's one scroll area (the UI/UX review, 7 Dec 2026).
  const headHtml = (poi) => {
    const tabs = TABS.filter((x) => x.on === undefined || x.on());
    if (!tabs.some((x) => x.id === tab)) tab = 'cargo';
    const row = tabs.length < 2 ? '' : `<div class="voyage-board-tabs" role="tablist">${tabs.map((x) =>
      `<button type="button" role="tab" aria-selected="${x.id === tab}" class="btn btn-sm ${x.id === tab ? 'btn-info' : 'btn-outline-info'}" data-board-tab="${x.id}">${esc(t(x.key))}</button>`).join('')}</div>`;
    let bar = '';
    try { bar = tabs.find((x) => x.id === tab).bar?.(poi) ?? ''; } catch (e) { log(`board bar ${tab} failed`, e); }
    return row + bar;
  };
  const bodyHtml = (poi) => {
    const tabs = TABS.filter((x) => x.on === undefined || x.on());
    if (!tabs.some((x) => x.id === tab)) tab = 'cargo';
    try {
      const x = tabs.find((y) => y.id === tab);
      const html = x.html(poi) ?? '';
      // A tab with nothing to list shows its picture over the reason, so the fixed-size board doesn't look blank (the
      // user, 15 Dec 2026).
      let src = '';
      try { src = x.art?.() ?? ''; } catch {}
      return src === '' || /voyage-cargo-row|voyage-errand/.test(html) ? html : html.replace('<div class="voyage-cargo-empty">', `<div class="voyage-cargo-empty voyage-board-empty"><img class="voyage-board-empty-art" src="${esc(src)}" alt="">`);
    } catch (e) { log(`board tab ${tab} failed`, e); return ''; }
  };
  /** Draws the board again; `top`: a real change of tab, so the list starts at its top (a Take or a Load keeps it). */
  const redraw = (top = false) => {
    if (openPoi === undefined) return;
    const box = document.querySelector('.voyage-board-popup .voyage-cargo');
    const head = document.querySelector('.voyage-board-popup .voyage-board-head');
    if (box === null) { openPoi = undefined; return; }
    if (head !== null) {
      // The head is taller on Cargo (the hold bar): the list gives up what the head gains, so the popup keeps its size
      // and the tabs stay put on a switch.
      if (box.dataset.headBase === undefined) box.dataset.headBase = `${head.offsetHeight}`;
      head.innerHTML = headHtml(openPoi);
      box.style.setProperty('--voyage-board-trim', `${head.offsetHeight - Number(box.dataset.headBase)}px`);
    }
    box.innerHTML = bodyHtml(openPoi);
    if (top) box.scrollTop = 0;
    try { state.popupDidRender?.(box.closest('.swal2-popup')); } catch {}
    try { state.tips?.apply(box.closest('.swal2-popup') ?? box); } catch {}
  };
  const onBoardClick = (e) => {
    const el = e.target instanceof Element ? e.target.closest('[data-board-tab], [data-task], [data-chart], [data-contract]') : null;
    if (el !== null && !el.disabled) {
      let top = false;
      if (el.dataset.boardTab !== undefined) { top = el.dataset.boardTab !== tab; tab = el.dataset.boardTab; dropAsk = undefined; state.tasks?.resetAsk?.(); state.contracts?.resetAsk?.(); }
      else if (el.dataset.task !== undefined) state.tasks?.onClick(el, openPoi);
      else if (el.dataset.contract !== undefined) state.contracts?.onClick(el, openPoi);
      else state.charts?.onClick(el, openPoi);
      // The plan is on the Voyage page, behind the board.
      if (el.dataset.task === 'plan') { close(); return; }
      redraw(top);
      return;
    }
    const b = e.target instanceof Element ? e.target.closest('[data-cargo]') : null;
    if (b === null || b.disabled) return;
    const what = b.dataset.cargo;
    const id = b.dataset.run;
    if (what === 'take') take(b.dataset.req);
    else if (what === 'more') loadMore(id);
    else if (what === 'deliver') deliver(id);
    else if (what === 'drop') dropAsk = id;
    else if (what === 'drop-no') dropAsk = undefined;
    else if (what === 'drop-yes') { dropAsk = undefined; drop(id); }
    redraw();
  };
  /** Opens the harbour board of the port you stand at. */
  const open = (startTab = 'cargo') => {
    const port = portHere();
    if (port === undefined || data() === undefined) return false;
    openPoi = port.poi;
    dropAsk = undefined;
    tab = typeof startTab === 'string' ? startTab : 'cargo';
    try { state.tasks?.resetAsk?.(); state.contracts?.resetAsk?.(); } catch {}
    // The guide page the first time a board is opened (journal.learn is quiet when it is known already).
    try { state.journal?.learn('cargo'); state.journal?.learn('board', true); } catch {}
    try {
      SwalLocale.fire({
        didRender: state.popupDidRender,
        title: `<span class="voyage-title-name">${esc(portName(port.poi))}</span>`, // one line when it fits (skill-names.mjs)
        html: `<div class="voyage-cargo-sub text-muted">${esc(t('MOD_VOY_CARGO_BOARD'))}</div><div class="voyage-board-head text-left">${headHtml(port.poi)}</div><div class="voyage-cargo text-left">${bodyHtml(port.poi)}</div>`,
        width: '48em',
        showConfirmButton: false,
        showCloseButton: true,
        customClass: typeof createSwalCustomClass === 'function' ? createSwalCustomClass(SWAL_CLASS) : SWAL_CLASS,
        didOpen: (popup) => {
          popup.querySelector('.voyage-cargo')?.addEventListener('click', onBoardClick);
          popup.querySelector('.voyage-board-head')?.addEventListener('click', onBoardClick);
          try { state.tips?.apply(popup); } catch {}
        },
        willClose: () => { openPoi = undefined; },
      });
    } catch (e) { log('harbour board failed', e); return false; }
    return true;
  };

  // ---- the Errands block on the Voyage page (phase 4 canvas) ---------------------------------------------------
  const planTo = (poi) => {
    const p = portRec.get(poi);
    if (p === undefined) return;
    // A port on the other map is planned through the portal (planner.mjs).
    const name = portName(poi);
    const target = { name, media: ctx.getResourceUrl(CONTAINER_ART.crate), hexes: [coordOf(p)] };
    if (state.planner?.planTo?.(target)) return;
    const hex = gameHex(p);
    try { state.openPage(game.pages.getObjectByID('melvorAoD:Cartography')); } catch {}
    if (hex !== undefined) setTimeout(() => { try { state.ship.centreOn(hex); } catch (e) { log('map centre failed', e); } }, 100);
  };
  const errandsHtml = () => {
    const c = data();
    if (c === undefined) return '';
    const here = portHere()?.poi;
    const planLabel = state.planner?.open?.() ? t('MOD_VOY_CARGO_PLAN') : t('MOD_VOY_CARGO_SHOW');
    const rows = c.runs.map((run) => {
      const item = game.items.getObjectByID(run.item);
      const aboard = packedIn(run, allKinds());
      const toLoad = aboard === 0 && run.packed < run.n;
      const goTo = toLoad ? run.from : run.to;
      let line;
      let act;
      let pay = '';
      // Green only when it can be done here: loading, or a crate aboard a hold this quay can reach (the UI/UX review).
      const canHere = here === goTo && (toLoad || packedIn(run, reachable()) > 0);
      if (here === goTo) {
        line = canHere ? `<div class="text-success">${esc(t(toLoad ? 'MOD_VOY_CARGO_HERE_LOAD' : 'MOD_VOY_CARGO_HERE_DELIVER'))}</div>`
          : `<div class="text-muted">${esc(t('MOD_VOY_CARGO_BRING_HOLD'))}</div>`;
        act = `<button type="button" class="btn btn-sm btn-outline-info" data-cargo-page="board">${esc(t('MOD_VOY_CARGO_QUAY'))}</button>`;
      } else {
        // What the run still pays, on the board's basis: every sack or crate not yet delivered, "for N left".
        const left = run.n - run.done;
        const late = M.isLate(run, Date.now());
        const pays = late ? t('MOD_VOY_CARGO_PAYS_LEFT_LATE', { gp: shortNumber(left * M.latePer(run)), k: `${left}`, what: containerWord(run.c, left) })
          : t(jobXP(left * run.xp, run.to).abyssal ? 'MOD_VOY_CARGO_PAYS_LEFT_ABYSS' : 'MOD_VOY_CARGO_PAYS_LEFT', { gp: shortNumber(left * run.gp), xp: shortNumber(jobXP(left * run.xp, run.to).xp), k: `${left}`, what: containerWord(run.c, left) });
        // The pay as the game's icons and numbers at the row's right, its sentence the tooltip (the UI/UX scan, 15 Dec 2026).
        pay = `<span class="voyage-errand-pay" title="${esc(pays.replace(/<\/?b>/g, ''))}">${icon(game.gp.media)}<b class="text-success">${shortNumber(left * (late ? M.latePer(run) : run.gp))}</b>`
          + (late || !(run.xp > 0) ? '' : ` ${icon(skill()?.media)}<b class="text-success">${shortNumber(jobXP(left * run.xp, run.to).xp)}</b>`) + '</span>';
        line = `<div class="text-muted">${toLoad ? esc(t('MOD_VOY_CARGO_TO_LOAD', { port: portName(run.from) })) : t(crosses(run.from, run.to) ? 'MOD_VOY_CARGO_HEXES_CROSS' : 'MOD_VOY_CARGO_HEXES', { hexes: `${run.hexes}` })}</div>`;
        act = `<button type="button" class="btn btn-sm btn-outline-info" data-cargo-page="plan" data-poi="${esc(goTo)}">${esc(planLabel)}</button>`;
      }
      const prog = progress(run, aboard, toLoad);
      // Progress as a bar of one segment per sack or crate: delivered filled, aboard hatched (its words the tooltip).
      const bar = run.n > 1 && run.n <= 40
        ? `<div class="voyage-errand-bar" role="img" title="${esc(prog)}" aria-label="${esc(prog)}">${Array.from({ length: run.n }, (_, i) => `<i${i < run.done ? ' class="on"' : i < run.done + aboard ? ' class="aboard"' : ''}></i>`).join('')}</div>`
        : `<div class="text-muted">${esc(prog)}</div>`;
      return `<div class="voyage-errand">${art(run.c, item, 'voyage-cargo-art voyage-cargo-art-sm')}<div class="voyage-cargo-mid">` +
        `<div class="voyage-errand-top"><span>${t('MOD_VOY_CARGO_ERRAND', { item: `<b>${esc(item?.name ?? run.item)}</b>`, n: qty(run.n * M.PER_CONTAINER), k: `${run.n}`, what: containerWord(run.c, run.n), port: `<b>${esc(tieCjk(portName(run.to)))}</b>` })}</span>${pay}</div>` +
        `${line}${toLoad ? '' : hullWarning(run.from, run.to)}${dueLine(run)}${bar}</div>${act}</div>`;
    });
    const task = state.tasks?.errandHtml?.() ?? '';
    if (task !== '') rows.unshift(task);
    if (rows.length === 0) rows.push(`<div class="text-muted">${esc(t('MOD_VOY_CARGO_NO_RUNS'))}</div>`);
    // Where new runs come from is in the Errands "?" (the Journal's harbour board guide), not a foot on every visit
    // (the user, 7 Dec 2026).
    return rows.join('');
  };
  const onPageClick = (e) => {
    const b = e.target instanceof Element ? e.target.closest('[data-cargo-page]') : null;
    if (b === null) return;
    if (b.dataset.cargoPage === 'board') open();
    else planTo(b.dataset.poi);
  };

  /** The Here panel's harbour line: at a port, its board's button and what waits here. */
  const panelLine = () => {
    const port = portHere();
    if (port === undefined || data() === undefined) return '';
    const c = data();
    const due = c.runs.filter((r) => r.to === port.poi && packedIn(r, allKinds()) > 0).length;
    const task = state.tasks?.has?.() === true ? state.tasks.errandWords?.() ?? '' : '';
    const note = due > 0 ? `<span class="text-success">${esc(t(due === 1 ? 'MOD_VOY_CARGO_PANEL_DUE_ONE' : 'MOD_VOY_CARGO_PANEL_DUE', { n: `${due}` }))}</span>`
      : task !== '' ? `<span class="text-info">${esc(t('MOD_VOY_CARGO_PANEL_TASK', { what: task }))}</span>` // the notice you took, on the line (.309, scan B-29)
      : `<span class="text-muted">${esc(c.runs.length > 1 ? t('MOD_VOY_CARGO_PANEL_RUNS', { n: `${c.runs.length}` })
        : t(c.runs.length === 1 ? 'MOD_VOY_CARGO_PANEL_RUN' : !posts(port.poi) ? 'MOD_VOY_CARGO_PANEL_SHUT' : hasPartner(port.poi) || (c.boards[port.poi]?.reqs.length ?? 0) > 0 ? 'MOD_VOY_CARGO_PANEL_IDLE' : 'MOD_VOY_CARGO_PANEL_ALONE'))}</span>`;
    // A row like Crew, Show and Stock up (the user, 29 Oct 2026): the text left, the button right at their width, and
    // full width with them when the panel stacks its row buttons. The note keeps to one line and, when it is longer
    // than the room, runs from end to end and back (here-panel.mjs runLines); no tooltip (the user, 29 Oct 2026).
    return `<div class="voyage-here-ship voyage-harbour-row voyage-run-row"><span><span class="voyage-here-label">${esc(t('MOD_VOY_CARGO_PANEL_LABEL'))}</span> ` +
      `<span class="voyage-run"><span class="voyage-run-text">${note}</span></span></span>` +
      `<button type="button" class="btn btn-sm btn-outline-info voyage-row-btn voyage-harbour-link">${esc(t('MOD_VOY_CARGO_QUAY'))}</button></div>`;
  };
  /** The strip's Port pill (build .419): the port in reach and how many runs end there, or undefined away from one. */
  const pill = () => {
    const port = portHere();
    const c = data();
    if (port === undefined || c === undefined) return undefined;
    return { name: portName(port.poi), due: c.runs.filter((r) => r.to === port.poi && packedIn(r, allKinds()) > 0).length };
  };
  /** Packed cargo in a hold entry, for the Hold block's sealed tiles: { run, port } or undefined. */
  const sealOf = (entry) => {
    if (!M.isCargo(entry)) return undefined;
    const run = data()?.runs.find((r) => r.id === entry.cargo);
    return { c: entry.c, port: run === undefined ? undefined : portName(run.to) };
  };

  ctx.onCharacterLoaded(() => {
    cleanedFor = undefined;
    try { game.combat.on('dungeonCompleted', (e) => { try { restock(e?.dungeon ?? e); } catch (err) { log('cargo restock failed', err); } }); } catch (e) { log('dungeon hook failed', e); }
  });

  /** For voyageDev.boardShares: `seasons` seasons of all open boards from today's goods, unsaved; each good's share. */
  const shares = (seasons) => {
    const goods = candidates();
    const open = [...portRec.keys()].filter(posts);
    const s0 = M.seasonOf(Date.now()) + 1000;
    const count = {};
    let all = 0;
    for (let s = s0; s < s0 + seasons; s++) {
      // Goods delivered lately count as they would today.
      const recent = M.recentGoods(data()?.sent, M.seasonOf(Date.now()));
      for (const reqs of Object.values(M.postSeason(open, s, goods, lanesKnown(), maxSlots(), seedOf(), { recent }))) for (const q of reqs) { count[q.item] = (count[q.item] ?? 0) + 1; all++; }
    }
    const rows = Object.entries(count).sort((a, b) => b[1] - a[1]).map(([id, n]) => ({ item: game.items.getObjectByID(id)?.name ?? id, n, share: `${Math.round((1000 * n) / all) / 10}%` }));
    try { console.table(rows); } catch {}
    return { ports: open.length, requests: all, goods: goods.length, top: rows.slice(0, 8) };
  };

  /** The ports found on the map, for the map's Places card: [{ poi, name, q, r, media, due }], due = runs to deliver there. */
  const ports = () => {
    const c = data();
    const out = [];
    for (const [poi, p] of portRec) {
      if (!knownPort(poi)) continue;
      // An Abyss harbour shows its place's art; the Crimson Village's quay has no point of interest: the crate stands for it.
      const poiMedia = gameHex(p)?.pointOfInterest?.media;
      const media = p.m === 'abyss' ? (poiMedia ?? ctx.getResourceUrl(CONTAINER_ART.crate)) : poiMedia;
      const due = c === undefined ? 0 : c.runs.filter((r) => r.to === poi && packedIn(r, allKinds()) > 0).length;
      out.push({ poi, name: portName(poi), ...coordOf(p), media, due });
    }
    return out;
  };
  /** Every port and harbour as a saved coordinate with its id ({ poi, q, r, m? }), for the Notices and the contracts. */
  const allPorts = () => [...portRec.values()].map((p) => ({ poi: p.poi, ...coordOf(p) }));
  /** The board is up (the Quay key closes it again). */
  const boardUp = () => { try { return openPoi !== undefined && Swal.isVisible(); } catch { return false; } };
  const close = () => { try { Swal.close(); } catch {} };
  const api = { max: M.MAX_RUNS, shares, open, isOpen: boardUp, portOpen: (poi) => isOpen(poi), storyWhy, takeStory, hasRun, close, ports, allPorts, knownPort, portHere, portName, untilNext, panelLine, pill, errandsHtml, onPageClick, sealOf, art, has: () => (data()?.runs.length ?? 0) > 0 || state.tasks?.has?.() === true, count: () => data()?.runs.length ?? 0, recount, redraw };
  state.cargo = api;
  return api;
}
