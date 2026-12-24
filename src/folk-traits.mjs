// Travel traits, game side (phase 6f). The table and the counting rules are in folk-traits-model.mjs. Worker Folks
// (API 5) keeps each Folk's slots, the queue, Forget, the card icons and the notices; this file registers Voyage's ten
// traits there, keeps the counts in the Voyage save and asks Worker Folks to teach or fade a trait when its count is
// reached. Without API 5 nothing is counted and no travel trait exists.
//
// What counts (6f-2): your moves for the Folks with you (`moved`, from the movePlayer patch), each hex a Folk walks
// alone (`walked`, from walks.mjs), each work action a Folk finishes (Worker Folks' folkActionDone: time on one hex,
// time within a hex of a market), and a minute clock for a Footsore Folk standing on one hex. Any change of a Folk's
// place or travel (folkMoved) starts its "on one hex" counts again.

/** Game time between two counts of a Folk standing still (Footsore's fade); the passive tick adds 50 ms a call. */
const STILL_EVERY_MS = 60 * 1000;
const TICK_MS = 50;

export function install(ctx, { state, FT, S, log }) {
  const t = (key, vars) => (vars === undefined ? getLangString(key) : templateLangString(key, vars));
  /** The effect after a notice's colon reads lower case where it starts with a plain word (the colon rule). English
   *  only: a German noun keeps its capital. */
  const after = (s) => ((typeof setLang !== 'string' || setLang === 'en') && /^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);

  const canTraits = () => (state.folksApi?.()?.version ?? 0) >= 5;
  const api = () => (state.folksGuarded && canTraits() ? state.folksApi?.() : undefined);
  const record = () => { const s = state.voyageSkill?.(); return s !== undefined && s.futureRaw === undefined ? s.record : undefined; };
  /** One Folk's counts, cleaned once per load and kept on the save record from then on. */
  let cleaned = false;
  const all = () => {
    const r = record();
    if (r === undefined) return undefined;
    if (!cleaned) { r.folkTraits = FT.cleanFolkTraits(r.folkTraits); cleaned = true; }
    return r.folkTraits;
  };
  const recordOf = (folkId, create = false) => {
    const map = all();
    if (map === undefined) return undefined;
    if (map[folkId] === undefined && create) map[folkId] = FT.emptyFolkTraits();
    return map[folkId];
  };
  /** Whether the Folk holds the trait or waits for a slot for it (short id), as Worker Folks says. */
  const hasOf = (folkId) => {
    const ids = api()?.traitsOf?.(folkId);
    const set = new Set([...(ids?.held ?? []), ...(ids?.waiting ?? [])]);
    return (id) => set.has(FT.fullId(id));
  };
  /** A hex as the model reads it, { q, r, m? }: a game hex or a saved coordinate, with its map ('abyss' or none). */
  const coord = (h) => (h === null || h === undefined ? h : state.mOf?.(h) === 'abyss' ? { q: h.q, r: h.r, m: 'abyss' } : { q: h.q, r: h.r });
  const hexKey = (place) => FT.homeKey(coord(place));

  /** Asks Worker Folks for every trait whose count is reached, and spends the count of each one it takes. */
  const settle = (folkId, has = hasOf(folkId), place = api()?.folkById(folkId)?.place) => {
    const a = api();
    const rec = recordOf(folkId);
    if (a === undefined || rec === undefined) return;
    const { earn, fade } = FT.due(rec, { has });
    for (const id of earn) {
      if (a.earnTrait(folkId, FT.fullId(id))) {
        FT.earned(rec, id, { hex: hexKey(place) });
        log(`trait ${id} earned by ${folkId}`);
      } else delete rec.counts[id];
    }
    for (const id of fade) {
      if (a.dropTrait(folkId, FT.fullId(id))) log(`trait ${id} faded for ${folkId}`);
      FT.lost(rec, id);
    }
  };

  const isRough = (cls) => S.ROUGH_GROUND.includes(cls);
  /** Runs moveOps/walkOps output for one Folk: resets, then reports (each settles). */
  const apply = (folkId, ops) => {
    for (const op of ops) {
      if (op.reset !== undefined) folkTraits.reset(folkId, op.reset);
      else folkTraits.report(folkId, op.source, op.amount);
    }
  };
  /**
   * A hex is within a hex of a market (a trading place: city, capital, port, market). The market is asked by the hex's
   * own map (the third number), so a Folk at home is read on the world map while the Abyss is shown.
   */
  const NEAR = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
  const nearMarket = (hex) => {
    const m = state.market;
    if (m?.marketAt === undefined || hex == null) return false;
    const map = state.mOf?.(hex);
    try { return m.marketAt(hex.q, hex.r, map) !== undefined || NEAR.some(([dq, dr]) => m.marketAt(hex.q + dq, hex.r + dr, map) !== undefined); } catch { return false; }
  };
  /** The hex a Folk stands on: yours for a Folk with you, its own otherwise; with its map. */
  const hexOf = (f) => coord(f?.travel === 'with' ? state.position?.() : f?.place);

  // Work done, added up per Folk and reported once a game minute (build .728): a report on each of the ~400,000 work
  // actions of a full day away cost about 2 s of the catch-up. Reported early for a Folk whose "on one hex" count is
  // about to start again (moved, a storm), so the order of work and reset stays as it was.
  const workDue = new Map();
  /** Whether a hex is near a market, kept until the next report (the market table changes seldom). */
  const marketKept = new Map();
  const nearKept = (hex) => {
    if (hex == null || !Number.isInteger(hex.q)) return false;
    const key = (hex.q + 4096) * 8192 + (hex.r + 4096) + (state.mOf?.(hex) === 'abyss' ? 1e8 : 0);
    let near = marketKept.get(key);
    if (near === undefined) { near = nearMarket(hex); marketKept.set(key, near); }
    return near;
  };
  /** Work time a Folk view did on its hex now. */
  const addWork = (folk, ms) => {
    let w = workDue.get(folk.id);
    if (w === undefined) { w = { work: 0, market: 0 }; workDue.set(folk.id, w); }
    w.work += ms;
    w.place = folk.place; // told as the Folk leaves, the work still belongs to the hex it was done on
    if (nearKept(hexOf(folk))) w.market += ms;
  };
  /** Reports the work added up: one Folk's (`only`), or everyone's. */
  const flushWork = (only) => {
    if (workDue.size === 0) return;
    const ids = only === undefined ? [...workDue.keys()] : [only];
    for (const id of ids) {
      const w = workDue.get(id);
      if (w === undefined) continue;
      workDue.delete(id);
      if (w.work > 0) folkTraits.report(id, 'workOneHex', w.work, w.place);
      if (w.market > 0) folkTraits.report(id, 'workNearMarket', w.market);
    }
    if (only === undefined) marketKept.clear();
  };

  const folkTraits = {
    /** API 5 is there and the save can hold counts. */
    usable: () => api() !== undefined && record() !== undefined,
    /** Adds progress of a source for one Folk (folk-traits-model SOURCES), then settles it. */
    report(folkId, source, amount = 1, place) {
      if (!folkTraits.usable() || typeof folkId !== 'string') return;
      const rec = recordOf(folkId, true);
      const has = hasOf(folkId);
      FT.addProgress(rec, source, amount, { has });
      settle(folkId, has, place);
    },
    /** A condition in a row is broken for one Folk (moved, a storm). */
    reset(folkId, source) {
      flushWork(folkId);
      const rec = folkTraits.usable() ? recordOf(folkId) : undefined;
      if (rec !== undefined) FT.resetProgress(rec, source);
    },
    /** What the Folk's held travel traits add up to (folk-traits-model travelEffects). */
    effectsOf(folk, on) {
      return FT.travelEffects(canTraits() ? folk?.traits : [], on);
    },
    /** A move of yours landed (not a drift or a tow): what it teaches each Folk with you. */
    moved(steps) {
      if (!folkTraits.usable()) return;
      const ops = FT.moveOps(steps, { isRough });
      if (ops.length === 0) return;
      for (const f of state.crew?.list?.() ?? []) apply(f.id, ops);
    },
    /** A road (walk-model findRoad) at this Folk's pace from `start`: its walk speed on each hex, night or day. */
    pace(road, folk, start) {
      const held = canTraits() ? folk?.traits ?? [] : [];
      if (held.length === 0) return road;
      return FT.pacedRoad(road, start, (st, at) => FT.travelEffects(held, { rough: isRough(st.cls), night: state.stores?.nightAt?.(state.realAt?.(at) ?? at) ?? null }).walkSpeed);
    },
    /** A Folk walking alone entered these road hexes ({ cls, ms, night }). */
    walked(folkId, entered) {
      if (folkTraits.usable()) apply(folkId, FT.walkOps(entered, { isRough }));
    },
    /** Every passive tick: once a game minute, a Footsore Folk not on the road counts that minute on its hex. */
    tick() {
      still += TICK_MS;
      if (still < STILL_EVERY_MS) return;
      const ms = still;
      still = 0;
      flushWork();
      const a = api();
      if (a === undefined || record() === undefined) return;
      for (const f of a.folks()) {
        if (f.travel !== 'walking' && (f.traits ?? []).includes(FT.fullId('Footsore'))) folkTraits.report(f.id, 'oneHexRest', ms);
      }
    },
    nearMarket,
    /** A Merchant on an outpost within a hex of you buys at its rate: { rate, folk, outpost } or undefined. */
    outpostSale() {
      const a = api();
      if (a === undefined) return undefined;
      return FT.outpostSale(state.outposts?.near?.() ?? [], a.folks());
    },
    /** The travel traits any of your Folks holds, in table order: [{ id, kind, fades }] (the Crew help lists only those). */
    known() {
      const a = api();
      return a === undefined ? [] : FT.knownTraits(a.folks()).map((id) => ({ id, kind: FT.traitDef(id).kind, fades: FT.traitDef(id).fade !== undefined }));
    },
    /** The numbers trait `id`'s texts name (folk-traits-model traitVars). */
    vars: (id) => FT.traitVars(id),
    /** Haggler within a hex of you at a market: { pct, folk } or undefined. */
    haggle() {
      const a = api();
      if (a === undefined || state.market?.here?.() === undefined) return undefined;
      return FT.haggle(a.folks(), coord(state.position?.()), hexOf);
    },
  };
  let still = 0;
  /** A market within a hex of where the Folk stands (with you: where you stand; on the road: none). */
  const marketNear = (folk) => {
    try {
      if (folk?.travel === 'walking') return false;
      const h = hexOf(folk);
      if (h === undefined || h === null || !Number.isInteger(h.q)) return false;
      return nearMarket(h);
    } catch { return false; }
  };

  // A sale at a market (GP gained, and enough of it) counts for each Folk within a hex of you (Haggler's 50 sales).
  let gpBefore;
  ctx.patch(Bank, 'processItemSale').before(() => { try { gpBefore = game.gp.amount; } catch { gpBefore = undefined; } return undefined; });
  ctx.patch(Bank, 'processItemSale').after(() => {
    try {
      const gained = gpBefore === undefined ? 0 : game.gp.amount - gpBefore;
      gpBefore = undefined;
      const a = api();
      if (gained < FT.SALE_MIN_GP || a === undefined || state.market?.here?.() === undefined) return;
      const learner = FT.saleLearner(a.folks(), coord(state.position?.()), hexOf);
      if (learner !== undefined) folkTraits.report(learner.id, 'saleNear', 1);
    } catch (e) { log('sale count failed', e); }
  });
  // At an outpost with a Merchant, a sale pays its rate of the usual price (the trader's half: Merchant's 50%): applied
  // in the one sale-price patch (src/market.mjs, build .386) through `outpostSale` below.

  ctx.onModsLoaded(() => {
    const a = state.folksApi?.();
    if (a === undefined || (a.version ?? 0) < 5) { log('travel traits: Worker Folks API 5 not there'); return; }
    try {
      for (const def of FT.TRAITS) {
        const key = `MOD_VOY_TRAIT_${def.id}`;
        a.registerTrait({
          id: FT.fullId(def.id),
          kind: def.kind,
          media: ctx.getResourceUrl(`assets/${def.icon}.webp`),
          name: () => t(key),
          effect: () => t(`${key}_DESC`, FT.traitVars(def.id)),
          effectAfter: () => after(t(`${key}_DESC`, FT.traitVars(def.id))),
          lasts: () => t(def.fade === undefined ? 'MOD_VOY_TRAIT_FOR_GOOD' : `${key}_FADES`, FT.traitVars(def.id)),
          // Haggler's wage and Homebody's XP on its own hex are Worker Folks' to apply.
          // They hand over { id, skillId, place } only: whether the Folk is with you or on the road is asked of the Folk itself.
          effects: def.folks === undefined ? undefined
            : (folk) => FT.folksEffects(def.id, recordOf(folk.id), coord(folk.place), { nearMarket: def.folks.wage !== undefined && marketNear(a.folkById?.(folk.id) ?? folk) }),
        });
      }
      // A trait gone (faded by Worker Folks' side, or forgotten) starts its count again; a Folk gone takes its counts.
      a.on('folkTrait', ({ folk, type, trait }) => {
        // A Folk on the road walks the rest of it at its new pace (Navigator is learned walking).
        if (folk?.id !== undefined && ['learned', 'slotted', 'faded', 'forgotten'].includes(type)) {
          try { state.walks?.repace?.(folk.id); } catch (e) { log('walk pace failed', e); }
        }
        const id = FT.shortId(trait?.id);
        if (id === undefined || (type !== 'forgotten' && type !== 'faded')) return;
        const rec = recordOf(folk.id);
        if (rec !== undefined) FT.lost(rec, id);
      });
      for (const name of ['folkFired', 'folkDied']) {
        a.on(name, ({ folk }) => { workDue.delete(folk?.id); const map = all(); if (map !== undefined && folk?.id !== undefined) delete map[folk.id]; });
      }
      // A Folk's place or travel changed: the "on one hex" counts (Homebody, Footsore's fade) start again.
      a.on('folkMoved', ({ folk }) => { if (folk?.id !== undefined) folkTraits.reset(folk.id, 'moved'); });
      // Work done (online and in the catch-up): its time on one hex, and near a market when there is one.
      a.on('folkActionDone', ({ folk, intervalMs }) => {
        if (typeof folk?.id !== 'string' || !(intervalMs > 0)) return;
        addWork(folk, intervalMs);
      });
      state.folkTraits = folkTraits;
      log(`travel traits: ${FT.TRAITS.length} registered with Worker Folks`);
    } catch (e) { console.error('[Voyage] travel traits failed to register', e); }
  });
  ctx.onCharacterLoaded(() => { cleaned = false; workDue.clear(); marketKept.clear(); });
  return folkTraits;
}
