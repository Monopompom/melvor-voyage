// Ship fittings and the voyage's terms (round 7), game side. A fitting goes in or comes out of a vessel's slot where
// the vessel may be worked on (as careening: the big ship at a port beside you, the small boat beached beside you or
// on the big ship's deck while you are aboard her). The item leaves the bank when the change begins; a fitting taken
// out goes back to the bank when it ends. The change takes SWAP_MS of game time and holds the vessel like a careen.
// The terms (fittings and crew duties per vessel) are fixed when a voyage sets off (voyage-clock.mjs setOff) and read
// from the voyage while one is under way; ship.mjs stepsOf puts each sailed step's share on the step (`fx`).
// The rules are in fittings-model.mjs and duties-model.mjs.

const PLACE_KEYS = ['novessel', 'slot', 'underway', 'busy', 'careening', 'notHere'];

export function install(ctx, { state, F, log }) {
  const t = (key, vars) => (vars === undefined ? getLangString(key) : templateLangString(key, vars));
  const now = () => state.gameNow?.() ?? state.clockNow?.() ?? Date.now();
  const skill = () => { const s = state.voyageSkill?.(); return s !== undefined && s.futureRaw === undefined ? s : undefined; };
  const record = () => skill()?.record;
  const vessel = (kind) => state.ship?.vessel?.(kind) ?? undefined;
  const hullName = (v) => state.ship?.hullName?.(v) ?? '';
  const itemOf = (id) => { try { return game.items.getObjectByID(F.itemIdOf(id)); } catch { return undefined; } };
  const owned = (id) => { const it = itemOf(id); try { return it === undefined ? 0 : game.bank.getQty(it); } catch { return 0; } };
  /** A time inside a sentence stays whole ("8h" / "58m left" broke over two lines on a phone, .884). */
  const duration = (ms) => `${state.clock?.duration?.(ms) ?? `${Math.ceil(ms / 60000)} min`}`.replace(/ /g, '\u00a0');
  const notify = (text, kind = 'info', media) => {
    try {
      if (kind === 'danger') game.notifications.createErrorNotification('voyage:fit', text);
      else game.notifications.createSuccessNotification('voyage:fit', text, media ?? ctx.getResourceUrl('assets/icon.webp'));
    } catch {}
  };
  const changed = () => {
    const s = skill();
    if (s !== undefined) s.renderQueue.page = true;
    try { state.onSettingsChange?.(); } catch {}
  };

  // ---- the change in progress ---------------------------------------------------------------------------------------
  const swap = () => {
    const r = record();
    if (r === undefined) return null;
    const c = F.cleanSwap(r.swap);
    if (c === null && r.swap != null) {
      // A change that can't be read is dropped, never the fittings in it: the bank gave one and the slot the other.
      const lost = r.swap;
      r.swap = null;
      for (const id of new Set([lost.id, lost.out])) if (typeof id === 'string' && Object.hasOwn(F.FITTINGS, id)) bankBack(id);
    }
    return c;
  };
  /** Game ms until the change on this vessel is done (0 when none). */
  const swapLeft = (kind) => { const s = swap(); return s === null || s.vessel !== kind ? 0 : Math.max(0, s.end - now()); };
  const fitOf = (kind) => { const v = vessel(kind); return v == null ? [] : F.cleanFit(v.fit, v.hull); };
  /** The Voyage level, for the perk's slot at 80. */
  const level = () => { try { return state.voyageSkill?.()?.level ?? 1; } catch { return 1; } };
  const setFit = (kind, fit) => {
    const v = vessel(kind);
    if (v == null) return;
    state.ship.setVessel(kind, { ...v, fit }, `fittings ${fit.map((x) => x ?? '-').join(',')}`);
  };
  /** The hold entries of a vessel, to keep a locker out of a hold with no room for its crates. */
  const holdUsed = (kind) => (vessel(kind)?.hold ?? []).length;
  /** The hold's crates once this slot holds the locker, counted as the hold counts them (the skill tree's share too). */
  const slotsWithLocker = (kind, slot) => { try { return state.hold?.slotsWith?.(kind, F.fitAfterSwap(vessel(kind), slot, 'locker')) ?? Infinity; } catch { return Infinity; } };
  /**
   * The fittings a vessel may have once the change under way on it ends, one way (done) or the other (stopped): none
   * without a change. The hold counts the fewest crates of these, so a locker on its way in, or one that may come back,
   * never finds its room filled.
   */
  const fitsAhead = (kind) => {
    const s = swap();
    const v = vessel(kind);
    if (s === null || s.vessel !== kind || v == null) return [];
    return [F.fitAfterSwap(v, s.slot, s.id), F.fitAfterSwap(v, s.slot, s.out ?? null)];
  };

  /** Why this change can't begin, as text ('' when it can). `id` null: take the slot's fitting out. */
  const refusal = (kind, slot, id) => {
    const v = vessel(kind);
    const underWay = state.clock?.running?.() === true;
    const where = v == null ? 'port' : state.ship?.workPlace?.(kind) ?? 'port';
    const key = F.swapRefusal({ v, slot, id, underWay, here: where === '', swap: swap(), careening: v?.careen != null, owned: id === null ? 0 : owned(id), level: level() });
    if (key === '' && id === 'locker' && holdUsed(kind) > slotsWithLocker(kind, slot)) return t('MOD_VOY_FIT_WHY_HOLD', { n: `${F.LOCKER.crates}` });
    if (key === '') return '';
    if (key === 'notHere') return t(`MOD_VOY_FIT_WHY_${where.toUpperCase()}`, { hull: hullName(v), ship: hullName(vessel('ship')) });
    if (key === 'busy') { const s = swap(); return t('MOD_VOY_FIT_WHY_BUSY', { hull: hullName(vessel(s?.vessel)), left: duration(Math.max(0, (s?.end ?? 0) - now())) }); }
    if (key === 'none') return t('MOD_VOY_FIT_WHY_NONE', { item: itemOf(id)?.name ?? '' });
    if (key === 'hull') return t('MOD_VOY_FIT_WHY_HULL', { hull: hullName(v) });
    return t(`MOD_VOY_FIT_WHY_${key.toUpperCase()}`, { hull: hullName(v) });
  };
  /**
   * Why no change can begin on this vessel's slot at all (the place, a voyage, another change, a careen), as text; ''
   * when the choice of fitting decides. The picker says this once instead of greying every choice.
   */
  const placeWhy = (kind, slot) => {
    const v = vessel(kind);
    const where = v == null ? 'port' : state.ship?.workPlace?.(kind) ?? 'port';
    const key = F.swapRefusal({ v, slot, id: null, underWay: state.clock?.running?.() === true, here: where === '', swap: swap(), careening: v?.careen != null });
    return PLACE_KEYS.includes(key) ? refusal(kind, slot, null) : '';
  };
  /** Begins a change: the new fitting leaves the bank now; the old one goes back when it is done. */
  const begin = (kind, slot, id) => {
    const why = refusal(kind, slot, id);
    if (why !== '') { notify(why, 'danger'); return false; }
    const r = record();
    const out = fitOf(kind)[slot] ?? null;
    if (id !== null) {
      const it = itemOf(id);
      try { game.bank.removeItemQuantity(it, 1, true); } catch (e) { log('fitting not taken from the bank', e); return false; }
    }
    r.swap = { vessel: kind, slot, id, end: Math.round(now() + swapMs()), ...(out !== null ? { out } : {}) };
    // The slot is empty while the work goes on: the old fitting is out, the new one not yet in.
    if (out !== null) { const fit = fitOf(kind); fit[slot] = null; setFit(kind, fit); }
    notify(t(id === null ? 'MOD_VOY_FIT_BEGUN_OUT' : 'MOD_VOY_FIT_BEGUN', { item: (id === null ? itemOf(out) : itemOf(id))?.name ?? '', hull: hullName(vessel(kind)), time: duration(swapMs()) }), 'info', itemOf(id ?? out)?.media);
    log(`fitting ${kind} slot ${slot}: ${out ?? '-'} -> ${id ?? '-'}`);
    // The Guide's "Ship and crew" page, the first time a fitting goes in.
    if (id !== null) { try { state.journal?.learn?.('shipcrew'); } catch {} }
    changed();
    return true;
  };
  /** A change whose time is up: the new fitting goes in, the old one back to the bank. */
  const finish = () => {
    const s = swap();
    if (s === null || s.end > now()) return;
    const r = record();
    r.swap = null;
    const v = vessel(s.vessel);
    if (v != null) {
      const fit = fitOf(s.vessel);
      if (s.id !== null && F.fitsHull(s.id, v.hull) && !fit.includes(s.id) && fit[s.slot] === null) fit[s.slot] = s.id;
      else if (s.id !== null) bankBack(s.id);
      setFit(s.vessel, fit);
    } else if (s.id !== null) bankBack(s.id);
    if (s.out !== undefined) bankBack(s.out);
    notify(t(s.id === null ? 'MOD_VOY_FIT_DONE_OUT' : 'MOD_VOY_FIT_DONE', { item: itemOf(s.id ?? s.out)?.name ?? '', hull: hullName(v) }), 'success', itemOf(s.id ?? s.out)?.media);
    changed();
  };
  /**
   * Stops a change before its time is up: everything goes back as it was. The fitting going in returns to the bank,
   * the one coming out back into its slot.
   */
  const stop = () => {
    const s = swap();
    if (s === null) return false;
    const r = record();
    r.swap = null;
    const v = vessel(s.vessel);
    if (s.out !== undefined) {
      const fit = v == null ? null : fitOf(s.vessel);
      if (fit !== null && F.fitsHull(s.out, v.hull) && !fit.includes(s.out) && fit[s.slot] === null) { fit[s.slot] = s.out; setFit(s.vessel, fit); }
      else bankBack(s.out);
    }
    if (s.id !== null) bankBack(s.id);
    notify(t('MOD_VOY_FIT_STOPPED', { hull: hullName(v) }), 'info', itemOf(s.id ?? s.out)?.media);
    log(`fitting ${s.vessel} slot ${s.slot} stopped`);
    changed();
    return true;
  };
  const bankBack = (id) => {
    const it = itemOf(id);
    try { if (it !== undefined) game.bank.addItem(it, 1, false, true, true, true, 'Voyage'); } catch (e) { log(`fitting ${id} not banked`, e); }
  };
  let ticks = 0;
  /** Every passive tick (online and offline), once a second: a change whose time is up is done. */
  const tick = () => {
    ticks += 1;
    if (ticks < 20) return;
    ticks = 0;
    try { finish(); } catch (e) { log('fitting tick failed', e); }
  };

  // ---- the terms ----------------------------------------------------------------------------------------------------
  /** The live terms of each vessel you have: its fittings and the crew's duties worked in it now. */
  const liveTerms = () => {
    const out = {};
    for (const kind of ['boat', 'ship']) {
      const v = vessel(kind);
      if (v == null) continue;
      const d = state.duties?.dutiesIn?.(v.hull) ?? { duties: {}, names: {} };
      out[kind] = F.makeTerms({ hull: v.hull, fit: fitOf(kind), duties: d.duties, names: d.names, ids: d.ids });
    }
    return out;
  };
  /** The voyage under way's terms when there is one, else the live ones. */
  const terms = () => {
    const v = record()?.voyage;
    if (v != null && typeof v === 'object' && v.terms !== undefined) return F.cleanTerms(v.terms) ?? {};
    return liveTerms();
  };
  /** The time a fitting change takes: 12 h, less with the skill tree's quicker fitting work (Into the Abyss). */
  function swapMs() { try { const e = state.tree?.effects?.(); return e === undefined ? F.SWAP_MS : Math.round(F.SWAP_MS * state.tree.T.fitFactor(e)); } catch { return F.SWAP_MS; } }
  /** The skill tree's part (Into the Abyss): every duty's effect stronger, more wear back from a Bosun. */
  const treeFx = () => {
    const e = state.tree?.effects?.();
    if (e === undefined) return undefined;
    return { duty: state.tree.T.dutyFactor(e), bosun: state.tree.T.bosunExtra(e) };
  };
  const effects = (kind) => F.effectsOf(terms()[kind], treeFx());

  /** A sailed step's `fx` (ship.mjs stepsOf): `gap` how its heading meets the wind now. */
  const stepFx = (kind, gap) => F.stepFx(effects(kind), { gap });

  /** A Folk that died or was let go on the way: its duties leave the voyage's terms from the next hex. */
  const forget = (folkId) => {
    const v = record()?.voyage;
    if (v == null || typeof v !== 'object' || v.terms === undefined) return;
    v.terms = F.termsWithout(F.cleanTerms(v.terms) ?? {}, folkId);
  };

  const api = {
    forget, swap, swapLeft, fitsAhead, fitOf, refusal, placeWhy, begin, stop, tick, liveTerms, terms, effects, stepFx,
    windWith: F.windWith,
    treeFx,
    swapMs,
    /** Extra wear given back on this vessel (copper, the Bosun), added to the gear's before its cap. */
    wearCut: (kind) => effects(kind).wearCut,
    /** How many of the fitting's item the bank holds. */
    owned,
    itemOf,
  };
  state.fittings = api;
  return api;
}
