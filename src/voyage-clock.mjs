// The ship's clock (phase 5a): travel takes time. The game side; the rules are in clock-model.mjs.
//
// A voyage is the Voyage skill's active action (voyage-skill.mjs gives the class activeTick, isActive and stop): the
// game saves it as the active action, ticks it online and in the offline catch-up (Game.tick), and stops it like any
// skill. Each hex of the route is one action: when its timer runs out the character steps onto it through an ordinary
// one-step Cartography.movePlayer (setup.mjs's patch), so the hex is paid exactly as an instant move (GP, stores, hull
// wear, light, its Voyage XP). Stopping keeps the hexes reached. On arrival the chain of choices starts the first that
// can start, through the game's own start methods ("On arrival, do this": travel never leaves you idle).
//
// Ways in: the map's Travel (a Set off popup with the time, the costs and the arrival choices) and the planner's Set
// off (planner.mjs calls setOff). With the "Timed travel" setting off everything is phase 4's instant travel.
//
// Starting something else mid-voyage asks first (the user, 18 Oct 2026): Game.idleChecker refuses the start and a
// popup offers to drop anchor; on yes the voyage stops and the start is tried again where the game allows it.

const SWAL_CLASS = { popup: 'voyage-ui', confirmButton: 'btn btn-success m-1', cancelButton: 'btn btn-outline-info m-1' };
const STARTABLE = ['melvorD:Woodcutting', 'melvorD:Mining', 'melvorD:Fishing', 'melvorD:Thieving', 'melvorD:Astrology', 'melvorAoD:Archaeology'];
const ARCHAEOLOGY_ID = 'melvorAoD:Archaeology';
const COOKING_ID = 'melvorD:Cooking';
const FIREMAKING_ID = 'melvorD:Firemaking';
const HARVESTING_ID = 'melvorItA:Harvesting';
/** Skills a standing route starts by their recipe (Harvesting: its vein). Alt. Magic is left out: its spells use up an item you choose. */
const RECIPE_SKILLS = ['melvorD:Smithing', 'melvorD:Crafting', 'melvorD:Fletching', 'melvorD:Runecrafting', 'melvorD:Herblore', 'melvorD:Summoning', COOKING_ID, FIREMAKING_ID, HARVESTING_ID];
const CARTOGRAPHY_ID = 'melvorAoD:Cartography';

export function install(ctx, { state, C, W, model, storesModel: S, shipModel, rules, terrainMod, helpLayout, shortNumber, log }) {
  const t = (key, vars) => (vars === undefined ? getLangString(key) : templateLangString(key, vars));
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const { bandHead } = helpLayout;
  const num = (n) => numberWithCommas(Math.floor(n));
  const skill = () => state.voyageSkill?.();
  const usable = () => { const s = skill(); return s !== undefined && s.futureRaw === undefined; };
  /** Timed travel applies: the setting on and the skill's save usable. */
  const on = () => usable() && state.settings.timedTravel?.() !== false;
  state.timed = on;
  state.clockNow = () => {
    try { return C.clockNow({ offline: game._isInOnlineLoop === false, info: game._offlineInfo, now: Date.now() }); } catch { return Date.now(); }
  };
  const offlineNow = () => { try { return game._isInOnlineLoop === false; } catch { return false; } };
  /**
   * The game clock (build .421): the save's `gameMs`, moved C.TICK_MS by every tick the game runs (gameTick, first in
   * the skill's passive tick). Durations run on it: careening, tent builds, Folks walking, the weather and the storm
   * wait. Ticks spent online from a time bank move it like offline ones; a paused game stops it. The real clock
   * (state.clockNow) keeps the hour of day and the times shown.
   */
  state.gameNow = () => {
    const s = skill();
    if (s === undefined || s.futureRaw !== undefined) return state.clockNow();
    if (!(s.record.gameMs > 0)) {
      let lastTick;
      try { lastTick = game.tickTimestamp; } catch {}
      s.record.gameMs = C.gameClockSeed({ offline: offlineNow(), info: game._offlineInfo, lastTick, now: Date.now() });
    }
    return s.record.gameMs;
  };
  const gameTick = () => { const s = skill(); if (s !== undefined && s.futureRaw === undefined) s.record.gameMs = state.gameNow() + C.TICK_MS; };
  /** A moment on the game clock read on the real one (night falls by the real hour). */
  state.realAt = (ms) => ms - state.gameNow() + state.clockNow();
  const cart = () => game.cartography;
  const map = () => cart()?.activeMap;
  const hexAt = (q, r) => { try { return map()?.getHex(new HexCoords(q, r)); } catch { return undefined; } };
  // The two maps (the world map and the Abyss) share coordinates: a voyage, its name's hex, a receipt and a storm wait
  // keep the map they are on (`m: 'abyss'`, none on the world map), and a voyage is sailed on its own map only.
  const mOf = (x) => (x?.m === 'abyss' ? 'abyss' : undefined);
  const mapPart = (m) => (m === 'abyss' ? { m: 'abyss' } : {});
  const shownM = () => state.mapM?.();
  /** The game hex of { q, r } on map `m`, or undefined (that map not there: Into the Abyss turned off). */
  const hexOn = (q, r, m) => {
    try {
      const wm = m === shownM() ? map() : m === 'abyss' ? state.abyss?.map : cart()?.worldMaps.getObjectByID('melvorAoD:Melvor');
      return wm?.getHex(new HexCoords(q, r));
    } catch { return undefined; }
  };
  /** True when the voyage is on the map shown: one on the other map is ended where it stands (it never crosses). */
  const onItsMap = (v) => mOf(v) === shownM();
  const at = (hex) => { try { const o = hex.to_oddq(); return `(${o.col},\u00a0${o.row})`; } catch { return `(${hex?.q},\u00a0${hex?.r})`; } };
  const notify = (text, kind = 'success') => {
    try {
      if (kind === 'danger') game.notifications.createErrorNotification('voyage:clock', text);
      else game.notifications.createSuccessNotification('voyage:clock', text, ctx.getResourceUrl('assets/icon.webp'));
    } catch {}
  };

  // ---- the voyage record -------------------------------------------------------------------------------------------
  // The save holds it (v15 `voyage`); cleaned once when the record object changes (a load), then kept as is.
  let seen;
  const cur = () => {
    const s = skill();
    if (s === undefined || s.futureRaw !== undefined) return null;
    const raw = s.record.voyage ?? null;
    if (raw !== seen) { const v = C.cleanVoyage(raw); s.record.voyage = v; seen = v; }
    return s.record.voyage;
  };
  const setVoyage = (v) => { const s = skill(); if (s === undefined) return; s.record.voyage = v; seen = v; };
  const ending = () => { const s = skill(); return s === undefined ? null : C.cleanEnding(s.record.ending); };
  const setEnding = (e) => { const s = skill(); if (s !== undefined) s.record.ending = e; };

  // ---- steps and their times ---------------------------------------------------------------------------------------
  const hullOf = (kind) => (kind === 'ship' ? state.ship?.big?.() : state.ship?.boat?.())?.hull;
  const vesselOf = (kind) => (kind === 'ship' ? state.ship?.big?.() : state.ship?.boat?.());
  /** The vessels worn below 50% now (the flat mechanics): a voyage keeps the list it set off with (`worn`). */
  const wornNow = () => ['boat', 'ship'].filter((k) => (shipModel?.wornTime?.(vesselOf(k)) ?? 1) > 1);
  // A worn hull sails each hex a quarter longer; `worn` fixes which, so a voyage's schedule stays as it set off.
  // The gear's pace (gear.mjs): a factor on every hex's time.
  // The skill tree (Into the Abyss): land hexes walked and sea hexes sailed each their own factor.
  const treeTime = () => { try { const e = state.tree?.effects?.(); return e === undefined ? { walkX: 1, sailX: 1 } : { walkX: state.tree.T.walkFactor(e), sailX: state.tree.T.sailFactor(e) }; } catch { return { walkX: 1, sailX: 1 }; } };
  const timeOpts = (worn = wornNow()) => ({ hullOf, mountSpeed: state.land?.speed?.() ?? 1, slowOf: (kind) => (worn.includes(kind) ? shipModel?.WORN_TIME ?? 1 : 1), pace: state.gear?.pace?.() ?? 1, ...treeTime() });
  /** A message popup's picture during a voyage (build .259): what carries you now, the hull at sea, the mount on land. */
  const herePicture = () => {
    const res = (file) => ctx.getResourceUrl(`assets/${file}`);
    try {
      const rec = state.recordAt?.(map()?.playerPosition);
      if (rec !== undefined && (rec.t === 'water' || rec.t === 'shoal' || state.ship?.hauled?.() !== undefined)) return res(`hull_${hullOf(state.ship?.inVessel?.() === 'ship' ? 'ship' : 'boat') ?? 'dinghy'}.webp`);
      return state.land?.mediaOf?.(state.land.mount()) ?? res('marker_traveller_figure.webp');
    } catch { return res('icon.webp'); }
  };
  const { mark, marked } = helpLayout;
  const capFirst = (s) => (typeof s === 'string' ? s.charAt(0).toUpperCase() + s.slice(1) : s);
  /** The game path (destination first) of walk[from..to], with the ship's modes for each step. */
  const pathOf = (walk, from, to) => {
    const path = [];
    const modes = [];
    for (let i = to; i >= from; i--) {
      const h = hexAt(walk[i].q, walk[i].r);
      if (h === undefined) return undefined;
      path.push(h);
      if (i > from) modes.push(walk[i].m);
    }
    if (modes.some((m) => m !== undefined)) path.voyageModes = modes;
    return path;
  };
  /** The steps (ship.stepsOf) of a game path, a hop's straight-line length added for the clock. */
  const stepsOf = (path) => {
    const steps = state.ship?.stepsOf?.(path) ?? [];
    for (let i = 0; i < steps.length; i++) {
      if (steps[i].fastTravel) { try { steps[i].dist = terrainMod.hexDistance(path[path.length - 1 - i], path[path.length - 2 - i]); } catch {} }
    }
    return steps;
  };
  // The portage (the Abyss): a road hex a vessel is hauled over (ship.stepsOf `portage`) takes the haul's own time
  // (ship-model PORTAGE), whatever the ground, mount, gear, weather or wind; every other step is the clock model's.
  // These three stand in for C.stepMs, C.stepTicksAt and C.routeTicks everywhere in this file.
  const stepMsOf = (s, o) => (s?.portage === true ? shipModel?.portageTerms?.(s.vessel)?.ms ?? C.stepMs(s, o) : C.stepMs(s, o));
  const stepTicksAt = (s, o, at, windFn, stormFn, i) => (s?.portage === true ? C.ticksOf(stepMsOf(s, o)) : C.stepTicksAt(s, o, at, windFn, stormFn, i));
  const routeTicks = (steps, o, t0, windFn, stormFn) => {
    const out = [];
    let at = Number.isFinite(t0) ? t0 : 0;
    let i = -1;
    for (const s of steps ?? []) {
      i += 1;
      const n = stepTicksAt(s, o, at, windFn, stormFn, i);
      out.push(n);
      at += n * C.TICK_MS;
    }
    return out;
  };
  /** The wind's factor on a sailed step begun at `ms` (phase 5c-2, weather.mjs); undefined with the weather off. */
  const windOf = () => (state.weather?.windOn?.() === true ? state.weather.windFactor : undefined);
  /** The storms in the schedule (phase 5c-3, weather.mjs stormStep): with Timed travel on and the weather's storms. */
  const stormOf = () => (state.weather?.stormsOn?.() === true ? state.weather.stormStep : undefined);
  /** A storm's wear factor on a hex now: the skill tree may cut it. */
  const stormWear = () => { try { const e = state.tree?.effects?.(); return e === undefined ? C.STORM_WEAR : state.tree.T.stormMult(C.STORM_WEAR, e); } catch { return C.STORM_WEAR; } };
  /**
   * The schedule of a route begun at `t0`: { steps, ticks (of each step), storms: [{ i, ms (when you enter it), push,
   * to (the side pushed to) }] }. Each sea step takes the wind blowing as it begins (phase 5c-2). Whether a step meets a
   * storm is decided here, once: its time is in the ticks and its wear on the step (`storm`), wherever the storm drifts.
   */
  const scheduleOf = (path, o, t0) => {
    const steps = stepsOf(path);
    const so = stormOf();
    const storms = [];
    const watch = so === undefined ? undefined : (s, ms, i) => {
      const r = so(s, ms, i);
      if (r !== undefined) storms.push({ i, ms, push: r.push, ...(r.push && Number.isInteger(r.storm?.toward) ? { to: r.storm.toward } : {}) });
      return r;
    };
    const ticks = routeTicks(steps, o, t0, windOf(), watch);
    // Steps tell no map, so the storms asked for are the shown map's: a route on the other one keeps its own.
    if (so !== undefined && state.mOf?.(path[0]) === shownM()) {
      const wear = stormWear();
      for (const s of steps) delete s.storm;
      for (const x of storms) steps[x.i].storm = wear;
    }
    return { steps, ticks, storms };
  };
  const stormsSaved = (storms) => storms.map((x) => (x.to === undefined ? [x.i] : [x.i, x.to]));
  /** The steps of a route set off `wait` ms from now, each with the storm it will meet (the planner's pricing). */
  const stepsAhead = (path, wait = 0) => scheduleOf(path, timeOpts(), state.gameNow() + wait).steps;
  let ticksMemo;
  /**
   * Ticks of each step of the voyage (index i: from walk[i] to walk[i + 1]), as fixed when it set off (`st`). A voyage
   * saved before the schedule was kept gets it now, once.
   */
  const stepTicks = (v) => {
    if (v.st !== undefined) return v.st;
    if (ticksMemo?.v === v) return ticksMemo.ticks;
    // A tow (5b part two) sails at the towing ship's pace, every hex alike.
    if (v.tow !== undefined) {
      ticksMemo = { v, ticks: v.walk.slice(1).map(() => C.ticksOf(state.adrift?.towMs?.(v.tow.kind) ?? 3 * 60000)) };
      return ticksMemo.ticks;
    }
    const path = pathOf(v.walk, 0, v.walk.length - 1);
    if (path === undefined) return v.walk.slice(1).map(() => C.ticksOf(C.LAND_MS));
    const plan = scheduleOf(path, timeOpts(v.worn), v.began);
    v.st = plan.ticks;
    v.sm = stormsSaved(plan.storms);
    return v.st;
  };
  /** Which steps of a voyage's walk are fast-travel hops (index i: walk[i] to walk[i + 1]), read once per voyage. */
  let hopMemo;
  const hopsOf = (v) => {
    if (hopMemo?.v === v && hopMemo.n === v.walk.length) return hopMemo.hops;
    let hops = [];
    try { const path = v.tow === undefined ? pathOf(v.walk, 0, v.walk.length - 1) : undefined; if (path !== undefined) hops = stepsOf(path).map((s) => s.fastTravel === true); } catch (e) { log('hops not read', e); }
    hopMemo = { v, n: v.walk.length, hops };
    return hops;
  };
  /** The hexes behind a voyage: a run from port to port counts its whole length, not one ("1 hex in 14m"). */
  const hexesGone = (v) => {
    let n = v.at;
    try {
      if (hopsOf(v).slice(0, v.at).includes(true)) n = stepsOf(pathOf(v.walk, 0, v.walk.length - 1)).slice(0, v.at).reduce((a, s) => a + C.stepHexes(s), 0);
    } catch (e) { log('hexes not counted', e); }
    return n;
  };
  /** Ticks still to go: the timer in progress, the steps after it and, in the fog, the surveys still to make. */
  const ticksToGo = (v) => {
    let n = C.ticksLeft(v, stepTicks(v));
    // Surveying before a step: the timer is a survey's, so the step's own time is still to come.
    if (v.fog === true) n += (state.fog?.ticksLeft?.(v) ?? 0) + (v.sv.length > 0 ? (stepTicks(v)[v.at] ?? 0) : 0);
    return n;
  };
  const msLeft = (v) => ticksToGo(v) * C.TICK_MS;

  // ---- what to start on arrival ------------------------------------------------------------------------------------
  const skillById = (id) => { try { return game.skills.getObjectByID(id); } catch { return undefined; } };
  const actionOf = (sk, id) => { try { return sk?.actions?.getObjectByID(id); } catch { return undefined; } };
  const areaById = (id) => { try { return game.combatAreas.getObjectByID(id) ?? game.slayerAreas.getObjectByID(id); } catch { return undefined; } };
  const dungeonById = (id) => { try { return game.dungeons.getObjectByID(id); } catch { return undefined; } };
  /**
   * A combat or slayer area, where one monster is picked (selectMonster). The game's combatAreas also holds its
   * dungeons, strongholds and Abyss depths, each started its own way: not one of these.
   */
  const isFightArea = (area) => {
    try {
      if (area === undefined || areaById(area.id) !== area) return false;
      return ![game.dungeons, game.strongholds, game.abyssDepths].some((r) => r?.getObjectByID(area.id) === area);
    } catch { return false; }
  };
  const monsterById = (id) => { try { return game.monsters.getObjectByID(id); } catch { return undefined; } };
  /** The action a running skill is doing now, if it has one to name. */
  const currentOf = (a) => {
    try {
      if (a.activeTrees instanceof Set) return [...a.activeTrees][0];
      return a.selectedRock ?? a.activeFish ?? a.currentNPC ?? a.studiedConstellation ?? a.currentDigSite ?? a.selectedRecipe ?? undefined;
    } catch { return undefined; }
  };
  /** What you are doing now, as a choice for "what you were doing", or undefined. */
  const doingNow = () => {
    const a = game.activeAction;
    if (a === undefined || a === skill()) return undefined;
    try {
      if (a === game.combat) {
        const area = a.selectedArea;
        if (area === undefined) return undefined;
        if (dungeonById(area.id) === area) return { k: 'dungeon', area: area.id };
        const m = a.selectedMonster;
        return m === undefined || !isFightArea(area) ? undefined : { k: 'resume', area: area.id, monster: m.id };
      }
      if (typeof GatheringSkill !== 'undefined' && a instanceof GatheringSkill && a.id !== CARTOGRAPHY_ID) {
        const x = currentOf(a);
        return { k: 'resume', skill: a.id, ...(x?.id !== undefined ? { action: x.id } : {}) };
      }
    } catch (e) { log('current action not read', e); }
    return undefined;
  };
  const labelOf = (c) => {
    try {
      switch (c.k) {
        case 'skill': { const sk = skillById(c.skill); const a = actionOf(sk, c.action); return t('MOD_VOY_CLOCK_DO_SKILL', { skill: sk?.name ?? c.skill, name: a?.name ?? c.action }); }
        case 'fight': return t('MOD_VOY_CLOCK_DO_FIGHT', { name: monsterById(c.monster)?.name ?? c.monster, area: areaById(c.area)?.name ?? c.area });
        case 'dungeon': return t('MOD_VOY_CLOCK_DO_DUNGEON', { name: dungeonById(c.area)?.name ?? c.area });
        case 'resume': {
          if (c.area !== undefined) return t('MOD_VOY_CLOCK_DO_WERE', { what: t('MOD_VOY_CLOCK_DO_FIGHT', { name: monsterById(c.monster)?.name ?? c.monster, area: areaById(c.area)?.name ?? c.area }) });
          const sk = skillById(c.skill);
          const a = actionOf(sk, c.action);
          return t('MOD_VOY_CLOCK_DO_WERE', { what: a === undefined ? (sk?.name ?? c.skill) : t('MOD_VOY_CLOCK_DO_SKILL', { skill: sk?.name ?? c.skill, name: a.name }) });
        }
        default: return '';
      }
    } catch { return ''; }
  };
  const mediaOf = (c) => {
    try {
      if (c.k === 'skill') return actionOf(skillById(c.skill), c.action)?.media ?? skillById(c.skill)?.media;
      if (c.k === 'fight' || (c.k === 'resume' && c.monster !== undefined)) return monsterById(c.monster)?.media;
      if (c.k === 'dungeon') return dungeonById(c.area)?.media;
      return skillById(c.skill)?.media;
    } catch { return undefined; }
  };
  /** A choice in words with icons (the user, 21 Oct 2026): the skill's before its name, the item's before the item. */
  const chainIco = (src) => (src ? `<img class="voyage-chain-ico" src="${esc(src)}" alt="">` : '');
  const labelHtml = (c) => {
    try {
      const sk = c.skill !== undefined ? skillById(c.skill) : undefined;
      const a = sk !== undefined && c.action !== undefined ? actionOf(sk, c.action) : undefined;
      if ((c.k === 'skill' || (c.k === 'resume' && c.area === undefined)) && sk !== undefined) {
        const what = a === undefined ? `${chainIco(sk.media)}${esc(sk.name)}`
          : marked(t, 'MOD_VOY_CLOCK_DO_SKILL', {}, { skill: `${chainIco(sk.media)}${esc(sk.name)}`, name: `${chainIco(a.media)}${esc(a.name)}` });
        return c.k === 'resume' ? marked(t, 'MOD_VOY_CLOCK_DO_WERE', {}, { what }) : what;
      }
      return `${chainIco(mediaOf(c))}${esc(labelOf(c))}`;
    } catch { return esc(labelOf(c)); }
  };
  /** The Folk a start of this skill would go to (Worker Folks), or undefined: then it is yours. */
  const folkOn = (skillId) => { if (!state.folksGuarded || skillId === undefined) return undefined; try { return state.folksApi?.()?.workerOf?.(skillId); } catch { return undefined; } };
  /**
   * A kept reason (`wk` its language key, `wl` a level, `wp` a hex) said in the player's language now; `c` the choice it
   * is about. Undefined without a key, or when the choice's skill or action is gone: the text kept stands.
   */
  const reasonText = (x, c) => {
    if (x?.wk === undefined) return undefined;
    try {
      const sk = c?.skill === undefined ? undefined : skillById(c.skill);
      const a = c?.action === undefined ? undefined : actionOf(sk, c.action);
      if ((c?.skill !== undefined && sk === undefined) || (c?.action !== undefined && a === undefined)) return undefined;
      const area = c?.area === undefined ? undefined : c.k === 'dungeon' ? dungeonById(c.area) : areaById(c.area);
      const g = x.wp === undefined ? undefined : hexOn(x.wp.q, x.wp.r, mOf(x.wp));
      if (x.wp !== undefined && g === undefined) return undefined;
      return t(x.wk, { skill: sk?.name ?? '', level: `${x.wl ?? ''}`, name: a?.name ?? area?.name ?? '', realm: a?.realm?.name ?? '', at: g === undefined ? '' : nameOfHex(g) });
    } catch { return undefined; }
  };
  /** Why a choice can't start where you stand now, a reason for reasonText, or undefined (asked quietly: no popup, no toast). */
  const whyNot = (c) => {
    const why = (wk, wl) => ({ wk, ...(wl === undefined ? {} : { wl }) });
    try {
      const sk = c.skill !== undefined ? skillById(c.skill) : undefined;
      if (c.skill !== undefined) {
        if (sk === undefined) return why('MOD_VOY_CLOCK_WHY_GONE');
        if (!sk.isUnlocked) return why('MOD_VOY_PLAN_REFUSE_LEVEL', 1);
        if (rules.isGated(c.skill) && state.active() && state.rateAt(c.skill) === 0) return why('MOD_VOY_CLOCK_WHY_HERE');
        const a = c.action !== undefined ? actionOf(sk, c.action) : undefined;
        if (c.action !== undefined && a === undefined) return why('MOD_VOY_CLOCK_WHY_GONE');
        if (a !== undefined) {
          // A realm not yet open (the game refuses it without a word), or the other map's action (an Eternal
          // constellation kept in a plan to a world-map port).
          if (a.realm?.isUnlocked === false) return why('MOD_VOY_CLOCK_WHY_REALM');
          const mapOf = state.abyss?.mapOfAction?.(a);
          if (mapOf !== undefined && mapOf !== state.abyss.here()) return why('MOD_VOY_CLOCK_WHY_ZONE');
          if ((a.level ?? 0) > sk.level) return why('MOD_VOY_PLAN_REFUSE_LEVEL', a.level);
          if ((a.abyssalLevel ?? 0) > (sk.abyssalLevel ?? 0)) return why('MOD_VOY_PLAN_REFUSE_ABYSSAL', a.abyssalLevel);
          if (STARTABLE.includes(c.skill) && state.zonesOn?.() && state.zoneTable?.skills?.[c.skill]?.actions?.[a.id] !== undefined
            && !(state.zoneActionsHere?.(c.skill) ?? []).includes(a)) return why('MOD_VOY_CLOCK_WHY_ZONE');
          if (c.skill === ARCHAEOLOGY_ID) {
            if (state.active() && state.digLocked?.(a)) return why('MOD_VOY_CLOCK_WHY_AREA');
            if (!sk.canExcavate(a)) return why('MOD_VOY_PLAN_REFUSE_DIG');
          }
        }
        return undefined;
      }
      const area = c.k === 'dungeon' ? dungeonById(c.area) : areaById(c.area);
      if (area === undefined) return why('MOD_VOY_CLOCK_WHY_GONE');
      if (state.combatLocked?.(area)) return why('MOD_VOY_CLOCK_WHY_AREA');
      if (!game.checkRequirements(area.entryRequirements ?? [])) return why('MOD_VOY_PLAN_REFUSE_AREA');
      return undefined;
    } catch (e) { log('arrival check failed', e); return undefined; }
  };
  const isRunning = (skillId, a) => {
    try {
      switch (skillId) {
        case 'melvorD:Woodcutting': return game.woodcutting.activeTrees.has(a) && game.woodcutting.isActive;
        case 'melvorD:Mining': return game.mining.isActive && game.mining.selectedRock === a;
        case 'melvorD:Fishing': return game.fishing.isActive && game.fishing.activeFish === a;
        case 'melvorD:Thieving': return game.thieving.isActive && game.thieving.currentNPC === a;
        case 'melvorD:Astrology': return game.astrology.isActive && game.astrology.studiedConstellation === a;
        case ARCHAEOLOGY_ID: return game.archaeology.isActive && game.archaeology.currentDigSite === a;
        case COOKING_ID: return game.cooking.isActive && game.cooking.activeRecipe === a;
        case HARVESTING_ID: { const sk = skillById(skillId); return sk.isActive && sk.selectedVein === a; }
        default: { const sk = RECIPE_SKILLS.includes(skillId) ? skillById(skillId) : undefined; return sk !== undefined && sk.isActive && sk.selectedRecipe === a; }
      }
    } catch { return false; }
  };
  /**
   * Starts a recipe skill on recipe `a`: true, or 'materials' when its costs are not in the bank. The game's create
   * buttons are not pressed: on a phone, picking a recipe scrolls the page the player is on, and a short bank toasts.
   */
  const startRecipe = (sk, a) => {
    if (isRunning(sk.id, a)) return true;
    if (sk.id === HARVESTING_ID) { sk.onVeinClick(a); return isRunning(sk.id, a); }
    if (sk.isActive && !sk.stop()) return false;
    if (sk.id === COOKING_ID) { sk.onRecipeSelectionClick(a); sk.activeCookingCategory = a.category; }
    else if (sk.id === FIREMAKING_ID) sk.selectLog(a);
    else if (sk.selectedRecipe !== a) {
      sk.selectedRecipe = a;
      sk.selectedRecipeInRealm?.set(a.realm, a);
      sk.renderQueue.selectedRecipe = true;
      sk.render();
    }
    if (!sk.getCurrentRecipeCosts().checkIfOwned()) return 'materials';
    sk.start();
    return isRunning(sk.id, a);
  };
  /** Starts a choice through the game's own buttons' methods; true when it runs afterwards. */
  const start = (c) => {
    if (c.k === 'fight' || (c.k === 'resume' && c.monster !== undefined)) {
      const area = areaById(c.area);
      const m = monsterById(c.monster);
      if (area === undefined || m === undefined) return false;
      game.combat.selectMonster(m, area);
      return game.activeAction === game.combat;
    }
    if (c.k === 'dungeon') {
      const d = dungeonById(c.area);
      if (d === undefined) return false;
      game.combat.selectDungeon(d);
      return game.activeAction === game.combat;
    }
    const sk = skillById(c.skill);
    if (sk === undefined) return false;
    const a = c.action !== undefined ? actionOf(sk, c.action) : undefined;
    if (a !== undefined && STARTABLE.includes(c.skill)) {
      if (isRunning(c.skill, a)) return true;
      switch (c.skill) {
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
        case ARCHAEOLOGY_ID: game.archaeology.startDigging(a); break;
        default: return false;
      }
      return isRunning(c.skill, a);
    }
    if (a !== undefined && c.k === 'skill' && RECIPE_SKILLS.includes(c.skill)) return startRecipe(sk, a);
    // Any other skill restarts with the selection it kept (a recipe, a spell).
    if (typeof sk.start !== 'function') return false;
    sk.start();
    return game.activeAction === sk && sk.isActive === true;
  };
  /** Runs the chain after arrival: the first choice that starts (`go`); the ones that could not, with their reasons. */
  const runChain = (chain) => {
    const failed = [];
    // A reason borrowed from the planner may start lower case ("the area's entry requirements aren't met.").
    const fail = (c, name, why) => failed.push({ name, why: capFirst(reasonText(why, c) ?? t(why.wk)), c, ...why });
    for (const c of chain) {
      // A start would go to the Folk holding the skill and switch its work: skipped, with no line of its own; when
      // nothing starts, "nothing could start" stands for it (build .587, the user).
      if (folkOn(c.skill) !== undefined) continue;
      const name = labelOf(c);
      const why = whyNot(c);
      if (why !== undefined) { fail(c, name, why); continue; }
      let ok = false;
      try { ok = start(c); } catch (e) { log('arrival start failed', e); }
      if (ok === true) return { started: name, go: c, failed };
      fail(c, name, { wk: 'MOD_VOY_CLOCK_WHY_REFUSED' });
    }
    return { started: '', failed };
  };
  // ---- a standing route's work (routes.mjs) --------------------------------------------------------------------------
  /** Starts a route's work where you stand: undefined when it runs, else why not ({ wk, wl? }, words by reasonText). */
  const startWork = (c) => {
    if (folkOn(c.skill) !== undefined) return { wk: 'MOD_VOY_ROUTE_WHY_FOLK' };
    if (c.skill === undefined && offlineNow() && game.settings?.enableOfflineCombat === false) return { wk: 'MOD_VOY_ROUTE_WHY_OFFLINE' };
    const why = whyNot(c);
    if (why !== undefined) return why;
    let ok = false;
    try { ok = start(c); } catch (e) { log('route work failed to start', e); }
    return ok === true ? undefined : { wk: ok === 'materials' ? 'MOD_VOY_ROUTE_WHY_MATERIALS' : 'MOD_VOY_CLOCK_WHY_REFUSED' };
  };
  /** Why a work could not start at `dest` as things are now, in words, or ''. */
  const workRefusal = (dest, c) => {
    const before = state.posOverride;
    try {
      state.posOverride = dest;
      const why = whyNot(c);
      return why === undefined ? '' : capFirst(reasonText(why, c) ?? t(why.wk));
    } catch (e) { log('route work not asked', e); return ''; } finally { state.posOverride = before; }
  };
  /** A Folk works this skill now, in words, or '': the route would pass the stop by until it is given back. */
  const workHeld = (c) => (folkOn(c.skill) === undefined ? '' : t('MOD_VOY_ROUTE_WHY_FOLK'));
  /** What a recipe set here would still need, in words, or '': its materials are not in the bank now (an earlier stop may bring them). */
  const workLack = (c) => {
    try {
      const sk = c.k === 'skill' && RECIPE_SKILLS.includes(c.skill) ? skillById(c.skill) : undefined;
      const a = sk === undefined ? undefined : actionOf(sk, c.action);
      if (a === undefined) return '';
      const enough = sk.id === FIREMAKING_ID ? game.bank.getQty(a.log) > 0 : typeof sk.getRecipeCosts !== 'function' || sk.getRecipeCosts(a).checkIfOwned();
      return enough ? '' : t('MOD_VOY_ROUTE_LACK');
    } catch (e) { log('route materials not read', e); return ''; }
  };
  /** A work's own name (without its skill), its level for sorting, and where a fight is. */
  const partsOf = (c) => {
    if (c.k === 'fight') return { name: monsterById(c.monster)?.name ?? c.monster, level: 0, note: areaById(c.area)?.name ?? '' };
    if (c.k === 'dungeon') return { name: dungeonById(c.area)?.name ?? c.area, level: 0, note: '' };
    const a = actionOf(skillById(c.skill), c.action);
    return { name: a?.name ?? c.action, level: (a?.level ?? 0) + (a?.abyssalLevel ?? 0) * 1000, note: '' };
  };
  /** How a route's work stands: { running, fight, dungeon, between (no monster stands before you) }. */
  const workNow = (c) => {
    try {
      if (c.skill !== undefined) return { running: isRunning(c.skill, actionOf(skillById(c.skill), c.action)), fight: false, dungeon: false, between: false };
      const cb = game.combat;
      const dungeon = c.k === 'dungeon';
      const running = game.activeAction === cb && cb.selectedArea?.id === c.area && (dungeon || cb.selectedMonster?.id === c.monster);
      const gap = cb.spawnTimer?.isActive === true;
      return { running, fight: true, dungeon, between: dungeon ? gap && cb.areaProgress === 0 : gap };
    } catch (e) { log('route work not read', e); return { running: false, fight: false, dungeon: false, between: false }; }
  };
  /** An ending's words in the player's language now (a language switch says them again); the texts kept without a choice. */
  const startedNow = (e) => (e.go === undefined ? e.started : labelOf(e.go) || e.started);
  const couldNotText = (f) => t('MOD_VOY_CLOCK_COULD_NOT', { name: f.c === undefined ? f.name : labelOf(f.c) || f.name, why: capFirst(reasonText(f, f.c) ?? f.why) });
  const plainEnd = (s) => String(s).replace(/\.$/, '');
  const whyNow = (e) => (e.how === 'adrift' ? t(`MOD_VOY_ADRIFT_WHY_${e.why.toUpperCase() || 'FOOD'}`) : plainEnd(reasonText(e) ?? e.why));

  /**
   * The choices for a voyage to `dest` (a game hex): the action that brought you (`first`), what you are doing now,
   * then what works there (its fights and the zoned resources at or below your level), asked as if you stood there.
   * [{ choice, label, media }]; the first `first` and the doing-now come first.
   */
  /** `here` false: no choices of the place itself (an unknown destination, build .234), only first and now. */
  /** `recipes` true (a standing route's stop): the place's recipes too, nothing you are doing now, and no limit. */
  const optionsFor = (dest, first, here = true, recipes = false) => {
    const out = [];
    // "What you were doing" stands for the same action as a pick of it: one of the two is enough.
    const sameAs = (a, b) => C.sameChoice(a, b) || (a.skill !== undefined && a.skill === b.skill && a.action !== undefined && a.action === b.action)
      || (a.monster !== undefined && a.monster === b.monster && a.area === b.area);
    const add = (c) => {
      const cc = C.cleanChoice(c);
      if (cc === undefined || out.some((o) => sameAs(o.choice, cc))) return;
      out.push({ choice: cc, label: labelOf(cc), media: mediaOf(cc), ...(recipes ? partsOf(cc) : {}) });
    };
    if (first !== undefined) add(first);
    const now = recipes ? undefined : doingNow();
    if (now !== undefined) add(now);
    if (!here) return out;
    const before = state.posOverride;
    try {
      state.posOverride = dest;
      // A dungeon there is one pick, the dungeon (user report, 3 Nov 2026: a dungeon planned, then the map's Travel,
      // and the Set off popup had lost it: each of its monsters was offered as a fight instead). Strongholds and Abyss
      // depths are left out: they start their own way.
      for (const area of state.combatHere?.() ?? []) {
        if (dungeonById(area.id) === area) { add({ k: 'dungeon', area: area.id }); continue; }
        if (!isFightArea(area)) continue;
        const seen = new Set();
        for (const m of area.monsters ?? []) { if (m !== undefined && !seen.has(m.id)) { seen.add(m.id); add({ k: 'fight', area: area.id, monster: m.id }); } }
      }
      for (const id of STARTABLE) {
        const sk = skillById(id);
        if (sk === undefined || !sk.isUnlocked) continue;
        if (rules.isGated(id) && state.active() && state.rateAt(id) === 0) continue;
        for (const a of state.zoneActionsHere?.(id) ?? []) add({ k: 'skill', skill: id, action: a.id });
      }
      // The dig sites in reach there that can dig now (a map with charges, a tool picked).
      for (const site of state.digSitesHere?.() ?? []) if (game.archaeology.canExcavate(site)) add({ k: 'skill', skill: ARCHAEOLOGY_ID, action: site.id });
      for (const id of recipes ? RECIPE_SKILLS : []) {
        const sk = skillById(id);
        if (sk === undefined || !sk.isUnlocked) continue;
        if (rules.isGated(id) && state.active() && state.rateAt(id) === 0) continue;
        for (const a of sk.actions?.allObjects ?? []) { const c = { k: 'skill', skill: id, action: a.id }; if (whyNot(c) === undefined) add(c); }
      }
    } catch (e) { log('arrival options failed', e); } finally { state.posOverride = before; }
    return recipes ? out : out.slice(0, 40);
  };

  // ---- setting off -------------------------------------------------------------------------------------------------
  const nameOfHex = (hex) => {
    try {
      const poi = hex.pointOfInterest;
      if (poi !== undefined && poi.isDiscovered) return poi.name;
      const rec = state.recordAt?.(hex);
      return rec === undefined ? at(hex) : `${getLangString(terrainMod.recKey(rec))} ${at(hex)}`;
    } catch { return at(hex); }
  };
  /**
   * A voyage's, ending's or receipt's name as shown (build .703): said again from its hex (`nameAt`) in the player's
   * language, since the text kept is in the language of the day it was written; the text when it has no hex (the
   * planner's pick, a tow's port, anything saved before .703) or the hex is gone.
   */
  const nameNow = (x) => {
    const p = x?.nameAt;
    if (p === undefined) return x?.name ?? '';
    try { const g = hexOn(p.q, p.r, mOf(p)); const nm = g === undefined ? '' : nameOfHex(g); return nm || x.name; } catch { return x.name ?? ''; }
  };
  /**
   * What the game charges for a path, `{ gp, ap, topUp, steps }` (land.mjs travelPrice: the mounts' cut, and on the
   * Abyss its pieces first, GP for the hexes they don't cover). Without it, the game's GP.
   */
  const priceOf = (path) => {
    const p = state.travelPrice?.(path);
    if (p !== undefined) return p;
    let gp = 0;
    try { gp = cart().getTravelCosts(path).getCurrencyQuantityArray().reduce((sum, { currency, quantity }) => sum + (currency === game.gp ? quantity : 0), 0); } catch {}
    return { gp, ap: 0, topUp: 0, steps: [] };
  };
  /** GP the game charges for a path (Cartography.getTravelCosts, the mounts' cut included). */
  const gpOf = (path) => priceOf(path).gp;
  /** GP of step `i` of a game path (steps run from the start; the path from the destination back). */
  const stepGpOf = (path, i) => {
    const a = path[path.length - 2 - i];
    const b = path[path.length - 1 - i];
    return a === undefined || b === undefined ? 0 : gpOf([a, b]);
  };
  /** The price as words: "1,500 Abyssal Pieces + 2M GP", either part alone when the other is nothing. */
  const priceText = ({ gp = 0, ap = 0 }) => {
    const apc = state.apCurrency?.();
    const parts = [];
    if (ap > 0) parts.push(t('MOD_VOY_PRICE_COIN', { n: shortNumber(ap), coin: apc?.name ?? '' }));
    if (gp > 0 || parts.length === 0) parts.push(t('MOD_VOY_PRICE_COIN', { n: shortNumber(gp), coin: game.gp.name }));
    return parts.join(t('MOD_VOY_PRICE_PLUS'));
  };
  /**
   * The route's numbers for the Set off popup and the planner: { hexes, land, sea, ms, gp, ap, topUp, hungryGp,
   * hungryAp, plan } (plan: stores; `ap` the Abyssal Pieces, `topUp` the Abyss hexes paid in GP for want of them;
   * `hungryGp`/`hungryAp` the surcharge of the hexes it plans walked hungry, on top of `gp`/`ap`).
   */
  const routeInfo = (path, split) => {
    const o = timeOpts();
    // Set off now, in the winds ahead (phase 5c-2); `calm` what it would take with none, `stepMs` each step's time.
    const t0 = state.gameNow();
    // The storms the route meets (phase 5c-3): each stormy sea hex with when you enter it, for "Storm ahead".
    const { steps, ticks, storms } = scheduleOf(path, o, t0);
    const so = stormOf();
    const stepMs = ticks.map((n) => n * C.TICK_MS);
    const ms = stepMs.reduce((a, b) => a + b, 0);
    // `calm`: no wind; the storms are counted apart (the wind's saving is the wind's alone).
    const calm = routeTicks(steps, o, 0).reduce((a, b) => a + b, 0) * C.TICK_MS;
    const stormMs = so === undefined ? 0 : ms - routeTicks(steps, o, t0, windOf()).reduce((a, b) => a + b, 0) * C.TICK_MS;
    const sea = steps.filter((s) => s.sea || s.hop > 0).length;
    let plan;
    // Priced on the schedule's own steps: the storms you will meet wear the hull, not the ones over the way now.
    try { const st = state.stores; if (st?.enabled?.() === true && path.length > 1) plan = { steps, plan: st.priceSteps(st.stores(), steps, path[0]) }; } catch (e) { log('route plan failed', e); }
    // A route that loads before leaving or on the way can't be paid from the stores as they are: priced with its
    // loadings, so the popup never leaves out the food, the fuel and the wear.
    if (plan?.plan?.ok === false && split?.ok === true) {
      const walk = [...path].reverse();
      try { plan.plan = C.splitPlan(state.stores.stores(), split, (h, from, to) => state.stores.priceSteps(h, steps.slice(from, to), walk[to])) ?? plan.plan; } catch (e) { log('loaded route plan failed', e); }
    }
    // Each hungry step pays its share in the coin the whole path's price paid it in (the Abyss: pieces or GP).
    const price = priceOf(path);
    let hungry = { gp: 0, ap: 0 };
    try { hungry = S.hungryRouteCost((i) => price.steps[i] ?? { gp: stepGpOf(path, i), ap: 0 }, plan?.plan?.hungry ?? []); } catch (e) { log('hungry GP failed', e); }
    // A fast-travel hop is named as the plan names it, never as a sea or land hex (the UI/UX review, 7 Dec 2026).
    const hops = steps.filter((s) => s.fastTravel).length;
    const sailed = steps.filter((s) => !s.fastTravel && (s.sea || s.hop > 0)).length;
    // The portage (the Abyss): the road hexes a vessel is hauled over, counted among the land hexes.
    const portage = steps.filter((s) => s.portage === true).length;
    return { steps, hexes: steps.reduce((a, s) => a + C.stepHexes(s), 0), land: steps.length - sea, sea, hops, sailed, walked: steps.length - hops - sailed, portage, ms, calm, stepMs, gp: price.gp, ap: price.ap, topUp: price.topUp, hungryGp: hungry.gp, hungryAp: hungry.ap, plan, storms, stormMs };
  };
  /** The stores and the hulls now, as priceSteps takes them. */
  const haveNow = () => {
    const sh = state.ship;
    const hulls = sh?.boat?.() == null || sh.enabled?.() !== true ? {} : sh.big?.() != null ? { conds: { boat: sh.cond('boat'), ship: sh.cond('ship') } } : { cond: sh.cond('boat') };
    return { ...state.stores.stores(), ...hulls };
  };
  /**
   * The first step a timed voyage would be refused at, or undefined: a voyage moves hex by hex, so every sea hex on the
   * way (not the last alone, as in one instant move) must leave the food and the hull for the way ashore from there.
   * `steps` in walking order, `walk` their game hexes (the start first), `have` as haveNow. The refusal is priceSteps's,
   * `at` the step.
   */
  const hexRefusal = (steps, walk, have) => {
    const st = state.stores;
    if (st?.enabled?.() !== true) return undefined;
    // Light burns only what a way leaves over: it never refuses a hex, so none is bought here.
    const hold = state.lightHold;
    state.lightHold = Number.MAX_VALUE;
    try {
      let h = have;
      for (let i = 0; i < steps.length; i++) {
        const p = st.priceSteps(h, [steps[i]], walk[i + 1]);
        if (!p.ok) return { ...p, at: i };
        h = { ...h, food: p.food, fuel: p.fuel, ...(p.cond === undefined ? {} : { cond: p.cond }), ...(p.conds === undefined ? {} : { conds: p.conds }) };
      }
      return undefined;
    } finally { state.lightHold = hold; }
  };
  /** hexRefusal of a game path set off now, as far as its first stop to load (`loads`, walk indexes). */
  const pathRefusal = (path, loads = [], steps = stepsAhead(path)) => {
    const to = Math.min(steps.length, ...loads);
    return hexRefusal(steps.slice(0, to), [...path].reverse(), haveNow());
  };
  /** Says why a voyage would stop at sea at step `p.at` of `path` (hexRefusal); any other refusal is the stores' own. */
  const refuseShort = (p, path, steps) => {
    if (p.why !== 'ashore' && p.why !== 'hullAshore') { state.stores.refuse({ steps: steps.slice(0, p.at + 1), plan: p }, path.slice(path.length - 2 - p.at)); return; }
    const food = p.why === 'ashore';
    const along = `<b>${hexes(p.at + 1)}</b>`;
    const hull = `<b>${state.ship?.hullName?.(state.ship.vessel(p.vessel ?? 'boat')) ?? ''}</b>`;
    SwalLocale.fire({
      title: t(food ? 'MOD_VOY_STORES_REFUSE_TITLE' : 'MOD_VOY_STORES_REFUSE_HULL_TITLE'),
      html: helpLayout.msgHtml([food ? t('MOD_VOY_CLOCK_SHORT_FOOD', { hexes: along, need: `<b class="text-danger">${num(p.reserve)}</b>` })
        : t('MOD_VOY_CLOCK_SHORT_HULL', { hexes: along, hull, need: `<b class="text-danger">${p.reserve}</b>` }),
      t(food ? 'MOD_VOY_STORES_REFUSE_HINT_SEA' : 'MOD_VOY_STORES_REFUSE_HULL_HINT')]),
      imageUrl: ctx.getResourceUrl(`assets/${food ? 'ship_stores' : 'hull_condition'}.webp`),
      ...helpLayout.MSG_IMAGE,
      confirmButtonText: t('MOD_VOY_BUTTON_OK'),
      didRender: state.popupDidRender,
      customClass: typeof createSwalCustomClass === 'function' ? createSwalCustomClass(SWAL_CLASS) : SWAL_CLASS,
    });
  };
  /** True when `path` (game order) leaves from where you stand, on the map you are on. */
  const startsHere = (path) => {
    const here = map()?.playerPosition;
    const from = path[path.length - 1];
    return here !== undefined && from !== undefined && here.q === from.q && here.r === from.r && state.mOf?.(from) === state.mOf?.(here);
  };
  /** How long the route takes set off now, wind and storms counted. */
  const routeMs = (path) => routeTicks(stepsOf(path), timeOpts(), state.gameNow(), windOf(), stormOf()).reduce((a, b) => a + b, 0) * C.TICK_MS;
  /**
   * For a route search that weighs time: `ms(prev, next, mode, g)` is the step into `next` begun `g` ms after setting
   * off, by the voyage's own formula; `floor` the least any hex can take. Each edge's step is read once per search.
   */
  /** Running free (the skill tree) with the wind behind: the factor the search floor's best wind takes on top. */
  const bestRunning = () => { try { const e = state.tree?.effects?.(); return e === undefined ? 1 : state.tree.T.windFactor(e, 1); } catch { return 1; } };
  const routePricer = () => {
    const o = timeOpts();
    const wind = windOf();
    const storm = stormOf();
    const t0 = state.gameNow();
    const seen = new Map();
    const stepOf = (prev, next, mode) => {
      const kind = mode.hop ?? (mode.m === 'ship' ? 'ship' : 'boat');
      const key = `${prev.q},${prev.r}>${next.q},${next.r}|${kind}`;
      let s = seen.get(key);
      if (s === undefined) {
        const path = [next, prev];
        path.voyageModes = [mode];
        s = stepsOf(path)[0];
        seen.set(key, s);
      }
      return s;
    };
    return {
      floor: C.fastestHexMs([hullOf('boat'), hullOf('ship')], { ...o, bestWind: C.BEST_WIND * bestRunning() }),
      ms: (prev, next, mode, g) => stepTicksAt(stepOf(prev, next, mode), o, t0 + g, wind, storm) * C.TICK_MS,
    };
  };
  // ---- waiting out a storm (the flat mechanics; the user, 21 Oct 2026: the wind alone never made a wait pay) ---------
  /**
   * When the route set off now meets a storm (a plain voyage from where you stand, Timed travel and storms on): the
   * first set-off within C.STORM_WAIT_MAX_MS whose route meets none, { at (that moment on the game clock), waitMs, ms
   * (the trip then), total (both) }; else undefined. Any vessel: a storm wears every hull alike.
   */
  const stormWait = (path, info) => {
    try {
      const so = stormOf();
      if (so === undefined || !(info?.storms?.length > 0)) return undefined;
      const steps = stepsOf(path);
      const o = timeOpts();
      const t0 = state.gameNow();
      let ms = 0;
      const waitMs = C.stormWaitMs(info.storms.length, (w) => {
        let n = 0;
        const ticks = routeTicks(steps, o, t0 + w, windOf(), (st, at, i) => { const r = so(st, at, i); if (r !== undefined) n += 1; return r; });
        if (n === 0) ms = ticks.reduce((a, b) => a + b, 0) * C.TICK_MS;
        return n;
      });
      return waitMs === undefined ? undefined : { at: t0 + waitMs, waitMs, ms, total: waitMs + ms };
    } catch (e) { log('storm wait failed', e); return undefined; }
  };
  const redrawPage = () => { try { const sk = skill(); if (sk !== undefined) sk.renderQueue.page = true; } catch {} };
  /**
   * The voyage waiting out a storm: { path, name, chain, loads, until (the game clock), from: { q, r }, depart? (what a
   * planned trip still has to do as it sets off: `load` here first, the rest is planner.mjs departed's) }. The save
   * keeps it as `waiting` (build .386: a reload dropped the wait without a word): the path as a walk of { q, r, m }
   * like a voyage's, read back into map hexes when the page is next ticked.
   */
  let waiting;
  const waitWalkOf = (path) => {
    const modes = path.voyageModes;
    return path.map((h, i) => (i === path.length - 1 || modes?.[i] === undefined ? { q: h.q, r: h.r } : { q: h.q, r: h.r, m: JSON.parse(JSON.stringify(modes[i])) }));
  };
  const waitPathOf = (walk) => {
    const path = walk.map((w) => hexAt(w.q, w.r));
    if (path.some((h) => h === undefined)) return undefined;
    path.voyageModes = walk.map((w) => w.m);
    return path;
  };
  const saveWaiting = () => {
    const s = skill();
    if (s === undefined) return;
    s.record.waiting = waiting === undefined ? null
      : { walk: waitWalkOf(waiting.path), name: waiting.name, chain: waiting.chain ?? [], loads: waiting.loads ?? [], until: waiting.until, from: waiting.from, ...(waiting.depart === undefined ? {} : { depart: waiting.depart }), ...mapPart(mOf(waiting.from)) };
    try { game.scheduleSave(); } catch {}
  };
  let waitingRead = false;
  const readWaiting = () => {
    waitingRead = true;
    const s = skill();
    const w = s?.record?.waiting;
    if (w === null || w === undefined) return;
    try {
      // A wait saved on the other map is dropped: its path is read on the map shown.
      const path = Array.isArray(w.walk) && w.walk.length >= 2 && mOf(w) === shownM() ? waitPathOf(w.walk) : undefined;
      if (path !== undefined && typeof w.name === 'string' && Number.isFinite(w.until) && w.from !== null && typeof w.from === 'object') {
        waiting = { path, name: w.name, chain: Array.isArray(w.chain) ? w.chain : [], loads: Array.isArray(w.loads) ? w.loads : [], until: w.until, from: { q: w.from.q, r: w.from.r, ...mapPart(mOf(w)) },
          ...(w.depart !== null && typeof w.depart === 'object' && !Array.isArray(w.depart) ? { depart: w.depart } : {}) };
        return;
      }
    } catch (e) { log('the saved storm wait could not be read', e); }
    s.record.waiting = null;
  };
  const waitStorm = (path, name, chain, wait, loads = [], depart) => {
    const from = map()?.playerPosition;
    if (from === undefined) return;
    waiting = { path, name, chain, loads, until: wait.at, from: { q: from.q, r: from.r, ...mapPart(state.mOf?.(from)) }, ...(depart === undefined ? {} : { depart }) };
    saveWaiting();
    notify(t('MOD_VOY_STORM_WAITING', { name, time: duration(Math.max(0, wait.at - state.gameNow())) }), 'info');
    redrawPage();
  };
  const cancelWait = (quiet = false) => {
    if (waiting === undefined) return false;
    waiting = undefined;
    saveWaiting();
    if (!quiet) notify(t('MOD_VOY_STORM_WAIT_CANCELLED'), 'info');
    redrawPage();
    return true;
  };
  /** True when a voyage along `path` can leave now: berths, careening, the stores hex by hex to its first stop, the fare. */
  const canLeave = (path, loads) => {
    const steps = stepsAhead(path);
    if (state.crew?.berthRefusal?.(steps) !== undefined || state.ship?.careenRefusal?.(steps) !== undefined) return false;
    return pathRefusal(path, loads, steps) === undefined && gpOf(path) <= game.gp.amount;
  };
  // A wait that ended while you were away, for Welcome Back: its lines, and whether the voyage set off. The game asks for
  // the voyage's own lines only when the catch-up began on it, so a voyage begun in the middle is told from here.
  let waitAway = { lines: [], sailed: false };
  const tellWait = (text, kind) => {
    if (!offlineNow()) { notify(text, kind); return; }
    waitAway.lines.push(icon() + (kind === 'danger' ? neg(text) : esc(text)));
  };
  (state.awayTellers ??= []).push(() => {
    const a = waitAway;
    waitAway = { lines: [], sailed: false };
    return a.sailed ? [...a.lines, ...offlineMessages()] : a.lines;
  });
  /** Every passive tick: the clear moment has come, so set off; moved meanwhile, or a voyage begun, the wait is off. */
  const waitTick = () => {
    if (waiting === undefined && !waitingRead) readWaiting();
    if (waiting === undefined) return;
    const pos = map()?.playerPosition;
    if (cur() !== null || pos === undefined || !terrainMod.sameHex(pos, waiting.from)) { cancelWait(true); return; }
    if (state.gameNow() < waiting.until) return;
    // A fight is never cut short for it (build .386: the set-off ran the idle checker and stopped a fight or fishing
    // without a word): the voyage waits, told once; any other action stopped is named.
    let fighting = false;
    try { fighting = game.combat?.isActive === true; } catch {}
    if (fighting) {
      if (waiting.told !== true) { waiting.told = true; tellWait(t('MOD_VOY_STORM_WAIT_FIGHT', { name: waiting.name }), 'info'); }
      return;
    }
    const w = waiting;
    waiting = undefined;
    // Held back (a fight, a hull worn meanwhile), the way may meet a storm again: the wait goes on to the next clear
    // moment, and is called off when there is none.
    let info;
    try { info = routeInfo(w.path); } catch (e) { log('route after the wait failed', e); info = { storms: [] }; }
    const again = info.storms.length > 0 ? stormWait(w.path, info) : undefined;
    if (again !== undefined) { waitStorm(w.path, w.name, w.chain, again, w.loads, w.depart); return; }
    saveWaiting();
    let was;
    try { const a = game.activeAction; was = a !== undefined && a !== skill() ? a.name : undefined; } catch {}
    let ok = false;
    if (info.storms.length === 0) {
      // The plan's loading here first, as its Set off does; then what the trip needs is asked again: the bank, the
      // purse and the hulls have had hours to change.
      if (w.depart?.load === true) loadHere();
      try { ok = canLeave(w.path, w.loads) && setOff({ path: w.path, name: w.name, chain: w.chain, loads: w.loads ?? [] }); } catch (e) { log('set off after the wait failed', e); }
    }
    if (!ok) tellWait(t('MOD_VOY_STORM_WAIT_FAILED', { name: w.name }), 'danger');
    else {
      if (offlineNow()) waitAway.sailed = true;
      if (w.depart !== undefined) { try { state.planner?.departed?.(w.depart); } catch (e) { log('plan hand-over after the wait failed', e); } }
      if (was !== undefined && was !== '') tellWait(t('MOD_VOY_STORM_WAIT_STOPPED', { name: w.name, action: was }), 'info');
    }
    redrawPage();
  };
  const hexes = (n) => t(n === 1 ? 'MOD_VOY_CLOCK_HEX_ONE' : 'MOD_VOY_CLOCK_HEX_MANY', { count: `${n}` });
  /**
   * "Storm ahead" in the Set off popup (phase 5c-3, the canvas's board 4): when you meet the first storm on the route,
   * how many hexes you sail in storms, the wear and pushes, and the time they add (already in Takes).
   */
  const stormHtml = (info) => {
    const list = info?.storms ?? [];
    if (list.length === 0) return '';
    const when = clockAt(Date.now() + Math.max(0, list[0].ms - state.gameNow()));
    const pushes = list.filter((x) => x.push).length;
    const vars = { time: when, hexes: hexes(list.length), extra: duration(Math.max(60000, info.stormMs ?? 0)), n: `${pushes}`, ...(state.weather?.hintVars?.() ?? {}) };
    return `<div class="voyage-storm-ahead"><i class="fa fa-bolt" aria-hidden="true"></i><span>${bandHead('MOD_VOY_STORM_AHEAD_HEAD')}`
      + `${esc(t(pushes > 0 ? 'MOD_VOY_STORM_AHEAD_PUSH' : 'MOD_VOY_STORM_AHEAD', vars))}</span></div>`;
  };
  /**
   * Pilotage 40 (4.36): the toughest band that can meet you on the way, on land and at sea, counted only on the hexes
   * of an area you know that well; '' with encounters off or nothing known that far.
   */
  const bandHtml = (path) => {
    const P = state.pilotage;
    const E = state.encounters;
    if (P === undefined || E === undefined || E.enc?.() === undefined || !Array.isArray(path)) return '';
    const steps = stepsOf(path);
    const top = { land: 0, sea: 0 };
    for (let j = 0; j < steps.length; j++) {
      const hex = path[path.length - 2 - j];
      if (hex === undefined || !P.seesBandTier(hex)) continue;
      const p = E.placeOf(steps[j], hex);
      if (p !== undefined && p.tier > top[p.where]) top[p.where] = p.tier;
    }
    if (top.land === 0 && top.sea === 0) return '';
    const parts = [];
    if (top.land > 0) parts.push(t('MOD_VOY_PILOT_BANDS_LAND', { n: `${top.land}` }));
    if (top.sea > 0) parts.push(t('MOD_VOY_PILOT_BANDS_SEA', { n: `${top.sea}` }));
    return `<div class="voyage-storm-ahead voyage-pilot-bands"><i class="fa fa-skull-crossbones" aria-hidden="true"></i><span>${bandHead('MOD_VOY_PILOT_BANDS_HEAD')}`
      + `${esc(t('MOD_VOY_PILOT_BANDS', { list: parts.join(t('MOD_VOY_PILOT_BANDS_AND')) }))}</span></div>`;
  };
  // Compact durations everywhere, "72h 0m" / "5m" (the user, build .298; lower case with a space since .301).
  const duration = (ms) => { const d = C.durationText(ms, numberWithCommas); return t(d.key, d.vars); };
  const clockAt = (ms) => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

  /**
   * Starts a voyage along `path` (game order, destination first): { path, name, chain, loads (walk indexes where the
   * route loads the stores), departLoad }. Stops what is running (the game's own idle check). True when under way.
   * `tow` (5b part two, adrift.mjs): { kind, port, find, gp }, a tow out of Adrift; nothing else sets off while Adrift
   * or under tow, and a route that no longer leaves from where you stand is refused.
   */
  const setOff = ({ path, name, chain = [], loads = [], fog, tow, rt }) => {
    const s = skill();
    if (!on() || s === undefined || !Array.isArray(path) || path.length < 2) return false;
    if (tow === undefined && (cur()?.tow !== undefined || state.adrift?.isAdrift?.())) return false;
    if (!startsHere(path)) { log('set off refused: the route starts elsewhere'); return false; }
    const walk = [];
    const modes = path.voyageModes;
    for (let k = 0; k < path.length; k++) {
      const h = path[path.length - 1 - k];
      const m = k === 0 ? undefined : modes?.[path.length - 1 - k];
      walk.push(m === undefined ? { q: h.q, r: h.r } : { q: h.q, r: h.r, m: JSON.parse(JSON.stringify(m)) });
    }
    const fogged = fog !== undefined && state.fog !== undefined;
    // The destination's own name gets its hex, so it is said in the player's language later (build .703).
    // The map of the route (every hex of a path is on one map).
    const m = state.mOf?.(path[0]);
    let nameAt;
    try { if (tow === undefined && name === nameOfHex(path[0])) nameAt = { q: walk[walk.length - 1].q, r: walk[walk.length - 1].r, ...mapPart(m) }; } catch {}
    // The terms (round 7): each vessel's fittings and the duties worked, fixed for the whole voyage, offline included.
    let terms;
    try { terms = tow === undefined ? state.fittings?.liveTerms?.() : undefined; } catch (e) { log('terms failed', e); }
    const v = C.cleanVoyage({ walk, ...mapPart(m), at: 0, left: 1, total: 1, name, nameAt, chain, loads, began: state.gameNow(), xp: s.xp, gp: game.gp.amount, cx: cartXp(), worn: wornNow(), terms,
      ...(fogged ? { fog: true, side: fog.side ?? 0, sv: [] } : {}), ...(tow !== undefined ? { tow } : {}), ...(rt === true ? { rt: 1 } : {}) });
    if (v === null) return false;
    // A stowaway may be hiding aboard for a long crossing (events.mjs): the hex where it climbs out.
    if (v.tow === undefined) { const stw = state.events?.stowRoll?.(v.walk) ?? -1; if (stw > 0) v.stw = stw; }
    const ticks = stepTicks(v);
    v.left = ticks[0] ?? 1;
    if (fogged) {
      // A voyage into the fog surveys first (5b): the first timer is a survey's while there is one to make.
      v.sv = state.fog.queueAt(v, 0);
      if (state.fog.tidy(v) !== undefined) return false;
      if (v.sv.length > 0) v.left = state.fog.actionTicks();
    }
    v.of = v.left;
    v.total = ticks.reduce((a, b) => a + b, 0) + (fogged ? state.fog.ticksLeft(v) + (v.sv.length > 0 ? v.left : 0) : 0);
    const running = cur() !== null;
    if (!running) {
      // The game's own check stops what is running (refused only in Golbin Raid).
      if (game.idleChecker(s)) return false;
    }
    // Changing course ends the voyage under way where it stands (the hexes reached are kept): its receipt as a stop.
    const old = cur();
    if (old !== null) {
      const oldEnd = { name: old.name, nameAt: old.nameAt, how: 'stopped', hexes: hexesGone(old), ms: sailedMs(old), at: state.clockNow(), xp: Math.max(0, s.xp - old.xp) };
      if (old.rt === 1) legEnded(old, oldEnd); else fileReceipt(old, oldEnd);
      spendMove(old);
    }
    // Leaving: the last receipt takes no more cargo pay.
    shutPay();
    setVoyage(v);
    setEnding(null);
    game.activeAction = s;
    game.renderQueue.activeSkills = true;
    try { game.scheduleSave(); } catch {}
    log(`set off for ${name}: ${v.walk.length - 1} hexes, ${Math.round(v.total * C.TICK_MS / 60000)} min, chain ${v.chain.map((c) => c.k).join(',') || 'none'}${fogged ? `, into the fog (side ${v.side})` : ''}${v.tow ? `, towed (${v.tow.kind})` : ''}`);
    changed();
    return true;
  };

  /**
   * `{ gp, ap }` of the steps into hexes surveyed now (a fog route's known part; the fog is paid as it is reached), each
   * step as the whole path's price pays it.
   */
  const knownCostOf = (path) => {
    const p = priceOf(path);
    let gp = 0;
    let ap = 0;
    for (let i = 0; i < path.length - 1; i++) {
      if (!path[i].isFullySurveyed) continue;
      const st = p.steps[path.length - 2 - i];
      if (st === undefined) gp += gpOf([path[i], path[i + 1]]);
      else { gp += st.gp; ap += st.ap; }
    }
    return { gp, ap };
  };
  /**
   * The Set off popup for the map's Travel: time, costs, the arrival choices; Set off starts the voyage. `fog` (5b) is
   * state.fog.estimate of a route through the fog: the surveys' time, the level check and the hexes beside.
   */
  // ---- changing course (the user, 19 Oct 2026: Set off while under way dropped the voyage without a word) ----------
  /** The voyage under way, when `dest` is not its own end: { v, band } to warn with; 'same' when it is. */
  const courseOf = (dest) => {
    const v = cur();
    if (v === null || dest === undefined) return undefined;
    const end = v.walk[v.walk.length - 1];
    if (end.q === dest.q && end.r === dest.r) return 'same';
    const here = map()?.playerPosition;
    const line = marked(t, 'MOD_VOY_CLOCK_CHANGE_WARN', {}, { was: mark.name(nameNow(v)), left: mark.time(duration(msLeft(v))), at: mark.name(here === undefined ? '' : at(here)) });
    const band = `<div class="voyage-clock-change"><i class="fa fa-exclamation-triangle" aria-hidden="true"></i><span>${line}</span></div>`;
    return { v, band, line };
  };
  const alreadyThere = () => { const v = cur(); notify(t('MOD_VOY_CLOCK_ALREADY', { name: nameNow(v), left: duration(v === null ? 0 : msLeft(v)) }), 'info'); };
  /**
   * Runs `go` at once when no voyage is under way; otherwise asks first (a short popup: the band, Change course,
   * Cancel keeps the voyage). The planner's Set off comes here; the map's Travel has the whole Set off popup.
   */
  const changeCourse = (dest, name, go) => {
    if (state.encounters?.fightOpen?.() === true) { state.encounters.refuse(); return; }
    const c = courseOf(dest);
    if (c === undefined) { go(); return; }
    if (c === 'same') { alreadyThere(); return; }
    // A message popup like the others (build .259): what carries you on top, the line centred, the main button first.
    SwalLocale.fire({
      title: marked(t, 'MOD_VOY_CLOCK_CHANGE_TITLE', {}, { name: helpLayout.titleName(name) }),
      html: helpLayout.msgHtml([c.line]),
      imageUrl: herePicture(),
      ...helpLayout.MSG_IMAGE,
      showCancelButton: true,
      confirmButtonText: t('MOD_VOY_CLOCK_CHANGE_BTN'),
      cancelButtonText: t('MOD_VOY_CLOCK_CANCEL'),
      didRender: state.popupDidRender,
      customClass: typeof createSwalCustomClass === 'function' ? createSwalCustomClass(SWAL_CLASS) : SWAL_CLASS,
    }).then((r) => { if (r.isConfirmed && cur() === c.v) go(); });
  };
  /**
   * `extra` (the Plan block's Set off, build .386; the user, 21 Oct 2026: it skipped every check): { name, loads (walk
   * indexes where the route loads the stores; the planner vouches for the stores through its stops), prefer (the arrival
   * pick to put first), started() (after the voyage set off), depart (the same for a voyage that waits out a storm
   * first, in a form the save keeps) }.
   */
  /**
   * A tent you are putting up yourself on the hex you leave: leaving stops it (the work lost, the Tent back to the
   * bank), so Set off says so before you go. '' with none.
   */
  const tentLeftHtml = () => {
    let b;
    try {
      const pos = state.position?.();
      b = pos === undefined ? undefined : state.outposts?.building?.().find((x) => x.you && terrainMod.sameHex(x, pos));
    } catch (e) { log('tent check failed', e); }
    if (b === undefined) return '';
    return `<div class="voyage-storm-ahead voyage-tent-left"><i class="fa fa-campground" aria-hidden="true"></i><span>${bandHead('MOD_VOY_CLOCK_TENT_LEFT_HEAD')}`
      + `${esc(t('MOD_VOY_CLOCK_TENT_LEFT', { time: duration(Math.max(60000, b.left)) }))}</span></div>`;
  };
  const confirmSetOff = (path, original, fog, extra = {}) => {
    // Under tow no other voyage sets off: said now, not after the popup was answered.
    if (cur()?.tow !== undefined) { state.adrift?.refuseUnderTow?.(); return; }
    if (state.encounters?.fightOpen?.() === true) { state.encounters.refuse(); return; }
    const course = courseOf(path[0]);
    if (course === 'same') { alreadyThere(); return; }
    // A crew the vessels have no berths for (phase 6c) goes the old way too: movePlayer says why.
    try { if (state.crew?.berthRefusal?.(stepsOf(path)) !== undefined) { original(); return; } } catch (e) { log('berth check failed', e); }
    // So does a vessel hauled out to careen (the flat mechanics).
    try { if (state.ship?.careenRefusal?.(stepsOf(path)) !== undefined) { original(); return; } } catch (e) { log('careen check failed', e); }
    const info = routeInfo(path, extra.split);
    const pl = info.plan?.plan;
    if (fog !== undefined) {
      // Pay as you reveal: only the known part is checked now; the fog's GP, food and fuel when each hex is reached.
      const known = knownCostOf(path);
      info.gp = known.gp;
      info.ap = known.ap;
      if (info.gp > game.gp.amount) { notify(t('MOD_VOY_FOG_NO_GP', { gp: shortNumber(info.gp) }), 'danger'); return; }
    } else {
      // The stores refuse in their own words; the planner vouches for a route with stops.
      if (extra.loads === undefined && pl !== undefined) {
        if (!pl.ok) { state.stores.refuse(info.plan, path); return; }
        const short = pathRefusal(path, [], info.steps);
        if (short !== undefined) { refuseShort(short, path, info.steps); return; }
      }
      // A trip the purse refuses goes the old way, so the refusal speaks as before.
      if (info.gp > game.gp.amount) { original(); return; }
    }
    // What the popup is about to price: this voyage under way (or none) and the hex the route leaves from.
    const priced = cur();
    const dest = path[0];
    const name = extra.name ?? nameOfHex(dest);
    // A place not known yet (4.15: never surveyed nor charted) tells nothing of what can be done there (the user,
    // build .234: "a gating gap"): only what you were doing, tried on arrival as any pick.
    const known = state.knowledge?.isKnown(dest) !== false;
    const opts = optionsFor(dest, undefined, known);
    // Each arrival pick: its number, its words, the chosen action's icon (redrawn on change), then the game's own
    // dropdown (Bootstrap's data-toggle, as the planner's; the user, build .233: not the browser's select), each choice
    // with its icon. The value sits in a hidden input under the pick's id.
    const NOTHING_ICON = '<i class="fa fa-pause-circle" aria-hidden="true"></i>';
    const pickIcon = (i) => (opts[i]?.media ? `<img src="${esc(opts[i].media)}" alt="">` : NOTHING_ICON);
    const pickLabel = (i) => (i >= 0 && opts[i] !== undefined ? opts[i].label : t('MOD_VOY_CLOCK_DO_NOTHING'));
    const pickFace = (i) => `${opts[i]?.media ? `<img class="voyage-plan-pick-ico" src="${esc(opts[i].media)}" alt="">` : '<i class="fa fa-pause-circle voyage-plan-pick-ico" aria-hidden="true"></i>'}<span>${esc(pickLabel(i))}</span>`;
    // With nothing to pick (an uncharted place) the row says so in words: no dropdown with one choice (.308, scan B-69).
    // Nothing to pick there: one line in the band, not three numbered rows of the same words squeezed into the icon
    // column (the user, 19 Oct 2026: the words broke one letter a line). No inputs: an absent pick reads as -1.
    const select = (id, n, labelKey, pick) => (opts.length === 0
      ? (n === 1 ? `<div class="voyage-clock-pick-none text-muted"><span class="voyage-clock-pick-icon">${NOTHING_ICON}</span><span>${esc(t('MOD_VOY_CLOCK_DO_NOTHING'))}</span></div>` : '')
      : `<div class="voyage-clock-pick"><span class="voyage-clock-pick-num" aria-hidden="true">${n}</span>`
      + `<span class="voyage-clock-pick-label" id="${id}-label">${esc(t(labelKey))}</span><span class="voyage-clock-pick-icon" data-voyage-pick-icon="${id}">${pickIcon(pick)}</span>`
      + helpLayout.dropdownHtml({
        id, labelId: `${id}-label`, face: `<span>${esc(pickLabel(pick))}</span>`, before: `<input type="hidden" id="${id}" value="${pick}">`, attrs: ` data-display="static" data-voyage-dd="${id}"`,
        items: [-1, ...opts.keys()].map((i) => `<a class="dropdown-item pointer-enabled${i === pick ? ' active' : ''}" role="button" data-voyage-dd-for="${id}" data-pick="${i}">${pickFace(i)}</a>`).join(''),
      }) + '</div>');
    // The defaults: what you were doing, if it works there, then the first crafts there. A fight or a dungeon only
    // when it is what you were doing or the plan's pick (build .233: with nothing running, a battle camp's first two
    // fights were picked, and a Combat 10 character landed in one and died).
    const now = doingNow();
    const nowChoice = now === undefined ? undefined : C.cleanChoice(now);
    const isNow = (o) => nowChoice !== undefined && C.sameChoice(o.choice, nowChoice);
    // The planner's own arrival pick goes first (its block's dropdown).
    const preferred = extra.prefer === undefined ? -1 : ([...opts.keys()].find((i) => C.sameChoice(opts[i].choice, extra.prefer)) ?? -1);
    const defaults = [...(preferred >= 0 ? [preferred] : []), ...[...opts.keys()].filter((i) => i !== preferred && folkOn(opts[i].choice.skill) === undefined && ((opts[i].choice.k !== 'fight' && opts[i].choice.k !== 'dungeon') || isNow(opts[i])))].slice(0, 2);
    const moreOn = (defaults[0] ?? -1) >= 0 || opts.length === 0;
    const rule = t('MOD_VOY_CLOCK_ARRIVAL_RULE');
    // Hull wear: the condition now less the condition the plan leaves, per vessel.
    let wear = 0;
    if (pl?.cond !== undefined) wear += Math.max(0, (state.ship?.cond?.('boat') ?? pl.cond) - pl.cond);
    for (const [kind, c] of Object.entries(pl?.conds ?? {})) wear += Math.max(0, (state.ship?.cond?.(kind) ?? c) - c);
    const img = (src, cls = 'voyage-clock-icon') => `<img class="${cls}" src="${esc(src)}" alt="">`;
    const res = (file) => ctx.getResourceUrl(`assets/${file}`);
    // The costs as the Travel Cost box draws them (the user, build .554: "I like the right design, and the left seems
    // unfinished"): one row each, a round lead icon (its words the tooltip), then the amount.
    const costRows = [];
    const lead = (inner, tip) => `<span class="voyage-stores-lead" title="${esc(tip)}">${inner}</span>`;
    const leadImg = (file) => `<img class="voyage-stores-lead-img" src="${esc(res(file))}" alt="">`;
    // Every lead in colour (the user, build .554: "make all of them in color"): an icon in its row's colour.
    const leadFa = (fa, cls = 'voyage-lead-gold') => `<i class="fa ${fa} ${cls}" aria-hidden="true"></i>`;
    // Each cost a labelled cell, two to a row (the UI/UX scan, 15 Dec 2026: "300" and "1.01" alone said nothing); a
    // cell with long words takes the whole row.
    const costRow = (leadHtml, tip, html, cls = '', label = '') => costRows.push(`<div class="voyage-stores-row voyage-clock-cell ${cls}">${lead(leadHtml, tip)}`
      + `${label === '' ? '' : `<span class="voyage-clock-cell-label">${esc(label)}</span>`}<span class="voyage-clock-cell-val">${html}</span></div>`);
    // The GP first, green when you have it and red when not, as the box's first row (the user, build .554: the big
    // figure "does not look the same").
    {
      const hungryGpNow = fog === undefined ? info.hungryGp ?? 0 : 0;
      const gpAll = info.gp + hungryGpNow;
      // The Abyss's pieces (land.mjs travelPrice): their own row, beside the GP; the GP row stays out while the pieces
      // pay for the whole way.
      const apAll = (info.ap ?? 0) + (fog === undefined ? info.hungryAp ?? 0 : 0);
      const apc = apAll > 0 ? state.apCurrency?.() : undefined;
      if (apc === undefined || gpAll > 0) {
        const gpHtml = fog === undefined ? esc(shortNumber(gpAll)) : esc(t('MOD_VOY_FOG_GP', { gp: shortNumber(info.gp) }));
        costRow(`<img class="voyage-stores-lead-img" src="${esc(game.gp.media)}" alt="">`, t('MOD_VOY_STORES_PATH_GP_TIP', { have: shortNumber(game.gp.amount) }),
          `<span class="${game.gp.amount >= gpAll ? 'text-success' : 'text-danger'}">${gpHtml}</span>`, '', game.gp.name);
      }
      if (apc !== undefined) {
        costRow(`<img class="voyage-stores-lead-img" src="${esc(apc.media)}" alt="">`, t('MOD_VOY_TRAVEL_AP_TIP', { have: shortNumber(apc.amount) }),
          `<span class="${apc.amount >= apAll ? 'text-success' : 'text-danger'}">${esc(shortNumber(apAll))}</span>`, '', getLangString('MOD_VOY_AP_NAME'));
      }
    }
    if (pl?.spent !== undefined && fog === undefined) {
      // As the box writes them (the user, build .554): the food's number beside the ration (no "HP": "it's kinda
      // understandable"), fuel the number alone.
      if (Math.floor(pl.spent.food) > 0) costRow(leadImg('ration.webp'), t('MOD_VOY_STORES_PATH_COST_TIP'), esc(num(pl.spent.food)), '', t('MOD_VOY_PLAN_ROW_FOOD')); // the ration in the circle, as fuel
      if (pl.spent.fuel >= 0.005) costRow(leadImg('fuel.webp'), state.stores?.lightTip?.(t('MOD_VOY_STORES_PATH_FUEL_TIP'), pl.light ?? 0) ?? t('MOD_VOY_STORES_PATH_FUEL_TIP'), esc(state.stores?.fuelText?.(pl.spent.fuel) ?? `${Math.round(pl.spent.fuel * 10) / 10}`), '', t('MOD_VOY_PLAN_ROW_FUEL'));
    }
    // The Folks with you (phase 6c): the food and fuel above feed them too.
    const crewN = state.crew?.count?.() ?? 0;
    if (crewN > 0) costRow(leadFa('fa-users'), t('MOD_VOY_CLOCK_COST_CREW_TIP'), esc(t(crewN === 1 ? 'MOD_VOY_CLOCK_COST_CREW_ONE' : 'MOD_VOY_CLOCK_COST_CREW', { count: `${crewN}` })), 'voyage-clock-cell-wide');
    // Each worn hull as the plan writes it, "21% → 0%" in its tones: Set off is never quieter than the plan.
    if (wear > 0 && fog === undefined) {
      const ends = { ...(pl?.cond !== undefined ? { boat: pl.cond } : {}), ...(pl?.conds ?? {}) };
      const worn = Object.entries(ends).filter(([kind, c]) => (state.ship?.cond?.(kind) ?? c) - c > 0);
      const two = state.ship?.big?.() != null;
      for (const [kind, c] of worn) {
        const now = Math.round(state.ship?.cond?.(kind) ?? c);
        const after = Math.max(0, Math.round(c));
        const label = two ? t('MOD_VOY_PLAN_ROW_HULL_OF', { hull: capFirst(state.ship?.hullName?.(state.ship?.vessel?.(kind)) ?? '') }) : t('MOD_VOY_PLAN_ROW_HULL');
        costRow(leadImg('hull_condition.webp'), t('MOD_VOY_STORES_PATH_WEAR_TIP'),
          `<span class="voyage-clock-hull">${now}%<span class="voyage-plan-arrow" aria-hidden="true">→</span><span class="${after <= 0 ? 'text-danger' : after < 50 ? 'text-warning' : ''}">${after}%</span></span>`, '', label);
      }
    }
    // The weather on the way, as the Travel Cost box shows it (the user, build .554: "temperature missing on the
    // right"): the fuel and time above already carry it, the row says why they are high.
    if (fog === undefined) {
      try {
        const wx = state.weather?.wayWords?.(stepsOf(path));
        if (wx !== undefined) {
          costRow(leadFa('fa-thermometer-half', wx.tone || 'voyage-lead-gold'), wx.tip ?? t('MOD_VOY_STORES_PATH_WX_TIP', { season: wx.season }),
            `<b class="${wx.tone}"${wx.head === '' ? '' : ` title="${esc(wx.head)}"`}>${esc(wx.deg)}</b><span class="voyage-wx-sep" aria-hidden="true">◆</span>${wx.fx}`, 'voyage-clock-cell-wide', t('MOD_VOY_WX_PANEL_TITLE'));
        }
      } catch (e) { log('set off weather row failed', e); }
    }
    // Spoilage (4.4b): what the stores lose on the way, the planner's stops counted when it sent the trip.
    let rot;
    try { if (fog === undefined) rot = state.stores?.spoilAhead?.(path, info.stepMs, extra.split); } catch (e) { log('spoil forecast failed', e); }
    // In red, the ration and fuel art with their numbers (rounded as the words are), the words in the tooltip (the user,
    // build .554: "maybe in red, icons and tooltip").
    if (rot !== undefined) {
      const lost = { food: Math.round(rot.food), fuel: Math.round(rot.fuel * 100) / 100 };
      if (lost.food > 0 || lost.fuel > 0) costRow(leadFa('fa-hourglass-half', 'text-danger'), t('MOD_VOY_CLOCK_COST_SPOIL_TIP', { amounts: state.stores.spoilText(rot.food, rot.fuel) }), `<span class="voyage-stores-icons text-danger">${state.stores.amountIcons(lost)}</span>`, '', t('MOD_VOY_PLAN_ROW_SPOIL'));
    }
    // Foraging (build .554): the most the walk could find, never counted in the costs; icons and numbers, green, the
    // words in the tooltip (the user).
    let fa;
    try { if (fog === undefined && pl?.ok !== false) fa = state.stores?.forageAhead?.(path); } catch (e) { log('forage forecast failed', e); }
    if (fa !== undefined) costRow(leadFa('fa-leaf', 'text-success'), state.stores.forageTip(fa), `<span class="voyage-stores-icons text-success">${state.stores.forageIcons(fa)}</span>`, '', t('MOD_VOY_CLOCK_FORAGE'));
    // The route as a strip: land and sea legs in their colours, as long as they take (the user, 18 Oct 2026: "spice it up").
    const o = timeOpts();
    const legs = [];
    const steps = stepsOf(path);
    for (let k = 0; k < steps.length; k++) {
      const st = steps[k];
      // A fog hex is a leg of its own (5b): its survey and its crossing.
      const into = path[path.length - 2 - k];
      const fogged = fog !== undefined && into !== undefined && !into.isFullySurveyed;
      // A haul over the portage is the vessel's time (its hull on the picture, a ship on the strip), not a walk.
      const sea = st.sea || st.hop > 0 || C.SEA_CLASSES.includes(st.cls) || st.portage === true;
      const kind = fogged ? 'fog' : sea ? 'sea' : 'land';
      const ms = (info.stepMs[k] ?? stepMsOf(st, o)) + (fogged ? state.fog.surveyMs(into) : 0);
      const last = legs[legs.length - 1];
      if (last !== undefined && last.kind === kind && last.sea === sea) last.ms += ms; else legs.push({ kind, ms, sea });
    }
    const totalMs = legs.reduce((a, l) => a + l.ms, 0) || 1;
    const strip = '<div class="voyage-clock-strip" aria-hidden="true"><i class="fa fa-circle voyage-clock-strip-start"></i><div class="voyage-clock-strip-legs">'
      + legs.map((l) => `<span class="voyage-clock-strip-${l.kind}" style="flex-grow:${Math.max(1, Math.round(l.ms / 1000))}">${l.ms / totalMs >= 0.12 ? `<i class="fa ${l.kind === 'sea' ? 'fa-ship' : l.kind === 'fog' ? 'fa-binoculars' : 'fa-shoe-prints'}"></i>` : ''}</span>`).join('')
      + '</div><i class="fa fa-map-marker-alt voyage-clock-strip-end"></i></div>';
    // Night or day when you come in (the night setting's hours, 4.23).
    // In the fog the time is the crossing plus the surveys, the hexes beside by the side picked (none at first).
    const sideOf = (w) => fog?.sides?.find((x) => x.width === w);
    const totalFor = (w) => info.ms + (fog === undefined ? 0 : fog.ms + (sideOf(w)?.ms ?? 0));
    const nightAt = (ms) => {
      try { const d = new Date(ms); return state.settings.night?.() !== false && (state.weather?.allNight?.() === true || S.isNight(d.getHours() + d.getMinutes() / 60, state.settings.nightShift?.() ?? 0)); } catch { return false; }
    };
    const arriveIconAt = (ms) => (nightAt(ms) ? '<i class="fa fa-moon text-info mr-1" aria-hidden="true"></i>' : '<i class="fa fa-sun voyage-clock-sun mr-1" aria-hidden="true"></i>');
    const arriveHtml = (w) => { const ms = Date.now() + totalFor(w); return `${arriveIconAt(ms)}${esc(t('MOD_VOY_CLOCK_ARRIVE_AT', { time: clockAt(ms) }))}`; };
    // The wind's share of the time (phase 5c-2, the canvas's board 4: "the wind saves 9 min"), a minute or more.
    const windGain = info.calm - (info.ms - (info.stormMs ?? 0));
    const windHtml = state.weather?.windOn?.() === true && Math.abs(windGain) >= 60000
      ? `<span class="voyage-clock-wind ${windGain > 0 ? 'text-success' : 'text-warning'}"><i class="fa fa-wind mr-1" aria-hidden="true"></i>${esc(t(windGain > 0 ? 'MOD_VOY_WX_WIND_SAVES' : 'MOD_VOY_WX_WIND_ADDS', { time: duration(Math.abs(windGain)) }))}</span>`
      : '';
    const CHIP_FA = { land: 'fa-shoe-prints', sea: 'fa-water', hop: 'fa-ship', haul: 'fa-ship' };
    const chip = (kind, n, key) => (n > 0 ? `<span class="voyage-travel-chip voyage-travel-${kind === 'land' ? 'foot' : 'sail'}"><i class="fa ${CHIP_FA[kind]} mr-1" aria-hidden="true"></i>${esc(t(key, { count: `${n}` }))}</span>` : '');
    const head = (icon, key) => `<div class="voyage-clock-tile-label">${icon}${esc(t(key))}</div>`;
    // The fog (5b): the split of the time, the level check and the hexes beside the route.
    let fogTop = '';
    let fogSplit = '';
    let fogBlock = '';
    if (fog !== undefined) {
      fogTop = `<div class="voyage-fog-sub text-muted"><i class="fa fa-cloud mr-1" aria-hidden="true"></i>${esc(t('MOD_VOY_FOG_SUB', { fog: `${fog.fog}`, hexes: hexes(info.hexes) }))}</div>`;
      fogSplit = `<div class="voyage-fog-split"><div>${esc(t('MOD_VOY_FOG_SPLIT_GO', { time: duration(info.ms) }))}</div>`
        + `<div><b>${esc(t('MOD_VOY_FOG_SPLIT_SURVEY', { time: duration(fog.ms), hexes: hexes(fog.fog) }))}</b></div>`
        + `<div class="voyage-fog-split-side d-none" data-voyage-fog="side-split"></div></div>`;
      const c = fog.check;
      const level = c.need > 0
        ? (c.by >= 0 ? t('MOD_VOY_FOG_LEVEL_REACH', { level: `${c.need}`, n: `${c.at}`, have: `${c.have}`, m: `${c.by}` }) : t('MOD_VOY_FOG_LEVEL_HAVE', { level: `${c.need}`, n: `${c.at}` }))
        : t('MOD_VOY_FOG_LEVEL_OK');
      // A side out of reach is greyed: its reason on hover and in a toast.
      const radio = (w, label, extra, allowed, time) => `<label class="voyage-fog-opt${allowed ? '' : ' voyage-fog-opt-off'}"${allowed ? '' : ` data-why="${esc(extra)}" title="${esc(extra)}"`}><input type="radio" name="voyage-fog-side" value="${w}"${w === 0 ? ' checked' : ''}${allowed ? '' : ' disabled'}>`
        + `<span><b>${esc(label)}</b>${allowed && extra ? `<span class="text-muted">${esc(extra)}</span>` : ''}</span><span class="text-muted voyage-fog-opt-time">${esc(time)}</span></label>`;
      const opts = [radio(0, t('MOD_VOY_FOG_SIDE_NONE'), t('MOD_VOY_FOG_SIDE_NONE_NOTE'), true, duration(totalFor(0)))];
      for (const sd of fog.sides) {
        const label = t(sd.width === 1 ? 'MOD_VOY_FOG_SIDE_ONE' : 'MOD_VOY_FOG_SIDE_MANY', { n: `${sd.width}` });
        if (!sd.allowed) opts.push(radio(sd.width, label, t('MOD_VOY_FOG_SIDE_RANGE', { n: `${sd.width}`, have: `${fog.range}` }), false, '-'));
        else opts.push(radio(sd.width, label, t('MOD_VOY_FOG_SIDE_MORE', { hexes: hexes(sd.hexes) }), sd.hexes > 0, duration(totalFor(sd.width))));
      }
      fogBlock = `<div class="voyage-fog-level"><i class="fa fa-check text-success mr-2" aria-hidden="true"></i><span>${esc(level)}</span></div>`
        + `<div class="voyage-section voyage-fog-side"><div class="voyage-clock-head"><i class="fa fa-binoculars voyage-clock-fa" aria-hidden="true"></i>${esc(t('MOD_VOY_FOG_SIDE_HEAD'))}</div>${opts.join('')}</div>`;
    }
    // Wait out the storm (the flat mechanics): only a plain voyage, set off from where you stand; a band under Storm ahead.
    const wait = fog === undefined && course === undefined ? stormWait(path, info) : undefined;
    const waitHtml = wait === undefined ? '' : `<div class="voyage-storm-wait"><i class="fa fa-hourglass-half" aria-hidden="true"></i><span>${bandHead('MOD_VOY_STORM_WAIT_HEAD')}`
      + `${marked(t, 'MOD_VOY_STORM_WAIT_OFFER', {}, { wait: mark.time(duration(wait.waitMs)), total: mark.time(duration(wait.total)) })}</span></div>`;
    const fogChip = fog !== undefined && fog.fog > 0 ? `<span class="voyage-travel-chip voyage-fog-chip"><i class="fa fa-cloud mr-1" aria-hidden="true"></i>${esc(t('MOD_VOY_FOG_N_FOG', { n: `${fog.fog}` }))}</span>` : '';
    // Hexes walked hungry cost 30% more GP (the flat mechanics): in the cost, and a line saying why.
    const hungryGp = fog === undefined ? info.hungryGp ?? 0 : 0;
    const hungryAp = fog === undefined ? info.hungryAp ?? 0 : 0;
    const fogCostNote = fog === undefined ? '' : `<div class="voyage-clock-costs text-muted">${esc(t('MOD_VOY_FOG_COST_NOTE'))}</div>`;
    const hungryWords = { hexes: hexes(info.plan?.plan?.hungry?.length ?? 0), pct: `${Math.round(S.HUNGRY_GP * 100)}` };
    // In the pieces too on the Abyss: then the line names the price, whatever its coins.
    const hungryNote = hungryAp > 0 ? `<div class="voyage-clock-costs text-warning">${esc(t('MOD_VOY_CLOCK_HUNGRY_COST', { cost: priceText({ gp: hungryGp, ap: hungryAp }), ...hungryWords }))}</div>`
      : hungryGp > 0 ? `<div class="voyage-clock-costs text-warning">${esc(t('MOD_VOY_CLOCK_HUNGRY_GP', { gp: shortNumber(hungryGp), ...hungryWords }))}</div>` : '';
    // Some Abyss hexes paid in GP for want of pieces: one line says so (the pieces go first, hex by hex).
    const topUpNote = (info.topUp ?? 0) > 0 ? `<div class="voyage-clock-costs text-warning">${esc(t('MOD_VOY_TRAVEL_TOPUP'))}</div>` : '';
    // The portage (the Abyss): its hauled hexes are slow and pay the haulers; their time and fee are in the figures above.
    const portageNote = (info.portage ?? 0) > 0 ? `<div class="voyage-clock-costs text-muted">${esc(t('MOD_VOY_PORTAGE_NOTE', { hexes: hexes(info.portage) }))}</div>` : '';
    const html = '<div class="voyage-clock-setoff text-left">'
      + (course === undefined ? '' : course.band)
      + fogTop
      // Takes on its own row first, then Hexes and Costs side by side (the user, 18 Oct 2026).
      + '<div class="voyage-clock-tiles">'
      + `<div class="voyage-clock-tile voyage-clock-tile-wide voyage-clock-tile-time">${head('<i class="fa fa-hourglass-half voyage-clock-fa" aria-hidden="true"></i>', fog === undefined ? 'MOD_VOY_CLOCK_TAKES' : 'MOD_VOY_FOG_TAKES')}`
      + `<div class="voyage-clock-time-row"><span class="voyage-clock-time" data-voyage-fog="time">${esc(duration(totalFor(0)))}</span>${windHtml}<span class="voyage-clock-tile-sub" data-voyage-fog="arrive">${arriveHtml(0)}</span></div>${fogSplit}${strip}`
      // The route in the plan's own words under the strip (the Hexes tile folded in, the UI/UX review, 7 Dec 2026).
      + `<div class="voyage-clock-chips">${chip('land', info.walked - (info.portage ?? 0), 'MOD_VOY_PLAN_LAND')}${chip('sea', info.sailed, 'MOD_VOY_PLAN_SEA')}${chip('haul', info.portage ?? 0, 'MOD_VOY_PORTAGE_CHIP')}${chip('hop', info.hops, info.hops === 1 ? 'MOD_VOY_PLAN_HOP' : 'MOD_VOY_PLAN_HOPS')}${fogChip}</div></div>`
      // The coin leads the GP row now, so the tile's label has the coins glyph (build .554).
      + `<div class="voyage-clock-tile voyage-clock-tile-wide">${head('<i class="fa fa-coins voyage-clock-fa" aria-hidden="true"></i>', 'MOD_VOY_CLOCK_COSTS')}`
      + `${costRows.length > 0 ? `<div class="voyage-stores-rows voyage-clock-rows voyage-clock-cells text-info">${costRows.join('')}</div>` : ''}${topUpNote}${portageNote}${hungryNote}${fogCostNote}</div>`
      + '</div>'
      // What sails with you (round 7): the fittings and the duties worked, in the vessels this voyage sails.
      + (state.fitUi?.setOffHtml?.([...new Set(steps.filter((st) => st.sea || st.hop > 0 || C.SEA_CLASSES.includes(st.cls)).map((st) => st.vessel ?? 'boat'))]) ?? '')
      + tentLeftHtml()
      + (state.treasure?.digLeftHtml?.() ?? '')
      + stormHtml(info)
      + (fog === undefined ? bandHtml(path) : '')
      + waitHtml
      + fogBlock
      + `<div class="voyage-section voyage-clock-arrival"><div class="voyage-clock-head"><i class="fa fa-anchor voyage-clock-fa" aria-hidden="true"></i>${esc(t('MOD_VOY_CLOCK_ON_ARRIVAL'))}</div>`
      // On a phone the rows carry their number alone, so the rule of the chain stands over them, not under.
      + (opts.length >= 2 ? `<div class="voyage-phone text-muted voyage-clock-rule${moreOn ? '' : ' d-none'}" data-voyage-more="1">${esc(t('MOD_VOY_CLOCK_ARRIVAL_RULE'))}</div>` : '')
      + select('voyage-clock-a1', 1, 'MOD_VOY_CLOCK_FIRST', defaults[0] ?? -1)
      // Rows 2 and 3 and the chain's rule only once row 1 has a pick (the UI/UX scan, 15 Dec 2026: three selects and a
      // note while the first said "Nothing").
      + `<div class="voyage-clock-more${moreOn ? '' : ' d-none'}" data-voyage-more="1">`
      // No more rows than there are things to pick: a second row with the first one's only choice could never matter.
      + (opts.length >= 2 ? select('voyage-clock-a2', 2, 'MOD_VOY_CLOCK_SECOND', defaults[1] ?? -1) : '')
      + (opts.length >= 3 ? select('voyage-clock-a3', 3, 'MOD_VOY_CLOCK_THIRD', -1) : '')
      // Uncharted ground: a fog-tinted band with the cloud, as the level line above it (the user, build .236: "add some
      // designing"); the rule under it a small muted line with the info icon.
      + (known ? '' : `<div class="voyage-clock-unknown"><i class="fa fa-cloud" aria-hidden="true"></i><span>${esc(t('MOD_VOY_CLOCK_ARRIVAL_UNKNOWN'))}</span></div>`)
      // The rule of the chain only where there is a chain to pick (two or more things that can start there).
      + (opts.length >= 2 ? `<div class="text-muted voyage-clock-note voyage-clock-note-rule"><i class="fa fa-info-circle" aria-hidden="true"></i><span><span class="voyage-wide">${esc(rule)}${/[。！？]$/.test(rule) ? '' : ' '}</span>${esc(t('MOD_VOY_CLOCK_ARRIVAL_PAID'))}</span></div>` : '') + '</div></div>'
      + '</div>';
    // The picture on top: what carries you most of the way (the hull at sea, the mount or your feet on land).
    let picture;
    try {
      const sea = legs.filter((l) => l.sea).reduce((a, l) => a + l.ms, 0);
      if (sea * 2 >= totalMs) {
        const big = stepsOf(path).some((st) => st.vessel === 'ship') ? hullOf('ship') : undefined;
        picture = res(`hull_${big ?? hullOf('boat') ?? 'dinghy'}.webp`);
      } else picture = state.land?.mediaOf?.(state.land.mount()) ?? res('marker_traveller_figure.webp');
    } catch { picture = res('icon.webp'); }
    // The picks in order; with row 1 on Nothing, rows 2 and 3 are hidden and count for nothing.
    const pickedNow = () => {
      const v = ['voyage-clock-a1', 'voyage-clock-a2', 'voyage-clock-a3'].map((id) => Number(document.getElementById(id)?.value ?? -1));
      return v[0] < 0 ? [-1, -1, -1] : v;
    };
    SwalLocale.fire({
      title: marked(t, course === undefined ? 'MOD_VOY_CLOCK_SETOFF_TITLE' : 'MOD_VOY_CLOCK_CHANGE_TITLE', {}, { name: helpLayout.titleName(name) }),
      imageUrl: picture,
      ...helpLayout.MSG_IMAGE,
      html,
      width: helpLayout.HELP_WIDTH,
      showCancelButton: true,
      showDenyButton: wait !== undefined,
      denyButtonText: t('MOD_VOY_STORM_WAIT_BTN'),
      confirmButtonText: t(course === undefined ? 'MOD_VOY_CLOCK_SETOFF' : 'MOD_VOY_CLOCK_CHANGE_BTN'),
      cancelButtonText: t('MOD_VOY_CLOCK_CANCEL'),
      didRender: (el) => { try { state.popupDidRender?.(el); } catch {} helpLayout.followMenus(Swal.getHtmlContainer?.(), W?.menuPlace, log); },
      didOpen: (el) => {
        // A pick from a dropdown: the hidden value, the toggle's words, the icon by it and the menu's active row.
        el.querySelectorAll('[data-voyage-dd-for]').forEach((a) => a.addEventListener('click', () => {
          const id = a.dataset.voyageDdFor;
          const i = Number(a.dataset.pick);
          const input = el.querySelector(`#${id}`);
          if (input !== null) input.value = `${i}`;
          const face = el.querySelector(`[data-voyage-dd="${id}"] span`);
          if (face !== null) face.textContent = pickLabel(i);
          const box = el.querySelector(`[data-voyage-pick-icon="${id}"]`);
          if (box !== null) box.innerHTML = pickIcon(i);
          el.querySelectorAll(`[data-voyage-dd-for="${id}"]`).forEach((b) => b.classList.toggle('active', b === a));
          if (id === 'voyage-clock-a1') el.querySelectorAll('[data-voyage-more]').forEach((m) => m.classList.toggle('d-none', i < 0));
        }));
        el.querySelectorAll('.voyage-fog-opt-off').forEach((o) => o.addEventListener('click', () => state.refused?.(o.dataset.why)));
        // The hexes beside: the time and the arrival follow the pick.
        el.querySelectorAll('input[name="voyage-fog-side"]').forEach((r) => r.addEventListener('change', () => {
          const w = Number(r.value);
          const timeEl = el.querySelector('[data-voyage-fog="time"]');
          const arriveEl = el.querySelector('[data-voyage-fog="arrive"]');
          const sideEl = el.querySelector('[data-voyage-fog="side-split"]');
          if (timeEl !== null) timeEl.textContent = duration(totalFor(w));
          if (arriveEl !== null) arriveEl.innerHTML = arriveHtml(w);
          const sd = sideOf(w);
          if (sideEl !== null) {
            sideEl.textContent = sd === undefined ? '' : t('MOD_VOY_FOG_SPLIT_SIDE', { time: duration(sd.ms), hexes: hexes(sd.hexes) });
            sideEl.classList.toggle('d-none', sd === undefined);
          }
        }));
      },
      // The popup's body lets the arrival dropdowns' menus out (Swal clips its html container).
      // Never taller than the screen (shared UI rule, the user, 24 Nov 2026): the Send popup's frame, the body the one
      // scroll area, title and buttons in the normal flow. Wait out the storm commits too (build .386).
      customClass: typeof createSwalCustomClass === 'function' ? createSwalCustomClass({ ...SWAL_CLASS, popup: 'voyage-ui voyage-popup-fit voyage-setoff-popup', denyButton: 'btn btn-success m-1' }) : { ...SWAL_CLASS, popup: 'voyage-ui voyage-popup-fit voyage-setoff-popup', denyButton: 'btn btn-success m-1' },
      // Wait out the storm keeps the arrival picks too.
      preDeny: () => ({ picks: pickedNow() }),
      preConfirm: () => ({
        picks: pickedNow(),
        side: Number(document.querySelector('input[name="voyage-fog-side"]:checked')?.value ?? 0),
      }),
    }).then((r) => {
      const waits = r.isDenied && wait !== undefined;
      if (!waits && !r.isConfirmed) return;
      if (state.encounters?.fightOpen?.() === true) { state.encounters.refuse(); return; }
      // The voyage under way sailed on (or ended) while the popup stood open: its route and prices are from another hex.
      if (cur() !== priced || !startsHere(path)) { notify(t('MOD_VOY_CLOCK_MOVED_ON', { name }), 'danger'); return; }
      if (waits) {
        const picks = (r.value?.picks ?? []).filter((i) => i >= 0 && i < opts.length).map((i) => opts[i].choice);
        // Worked out again at the press: the popup may have stood open while the storms drifted.
        const fresh = stormWait(path, routeInfo(path));
        if (fresh === undefined) { notify(t('MOD_VOY_STORM_WAIT_GONE'), 'danger'); return; }
        waitStorm(path, name, picks, fresh, extra.loads ?? [], extra.depart);
        return;
      }
      cancelWait(true);
      const chain = (r.value?.picks ?? []).filter((i) => i >= 0 && i < opts.length).map((i) => opts[i].choice);
      if (fog !== undefined) {
        // Never an instant move through the fog: refused, it says so.
        if (!setOff({ path, name, chain, fog: { side: Number.isInteger(r.value?.side) ? r.value.side : 0 } })) notify(t('MOD_VOY_FOG_REFUSED_START'), 'danger');
        try { cart().render(); } catch {}
        return;
      }
      // The selection may be gone by now (the map redrew): the path is the one priced above. In a Golbin Raid (begun
      // meanwhile) it goes as an ordinary move, which speaks its own refusal; the planner's goes leg by leg (original).
      // Refused for any other reason it says so: never a move at once, which would take no time.
      if (setOff({ path, name, chain, loads: extra.loads ?? [] })) extra.started?.();
      else if (game.isGolbinRaid !== true) notify(t('MOD_VOY_FOG_REFUSED_START'), 'danger');
      else if (extra.loads !== undefined) original();
      else { try { cart().movePlayer(path, false); } catch (e) { log('instant fallback failed', e); } }
      try { cart().render(); } catch {}
    });
  };

  /** A route through the fog (5b): "Can't set off" when a survey on it is out of reach, else the Set off popup. */
  const confirmFog = (path, fog) => {
    const c = fog?.check;
    if (c !== undefined && !c.ok) {
      const hex = c.hex;
      // The hex is where you are going (not one on the way), and "Show the hex" would point at the hex already
      // selected behind the popup (.308, scan B-67).
      const dest = Array.isArray(path) && c.at === path.length - 1;
      let selected = false;
      try { selected = hex !== undefined && (map()?.selectedHex === hex || hex.map?.selectedHex === hex); } catch {}
      SwalLocale.fire({
        title: t('MOD_VOY_FOG_CANT_TITLE'),
        // "brings you to N at most" only when the surveys before it give levels (the user saw "1 at most" at level 1).
        // The first fog hex of the route has no fog before it to give levels (build .233).
        // A refusal that names a skill: the warning sign on top, not the skill's picture.
        html: helpLayout.msgHtml([marked(t, dest ? 'MOD_VOY_FOG_CANT_LEVEL_DEST' : c.reach > c.have ? 'MOD_VOY_FOG_CANT_LEVEL' : c.first ? 'MOD_VOY_FOG_CANT_LEVEL_FIRST' : 'MOD_VOY_FOG_CANT_LEVEL_NOW',
          { n: `${c.at}`, have: `${c.have}`, reach: `${c.reach}` }, { at: mark.name(hex === undefined ? '' : at(hex)), level: `<b class="text-danger">${c.need}</b>` })]),
        icon: 'warning',
        showDenyButton: hex !== undefined && !selected,
        confirmButtonText: t('MOD_VOY_FOG_OK'),
        denyButtonText: t('MOD_VOY_FOG_SHOW_HEX'),
        didRender: state.popupDidRender,
        customClass: typeof createSwalCustomClass === 'function' ? createSwalCustomClass({ ...SWAL_CLASS, denyButton: 'btn btn-outline-info m-1' }) : { ...SWAL_CLASS, denyButton: 'btn btn-outline-info m-1' },
      }).then((r) => {
        if (r.isDenied && hex !== undefined) { try { state.ship?.centreOn?.(hex); } catch (e) { log('map centre failed', e); } }
      });
      return;
    }
    confirmSetOff(path, () => {}, fog);
  };

  // ---- the receipt (save v30) --------------------------------------------------------------------------------------
  // The voyage tallies what it costs and earns as it goes (clock-model TALLY_FIELDS), the same online and in an
  // offline catch-up, and files it as a receipt when it ends. A tow keeps none: it is a rescue, not a voyage.
  const cartXp = () => { try { return Number.isFinite(cart()?.xp) ? cart().xp : 0; } catch { return 0; } };
  const condNow = () => ({ boat: state.ship?.cond?.('boat') ?? 100, ship: state.ship?.cond?.('ship') ?? 100 });
  /**
   * Adds to the voyage under way's tally (stores.mjs foraging and spoilage, encounters.mjs your own fights). `orLast`:
   * with no voyage under way it goes on the newest receipt instead (bands met on a voyage sailed while you were away,
   * answered on your return).
   */
  const tally = (part, { orLast = false } = {}) => {
    const v = cur();
    if (v === null) {
      const s = skill();
      if (orLast && s !== undefined) { try { s.record.receipts = model.addToReceipt(s.record.receipts, part); } catch (e) { log('receipt add failed', e); } }
      return;
    }
    if (v.tow !== undefined) return;
    v.rc = C.addTally(v.rc, part);
  };
  /** Before a step's move: what it can change (undefined if it can't be read: the step goes on uncounted). */
  const beforeStep = (v) => {
    try { state.moveGp = undefined; state.moveAp = undefined; return { gp: game.gp.amount, ax: skill()?.abyssalXP ?? 0, st: { ...(state.stores?.stores?.() ?? { food: 0, fuel: 0 }) }, cond: condNow(), rc: { ...C.cleanTally(v.rc) } }; } catch (e) { log('receipt step failed', e); return undefined; }
  };
  /**
   * After it: the GP the move took (fares, a hungry hex's surcharge: setup.mjs movePlayer keeps it in state.moveGp before
   * the haul and the rest can bring GP in), the stores eaten and burned (what was foraged and what spoiled in the move
   * told apart), the hulls' wear.
   */
  const afterStep = (v, b) => {
    try {
      const st = state.stores?.stores?.() ?? b.st;
      const rc = C.cleanTally(v.rc);
      const c = condNow();
      tally({
        gp: Number.isFinite(state.moveGp) ? state.moveGp : b.gp - game.gp.amount,
        ap: state.moveAp,
        ax: (skill()?.abyssalXP ?? 0) - b.ax,
        food: b.st.food - st.food + (rc.foundFood - b.rc.foundFood) - (rc.rotFood - b.rc.rotFood),
        fuel: b.st.fuel - st.fuel + (rc.foundFuel - b.rc.foundFuel) - (rc.rotFuel - b.rc.rotFuel),
        wear: Math.max(0, b.cond.boat - c.boat) + Math.max(0, b.cond.ship - c.ship),
      });
    } catch (e) { log('receipt step failed', e); }
  };
  /** The ended voyage's receipt, first in the save's list (a voyage stopped before its first hex leaves none). */
  const fileReceipt = (v, e) => {
    const s = skill();
    if (s === undefined || v.tow !== undefined || v.at < 1) return;
    try {
      const pos = v.walk[v.at];
      const rec = { ...C.cleanTally(v.rc), name: e.name, nameAt: e.nameAt, how: e.how, hexes: e.hexes, ms: e.ms, at: e.at, q: pos.q, r: pos.r, ...mapPart(mOf(v)), xp: e.xp, cx: v.cx >= 0 ? Math.max(0, cartXp() - v.cx) : 0 };
      s.record.receipts = model.addReceipt(s.record.receipts, rec);
    } catch (err) { log('receipt failed', err); }
  };
  /**
   * Cargo pay (cargo.mjs deliver): at a port on the way it counts on the voyage under way (its XP is in the voyage's
   * XP already); after one, where it ended, until you move on.
   */
  const paid = (gp, xp = 0, ax = 0) => {
    const s = skill();
    if (s === undefined) return;
    if (cur() !== null) { tally({ pay: gp, ax }); return; }
    const pos = map()?.playerPosition;
    try { s.record.receipts = model.payReceipt(s.record.receipts, pos === undefined ? undefined : terrainMod.at(pos, state.mOf?.(pos)), gp, xp, ax); } catch (e) { log('receipt pay failed', e); }
  };
  /** You moved on: the newest receipt takes no more pay (a set off; setup.mjs movePlayer for travel without a voyage). */
  const shutPay = () => {
    const s = skill();
    if (s === undefined || !(s.record.receipts?.length > 0) || s.record.receipts[0]?.shut === true) return;
    try { s.record.receipts = model.shutReceipt(s.record.receipts); } catch (e) { log('receipt shut failed', e); }
  };
  const receipts = () => model.cleanReceipts(skill()?.record.receipts);

  // ---- the voyage under way ----------------------------------------------------------------------------------------
  /** Loads the stores at the player's place from the bank, best food then fuel (the planner's stops). */
  const loadHere = () => {
    const st = state.stores;
    if (st?.enabled?.() !== true) return;
    for (const x of st?.loadable?.() ?? []) { try { st.load(x.item, x.qty); } catch (e) { log('voyage loading failed', e); } }
  };
  /**
   * Why a step was refused, in movePlayer's own order (berths, careening, the stores, then the coin), for the ending
   * (build .386; the user, 21 Oct 2026: a berth refusal ended as "the next hex could not be paid" with 5 B GP aboard).
   */
  /** { why (the words), wk (their language key, when they need nothing more) }. */
  const refusedWhy = (path) => {
    const keyed = (wk) => ({ why: t(wk), wk });
    try {
      const steps = stepsOf(path);
      const b = state.crew?.berthRefusal?.(steps);
      if (b !== undefined && state.crew.berthWhy !== undefined) return { why: plainEnd(state.crew.berthWhy(b)) };
      const c = state.ship?.careenRefusal?.(steps);
      if (c !== undefined && state.ship.careenWhy !== undefined) return { why: plainEnd(state.ship.careenWhy(c)) };
      const p = state.stores?.planFor?.(path);
      if (p !== undefined && !p.plan.ok) return keyed('MOD_VOY_CLOCK_WHY_STORES');
    } catch (e) { log('refusal reason failed', e); }
    return keyed('MOD_VOY_CLOCK_WHY_UNPAID');
  };
  /** Fuel the rest of the walk after step `i` needs: never spent on light for this hex (stores-model planLight). */
  const holdAfter = (v, i) => {
    if (i + 1 >= v.walk.length - 1) return 0;
    const rest = pathOf(v.walk, i + 1, v.walk.length - 1);
    if (rest === undefined) return 0;
    try { return state.stores?.needOf?.(stepsOf(rest)).fuel ?? 0; } catch { return 0; }
  };
  let stepping = false;
  let finalStep = false;
  // A voyage is one trip to the game, though it moves hex by hex (vanilla rules kept, found in game 18 Oct 2026):
  // a point of interest is discovered only at the end of the route (instant travel never discovers the ones it
  // passes), travel events roll on the hex entered, not again on the one left, and a discovery buff that lasts N
  // moves counts the whole voyage as one move.
  try {
    ctx.patch(Cartography, 'discoverPOI').replace(function (original, ...args) {
      if (stepping && !finalStep) return undefined;
      return original(...args);
    });
    ctx.patch(Cartography, 'rollForTravelEvent').replace(function (original, path, ...rest) {
      return original(stepping && Array.isArray(path) && path.length > 1 ? path.slice(0, -1) : path, ...rest);
    });
  } catch (e) { log('one-trip rules not patched', e); }
  /** The discovery buffs' moves left, to put back after a step that is not the last (one move per voyage). */
  const keepMoves = () => {
    try {
      const set = cart().activeDiscoveryModifiers;
      const was = [...set].map((d) => [d, d.movesLeft]);
      return () => {
        let changed = false;
        for (const [d, n] of was) { if (d.movesLeft !== n || !set.has(d)) { d.movesLeft = n; set.add(d); changed = true; } }
        if (changed) cart().computeProvidedStats(true);
      };
    } catch { return () => {}; }
  };
  /**
   * A voyage ended before its last step was one trip all the same: the discovery buffs, put back after each hex, lose
   * the move they are due. Not for a tow, nor for a voyage that never reached a hex.
   */
  const spendMove = (v) => {
    if (v.tow !== undefined || v.at < 1) return;
    try {
      const set = cart().activeDiscoveryModifiers;
      if (!(set?.size > 0)) return;
      for (const d of [...set]) { d.movesLeft -= 1; if (!(d.movesLeft > 0)) { d.movesLeft = 0; set.delete(d); } }
      cart().computeProvidedStats(true);
    } catch (e) { log('discovery buffs not counted', e); }
  };
  /** Steps onto the next hex: one ordinary move, paid as an instant move is. */
  const step = (v) => {
    const i = v.at;
    const here = map()?.playerPosition;
    if (here === undefined || !onItsMap(v) || here.q !== v.walk[i].q || here.r !== v.walk[i].r) { log('voyage off its route: stopped'); end('stopped'); return; }
    const path = pathOf(v.walk, i, i + 1);
    if (path === undefined) { end('stopped'); return; }
    stepping = true;
    finalStep = i + 1 >= v.walk.length - 1;
    state.lightHold = holdAfter(v, i);
    // A tow's steps are free moves (no GP, stores, wear or XP) and find nothing, the last one neither (adrift.mjs).
    const towed = v.tow !== undefined;
    const putBack = finalStep && !towed ? () => {} : keepMoves();
    // A storm on the sea hex entered (phase 5c-3): the schedule's own, whose time the step has just taken, so its ×3
    // wear is paid (stepsOf `storm`) wherever the storm is by now; told after it lands.
    let storm;
    if (!towed && stormOf() !== undefined) {
      stepTicks(v);
      storm = v.sm?.find((x) => x[0] === i);
      path.voyageStorm = storm === undefined ? undefined : stormWear();
    }
    let met;
    try { met = towed ? undefined : stepsOf(path)[0]; } catch {}
    // Encounters (encounters.mjs): rolled for the hex entered, never the last; the toll's floor is this hex's GP.
    const hexGp = towed || finalStep ? 0 : gpOf(path);
    const before = towed ? undefined : beforeStep(v);
    try { cart().movePlayer(path, towed); } catch (e) { log('voyage step failed', e); } finally { stepping = false; finalStep = false; state.lightHold = 0; }
    putBack();
    if (before !== undefined) afterStep(v, before);
    const now = map()?.playerPosition;
    if (now !== path[0]) {
      log(`voyage refused at step ${i + 1}`);
      // Out at sea, a step that can't be paid leaves you Adrift (5b part two): the ending says so, the drift begins.
      const why = towed ? undefined : state.adrift?.cause?.();
      if (why !== undefined) { const name = v.name; end('adrift', { why, quiet: true }); state.adrift.begin(why, name); return; }
      // The why in the ending, so it is marked as one (red in Welcome Back, as a fog refusal's; build .233).
      end('refused', refusedWhy(path));
      return;
    }
    if (storm !== undefined && met !== undefined) {
      try { state.weather?.sailedStorm?.({ wear: S.wearOf({ ...met, storm: path.voyageStorm }), push: state.timed?.() === true ? storm[1] : undefined }); } catch (e) { log('storm note failed', e); }
    }
    v.at = i + 1;
    // A band met holds the voyage from the next tick until its popup is answered (encHold); a stowaway climbs out
    // where it was rolled.
    try { if (!towed && v.at < v.walk.length - 1 && state.encounters?.roll?.(met, path[0], hexGp) === true) { v.enc = 1; log(`band met at step ${v.at}`); } } catch (e) { log('encounter roll failed', e); }
    if (v.stw !== undefined && v.stw <= v.at) {
      delete v.stw;
      // It needs a berth in every vessel the rest of the voyage sails or rows (a boat leg ashore refused for it otherwise).
      try {
        const rest = v.at < v.walk.length - 1 ? stepsOf(pathOf(v.walk, v.at, v.walk.length - 1) ?? []) : [];
        state.events?.stowFound?.([...new Set(rest.map((x) => x.vessel).filter((k) => k === 'boat' || k === 'ship'))]);
      } catch (e) { log('stowaway failed', e); }
    }
    if (v.loads.includes(v.at)) loadHere();
    if (v.at >= v.walk.length - 1) { arrive(v); return; }
    if (v.fog === true) v.sv = state.fog?.queueAt?.(v, v.at) ?? [];
    nextTimer(v);
  };
  /** The timer after a step or a survey: the next survey to make (in the fog), else the step's own time. */
  const nextTimer = (v) => {
    if (v.fog === true && state.fog !== undefined) {
      const blocked = state.fog.tidy(v);
      if (blocked !== undefined) {
        // The hex ahead can't be surveyed after all (a level lost, a requirement changed): the voyage stops here.
        const at = nameOfHex(blocked.hex);
        const level = `${blocked.level}`;
        if (!offlineNow()) notify(blocked.level > 0 ? t('MOD_VOY_FOG_REFUSED_LEVEL', { at, level }) : t('MOD_VOY_FOG_REFUSED_REQS', { at }), 'danger');
        end('refused', { quiet: true, why: blocked.level > 0 ? t('MOD_VOY_FOG_WHY_LEVEL', { at, level }) : t('MOD_VOY_FOG_WHY_REQS', { at }),
          wk: blocked.level > 0 ? 'MOD_VOY_FOG_WHY_LEVEL' : 'MOD_VOY_FOG_WHY_REQS', wl: blocked.level, wp: { q: blocked.hex.q, r: blocked.hex.r, ...mapPart(mOf(v)) } });
        return;
      }
      if (v.sv.length > 0) { v.left = state.fog.actionTicks(); v.of = v.left; return; }
    }
    v.left = stepTicks(v)[v.at] ?? C.ticksOf(C.LAND_MS);
    v.of = v.left;
  };
  /** One survey action of the fog voyage's queue, then the next timer. */
  const survey = (v) => {
    const h = v.sv[0];
    const g = h === undefined ? undefined : hexAt(h.q, h.r);
    if (g !== undefined && !g.isFullySurveyed) {
      try { state.fog.surveyOnce(g); } catch (e) { log('voyage survey failed: stopped', e); end('refused'); return; }
    }
    if (cur() !== v) return;
    nextTimer(v);
  };
  /**
   * A band met waits for an answer (encounters.mjs): the clock stands still while its popup is open (asked again if
   * something closed it). Its end (encDone) lets the voyage go on.
   */
  const encHold = (v) => {
    if (state.encounters?.fightOpen?.() !== true) { delete v.enc; changed(); return; }
    state.encounters.open();
  };
  /** A band waits (the bands met while you were away, folded on your return): the voyage under way holds for it. */
  const holdForEncounter = () => {
    const v = cur();
    if (v === null || v.enc !== undefined) return;
    v.enc = 1;
    changed();
  };
  /** The encounter is over: running costs the next step's time again; any answer lets the voyage go on. */
  const encDone = (how) => {
    const v = cur();
    if (v === null || v.enc === undefined) return;
    if (how === 'run') { const extra = stepTicks(v)[v.at] ?? v.of; v.left += extra; v.of += extra; }
    delete v.enc;
    changed();
  };
  const tick = () => {
    const v = cur();
    if (v === null) { clearAction(); return; }
    // Never across the portal: a voyage of the other map ends where it stands.
    if (!onItsMap(v)) { log('voyage not on the map shown: stopped'); end('stopped'); return; }
    if (v.enc !== undefined) { encHold(v); return; }
    v.spent++;
    v.left--;
    if (v.left > 0) return;
    if (v.fog === true && v.sv.length > 0) { survey(v); return; }
    step(v);
  };
  const clearAction = () => {
    const s = skill();
    try { if (game.activeAction === s) game.clearActiveAction(false); } catch {}
    try { game.renderQueue.activeSkills = true; game.scheduleSave(); } catch {}
  };
  /** The time a voyage has sailed, from the ticks run (the clock can jump: a catch-up replays from the last tick it saw). */
  const sailedMs = (v) => {
    const ticks = stepTicks(v);
    let sailed = 0;
    for (let k = 0; k < v.at; k++) sailed += ticks[k] ?? 0;
    if (v.at < ticks.length) sailed += Math.max(0, (ticks[v.at] ?? 0) - v.left);
    // The ticks run when counted (build .224: a fog voyage's surveys take time of their own).
    return (v.spent > 0 ? v.spent : sailed) * C.TICK_MS;
  };
  /** A standing route's leg is over: the route takes its figures and says what follows (no receipt, no ending notice). */
  const legEnded = (v, e) => {
    const rc = C.cleanTally(v.rc);
    try { state.routes?.legEnded?.({ how: e.how, hexes: e.hexes, ms: e.ms, xp: e.xp, gp: rc.gp + rc.toll, ap: rc.ap, ax: rc.ax, why: e.why, wk: e.wk }); } catch (err) { log('route leg not counted', err); }
  };
  /** Ends the voyage where it stands: 'arrived', 'stopped' (Stop here, another start) or 'refused' (a hex refused). */
  const end = (how, extra = {}) => {
    const v = cur();
    const s = skill();
    if (v === null || s === undefined) return;
    const ms = sailedMs(v);
    const quiet = extra.quiet === true;
    delete extra.quiet;
    const e = C.cleanEnding({ name: v.name, nameAt: v.nameAt, hexes: hexesGone(v), ms, xp: Math.max(0, s.xp - v.xp), at: state.clockNow(), how, started: '', failed: [], ...extra });
    const leg = v.rt === 1;
    if (!leg) fileReceipt(v, e);
    if (how !== 'arrived') spendMove(v);
    setVoyage(null);
    setEnding(leg ? null : e);
    clearAction();
    // Stopped mid-haul over the portage: the vessel is moored at the road's nearer end, never left on it.
    try { state.ship?.settlePortage?.(v.walk[v.at + 1]); } catch (err) { log('portage mooring failed', err); }
    // What the walk foraged (build .554), told once the voyage is over.
    try { state.stores?.forageFlush?.(); } catch {}
    if (how !== 'arrived' && how !== 'adrift' && !offlineNow() && !quiet && !leg) {
      const pos = map()?.playerPosition;
      notify(t(how === 'refused' ? 'MOD_VOY_CLOCK_REFUSED_AT' : 'MOD_VOY_CLOCK_STOPPED_AT', { at: pos === undefined ? '' : nameOfHex(pos) }), how === 'refused' ? 'danger' : 'success');
    }
    if (leg) legEnded(v, e);
    changed();
    return e;
  };
  const arrive = (v) => {
    const chain = v.chain;
    const tow = v.tow;
    const e = end('arrived', tow === undefined ? {} : { tow: tow.kind });
    // A standing route's leg: the route starts its own work.
    if (e == null || v.rt === 1) return;
    if (tow !== undefined) {
      try { state.adrift?.onDocked?.(tow); } catch (err) { log('docking failed', err); }
      if (!offlineNow()) notify(t('MOD_VOY_ADRIFT_TOW_DOCKED', { name: e.name }));
      log(`towed to ${e.name} (${tow.kind})`);
      changed();
      return;
    }
    // The name as the hex is known on arrival (build .386: a point of interest discovered that second kept its "Hex (q, r)").
    try { const last = v.walk[v.walk.length - 1]; const g = hexOn(last.q, last.r, mOf(v)); const nm = g === undefined ? '' : nameOfHex(g); if (nm) { e.name = nm; e.nameAt = { q: last.q, r: last.r, ...mapPart(mOf(v)) }; } } catch {}
    // The receipt under the same name.
    try { const s = skill(); const r0 = s?.record.receipts?.[0]; if (r0 !== undefined && r0.at === e.at) { r0.name = e.name.slice(0, 200); if (e.nameAt !== undefined) r0.nameAt = { ...e.nameAt }; } } catch {}
    const r = chain.length > 0 ? runChain(chain) : { started: '', failed: [] };
    e.started = r.started;
    e.go = r.go;
    e.failed = r.failed.slice(0, 3);
    e.asked = chain.length > 0;
    setEnding(e);
    try { state.adrift?.closeEnd?.(); } catch {} // one ending notice at a time (build .386)
    if (!offlineNow()) notify(r.started !== '' ? t('MOD_VOY_CLOCK_ARRIVED_START', { name: e.name, what: r.started }) : t('MOD_VOY_PLAN_ARRIVED', { name: e.name }), r.started === '' && r.failed.length > 0 ? 'danger' : 'success');
    log(`arrived at ${e.name}${r.started ? `, started ${r.started}` : ''}${r.failed.length ? `; could not start ${r.failed.map((f) => `${f.name} (${f.why})`).join(', ')}` : ''}`);
    changed();
  };
  let forcing = false;
  /** The skill's stop(): the game stops the voyage (another action after the question, a gamemode change). */
  const stop = () => { if (cur() === null) return false; end('stopped'); return true; };
  /**
   * The winter ice was laid or lifted (phase 5c-1, weather.mjs): a voyage whose way from here on touches one of the
   * changed hexes (`keys`, terrain hexKeys) stops where it stands, `why` in its ending. True when it stopped.
   */
  const iceChanged = (keys, why) => {
    const v = cur();
    if (v === null) return false;
    for (let k = v.at; k < v.walk.length; k++) {
      if (!keys.has(terrainMod.hexKey(v.walk[k].q, v.walk[k].r, mOf(v)))) continue;
      log(`voyage stopped by the ice at step ${v.at}`);
      end('refused', { why, ...(why === t('MOD_VOY_WX_WHY_ICE') ? { wk: 'MOD_VOY_WX_WHY_ICE' } : {}) });
      return true;
    }
    return false;
  };
  /** Stop here: the voyage ends on the hex reached. A tow has none: you go where the tow goes. */
  const stopHere = () => {
    if (cur()?.tow !== undefined) { state.adrift?.refuseUnderTow?.(); return; }
    if (cur()?.enc !== undefined && !offlineNow()) { state.encounters?.refuse?.(); return; }
    forcing = true; try { end('stopped'); } finally { forcing = false; }
  };
  /** A tow docks at once (timed travel turned off under tow): one free move to the quay. */
  const dockNow = (v) => {
    const here = map()?.playerPosition;
    const last = v.walk[v.walk.length - 1];
    const dest = hexAt(last.q, last.r);
    if (here !== undefined && dest !== undefined && here !== dest) {
      stepping = true;
      const putBack = keepMoves();
      try { cart().movePlayer([dest, here], true); } catch (e) { log('tow docking failed', e); } finally { stepping = false; }
      putBack();
    }
    v.at = Math.max(v.at, v.walk.length - 2);
    v.left = 0;
    arrive(v);
  };

  // ---- asking first ------------------------------------------------------------------------------------------------
  let retryCall;
  for (const m of ['selectMonster', 'selectDungeon', 'selectStronghold', 'selectAbyssDepth']) {
    try {
      if (typeof CombatManager !== 'function' || typeof CombatManager.prototype[m] !== 'function') continue;
      // The retry calls the method afresh, so the gate's checks run again (a patch's `original` is spent once called).
      ctx.patch(CombatManager, m).replace(function (original, ...args) {
        const before = retryCall;
        const self = this;
        retryCall = () => self[m](...args);
        try { return original(...args); } finally { retryCall = before; }
      });
    } catch (e) { log(`combat ${m} not wrapped`, e); }
  }
  const ask = (action) => {
    const v = cur();
    if (v === null) return;
    const retry = retryCall ?? (typeof GatheringSkill !== 'undefined' && action instanceof GatheringSkill && action.id !== CARTOGRAPHY_ID ? () => action.start() : undefined);
    const what = action === game.combat ? t('MOD_VOY_CLOCK_ASK_COMBAT') : action?.name ?? t('MOD_VOY_CLOCK_ASK_THAT');
    const lines = [marked(t, 'MOD_VOY_CLOCK_ASK_BODY', { what }, { time: mark.time(duration(msLeft(v))), name: mark.name(nameNow(v)) })];
    // The voyage sails on while you read: a start asked on one hex is not tried on the next (its zone may differ).
    const askedAt = map()?.playerPosition;
    SwalLocale.fire({
      title: t('MOD_VOY_CLOCK_ASK_TITLE'),
      html: helpLayout.msgHtml(lines),
      imageUrl: herePicture(),
      ...helpLayout.MSG_IMAGE,
      showCancelButton: true,
      confirmButtonText: retry !== undefined ? t('MOD_VOY_CLOCK_ASK_GO', { what }) : t('MOD_VOY_CLOCK_STOP_HERE'),
      cancelButtonText: t('MOD_VOY_CLOCK_KEEP'),
      didRender: state.popupDidRender,
      // Stop here loses the voyage: red filled in a popup, red outline on the page (build .386).
      customClass: typeof createSwalCustomClass === 'function' ? createSwalCustomClass(retry !== undefined ? SWAL_CLASS : { ...SWAL_CLASS, confirmButton: 'btn btn-danger m-1' }) : (retry !== undefined ? SWAL_CLASS : { ...SWAL_CLASS, confirmButton: 'btn btn-danger m-1' }),
    }).then((r) => {
      if (!r.isConfirmed || cur() === null) return;
      stopHere();
      if (retry !== undefined && map()?.playerPosition === askedAt) { try { retry(); } catch (e) { log('start after anchoring failed', e); } }
    });
  };
  // Installed after the gate's, so it runs first: a skill the gate refuses here is left to the gate (no question).
  ctx.patch(Game, 'idleChecker').replace(function (original, action) {
    try {
      const s = skill();
      if (forcing || s === undefined || action === s || this.activeAction !== s || cur() === null || this.isGolbinRaid) return original(action);
      // A start a Folk takes leaves the player's voyage alone, whichever mod loaded first.
      if (state.startGoesToFolk?.(action) === true) return original(action);
      if (typeof action?.id === 'string' && state.skillLockedHere?.(action.id)) return original(action);
      // Under tow (5b part two) nothing else starts: no Stop here, you go where the tow goes.
      if (cur()?.tow !== undefined) { if (!offlineNow()) state.adrift?.refuseUnderTow?.(); return true; }
      if (offlineNow()) { stopHere(); return original(action); }
      ask(action);
      return true;
    } catch (e) { log('voyage question failed', e); return original(action); }
  });

  // ---- the map's Travel ---------------------------------------------------------------------------------------------
  ctx.patch(Cartography, 'travelOnClick').replace(function (original) {
    try {
      const path = this.activeMap?.selectedHexPath;
      if (!on() && usable() && !this.game.isGolbinRaid && Array.isArray(path) && path.length >= 2 && !stepping) {
        // Timed travel off: the instant Travel to the planned place keeps the plan too. Once it went, never twice.
        let went = false;
        const go = () => { went = true; return original(); };
        try { if (state.planner?.travelInstant?.(path, go) === true) return; } catch (e) { log('instant plan hand-over failed', e); }
        if (went) return;
        return original();
      }
      if (!on() || this.game.isGolbinRaid || !Array.isArray(path) || path.length < 2 || stepping) return original();
      if (cur()?.tow !== undefined) { state.adrift?.refuseUnderTow?.(); return; }
      // To the planned place, the plan's On arrival pick, and on its own route its stops (build .420).
      let extra;
      try { extra = state.planner?.forTravel?.(path); } catch (e) { log('plan hand-over failed', e); }
      confirmSetOff(path, () => original(), undefined, extra);
    } catch (e) { log('timed travel failed; instant', e); return original(); }
  });

  // The game's "Undiscovered Point of Interest Surveyed" prompt: Travel Now sets off too. The prompt was the question,
  // so no second one: on arrival, what you were doing. A trip the stores refuse goes the old way (its refusal).
  ctx.patch(Cartography, 'onPOIDiscoveryConfirm').replace(function (original) {
    try {
      const m = this.activeMap;
      const poi = m?.undiscoveredPOIs?.[0];
      if (!on() || this.game.isGolbinRaid || m === undefined || this.poiModalsQueued > 0 || poi === undefined) return original();
      const path = m.computePath(m.playerPosition, poi.hex);
      if (path === undefined || path.length < 2) return original();
      // Under way, Travel Now is a change of course: the question first, never silently.
      if (cur() !== null) { confirmSetOff(path, () => original()); return true; }
      const info = routeInfo(path);
      if (info.plan !== undefined) {
        if (!info.plan.plan.ok) { state.stores.refuse(info.plan, path); return true; }
        const short = pathRefusal(path, [], info.steps);
        if (short !== undefined) { refuseShort(short, path, info.steps); return true; }
      }
      if (info.gp > this.game.gp.amount) return original();
      const now = doingNow();
      if (!setOff({ path, name: nameOfHex(poi.hex), chain: now === undefined ? [] : [now] })) return original();
      try { this.render(); } catch {}
      return true;
    } catch (e) { log('timed POI travel failed; instant', e); return original(); }
  });

  // ---- the offline summary -----------------------------------------------------------------------------------------
  // The game's box asks the action it was doing when the catch-up began for its lines (getOfflineMessages, a header
  // each): a voyage can only be under way offline if it was that action, so the skill passes this on.
  // Marked up as the game's own lines (build .227, the user: "around game's own"): the skill's small icon first, the
  // numbers green as its posSpan, why a voyage stopped red as its negSpan. Values escaped, the lang text kept as is.
  const pos = (s) => `<span class="text-success">${esc(s)}</span>`;
  const neg = (s) => `<span class="text-danger">${esc(s)}</span>`;
  const icon = () => { const m = skill()?.media; return m ? `<img class="skill-icon-xs mr-1" src="${esc(m)}" alt="">` : ''; };
  // `endingOnly`: Adrift asks for the ending's line when the catch-up began on another action (a tow that a rescue set
  // off and that docked while you were away, adrift.mjs); never the under-way line, which only the voyage gives.
  const offlineMessages = ({ endingOnly = false } = {}) => {
    const out = [];
    try {
      const e = ending();
      const v = cur();
      const from = game._offlineInfo?.startTime ?? 0;
      if (e !== null && !e.seen && e.at >= from - 1000) {
        // A tow docked or a voyage left Adrift (5b part two) have their own line; Adrift's own lines follow (adrift.mjs).
        const key = e.tow !== '' ? 'MOD_VOY_ADRIFT_OFFLINE_TOWED' : e.how === 'adrift' ? 'MOD_VOY_ADRIFT_OFFLINE_VOYAGE' : e.how === 'arrived' ? 'MOD_VOY_CLOCK_OFFLINE_ARRIVED' : e.how !== 'refused' ? 'MOD_VOY_CLOCK_OFFLINE_STOPPED' : e.why !== '' ? 'MOD_VOY_CLOCK_OFFLINE_REFUSED_WHY' : 'MOD_VOY_CLOCK_OFFLINE_REFUSED';
        // Still adrift, the drift's own line says why.
        const why = e.how === 'adrift' && state.adrift?.isAdrift?.() === true ? '' : whyNow(e);
        // Green only for a gain: hexes above 0; a time is neither (.308, scan C-28). The hourglass as everywhere (A2-32).
        out.push(icon() + t(key, { name: esc(nameNow(e)), time: esc(clockAt(e.at)), hexes: e.hexes > 0 ? pos(hexes(e.hexes)) : esc(hexes(e.hexes)), took: helpLayout.timeHtml(duration(e.ms)), why: neg(why), by: esc(e.tow === '' ? '' : t(`MOD_VOY_ADRIFT_TOW_BY_${e.tow.toUpperCase()}`)) }));
        for (const f of e.failed) out.push(`<span class="text-warning">${esc(couldNotText(f))}</span>`);
        if (e.started !== '') out.push(`<span class="text-success">${esc(t('MOD_VOY_CLOCK_OFFLINE_STARTED', { what: startedNow(e), time: clockAt(e.at) }))}</span>`);
        else if (e.tow !== '' || e.how === 'adrift') { /* nothing was set for the arrival */ } else if (e.how === 'arrived' && e.asked) out.push(`<span class="text-warning">${esc(t('MOD_VOY_CLOCK_OFFLINE_IDLE'))}</span>`);
        else if (e.how === 'arrived') out.push(`<span class="font-w400">${esc(t('MOD_VOY_CLOCK_OFFLINE_WAITED'))}</span>`);
        setEnding({ ...e, seen: true });
      } else if (v !== null && !endingOnly && v.rt !== 1) { // a standing route has its own line
        out.push(icon() + t(v.tow !== undefined ? 'MOD_VOY_ADRIFT_OFFLINE_TOWING' : 'MOD_VOY_CLOCK_OFFLINE_UNDERWAY', { at: v.at > 0 ? pos(`${v.at}`) : esc(`${v.at}`), of: esc(`${v.walk.length - 1}`), time: helpLayout.timeHtml(duration(msLeft(v))), name: esc(nameNow(v)) }));
      }
      // Bands met on the way wait for your answer (encounters.mjs folds them into one when you are back).
      const met = endingOnly ? '' : state.encounters?.awayNote?.() ?? '';
      if (met !== '') out.push(`<span class="text-warning">${esc(met)}</span>`);
    } catch (err) { log('offline note failed', err); }
    return out;
  };

  // ---- the page block and the panel chip ----------------------------------------------------------------------------
  const changed = () => {
    const s = skill();
    if (s !== undefined) s.renderQueue.page = true;
    blockSig = undefined;
    try { state.onSettingsChange(); } catch {}
  };
  const pct = (n) => `${Math.max(0, Math.min(100, Math.round(n * 1000) / 10))}%`;
  let blockSig;
  const blockEl = () => document.querySelector('#voyage-container [data-voyage="underway"]');
  const wrapEl = () => document.querySelector('#voyage-container [data-voyage="underway-block"]');
  /** The Under way block (a voyage running) or the last voyage's ending, until closed. */
  const blockHtml = () => {
    const v = cur();
    if (v !== null) {
      const ticks = stepTicks(v);
      const here = map()?.playerPosition;
      const rec = state.recordAt?.(here);
      // Hauled over the portage (the Abyss): in your vessel on a road hex.
      // Read on the voyage's own map (a walk entry's `m` is its step's vessel).
      const seaAt = (k) => { const r = state.recordAt?.({ q: v.walk[k].q, r: v.walk[k].r, ...mapPart(mOf(v)) }); return r !== undefined && (r.t === 'water' || r.t === 'shoal'); };
      // A step in a vessel onto the portage's road (the Abyss) is a leg of its own: the haul.
      const roadAt = (k) => { const m = v.walk[k].m; return m != null && m.hop === undefined && (m.m === 'boat' || m.m === 'ship') && !seaAt(k) && state.ship?.onRoad?.({ q: v.walk[k].q, r: v.walk[k].r, ...mapPart(mOf(v)) }) === true; };
      // Hauled over the portage (the Abyss): in your vessel on a road hex, or on the step that takes it onto the road
      // (the slot 8 check, .790: the first haul hex said "At sea" until you stood on the road).
      // The step in progress decides (onto the road: hauled; off it into the water: afloat again), else where you stand.
      const next = v.at + 1 < v.walk.length ? v.at + 1 : -1;
      const hauledKind = next >= 0 ? (roadAt(next) ? v.walk[next].m.m : undefined) : state.ship?.hauled?.();
      const aboard = hauledKind !== undefined || (rec !== undefined && (rec.t === 'water' || rec.t === 'shoal'));
      const where = rec === undefined ? '' : getLangString(terrainMod.recKey(rec));
      const hullNow = state.ship?.hullName?.(state.ship?.vessel?.(hauledKind ?? state.ship?.inVessel?.() ?? 'boat')) ?? '';
      const how = hauledKind !== undefined ? t('MOD_VOY_PORTAGE_HAULING', { hull: hullNow }) : aboard ? t('MOD_VOY_CLOCK_AT_SEA', { hull: hullNow }) : t('MOD_VOY_CLOCK_ON_LAND');
      const legs = [];
      // The walk in runs of land and sea, the run in progress marked.
      let i = 0;
      // A fast-travel hop is its own leg, named as the plan names it (never "1 hex by land", the UI/UX review).
      const hops = hopsOf(v);
      const kindAt = (k) => (hops[k] === true ? 'hop' : seaAt(k + 1) ? 'sea' : roadAt(k + 1) ? 'portage' : 'land');
      const LEG_KEY = { sea: 'MOD_VOY_CLOCK_LEG_SEA', land: 'MOD_VOY_CLOCK_LEG_LAND', portage: 'MOD_VOY_PORTAGE_LEG' };
      while (i < v.walk.length - 1) {
        const kind = kindAt(i);
        let j = i;
        let ms = 0;
        while (j < v.walk.length - 1 && kindAt(j) === kind) {
          ms += (ticks[j] ?? 0) * C.TICK_MS;
          // In the fog, the surveys a hex still needs (5b).
          if (v.fog === true && j >= v.at) { const g = hexAt(v.walk[j + 1].q, v.walk[j + 1].r); if (g !== undefined) ms += state.fog?.surveyMs?.(g) ?? 0; }
          j++;
        }
        const state_ = j <= v.at ? 'done' : i <= v.at ? 'now' : 'next';
        legs.push(`<div class="voyage-clock-leg voyage-clock-leg-${state_}"><i class="fa ${state_ === 'done' ? 'fa-check text-success' : state_ === 'now' ? 'fa-circle text-info' : 'fa-circle-notch text-muted'}" aria-hidden="true"></i>`
          + `<span>${esc(kind === 'hop' ? t(j - i === 1 ? 'MOD_VOY_PLAN_HOP' : 'MOD_VOY_PLAN_HOPS', { count: `${j - i}` }) : t(LEG_KEY[kind], { hexes: hexes(j - i) }))}</span><span class="text-muted">${esc(duration(ms))}</span></div>`);
        i = j;
      }
      const allHops = hops.length > 0 && hops.every((h) => h);
      // One step and no fog: the hex's bar would say what the voyage's says, so only the voyage's shows (review P11).
      const oneBar = v.walk.length === 2 && v.fog !== true;
      // Under tow (5b part two): who tows you, no arrival picks and no Stop here.
      const tow = v.tow;
      const towFact = tow === undefined ? '' : `<div class="text-info"><i class="fa fa-fw fa-anchor" aria-hidden="true"></i>${esc(t(`MOD_VOY_ADRIFT_TOW_BY_${tow.kind.toUpperCase()}`))}</div>`;
      const chain = v.chain.length === 0 ? `<div>${esc(t('MOD_VOY_CLOCK_DO_NOTHING'))}</div>`
        : `<div class="voyage-chain-line"><b>${labelHtml(v.chain[0])}</b></div>${v.chain.length > 1 ? `<div class="voyage-chain-line text-muted">${marked(t, 'MOD_VOY_CLOCK_THEN', {}, { list: v.chain.slice(1).map(labelHtml).join(' ·\u00a0') })}</div>` : ''}`;
      return `<div class="voyage-clock-top"><img class="voyage-clock-pic" src="${ctx.getResourceUrl('assets/icon.webp')}" alt="">`
        + `<div><h5 class="font-w600 mb-0">${esc(t(tow === undefined ? 'MOD_VOY_CLOCK_UNDERWAY' : 'MOD_VOY_ADRIFT_TOW_UNDERWAY', { name: nameNow(v) }))}</h5>`
        // One per line under the title: the ground (its map colour), the hexes behind you, how you go (the user,
        // build .241; icons as the panel on the map's).
        + '<div class="voyage-clock-facts">'
        + (where ? `<div class="voyage-clock-ground"><span class="voyage-swatch" style="background:${terrainMod.CLASS_INFO[rec.t]?.css ?? 'transparent'}"></span>${esc(where)}</div>` : '')
        + `<div class="text-muted"><i class="fa fa-fw fa-route" aria-hidden="true"></i>${esc(t(allHops ? 'MOD_VOY_CLOCK_HOP_OF' : 'MOD_VOY_CLOCK_HEX_OF', { at: `${v.at}`, of: `${v.walk.length - 1}` }))}</div>`
        + `<div class="${aboard ? 'text-info' : 'text-muted'}"><i class="fa fa-fw fa-${aboard ? 'ship' : 'walking'}" aria-hidden="true"></i>${esc(how)}</div>${towFact}</div></div></div>`
        + '<div class="voyage-section voyage-clock-bars">'
        + (oneBar ? '' : `<div class="voyage-clock-bar-row"><span data-voyage-clock="hex-label">${esc(t('MOD_VOY_CLOCK_THIS_HEX'))}</span><span class="text-muted" data-voyage-clock="hex-time"></span></div>`
        // Progress bars with a value to read (build .367): the hex's share done, the voyage's hexes behind.
        + `<div class="progress voyage-clock-bar"><div class="progress-bar bg-info" data-voyage-clock="hex-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-label="${esc(t('MOD_VOY_CLOCK_THIS_HEX'))}"></div></div>`)
        + `<div class="voyage-clock-bar-row"><span>${esc(t('MOD_VOY_CLOCK_THE_VOYAGE'))}</span><span data-voyage-clock="left"></span></div>`
        + `<div class="progress voyage-clock-bar"><div class="progress-bar bg-success" data-voyage-clock="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-label="${esc(t('MOD_VOY_CLOCK_THE_VOYAGE'))}"></div></div></div>`
        + `<div class="voyage-section">${legs.join('')}</div>`
        + (tow === undefined
          ? `<div class="voyage-section"><div class="voyage-clock-head">${esc(t('MOD_VOY_CLOCK_ON_ARRIVAL'))}</div>${chain}</div>`
          : `<div class="voyage-section"><div class="voyage-clock-head">${esc(t('MOD_VOY_ADRIFT_ON_DOCKING'))}</div><div>${esc(t(tow.find ? 'MOD_VOY_ADRIFT_DOCK_FIND' : 'MOD_VOY_ADRIFT_DOCK'))}</div></div>`)
        + '<div class="voyage-plan-buttons">'
        + `<button type="button" class="btn btn-outline-info" data-voyage-clock-do="map">${esc(t('MOD_VOY_PAGE_SHOW_MAP'))}</button>`
        + (tow === undefined ? `<button type="button" class="btn btn-outline-danger" data-voyage-clock-do="stop">${esc(t('MOD_VOY_CLOCK_STOP_HERE'))}</button>` : '') + '</div>'
        + (tow !== undefined ? `<div class="text-muted voyage-clock-note text-right">${esc(t('MOD_VOY_ADRIFT_TOW_NOTE'))}</div>`
          : v.at > 0 ? `<div class="text-muted voyage-clock-note text-right">${esc(t('MOD_VOY_CLOCK_STOP_NOTE', { hexes: hexes(hexesGone(v)) }))}</div>` : '');
    }
    // Adrift (5b part two): its own block, or the note of how the last spell ended.
    const adrift = state.adrift?.blockHtml?.() ?? '';
    if (state.adrift?.isAdrift?.()) return adrift;
    // Stranded ashore: the page that manages travel says so, with the map (.309, scan A2-30); the panel has the rest.
    let stranded = '';
    try {
      if (state.trader?.status?.() === 'stranded') stranded = `<div class="voyage-section voyage-clock-stranded"><span class="text-warning"><i class="fa fa-exclamation-triangle mr-1" aria-hidden="true"></i>${esc(t('MOD_VOY_CLOCK_STRANDED'))}</span>` +
        `<button type="button" class="btn btn-sm btn-outline-info voyage-row-btn" data-voyage-clock-do="map">${esc(t('MOD_VOY_PAGE_SHOW_MAP'))}</button></div>`;
    } catch (err) { log('stranded line failed', err); }
    const e = ending();
    if (e === null || e.closed) return stranded + adrift;
    const key = e.tow !== '' ? 'MOD_VOY_ADRIFT_ENDED_TOWED' : e.how === 'adrift' ? 'MOD_VOY_ADRIFT_ENDED_VOYAGE' : e.how === 'arrived' ? 'MOD_VOY_CLOCK_ENDED_ARRIVED' : e.how !== 'refused' ? 'MOD_VOY_CLOCK_ENDED_STOPPED' : e.why !== '' ? 'MOD_VOY_CLOCK_ENDED_REFUSED_WHY' : 'MOD_VOY_CLOCK_ENDED_REFUSED';
    const why = whyNow(e);
    const lines = [t(key, { name: nameNow(e), time: clockAt(e.at), hexes: hexes(e.hexes), took: duration(e.ms), why, by: e.tow === '' ? '' : t(`MOD_VOY_ADRIFT_TOW_BY_${e.tow.toUpperCase()}`) })];
    let html = `<div>${esc(lines[0])}</div>`;
    if (e.xp > 0) html += `<div class="text-success">${esc(t('MOD_VOY_CLOCK_OFFLINE_XP', { xp: shortNumber(e.xp) }))}</div>`;
    for (const f of e.failed) html += `<div class="text-warning">${esc(couldNotText(f))}</div>`;
    if (e.started !== '') html += `<div>${esc(t('MOD_VOY_CLOCK_ENDED_STARTED', { what: startedNow(e) }))}</div>`;
    return `<div class="voyage-clock-ended"><div class="voyage-clock-ended-text">${html}</div>`
      + `<button type="button" class="btn btn-sm btn-outline-info" data-voyage-clock-do="close">${esc(t('MOD_VOY_CLOCK_CLOSE'))}</button></div>` + stranded + adrift;
  };
  /**
   * On a phone the status block (compass, land, travels) stacks to a screen or more, so the Under way block sits
   * above it there and keeps its place under it on a wider screen (the phone run, build .239). The movable blocks
   * below (src/page-layout.mjs) are not touched.
   */
  const PHONE = window.matchMedia?.('(max-width: 767.98px)');
  const place = () => {
    const wrap = wrapEl();
    const status = wrap?.parentElement?.querySelector(':scope > .voyage-status-block');
    if (wrap == null || status == null) return;
    const phone = PHONE?.matches === true;
    if (phone && wrap.nextElementSibling !== status) status.before(wrap);
    else if (!phone && status.nextElementSibling !== wrap) status.after(wrap);
  };
  PHONE?.addEventListener?.('change', () => { try { place(); } catch (e) { log('under way placement failed', e); } });
  /** Draws the block when what it shows changed, then moves its bars (every frame while the page is open). */
  // The ending is said once, politely, when it comes (build .367); one already there when the page opens is not.
  let announced = null;
  let primed = false;
  const announce = (v, e) => {
    const at = v === null && e !== null && !e.closed ? e.at : null;
    if (!primed) { primed = true; announced = at; return; }
    if (at === null || at === announced) return;
    announced = at;
    const live = wrapEl()?.querySelector('[data-voyage-live]');
    const text = blockEl()?.querySelector('.voyage-clock-ended-text')?.textContent ?? '';
    if (live != null && text !== '') live.textContent = text;
  };
  const render = () => {
    const el = blockEl();
    if (el === null) return;
    const v = cur();
    const e = ending();
    // The language is in it: after a live switch the block is drawn again in the new words.
    const lang = typeof setLang === 'string' ? setLang : '';
    const sig = lang + (v === null ? `e|${e?.at}|${e?.closed}|${state.adrift?.sig?.() ?? ''}|${state.trader?.status?.() ?? ''}` : `v|${v.at}|${v.walk.length}|${v.chain.length}|${v.fog === true}|${v.tow?.kind ?? ''}`);
    if (sig !== blockSig) {
      blockSig = sig;
      const html = on() || v !== null ? blockHtml() : '';
      el.innerHTML = html;
      wrapEl()?.classList.toggle('d-none', html === '');
      // Adrift's block wears amber at the top (5b part two); the rest the Voyage gold.
      wrapEl()?.classList.toggle('voyage-adrift-block', v === null && state.adrift?.isAdrift?.() === true);
      place();
      state.tips?.apply?.(el);
    }
    announce(v, e);
    if (v === null) { state.adrift?.renderBars?.(el); return; }
    const stepAll = v.of > 0 ? v.of : 1;
    const left = msLeft(v);
    const set = (k, f) => { const x = el.querySelector(`[data-voyage-clock="${k}"]`); if (x !== null) f(x); };
    // In the fog the hex's row tells the survey under way, its bar the survey action's.
    const surveying = v.fog === true && v.sv.length > 0 ? hexAt(v.sv[0].q, v.sv[0].r) : undefined;
    set('hex-label', (x) => {
      const text = surveying === undefined ? t(hopsOf(v)[v.at] === true ? 'MOD_VOY_CLOCK_THIS_HOP' : 'MOD_VOY_CLOCK_THIS_HEX')
        : t('MOD_VOY_FOG_SURVEYING', { at: at(surveying), level: `${surveying.surveyLevel}`, max: `${surveying.maxSurveyLevel}` });
      if (x.textContent !== text) x.textContent = text;
    });
    const aria = (x, share, text) => { const n = `${Math.round(Math.max(0, Math.min(1, share)) * 100)}`; if (x.getAttribute('aria-valuenow') !== n) x.setAttribute('aria-valuenow', n); if (text !== undefined && x.getAttribute('aria-valuetext') !== text) x.setAttribute('aria-valuetext', text); };
    set('hex-bar', (x) => { aria(x, 1 - v.left / stepAll); x.style.width = pct(1 - v.left / stepAll); x.classList.toggle('bg-warning', surveying !== undefined); x.classList.toggle('bg-info', surveying === undefined); });
    // Written only on change (.308: 1,400 DOM writes in 30 s for a dozen real changes, scan C-17); the hourglass as everywhere (A2-16).
    set('hex-time', (x) => { const h = helpLayout.timeHtml(t('MOD_VOY_CLOCK_OF_TIME', { done: C.clockText((stepAll - v.left) * C.TICK_MS), all: C.clockText(stepAll * C.TICK_MS) })); if (x.innerHTML !== h) x.innerHTML = h; });
    set('bar', (x) => { const all = Math.max(v.total, v.spent + left / C.TICK_MS) || 1; x.style.width = pct(v.spent / all); aria(x, v.spent / all, t(hopsOf(v).length > 0 && hopsOf(v).every((h) => h) ? 'MOD_VOY_CLOCK_HOP_OF' : 'MOD_VOY_CLOCK_HEX_OF', { at: `${v.at}`, of: `${v.walk.length - 1}` })); });
    set('left', (x) => { const h = esc(t('MOD_VOY_CLOCK_LEFT', { time: clockAt(Date.now() + left), left: '\u0001' })).replace('\u0001', helpLayout.timeHtml(duration(left))); if (x.innerHTML !== h) x.innerHTML = h; });
  };
  document.addEventListener('click', (ev) => {
    const b = ev.target instanceof Element ? ev.target.closest('[data-voyage-clock-do]') : null;
    if (b === null) return;
    const what = b.dataset.voyageClockDo;
    if (what === 'stop') stopHere();
    else if (what === 'close') { const e = ending(); if (e !== null) setEnding({ ...e, closed: true }); blockSig = undefined; render(); }
    else if (what === 'map') {
      const v = cur();
      const dest = v === null ? undefined : hexAt(v.walk[v.walk.length - 1].q, v.walk[v.walk.length - 1].r);
      try { state.openPage(game.pages.getObjectByID(CARTOGRAPHY_ID)); } catch {}
      if (dest !== undefined) setTimeout(() => { try { state.ship?.centreOn?.(dest); } catch (e) { log('map centre failed', e); } }, 100);
    }
  });
  /** The Here panel's chip while under way: { text, tip, tow, name, frac } or undefined. */
  const chip = () => {
    const v = cur();
    if (v === null) return undefined;
    const ms = msLeft(v);
    const left = duration(ms);
    // How much of the voyage is behind you, as the page's bar has it (the Here panel's travel bar, build .256).
    const frac = Math.min(1, Math.max(0, v.spent / (Math.max(v.total, v.spent + ms / C.TICK_MS) || 1)));
    return { text: left, tip: t(v.tow !== undefined ? 'MOD_VOY_ADRIFT_TOW_CHIP' : 'MOD_VOY_CLOCK_CHIP', { left, name: nameNow(v) }), tow: v.tow !== undefined, name: nameNow(v), frac };
  };

  // A setting turned off mid-voyage ends it where it stands; a save loaded off its route too.
  // A tow docks at once instead (5b part two: "Timed travel off: a tow under way docks at once").
  state.listeners.push(() => {
    const v = cur();
    if (v === null || on() || !usable()) return;
    if (v.tow !== undefined && state.settings.timedTravel?.() === false) dockNow(v); else end('stopped');
  });
  ctx.onCharacterLoaded(() => {
    try {
      const v = cur();
      if (v === null) return;
      const here = map()?.playerPosition;
      if (here === undefined || !onItsMap(v) || here.q !== v.walk[v.at].q || here.r !== v.walk[v.at].r) { log('saved voyage is off its route: ended'); end('stopped'); return; }
      if (game.activeAction !== skill()) { log('saved voyage had no active action: going on'); game.activeAction = skill(); game.renderQueue.activeSkills = true; }
      log(`voyage under way to ${v.name}: hex ${v.at + 1} of ${v.walk.length - 1}`);
    } catch (e) { log('voyage load check failed', e); }
  });

  const api = { routeMs, routePricer, priceText, on, setOff, placeName: nameNow, changeCourse, tick, stop, tally, paid, shutPay, receipts, iceChanged, offlineMessages, running: () => cur() !== null, stepsAhead, hexRefusal, /** When the voyage under way set off, which tells it from another; undefined with none. */ began: () => cur()?.began, render, chip, optionsFor, labelOf, doingNow, routeInfo, duration, clockAt, stopHere, stepping: () => stepping, confirmFog, confirmSetOff, encDone, holdForEncounter,
    /** A tow is under way (5b part two). */
    towing: () => cur()?.tow !== undefined,
    msLeft: () => { const v = cur(); return v === null ? 0 : msLeft(v); },
    /** Waiting out a storm (the flat mechanics): { name, left } or undefined; the look-ahead; Cancel; the passive tick. */
    stormWaitMax: C.STORM_WAIT_MAX_MS,
    /** The last ending's notice closed (the adrift one took its place, build .386). */
    closeEnding: () => { const e = ending(); if (e !== null && e.closed !== true) { setEnding({ ...e, closed: true }); blockSig = undefined; } },
    waitingStorm: () => (waiting === undefined ? undefined : { name: waiting.name, left: Math.max(0, waiting.until - state.gameNow()) }),
    cancelWait: () => cancelWait(false),
    waitTick,
    /** For a standing route (routes.mjs): its work, whether a leg can leave, the storm ahead, the leg under way. */
    startWork, workNow, workRefusal, workHeld, workLack, canLeave, stormWait, nameOfHex, labelHtml, mediaOf, reasonText, loadHere,
    onLeg: () => cur()?.rt === 1,
    /** The game clock's tick (build .421), run first in the skill's passive tick. */
    gameTick,
    /** A plain hex for the cargo and task deadlines: your fastest vessel's sea hex, an easy land hex at your mount's
     * speed; undefined while timed travel is off (no deadlines then). */
    seaHexMs: () => { if (!on()) return undefined; const hulls = [hullOf('ship'), hullOf('boat')].filter(Boolean); return hulls.length === 0 ? undefined : Math.min(...hulls.map(C.seaMs)); },
    landHexMs: () => (on() ? C.LAND_MS / Math.max(0.1, state.land?.speed?.() ?? 1) : undefined),
    // The map's route line (route-line.mjs, build .272): the walk split at the hex you are on, or null.
    route: () => { const v = cur(); return v !== null && onItsMap(v) ? C.routeParts(v) : null; } };
  state.clock = api;
  return api;
}
