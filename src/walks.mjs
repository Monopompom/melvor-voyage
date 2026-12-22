// Folks walking alone on a travel order (phase 6d). The rules are in walk-model.mjs; this file reads the map for it,
// sends a Folk, walks it on the clock and puts it to work where it arrives.
//
// Only to a place you know: the hexes the Journal found a resource on. Only a Folk with you or within a hex of you,
// and only with the shop's Walking Orders. Setting off packs its food (by rank) and fuel (as yours) from the stores;
// the walk then runs on the clock, online and offline (the Voyage skill's passive tick), one hex at a time on foot
// without a mount. Worker Folks keeps the Folk as travel 'walking' (API 4): no work, no healing, no orders but
// Stop here until it arrives. Without that API nobody walks.

const SEA = ['water', 'shoal'];
/** The shop purchase that unlocks sending (data/package.json). */
export const PURCHASE_ID = 'voyage:Walking_Orders';
/** The Abyss's own (data/abyss_shop.json): sending a Folk that stands on the Abyss needs it too. */
export const ABYSS_PURCHASE_ID = 'voyage:Abyssal_Walking_Orders';
/** The places a dialog offers for one resource at most: the nearest found hexes. */
const PLACES_MAX = 12;
// Modal buttons as the rest of Voyage's: confirm green, cancel blue outline.
const SWAL_CLASS = { popup: 'voyage-ui', confirmButton: 'btn btn-success m-1', cancelButton: 'btn btn-outline-info m-1', validationMessage: 'text-warning' };
// Stop here loses the food packed for the rest of the road: red, as the row's button (build .386).
const SWAL_STOP = { ...SWAL_CLASS, confirmButton: 'btn btn-danger m-1' };

export function install(ctx, { state, W, S, C, helpLayout, log }) {
  const t = (key, vars) => (vars === undefined ? getLangString(key) : templateLangString(key, vars));
  const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // A walk keeps to one map (the world map or the Abyss): its road is read on that map's table, whichever is shown, and
  // a Folk of one map is never a hex away from a place on the other, whatever the numbers say. A Folk's place carries
  // its map only with a Worker Folks that keeps it (state.folksMapOk); with an older one every place is a world hex and
  // nobody walks on the Abyss.
  const mapOf = (h) => state.mOf?.(h);
  const hexDistance = (a, b) => (mapOf(a) !== mapOf(b) ? Infinity : (Math.abs(a.q - b.q) + Math.abs(a.r - b.r) + Math.abs(a.q + a.r - b.q - b.r)) / 2);
  const same = (a, b) => a != null && b != null && a.q === b.q && a.r === b.r && mapOf(a) === mapOf(b);
  /** Worker Folks keeps a place's map: Folks walk on the Abyss too. */
  const mapsOk = () => state.folksMapOk?.() === true;
  /** One map's terrain ('abyss', or undefined for the world map), wherever you are. */
  const tableOf = (m) => state.terrain?.for?.(m) ?? state.terrain;
  /** A hex of a walk's road as a place on its map: { q, r }, plus `m` on the Abyss. */
  const onWalk = (h, w) => W.placeOn(h, W.walkMap(w));
  /** Why nobody is sent from the Abyss (a Worker Folks that keeps no map there). */
  const abyssText = () => t('MOD_VOY_WALK_ABYSS', { home: state.abyss?.names?.().home ?? 'Melvor' });
  const now = () => state.gameNow?.() ?? state.clockNow?.() ?? Date.now();
  const offline = () => { try { return game._isInOnlineLoop === false; } catch { return false; } };

  /**
   * The class of a hex a Folk may walk into on map `m`: land you know (surveyed or charted). Undefined for sea or
   * unknown. One function per map, kept: the road searches call it for every hex they look at.
   */
  const grounds = new Map();
  const groundOn = (m) => {
    const k = m === 'abyss' ? 'abyss' : 'world';
    let fn = grounds.get(k);
    if (fn === undefined) {
      fn = (q, r) => {
        const rec = tableOf(m === 'abyss' ? 'abyss' : undefined)?.get(q, r);
        if (rec === undefined || typeof rec.t !== 'string' || SEA.includes(rec.t) || rec.cloud === true) return undefined;
        return state.knowledge?.isKnown(rec) === false ? undefined : rec.t;
      };
      grounds.set(k, fn);
    }
    return fn;
  };
  /** The world map's ground (couriers from before the Abyss read this one). */
  const ground = groundOn(undefined);
  /** The quickest road on foot between two hexes on one map, or undefined (see walk-model findRoad); none across maps. */
  const road = (from, to) => {
    if (from == null || to == null || mapOf(from) !== mapOf(to)) return undefined;
    try { return W.findRoad(from, to, groundOn(mapOf(from))); } catch (e) { log('walk road failed', e); return undefined; }
  };
  /** Worker Folks can send a Folk on its way (API 4). */
  const canWalk = () => (state.folksApi?.()?.version ?? 0) >= 4;
  const api = () => (state.folksGuarded && canWalk() ? state.folksApi?.() : undefined);
  const record = () => { const s = state.voyageSkill?.(); return s !== undefined && s.futureRaw === undefined ? s.record : undefined; };
  /** The walks in the save, cleaned. */
  const walks = () => W.cleanWalks(record()?.walks);
  const setWalks = (next) => { const r = record(); if (r !== undefined) r.walks = next; schedule(); };

  // ---- who may be sent -----------------------------------------------------------------------------------------------
  const purchaseOf = (id) => { try { return game.shop.purchases.getObjectByID(id); } catch { return undefined; } };
  const purchase = () => purchaseOf(PURCHASE_ID);
  const bought = (p) => { try { return p !== undefined && game.shop.getPurchaseCount(p) > 0; } catch { return false; } };
  /** Walking Orders bought. */
  const owned = () => bought(purchase());
  /**
   * The orders for map `m` bought: Walking Orders on the world map, Abyssal Walking Orders as well on the Abyss (the
   * user, 16 Dec 2026). Only sending asks: a walk on its way goes on whatever is bought.
   */
  const ownedOn = (m) => owned() && (m !== 'abyss' || bought(purchaseOf(ABYSS_PURCHASE_ID)));
  /** Why a Folk standing on the Abyss isn't sent: the purchase it needs, by name. */
  const abyssOrdersText = () => t('MOD_VOY_WALK_ABYSS_ORDERS', { name: purchaseOf(ABYSS_PURCHASE_ID)?.name ?? 'Abyssal Walking Orders' });
  /** Sending is open: the rules on, Worker Folks API 4, the skill's save and the shop upgrade. */
  const usable = () => state.active?.() === true && api() !== undefined && record() !== undefined && owned();
  /** The hex a Folk sets off from: yours for a Folk with you, its own otherwise. */
  const folkHex = (f) => (f.travel === 'with' ? state.position() : f.place);
  /**
   * Why this Folk can't be sent now: undefined when it can, '' when no Send shows at all (no upgrade, walking already,
   * more than a hex away), a reason otherwise (under way, adrift, at sea).
   */
  const sendRefusal = (f) => {
    if (!usable() || f === undefined || f.travel === 'walking') return '';
    // On the Abyss with a Worker Folks that keeps no map there: a Folk with you would step off onto a hex it can't keep;
    // one left at home is a map away.
    if (state.onAbyss?.() === true && !mapsOk()) return f.travel === 'with' ? abyssText() : '';
    const pos = state.position();
    if (pos === undefined) return '';
    if (f.travel !== 'with' && (f.place === null || hexDistance(pos, f.place) > 1)) return '';
    // On the Abyss it needs the Abyss's own orders; the reason names them, so Send on a Journal resource says what to buy.
    if (!ownedOn(mapOf(folkHex(f)))) return abyssOrdersText();
    const busy = state.crew?.busy?.();
    if (busy !== undefined) return busy;
    // A Folk with you steps off where you stand: on land. Aboard on the water (a port's hex is water too) the reason
    // says to step ashore first, not to put it ashore (the user, 29 Oct 2026).
    if (f.travel === 'with' && state.crew?.ashoreRefusal?.() !== undefined) return t('MOD_VOY_WALK_AT_SEA');
    return undefined;
  };

  // ---- what a walk costs, and the places --------------------------------------------------------------------------
  const provisions = () => state.stores?.enabled?.() === true;
  /** A Folk's travel-trait factors on a hex (phase 6f; all 1 without them). */
  const traitFx = (f, cls) => state.folkTraits?.effectsOf?.(f, { rough: S.ROUGH_GROUND.includes(cls), night: null });
  const stepCost = (step, f) => W.folkStepCost(S.stepCost({ cls: step.cls }, state.stores?.fmLevel?.() ?? 1, 0), (state.crewModel?.foodShare?.(f.tier) ?? 1) * (traitFx(f, step.cls)?.roadFood ?? 1));
  /** The road at this Folk's own pace from now (its travel traits: Navigator, Hardy, Stargazer and the like). */
  const paced = (r, f) => state.folkTraits?.pace?.(r, f, now()) ?? r;
  /** The food and fuel a road takes from the stores for this Folk; nothing with provisions off. */
  // With spoilage on (4.4b) the pack carries the extra its road spoils, so the walk arrives as it would without it.
  const packFor = (r, f) => (provisions() ? state.stores?.packWith?.(r, (s) => stepCost(s, f)) ?? W.roadPack(r, (s) => stepCost(s, f)) : { food: 0, fuel: 0 });
  const hexText = (h) => { try { const o = new HexCoords(h.q, h.r).to_oddq(); return `(${o.col},\u00a0${o.row})`; } catch { return `(${h.q},\u00a0${h.r})`; } };
  const duration = (ms) => { const d = C.durationText(ms, numberWithCommas); return t(d.key, d.vars); };
  const hexesText = (n) => t(n === 1 ? 'MOD_VOY_HEXES_ONE' : 'MOD_VOY_HEXES_MANY', { count: `${n}` });
  const actionOf = (skillId, actionId) => { try { return game.skills.getObjectByID(skillId)?.actions?.getObjectByID(actionId); } catch { return undefined; } };
  /** A place in words: "Iron Ore, Highlands (13, 9)". */
  const placeText = (hex, skillId, actionId) => {
    const a = actionOf(skillId ?? '', actionId ?? '');
    const land = state.landWords?.(hex)?.text ?? '';
    return t('MOD_VOY_WALK_PLACE', { what: a?.name ?? t('MOD_VOY_WALK_PLACE_NONE'), land, hex: hexText(hex) });
  };

  /** The resources the Journal found that a Folk can be given, grouped as the Journal does: [{ id, skillId, action }]. */
  const works = () => {
    const a = api();
    if (a === undefined) return [];
    const skills = new Set(a.skills().map((s) => s.id));
    return (state.journal?.finds?.() ?? []).filter((x) => skills.has(x.skillId));
  };
  /**
   * The places this Folk may be sent for `actionId`: that resource's found hexes, the nearest few, and your outposts
   * (phase 6e), each with its road, time, pack and, when it can't be picked, why (an outpost where the work can't be
   * done says so). Sorted as the dialog lists them (walk-model sortPlaces).
   */
  const places = (f, actionId) => {
    const find = works().find((x) => x.id === actionId);
    const from = folkHex(f);
    if (find === undefined || from == null || (mapOf(from) === 'abyss' && !mapsOk())) return [];
    const have = state.stores?.stores?.() ?? { food: 0, fuel: 0 };
    // Only the finds and tents on the Folk's own map: a road never crosses the portal.
    const m = mapOf(from);
    const near = find.found.filter((h) => mapOf(h) === m).map((h) => ({ ...W.placeOn(h, m), distance: hexDistance(from, h) })).sort((a, b) => a.distance - b.distance).slice(0, PLACES_MAX);
    for (const o of state.outposts?.list?.() ?? []) if (mapOf(o) === m && !near.some((h) => same(h, o))) near.push({ ...W.placeOn(o, m), distance: hexDistance(from, o), outpost: o.name });
    return W.sortPlaces(near.map((h) => {
      const r0 = same(from, h) ? [] : road(from, h);
      const r = r0 === undefined || r0.length === 0 ? r0 : paced(r0, f);
      const p = { ...W.placeOn(h, m), distance: h.distance, road: r, skillId: find.skillId, actionId: find.id, action: find.action, outpost: h.outpost };
      if (r === undefined) return { ...p, why: t('MOD_VOY_WALK_ACROSS_WATER', { name: f.name }) };
      if (r.length === 0) return { ...p, ms: 0, pack: { food: 0, fuel: 0 }, why: t('MOD_VOY_WALK_THERE_ALREADY', { name: f.name }) };
      // With its map: the same numbers on the world map are other land, with other weather.
      const pack = packFor(m === 'abyss' ? r.map((s) => ({ ...s, m })) : r, f);
      const out = { ...p, ms: W.roadMs(r), pack };
      const work = state.folkWorkAt?.(f, find.skillId, find.action, h);
      if (work !== undefined) return { ...out, why: work };
      if (provisions() && (pack.food > have.food || pack.fuel > have.fuel + 1e-9)) return { ...out, why: t('MOD_VOY_WALK_SHORT', { amounts: state.stores.amounts(pack.food, pack.fuel) }) };
      return out;
    }));
  };

  // ---- sending, stopping, arriving --------------------------------------------------------------------------------------
  /**
   * A notice; `m` the map of the walk it is about. During the offline catch-up it waits for the Welcome Back box; while
   * you are on the other map it waits for your way back through the portal (the walk goes on meanwhile, unseen).
   */
  const notify = (text, kind = 'info', m, who) => {
    if (offline()) { tellAway(text, kind); return; }
    if (awayFrom(m)) { tellElsewhere(m, text, kind, who); return; }
    try {
      if (kind === 'danger') game.notifications.createErrorNotification('voyage:walk', text);
      else if (kind === 'success') game.notifications.createSuccessNotification('voyage:walk', text, ctx.getResourceUrl('assets/walking_orders.webp'));
      else game.notifications.createInfoNotification('voyage:walk', text, ctx.getResourceUrl('assets/walking_orders.webp'));
    } catch {}
  };
  /** Why what you just asked is refused: about here and now, so a toast on the map you are on, never news kept for later. */
  const refuse = (text) => notify(text, 'danger', state.mapM?.());
  const changed = () => {
    try { const s = state.voyageSkill?.(); if (s !== undefined) s.renderQueue.page = true; } catch {}
    try { state.herePanel?.render?.(); } catch {}
    try { api()?.refresh(); } catch {}
  };

  /**
   * Sends a Folk to `hex` for `actionId` (a place from `places`), carrying `lent`, a card of your deck, for the road's
   * bands. False, with a notice, when refused.
   */
  const send = (id, actionId, hex, lent) => {
    const a = api();
    const f = a?.folkById(id);
    const why = sendRefusal(f);
    if (why !== undefined) { if (why !== '') refuse(why); return false; }
    const from = folkHex(f);
    if (from == null || (mapOf(from) === 'abyss' && !mapsOk())) return false;
    // The place picked is on the Folk's map (the dialog gives bare numbers).
    const p = places(f, actionId).find((x) => same(x, W.placeOn(hex, mapOf(from))));
    if (p === undefined || p.why !== undefined) { if (p?.why) refuse(p.why); return false; }
    if (provisions()) {
      const have = state.stores.stores();
      state.stores.set(have.food - p.pack.food, have.fuel - p.pack.fuel);
    }
    a.setPlace(id, W.placeOn(from, mapOf(from)));
    if (!a.setTravel(id, 'walking')) return false;
    // The Folk holding that skill now, if another: on arrival the skill moves from it, as Put ashore moves one.
    const holder = a.skills().find((s) => s.id === p.skillId)?.holder ?? null;
    // The lent card is kept on the walk as it set off: a deck changed later doesn't reach it.
    const card = state.encounters?.lendables?.().cards.some((c) => c.id === lent) ? lent : undefined;
    const walk = W.cleanWalk({ from, road: p.road, start: now(), skillId: p.skillId, actionId: p.actionId, holder: holder === id ? null : holder, lent: card, seen: 0, m: mapOf(from) });
    setWalks({ ...walks(), [id]: walk });
    if (card !== undefined) state.encounters.rememberLent(card);
    counted.set(id, 0);
    log(`${f.name} walks to (${hex.q},${hex.r}) for ${actionId}: ${p.road.length} hexes, ${Math.round(p.ms / 60000)} min, pack ${p.pack.food} food ${p.pack.fuel} fuel, lent ${card ?? 'nothing'}`);
    notify(t('MOD_VOY_WALK_SENT', { name: f.name, to: placeText(hex, p.skillId, p.actionId), time: duration(p.ms) }), 'success');
    changed();
    return true;
  };

  /** The Folk arriving now (its work is given from afar: the guards let it through), or undefined. */
  let arrivingId;
  /** The action it was sent for, while it arrives: its own realm's map is the one judged, not the realm you are in. */
  let arrivingAction;
  const ending = (id) => { counted.delete(id); const { [id]: _gone, ...rest } = walks(); setWalks(rest); };

  /**
   * The hexes each walk has been counted for (travel traits, phase 6f), this session: a walk found on load starts
   * from where it stands, so nothing is counted twice.
   */
  const counted = new Map();
  const countWalked = (id, w, reached) => {
    const from = counted.get(id);
    counted.set(id, reached);
    if (from === undefined || reached <= from) return;
    let at = w.start;
    for (let i = 0; i < from; i++) at += w.road[i].ms;
    const entered = w.road.slice(from, reached).map((s) => {
      const out = { cls: s.cls, ms: s.ms, night: state.stores?.nightAt?.(state.realAt?.(at) ?? at) ?? null };
      at += s.ms;
      return out;
    });
    try { state.folkTraits?.walked?.(id, entered); } catch (e) { log('walk trait count failed', e); }
  };

  /** Stop here: the Folk stands on the hex it has reached, with no work. The food packed for the rest is gone. */
  /** The Folk stands before a band on its road (its walk held, its fight open): Stop waits until it is answered. */
  const facing = (id, w = walks()[id]) => w !== undefined && Number.isFinite(w.held) && state.encounters?.folkMet?.()?.id === id;
  /** The hexes still ahead of a walking Folk (a held walk counts from the hex after the band's). */
  const hexesAhead = (id) => { const w = walks()[id]; return w === undefined ? 0 : Math.max(0, w.road.length - W.walkAt(w, now()).reached); };
  const stopHere = (id) => {
    const a = api();
    const w = walks()[id];
    const f = a?.folkById(id);
    if (w === undefined || f === undefined || facing(id, w)) return false;
    const at = W.walkAt(w, now()).at ?? onWalk(w.from, w);
    ending(id);
    a.setTravel(id, 'idle');
    a.setPlace(id, at);
    log(`${f.name} stopped at (${at.q},${at.r})`);
    notify(t('MOD_VOY_WALK_STOPPED', { name: f.name, where: `${state.landWords?.(at)?.text ?? ''} ${hexText(at)}`.trim() }), 'info', W.walkMap(w));
    changed();
    return true;
  };

  /** Arrival: the Folk stands on the last hex and takes the work it was sent for, or says why it can't. */
  const arrive = (id, w) => {
    const a = api();
    const dest = onWalk(w.road[w.road.length - 1], w);
    const f0 = a.folkById(id);
    ending(id);
    if (f0 === undefined) return;
    a.setPlace(id, dest);
    a.setTravel(id, 'idle');
    const f = a.folkById(id);
    const where = placeText(dest, w.skillId, w.actionId);
    const skill = w.skillId === null ? undefined : game.skills.getObjectByID(w.skillId);
    const action = actionOf(w.skillId ?? '', w.actionId ?? '');
    const say = (key, vars, kind) => { const text = t(key, { name: f.name, where, ...vars }); log(text); notify(text, kind, W.walkMap(w), f); };
    if (skill === undefined) { say('MOD_VOY_WALK_ARRIVED_IDLE', {}, 'info'); changed(); return; }
    // Another Folk took the skill while it walked: it waits. The one that held it when you sent it gives it up.
    const holder = a.skills().find((s) => s.id === w.skillId)?.holder ?? null;
    const why = holder !== null && holder !== id && holder !== w.holder
      ? t('MOD_VOY_WALK_HELD', { skill: skill.name, other: a.folkById(holder)?.name ?? '' })
      : state.folkWorkAt?.(f, w.skillId, action, dest);
    if (why !== undefined) { say('MOD_VOY_WALK_ARRIVED_CANT', { why }, 'danger'); changed(); return; }
    let started = false;
    arrivingId = id;
    arrivingAction = action;
    try {
      // Started through the skill's own buttons, as the planner does on arrival; a skill already running (you on it)
      // waits for its next start.
      const pl = state.planner;
      if (a.assign(id, w.skillId) && action !== undefined && pl?.startable?.(w.skillId) && !skill.isActive) started = pl.startAction(w.skillId, action) === true;
    } catch (e) { log('walk arrival failed', e); } finally { arrivingId = undefined; arrivingAction = undefined; }
    if (a.folkById(id)?.skillId === w.skillId) say(started ? 'MOD_VOY_WALK_ARRIVED_WORKS' : 'MOD_VOY_WALK_ARRIVED_HOLDS', { skill: skill.name }, 'success');
    else say('MOD_VOY_WALK_ARRIVED_CANT', { why: t('MOD_VOY_WALK_REFUSED', { skill: skill.name }) }, 'danger');
    changed();
  };

  // ---- Welcome Back ---------------------------------------------------------------------------------------------------
  // What the walks did while away, under the game's own lines (as Adrift's): each arrival, then each Folk still on the
  // road. Not saved: the box comes in the same session as the catch-up.
  let away = [];
  let walkedAway = false;
  const awayLine = (text, kind) => `<img class="skill-icon-xs mr-1" src="${esc(ctx.getResourceUrl('assets/walking_orders.webp'))}" alt="">`
    + `<span class="${kind === 'danger' ? 'text-warning' : ''}">${esc(text)}</span>`;
  function tellAway(text, kind) { if (away.length < 12) away.push(awayLine(text, kind)); }
  try {
    ctx.patch(OfflineProgressElement, 'setMessages').after(function () {
      try {
        const lines = [...away];
        if (walkedAway) for (const { folk, walk } of walking()) lines.push(awayLine(t('MOD_VOY_WALK_OFFLINE_STILL', { name: folk.name, to: walk.to, left: walk.leftText }), 'info'));
        away = [];
        walkedAway = false;
        if (lines.length === 0 || this.messageContainer == null) return;
        for (const html of lines) { const h = document.createElement('h5'); h.className = 'font-w600 mb-1'; h.innerHTML = html; this.messageContainer.append(h); }
      } catch (e) { log('walk offline lines failed', e); }
    });
  } catch (e) { log('walk offline summary not patched', e); }

  // ---- the other map ----------------------------------------------------------------------------------------------
  // A walk on the map you are not on goes on, unseen (the user, 16 Dec 2026: "it's still going, I just can't see
  // that"): its notices wait here, and on your way back through the portal one box tells what happened there, as Welcome
  // Back does after a catch-up, with the couriers' trips of that map and each Folk still on its road. Not saved.
  let elsewhere = [];
  /** You are on the other map than `m` (a walk's map: 'abyss', or undefined for the world map). */
  const awayFrom = (m) => state.abyss !== undefined && (m === 'abyss' ? 'abyss' : undefined) !== state.mapM?.();
  /** One row of the box: the Folk's portrait (the walking orders when it has none) beside the line, its name bold. */
  const elsewhereRow = (text, kind, folk) => {
    const name = folk?.name === undefined || folk.name === '' ? undefined : esc(folk.name);
    const html = name === undefined ? esc(text) : esc(text).replace(name, () => `<b>${name}</b>`);
    return { media: folk?.portrait || ctx.getResourceUrl('assets/walking_orders.webp'), face: !!folk?.portrait, html: kind === 'danger' ? `<span class="text-warning">${html}</span>` : html };
  };
  function tellElsewhere(m, text, kind, folk) { if (elsewhere.length < 24) elsewhere.push({ m: m === 'abyss' ? 'abyss' : undefined, row: elsewhereRow(text, kind, folk) }); }
  /** The rows kept for map `to` ({ media, html }), the couriers' with them, and the walkers still on its roads; [] when nothing happened. */
  const elsewhereLines = (to) => {
    const mine = elsewhere.filter((x) => x.m === to).map((x) => x.row);
    elsewhere = elsewhere.filter((x) => x.m !== to);
    let trips = [];
    try { trips = state.couriers?.elsewhereLines?.(to) ?? []; } catch (e) { log('courier lines for the map failed', e); }
    const lines = [...mine, ...trips];
    if (lines.length === 0) return lines;
    for (const { folk, walk } of walking()) if (walk.m === to) lines.push(elsewhereRow(t('MOD_VOY_WALK_OFFLINE_STILL', { name: folk.name, to: walk.to, left: walk.leftText }), 'info', folk));
    return lines;
  };
  const showElsewhere = (to) => {
    const lines = elsewhereLines(to);
    if (lines.length === 0) return;
    log(`back on ${to ?? 'the world map'}: ${lines.length} line(s) from while you were away`);
    try {
      SwalLocale.fire({
        didRender: state.popupDidRender,
        customClass: typeof createSwalCustomClass === 'function' ? createSwalCustomClass(SWAL_CLASS) : SWAL_CLASS,
        title: t('MOD_VOY_MAP_AWAY_TITLE'),
        html: helpLayout.picRowsHtml(lines),
        width: helpLayout.HELP_WIDTH,
        confirmButtonText: t('MOD_VOY_BUTTON_OK'),
      });
    } catch (e) { log('the other map\'s lines not shown', e); }
  };
  // After the portal: the map you arrived on is the one whose news waits. A load onto a map has nothing waiting.
  // The game's own "Entering … Realm" box opens once the portal step is over (the realm switches after the map) and
  // would replace this one: it waits for the step to end, then for that box to close.
  state.mapSwitchHooks?.push((_from, to) => {
    const show = () => { try { showElsewhere(to === 'abyss' ? 'abyss' : undefined); } catch (e) { log('map switch summary failed', e); } };
    const later = (tries = 0) => {
      if (state.portalSwitching !== undefined && tries < 100) { setTimeout(() => later(tries + 1), 100); return; }
      if (typeof state.whenNoModal === 'function') state.whenNoModal(show); else show();
    };
    later();
  });

  // ---- the clock (the Voyage skill's passive tick, online and offline) ----------------------------------------------
  // `due` caches the next moment anything happens (a hex entered, an arrival), so a tick with nothing due is one
  // comparison. The card's minutes left are redrawn once a minute online.
  let due;
  let shown = 0;
  const schedule = () => { due = undefined; };
  const step = (id, w, at) => {
    const a = api();
    const f = a.folkById(id);
    if (f === undefined) { ending(id); return; }
    // Worker Folks set it back (an assignment, or the mod without Voyage for a while): the walk is over where it stands.
    if (f.travel !== 'walking') { ending(id); log(`${f.name}'s walk ended outside Voyage`); return; }
    let pos = W.walkAt(w, at);
    // Each hex entered once (6c; `seen` is kept in the walk): a hungry one costs HP, then a band may meet the Folk
    // there, which holds the walk on that hex. A walk from before 6c starts from where it stands.
    if (!Number.isInteger(w.seen) || w.seen < pos.reached) {
      const from = Number.isInteger(w.seen) ? w.seen : pos.reached;
      w = enter(id, f, w, from, pos.reached);
      if (w === undefined) return;
      pos = W.walkAt(w, at);
    }
    countWalked(id, w, pos.reached);
    if (pos.done && !Number.isFinite(w.held)) { arrive(id, w); return; }
    if (pos.at !== undefined && !same(f.place, pos.at)) a.setPlace(id, pos.at);
  };
  /**
   * Foraging on the road (round 2; the user: "only feeds the walker"): with Worker Folks' qualification (API 10) a
   * walking Folk forages by your Woodcutting and Fishing levels, with only the skills it may work. What it finds is
   * kept in the walk and eaten on a hungry hex (a band took its pack); it never goes back to your stores, and a walker
   * gathers no driftwood. The food found on `hex` now: 0 for nothing.
   */
  const walkerForage = (f, hex) => {
    const a = api();
    if ((a?.version ?? 0) < 10 || typeof a.qualifies !== 'function') return 0;
    try {
      const at = state.stores?.forageFood?.(hex, (skillId) => a.qualifies(f.id, skillId)?.ok === true);
      return at === undefined ? 0 : state.stores.forageModel.rollForage({ food: at }).food;
    } catch (e) { log('walk forage failed', e); return 0; }
  };
  /**
   * The hexes `from` to `to` (0-based, `to` not included) entered: each hungry one costs a tenth of max HP unless the
   * food foraged so far feeds it, then the hex may be foraged and the dice roll for a band; a band met holds the walk
   * there and the rest wait. The walk as saved now, or undefined when the Folk died on the road.
   */
  const enter = (id, f, w, from, to) => {
    const a = api();
    let i = from;
    let hp = 0;
    let dead = false;
    let held = false;
    let found = w.found ?? 0;
    let fed = 0;
    let gathered = 0;
    for (; i < to && !dead; i++) {
      const meal = W.hungryAt(w, i) ? W.eatFound(found, stepCost(w.road[i], f).food) : undefined;
      if (meal !== undefined) { found = meal.found; if (meal.fed) fed += 1; }
      if (meal !== undefined && !meal.fed) {
        const each = state.crewModel?.hungerDamage?.(f.maxHp) ?? 1;
        const r = a.hurt(id, each, { cause: 'hunger' });
        hp += each;
        dead = r?.dead === true;
        if (dead) break;
      }
      const got = walkerForage(f, onWalk(w.road[i], w));
      if (got > 0) { found += got; gathered += got; }
      let met = false;
      try { met = state.encounters?.rollFolk?.({ ...w.road[i], ...onWalk(w.road[i], w) }, { id, name: f.name, tier: f.tier, traits: f.traits ?? [], lent: w.lent, pack: packCosts(id, { ...w, seen: i + 1 }, i + 1).reduce((x, y) => x + y, 0) }) === true; } catch (e) { log('walk band roll failed', e); }
      if (met) { w = W.holdWalk(w, W.enteredAt(w, i)); i += 1; held = true; break; }
    }
    if (hp > 0) {
      log(`${f.name} walks hungry: -${hp} HP${dead ? ', died' : ''}`);
      if (!dead) notify(t('MOD_VOY_CREW_HUNGRY', { name: f.name, hp: numberWithCommas(hp) }), 'info', W.walkMap(w));
    }
    if (gathered > 0) log(`${f.name} foraged ${gathered} food on the road (${found} kept)`);
    if (fed > 0 && !dead) notify(t(fed === 1 ? 'MOD_VOY_WALK_FED_ONE' : 'MOD_VOY_WALK_FED', { name: f.name, n: `${fed}` }), 'success', W.walkMap(w));
    if (dead) { ending(id); changed(); return undefined; }
    const next = W.cleanWalk({ ...w, seen: Math.min(i, to), found });
    setWalks({ ...walks(), [id]: next });
    if (held) log(`${f.name}'s walk held by a band on hex ${i} of ${w.road.length}`);
    return next;
  };
  /**
   * The food each hex still ahead eats from the Folk's pack, in road order: the hexes after the one it stands on that
   * are not walked hungry already. None with provisions off.
   */
  const packCosts = (id, w0, from0) => {
    const w = w0 ?? walks()[id];
    const f = api()?.folkById(id);
    if (w === undefined || f === undefined || !provisions()) return [];
    const from = from0 ?? W.walkAt(w, now()).reached;
    const out = [];
    for (let j = from; j < w.road.length; j++) if (!W.hungryAt(w, j)) out.push(Math.round(stepCost(w.road[j], f).food));
    return out;
  };
  /** A band took food from the pack: `n` more hexes at the road's end are walked hungry. */
  const goHungry = (id, n) => {
    const w = walks()[id];
    if (w === undefined || !(n > 0)) return;
    setWalks({ ...walks(), [id]: W.cleanWalk({ ...w, hungry: Math.min(w.road.length, (w.hungry ?? 0) + Math.floor(n)) }) });
    log(`walk ${id}: ${n} more hex(es) hungry`);
  };
  /** A band beat the Folk: a share of its max HP (encounter-rules FOLK_WOUND); { hp, dead }, undefined when gone. */
  const bandWound = (id) => {
    const a = api();
    const f = a?.folkById(id);
    if (f === undefined) return undefined;
    const hp = state.encounters?.R?.folkWound?.(f.maxHp) ?? 1;
    const r = a.hurt(id, hp, { cause: 'band' });
    if (r === undefined) return undefined;
    log(`${f.name} wounded by a band: -${hp} HP${r.dead ? ', died' : ''}`);
    if (r.dead) { ending(id); changed(); }
    return { hp, dead: r.dead === true };
  };
  /** The band answered: the walk goes on from now; a Run walks the next hex's time again (none after the last). */
  const bandDone = (id, done) => {
    const w = walks()[id];
    if (w === undefined || !Number.isFinite(w.held)) return;
    const reached = W.walkAt(w, now()).reached;
    const extraMs = done === 'run' ? (w.road[reached]?.ms ?? 0) : 0;
    setWalks({ ...walks(), [id]: W.cleanWalk(W.resumeWalk(w, now(), { extraMs })) });
    log(`walk ${id} goes on after the band (${done})`);
    changed();
  };
  const tick = () => {
    // Every tick, online and offline (build .401): nobody walking means two property reads and no allocation; the
    // record is cleaned only when a step is due, not twenty times a second for the whole walk.
    const raw = record()?.walks;
    if (raw === null || raw === undefined || typeof raw !== 'object') return;
    let any = false;
    for (const id in raw) { any = true; break; }
    if (!any || api() === undefined) return;
    if (offline()) walkedAway = true;
    const at = now();
    if (due === undefined || at >= due) {
      // A walk held for a band that is no longer open (its fight dropped from the save, the bands module gone) goes on.
      for (const id of Object.keys(walks())) if (Number.isFinite(walks()[id].held) && state.encounters?.folkMet?.()?.id !== id) bandDone(id, 'lost');
      // A walk on the Abyss with no Abyss loaded (Into the Abyss off) waits, as it stood, until the map is back.
      const live = (w) => W.walkMap(w) !== 'abyss' || state.abyss !== undefined;
      const all = walks();
      for (const id of Object.keys(all)) if (live(all[id])) step(id, all[id], at);
      const left = walks();
      const next = Object.values(left).filter(live).map((w) => W.nextAt(w, at)).filter((x) => x !== undefined);
      due = next.length === 0 ? Infinity : Math.min(...next);
      changed();
    }
    if (!offline() && at - shown >= 60000) { shown = at; changed(); }
  };

  /** The Folk learned or lost a travel trait on the road: the rest of its road at its new pace. */
  const repace = (id) => {
    const w = walks()[id];
    const f = api()?.folkById(id);
    if (w === undefined || f === undefined || f.travel !== 'walking') return;
    const next = W.cleanWalk(W.repaceRest(w, now(), (rest, at) => state.folkTraits?.pace?.(rest, f, at) ?? rest));
    if (next === undefined || W.roadMs(next.road) === W.roadMs(w.road)) return;
    setWalks({ ...walks(), [id]: next });
    log(`${f.name}'s road timed again: ${Math.round(W.walkAt(next, now()).left / 60000)} min left`);
    changed();
  };

  /** A walk for the card and the Crew block: { to, leftText, left, at, reached, hexes, found }, or undefined. */
  const describe = (id) => {
    const w = walks()[id];
    if (w === undefined) return undefined;
    const pos = W.walkAt(w, now());
    const dest = onWalk(w.road[w.road.length - 1], w);
    return { to: placeText(dest, w.skillId, w.actionId), leftText: duration(pos.left), left: pos.left, at: pos.at, reached: pos.reached, hexes: w.road.length, found: w.found ?? 0, m: W.walkMap(w) };
  };
  /** For the map: each walk's hex reached and the road still ahead, [{ id, at, ahead: [{ q, r }] }]. */
  const routes = () => Object.entries(walks()).map(([id, w]) => {
    const pos = W.walkAt(w, now());
    return { id, at: pos.at ?? onWalk(w.from, w), ahead: w.road.slice(pos.reached).map((h) => ({ q: h.q, r: h.r })) };
  });
  /** The Folks walking now, as Worker Folks views, each with its walk described. */
  const walking = () => {
    const a = api();
    if (a === undefined) return [];
    return Object.keys(walks()).map((id) => ({ folk: a.folkById(id), walk: describe(id) })).filter((x) => x.folk !== undefined && x.walk !== undefined);
  };

  // ---- the Send dialog ------------------------------------------------------------------------------------------------
  /** The Folks that may be sent now: with you or within a hex, nothing in the way. */
  const sendable = () => { const a = api(); return a === undefined ? [] : a.folks().filter((f) => sendRefusal(f) === undefined); };
  /** A Journal resource a Folk could be sent for (its skill can be given to a Folk, and you have Walking Orders). */
  const canSendFor = (actionId) => usable() && works().some((x) => x.id === actionId);

  /**
   * The Send dialog. From the Crew block (`id`): pick the work, then the place. From a Journal resource (`actionId`):
   * the work is set; pick the Folk (with you or within a hex), then the place. `done` redraws the page.
   */
  const askSend = (id, done, actionId) => {
    const a = api();
    if (a === undefined) return;
    if (state.onAbyss?.() === true && !mapsOk()) { refuse(abyssText()); return; }
    const fixed = actionId !== undefined;
    const all = fixed ? works().filter((x) => x.id === actionId) : works();
    const who = fixed ? sendable() : [];
    let f = fixed ? (who.find((x) => x.id === id) ?? who[0]) : a.folkById(id);
    if (fixed) {
      if (all.length === 0) return;
      // Nobody can go: the reason of a Folk that is with you or near (at sea, under way), else that there is nobody.
      if (f === undefined) { refuse(a.folks().map(sendRefusal).find((why) => why !== undefined && why !== '') ?? t('MOD_VOY_WALK_NOBODY')); return; }
    } else {
      const why = sendRefusal(f);
      if (why !== undefined) { if (why !== '') refuse(why); return; }
    }
    const holders = new Map(a.skills().map((s) => [s.id, s.holder]));
    const skillOf = (sid) => { try { return game.skills.getObjectByID(sid); } catch { return undefined; } };
    const first = all.find((x) => x.skillId === f.skillId) ?? all[0];
    let workPicked = first?.id;
    let skillPicked = first?.skillId;
    /** The works by skill, in the Journal's order. */
    const groups = new Map();
    for (const x of all) {
      if (!groups.has(x.skillId)) groups.set(x.skillId, []);
      groups.get(x.skillId).push(x);
    }
    // The picks as the game's own dropdowns (Bootstrap's data-toggle, as the planner's and the ship's clock's; the user,
    // 20 Oct 2026), not the browser's select: the Folk (from the Journal), the skill, then under it that skill's
    // resources, each with its icon, the picked one on the toggle. A list of one is a plain line: no dropdown of one.
    const workOf = (wid) => all.find((y) => y.id === wid);
    const ico = (media) => (media ? `<img class="voyage-plan-pick-ico" src="${esc(media)}" alt="">` : '');
    const skillFace = (sid) => { const sk = skillOf(sid); return `${ico(sk?.media)}<span>${esc(sk?.name ?? sid)}</span>`; };
    const workFace = (x) => `${ico(x?.action.media)}<span>${esc(x?.action.name ?? '')}</span>`;
    // A Folk by its work's icon (none: a plain figure), its name, and where it is.
    const folkFace = (x) => {
      const sk = x.skillId ? skillOf(x.skillId) : undefined;
      const lead = sk?.media ? ico(sk.media) : '<i class="fa fa-user voyage-plan-pick-ico" aria-hidden="true"></i>';
      return `${lead}<span>${esc(x.name)} <span class="voyage-walk-folk-where">${esc(t(x.travel === 'with' ? 'MOD_VOY_WALK_WHO_WITH' : 'MOD_VOY_WALK_WHO_NEAR'))}</span></span>`;
    };
    const one = (face) => `<div class="voyage-walk-one">${face}</div>`;
    const dd = (kind, labelId, face, items) => helpLayout.dropdownHtml({ id: `voyage-walk-${kind}`, labelId, face, items, attrs: ' data-display="static"' });
    const item = (attr, value, on, face) => `<a class="dropdown-item pointer-enabled${on ? ' active' : ''}" role="button" ${attr}="${esc(value)}">${face}</a>`;
    const whoHtml = () => (who.length === 1 ? one(folkFace(f))
      : dd('who', 'voyage-walk-who-label', folkFace(f), who.map((x) => item('data-walk-folk', x.id, x.id === f.id, folkFace(x))).join('')));
    const worksHtml = () => {
      const skills = [...groups.keys()];
      const items = groups.get(skillPicked) ?? [];
      return (skills.length === 1 ? one(skillFace(skillPicked))
        : dd('skill', 'voyage-walk-work-label', skillFace(skillPicked), skills.map((sid) => item('data-walk-skill', sid, sid === skillPicked, skillFace(sid))).join('')))
        + (items.length === 1 ? one(workFace(items[0]))
          : dd('work', 'voyage-walk-work-label', workFace(workOf(workPicked)), items.map((x) => item('data-walk-work', x.id, x.id === workPicked, workFace(x))).join('')));
    };
    /** The line under the work: the skill another Folk holds now moves to this one when it arrives. */
    const workNote = () => {
      const x = workOf(workPicked);
      const h = x === undefined ? null : holders.get(x.skillId) ?? null;
      if (h === null || h === f.id) return '';
      return esc(t('MOD_VOY_WALK_TAKES', { holder: a.folkById(h)?.name ?? '', skill: skillOf(x.skillId)?.name ?? x.skillId, name: f.name }));
    };
    // The places as the other pickers draw a choice: a full-width button, filled blue when picked, blue outline when
    // not; one it can't go to is a grey outline with its reason in amber.
    let picked;
    const placesHtml = () => {
      const list = places(f, workPicked);
      if (list.length === 0) { picked = undefined; return `<div class="text-muted">${esc(t('MOD_VOY_WALK_NO_PLACES'))}</div>`; }
      const firstOk = list.find((p) => p.why === undefined);
      picked = firstOk === undefined ? undefined : `${firstOk.q},${firstOk.r}`;
      const noneOpen = firstOk === undefined ? `<div class="voyage-walk-across text-warning">${esc(t('MOD_VOY_WALK_NONE_OPEN', { name: f.name }))}</div>` : '';
      // "Take it along in a berth" once above the list when more than one place has no road (build .386; it
      // repeated on every entry).
      const acrossText = t('MOD_VOY_WALK_ACROSS_WATER', { name: f.name });
      const across = list.filter((p) => p.why === acrossText).length > 1;
      return noneOpen + (across ? `<div class="voyage-walk-across text-warning">${esc(acrossText)}</div>` : '') + list.map((p) => {
        const key = `${p.q},${p.r}`;
        const off = p.why !== undefined;
        const on = key === picked;
        // Where it stands already: the reason alone, no road to count.
        const facts = p.road?.length === 0 ? [] : p.road === undefined ? [esc(hexesText(p.distance))]
          : [esc(hexesText(p.road.length)), helpLayout.timeHtml(duration(p.ms)), ...(provisions() ? [helpLayout.marked(t, 'MOD_VOY_WALK_EATS', {}, { amounts: state.stores.icons(p.pack.food, p.pack.fuel, false) })] : [])];
        const cls = off ? 'btn-outline-secondary disabled' : on ? 'btn-info' : 'btn-outline-info';
        return `<button type="button" class="btn ${cls} voyage-walk-place" data-walk-place="${esc(key)}" aria-pressed="${on}"${off ? ` aria-disabled="true" data-why="${esc(p.why)}" title="${esc(p.why)}"` : ''}>`
          + `<span class="voyage-walk-place-name">${esc(p.outpost ?? `${state.landWords?.(p)?.text ?? ''} ${hexText(p)}`.trim())}</span>`
          + (facts.length === 0 ? '' : `<span class="voyage-walk-place-facts">${facts.join('<span class="voyage-walk-dot" aria-hidden="true">·</span>')}</span>`)
          + '</button>';
      }).join('');
    };
    const pick = (key) => {
      picked = key;
      for (const b of document.querySelectorAll('#voyage-walk-places [data-walk-place]')) {
        if (b.getAttribute('aria-disabled') === 'true') continue;
        const on = b.dataset.walkPlace === key;
        b.classList.toggle('btn-info', on);
        b.classList.toggle('btn-outline-info', !on);
        b.setAttribute('aria-pressed', `${on}`);
      }
    };
    // The card it carries for the road's bands (6c): one of your deck's, the last one lent first. Kept as it set off.
    const lend = state.encounters?.lendables?.() ?? { cards: [], first: undefined };
    let lent = lend.first;
    const cardFace = (c) => `<i class="fa fa-layer-group voyage-plan-pick-ico voyage-enc-s-${esc(c?.suit ?? 'curse')}" aria-hidden="true"></i><span>${esc(c?.name ?? '')}</span>`;
    const lendHtml = () => {
      const c = lend.cards.find((x) => x.id === lent);
      return (lend.cards.length === 1 ? one(cardFace(c))
        : dd('lend', 'voyage-walk-lend-label', cardFace(c), lend.cards.map((x) => item('data-walk-lend', x.id, x.id === lent, cardFace(x))).join('')))
        + `<div class="voyage-walk-note text-muted">${esc(t('MOD_VOY_WALK_LEND_NOTE', { name: f.name, n: `${state.encounters.folkDeckOf(f).length}` }))}</div>`;
    };
    const section = (labelId, labelKey, inner, extra = '') => `<div class="voyage-section${extra}"><div class="font-w600 mb-2" id="${labelId}">${esc(t(labelKey))}</div>${inner}</div>`;
    const bodyHtml = () => helpLayout.msgHtml([fixed ? esc(t('MOD_VOY_WALK_HERE_TEXT')) : t('MOD_VOY_WALK_SEND_TEXT', { name: `<b>${esc(f.name)}</b>` })])
      + (fixed ? section('voyage-walk-who-label', 'MOD_VOY_WALK_WHO_LABEL', `<div id="voyage-walk-who" data-no-skill-names>${whoHtml()}</div>`, ' mt-3') : '')
      + section('voyage-walk-work-label', 'MOD_VOY_WALK_WORK_LABEL', `<div id="voyage-walk-works" data-no-skill-names>${worksHtml()}</div>`
        + `<div id="voyage-walk-work-note" class="voyage-walk-note text-muted">${workNote()}</div>`, fixed ? '' : ' mt-3')
      + section('voyage-walk-place-label', 'MOD_VOY_WALK_PLACE_LABEL', `<div id="voyage-walk-places" class="voyage-walk-places" role="group" aria-labelledby="voyage-walk-place-label">${placesHtml()}</div>`)
      + (lend.cards.length > 0 ? section('voyage-walk-lend-label', 'MOD_VOY_WALK_LEND_LABEL', `<div id="voyage-walk-lend" data-no-skill-names>${lendHtml()}</div>`, ' mt-3') : '')
      + (provisions() ? `<small class="d-block text-muted mt-3">${esc(t('MOD_VOY_WALK_PACK_HINT'))}</small>` : '');
    const body = all.length === 0 ? helpLayout.msgHtml([t('MOD_VOY_WALK_NO_WORKS')]) : `<div id="voyage-walk-body">${bodyHtml()}</div>`;
    /** Send can't be pressed with no place to go; the amber line over the places says why. */
    const syncSend = () => { const b = Swal.getConfirmButton?.(); if (b != null) b.disabled = picked === undefined; };
    // The popup's body scrolls, so an open menu stands over it at its button's place on the screen, where the body's edge
    // can't cut it. It follows its button while the body scrolls (opening one scrolls a half-hidden button into view) and
    // closes when the button leaves the body or the window changes size.
    const placeMenu = (wrap) => {
      const toggle = wrap.querySelector('[data-toggle="dropdown"]');
      const menu = wrap.querySelector('.dropdown-menu');
      if (toggle === null || menu === null) return;
      menu.classList.remove('voyage-menu-fixed');
      const r = toggle.getBoundingClientRect();
      const box = W.menuPlace(r, menu.offsetHeight, window.innerHeight);
      menu.style.setProperty('--voyage-menu-top', `${box.top}px`);
      menu.style.setProperty('--voyage-menu-left', `${r.left}px`);
      menu.style.setProperty('--voyage-menu-width', `${r.width}px`);
      menu.style.setProperty('--voyage-menu-height', `${box.height}px`);
      menu.classList.add('voyage-menu-fixed');
    };
    let unbindMenus;
    SwalLocale.fire({
      ...(f?.portrait ? { imageUrl: f.portrait, ...helpLayout.MSG_IMAGE } : { icon: 'question' }),
      didRender: (el) => {
        try { state.popupDidRender?.(el); } catch {}
        syncSend();
        const box = document.getElementById('voyage-walk-body');
        if (box === null || box.dataset.voyageBound === '1') return;
        box.dataset.voyageBound = '1';
        const closeMenus = () => { for (const t of box.querySelectorAll('.dropdown.show [data-toggle="dropdown"]')) window.jQuery?.(t).dropdown('hide'); };
        window.jQuery?.(box).on('shown.bs.dropdown', (e) => { try { placeMenu(e.target); } catch (err) { log('send menu not placed', err); } });
        const followMenus = () => {
          const area = Swal.getHtmlContainer()?.getBoundingClientRect();
          for (const wrap of box.querySelectorAll('.dropdown.show')) {
            const t = wrap.querySelector('[data-toggle="dropdown"]');
            const r = t?.getBoundingClientRect();
            if (area !== undefined && r !== undefined && r.bottom > area.top && r.top < area.bottom) placeMenu(wrap);
            else if (t !== null) window.jQuery?.(t).dropdown('hide');
          }
        };
        Swal.getHtmlContainer()?.addEventListener('scroll', followMenus, { passive: true });
        window.addEventListener('resize', closeMenus);
        unbindMenus = () => window.removeEventListener('resize', closeMenus);
        box.addEventListener('click', (e) => {
          const at = e.target instanceof Element ? e.target : null;
          const place = at?.closest('[data-walk-place]');
          if (place != null) { if (place.getAttribute('aria-disabled') === 'true') state.refused?.(place.dataset.why); else pick(place.dataset.walkPlace); return; }
          const fk = at?.closest('[data-walk-folk]');
          const sk = at?.closest('[data-walk-skill]');
          const wk = at?.closest('[data-walk-work]');
          const ld = at?.closest('[data-walk-lend]');
          if (ld != null) {
            // Only the card's own pick and note change: the places keep the one picked.
            if (ld.dataset.walkLend === lent) return;
            lent = ld.dataset.walkLend;
            const el2 = document.getElementById('voyage-walk-lend');
            if (el2 !== null) el2.innerHTML = lendHtml();
            return;
          }
          if (fk != null && fk.dataset.walkFolk !== f.id) f = who.find((x) => x.id === fk.dataset.walkFolk) ?? f;
          // A new skill picks its first resource.
          else if (sk != null && sk.dataset.walkSkill !== skillPicked) { skillPicked = sk.dataset.walkSkill; workPicked = groups.get(skillPicked)?.[0]?.id; }
          else if (wk != null && wk.dataset.walkWork !== workPicked) workPicked = wk.dataset.walkWork;
          else return;
          box.innerHTML = bodyHtml();
          syncSend();
          // The redrawn body gets its skill names' icons again (the pass is safe to run twice).
          try { state.popupDidRender?.(el); } catch {}
        });
      },
      customClass: typeof createSwalCustomClass === 'function' ? createSwalCustomClass({ ...SWAL_CLASS, popup: 'voyage-ui voyage-walk-send' }) : { ...SWAL_CLASS, popup: 'voyage-ui voyage-walk-send' },
      title: fixed ? t('MOD_VOY_WALK_HERE_TITLE', { what: esc(all[0].action.name) }) : t('MOD_VOY_WALK_SEND_TITLE', { name: esc(f.name) }),
      html: body,
      showConfirmButton: all.length > 0,
      showCancelButton: true,
      confirmButtonText: t('MOD_VOY_WALK_SEND_BUTTON'),
      cancelButtonText: t('MOD_VOY_WALK_SEND_CANCEL'),
      preConfirm: () => {
        if (picked === undefined) { Swal.showValidationMessage(t('MOD_VOY_WALK_PICK_PLACE')); return false; }
        const [q, r] = picked.split(',').map(Number);
        return { id: f.id, actionId: workPicked ?? '', hex: { q, r }, lent };
      },
    }).then((res) => {
      unbindMenus?.();
      if (!res.isConfirmed || res.value == null) return;
      try { if (send(res.value.id, res.value.actionId, res.value.hex, res.value.lent)) done?.(); } catch (e) { log('walk send failed', e); }
    });
  };

  /** Stop here, asked first: the food packed for the rest of the road is lost. */
  const askStop = (id, done) => {
    const f = api()?.folkById(id);
    const w = describe(id);
    if (f === undefined || w === undefined) return;
    if (facing(id)) { notify(t('MOD_VOY_WALK_STOP_BAND', { name: f.name })); return; }
    SwalLocale.fire({
      didRender: state.popupDidRender,
      customClass: typeof createSwalCustomClass === 'function' ? createSwalCustomClass(SWAL_STOP) : SWAL_STOP,
      icon: 'warning',
      title: t('MOD_VOY_WALK_STOP_TITLE', { name: esc(f.name) }),
      html: helpLayout.msgHtml([t('MOD_VOY_WALK_STOP_TEXT', { name: `<b>${esc(f.name)}</b>`, to: esc(w.to) })]),
      showCancelButton: true,
      confirmButtonText: t('MOD_VOY_WALK_STOP_BUTTON'),
      cancelButtonText: t('MOD_VOY_WALK_STOP_CANCEL'),
    }).then((res) => { if (!res.isConfirmed) return; try { if (stopHere(id)) done?.(); } catch (e) { log('walk stop failed', e); } });
  };

  // A Walking Orders purchase (either map's) shows the Send buttons at once.
  ctx.patch(Shop, 'buyItemOnClick').after(function (_ret, p) { try { if (p?.id === PURCHASE_ID || p?.id === ABYSS_PURCHASE_ID) changed(); } catch {} });

  const out = {
    ground, groundOn, road, stepCost, packFor, canWalk, walks, owned, ownedOn, usable, sendRefusal, works, places, send, stopHere, askSend, askStop, tick, describe, walking, routes, repace,
    canSendFor,
    // A band met on the road (encounters.mjs, 6c): what the pack holds, what it takes, the wound, the walk going on.
    packCosts: (id) => packCosts(id), goHungry, bandWound, bandDone, hexesAhead,
    /** The Journal's door: the work set, the Folk picked in the dialog. */
    askHere: (actionId, done) => askSend(undefined, done, actionId),
    arriving: () => arrivingId,
    arrivingAction: () => arrivingAction,
    /** Forgets the cached next moment (the dev console moved a walk's start). */
    reschedule: schedule,
    /** A road moment's answer (round 5): `fn(walk, now)` gives the changed walk, kept when the save can read it. */
    edit: (id, fn) => {
      const w = walks()[id];
      if (w === undefined) return false;
      const next = W.cleanWalk(fn(w, now()));
      if (next === undefined) return false;
      setWalks({ ...walks(), [id]: next });
      return true;
    },
    purchaseName: () => purchase()?.name ?? 'Walking Orders',
  };
  return out;
}
