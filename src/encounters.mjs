// Encounters (design 4.33): bandits and pirates met on the road, played as a card game. The rules are pure
// (src/encounter-model.mjs the fight, src/encounter-rules-model.mjs the tiers and stakes, src/encounter-loot-model.mjs
// the loot); this module reads the game for them: your levels (a card's skill tilt, the loot grade), the items the
// game has, and the texts, which the models give as language keys with their numbers. It rolls for a band on each hex
// entered, keeps the open encounter in the save (a reload comes back to the same fight), settles it in GP, items and
// Battered, and holds a timed voyage until it is over. Offline nobody stops: the bands met wait in the save and fold
// into one encounter on your return. What your GP can't cover is owed to that band, paid off wherever you can trade.
// The popup itself is src/encounter-fight.mjs.

export function install(ctx, { state, E, R, L, D, F, EM, S, V, terrainMod, shortNumber, log }) {
  const t = (key, vars) => (vars === undefined ? getLangString(key) : templateLangString(key, vars));
  const offlineNow = () => { try { return game._isInOnlineLoop === false; } catch { return false; } };

  /**
   * A model text as words: a number in the game's short form, a language key read, a list read "a, b or c", a
   * `{ key, vars }` filled in (its vars read the same way).
   */
  const text = (x) => {
    if (x === null || x === undefined) return '';
    if (typeof x === 'number') return shortNumber(Math.round(x));
    if (typeof x === 'string') return x.startsWith('MOD_VOY_') ? t(x) : x;
    if (Array.isArray(x)) {
      const words = x.map(text);
      if (words.length < 2) return words[0] ?? '';
      return t('MOD_VOY_ENC_OR', { a: words.slice(0, -1).join(getLangString('MOD_VOY_GATE_LIST_SEP')), b: words[words.length - 1] });
    }
    if (typeof x === 'object' && typeof x.key === 'string') {
      const vars = {};
      for (const [k, v] of Object.entries(x.vars ?? {})) vars[k] = text(v);
      return t(x.key, vars);
    }
    return String(x);
  };
  /** A fight log line as words. */
  const line = (entry) => text({ key: entry.key, vars: entry.vars });
  const k = (key, vars = {}, gp) => ({ key, vars, ...(gp === undefined ? {} : { gp: Math.round(gp) }) });

  // ---- your levels ---------------------------------------------------------------------------------------------------
  /** Every skill's level by the model's names (its local id: Attack, Cartography, Voyage, …). */
  const levels = () => {
    const out = {};
    try { for (const s of game.skills.allObjects) if (Number.isFinite(s.level)) out[s.localID] = s.level; } catch (e) { log('encounters: levels failed', e); }
    return out;
  };
  /** How each card's skill tilts it (±1 against your average level). */
  const tilt = () => R.tiltOf(levels());
  /** The loot grade, 1 to 5, from your five best skills. */
  const grade = () => R.gradeOf(Object.values(levels()));
  /** Whether the game has an item (an expansion's items are missing without it). */
  const has = (id) => { try { return game.items.getObjectByID(id) !== undefined; } catch { return false; } };

  // ---- the save ------------------------------------------------------------------------------------------------------
  const skill = () => state.voyageSkill?.();
  const record = () => { const s = skill(); return s !== undefined && s.futureRaw === undefined ? s.record : undefined; };
  // The save's `enc`, cleaned once per record and kept on it from then on (so a write never lands on a stale copy).
  const cleaned = new WeakSet();
  const enc = () => {
    const r = record();
    if (r === undefined) return undefined;
    if (!cleaned.has(r)) {
      const raw = r.enc;
      // The deck's presets and charm slots (slice 3) are cleaned by the deck model beside the rest.
      r.enc = { ...R.cleanEnc(raw, E), presets: D.cleanPresets(raw?.presets, E), charms: D.cleanCharms(raw?.charms, E), rival: V.cleanRival(raw?.rival, E) };
      cleaned.add(r);
      // A debt from before save v34 has no start date: it starts now, on this first load.
      dateDebts(r.enc);
    }
    return r.enc;
  };
  /** Keeps each debt's start date beside the debts (save v34): after every change to `debts`. */
  function dateDebts(e) {
    e.since = R.datedDebts(e.debts, e.since, state.gameNow?.() ?? Date.now());
    // A raid's date goes with its debt (build .715): a debt paid off and owed again waits its 7 days anew.
    e.raided = Object.fromEntries(Object.entries(e.raided ?? {}).filter(([key]) => e.debts[key] !== undefined));
  }
  const redraw = () => { const s = skill(); if (s !== undefined) s.renderQueue.page = true; try { state.onSettingsChange(); } catch {} };
  const notify = (msg, kind = 'info') => {
    try {
      if (kind === 'danger') game.notifications.createErrorNotification('voyage:enc', msg);
      else game.notifications.createInfoNotification('voyage:enc', msg, ctx.getResourceUrl('assets/icon.svg'));
    } catch {}
  };

  // ---- where a band can be met ---------------------------------------------------------------------------------------
  const hexDist = (a, b) => (Math.abs(a.q - b.q) + Math.abs(a.q + a.r - b.q - b.r) + Math.abs(a.r - b.r)) / 2;
  /**
   * The place a step enters: { where, tier, ground } or undefined where no band waits. At sea only the big ship's
   * deep-sea hexes; on land every hex by its ground. Hops and free steps meet nobody.
   */
  const placeOf = (step, hex) => {
    if (step == null || hex == null || step.fastTravel === true || step.free === true) return undefined;
    const rec = state.recordAt?.(hex);
    if (rec === undefined || rec.cloud === true) return undefined;
    if (step.sea === true) {
      if (step.vessel !== 'ship' || step.deep !== true) return undefined;
      let edge = false;
      try { edge = ((state.terrain?.for?.(rec.m) ?? state.terrain)?.neighbours?.(rec.q, rec.r) ?? []).some((x) => x?.cloud === true); } catch {}
      // The Abyss has no chart seas (charts' seaAt is undefined there): its waters hold no pirates, only the cloud's edge would.
      const sea = rec.m === 'abyss' ? undefined : state.charts?.seaAt?.(hex);
      // A blockade (round 6, src/happenings.mjs): its band holds the sea, one tier worse, at twice the odds.
      let held;
      try { held = state.happenings?.blockadeOn?.(sea); } catch {}
      const tier = R.seaTier(sea, edge);
      if (held !== undefined && tier > 0) return { where: 'sea', tier: Math.min(R.MAX_TIER, tier + 1), ground: sea ?? '', blockade: held.band };
      return { where: 'sea', tier, ground: sea ?? '' };
    }
    // On the Abyss land bands come by its ground as at home (its classes are the world map's); Bandit Hideout is a world
    // place, so its nearness never counts there.
    return { where: 'land', tier: R.landTier(rec.t, rec.m === 'abyss' ? Infinity : hexDist(rec, R.HIDEOUT_HEX)), ground: rec.t ?? '' };
  };
  /**
   * The bands that come for you on `p` at twice the odds: those you owe there, and a blockade's band on its sea
   * (round 6), each once.
   */
  const owedOn = (e, p) => {
    const owed = R.creditors(e.debts, E.bandsOf(p.where), p.ground);
    return p.blockade === undefined || owed.includes(p.blockade) ? owed : [...owed, p.blockade];
  };
  // The dev console's voyageDev.encounter('force'): the next hex that can meet a band does (once).
  let forced = false;
  // voyageDev.encounter('rival'): the next band met at sea is the rival captain, if he is out.
  let rivalNext = false;
  /** Your Pilotage hexes on sea `poi` and on your most-sailed sea, for the rival's odds. */
  const seaHexes = (poi) => {
    const hexesIn = (key) => { try { return state.pilotage?.hexesIn?.(key) ?? 0; } catch { return 0; } };
    let top = 0;
    try { for (const x of state.charts?.seas?.() ?? []) top = Math.max(top, hexesIn(`sea_${x}`)); } catch {}
    return { hexes: hexesIn(`sea_${poi}`), top };
  };
  /** Whether a ground of the save (a chart sea's port or a land ground) is a sea. */
  const isSea = (ground) => R.SEA_TIER[ground] !== undefined;
  /** A band with its ground, as a debt names it: "Highwaymen of the Highlands", "Corsairs of the Frost Drift sea". */
  const debtName = (band, ground) => {
    if (isSea(ground)) {
      let sea = ground;
      try { sea = state.charts?.seaName?.(ground) ?? ground; } catch {}
      return t('MOD_VOY_ENC_DEBT_WHO_SEA', { band: t(E.bandKey(band)), sea });
    }
    let name = ground;
    try { name = getLangString(terrainMod.classKey(ground)); } catch {}
    return t('MOD_VOY_ENC_DEBT_WHO_LAND', { band: t(E.bandKey(band)), ground: name });
  };

  // ---- your kit: the deck, the charms, the ship (slice 3) ----------------------------------------------------------
  /** Whether you own a game item: in the bank or worn in any equipment set. */
  const ownsItem = (id) => {
    try {
      const it = game.items.getObjectByID(id);
      if (it === undefined) return false;
      if (game.bank.getQty(it) > 0) return true;
      return game.combat.player.equipmentSets.some((set) => set.equipment.checkForItem(it));
    } catch { return false; }
  };
  /** How many of a game item the bank holds. */
  const bankQty = (id) => { try { const it = game.items.getObjectByID(id); return it === undefined ? 0 : game.bank.getQty(it); } catch { return 0; } };
  // Cooking's perfect cook is a setting a player can turn off, so the Hot Meal's perfect cook is the Hot Meal itself (the
  // game wants one). Left alone, its Cooking menu would count each meal twice and the bank would offer the meal as a
  // downgrade of itself.
  const HOT_MEAL = 'voyage:Hot_Meal';
  try {
    ctx.patch(CookingMenuElement, 'updateQuantities').after(function (_r, recipe, g) {
      if (recipe?.product?.id !== HOT_MEAL || recipe.perfectItem !== recipe.product) return;
      const q = g.bank.getQty(recipe.product);
      this.productQty = q;
      this.productCount.textContent = formatNumber(q);
      this.productTooltip?.setContent?.(this.getOwnedTooltipContent(q, 0));
    });
  } catch (e) { log('encounters: the Cooking count patch failed', e); }
  // Cooking makes the downgrade in its postDataRegistration, after the mods' setup; the bank draws its badge when a save
  // loads, so it goes right after Cooking makes it.
  const dropSelfDowngrade = () => {
    try {
      const it = game.items.getObjectByID(HOT_MEAL);
      const ups = it === undefined ? undefined : game.bank.itemUpgrades.get(it);
      if (ups === undefined) return;
      const keep = ups.filter((u) => !(u.isDowngrade && u.upgradedItem === it));
      if (keep.length > 0) game.bank.itemUpgrades.set(it, keep); else game.bank.itemUpgrades.delete(it);
    } catch (e) { log('encounters: the Hot Meal downgrade not removed', e); }
  };
  try { ctx.patch(Cooking, 'postDataRegistration').after(dropSelfDowngrade); } catch (e) { log('encounters: the Cooking data patch failed', e); }
  /** What decides which cards and charms are yours now (crafted cards: what the bank holds). */
  const have = () => ({ levels: levels(), owned: enc()?.owned ?? {}, trophies: enc()?.trophies ?? {}, ownsItem, qty: bankQty });
  /**
   * The deck a band meets: the one you carry, each card to what you hold now. The kept deck stays as you built it, so
   * crafted cards used up come back into it once the bank holds them again.
   */
  const deckNow = () => D.fitDeck(enc()?.deck ?? E.STARTER, have(), E);
  /** The crafted cards the kept deck names but the bank can't fill now: [{ id, short }]. */
  const shortSupplies = () => {
    const e = enc();
    if (e === undefined) return [];
    const fit = deckNow();
    const out = [];
    for (const id of new Set(e.deck)) {
      if (!E.SUPPLY(id)) continue;
      const short = e.deck.filter((x) => x === id).length - fit.filter((x) => x === id).length;
      if (short > 0) out.push({ id, short });
    }
    return out;
  };
  const charmsNow = () => D.charmsInPlay(enc()?.charms ?? [], have(), E);
  /** The big ship's cards at sea (none without one). */
  const shipNow = () => { try { return D.shipKit(state.ship?.big?.()?.hull); } catch { return D.shipKit(undefined); } };
  /** The kit is locked while a trip is under way or a band waits: set before you set off, kept until it is over. */
  const kitLocked = () => enc()?.fight != null || state.clock?.running?.() === true;

  // ---- how strong a band is ------------------------------------------------------------------------------------------
  /** The fight's options for your kit, before the band (the calibration's and the fight's). */
  const kitOpt = (where, tier, fight = false) => {
    const e = enc();
    const ship = where === 'sea' ? shipNow() : D.shipKit(undefined);
    const out = { tier, where, deck: e === undefined ? E.STARTER.slice() : deckNow(), cannons: ship.cannons, hull: ship.hull, charms: charmsNow(), tilt: tilt(), gp: 50000, toll: 0 };
    // The big ship's terms (round 7) count in a fight met, never in the measure of your strength: the cannon deck's
    // Broadsides, the Gunner's hit and opening draw, a seasoned Lookout's first look.
    if (fight && where === 'sea' && ship.hull) {
      let fx;
      try { fx = state.fittings?.effects?.('ship'); } catch { fx = undefined; }
      if (fx !== undefined) {
        out.cannons += fx.broadsides;
        if (fx.hit > 9) out.broadsideN = fx.hit;
        if (fx.firstHand > 0) out.firstHand = fx.firstHand;
        if (fx.peek) out.peek = true;
      }
    }
    // The skill tree's Short rations (Into the Abyss): a fight met starts with less Resolve; the measure leaves it out.
    if (fight) {
      try { const te = state.tree?.effects?.(); const n = te === undefined ? 0 : state.tree.T.resolveLoss(te); if (n > 0) out.resolveLoss = n; } catch {}
    }
    return out;
  };
  // The ship counts in the key on land too, so one key covers both grounds (a new hull measures again). Supplies don't
  // count (the measure leaves them out), so using one up measures nothing again.
  const cacheKey = (opt) => `${R.calKey({ ...opt, deck: opt.deck.filter((id) => !E.SUPPLY(id)) })}|${JSON.stringify(shipNow())}`;
  // Quick values for a ground and tier not measured in full yet (kept in memory, never saved).
  const quick = new Map();
  /** The strength a band of this ground and tier has against your kit: the saved measure, else a quick one. */
  const strengthFor = (where, tier) => {
    const e = enc();
    const opt = kitOpt(where, tier);
    const key = cacheKey(opt);
    if (e !== undefined && e.cal.key !== key) e.cal = { key, values: {} };
    const id = `${where}:${tier}`;
    const saved = e?.cal.values[id];
    if (saved !== undefined) return saved;
    const q = `${key}|${id}`;
    if (!quick.has(q)) {
      const t0 = performance.now();
      quick.set(q, E.calibrate(opt, 120, E.bandsOf(where), 7));
      log(`encounters: quick calibration ${id} ${quick.get(q).toFixed(3)} in ${Math.round(performance.now() - t0)} ms`);
    }
    return quick.get(q);
  };
  /**
   * The full measure, in slices of a few ms a frame while the game runs: every ground and tier for the kit you carry
   * now, saved, so a band met later needs no wait. Restarts when the kit changes.
   */
  let warming;
  const warm = () => {
    const e = enc();
    if (e === undefined || warming !== undefined || offlineNow()) return;
    const todo = [];
    for (const where of ['land', 'sea']) for (let tier = 1; tier <= 4; tier++) if (e.cal.values[`${where}:${tier}`] === undefined) todo.push([where, tier]);
    if (todo.length === 0) return;
    const [where, tier] = todo[0];
    const opt = kitOpt(where, tier);
    const key = cacheKey(opt);
    if (e.cal.key !== key) e.cal = { key, values: {} };
    const it = E.calibration(opt, 400, E.bandsOf(where), 9);
    const t0 = performance.now();
    warming = { key };
    const slice = () => {
      const now = enc();
      if (now === undefined || now.cal.key !== key) { warming = undefined; return; }
      const until = performance.now() + 8;
      for (;;) {
        const x = it.next();
        if (x.done) {
          now.cal.values[`${where}:${tier}`] = x.value;
          log(`encounters: calibrated ${where}:${tier} ${x.value.toFixed(3)} (${Math.round(performance.now() - t0)} ms spread over frames)`);
          warming = undefined;
          return;
        }
        if (performance.now() >= until) break;
      }
      setTimeout(slice, 40);
    };
    setTimeout(slice, 40);
  };

  // ---- meeting a band ------------------------------------------------------------------------------------------------
  /** The GP your holds would sell for, the big ship's and the boat's riding aboard (the toll at sea reads a quarter of it). */
  const holdWorth = () => {
    let sum = 0;
    const kinds = ['ship', ...(state.ship?.vessel?.('boat')?.aboard === true ? ['boat'] : [])];
    for (const kind of kinds) {
      // A smuggler's hold (round 7) keeps the big ship's four best crates out of the count.
      if (kind === 'ship' && smuggling()) { sum += state.fittingsModel.smugglerSplit(state.hold?.slotWorths?.('ship') ?? []).counted; continue; }
      for (const it of state.hold?.contents?.(kind) ?? []) {
        try { if (it.item.sellsFor.currency === game.gp) sum += it.item.sellsFor.quantity * it.qty; } catch {}
      }
    }
    return sum;
  };
  /** The big ship sails with a smuggler's hold (the voyage's terms, or what is fitted now). */
  const smuggling = () => { try { return state.fittings?.effects?.('ship')?.smuggler === true && state.fittingsModel !== undefined; } catch { return false; } };
  /** A lost fight at sea, or a run from one: 1 time in 4 the band finds the smuggler's hold and takes all in it. */
  const smugglerFound = (f, lines) => {
    if (f.opt.where !== 'sea' || !smuggling() || Math.random() >= state.fittingsModel.SMUGGLER.found) return;
    let gone = [];
    try { gone = state.hold?.seizeBest?.(state.fittingsModel.SMUGGLER.crates, 'ship') ?? []; } catch (e) { log('encounters: smuggler\'s hold failed', e); }
    if (gone.length > 0) lines.push(k('MOD_VOY_ENC_RES_SMUGGLER_FOUND', { n: `${gone.length}` }));
  };
  const seed = () => 1 + Math.floor(Math.random() * 0x7ffffffe);
  /** The toll band `b` asks at `p` from the GP you carry now (`{ toll, rule, gp, debt }`): ten points more if you owe it there. */
  const tollAt = (p, b, hexGp) => {
    const gp = Math.max(0, Math.floor(game.gp.amount));
    const debt = R.debtOf(enc()?.debts, b, p.ground);
    const tl = R.tollOf({ where: p.where, tier: p.tier, gp, hexGp, holdWorth: p.where === 'sea' ? holdWorth() : 0, debt: debt > 0 });
    let toll = tl.toll;
    try { toll = state.gear?.tollOf?.(toll) ?? toll; } catch {}
    return { toll, rule: tl.rule, gp, debt };
  };
  /**
   * A band meets you at `p` ({ where, tier, ground }); `hexGp` the GP the game charges for the hex (the toll's floor).
   * `extra` goes onto the fight (a cairn's guard: the cairn it guards).
   */
  const begin = (p, hexGp, band, extra) => {
    const e = enc();
    if (e === undefined) return false;
    const b = band ?? R.pickBand(E.bandsOf(p.where), Math.random());
    const roll = R.bandRoll(Math.random());
    const { toll, rule, gp, debt } = tollAt(p, b, hexGp);
    const kit = kitOpt(p.where, p.tier, true);
    // A Gunner at the guns (round 7) on the voyage's receipt.
    if (kit.broadsideN > 0) { try { state.clock?.tally?.({ gunned: 1 }); } catch {} }
    // The rival captain (round 5): his deck of captain cards, a little stronger for each he gained from you.
    const rival = b === 'rival' ? { rival: V.deckOf(e.rival, E) } : {};
    const more = b === 'rival' ? V.strengthMul(e.rival) : 1;
    e.fight = {
      opt: { ...kit, band: b, seed: seed(), strength: strengthFor(p.where, p.tier) * roll * more, gp, toll, battered: e.battered, know: e.tricks.slice(), learn: true, ...rival },
      actions: [], stage: 'meet', roll, rule, purse: R.purseOf(p.where, p.tier), ground: p.ground, debt, ...(extra ?? {}),
    };
    if (b === 'rival') e.rival = V.meeting(e.rival, p.ground, gameNow());
    e.calm = R.BREATHER;
    e.met += 1;
    log(`encounters: ${b} met (${p.where}, tier ${p.tier}, ${p.ground}), toll ${toll} GP`);
    // The Guide's page on bands, the first time one stops you (1.5.0).
    try { state.journal?.learn?.('bands'); } catch {}
    view = undefined;
    open();
    redraw();
    return true;
  };
  /**
   * Met while you are away: the band's claim is kept for your return (the toll from the GP you carry now), and the trip
   * goes on as if you got away.
   */
  const meetAway = (p, hexGp, band, folk) => {
    const e = enc();
    if (e === undefined) return;
    const b = band ?? R.pickBand(E.bandsOf(p.where), Math.random());
    // A walking Folk's part (6c) claims no GP: its pack and HP answer for it on your return. A courier's (round 5)
    // claims its share of the load, from your GP.
    const toll = folk?.courier === true ? folk.claim : folk !== undefined ? 0 : tollAt(p, b, hexGp).toll;
    const who = folk === undefined ? {} : { folk: { id: folk.id, name: folk.name, ...(folk.courier === true ? { courier: true } : {}) } };
    e.away = R.awayAdd(e.away, { band: b, tier: p.tier, where: p.where, ground: p.ground, toll, purse: R.purseOf(p.where, p.tier), ...who });
    e.calm = R.BREATHER;
    e.met += 1;
    log(`encounters: ${b} met ${folk !== undefined ? folk.name : 'you'} while away (${p.where}, tier ${p.tier}, ${p.ground}), toll ${toll} GP, ${e.away.length} waiting`);
  };
  /**
   * A hex entered (`step` the move's step for it, `hex` the game's hex): the breather counts down, then the dice roll
   * (twice the odds on ground where you owe a band). True when a band is met and its popup opens; offline a band met
   * waits for your return and the trip goes on.
   */
  /** A sea band's odds with the big ship's Lookout by day: its factor (1 on land, at night, in the small boat). */
  const lookoutOdds = (p) => {
    if (p.where !== 'sea' || state.ship?.inVessel?.() !== 'ship' || state.stores?.night?.() === true) return 1;
    let f = 1;
    try { f = state.fittings?.effects?.('ship')?.lookout ?? 1; } catch { f = 1; }
    return Number.isFinite(f) && f > 0 && f <= 1 ? f : 1;
  };
  const roll = (step, hex, hexGp = 0) => {
    const e = enc();
    if (e === undefined || e.fight !== null) return false;
    if (e.calm > 0 && !forced) { e.calm -= 1; return false; }
    const p = placeOf(step, hex);
    if (p === undefined || p.tier < 1) return false;
    // A Lookout on the big ship (round 7) spots sails by day: a sea band's odds lower. A band the same roll would have
    // met without it counts on the voyage's receipt as kept off.
    const r = Math.random();
    const look = lookoutOdds(p);
    const m = forced ? { band: undefined } : R.meetOn(p.tier, r / look, owedOn(e, p));
    if (m === undefined) {
      if (look < 1 && R.meetOn(p.tier, r, owedOn(e, p)) !== undefined) { try { state.clock?.tally?.({ kept: 1 }); } catch {} }
      return false;
    }
    forced = false;
    // Bands met at sea bring the rival captain out (round 5); online, a sea band may be him, more often on the seas
    // you sail most. Never a band you owe (it came for its debt), never offline: he waits to meet you in person.
    if (p.where === 'sea') e.rival = { ...e.rival, seaMet: e.rival.seaMet + 1 };
    if (offlineNow()) { meetAway(p, hexGp, m.band); return false; }
    const rival = p.where === 'sea' && m.band === undefined && (rivalNext || Math.random() < V.chanceOf(e.rival, { ...seaHexes(p.ground), now: gameNow() }));
    if (rival) rivalNext = false;
    return begin(p, hexGp, rival ? 'rival' : m.band);
  };
  /**
   * Back from away: the bands met fold into one encounter, led by the strongest, their claims summed (the three
   * biggest). Fight, Pay or Auto-resolve as ever; nobody to run from, the trip is long past them. A voyage under way
   * holds until it is answered.
   */
  const beginAway = (onDone) => {
    const e = enc();
    const fold = R.foldAway(e?.away);
    if (fold === undefined || e.fight !== null) return false;
    const { lead } = fold;
    const roll = R.bandRoll(Math.random());
    // Bands that met only your walking Folks claim nothing of your GP: you answer for them with your deck.
    const gp = R.foldMine(e.away) ? Math.max(0, Math.floor(game.gp.amount)) : 0;
    const kit = kitOpt(lead.where, lead.tier, true);
    // A Gunner at the guns (round 7) in a fold you answer goes on the newest receipt, as its tolls do.
    if (kit.broadsideN > 0 && R.foldYou(e.away)) { try { state.clock?.tally?.({ gunned: 1 }, { orLast: true }); } catch {} }
    e.fight = {
      opt: { ...kit, band: lead.band, seed: seed(), strength: strengthFor(lead.where, lead.tier) * roll, gp, toll: fold.toll, battered: e.battered, know: e.tricks.slice(), learn: true },
      actions: [], stage: 'meet', roll, rule: 'gp', purse: fold.purse, ground: lead.ground, debt: R.foldMine(e.away) ? R.debtOf(e.debts, lead.band, lead.ground) : 0,
      away: { n: fold.n, parts: e.away.slice() },
    };
    e.away = [];
    log(`encounters: ${fold.n} band(s) met while away, led by ${lead.band}; claims ${fold.toll} GP, purses ${fold.purse} GP`);
    try { state.journal?.learn?.('bands'); } catch {}
    try { state.clock?.holdForEncounter?.(); } catch (err) { log('encounters: voyage hold failed', err); }
    view = undefined;
    open(onDone);
    redraw();
    return true;
  };
  /**
   * A cairn's guard (round 5, build .711): Collect on a guarded cairn opens that band's fight at the ground and tier
   * where the Folk fell, against you. A win, their flight or the toll paid hands the cairn over (close: cairns.guardDone).
   */
  const guardFight = (cairn) => {
    const g = cairn?.guard;
    const e = enc();
    if (g === undefined || e === undefined || e.fight != null || E.BANDS[g.band] === undefined) return false;
    // On a sea hex the fight is at sea only from aboard the big ship: from a small boat or the shore she may lie anywhere,
    // and her hull, crates and cannons have no part in it.
    const sea = isSea(g.ground) && state.ship?.inVessel?.() === 'ship';
    return begin({ where: sea ? 'sea' : 'land', tier: g.tier, ground: g.ground }, 0, g.band, { cairn: { id: cairn.id, name: cairn.name } });
  };
  /**
   * A band meets a walking Folk (6c) at `p`: the Folk's own deck and Resolve (no charm, no ship, no Battered of yours),
   * its pack for the stake, never your GP. `folk` { id, name, tier, traits, lent, pack }: `pack` the food it still
   * carries for the road ahead. Its walk holds until you answer (walks.mjs).
   */
  const beginFolk = (p, folk, band) => {
    const e = enc();
    if (e === undefined) return false;
    const b = band ?? R.pickBand(E.bandsOf(p.where), Math.random());
    const roll = R.bandRoll(Math.random());
    const deck = D.folkDeck({ tier: folk.tier, traits: folk.traits, lent: folk.lent }, E);
    e.fight = {
      opt: { tier: p.tier, where: p.where, deck, cannons: 0, hull: false, charms: [], tilt: {}, band: b, seed: seed(), strength: strengthFor(p.where, p.tier) * roll, gp: 0, toll: 1, battered: 0, know: e.tricks.slice(), learn: true, folk: true },
      actions: [], stage: 'meet', roll, rule: 'gp', purse: R.purseOf(p.where, p.tier), ground: p.ground,
      // A courier's claim is paid from your GP, so what you owe that band shows; a walking Folk owes nothing.
      debt: folk.courier === true ? R.debtOf(e.debts, b, p.ground) : 0,
      folk: {
        id: folk.id, name: folk.name, pack: Math.max(0, Math.round(folk.pack ?? 0)),
        ...(folk.courier === true ? { courier: true, claim: folk.claim, worth: Math.max(0, Math.round(folk.worth ?? 0)) } : {}),
      },
    };
    e.calm = R.BREATHER;
    e.met += 1;
    // A courier's road food is its own (courier.mjs), not a stake: its claim and load stand in the line instead.
    log(`encounters: ${b} met ${folk.name} (${p.where}, tier ${p.tier}, ${p.ground}), deck ${deck.length}, ${folk.courier === true ? `claim ${folk.claim} GP of a load worth ${e.fight.folk.worth}` : `pack ${e.fight.folk.pack} food`}`);
    try { state.journal?.learn?.('bands'); } catch {}
    view = undefined;
    open();
    redraw();
    return true;
  };
  /**
   * A walking Folk entered a hex (`step` { q, r, cls } of its road): the one breather all travellers share counts down,
   * then the dice roll on the hex's ground. True when a band meets it and its popup opens; offline the band waits for
   * your return in the fold, and the Folk walks on.
   */
  const rollFolk = (step, folk) => {
    const e = enc();
    if (e === undefined || e.fight !== null || step == null || folk == null) return false;
    if (e.calm > 0 && !forced) { e.calm -= 1; return false; }
    const p = placeOf({}, step);
    if (p === undefined || p.tier < 1) return false;
    const m = forced ? { band: undefined } : R.meetOn(p.tier, Math.random());
    if (m === undefined) return false;
    forced = false;
    if (offlineNow()) { meetAway(p, 0, m.band, folk); return false; }
    return beginFolk(p, folk, m.band);
  };
  /**
   * A courier entered a hex (round 5): a land hex of its road (`step` { q, r, cls }), or a sea hex its packet sails into
   * (`{ q, r, sea: true }`; pirates only in deep water, as for the big ship). The shared breather, then the dice, twice
   * the odds where you owe a band (its claim is paid from your GP). `courier` { id, name, tier, traits, lent, worth() }:
   * `worth` the load's sale value, read only when a band meets it. True when a band stops it and its popup opens (its
   * walk holds until answered); offline the band waits in the fold and the courier walks on.
   */
  const rollCourier = (step, courier) => {
    const e = enc();
    if (e === undefined || e.fight !== null || step == null || courier == null) return false;
    if (e.calm > 0 && !forced) { e.calm -= 1; return false; }
    let how = {};
    if (step.sea === true) {
      const shore = state.recordAt?.(step)?.shore;
      how = { sea: true, vessel: 'ship', deep: (Number.isInteger(shore) ? shore : 1) >= R.PACKET_DEEP_SHORE };
    }
    const p = placeOf(how, step);
    if (p === undefined || p.tier < 1) return false;
    const m = forced ? { band: undefined } : R.meetOn(p.tier, Math.random(), owedOn(e, p));
    if (m === undefined) return false;
    let worth = 0;
    try { worth = courier.worth?.() ?? 0; } catch (err) { log('encounters: courier load not read', err); }
    // Nothing to take: the band lets it pass (a forced meeting waits for a courier that carries something).
    if (R.courierPasses(worth)) { log(`encounters: a band let ${courier.name} pass, carrying nothing`); return false; }
    forced = false;
    const b = m.band ?? R.pickBand(E.bandsOf(p.where), Math.random());
    const claim = R.courierClaim(worth, p.where, R.debtOf(e.debts, b, p.ground) > 0);
    const who = { id: courier.id, name: courier.name, tier: courier.tier, traits: courier.traits, lent: courier.lent, pack: 0, courier: true, claim, worth };
    if (offlineNow()) { meetAway(p, 0, b, who); return false; }
    return beginFolk(p, who, b);
  };
  /** An instant move (timed travel off) landed: each hex of it rolls, at most one band a move, met on arrival. */
  const moved = (steps, path, gpPaid = 0) => {
    if (!Array.isArray(steps) || !Array.isArray(path) || steps.length === 0) return false;
    const hexGp = gpPaid / steps.length;
    for (let i = 0; i < steps.length; i++) if (roll(steps[i], path[path.length - 2 - i], hexGp)) return true;
    return false;
  };

  // ---- the fight -----------------------------------------------------------------------------------------------------
  // The fight in memory, rebuilt from the save on demand (a reload replays it from its seed and actions).
  let view;
  const fight = () => {
    const f = enc()?.fight;
    if (f == null) { view = undefined; return undefined; }
    if (view === undefined || view.f !== f) view = { f, s: f.stage === 'meet' ? undefined : E.replay(f.opt, f.actions) };
    return view;
  };
  /** Records an action and plays it. */
  const act = (a, i) => {
    const v = fight();
    if (v?.s === undefined || v.f.stage !== 'fight' || v.s.over) return;
    if (a === 'p') { if (!E.canPlay(v.s, i).ok) return; E.play(v.s, i); }
    else if (a === 't') { if (v.s.tossed || E.CARDS[v.s.hand[i]?.id]?.dead) return; E.toss(v.s, i); }
    else if (a === 'e') E.endRound(v.s);
    v.f.actions.push(a === 'e' ? ['e'] : [a, i]);
    harvest(v.s);
    if (v.s.over) over(v.s);
    render();
  };
  /** The plain strategy plays the rest of this round, then ends it. */
  const autoRound = () => {
    const v = fight();
    if (v?.s === undefined || v.f.stage !== 'fight' || v.s.over) return;
    E.aiRound(v.s, (a, i) => v.f.actions.push([a, i]));
    if (!v.s.over) { E.endRound(v.s); v.f.actions.push(['e']); }
    harvest(v.s);
    if (v.s.over) over(v.s);
    render();
  };
  /** Tricks found go into your trick book. */
  const harvest = (s) => {
    const e = enc();
    const fresh = s.found.filter((id) => !e.tricks.includes(id));
    for (const id of fresh) e.tricks.push(id);
    return fresh;
  };
  const trickLine = (id) => k('MOD_VOY_ENC_RES_TRICK', { name: E.trickKey(id), cards: E.TRICKS[id].seq.map(E.cardKey) });

  // ---- settling ------------------------------------------------------------------------------------------------------
  const gpNow = () => Math.max(0, game.gp.amount);
  /** Moves GP by `n` (never below none). */
  const gpBy = (n, f) => {
    const d = Math.round(n);
    const counted = f !== undefined && mineFight(f);
    if (d > 0) { game.gp.add(d); if (counted) onReceipt(f, { purse: d }); }
    else if (d < 0) { const paid = Math.min(gpNow(), -d); game.gp.remove(paid); if (counted) onReceipt(f, { toll: paid }); }
  };
  /** A band that met you (not a walking Folk's own, nor a fold only your Folks met): its GP goes on the voyage's receipt. */
  const mineFight = (f) => f != null && f.folk === undefined && (f.away === undefined || R.foldYou(f.away.parts));
  /**
   * On the voyage under way's receipt; a fold (bands met on a voyage sailed while you were away) goes on the newest
   * receipt when that voyage has ended. Card buys and debts paid off are no part of a voyage.
   */
  const onReceipt = (f, part) => { try { state.clock?.tally?.(part, { orLast: f.away !== undefined }); } catch {} };
  /** What a haul's items fetch at the game's sale price, for the receipt. */
  const lootGp = (id, qty) => {
    try {
      const item = game.items.getObjectByID(id);
      if (item === undefined) return 0;
      // GP only: an item sold for another currency (Abyssal Pieces) has no GP price.
      if (item.sellsFor?.currency !== undefined && item.sellsFor.currency !== game.gp) return 0;
      const p = typeof game.bank.getItemSalePrice === 'function' ? game.bank.getItemSalePrice(item, qty) : (item.sellsFor?.quantity ?? 0) * qty;
      return Number.isFinite(p) ? p : 0;
    } catch { return 0; }
  };
  /**
   * What your GP couldn't cover is owed to the band, on the ground it was met (a folded encounter shares it out by the
   * bands' tolls). A line for the result.
   */
  const oweFor = (f, gp, lines) => {
    const e = enc();
    const n = Math.round(gp);
    if (e === undefined || !(n > 0)) return 0;
    const add = f.away !== undefined ? R.shareDebt(f.away.parts, n) : { [R.debtKey(f.opt.band, f.ground)]: n };
    e.debts = R.owe(e.debts, add);
    dateDebts(e);
    // A Folk's part (toll 0) owes nothing: only the bands with a share are named.
    const who = Object.keys(add).filter((key) => add[key] > 0).map((key) => { const [band, ground] = key.split(':'); return debtName(band, ground); }).join(getLangString('MOD_VOY_GATE_LIST_SEP'));
    lines.push(k('MOD_VOY_ENC_RES_OWED', { gp: n, who }));
    log(`encounters: ${n} GP owed (${Object.keys(add).join(', ')})`);
    return n;
  };
  const batter = (lines) => {
    const e = enc();
    e.battered = R.batteredAfterLoss(e.battered);
    lines.push(k('MOD_VOY_ENC_RES_BATTERED', { n: e.battered * E.BATTER }));
  };
  const dropCard = (lines, press) => {
    const c = L.rollCard(Math.random, press);
    if (c === undefined) return;
    const e = enc();
    e.owned[c] = Math.min(99, (e.owned[c] ?? 0) + 1);
    lines.push(k('MOD_VOY_ENC_RES_CARD', { name: E.cardKey(c) }));
  };
  let nextRare; // a dev hook's rare find for the next win
  const lootFor = (f, press) => {
    const opt = press ? { press: true } : {};
    if (nextRare !== undefined) { opt.rare = nextRare; nextRare = undefined; }
    return L.rollLoot(f.opt.band, f.opt.tier, grade(), Math.random, opt, Object.keys(enc().trophies), has);
  };
  const rareNext = (k) => { nextRare = k; };
  /** Your Resolve and their Nerve as the fight ended, for the result's bars (an auto-resolved fight has no actions to replay). */
  const endOf = (s) => ({ you: [Math.max(0, s.you.resolve), s.you.max], band: [Math.max(0, s.band.nerve), s.band.max], captain: s.phase === 'press' });
  /**
   * The crafted cards played and not yet taken from the bank are taken now (each no more than it holds), with a line
   * naming them. `f.usedDone` keeps what was taken, so Press on takes only its own.
   */
  const useUp = (s, lines) => {
    const f = enc().fight;
    const done = f.usedDone ?? {};
    const fresh = {};
    for (const [id, n] of Object.entries(s.used ?? {})) if (n > (done[id] ?? 0)) fresh[id] = n - (done[id] ?? 0);
    const taken = D.usedItems(fresh, bankQty);
    for (const x of taken) {
      try { game.bank.removeItemQuantity(game.items.getObjectByID(x.id), x.qty, true); } catch (err) { log(`encounters: ${x.id} not used up`, err); }
    }
    f.usedDone = { ...(s.used ?? {}) };
    if (taken.length > 0) lines.push(k('MOD_VOY_ENC_RES_USED', { what: taken.map((x) => t('MOD_VOY_ENC_SUPPLY_COUNT', { name: t(E.cardKey(x.card)), n: numberWithCommas(x.qty) })).join(getLangString('MOD_VOY_GATE_LIST_SEP')) }));
  };
  // ---- a walking Folk's stakes (6c): its pack and its HP, never your GP ---------------------------------------------
  /** A band takes `share` of the food left in the Folk's pack: the road's last hexes it can no longer feed go hungry. */
  const folkTake = (folk, share, lines) => {
    // A courier carries no pack to take from: its band's claim is paid in your GP.
    if (!(share > 0) || folk.courier === true) return;
    // The food each hex still ahead eats from the pack, in road order (none with provisions off, nor once it arrived).
    const costs = state.walks?.packCosts?.(folk.id) ?? [];
    const food = Math.round(costs.reduce((a, b) => a + b, 0) * share);
    const name = folk.name;
    if (food <= 0) { lines.push(k('MOD_VOY_ENC_RES_FOLK_TAKE_NONE', { name })); return; }
    const n = R.hungryTail(costs, food);
    if (n > 0) state.walks?.goHungry?.(folk.id, n);
    lines.push(k(n === 1 ? 'MOD_VOY_ENC_RES_FOLK_TAKE_HUNGRY_ONE' : 'MOD_VOY_ENC_RES_FOLK_TAKE_HUNGRY', { pct: `${Math.round(share * 100)}`, food, n: `${n}`, name }));
  };
  /**
   * The band whose wound is being dealt now ({ band, ground, tier }), for the cairn a death leaves (round 5,
   * cairns.mjs): in a fold, the band of that Folk's own part. Undefined outside a wound.
   */
  let killing;
  const killerOf = (folk) => {
    const f = enc()?.fight;
    if (f == null) return undefined;
    const part = f.away?.parts?.filter((x) => x?.folk?.id === folk.id).sort((a, b) => b.tier - a.tier)[0];
    return part !== undefined ? { band: part.band, ground: part.ground, tier: part.tier } : { band: f.opt.band, ground: f.ground, tier: f.opt.tier };
  };
  /** A lost fight wounds the Folk (R.FOLK_WOUND of its max HP); it can die of it. */
  const folkWound = (folk, lines) => {
    const by = killing = killerOf(folk);
    let r;
    try { r = folk.courier === true ? state.couriers?.bandWound?.(folk.id) : state.walks?.bandWound?.(folk.id); } finally { killing = undefined; }
    if (r === undefined) return;
    // A Folk that died walks no hungry hexes: its pack line goes, the death says it all.
    if (r.dead) for (let i = lines.length - 1; i >= 0; i--) if (lines[i]?.key?.startsWith('MOD_VOY_ENC_RES_FOLK_TAKE_') && lines[i].vars?.name === folk.name) lines.splice(i, 1);
    // A courier killed by pirates on its packet died at sea, not on the road.
    const died = by?.ground !== undefined && isSea(by.ground) ? 'MOD_VOY_ENC_RES_FOLK_DIED_SEA' : 'MOD_VOY_ENC_RES_FOLK_DIED';
    lines.push(k(r.dead ? died : 'MOD_VOY_ENC_RES_FOLK_WOUND', { name: folk.name, hp: r.hp }));
  };
  /**
   * A courier's draw or loss (round 5): the band takes its claim times their Nerve left, from your GP; what you can't
   * cover is owed. No share of what you carry beside it, and you are not Battered: the courier was met, not you.
   */
  const courierTake = (f, s, lines) => {
    const st = R.settle(s, { toll: f.folk.claim, purse: f.purse, gp: gpNow(), carriedStake: false });
    gpBy(-st.take);
    lines.push(s.over === 'draw'
      ? k('MOD_VOY_ENC_RES_DRAW_TAKE', { pct: `${Math.round(st.left * 100)}` }, -st.take)
      : k('MOD_VOY_ENC_RES_LOSE_TAKE', { pct: `${Math.round(st.left * 100)}`, stake: st.stake }, -st.take));
    return oweFor(f, st.short, lines);
  };
  /** A Folk's fight ended: a win's purse and loot are yours as ever; a loss or a draw takes from its pack, a loss its HP. */
  const folkOver = (s, auto) => {
    const f = enc().fight;
    const lines = [];
    for (const id of s.found) lines.push(trickLine(id));
    const st = R.settle(s, { toll: 1, purse: f.purse, gp: 0 });
    const res = { tone: 'mid', lines, purse: 0, loot: [], press: false, banked: false, auto, done: 'fight', end: endOf(s), owed: 0 };
    if (s.over === 'win') {
      res.head = k(s.chaseFrom ? 'MOD_VOY_ENC_RES_FOLK_WIN_CHASE' : 'MOD_VOY_ENC_RES_WIN', { name: f.folk.name });
      res.tone = 'good';
      res.purse = st.purse;
      res.loot = lootFor(f, false);
      res.press = !auto;
      dropCard(lines, false);
      // A courier's packet beating a band on a blockaded sea counts toward lifting it, as your own win does.
      if (f.folk.courier === true) blockadeWon(f, lines);
    } else if (s.over === 'fled') {
      res.head = k('MOD_VOY_ENC_RES_FLED');
      const half = Math.round(f.purse / 2);
      gpBy(half);
      lines.push(k('MOD_VOY_ENC_RES_HALF_PURSE', {}, half));
    } else if (s.over === 'draw') {
      res.head = k('MOD_VOY_ENC_RES_DRAW');
      if (f.folk.courier === true) res.owed = courierTake(f, s, lines);
      else folkTake(f.folk, R.folkTakeShare('draw', f.opt.tier, st.left), lines);
    } else {
      res.head = k('MOD_VOY_ENC_RES_FOLK_LOSE', { name: f.folk.name });
      res.tone = 'bad';
      if (f.folk.courier === true) res.owed = courierTake(f, s, lines);
      else folkTake(f.folk, R.folkTakeShare('lose', f.opt.tier, st.left), lines);
      folkWound(f.folk, lines);
    }
    f.stage = 'result';
    f.res = res;
    log(`encounters: ${f.opt.band} against ${f.folk.name}: ${s.over}${auto ? ' (auto-resolve)' : ''}, purse ${res.purse}`);
  };

  /** The fight ended: the result, GP settled at once, the purse and loot waiting for Take or Press on. */
  const over = (s, auto = false) => {
    const e = enc();
    const f = e.fight;
    if (s.over === 'presswin' || s.over === 'presslose') { pressed(s); return; }
    if (f.folk !== undefined) { folkOver(s, auto); return; }
    // A fold (offline) may hold walking Folks' parts; one that met only Folks puts nothing of yours at stake.
    const mine = f.away === undefined || R.foldMine(f.away.parts);
    const folks = R.foldFolks(f.away?.parts);
    const lines = [];
    useUp(s, lines);
    // Only a band that met you yourself puts a tenth of what you carry at stake, and Batters you; a fold of couriers'
    // bands stakes their claims alone.
    const you = f.away === undefined || R.foldYou(f.away.parts);
    const st = R.settle(s, { toll: f.opt.toll, purse: f.purse, gp: f.opt.gp, live: gpNow(), carriedStake: you });
    if (s.spent > 0) lines.push(k('MOD_VOY_ENC_RES_SPENT', {}, -s.spent));
    const keeps = E.BANDS[f.opt.band].keepGrabs === true;
    if (st.grabbed > 0) lines.push(k(s.over === 'win' ? 'MOD_VOY_ENC_RES_GRABBED_BACK' : s.over === 'fled' && !keeps ? 'MOD_VOY_ENC_RES_GRABBED_DROPPED' : 'MOD_VOY_ENC_RES_GRABBED', {}, -st.grabbed));
    for (const id of s.found) lines.push(trickLine(id));
    gpBy(st.now, f);
    const res = { tone: 'mid', lines, purse: 0, loot: [], press: false, banked: false, auto, done: 'fight', end: endOf(s), owed: 0 };
    if (s.over === 'win') {
      // The rival never runs: he strikes his colours rather than scatter as a band does.
      res.head = f.opt.band === 'rival' ? k('MOD_VOY_RIVAL_RES_WIN', { name: t('MOD_VOY_BAND_RIVAL') }) : k(s.chaseFrom ? 'MOD_VOY_ENC_RES_WIN_CHASE' : 'MOD_VOY_ENC_RES_WIN');
      res.tone = 'good';
      res.purse = st.purse;
      res.loot = lootFor(f, false);
      res.press = !auto;
      res.won = true;
      dropCard(lines, false);
      if (f.opt.band === 'rival' && f.folk === undefined) rivalBeaten(f, lines, res);
      blockadeWon(f, lines);
    } else if (s.over === 'fled') {
      res.head = k(keeps ? 'MOD_VOY_ENC_RES_FLED_GRABS' : 'MOD_VOY_ENC_RES_FLED');
      // They are gone: a cairn they guarded is free.
      res.won = true;
      lines.push(k(keeps ? 'MOD_VOY_ENC_RES_HALF_PURSE' : 'MOD_VOY_ENC_RES_HALF_PURSE_GRABS', {}, st.now + s.spent + st.grabbed));
    } else if (s.over === 'draw') {
      res.head = k('MOD_VOY_ENC_RES_DRAW');
      if (mine) {
        lines.push(k('MOD_VOY_ENC_RES_DRAW_TAKE', { pct: `${Math.round(st.left * 100)}` }, -st.take));
        res.owed = oweFor(f, st.short, lines);
      }
      for (const x of folks) folkTake(x, R.folkTakeShare('draw', x.tier, st.left), lines);
    } else {
      res.head = k('MOD_VOY_ENC_RES_LOSE');
      res.tone = 'bad';
      if (mine) {
        lines.push(k('MOD_VOY_ENC_RES_LOSE_TAKE', { pct: `${Math.round(st.left * 100)}`, stake: st.stake }, -st.take));
        res.owed = oweFor(f, st.short, lines);
        if (you) batter(lines);
        if (you) smugglerFound(f, lines);
      }
      // The walking Folks the fold's bands met lose as they would have on the road: a share of the pack and the wound.
      for (const x of folks) { folkTake(x, R.folkTakeShare('lose', x.tier, st.left), lines); folkWound(x, lines); }
    }
    f.stage = 'result';
    f.res = res;
    log(`encounters: ${f.opt.band} ${s.over}${auto ? ' (auto-resolve)' : ''}, GP ${Math.round(st.now)} now, purse ${res.purse}`);
  };
  /** Press on ended: the captain broke (the purse doubled, the stash) or held (half of both, and Battered). */
  const pressed = (s) => {
    const f = enc().fight;
    const r = f.res;
    // Coin cards played since the win cost their GP now: the result's own line says what was settled with the win.
    const paid = r.lines.find((l) => l.key === 'MOD_VOY_ENC_RES_SPENT');
    const more = f.folk === undefined ? s.spent + (paid?.gp ?? 0) : 0;
    if (more > 0) {
      gpBy(-more, f);
      if (paid !== undefined) paid.gp = -s.spent; else r.lines.push(k('MOD_VOY_ENC_RES_SPENT', {}, -s.spent));
    }
    for (const id of s.found) if (!r.lines.some((l) => l.key === 'MOD_VOY_ENC_RES_TRICK' && l.vars.name === E.trickKey(id))) r.lines.push(trickLine(id));
    useUp(s, r.lines);
    f.stage = 'result';
    r.end = endOf(s);
    if (s.over === 'presswin') {
      r.head = k('MOD_VOY_ENC_RES_PRESS_WIN');
      r.tone = 'good';
      dropCard(r.lines, true);
      r.loot = r.loot.concat(lootFor(f, true));
      bank(2);
    } else {
      r.head = k(f.folk !== undefined ? 'MOD_VOY_ENC_RES_FOLK_PRESS_LOSE' : 'MOD_VOY_ENC_RES_PRESS_LOSE', { name: f.folk?.name ?? '' });
      r.tone = 'mid';
      // Battered only when a band met you; a fold only your Folks met wounds them instead.
      if (f.folk !== undefined) folkWound(f.folk, r.lines);
      else if (f.away === undefined || R.foldYou(f.away.parts)) batter(r.lines);
      else for (const x of R.foldFolks(f.away.parts)) folkWound(x, r.lines);
      bank(0.5);
    }
  };
  /** The purse and the loot into your GP and bank (`mult`: Press on's doubling or halving). */
  const bank = (mult = 1) => {
    const e = enc();
    const r = e.fight?.res;
    if (r === undefined || r.banked) return;
    const got = Math.round(r.purse * mult);
    gpBy(got, e.fight);
    r.lines.push(k(mult > 1 ? 'MOD_VOY_ENC_RES_PURSE_DOUBLED' : mult < 1 ? 'MOD_VOY_ENC_RES_PURSE_HALF' : 'MOD_VOY_ENC_RES_PURSE', {}, got));
    if (mult < 1) r.loot = L.halveHaul(r.loot);
    for (const x of r.loot) {
      if (x.trophy !== undefined) { e.trophies[x.trophy] = true; continue; }
      try {
        // Past a full bank too: loot won is never lost.
        game.bank.addItemByID(x.id, x.qty, true, true, true);
        if (mineFight(e.fight)) onReceipt(e.fight, { loot: lootGp(x.id, x.qty) });
      } catch (err) { log(`encounters: loot ${x.id} not banked`, err); }
    }
    r.banked = true;
    r.press = false;
  };
  /** Take the purse (no Press on). */
  const take = () => { bank(1); render(); };
  /** Press on: one more round against their captain. */
  const pressOn = () => {
    const v = fight();
    if (v?.s === undefined || v.f.res?.press !== true || v.f.res.banked) return;
    E.pressOn(v.s);
    v.f.actions.push(['o']);
    v.f.stage = 'fight';
    v.f.res.press = false;
    // A Powder Keg lit in the round that won goes off as this one starts, and can break their captain at once.
    if (v.s.over) over(v.s);
    render();
  };
  /** A fight already over by its replay, but never settled (a save from before that was done): settled now. */
  const settleOver = () => {
    const v = fight();
    if (v?.s === undefined || v.f.stage !== 'fight' || !v.s.over) return;
    log(`encounters: a ${v.f.opt.band} fight was over (${v.s.over}) and not settled; settled now`);
    harvest(v.s);
    over(v.s);
  };

  // ---- the meet's answers --------------------------------------------------------------------------------------------
  const startFight = () => {
    const f = enc()?.fight;
    if (f == null || f.stage !== 'meet') return;
    f.stage = 'fight';
    f.actions = [];
    view = undefined;
    render();
  };
  const pay = () => {
    const f = enc()?.fight;
    if (f == null || f.stage !== 'meet') return;
    // A courier's band takes its claim from your GP (round 5); what you can't cover is owed.
    if (f.folk?.courier === true) {
      const paid = Math.min(f.folk.claim, Math.floor(gpNow()));
      gpBy(-paid);
      // Nothing paid, no toll line (.711 check: it read "+0 GP"); the owed line says it all.
      const lines = paid > 0 ? [k('MOD_VOY_ENC_RES_TOLL', {}, -paid)] : [];
      const owed = oweFor(f, f.folk.claim - paid, lines);
      f.res = { head: k('MOD_VOY_ENC_RES_COURIER_PAID', { name: f.folk.name }), tone: 'mid', lines, purse: 0, loot: [], press: false, banked: true, done: 'pay', owed };
      f.stage = 'result';
      log(`encounters: paid ${paid} GP for ${f.folk.name}'s load`);
      render();
      return;
    }
    if (f.folk !== undefined) {
      const lines = [];
      folkTake(f.folk, R.folkTakeShare('pay', f.opt.tier), lines);
      f.res = { head: k('MOD_VOY_ENC_RES_FOLK_PAID', { name: f.folk.name }), tone: 'mid', lines, purse: 0, loot: [], press: false, banked: true, done: 'pay', owed: 0 };
      f.stage = 'result';
      log(`encounters: ${f.folk.name} paid from its pack`);
      render();
      return;
    }
    const mine = f.away === undefined || R.foldMine(f.away.parts);
    const paid = mine ? Math.min(f.opt.toll, Math.floor(gpNow())) : 0;
    gpBy(-paid, f);
    const lines = mine && paid > 0 ? [k('MOD_VOY_ENC_RES_TOLL', {}, -paid)] : [];
    // A toll you can't cover in full isn't refused: the rest is owed.
    const owed = mine ? oweFor(f, f.opt.toll - paid, lines) : 0;
    // The walking Folks a fold's bands met pay from their packs.
    for (const x of R.foldFolks(f.away?.parts)) folkTake(x, R.folkTakeShare('pay', x.tier), lines);
    // A fold only your Folks met is paid from their packs alone.
    const payers = mine ? [] : R.foldFolks(f.away.parts);
    const head = mine ? k('MOD_VOY_ENC_RES_PAID') : payers.length === 1 ? k('MOD_VOY_ENC_RES_FOLK_PAID', { name: payers[0].name }) : k('MOD_VOY_ENC_RES_PAID_FOLKS');
    f.res = { head, tone: 'mid', lines, purse: 0, loot: [], press: false, banked: true, done: 'pay', owed };
    f.stage = 'result';
    log(`encounters: paid ${paid} GP`);
    render();
  };
  /** Running: at sea hull wear, a fifth of the crates and a hex more; on land a hex more and some stores. */
  const run = () => {
    const f = enc()?.fight;
    if (f == null || f.stage !== 'meet' || f.away !== undefined) return;
    const lines = [];
    // A courier walks the next hex's time again and drops a share of its road food (round 5; courier.mjs bandDone).
    if (f.folk?.courier === true) {
      lines.push(k('MOD_VOY_ENC_RES_FOLK_RUN_TIME'));
      if (state.stores?.enabled?.() === true) lines.push(k('MOD_VOY_ENC_RES_COURIER_RUN_PACK', { pct: `${Math.round(R.RUN_LAND_DROP * 100)}`, name: f.folk.name }));
      f.res = { head: k('MOD_VOY_ENC_RES_FOLK_RAN', { name: f.folk.name }), tone: 'mid', lines, purse: 0, loot: [], press: false, banked: true, done: 'run' };
      f.stage = 'result';
      log(`encounters: ${f.folk.name} ran`);
      render();
      return;
    }
    if (f.folk !== undefined) {
      // A Folk drops a share of its pack and walks the hex's time again.
      folkTake(f.folk, R.folkTakeShare('run', f.opt.tier), lines);
      // On its road's last hex there is no next hex to walk again.
      if ((state.walks?.hexesAhead?.(f.folk.id) ?? 0) > 0) lines.push(k('MOD_VOY_ENC_RES_FOLK_RUN_TIME'));
      f.res = { head: k('MOD_VOY_ENC_RES_FOLK_RAN', { name: f.folk.name }), tone: 'mid', lines, purse: 0, loot: [], press: false, banked: true, done: 'run' };
      f.stage = 'result';
      log(`encounters: ${f.folk.name} ran`);
      render();
      return;
    }
    if (f.opt.where === 'sea') {
      const wear = EM.seaRunWear(S.WEAR.deep);
      const was = state.ship?.cond?.('ship') ?? 0;
      const to = EM.condAfterRun(was, wear);
      try { state.ship?.setCond?.(to, 'ship'); onReceipt(f, { wear: was - (state.ship?.cond?.('ship') ?? was) }); } catch (e) { log('encounters: hull wear failed', e); }
      let gone = [];
      try { gone = state.hold?.jettison?.(EM.seaRunLoss(state.hold?.hold?.('ship')?.length ?? 0), 'ship') ?? []; } catch (e) { log('encounters: jettison failed', e); }
      lines.push(k('MOD_VOY_ENC_RES_RUN_HULL', { wear: `${wear}`, cond: `${to}` }));
      if (gone.length > 0) lines.push(k('MOD_VOY_ENC_RES_RUN_CRATES', { n: `${gone.length}` }));
      smugglerFound(f, lines);
    } else {
      const st = state.stores?.stores?.();
      if (st !== undefined && (st.food > 0 || st.fuel > 0)) {
        const food = Math.floor(st.food * R.RUN_LAND_DROP);
        const fuel = st.fuel * R.RUN_LAND_DROP;
        state.stores.set(st.food - food, st.fuel - fuel);
        onReceipt(f, { food, fuel });
        lines.push(k('MOD_VOY_ENC_RES_RUN_STORES', { pct: `${Math.round(R.RUN_LAND_DROP * 100)}` }));
      }
    }
    if (state.clock?.running?.() === true) lines.push(k('MOD_VOY_ENC_RES_RUN_TIME'));
    f.res = { head: k('MOD_VOY_ENC_RES_RAN'), tone: 'mid', lines, purse: 0, loot: [], press: false, banked: true, done: 'run' };
    f.stage = 'result';
    log(`encounters: ran (${f.opt.where})`);
    render();
  };
  /** Auto-resolve: one real fight played the plain way, settled at once. */
  const autoResolve = () => {
    const f = enc()?.fight;
    if (f == null || f.stage !== 'meet') return;
    const s = E.autoFight(f.opt);
    harvest(s);
    over(s, true);
    view = undefined;
    render();
  };
  /** The result read: the encounter is over (a waiting voyage goes on). */
  const close = () => {
    const e = enc();
    const f = e?.fight;
    if (f == null || f.stage !== 'result') return;
    if (f.res?.banked !== true) bank(1);
    const done = f.res?.done ?? 'fight';
    const folk = f.folk;
    const cairn = f.cairn;
    const beaten = f.res?.won === true || done === 'pay';
    e.fight = null;
    view = undefined;
    asking = false;
    try { Swal.close(); } catch {}
    // A Folk's band held its walk (a courier's its round), not your voyage.
    if (folk?.courier === true) { try { state.couriers?.bandDone?.(folk.id, done); } catch (err) { log('encounters: courier resume failed', err); } }
    else if (folk !== undefined) { try { state.walks?.bandDone?.(folk.id, done); } catch (err) { log('encounters: walk resume failed', err); } }
    else { try { state.clock?.encDone?.(done); } catch (err) { log('encounters: voyage hold failed', err); } }
    // Your own band settled: the storyline's first fight.
    if (folk === undefined) { try { state.story?.note?.({ k: 'fight' }); } catch (err) { log('encounters: story failed', err); } }
    // A treasure's guard (round 6, src/treasure.mjs) comes through as a cairn's does, its id marked.
    if (cairn !== undefined && String(cairn.id).startsWith('treasure:')) { try { state.treasure?.guardDone?.(String(cairn.id).slice(9), beaten); } catch (err) { log('encounters: treasure hand-over failed', err); } }
    else if (cairn !== undefined) { try { state.cairns?.guardDone?.(cairn.id, beaten); } catch (err) { log('encounters: cairn hand-over failed', err); } }
    // The rival's record: a Pay or a Run gives him his next card; a win was told when it came (rivalBeaten).
    if (f.opt?.band === 'rival' && folk === undefined && f.res?.won !== true) {
      const how = done === 'pay' ? 'pay' : done === 'run' ? 'run' : f.res?.tone === 'bad' ? 'lost' : 'drew';
      e.rival = V.ended(e.rival, how, gameNow(), E);
      log(`encounters: the rival ${how}, ${e.rival.cards.length} cards gained, bounty ${V.bountyOf(e.rival)} GP`);
    }
    redraw();
  };
  /**
   * A fight won on a blockaded sea (round 6): counted toward lifting it; the win that lifts it pays the port's bounty
   * and gives Pilotage hexes on that sea. A courier's packet fight counts: you answer it.
   */
  const blockadeWon = (f, lines) => {
    if (!isSea(f.ground)) return;
    let r;
    try { r = state.happenings?.wonAt?.(f.ground); } catch (err) { log('encounters: blockade win not counted', err); }
    if (r === undefined) return;
    let sea = f.ground;
    try { sea = state.charts?.seaName?.(f.ground) ?? f.ground; } catch {}
    if (!r.lifted) { lines.push(k('MOD_VOY_HAPPEN_RES_WIN', { sea, won: `${r.wins}`, need: `${r.need}` })); return; }
    gpBy(r.bounty, f);
    lines.push(k('MOD_VOY_HAPPEN_RES_LIFTED', { sea }, r.bounty));
    if (r.pilot > 0) lines.push(k('MOD_VOY_HAPPEN_RES_PILOT', { sea, hexes: t(r.pilot === 1 ? 'MOD_VOY_HEXES_ONE' : 'MOD_VOY_HEXES_MANY', { count: `${r.pilot}` }) }));
  };
  /**
   * You beat the rival captain: his bounty to your GP, the Tricorn the first time, a Captain's Map in his loot (round
   * 6), and he goes to refit (back later).
   */
  const rivalBeaten = (f, lines, res) => {
    const e = enc();
    const bounty = V.bountyOf(e.rival);
    gpBy(bounty, f);
    lines.push(k('MOD_VOY_RIVAL_RES_BOUNTY', {}, bounty));
    if (e.trophies.tricorn !== true) { e.trophies.tricorn = true; lines.push(k('MOD_VOY_RIVAL_RES_TRICORN')); }
    if (res !== undefined && has(L.MAP_BY_TIER[4])) res.loot.push({ id: L.MAP_BY_TIER[4], qty: 1, kind: 'rare' });
    e.rival = V.ended(e.rival, 'won', gameNow(), E);
    lines.push(k('MOD_VOY_RIVAL_RES_BACK', { n: `${V.RETURN_AFTER}` }));
    log(`encounters: the rival beaten (${e.rival.wins}), bounty ${bounty} GP, back after ${V.RETURN_AFTER} sea bands`);
  };

  // ---- debts ---------------------------------------------------------------------------------------------------------
  /** What you owe, the biggest first: [{ key, band, ground, gp, name }]. */
  const debts = () => Object.entries(enc()?.debts ?? {})
    .map(([key, gp]) => { const [band, ground] = key.split(':'); return { key, band, ground, gp, name: debtName(band, ground) }; })
    .sort((a, b) => b.gp - a.gp);
  const debtTotal = () => debts().reduce((a, d) => a + d.gp, 0);
  // Raids (build .715, raids.mjs): a debt unpaid for 7 days of game time brings its band to your places once a day.
  const gameNow = () => state.gameNow?.() ?? Date.now();
  /** The debts whose band raids now, biggest first. */
  const raidsDue = (now = gameNow()) => { const e = enc(); return e === undefined ? [] : R.raidsNow(e.debts, e.since, e.raided, now); };
  /** Game ms until debt `key`'s band raids (0: due), undefined for none. */
  const raidIn = (key, now = gameNow()) => { const e = enc(); return e === undefined ? undefined : R.raidIn(e.debts, e.since, e.raided, now, key); };
  /** That day's raid for `key` is done, whether it found anything or not. */
  const raidMark = (key, now = gameNow()) => { const e = enc(); if (e !== undefined && e.debts[key] !== undefined) e.raided = { ...(e.raided ?? {}), [key]: Math.floor(now) }; };
  /** A raid took `gp` toward debt `key`: the debt lowered (gone at 0). What is still owed to that band there. */
  const raidLower = (key, gp) => {
    const e = enc();
    if (e === undefined) return 0;
    e.debts = R.lowerDebt(e.debts, key, gp);
    dateDebts(e);
    redraw();
    return num0(e.debts[key]);
  };
  const num0 = (x) => (Number.isFinite(x) ? x : 0);
  /** Why debts can't be paid off now, or '' when they can: a port or market (where trade works), some GP, no band waiting. */
  const payOffWhy = () => {
    if (debtTotal() <= 0) return 'none';
    if (enc()?.fight != null) return 'band';
    try { if (state.tradeLocked?.() === true) return 'trade'; } catch {}
    if (gpNow() < 1) return 'gp';
    return '';
  };
  /** Pays your debts off with the GP you carry: the biggest first, each whole or as far as it goes. */
  const payOff = () => {
    const e = enc();
    if (e === undefined || payOffWhy() !== '') return 0;
    const r = R.payDebts(e.debts, gpNow());
    gpBy(-r.paid);
    e.debts = r.debts;
    dateDebts(e);
    const left = debtTotal();
    notify(t(left > 0 ? 'MOD_VOY_ENC_DEBT_PAID_PART' : 'MOD_VOY_ENC_DEBT_PAID', { gp: shortNumber(r.paid), left: shortNumber(left) }));
    log(`encounters: paid ${r.paid} GP of debts, ${left} left`);
    redraw();
    return r.paid;
  };

  // ---- shop cards ----------------------------------------------------------------------------------------------------
  /** The kinds of trade place in reach (port, market, city, capital), as trade itself reaches them; all with trade unlocked. */
  const kindsNow = () => {
    try {
      if (state.settings?.trade?.() === false) return D.TRADE_KINDS.slice();
      const rec = state.recordAt?.(state.position?.());
      return D.kindsHere(rec, rec === undefined ? [] : state.knownNeighbours?.(rec) ?? []);
    } catch { return []; }
  };
  /** Why a copy of a shop card can't be bought here and now, or '' (deck-model buyWhy). */
  const buyWhy = (id) => D.buyWhy(id, { owned: enc()?.owned ?? {}, kinds: kindsNow(), gp: gpNow(), qty: bankQty, grade: grade(), busy: enc()?.fight != null });
  /** Buys one copy of a shop card: its GP and goods at your grade, the copy yours for good. */
  const buyCard = (id) => {
    const e = enc();
    if (e === undefined || buyWhy(id) !== '') return false;
    const price = D.priceOf(id, grade());
    gpBy(-price.gp);
    for (const x of price.items) {
      try { game.bank.removeItemQuantity(game.items.getObjectByID(x.id), x.qty, true); } catch (err) { log(`encounters: ${x.id} not taken`, err); }
    }
    e.owned[id] = Math.min(D.COPIES.shop, (e.owned[id] ?? 0) + 1);
    notify(t('MOD_VOY_DECK_SHOP_BOUGHT', { name: t(E.cardKey(id)), n: `${e.owned[id]}`, max: `${D.COPIES.shop}` }));
    log(`encounters: bought ${id} (${e.owned[id]} of ${D.COPIES.shop}) for ${price.gp} GP and ${price.items.map((x) => `${x.qty} ${x.id}`).join(', ')}`);
    redraw();
    return true;
  };

  // ---- Battered and its cures ----------------------------------------------------------------------------------------
  const restPlace = (rec) => rec !== undefined && rec.cloud !== true && Array.isArray(rec.f) && ['port', 'city', 'capital'].some((x) => rec.f.includes(x));
  /** Patch up: 200 food from the stores cures Battered at once. */
  const canPatch = () => (enc()?.battered ?? 0) > 0 && (state.stores?.stores?.()?.food ?? 0) >= R.PATCH_FOOD;
  const patch = () => {
    const e = enc();
    const st = state.stores?.stores?.();
    if (!canPatch() || st === undefined) return false;
    state.stores.set(st.food - R.PATCH_FOOD, st.fuel);
    e.battered = 0;
    e.rest = 0;
    // Patched from the result's own button: its Battered line turns into the cure, so the board no longer says Battered.
    const res = e.fight?.res;
    if (res != null) res.lines = R.patchedLines(res.lines, R.PATCH_FOOD);
    notify(t('MOD_VOY_ENC_PATCHED', { food: `${R.PATCH_FOOD}` }));
    log('encounters: patched up with food');
    render();
    redraw();
    return true;
  };
  // ---- a standing route meets a band with nobody at the screen --------------------------------------------------------
  /** A route's band is answered within this long of the last click or key, or it counts as met while you were away. */
  const UNANSWERED_MS = 5 * 60000;
  let lastInput = 0;
  for (const type of ['pointerdown', 'keydown']) globalThis.document?.addEventListener?.(type, (ev) => { if (ev.isTrusted === true) lastInput = performance.now(); }, true);
  /** When the popup of the band that holds the route's leg came up, by `performance.now()`. */
  let metAt;
  /** When the bands met while away were first found waiting with a route running. */
  let foldAt;
  const playerBack = () => {
    if (state.routes?.running?.() !== true) { foldAt = undefined; return true; }
    foldAt ??= performance.now();
    if (lastInput <= foldAt) return false;
    foldAt = undefined;
    return true;
  };
  /** Game time gone by over an open question while away: nobody is at the screen then, so the clock on the wall says nothing. */
  let metAway = 0;
  const leaveUnanswered = (e) => {
    const f = e.fight;
    if (f === null || f.stage !== 'meet' || f.folk !== undefined || f.cairn !== undefined || state.clock?.onLeg?.() !== true) { metAt = undefined; metAway = 0; return; }
    metAt ??= performance.now();
    if (offlineNow()) metAway += 1000;
    if (metAway < UNANSWERED_MS && (offlineNow() || performance.now() - Math.max(metAt, lastInput) < UNANSWERED_MS)) return;
    metAt = undefined;
    metAway = 0;
    // The bands of a fold go back to wait as they were. The rival only meets you in person: he sails off.
    if (f.away !== undefined) e.away = f.away.parts;
    else if (f.opt.band !== 'rival') e.away = R.awayAdd(e.away, { band: f.opt.band, tier: f.opt.tier, where: f.opt.where, ground: f.ground, toll: f.opt.toll, purse: f.purse });
    e.fight = null;
    view = undefined;
    foldAt = performance.now();
    // Behind another popup (Welcome Back) the band's own has not come up yet: that one stays for the player to read.
    try { if (F.isUp?.() === true) Swal.close(); } catch {}
    asking = false;
    log(`encounters: ${f.opt.band} unanswered, the route sails on; ${e.away.length} waiting`);
    try { state.clock?.encDone?.('away'); } catch (err) { log('encounters: voyage hold failed', err); }
    redraw();
  };
  let lastNow;
  /** Once a second (offline too): rest in a town or port heals Battered; the popup comes back if something closed it. */
  let ticks = 0;
  const tick = () => {
    ticks += 1;
    if (ticks < 20) return;
    ticks = 0;
    const e = enc();
    if (e === undefined) return;
    try { leaveUnanswered(e); } catch (err) { log('encounters: unanswered band failed', err); }
    const now = state.gameNow?.() ?? Date.now();
    const dt = lastNow === undefined ? 0 : Math.max(0, Math.min(now - lastNow, 60000));
    lastNow = now;
    if (e.battered > 0 && state.clock?.running?.() !== true && restPlace(state.recordAt?.(state.position?.()))) {
      e.rest += dt;
      if (e.rest >= R.REST_MS) {
        e.battered = 0;
        e.rest = 0;
        log('encounters: rested, no longer Battered');
        if (!offlineNow()) notify(t('MOD_VOY_ENC_RESTED'));
        redraw();
      }
    }
    if (offlineNow()) return;
    const next = R.afterOffline({ fight: e.fight, away: e.away.length, queuedAt, now: Date.now(), waitMs: AWAY_WAIT_MS });
    if (next === 'wait') return;
    // A standing route sails on while nobody is at the screen: the bands it met wait for the next click or key.
    if (next === 'fold' && !playerBack()) return;
    if (queuedAt > 0) { queuedAt = 0; log('encounters: the shared away popup never opened the fold; it opens now'); }
    if (next === 'open') open();
    else if (next === 'fold') { if (!queueAway()) beginAway(); }
    else if (state.clock?.running?.() !== true) warm();
  };

  // ---- the popup -----------------------------------------------------------------------------------------------------
  // The meet's odds: up to ODDS_N fights played the plain way (about ±3 points), never fewer than ODDS_MIN (about ±5).
  // Played inside the popup's first draw they made one long frame (build .481: up to a second, as a fight costs 0.4 ms
  // or 3 ms in game depending on how long ago the save loaded). Now they are played in slices of a few ms from the
  // moment the popup is asked for, in the wait before it opens; the popup shows what the slices got through, made up
  // to ODDS_MIN at once if they fell short, and the number stays as shown.
  const ODDS_N = 300;
  const ODDS_MIN = 100;
  let odds; // { id, it, tally, value }
  const oddsId = (f) => `${f.opt.seed}:${f.opt.gp}`;
  const oddsFor = (f) => {
    const id = oddsId(f);
    if (odds?.id !== id) odds = { id, it: E.oddsRun(f.opt, ODDS_N), tally: undefined, value: undefined };
    return odds;
  };
  /** Plays fights until `until` (one at least) or the last one. */
  const oddsStep = (run, until) => {
    while (run.value === undefined) {
      const x = run.it.next();
      if (x.done) run.value = x.value; else run.tally = x.value;
      if (performance.now() >= until) break;
    }
  };
  const prepOdds = () => {
    const f = enc()?.fight;
    if (f == null || f.stage !== 'meet') return;
    const run = oddsFor(f);
    const slice = () => {
      if (odds !== run || run.value !== undefined) return;
      oddsStep(run, performance.now() + 8);
      if (run.value === undefined) setTimeout(slice, 16);
    };
    setTimeout(slice, 0);
  };
  /** The meet's odds for `f`: the fights played so far, at least ODDS_MIN of them. */
  const oddsOf = (f) => {
    const run = oddsFor(f);
    while (run.value === undefined && (run.tally?.n ?? 0) < ODDS_MIN) oddsStep(run, 0);
    if (run.value === undefined) run.value = E.oddsOfTally(run.tally);
    return run.value;
  };

  let asking = false;
  const ui = { hint: false, toss: false };
  /** The popup on the open encounter (asked again by the tick if something else closed it). */
  /** `onDone` (the shared away popup's wait) is told once the popup closes, or at once when it can't open. */
  const open = (onDone) => {
    const done = () => { try { onDone?.(); } catch {} };
    if (asking || offlineNow() || enc()?.fight == null) { done(); return; }
    try { settleOver(); } catch (e) { log('encounters: fight not settled', e); }
    asking = true;
    try { state.encounterPractice?.closeForBand?.(); } catch {}
    prepOdds();
    const go = () => {
      if (enc()?.fight == null) { asking = false; done(); return; }
      F.popup({ api, onClosed: () => { asking = false; done(); } });
    };
    try { if (state.whenNoModal) state.whenNoModal(go, true); else go(); } catch (e) { asking = false; done(); log('encounters: popup failed', e); }
  };

  // ---- the shared "While you were away" popup (round 5, with Worker Folks API 13) --------------------------------------
  // Back from offline with bands that met you on the way, the fold waits in Worker Folks' away queue: the game's Welcome
  // Back first, then Worker Folks' moments, then the fold, each after the last closes. Without API 13 it opens on its
  // own as before. Closed unanswered it stays open in the save and comes back on the tick, as always.
  const AWAY_API = 13;
  const AWAY_ID = 'voyage:Bands';
  /** If the queue never opens it (a stuck popup), the fold opens on its own after this long. */
  const AWAY_WAIT_MS = 30 * 60 * 1000;
  let queuedAt = 0;
  const awayApi = () => {
    const a = state.folksApi?.();
    return a !== undefined && Number(a.version) >= AWAY_API && typeof a.awayQueue === 'function' ? a : undefined;
  };
  /** Puts the fold in the shared away queue; false when there is none (it then opens on its own). */
  const queueAway = () => {
    const a = awayApi();
    if (a === undefined) return false;
    let ok = false;
    try {
      ok = a.awayQueue({
        id: AWAY_ID,
        title: () => t('MOD_VOY_ENC_AWAY_TITLE'),
        open: () => new Promise((resolve) => { queuedAt = 0; if (!beginAway(resolve)) resolve(); }),
      }) === true;
    } catch (e) { log('encounters: away queue refused the fold', e); }
    if (ok) { queuedAt = Date.now(); log('encounters: the fold waits in the shared away popup'); }
    return ok;
  };
  ctx.onCharacterLoaded(() => { queuedAt = 0; });
  const render = () => { try { F.render?.(api); } catch (e) { log('encounters: render failed', e); } };
  /** A move or a set-off asked while a band waits: refused, with why. */
  const refuse = () => notify(t('MOD_VOY_ENC_FIRST'), 'danger');

  // ---- dev: the sims in game -----------------------------------------------------------------------------------------
  /**
   * The starter deck at fixed strength against every band, per tier (the Node test's numbers, run in the game's own
   * engine): { band: [win % at tiers 1 to 4] }. n fights each.
   */
  const sim = (n = 300) => {
    const out = {};
    for (const band of Object.keys(E.BANDS)) {
      const where = E.BANDS[band].where === 'sea' ? 'sea' : 'land';
      out[band] = [1, 2, 3, 4].map((tier) => {
        const o = E.odds({ band, tier, deck: E.STARTER, where, cannons: where === 'sea' ? 2 : 0, hull: where === 'sea', gp: 50000, toll: 500, know: [] }, n);
        return Math.round(100 * (o.win + o.fled));
      });
    }
    return out;
  };
  /** One seeded fight played the plain way, its log as words (to read the texts in game). */
  const sample = (band = 'highwaymen', tier = 1, sd = 1) => {
    const where = E.BANDS[band]?.where === 'sea' ? 'sea' : 'land';
    const s = E.autoFight({ band, tier, seed: sd, deck: E.STARTER, where, gp: 50000, toll: 2500, know: [], tilt: tilt() });
    return { over: s.over, rounds: s.round, log: s.log.map(line) };
  };
  /** Meets a band here and now (dev): `band` or a random one of the ground, `tier` 1 to 4, `where` land or sea. */
  const meetNow = (band, tier = 1, where) => {
    const w = where ?? (E.BANDS[band]?.where === 'sea' ? 'sea' : 'land');
    const e = enc();
    if (e === undefined || e.fight !== null) return 'an encounter is open already, or no save';
    if (band !== undefined && !E.bandsOf(w).includes(band)) return `${band} is not met ${w === 'sea' ? 'at sea' : 'on land'}`;
    const hexGp = 40 * tier;
    return begin({ where: w, tier: Math.max(1, Math.min(4, tier)), ground: w === 'sea' ? 'BeginningPort' : 'highlands' }, hexGp, band) ? `${band ?? 'a band'} met` : 'not met';
  };

  /** Bands met as if you were away (dev): `n` of them on the ground you stand on (a tier 1 at least), folded on the next tick. */
  const awayNow = (n = 3, where = 'land') => {
    const e = enc();
    if (e === undefined) return 'no save';
    for (let i = 0; i < n; i++) {
      const tier = 1 + Math.floor(Math.random() * 4);
      meetAway({ where, tier, ground: where === 'sea' ? 'BeginningPort' : 'highlands' }, 40 * tier);
    }
    return `${e.away.length} band(s) waiting`;
  };
  /** A debt (dev): `gp` owed to `band` on `ground`. */
  const oweNow = (gp = 1000, band = 'highwaymen', ground = 'highlands') => {
    const e = enc();
    if (e === undefined || E.BANDS[band] === undefined) return 'no save, or no such band';
    e.debts = R.owe(e.debts, { [R.debtKey(band, ground)]: gp });
    dateDebts(e);
    redraw();
    return e.debts;
  };
  /** Debts' dates moved back `days` of game time (dev), last raids too: `ageDebts(7)` makes every debt's raid due. */
  const ageDebts = (days = 7) => {
    const e = enc();
    if (e === undefined) return 'no save';
    const ms = Math.max(0, days) * 24 * 3600 * 1000;
    for (const key of Object.keys(e.since ?? {})) e.since[key] -= ms;
    for (const key of Object.keys(e.raided ?? {})) e.raided[key] -= ms;
    redraw();
    return { since: e.since, raided: e.raided };
  };

  /** The rival (dev): 'out', 'next', 'cards' n, 'reset', or his record. */
  const rivalDev = (what, n) => {
    const e = enc();
    if (e === undefined) return 'no save';
    if (what === 'out') e.rival = e.rival.beaten > 0 ? { ...e.rival, seaMet: e.rival.seaAt + V.RETURN_AFTER } : { ...e.rival, seaMet: Math.max(e.rival.seaMet, V.FIRST_AFTER) };
    else if (what === 'next') rivalNext = true;
    else if (what === 'cards') e.rival = { ...e.rival, cards: E.RIVAL_GAINS.slice(0, Math.max(0, Math.min(E.RIVAL_GAINS.length, n ?? 0))) };
    else if (what === 'reset') e.rival = V.cleanRival({}, E);
    redraw();
    return { ...e.rival, out: V.isOut(e.rival), backIn: V.backIn(e.rival), bounty: V.bountyOf(e.rival), deck: V.deckOf(e.rival, E), next: rivalNext };
  };

  // ---- practice fights: what a pick would face and cost, read from the real rules, nothing written ---------------------
  const practiceCost = (p) => {
    const { toll, gp } = tollAt({ where: p.where, tier: p.tier, ground: '' }, p.band, 0);
    return { gp, toll, purse: R.purseOf(p.where, p.tier), stake: R.stakeOf(toll, gp) };
  };
  const practiceKit = (p) => ({ kit: kitOpt(p.where, p.tier, true), strength: strengthFor(p.where, p.tier), roll: R.bandRoll(Math.random()), seed: seed(), know: enc().tricks.slice() });

  const api = {
    practiceCost, practiceKit,
    text, line, levels, tilt, grade, has, sim, sample, E, R, L,
    debts, debtTotal, payOffWhy, payOff, debtName, isSea, raidsDue, raidIn, raidMark, raidLower, ageDebts, rival: () => enc()?.rival, rivalDev,
    /** The rival captain for the board and the Journal: his record, whether he sails, his bounty and deck; undefined without a save. */
    rivalView: () => { const r = enc()?.rival; return r === undefined ? undefined : { ...r, out: V.isOut(r), backIn: V.backIn(r), bounty: V.bountyOf(r), deck: V.deckOf(r, E) }; }, awayNow, oweNow, kindsNow, buyWhy, buyCard, bankQty, deckNow, shortSupplies,
    /** The offline summary's line: how many bands wait on your return ('' for none). */
    awayNote: () => { const n = enc()?.away?.length ?? 0; return n === 0 ? '' : t(n === 1 ? 'MOD_VOY_ENC_AWAY_NOTE_ONE' : 'MOD_VOY_ENC_AWAY_NOTE', { n: `${n}` }); },
    enc, fight, ui, placeOf, roll, rollFolk, rollCourier, moved, act, saleGp: lootGp,
    courierMet: () => (enc()?.fight?.folk?.courier === true ? enc().fight.folk : undefined),
    /** The band dealing a wound right now, for a cairn's guard: { band, ground, tier }, or undefined. */
    killer: () => killing,
    /** The walking Folk the open encounter met ({ id, name, pack }), or undefined: yours, or none open. */
    folkMet: () => enc()?.fight?.folk,
    /** The hexes still ahead of that Folk's walk: none on its road's last hex, where Run costs no time. */
    folkAhead: (id) => state.walks?.hexesAhead?.(id) ?? 0,
    /**
     * The cards of your deck you may lend a Folk you send (6c), each once, in the deck's order: [{ id, name, suit }],
     * and the one to offer first (the last one lent while it is still in your deck).
     */
    lendables: () => {
      if (enc() === undefined) return { cards: [], first: undefined };
      const cards = [...new Set(deckNow())].filter((id) => D.lendable(id, E)).map((id) => ({ id, name: t(E.cardKey(id)), suit: E.CARDS[id].suit ?? 'curse' }));
      const last = enc().lent;
      return { cards, first: cards.some((c) => c.id === last) ? last : cards[0]?.id };
    },
    /** The card lent to a Folk sent now, offered first next time. */
    rememberLent: (id) => { const e = enc(); if (e !== undefined && D.lendable(id, E)) e.lent = id; },
    /** A Folk's own deck for the road (rank and travel traits), without the lent card. */
    folkDeckOf: (f) => D.folkDeck({ tier: f?.tier, traits: f?.traits ?? [] }, E), autoRound, startFight, pay, run, autoResolve, take, pressOn, close,
    canPatch, patch, tick, open, refuse, warm, meetNow, rareNext, strengthFor, oddsOf,
    D, V, have, ownsItem, charmsNow, shipNow, kitLocked, redraw, notify,
    /** The hull wear a run at sea costs (%). */
    runWear: () => EM.seaRunWear(S.WEAR.deep),
    /** Whether an encounter is open (a band met, its result not yet read). */
    fightOpen: () => enc()?.fight != null,
    guardFight,
    /** A rare card for a treasure's prize (round 6): yours, and its name; undefined when none could be given. */
    giveCard: () => {
      const e = enc();
      if (e === undefined) return undefined;
      const c = L.DROP_CARDS[Math.random() < 0.5 ? 0 : 1];
      e.owned[c] = Math.min(99, (e.owned[c] ?? 0) + 1);
      return t(E.cardKey(c));
    },
    force: () => { forced = true; return 'the next hex that can meet a band does'; },
    bandName: (id) => t(E.bandKey(id)),
    offline: offlineNow,
  };
  state.encounters = api;
  log(`encounters: models loaded (${Object.keys(E.CARDS).length} cards, ${Object.keys(E.BANDS).length} bands)`);
  return api;
}
