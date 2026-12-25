// The gates. Skills, combat and trade each have one, all failing open: any error, unknown hex, dormant or relaxed
// mode, the "Voyage rules" switch off, Golbin Raid or the tutorial (state.active) means vanilla behaviour.
//
// Skills, two layers:
//  1. Entry points: the UI method a skill uses to start (Woodcutting.selectTree, Mining.onRockClick, ...) is checked
//     BEFORE it changes any selection, so a refused start leaves the page exactly as it was. Vanilla changes the
//     selection first and only then calls start(); refusing there strands the selection (the "first click does
//     nothing" bug of build .2).
//  2. Game.idleChecker(action), the one call every start goes through. Returning true refuses the start. This is the
//     backstop for any path that does not go through a known entry point. Worker Folks patches it too; the loader
//     chains the patches. Since phase 6b a start Worker Folks gives a Folk is judged where that Folk stands
//     (`lockedFor`, `zoneLockedFor`, the rate), with a toast instead of the lock popup.
// Combat: CombatManager.checkAreaEntryRequirements, called by every area/dungeon/stronghold/depth selection.
// Trade: the bank's sell entries and Shop.buyItemOnClick. The Township trader is not trade: it follows
// the Township rule (a town or port), decided 15 Oct 2026.
// Hiring (Worker Folks, optional): hires follow the Township rule; since phase 6b every Folk has a place, and
// Promote, Fire, Settle, picking it for a skill and its gear need you within 1 hex of it (guards through its API).

/**
 * Skill UI methods that start the skill. `cls` is a thunk: game classes are top-level `class` declarations, global
 * bindings but NOT properties of globalThis, and a ReferenceError means the class is absent (expansion not loaded).
 * `when`: 'inactive' refuses only when the skill is not running (a click on a running skill stops it, which must
 * always work); 'always' refuses every call (skills without an active state: Farming, Township). `quiet` methods
 * are refused without a modal (they are called in loops by the listed ones). With an `unattended` list, a call made
 * outside the player's input (another mod on a timer, such as SEMI Auto Township repairing after every hourly
 * Township tick) runs as vanilla for the listed methods and is refused without a modal for the rest; the player's
 * own clicks are gated as usual (the user, 26 Oct 2026).
 */
// Modal buttons: confirm green, cancel blue outline (the game's default cancel is red; grey means disabled).
const SWAL_CLASS = { popup: 'voyage-ui', confirmButton: 'btn btn-success m-1', cancelButton: 'btn btn-outline-info m-1' };

const ENTRY_POINTS = [
  { skillId: 'melvorD:Woodcutting', className: 'Woodcutting', cls: () => Woodcutting, methods: ['selectTree'], when: 'inactive' },
  { skillId: 'melvorD:Mining', className: 'Mining', cls: () => Mining, methods: ['onRockClick'], when: 'inactive' },
  { skillId: 'melvorD:Fishing', className: 'Fishing', cls: () => Fishing, methods: ['onAreaStartButtonClick'], when: 'inactive' },
  { skillId: 'melvorD:Thieving', className: 'Thieving', cls: () => Thieving, methods: ['startThieving'], when: 'inactive' },
  { skillId: 'melvorD:Firemaking', className: 'Firemaking', cls: () => Firemaking, methods: ['burnLog'], when: 'inactive' },
  { skillId: 'melvorD:Cooking', className: 'Cooking', cls: () => Cooking, methods: ['onActiveCookButtonClick'], when: 'inactive' },
  // Smithing, Fletching, Crafting, Herblore, Runecrafting and Summoning share the artisan Create button; this.id decides.
  { className: 'ArtisanSkill', cls: () => ArtisanSkill, methods: ['createButtonOnClick'], when: 'inactive' },
  { skillId: 'melvorD:Magic', className: 'AltMagic', cls: () => AltMagic, methods: ['castButtonOnClick'], when: 'inactive' },
  { skillId: 'melvorD:Farming', className: 'Farming', cls: () => Farming, when: 'always',
    methods: ['plantPlotOnClick', 'plantAllOnClick', 'plantAllSelectedOnClick', 'harvestPlotOnClick', 'harvestAllOnClick', 'plantRecipe', 'plantAllRecipe'] },
  { skillId: 'melvorD:Township', className: 'Township', cls: () => Township, when: 'always',
    // repairBuilding is the per-building Repair button (the game calls it nowhere else), so it gets the popup too.
    methods: ['buildBuilding', 'repairBuilding', 'repairAllBuildings', 'repairAllBuildingsInCurrentBiome', 'repairAllBuildingsFromStorageType'],
    quiet: ['processConversionToTownship', 'processConversionFromTownship'],
    unattended: ['repairAllBuildings', 'repairAllBuildingsInCurrentBiome', 'repairAllBuildingsFromStorageType', 'repairBuilding'] },
  // The Township trader moves goods between the bank and the town: refused when its confirm dialog would open, so the
  // player never confirms a conversion that is then refused. The conversions above are the quiet backstop.
  { skillId: 'melvorD:Township', className: 'TownshipConversionElement', cls: () => TownshipConversionElement, when: 'always',
    methods: ['createConvertToSwal', 'createConvertFromSwal'] },
  { skillId: 'melvorItA:Harvesting', className: 'Harvesting', cls: () => Harvesting, methods: ['onVeinClick'], when: 'inactive' },
];

/** Worker Folks' Hiring skill and its hire purchases (shop ids `worker_folks:Hire_<Tier>`). */
const HIRING_ID = 'worker_folks:Hiring';
const HIRE_PURCHASE_PREFIX = 'worker_folks:Hire_';
/** The trade refusal sentence per trade kind (languages/en.json). */
const TRADE_ONLY_KEYS = { sell: 'MOD_VOY_GATE_TRADE_ONLY_SELL', buy: 'MOD_VOY_GATE_TRADE_ONLY_BUY' };

/**
 * Whether your levels reach an action: { ok, level, abyssal }. An Abyss action asks an abyssal level of its skill
 * beside the ordinary one; `level` is the one still short (the ordinary first), or, once reached, the one it is known
 * by, `abyssal` true when that is an abyssal level. `abyss` false (no Abyss map to stand on): never an abyssal one.
 */
export function actionReach(action, skill, abyss = true) {
  const level = action?.level ?? 1;
  const deep = action?.abyssalLevel ?? 0;
  const short = level > (skill?.level ?? 1);
  const shortDeep = deep > (abyss ? skill?.abyssalLevel ?? 0 : 0);
  const abyssal = !short && deep > 0;
  return { ok: !short && !shortDeep, level: abyssal ? deep : level, abyssal };
}

export function install(ctx, { state, rules, terrainMod, zones, helpLayout, slayerModel: SM, log }) {
  /** actionReach for the game now, for the other modules too. */
  const reach = (action, skill) => actionReach(action, skill, state.abyss !== undefined);
  state.actionReach = reach;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  /** Map colours are picked for tinting hexes; for text on the dark modal, lift dark ones towards white. On the
   *  Light theme's white modal darken them instead, step by step, until they reach 4.5:1 on white. */
  const textColour = (css) => {
    const m = /^#([0-9a-f]{6})$/i.exec(css ?? '');
    if (m === null) return css ?? 'inherit';
    const n = parseInt(m[1], 16);
    const ch = (shift) => (n >> shift) & 0xff;
    const hex = (rgb) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
    const rgb = [ch(16), ch(8), ch(0)];
    if (!document.body.classList.contains('darkMode')) {
      const lin = (v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
      const onWhite = (c) => 1.05 / (0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]) + 0.05);
      let c = rgb;
      for (let k = 1; onWhite(c) < 4.5 && k <= 20; k++) c = rgb.map((v) => v * (1 - k * 0.05));
      return hex(c);
    }
    const lum = 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2];
    const mix = lum < 110 ? 0.55 : lum < 160 ? 0.4 : lum < 200 ? 0.2 : 0; // 4.5:1 on the dark modal for every map colour (.308, C2-05)
    return hex(rgb.map((v) => v + (255 - v) * mix));
  };
  const coloured = (label, css) => ({ text: label, html: `<b style="color:${textColour(css)}">${esc(label)}</b>` });
  const biome = (cls) => { const info = terrainMod.CLASS_INFO[cls]; return coloured(info === undefined ? cls : getLangString(terrainMod.classKey(cls)), info?.css); };
  const feature = (f) => { const info = terrainMod.FEATURE_INFO[f]; return coloured(info === undefined ? f : getLangString(terrainMod.featureKey(f)), info?.css); };
  const placeName = (name) => coloured(terrainMod.areaLabel(name));
  // The rule of the map you stand on (Harvesting has its own on the Abyss).
  const hereM = () => state.mOf?.(state.position());
  const ruleNoun = (skillId, m = hereM()) => getLangString(rules.ruleNounKey(skillId, m));
  /** The skill's name as the rules show it (Magic is "Alt. Magic"), else the game's own name. */
  const skillLabel = (skillId, fallback) => { const k = rules.ruleLabelKey(skillId); return k === undefined ? fallback : getLangString(k); };
  /** `more`: a count follows with its own "or", so these are listed with commas only ("City, Capital, Market or 3 more"). */
  const join = (list, more = false) => {
    const sep = getLangString('MOD_VOY_GATE_LIST_OR');
    const comma = getLangString('MOD_VOY_GATE_LIST_SEP'); // "City, Capital or Port", not "or ... or" (build .386)
    const seq = (xs) => (more ? xs.join(comma) : xs.length <= 2 ? xs.join(sep) : `${xs.slice(0, -1).join(comma)}${sep}${xs[xs.length - 1]}`);
    // One name once: Mining's Snowlands-with-mountain combo adds a "mountain" feature labelled like the Mountain
    // class, so the lock popup read "... or Rock or Mountain" after "Mountain or Highlands" (16 Oct 2026).
    const parts = list.filter((p, i) => list.findIndex((o) => o.text === p.text) === i);
    return { text: seq(parts.map((p) => p.text)), html: seq(parts.map((p) => p.html)) };
  };
  /**
   * One modal line from a language key: `vars` are HTML-safe (escaped or coloured() html); the plain text for the
   * notification fallback is the same line with the tags stripped.
   */
  const unesc = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  const line = (key, vars = {}) => {
    const html = templateLangString(key, vars);
    return { text: unesc(html.replace(/<[^>]*>/g, '')), html };
  };

  /** What the rule asks for, e.g. "Forest or Trees", each term coloured. */
  const need = (skillId, m = hereM()) => {
    const terms = rules.ruleTerms(skillId, m);
    if (terms.land) return coloured(ruleNoun(skillId, m));
    const parts = [...terms.classes.map(biome), ...terms.features.map(feature), ...terms.pois.map(placeName), ...terms.areas.map(placeName)];
    // No more than three in a sentence (.308, scan C-14/C2-08): the rest is a count, the journal's Guide has the list.
    if (parts.length === 0) return coloured(ruleNoun(skillId, m));
    if (parts.length <= 3) return join(parts);
    // Still a { text, html } pair: a plain string here printed a raw "${need}" in the lock popup (Folks scan A-39, .311).
    const first = join(parts.slice(0, 3), true);
    const more = templateLangString('MOD_VOY_GATE_NEEDS_MORE', { n: `${parts.length - 3}` });
    return { text: `${first.text}${more}`, html: `${first.html}${esc(more)}` };
  };
  /** Where the player is: biome, or "Cloud" when the hex is under cloud. */
  const here = (rec) => (rec.cloud === true ? coloured(getLangString(terrainMod.CLOUD_KEY), terrainMod.CLOUD_INFO.css) : biome(rec.t));

  /** Human name of the POI on a table hex, via the live map when it is discovered; the raw id otherwise. */
  const poiName = (rec) => {
    try {
      const hex = game.cartography?.activeMap?.getHex(new HexCoords(rec.q, rec.r));
      const poi = hex?.pointOfInterest;
      if (poi !== undefined && poi.isDiscovered) return poi.name;
    } catch {}
    return terrainMod.areaLabel(rec.poi);
  };
  /**
   * HTML: the place's name is escaped and bold, so callers pass it as is (build .315: escaped again, the tags showed).
   * `bare` leaves the name out, for a line that has just said it.
   */
  const whereIs = (pos, hex, distance, bare = false) => {
    const dir = getLangString(`MOD_VOY_DIR_SHORT_${terrainMod.directionLabel(pos, hex)}`);
    const name = bare ? undefined : hex.poi ? poiName(hex) : hex.area ? terrainMod.areaLabel(hex.area) : undefined;
    const place = name === undefined ? '' : templateLangString('MOD_VOY_GATE_WHERE_PLACE', { name: `<b>${esc(name)}</b>` }); // a name in bold (.308, C2-07)
    const hexes = templateLangString(distance === 1 ? 'MOD_VOY_HEXES_ONE' : 'MOD_VOY_HEXES_MANY', { count: `${distance}` });
    return templateLangString('MOD_VOY_GATE_WHERE', { hexes, dir, place });
  };
  const compassLine = (reading) => state.compass?.describe(reading);
  /**
   * `icon`: a picture that isn't a skill's (an action, a combat area). A skill's own icon comes with its name. Message popup layout (build .94): one picture on top, the action or area's when there is one, else the
   * warning sign; never both. `guide`: the Captain's Journal page this rule is taught on (phase 4), linked in the
   * footer and written the first time. `plan`: a function giving Plan a voyage's target (build .119):
   * a third, blue outline button that opens the planner on it. Shown only when the planner is there and the target
   * has somewhere known to go.
   */
  const modal = (title, icon, lines, { withMap = true, guide, plan } = {}) => {
    try {
      const page = game.pages.getObjectByID('melvorAoD:Cartography');
      let target;
      try { target = plan?.(); } catch (e) { log('plan target failed', e); }
      const planned = withMap && state.planner !== undefined && target !== undefined && target.hexes.length > 0;
      const fire = (params) => SwalLocale.fire(params).then((result) => {
        if (withMap && result.isConfirmed) state.openPage(page);
        else if (planned && result.isDenied) state.planner.planTo(target);
      });
      const params = {
        didRender: state.popupDidRender,
        title,
        html: helpLayout.msgHtml(lines.map((l) => l.html)),
        ...(icon ? { imageUrl: icon, ...helpLayout.MSG_IMAGE } : { icon: 'warning' }),
        showCancelButton: withMap,
        confirmButtonText: getLangString(withMap ? 'MOD_VOY_GATE_BUTTON_MAP' : 'MOD_VOY_BUTTON_OK'),
        cancelButtonText: getLangString('MOD_VOY_GATE_BUTTON_STAY'),
        ...(planned ? { showDenyButton: true, denyButtonText: getLangString('MOD_VOY_PLAN_BUTTON') } : {}),
        // "Go to map" is filled blue, Stay blue outline (the user, 16 Oct 2026: "Only Go to map"; it was outline since .86);
        // a plain OK stays green.
        customClass: (() => { const c = withMap ? { ...SWAL_CLASS, confirmButton: 'btn btn-info m-1', denyButton: 'btn btn-outline-info m-1' } : SWAL_CLASS; return typeof createSwalCustomClass === 'function' ? createSwalCustomClass(c) : c; })(),
      };
      // The footer is asked for on every showing: "A new page" the first time, "Read more" after "Back to the lock".
      const show = () => {
        const footer = guide === undefined ? undefined : state.journal?.footer(guide, show);
        fire(footer !== undefined ? { ...params, footer } : params);
      };
      show();
    } catch (e) {
      log('modal failed, using notification', e);
      try { game.notifications.createErrorNotification('voyage:locked', lines.map((l) => l.text).join(' ')); } catch {}
    }
  };

  // ---------------------------------------------------------------------------------------------------- skills
  const on = () => state.active();

  /**
   * The Abyss (abyss.mjs): a skill set to the other realm's work is done on the other map. 'abyss' or 'world' when the
   * skill's realm belongs to the map `where` is not ('world' or 'abyss'; the map you are on by default), else undefined.
   */
  const awayFor = (skillId, where, action) => {
    const a = state.abyss;
    if (a === undefined) return undefined;
    let m;
    try {
      const skill = game.skills.getObjectByID(skillId);
      // Only skills with work in both realms: Voyage, Cartography and the like are done anywhere.
      const opts = typeof skill?.getRealmOptions === 'function' ? skill.getRealmOptions() : [];
      // An action named (a Folk's work on its own hex) belongs to its own realm's map: the skill's realm follows the
      // realm you are in, so a Melvor tree read as Abyss work while you stood on the Abyss (17 Dec 2026).
      const own = action === undefined || action === null ? undefined : a.mapOfAction(action);
      m = opts.some((r) => a.abyssRealm(r)) ? own ?? a.mapOfSkill(skill) : undefined;
    } catch { m = undefined; }
    return m !== undefined && m !== (where ?? a.here()) ? m : undefined;
  };
  /**
   * The map a Folk works on: yours while it is with you, else its place's ('abyss' for a place on the Abyss; a place
   * with no map, as every older Worker Folks keeps it, is a world hex).
   */
  const folkMap = (folk) => (folk?.travel === 'with' ? undefined : state.mOf?.(folk?.place) === 'abyss' ? 'abyss' : 'world');
  /** Worker Folks keeps a place's map (its API v17): Folks may be hired, put down and work on the Abyss. */
  const folksMapOk = () => state.folksMapOk?.() === true;
  /** undefined when the skill may start here (or the gate is off); otherwise the position and its record. */
  const lockedAt = (skillId, pos, where, action) => {
    if (!on() || pos === undefined || pos === null) return undefined;
    const away = awayFor(skillId, where, action);
    if (away !== undefined) return { pos, rec: state.recordAt(pos) ?? { q: pos.q, r: pos.r, t: 'grasslands' }, away };
    if (!rules.isGated(skillId)) return undefined;
    // A saved place with no map is a world hex, a game hex reads its own map: recordAt keeps them apart.
    const rec = state.recordAt(pos);
    if (rules.allowedAt(skillId, rec, state.ruleOpts())) return undefined;
    return { pos, rec };
  };
  const lockedHere = (skillId) => lockedAt(skillId, state.position());
  // Phase 6b: the Folk a start of this skill goes to (Worker Folks' API), or undefined when it is yours.
  const folkActor = (skillId) => {
    if (!state.folksGuarded) return undefined;
    try { return state.folksApi?.()?.workerOf?.(skillId); } catch (e) { log('folk actor failed', e); return undefined; }
  };
  // The same Folk for the rate on every action: Worker Folks' light lookup ({ id, place, travel }, API 9) skips the
  // full view workerOf copies; older Folks fall back to workerOf.
  const folkPlace = (skillId) => {
    if (!state.folksGuarded) return undefined;
    try {
      const api = state.folksApi?.();
      return typeof api?.actorOf === 'function' ? api.actorOf(skillId) : api?.workerOf?.(skillId);
    } catch (e) { log('folk place failed', e); return undefined; }
  };
  /**
   * A Folk picked for this skill while busy on another moves to your hex when it starts, unless it goes back to its kept
   * job; a Folk with you is put down on your hex too.
   */
  const movesHere = (folk, skillId) => folk.travel === 'with' || (folk.skillId !== skillId && !keptJob(folk, skillId));
  /** lockedHere, or, for a start that goes to a Folk, locked where it stands ({ pos, rec, folk }); no place is free. */
  const lockedFor = (skillId) => {
    const folk = folkActor(skillId);
    if (folk === undefined) return lockedHere(skillId);
    // A Folk given its work where it stands (a walk's end, its boat's water): the realm is that work's, not the one
    // the skill's page shows, which follows the map you are on.
    const locked = movesHere(folk, skillId) ? lockedAt(skillId, state.position()) : lockedAt(skillId, folk.place, folkMap(folk), arriving(folk) ? arrivingAction() : undefined);
    return locked === undefined ? undefined : { ...locked, folk };
  };
  // A Folk's kept job (crew-model.mjs): the job it lost to you taking the skill back, which you may give it again from
  // anywhere. Kept in the Voyage save; without the skill or the crew model there is none and the walk rule holds.
  const jobsRecord = () => {
    const r = state.voyageSkill?.()?.record;
    return r !== null && typeof r === 'object' && r.jobs !== null && typeof r.jobs === 'object' ? r : undefined;
  };
  const keptJob = (folk, skillId) => {
    const r = jobsRecord();
    return r !== undefined && state.crewModel?.keptJob(r.jobs, folk, skillId) === true;
  };
  const updateJobs = (fn) => {
    const r = jobsRecord();
    if (r !== undefined && state.crewModel !== undefined) r.jobs = fn(state.crewModel, r.jobs);
  };
  /** A Folk's refusal is a toast with the reason, never the lock popup (its own Worker box says it before the click). */
  const toastFolk = (text) => { try { game.notifications.createErrorNotification('voyage:folk', text); } catch {} };
  /**
   * Cartography is yours alone (rules.FOLK_NEVER): { reason } for a Folk given it, else undefined. With Voyage loaded,
   * the rules on or off (the user, 23 Oct 2026); Worker Folks alone hands it out as any other skill.
   */
  /** Worker Folks' Quartermaster job (API v11): it sails with you or it is not the Quartermaster. */
  const QUARTERMASTER = 'worker_folks:Quartermaster';
  const COURIER = 'voyage:Courier';
  const FISHING = 'melvorD:Fishing';
  const yoursAlone = (folk, skillId) => {
    if (folk === undefined || !rules.folkNever(skillId)) return undefined;
    return { reason: line('MOD_VOY_FOLK_YOURS_ALONE', { name: esc(folk.name), skill: esc(skillLabel(skillId, game.skills.getObjectByID(skillId)?.name ?? skillId)) }).text };
  };
  /** The skills a Folk may be offered here: Worker Folks' list without those that are yours alone. */
  state.folkSkillAllowed = (skillId) => yoursAlone({ name: '' }, skillId) === undefined;
  const folkWorkText = (skillId, { rec, folk, away }) => (away !== undefined ? folkAwayText(skillId, away, folk) : line('MOD_VOY_FOLK_WORK_NEEDS', {
    name: esc(folk.name), here: here(rec).html, skill: esc(skillLabel(skillId, game.skills.getObjectByID(skillId)?.name ?? skillId)), need: need(skillId, rec?.m).html,
  }).text);
  /** A Folk's work that belongs to the other map (`away`, 'abyss' or 'world'): where it is done. */
  const folkAwayText = (skillId, away, folk) => line(away === 'abyss' ? 'MOD_VOY_FOLK_AWAY_ABYSS' : 'MOD_VOY_FOLK_AWAY_WORLD', {
    folk: esc(folk.name), skill: esc(skillLabel(skillId, game.skills.getObjectByID(skillId)?.name ?? skillId)), home: esc(state.abyss?.names?.().home ?? ''),
  }).text;
  /** True when the gate refuses a gated skill on the player's hex (the ship's clock leaves it to the gate). */
  state.skillLockedHere = (skillId) => lockedHere(skillId) !== undefined;
  /** Where the skill's running action is done: a Folk's own place while it works the skill apart from you, else your hex. */
  state.workHex = (skillId) => {
    const folk = folkPlace(skillId);
    return folk === undefined || folk.travel === 'with' ? state.position() : folk.place;
  };
  /** skillLockedHere, judged where the running action is done. */
  state.skillLockedAtWork = (skillId) => lockedFor(skillId) !== undefined;
  // True when Worker Folks will handle this start itself. Older versions have no answer: the player's rules apply.
  state.startGoesToFolk = (action) => {
    if (!state.folksGuarded) return false;
    try { return state.folksApi?.()?.startGoesToFolk?.(action) === true; } catch (e) { log('folk start check failed', e); return false; }
  };

  /**
   * The lines for work or a place on the other map (abyss.mjs): where it is done, and the portal of the map you are on,
   * with its distance and way. `away` is the map it belongs to.
   */
  const describeAway = (name, away, pos) => {
    const a = state.abyss;
    const n = a.names();
    const lines = [line(away === 'abyss' ? 'MOD_VOY_ABYSS_AWAY_ABYSS' : 'MOD_VOY_ABYSS_AWAY_WORLD', { name: esc(name), portal: esc(n.portal), gate: esc(n.gate), home: esc(n.home) })];
    const portal = a.onAbyss() ? a.GATE : a.PORTAL;
    const d = pos === undefined ? undefined : terrainMod.hexDistance(pos, portal);
    if (d !== undefined && d > 1) {
      const rec = state.terrain.get(portal.q, portal.r) ?? portal;
      lines.push(line('MOD_VOY_ABYSS_PORTAL_WHERE', { where: whereIs(pos, rec, d) }));
    } else lines.push(line('MOD_VOY_ABYSS_PORTAL_HERE'));
    return { name, lines, need: lines[0].text, where: undefined };
  };
  const describe = (skill, skillId, { pos, rec, away }) => {
    if (away !== undefined) return describeAway(skillLabel(skillId, skill?.name ?? skillId), away, pos);
    // The hex judged decides the rule's map (a Folk's world place while you are on the Abyss).
    const n = need(skillId, rec?.m);
    const h = here(rec);
    const name = skillLabel(skillId, skill?.name ?? skillId);
    const lines = [line('MOD_VOY_GATE_NEEDS', { name: esc(name), need: n.html, here: h.html })];
    const near = state.nearestFor(skillId, pos);
    let where;
    if (near !== undefined) {
      const terms = rules.ruleTerms(skillId, rec?.m);
      const matchOf = (hex) => (terms.classes.includes(hex.t) ? biome(hex.t)
        : terms.features.some((f) => terrainMod.hasFeature(hex, f)) ? feature(terms.features.find((f) => terrainMod.hasFeature(hex, f)))
          : hex.poi && terms.pois.includes(hex.poi) ? placeName(hex.poi)
            : hex.area && terms.areas.includes(hex.area) ? placeName(hex.area) : undefined);
      const match = matchOf(near.hex);
      where = whereIs(pos, near.hex, near.distance);
      // A place that is the ground itself is named once ("Nearest Void Enclave: 1 hex NW", not again in brackets).
      const byPlace = match !== undefined && [near.hex.poi, near.hex.area].some((x) => x && placeName(x).html === match.html);
      if (match !== undefined) lines.push(line('MOD_VOY_GATE_NEAREST', { match: match.html, where: byPlace ? whereIs(pos, near.hex, near.distance, true) : where }));
      else {
        // The nearest hex works by grace: name what is next door (phase 2 re-run, 16 Oct 2026: the noun made "Nearest
        // a town or port: 2 hexes SW").
        const from = rules.graceFrom(skillId, near.hex, state.ruleOpts()).map(matchOf).find((m) => m !== undefined);
        lines.push(from !== undefined
          ? line('MOD_VOY_GATE_NEAREST_GRACE', { match: from.html, where })
          : line('MOD_VOY_GATE_NEAREST_ANY', { where }));
      }
    } else {
      lines.push(line('MOD_VOY_GATE_NONE_KNOWN', { need: n.html }));
      // The compass only speaks when the map has nothing to say: a known place already gives distance and way.
      const compass = compassLine(state.compass?.readingFor(skillId, pos));
      if (compass !== undefined) lines.push(compass);
    }
    // `need` and `where` as plain text, for a short line elsewhere (the Shop's hire card, build .386).
    return { name, lines, need: n.text, where: where === undefined ? undefined : unesc(where.replace(/<[^>]*>/g, '')) };
  };

  /** The action a skill's entry point was about to start, for Plan a voyage's "on arrival" (build .119). */
  const actionOfCall = (skillId, self, args) => {
    try {
      switch (skillId) {
        case 'melvorD:Woodcutting': case 'melvorD:Mining': return args[0];
        case 'melvorD:Fishing': return self.selectedAreaFish?.get(args[0]);
        case 'melvorD:Thieving': return args[1];
        case 'melvorD:Astrology': return args[0];
        default: return undefined;
      }
    } catch { return undefined; }
  };
  const showLocked = (skill, skillId, locked, args = []) => {
    const d = describe(skill, skillId, locked);
    if (locked.away !== undefined) {
      log(`refused ${skillId}: its realm's work is on the other map (${locked.away})`);
      // Plan a voyage goes through the portal to where the clicked action is done (planner.mjs); a skill without one has
      // nowhere to head for.
      const awayAction = actionOfCall(skillId, skill, args);
      const plan = awayAction === undefined ? undefined : () => state.planner?.forAction(skillId, awayAction, []);
      modal(templateLangString('MOD_VOY_GATE_LOCKED_TITLE', { name: d.name }), undefined, d.lines, { guide: 'terrain', plan });
      return;
    }
    log(`refused ${skillId} at (${locked.pos.q},${locked.pos.r}) ${locked.rec.t}`);
    const action = actionOfCall(skillId, skill, args);
    // A clicked ore, tree or fish with its own zone (Mithril in the snow): the nearest place and the compass aim at
    // where that one works, not at the skill anywhere (user report, 3 Nov 2026: the compass sent a Mithril miner
    // north-east, toward the nearest copper rock, with every Mithril hex to the south).
    const zone = zonedTargets(action, skillId, locked.pos);
    const lines = zone === undefined ? d.lines : [d.lines[0], line('MOD_VOY_ZONE_NEEDS', { name: esc(action.name ?? action.id), need: zoneNeed(zone.zone).html }), ...zone.lines];
    const plan = () => {
      const near = zone !== undefined ? zone.best : state.nearestFor(skillId, locked.pos);
      return state.planner?.forAction(skillId, action, near === undefined ? [] : [near.hex]);
    };
    modal(templateLangString('MOD_VOY_GATE_LOCKED_TITLE', { name: d.name }), undefined, lines, { guide: 'terrain', plan });
  };

  /**
   * True while the browser is dispatching the player's own click, tap or key press (`window.event`). A timer, the
   * game loop (setInterval) or another mod's polling runs outside any event, even a second after a click. User
   * activation (`navigator.userActivation`) lasts seconds after a click, so a timer firing then passed for the
   * player; it is only the fallback where `window.event` is missing.
   */
  const INPUT_EVENTS = new Set(['click', 'dblclick', 'auxclick', 'mousedown', 'mouseup', 'pointerdown', 'pointerup',
    'touchstart', 'touchend', 'keydown', 'keyup', 'keypress', 'submit', 'change', 'input']);
  const playerInput = () => {
    if (!('event' in window)) return navigator.userActivation?.isActive ?? true;
    const ev = window.event;
    return ev !== undefined && ev.isTrusted === true && INPUT_EVENTS.has(ev.type);
  };

  // Layer 1: entry points, checked before the selection changes.
  for (const ep of ENTRY_POINTS) {
    let cls;
    try { cls = ep.cls(); } catch (e) {
      if (e instanceof ReferenceError) { log(`entry point ${ep.className} absent (expansion not loaded)`); continue; }
      cls = undefined;
    }
    const wrap = (method, quiet) => {
      if (typeof cls !== 'function' || typeof cls.prototype?.[method] !== 'function') {
        console.warn(`[Voyage] entry point ${ep.className}.${method} not found; gated by the backstop only`);
        return;
      }
      const unattended = ep.unattended?.includes(method) === true;
      ctx.patch(cls, method).replace(function (original, ...args) {
        try {
          const id = ep.skillId ?? this.id;
          const byPlayer = ep.unattended === undefined || playerInput();
          if ((byPlayer || !unattended) && rules.isGated(id) && (ep.when === 'always' || !this.isActive)) {
            const locked = lockedFor(id);
            if (locked !== undefined) {
              if (!byPlayer) log(`refused ${id}.${method} without a click behind it, quietly`);
              if (quiet || !byPlayer) return undefined;
              if (locked.folk !== undefined) toastFolk(folkWorkText(id, locked));
              else showLocked(ep.skillId !== undefined ? game.skills.getObjectByID(id) ?? this : this, id, locked, args);
              return undefined;
            }
          }
        } catch (e) {
          console.error('[Voyage] entry gate failed open', e);
        }
        return original(...args);
      });
    };
    ep.methods.forEach((m) => wrap(m, false));
    (ep.quiet ?? []).forEach((m) => wrap(m, true));
    log(`entry points ${ep.className}.${[...ep.methods, ...(ep.quiet ?? [])].join('/')} wrapped`);
  }

  // Rate: a gated skill running on a penalised hex takes proportionally longer per action. Skill.modifyInterval is
  // the one place every skill's base interval passes through (timer, skill page, offline replay).
  const rawRate = (skillId) => {
    try {
      if (!on() || !rules.isGated(skillId)) return 1;
      // A Folk's skill runs at the rate of the Folk's hex (6b); one with no place yet at full rate.
      const folk = folkPlace(skillId);
      if (folk !== undefined && folk.place === null) return 1;
      // A worn boat (the Folk fleet) slows the Folk fishing from it.
      return rules.rateAt(skillId, state.recordAt(folk === undefined || folk.travel === 'with' ? state.position() : folk.place), state.ruleOpts()) * (state.fleet?.rate?.(skillId, folk) ?? 1);
    } catch { return 1; }
  };
  const intervalRate = (skillId) => { const r = rawRate(skillId); return r > 0 && r < 1 ? r : 1; };
  const lastRate = new Map();
  // Every interval of every skill passes through the patch below, about once a tick in a catch-up (build .728): the
  // rate is kept per skill for the hex it was read on, and read again when that hex changes (you or the Folk moved), a
  // setting or what you know changes (the listeners below), or after a game minute (RATE_TTL ticks), for what changes
  // without a listener inside a catch-up (a survey, a cloud cleared). Without the skill's tick count, never kept.
  const RATE_TTL = 1200;
  const rateKept = new Map();
  let rateEpoch = 0;
  const ticksNow = () => state.voyageSkill?.()?.passiveTicks;
  let onKept = { v: false, at: -Infinity, epoch: -1 };
  /** on(), kept like the rates (the rules switch, the tutorial and a load bump the epoch). */
  const gateOn = () => {
    const now = ticksNow();
    if (now !== undefined && onKept.epoch === rateEpoch && now - onKept.at < RATE_TTL && now >= onKept.at) return onKept.v;
    const v = on();
    if (now !== undefined) onKept = { v, at: now, epoch: rateEpoch };
    return v;
  };
  const keptRate = (skillId) => {
    if (!gateOn() || !rules.isGated(skillId)) return 1;
    const folk = folkPlace(skillId);
    const hex = folk === undefined || folk.travel === 'with' ? state.position() : folk.place;
    const now = ticksNow();
    const k = rateKept.get(skillId);
    const m = hex != null ? state.mOf(hex) : undefined;
    if (k !== undefined && hex != null && now !== undefined && k.epoch === rateEpoch && now - k.at < RATE_TTL && now >= k.at
      && k.q === hex.q && k.r === hex.r && k.m === m) return k.rate;
    const rate = intervalRate(skillId);
    if (hex != null && now !== undefined) rateKept.set(skillId, { rate, q: hex.q, r: hex.r, m, at: now, epoch: rateEpoch });
    return rate;
  };
  /** Forgets the kept rates: settings, knowledge, a load. */
  const forgetRates = () => { rateEpoch += 1; rateKept.clear(); };
  state.listeners.push(forgetRates);
  ctx.onCharacterLoaded(forgetRates);
  state.mapSwitchHooks?.push(forgetRates);
  ctx.patch(Skill, 'modifyInterval').after(function (interval) {
    const rate = keptRate(this.id);
    if (lastRate.get(this.id) !== rate) { lastRate.set(this.id, rate); log(`${this.id} interval rate ${rate} (${interval} ms -> ${Math.round(interval / rate)} ms)`); }
    return rate === 1 ? undefined : Math.round(interval / rate);
  });
  /** Rate 0..1 of a gated skill on the player's hex (0 = locked); 1 when the gate is off. */
  state.rateAt = rawRate;

  // Skill pages cache their displayed intervals; refresh the gated ones when the position or the rules change.
  const refreshRates = () => {
    for (const id of rules.gatedSkillIds()) {
      try {
        // Only where the rate moved since the game last asked (build .401): a dirtied page recomputes every recipe's
        // interval through the patch above.
        const last = lastRate.get(id);
        if (last !== undefined && last === intervalRate(id)) continue;
        const rq = game.skills.getObjectByID(id)?.renderQueue;
        if (rq === undefined) continue;
        if ('treeRates' in rq) rq.treeRates = true;
        if ('rates' in rq) rq.rates = true;
        if ('progressBar' in rq) rq.progressBar = true;
      } catch {}
    }
  };

  /** Why a zoned skill has nothing for you on this hex ('' when something fits, or it is not zoned): the panel's words. */
  const levelLockTip = (id) => {
    try {
      if (!zonesOn() || state.zoneTable?.skills?.[id] === undefined || state.zoneActionsHere(id).length > 0) return '';
      const skill = game.skills.getObjectByID(id);
      const key = rules.ruleLabelKey(id);
      const name = key !== undefined ? getLangString(key) : skill?.name ?? id;
      if (state.zonedUngated?.()?.includes(id)) return templateLangString('MOD_VOY_PANEL_SKY_NONE', { skill: name });
      const later = state.zoneActionsHere(id, { later: true });
      if (later.length === 0) return templateLangString('MOD_VOY_PANEL_ZONE_NEVER', { skill: name });
      const first = reach(later[0], skill);
      const same = later.filter((a) => { const r = reach(a, skill); return r.level === first.level && r.abyssal === first.abyssal; });
      return templateLangString(first.abyssal ? 'MOD_VOY_PANEL_ZONE_LATER_ABYSS' : 'MOD_VOY_PANEL_ZONE_LATER', { skill: name, level: `${first.level}`, names: same.map((a) => a.name).join(getLangString('MOD_VOY_GATE_LIST_SEP')) });
    } catch { return ''; }
  };
  // Sidebar: a gated skill that is locked here is dimmed in the Non-Combat list (hover shows why).
  /**
   * Worker Folks' box on a page whose skill is yours alone (rules.FOLK_NEVER) is hidden (the user, 22 Oct 2026: the
   * whole strip, not greyed tiles), the rules on or off (23 Oct 2026). The box is mounted on character load, before
   * this first runs on interface ready; on Cartography it sits in Worker Folks' own gutter.
   */
  // The box hidden, kept so the next pass checks it instead of searching the whole page (some 100,000 nodes, build
  // .481); a box not found is looked for again after FOLK_BOX_RETRY_MS (Worker Folks absent, or not mounted yet).
  const FOLK_BOX_RETRY_MS = 30000;
  const folkBoxes = new Map(); // skill id -> { el, missAt }
  const hideFolkBoxes = () => {
    try {
      for (const id of rules.FOLK_NEVER) {
        const seen = folkBoxes.get(id);
        if (seen?.el?.isConnected === true && seen.el.classList.contains('voyage-folk-box-hidden')) continue;
        if (seen?.el === undefined && seen?.missAt !== undefined && Date.now() - seen.missAt < FOLK_BOX_RETRY_MS) continue;
        const box = document.querySelector(`[data-wf-skill="${id}"]`);
        if (box === null) { folkBoxes.set(id, { missAt: Date.now() }); continue; }
        const el = box.closest('.wf-ctrl-gutter') ?? box;
        el.classList.add('voyage-folk-box-hidden');
        folkBoxes.set(id, { el });
      }
    } catch (e) { log('folk box hide failed', e); }
  };
  const dimSidebar = () => {
    hideFolkBoxes();
    try {
      if (typeof sidebar === 'undefined') return;
      // sidebar.category(id) CREATES a missing category, so walk the existing ones instead.
      for (const cat of sidebar.categories()) {
        if (cat.id === 'Combat') continue;
        for (const item of cat.items()) {
          const id = item.id;
          const zonedOnly = state.zonedUngated?.()?.includes(id) === true;
          if (!item.rootEl) continue;
          // Archaeology: dimmed where no dig site the game lists for you is in reach (off with the rules, as Astrology).
          if (id === ARCHAEOLOGY) {
            const dim = state.digLockedHere();
            item.rootEl.classList.toggle('voyage-dim', dim);
            const tip = dim ? templateLangString('MOD_VOY_GATE_SIDEBAR_LOCKED', { need: getLangString('MOD_VOY_DIG_NOUN') }) : '';
            if (state.tips !== undefined) state.tips.set(item.rootEl, tip, { placement: 'right' }); else item.rootEl.title = tip;
            continue;
          }
          if (!rules.isGated(id) && !zonedOnly) {
            // Astrology is zoned only while the rules and zones are on: when they go off, its dim and tip go too.
            if (item.rootEl.classList.contains('voyage-dim')) {
              item.rootEl.classList.remove('voyage-dim');
              if (state.tips !== undefined) state.tips.set(item.rootEl, '', { placement: 'right' }); else item.rootEl.title = '';
            }
            continue;
          }
          const locked = !zonedOnly && lockedHere(id) !== undefined;
          // As the Here panel (build .280, the user: "menu bar skill is drawn as active"): a zoned skill with nothing
          // here for your level is locked too, its tooltip the panel's ("Fishing is locked here until level 20: …").
          const zoneTip = locked ? '' : levelLockTip(id);
          item.rootEl.classList.toggle('voyage-dim', locked || zoneTip !== '');
          const tip = locked ? templateLangString('MOD_VOY_GATE_SIDEBAR_LOCKED', { need: need(id).text }) : zoneTip;
          // Melvor's tooltip, to the right of the sidebar (build .161).
          if (state.tips !== undefined) state.tips.set(item.rootEl, tip, { placement: 'right' }); else item.rootEl.title = tip;
        }
      }
    } catch (e) { log('sidebar dim failed', e); }
  };

  // ---------------------------------------------------------------------------------------------------- zones
  // Resource zones (setting "Resource zones"): an ore, tree, fish, crop or thieving target works only
  // where its zone takes the hex, on top of the skill's own rule above. The table is data/zones.json (state.zoneTable);
  // actions it does not list follow the skill rule alone.
  const ASTROLOGY = 'melvorD:Astrology';
  const zoneIndex = new Map(); // action id -> { skillId, zone }
  for (const [skillId, s] of Object.entries(state.zoneTable?.skills ?? {})) {
    for (const [id, zone] of Object.entries(s.actions ?? {})) zoneIndex.set(id, { skillId, zone });
  }
  const zonesOn = () => zones !== undefined && on() && state.settings.zones();
  const nbOf = (rec) => (state.terrain.for?.(rec.m) ?? state.terrain).neighbours(rec.q, rec.r); // zone terms read the land around (geography), not grace
  /** The zone takes the hex, or (a grace hex) one of the full-rate neighbours that lift it (src/zones.mjs). */
  const allowsHere = (z, rec) => zones.zoneAllowsWithGrace(z.zone, rec, nbOf, rules.graceFrom(z.skillId, rec, state.ruleOpts()));
  /** undefined when the action may run here (or zones are off); otherwise { pos, rec, skillId, zone }. */
  const zoneLockedAt = (action, pos) => {
    if (!zonesOn() || action === undefined || action === null || pos === undefined || pos === null) return undefined;
    const z = zoneIndex.get(action.id);
    if (z === undefined) return undefined;
    // The other map's action: the realm rule speaks (lockedAt), its zone is read only on its own map. The map is the
    // place's own (a Folk on the other map from you is judged where it stands).
    const mapOf = state.abyss?.mapOfAction(action);
    if (mapOf !== undefined && mapOf !== (state.mOf(pos) === 'abyss' ? 'abyss' : 'world')) return undefined;
    const rec = state.recordAt(pos);
    if (rec === undefined) return undefined;
    return allowsHere(z, rec) ? undefined : { pos, rec, ...z };
  };
  const zoneLocked = (action) => zoneLockedAt(action, state.position());
  /** zoneLocked, or for an action a Folk would do, judged where the Folk would work it ({ ..., folk }) (6b), as lockedFor. */
  const zoneLockedFor = (action) => {
    const z = action === undefined || action === null ? undefined : zoneIndex.get(action.id);
    const folk = z === undefined ? undefined : folkActor(z.skillId);
    if (folk === undefined) return zoneLocked(action);
    const locked = zoneLockedAt(action, movesHere(folk, z.skillId) ? state.position() : folk.place);
    return locked === undefined ? undefined : { ...locked, folk };
  };
  const folkZoneText = (action, { rec, folk }) => line('MOD_VOY_FOLK_ZONE_NEEDS', { name: esc(folk.name), here: here(rec).html, action: esc(action.name ?? action.id) }).text;
  /**
   * Every hex where the action works (skill rule and zone), memoised per action. Each entry is a pass over all 944
   * hexes with the zone's terms, so the memo is emptied only when what it depends on moves (build .401): the strictness,
   * the terrain's version (ice, the weather's layer, a tent), the knowledge version (the rules read known neighbours),
   * the zones setting. A listener call (a move, the stores, a survey) no longer empties it.
   */
  const zoneHexes = new Map();
  let zoneStamp;
  const zoneCandidates = (actionId) => {
    const z = zoneIndex.get(actionId);
    if (z === undefined || state.terrain === undefined) return [];
    const opts = state.ruleOpts();
    const stamp = `${opts.strictness}|${state.terrain.version}|${state.knowledge?.version}|${zonesOn()}`;
    if (stamp !== zoneStamp) { zoneStamp = stamp; zoneHexes.clear(); }
    let list = zoneHexes.get(actionId);
    if (list === undefined) {
      list = [];
      // An action's hexes are on its own map's table, whichever map is shown (an abyssal tree is planned from home).
      const m = state.abyssActionIds?.has(actionId) ? 'abyss' : undefined;
      for (const rec of (state.terrain.for?.(m) ?? state.terrain).all()) {
        if (rec.cloud === true || !rules.allowedAt(z.skillId, rec, opts) || !allowsHere(z, rec)) continue;
        list.push(rec);
      }
      zoneHexes.set(actionId, list);
    }
    return list;
  };
  /**
   * Where a zoned skill has something for you (zones on): every hex where one of its actions at your level works.
   * A hex the skill's rule takes but whose zones hold nothing for your level is no target (user report, 3 Nov 2026:
   * the compass led a miner to rock that held no ore of theirs). Undefined when zones are off, the skill has no zone
   * table, one of its actions at your level has no zone (it works wherever the rule does) or nothing at your level
   * works anywhere: the skill's rule alone is the target then.
   */
  const skillTargetsMemo = { key: undefined, map: new Map() };
  const skillTargets = (skillId) => {
    if (!zonesOn() || state.terrain === undefined) return undefined;
    const table = state.zoneTable?.skills?.[skillId]?.actions;
    const skill = game.skills.getObjectByID(skillId);
    if (table === undefined || skill === undefined) return undefined;
    const opts = state.ruleOpts();
    const key = `${opts.strictness}|${state.terrain.version}|${state.knowledge?.version}`;
    if (key !== skillTargetsMemo.key) { skillTargetsMemo.key = key; skillTargetsMemo.map.clear(); }
    const memoKey = `${skillId}@${skill.level}.${skill.abyssalLevel ?? 0}@${state.abyss?.here() ?? ''}`;
    if (skillTargetsMemo.map.has(memoKey)) return skillTargetsMemo.map.get(memoKey);
    const seen = new Set();
    let out = [];
    for (const action of skill.actions?.allObjects ?? []) {
      if (!reach(action, skill).ok) continue;
      // Only the actions of the map you are on: with the Abyss map its own actions are its targets; without it, another
      // realm's actions (Into the Abyss's Eternal realm at level 0) are not done on this map.
      if (state.abyss !== undefined) {
        if ((state.abyssActionIds?.has(action.id) ? 'abyss' : 'world') !== state.abyss.here()) continue;
      } else if (action.realm !== undefined && game.defaultRealm !== undefined && action.realm !== game.defaultRealm) continue;
      if (table[action.id] === undefined) { out = undefined; break; }
      for (const rec of zoneCandidates(action.id)) if (!seen.has(rec)) { seen.add(rec); out.push(rec); }
    }
    const result = out === undefined || out.length === 0 ? undefined : out;
    skillTargetsMemo.map.set(memoKey, result);
    return result;
  };
  state.skillTargets = (skillId) => { try { return skillTargets(skillId); } catch (e) { log('skill targets failed', e); return undefined; } };
  const hexDistance = (a, b) => (Math.abs(a.q - b.q) + Math.abs(a.r - b.r) + Math.abs(a.q + a.r - b.q - b.r)) / 2;
  /** The nearest known of a zone's hexes as a line, else "none known" and the compass toward all of them; { lines, best }. */
  const zoneWhere = (all, pos) => {
    let best;
    for (const rec of all) {
      if (!state.knowledge?.isKnown(rec)) continue;
      const d = hexDistance(pos, rec);
      if (best === undefined || d < best.distance) best = { hex: rec, distance: d };
    }
    if (best !== undefined) return { lines: [line('MOD_VOY_ZONE_NEAREST', { where: whereIs(pos, best.hex, best.distance) })], best };
    const lines = [line('MOD_VOY_ZONE_NONE_KNOWN')];
    const compass = compassLine(state.compass?.readingTo(all, pos));
    if (compass !== undefined) lines.push(compass);
    return { lines, best };
  };
  /**
   * For an action of `skillId` that has its own zone (zones on): where it works, as zoneWhere, plus the zone. Undefined
   * when it has none, or when no hex takes it under the current rules (the skill's own lines say it then).
   */
  const zonedTargets = (action, skillId, pos) => {
    if (!zonesOn() || action === undefined || action === null || pos === undefined) return undefined;
    const z = zoneIndex.get(action.id);
    if (z === undefined || z.skillId !== skillId) return undefined;
    const all = zoneCandidates(action.id);
    return all.length === 0 ? undefined : { ...zoneWhere(all, pos), zone: z.zone };
  };
  /** The sea the terms ask for, with how far from land, coloured; undefined when they name none. */
  const seaText = (terms) => { const s = zones.seaWords(terms); return s === undefined ? undefined : coloured(templateLangString(s.key, { n: `${s.n}` })); };
  /** What the zone names, coloured: "Desert or Badlands or Rock or the coast". */
  const zoneNeed = (zone) => {
    const t = zones.zoneTerms(zone);
    const parts = [...t.classes.map(biome), ...t.features.map(feature), ...t.places.map(placeName)];
    if (zone.terms.some((x) => x.coast === true)) parts.push(coloured(getLangString('MOD_VOY_ZONE_COAST')));
    const sea = seaText(zone.terms);
    if (sea !== undefined) parts.push(sea);
    // A zone of named hexes only (Abyssal Essence: two crags) has no class or feature to name: it read "Look around ."
    if (parts.length === 0 && t.hexes.length > 0) parts.push(coloured(templateLangString(t.hexes.length === 1 ? 'MOD_VOY_ZONE_AT_ONE' : 'MOD_VOY_ZONE_AT_MANY', { count: numberWithCommas(t.hexes.length) })));
    return join(parts);
  };
  /** A row range in words: "in the north, row 12 or further north", "between rows 12 and 22". */
  const latText = ([min, max]) => (min <= 0 ? templateLangString('MOD_VOY_ZONE_LAT_NORTH', { row: `${max}` })
    : max === undefined ? templateLangString('MOD_VOY_ZONE_LAT_SOUTH', { row: `${min}` })
      : templateLangString('MOD_VOY_ZONE_LAT_BAND', { min: `${min}`, max: `${max}` }));
  /** One term in words, for the sky (Astrology): "Mountain or Highlands, between rows 6 and 24"; "near Magic". */
  const termText = (term) => {
    const bits = [];
    const what = [...(term.t ?? []).map(biome), ...(term.f ?? []).map(feature)];
    if (what.length > 0) bits.push(join(what).html);
    if (term.near !== undefined) {
      const near = [...(term.near.t ?? []).map(biome), ...(term.near.f ?? []).map(feature), ...[...(term.near.area ?? []), ...(term.near.poi ?? [])].map(placeName)];
      bits.push(templateLangString('MOD_VOY_ZONE_NEAR', { what: join(near).html }));
    }
    if (term.coast === true) bits.push(coloured(getLangString('MOD_VOY_ZONE_COAST')).html);
    const sea = seaText([term]);
    if (sea !== undefined) bits.push(sea.html);
    if (term.lat !== undefined) bits.push(esc(latText(term.lat)));
    if (term.at !== undefined) bits.push(esc(templateLangString(term.at.length === 1 ? 'MOD_VOY_ZONE_AT_ONE' : 'MOD_VOY_ZONE_AT_MANY', { count: numberWithCommas(term.at.length) })));
    return bits.length > 0 ? bits.join(getLangString('MOD_VOY_GATE_LIST_SEP')) : esc(getLangString('MOD_VOY_ZONE_ANYWHERE'));
  };
  /** The modal's first lines. A sky zone (Astrology: rows and a dark sky) is told term by term. */
  /** A sky zone's places, term by term, as HTML: "Mountain or Highlands, between rows 6 and 24; or near Magic". */
  const skyWhere = (zone) => [...new Set(zone.terms.map(termText))].join(esc(getLangString('MOD_VOY_ZONE_TERM_OR')));
  const zoneLines = (name, zone) => {
    const t = zones.zoneTerms(zone);
    if (t.lat === undefined && t.away.length === 0) return [line('MOD_VOY_ZONE_NEEDS', { name: esc(name), need: zoneNeed(zone).html })];
    const where = skyWhere(zone);
    const lines = [line('MOD_VOY_ZONE_SKY_NEEDS', { name: esc(name), where })];
    if (t.away.length > 0) lines.push(line('MOD_VOY_ZONE_SKY_DARK'));
    return lines;
  };
  const showZoneLocked = (action, { pos, zone, skillId }) => {
    const name = action.name ?? action.id;
    const { lines: whereLines, best } = zoneWhere(zoneCandidates(action.id), pos);
    const lines = [...zoneLines(name, zone), ...whereLines];
    log(`refused ${action.id} at (${pos?.q},${pos?.r}): outside its zone`);
    state.journal?.miss(action, pos);
    const plan = () => state.planner?.forAction(skillId, action, best === undefined ? [] : [best.hex]);
    modal(templateLangString(skillId === ASTROLOGY ? 'MOD_VOY_ZONE_SKY_TITLE' : 'MOD_VOY_ZONE_TITLE', { name }), action.media, lines, { guide: 'zone', plan });
  };
  /**
   * Zone entry points, after the skill's own (Layer 1 above): `action(...args)` returns the action being started, or
   * undefined when the call stops or deselects (always allowed). `quiet` refuses without a modal and returns `refused`.
   * `skipped(...args)`, read before the call goes through, lists the actions it will leave out; one notice names them.
   */
  /** The distinct seeds picked for the empty plots of a Farming category (what Plant All Selected would plant). */
  const selectedSeeds = (farming, category) => [...new Set(farming.getPlotsForCategory(category)
    .filter((p) => p.state === 1 /* FarmingPlotState.Empty */).map((p) => p.selectedRecipe).filter((r) => r !== undefined))];
  const ZONE_ENTRIES = [
    { name: 'Mining.onRockClick', cls: () => Mining, method: 'onRockClick', action(rock) { return this.isActive && this.selectedRock === rock ? undefined : rock; } },
    { name: 'Woodcutting.selectTree', cls: () => Woodcutting, method: 'selectTree', action(tree) { return this.activeTrees?.has(tree) ? undefined : tree; } },
    { name: 'Fishing.onAreaStartButtonClick', cls: () => Fishing, method: 'onAreaStartButtonClick', action(area) { return this.isActive && this.activeFishingArea === area ? undefined : this.selectedAreaFish?.get(area); } },
    { name: 'Thieving.startThieving', cls: () => Thieving, method: 'startThieving', action(area, npc) { return npc; } },
    { name: 'Farming.plantRecipe', cls: () => Farming, method: 'plantRecipe', action(recipe) { return recipe; } },
    { name: 'Farming.plantAllRecipe', cls: () => Farming, method: 'plantAllRecipe', action(recipe) { return recipe; } },
    // Plant All Selected (the user, build .141): the seeds whose zone takes the hex are planted, the others' plots stay
    // empty (plantPlot below) and one notice names them. Only when none of them grows here does the popup show.
    { name: 'Farming.plantAllSelectedOnClick', cls: () => Farming, method: 'plantAllSelectedOnClick',
      action(category) {
        const seeds = selectedSeeds(this, category);
        return seeds.length > 0 && seeds.every((r) => zoneLocked(r) !== undefined) ? seeds[0] : undefined;
      },
      skipped(category) { return selectedSeeds(this, category).filter((r) => zoneLocked(r) !== undefined); } },
    // Planting all plots plants each one here: a plot whose seed is outside its zone stays empty (-1, as vanilla does
    // for a seed it cannot afford), the others are planted.
    { name: 'Farming.plantPlot', cls: () => Farming, method: 'plantPlot', quiet: true, refused: -1, action(plot, recipe) { return recipe; } },
    // Astrology has no skill rule; its constellations are zoned by the sky.
    { name: 'Astrology.studyConstellationOnClick', cls: () => Astrology, method: 'studyConstellationOnClick', realm: 'melvorD:Astrology',
      action(constellation) { return this.isActive && this.studiedConstellation === constellation ? undefined : constellation; } },
  ];
  for (const ze of ZONE_ENTRIES) {
    let cls;
    try { cls = ze.cls(); } catch { cls = undefined; }
    if (typeof cls !== 'function' || typeof cls.prototype?.[ze.method] !== 'function') { console.warn(`[Voyage] zone entry ${ze.name} not found; not zoned`); continue; }
    ctx.patch(cls, ze.method).replace(function (original, ...args) {
      let left = [];
      // A skill with no rule of its own (Astrology) has no entry gate to read its realm: the work of the other map is
      // refused here, zones or not, as a gated skill's is at its entry point.
      try {
        if (ze.realm !== undefined && on() && state.abyss !== undefined) {
          const action = ze.action.apply(this, args);
          const m = action === undefined ? undefined : state.abyss.mapOfAction(action);
          const folk = folkActor(ze.realm);
          const moves = folk === undefined || folk.travel === 'with' || (folk.skillId !== ze.realm && !keptJob(folk, ze.realm));
          const where = moves ? state.abyss.here() : folkMap(folk);
          if (m !== undefined && m !== where) {
            const pos = moves ? state.position() : folk.place;
            if (folk !== undefined) toastFolk(folkAwayText(ze.realm, m, folk));
            else if (playerInput()) showLocked(this, ze.realm, { pos, rec: state.recordAt(pos), away: m }, args);
            else log(`refused ${action.id} without a click behind it, quietly: it is done on the other map (${m})`);
            return ze.refused;
          }
        }
      } catch (e) { console.error('[Voyage] realm gate failed open', e); }
      try {
        if (zonesOn()) {
          const action = ze.action.apply(this, args);
          const locked = zoneLockedFor(action);
          // Where the skill itself is locked, its own gate speaks (the skill modal, not the zone one).
          if (locked !== undefined && rules.allowedAt(locked.skillId, locked.rec, state.ruleOpts())) {
            // Another mod picking for the player (a rock queue on a timer) is refused without the popup (the user, 26 Oct
            // 2026); a Folk's start keeps its toast.
            if (!ze.quiet) {
              if (locked.folk !== undefined) toastFolk(folkZoneText(action, locked));
              else if (playerInput()) showZoneLocked(action, locked);
              else log(`refused ${action.id} at (${locked.pos?.q},${locked.pos?.r}) without a click behind it, quietly: outside its zone`);
            }
            return ze.refused;
          }
          left = ze.skipped?.apply(this, args) ?? [];
        }
      } catch (e) { console.error('[Voyage] zone gate failed open', e); left = []; }
      const result = original(...args);
      if (left.length > 0) {
        try {
          const pos = state.position();
          for (const r of left) { log(`skipped ${r.id} at (${pos?.q},${pos?.r}): outside its zone`); state.journal?.miss(r, pos); }
          game.notifications.createErrorNotification('voyage:skipped', templateLangString('MOD_VOY_ZONE_SKIPPED', { names: left.map((r) => r.name ?? r.id).join(getLangString('MOD_VOY_GATE_LIST_SEP')) }));
        } catch (e) { log('skipped notice failed', e); }
      }
      return result;
    });
  }
  // The game's own "can this ore be mined" says no outside the ore's zone (the user, 26 Oct 2026), so a mod that picks
  // rocks for the player by it (Priority Miner's queue) skips to the best ore found here instead of meeting the popup.
  // The game asks it only inside onRockClick, after the zone entry above has let the rock through.
  try {
    ctx.patch(Mining, 'canMineOre').after(function (can, ore) {
      try { return can === true && zoneLockedFor(ore) !== undefined ? false : undefined; } catch { return undefined; }
    });
  } catch (e) { log('canMineOre not zoned', e); }
  /** The zoned actions a running skill is doing now (several trees at once for Woodcutting). */
  const runningActions = (skill) => {
    try {
      switch (skill.id) {
        case 'melvorD:Mining': return [skill.selectedRock];
        case 'melvorD:Woodcutting': return [...(skill.activeTrees ?? [])];
        case 'melvorD:Fishing': return [skill.activeFish];
        case 'melvorD:Thieving': return [skill.currentNPC];
        case 'melvorD:Astrology': return [skill.studiedConstellation];
        default: return [];
      }
    } catch { return []; }
  };
  /** What a running skill is doing, its zoned actions first, then its recipe or spell. */
  const runningAll = (skill) => {
    const acts = [...runningActions(skill)];
    try { if (skill.activeRecipe !== undefined) acts.push(skill.activeRecipe); } catch {}
    try { if (skill.selectedSpell !== undefined) acts.push(skill.selectedSpell); } catch {}
    return acts;
  };
  /** The first thing a running skill is doing whose realm is known, or undefined. */
  const runningAction = (skill) => {
    const a = state.abyss;
    if (a === undefined || skill === undefined) return undefined;
    return runningAll(skill).find((x) => x !== undefined && x !== null && a.mapOfAction(x) !== undefined);
  };
  /**
   * The other map what a running skill is doing belongs to ('abyss' or 'world'), judged on `where` (the map you are on
   * by default), else undefined. The realm of the action itself first (a tree, a constellation, a recipe or a spell),
   * then the realm the skill is set to. Stepping through the portal stopped nothing until build .794: a Melvor
   * constellation went on being studied on the Abyss.
   */
  const runningAway = (skill, where) => {
    const a = state.abyss;
    if (a === undefined || skill === undefined) return undefined;
    const w = where ?? a.here();
    const acts = runningAll(skill);
    for (const x of acts) {
      const m = x === undefined || x === null ? undefined : a.mapOfAction(x);
      if (m !== undefined) return m !== w ? m : undefined;
    }
    return awayFor(skill.id, w);
  };
  /**
   * The zoned actions of a skill that work on the player's hex, at or below the skill's levels (its abyssal one for an
   * Abyss action), for the panel tooltip and the arrival list. Empty when zones are off or the skill is not zoned.
   */
  // `later` (build .277): the ones whose water or ground this is but whose level you have not reached, lowest first
  // (the Here panel: "From level 20: Raw Trout", the user found Fishing "works" on a river at Fishing 11).
  state.zoneActionsHere = (skillId, { later = false } = {}) => {
    try {
      if (!zonesOn()) return [];
      const table = state.zoneTable?.skills?.[skillId]?.actions;
      const skill = game.skills.getObjectByID(skillId);
      if (table === undefined || skill === undefined) return [];
      const out = [];
      // The hex's own map: another map's action (an Eternal constellation on the world map) and one of a realm not
      // yet open are no work here. Before, the arrival list offered them and the game refused them without a word.
      const pos = state.position();
      const m = pos === undefined || state.mOf === undefined ? undefined : (state.mOf(pos) === 'abyss' ? 'abyss' : 'world');
      for (const id of Object.keys(table)) {
        const action = skill.actions?.getObjectByID(id);
        if (action === undefined || reach(action, skill).ok === later) continue;
        if (state.abyss === undefined && (action.abyssalLevel ?? 0) > 0) continue;
        if (action.realm?.isUnlocked === false) continue;
        const mapOf = state.abyss?.mapOfAction(action);
        if (mapOf !== undefined && m !== undefined && mapOf !== m) continue;
        if (zoneLocked(action) === undefined) out.push(action);
      }
      if (later) out.sort((a, b) => { const x = reach(a, skill); const y = reach(b, skill); return x.abyssal - y.abyssal || x.level - y.level; });
      return out;
    } catch (e) { log('zone actions failed', e); return []; }
  };
  state.zonesOn = zonesOn;
  /** Every hex where a zoned action works now (skill rule, zone, grace); [] for an unzoned one. */
  state.zoneCandidates = (actionId) => { try { return zoneCandidates(actionId); } catch (e) { log('zone candidates failed', e); return []; } };
  /** Zoned skills without a skill rule (Astrology): the panel shows them only while zones are on. */
  state.zonedUngated = () => (zonesOn() ? Object.keys(state.zoneTable?.skills ?? {}).filter((id) => !rules.isGated(id)) : []);

  // ---------------------------------------------------------------------------------------------------- combat
  const warnedUnplaced = new Set();
  /** An area's hex next to you counts only once you know it (grace from a known hex, setup.mjs ruleOpts). */
  const knownPlace = (h) => state.knowledge?.isKnown(state.recordAt(h) ?? h) ?? true;
  /** undefined when the area may be fought from here; otherwise the position and the nearest tagged hex. */
  /**
   * The map a combat place is on when it is not yours ('abyss' or 'world'), else undefined. On the world map the Abyss's
   * places are behind the portal; on the Abyss every place not on it is at home, but an abyssal place the Abyss map
   * leaves out is fought anywhere there.
   */
  const areaAway = (area) => {
    const a = state.abyss;
    if (a === undefined) return undefined;
    if (!a.onAbyss()) return a.isAbyssArea(area.id) ? 'abyss' : undefined;
    if (a.isAbyssArea(area.id)) return undefined;
    return a.abyssRealm(area.realm) ? undefined : 'world';
  };
  const combatLocked = (area) => {
    if (!on() || !state.settings.combat() || area === undefined || typeof area.id !== 'string') return undefined;
    try { if (!game.tutorial.complete) return undefined; } catch {}
    const pos = state.position();
    const away = areaAway(area);
    if (away !== undefined) return { pos, away };
    const res = rules.combatAllowedAt(state.terrain.placesFor(area.id), pos, knownPlace);
    if (res.unplaced) {
      if (!warnedUnplaced.has(area.id)) { warnedUnplaced.add(area.id); log(`area ${area.id} is not placed on the map: allowed anywhere`); }
      return undefined;
    }
    return res.allowed ? undefined : { pos, nearest: res.nearest };
  };
  /**
   * Combat and slayer areas the player may enter from this hex: placed on the map, on it or next to it, entry
   * requirements met. Unplaced areas (allowed anywhere) are left out. For the panel's "Combat:" line and the lock
   * modal (user report, 15 Oct 2026: a player next to Golbin Village didn't know they could fight there).
   */
  const combatHere = () => {
    if (!on() || !state.settings.combat()) return [];
    const pos = state.position();
    if (pos === undefined) return [];
    const out = [];
    game.combatAreas.forEach((area) => {
      if (area === game.unknownCombatArea || typeof area.id !== 'string') return;
      // Placed at the portal, fought behind it: the other map's areas are refused here (combatLocked).
      if (areaAway(area) !== undefined) return;
      const places = state.terrain.placesFor(area.id);
      if (places.length === 0 || !rules.combatAllowedAt(places, pos, knownPlace).allowed) return;
      try { if (!game.checkRequirements(area.entryRequirements ?? [])) return; } catch {}
      out.push(area);
    });
    return out;
  };
  const showLockedArea = (area, { pos, nearest, away }) => {
    const name = area.name ?? area.id;
    if (away !== undefined) {
      const d = describeAway(name, away, pos);
      log(`refused combat in ${area.id}: it is on the other map (${away})`);
      // Plan a voyage goes through the portal to the area's known places (planner.mjs).
      const monster = clickedMonster?.area === area ? clickedMonster.monster : undefined;
      modal(helpLayout.marked(templateLangString, 'MOD_VOY_GATE_AREA_TITLE', {}, { name: helpLayout.titleName(name) }), area.media, d.lines, { guide: 'combat', plan: () => state.planner?.forArea(area, monster) });
      return;
    }
    const lines = [line('MOD_VOY_GATE_AREA_STAND', { name: esc(name) })];
    const here = combatHere();
    if (here.length > 0) lines.push(line('MOD_VOY_GATE_AREA_HERE', { names: esc(here.map((a) => a.name).join(getLangString('MOD_VOY_GATE_LIST_SEP'))) }));
    if (nearest !== undefined && state.knowledge?.isKnown(nearest.hex)) {
      const where = whereIs(pos, nearest.hex, nearest.distance);
      lines.push(line('MOD_VOY_GATE_AREA_WHERE', { where }));
    } else {
      lines.push(line('MOD_VOY_GATE_AREA_UNKNOWN', { name: esc(name) }));
      const compass = compassLine(state.compass?.readingTo(state.terrain.placesFor(area.id), pos));
      if (compass !== undefined) lines.push(compass);
    }
    log(`refused combat in ${area.id} at (${pos?.q},${pos?.r})`);
    const monster = clickedMonster?.area === area ? clickedMonster.monster : undefined;
    modal(helpLayout.marked(templateLangString, 'MOD_VOY_GATE_AREA_TITLE', {}, { name: helpLayout.titleName(name) }), area.media, lines, { guide: 'combat', plan: () => state.planner?.forArea(area, monster) });
  };
  // The monster a click picked, so a planned voyage's "On arrival" starts on it (build .123).
  let clickedMonster;
  ctx.patch(CombatManager, 'selectMonster').before(function (monster, area) { clickedMonster = { monster, area }; });
  ctx.patch(CombatManager, 'checkAreaEntryRequirements').replace(function (original, area) {
    try {
      const locked = combatLocked(area);
      if (locked !== undefined) { showLockedArea(area, locked); return false; }
    } catch (e) { console.error('[Voyage] combat gate failed open', e); }
    return original(area);
  });

  // The Slayer task (round 2): Plan voyage beside the game's jump-to-enemy button while the task's area can't be fought
  // from here, so the area is one click from a planned voyage. The jump itself still opens the lock popup, which has
  // Plan voyage too; the combat area and dungeon menus reach the planner through that popup.
  const slayerTask = () => {
    const task = game.combat?.slayerTask;
    const monster = task?.active === true ? task.monster : undefined;
    const area = monster === undefined ? undefined : game.getMonsterArea(monster);
    return area === undefined || area === game.unknownCombatArea ? undefined : { monster, area };
  };
  const slayerTarget = () => {
    const st = slayerTask();
    if (st === undefined || state.planner === undefined || combatLocked(st.area) === undefined) return undefined;
    const target = state.planner.forArea(st.area, st.monster);
    return target !== undefined && target.hexes.length > 0 ? target : undefined;
  };
  const slayerPlan = () => {
    try {
      const menu = document.getElementById('combat-slayer-task-menu');
      const jump = menu?.jumpToEnemyButton;
      if (!(jump instanceof HTMLElement)) return;
      // Its own row under the jump button: beside it, the narrow task box wrapped it a margin off the left edge.
      let row = menu.querySelector('[data-voyage-slayer-plan]');
      const target = slayerTarget();
      if (target === undefined) { row?.classList.add('d-none'); return; }
      let b = row?.firstElementChild;
      if (row === null) {
        row = document.createElement('div');
        row.className = 'mt-1';
        row.dataset.voyageSlayerPlan = '1';
        b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn btn-sm btn-outline-info';
        b.textContent = getLangString('MOD_VOY_PLAN_BUTTON');
        b.onclick = () => { try { const tg = slayerTarget(); if (tg !== undefined) state.planner.planTo(tg); else slayerPlan(); } catch (e) { log('slayer plan failed', e); } };
        row.append(b);
        jump.after(row);
        // As wide as Jump to Enemy (the user, 8 Nov 2026), in any language: followed as it resizes, and when the phone
        // layout's hidden combat tab (width 0) is opened. Never narrower than its own text.
        const fit = () => { const w = jump.getBoundingClientRect().width; if (w > 0) b.style.minWidth = `${Math.round(w)}px`; };
        if (typeof ResizeObserver === 'function') new ResizeObserver(fit).observe(jump);
        fit();
      }
      row.classList.remove('d-none');
      const tip = templateLangString('MOD_VOY_SLAYER_PLAN_TIP', { name: target.name });
      if (b.dataset.voyTip !== tip) {
        b.dataset.voyTip = tip;
        if (state.tips !== undefined) state.tips.set(b, tip); else b.title = tip;
      }
    } catch (e) { log('slayer plan button failed', e); }
  };
  let slayerQueued = false;
  const slayerPlanSoon = () => {
    if (slayerQueued) return;
    slayerQueued = true;
    setTimeout(() => { slayerQueued = false; slayerPlan(); nearBox(); }, 0);
  };
  try {
    const Menu = SlayerTaskMenuElement;
    ctx.patch(Menu, 'setTaskMonster').after(slayerPlanSoon);
    ctx.patch(Menu, 'setNoTask').after(slayerPlanSoon);
  } catch (e) { log('Slayer task menu not found: no Plan voyage there', e); }

  // Slayer tasks near you (4.35, from player feedback): with the switch on, a new task, a reroll and the next task
  // after one is done pick only monsters fought near you, from the game's own list, so the game's requirements, prices
  // and rewards are untouched. "Near": the area has a hex you know within SM.NEAR hexes, widened to the SM.NEAR_MIN
  // nearest; none known in the tier keeps the game's pick, with a line saying so. Off, Voyage dormant or the combat
  // gate off: the game's list.
  const slayerRec = () => {
    const s = state.voyageSkill?.();
    if (s === undefined || s.futureRaw !== undefined || s.record == null) return undefined;
    // Cleaned in place: callers hold the object across calls (a contract is marked after the game picked the task).
    const cur = s.record.slayer;
    const clean = SM.cleanSlayer(cur);
    if (cur === null || typeof cur !== 'object' || Array.isArray(cur)) { s.record.slayer = clean; return clean; }
    for (const k of Object.keys(cur)) if (!(k in clean)) delete cur[k];
    return Object.assign(cur, clean);
  };
  const nearShown = () => on() && state.settings.combat();
  const nearOn = () => nearShown() && slayerRec()?.near === true;
  // A port contract (contracts.mjs) takes its monster through the game's own selectTask: `forced` makes the next pick
  // that one monster, so the game charges the tier's roll and sets the task as for a reroll. `raw` reads the game's own
  // list, unnarrowed, for the contracts to choose from.
  let forced;
  let raw = false;
  try {
    ctx.patch(SlayerTask, 'getMonsterSelection').after(function (list) {
      try {
        if (forced !== undefined) return [forced];
        if (raw || !Array.isArray(list) || list.length === 0 || !nearOn()) return undefined;
        const pos = state.position();
        if (pos === undefined) return undefined;
        const entries = list.map((monster, id) => {
          const area = game.getMonsterArea(monster);
          const places = area !== undefined && typeof area.id === 'string' ? state.terrain.placesFor(area.id) : [];
          return { id, d: places.length === 0 ? 0 : SM.placeDistance(pos, places.filter(knownPlace)) };
        });
        const pick = SM.nearbyPick(entries);
        if (pick.fallback) {
          try { notifyPlayer(game.slayer, getLangString('MOD_VOY_SLAYER_NEAR_NONE'), 'info'); } catch {}
          log('Near you: no known area in this tier, the game picks');
          return undefined;
        }
        log(`Near you: ${pick.ids.length} of ${list.length} monsters`);
        return pick.ids.map((i) => list[i]);
      } catch (e) { log('near pick failed open', e); return undefined; }
    });
  } catch (e) { log('Slayer task pick not found: no Near you', e); }
  /** The "Near you" checkbox, the game's own settings-checkbox, after Auto Slayer on the Slayer task menu. */
  const nearBox = () => {
    try {
      const menu = document.getElementById('combat-slayer-task-menu');
      const auto = menu?.autoSlayerCheckBox;
      if (!(auto instanceof HTMLElement)) return;
      let box = menu.querySelector('[data-voyage-slayer-near]');
      if (box === null) {
        box = document.createElement('settings-checkbox');
        box.dataset.voyageSlayerNear = '1';
        // The menu is a flex row: col-12 gives the box the whole width, as the game's Auto Slayer box has it.
        box.className = 'col-12 font-w400 font-size-sm voyage-slayer-near';
        auto.after(box);
        box.initialize({ currentValue: slayerRec()?.near === true, name: getLangString('MOD_VOY_SLAYER_NEAR') }, () => {
          try {
            const rec = slayerRec();
            if (rec === undefined) { box.setChecked(false); return; }
            rec.near = box.input.checked === true;
            log(`Near you ${rec.near ? 'on' : 'off'}`);
          } catch (e) { log('near switch failed', e); }
        });
        const tip = templateLangString('MOD_VOY_SLAYER_NEAR_TIP', { near: `${SM.NEAR}`, min: `${SM.NEAR_MIN}` });
        if (state.tips !== undefined) state.tips.set(box, tip); else box.title = tip;
      }
      const show = nearShown() && slayerRec() !== undefined;
      box.classList.toggle('d-none', !show);
      if (show) box.setChecked(slayerRec().near === true);
    } catch (e) { log('near switch failed', e); }
  };
  state.slayerNearBox = nearBox;
  /** Slayer is on the map: Voyage on with its combat gate, and the Slayer skill unlocked. */
  state.slayerShown = () => { try { return nearShown() && game.slayer.isUnlocked === true && slayerRec() !== undefined; } catch { return false; } };
  state.slayerRec = slayerRec;
  /** The game's own pick list for a tier, without Near you. */
  state.slayerList = (category) => {
    raw = true;
    try { return game.combat.slayerTask.getMonsterSelection(category); } finally { raw = false; }
  };
  /** Makes `monster` the Slayer task of `category` at the tier's roll cost; false when it can't be paid. */
  state.slayerTake = (category, monster) => {
    const task = game.combat.slayerTask;
    if (!task.getRollCosts(category).checkIfOwned()) return false;
    forced = monster;
    try { task.selectTask(category, true, false, true); } finally { forced = undefined; }
    log(`contract: ${monster.id} is the Slayer task`);
    return task.monster === monster;
  };

  // ---------------------------------------------------------------------------------------------------- dig sites
  // Archaeology (the user, 23 Oct 2026): a dig site is dug only at its own POI or one hex away once that hex is known,
  // as a combat area is fought (rules.digAllowedAt). The game links the two (digSite.poi, the dig site's POI); the POI
  // is tagged on its hex in the table (`poi`). A dig site whose POI is not on the map is dug anywhere (fail open), as an
  // unplaced area. Strict and Relaxed alike. The game itself lists a dig site only once its POI is discovered.
  const ARCHAEOLOGY = rules.ARCHAEOLOGY_ID;
  const warnedUndug = new Set();
  /**
   * The table hex of a dig site's POI, as a list: empty when the site or its POI is not on the map. Looked up in the
   * world map's table, whichever map you are on: every dig site is there, none in the Abyss.
   */
  const digPlaces = (site) => {
    const name = site?.poi?.localID;
    const rec = typeof name === 'string' ? (state.terrain?.for?.(undefined) ?? state.terrain)?.poi(name) : undefined;
    return rec === undefined ? [] : [rec];
  };
  /**
   * undefined when the site may be dug from `pos` (or the gate is off); otherwise { pos, rec, site, nearest }, or with
   * `away` 'world' when `pos` is in the Abyss.
   */
  const digLockedAt = (site, pos) => {
    if (!on() || site === undefined || site === null || pos === undefined || pos === null) return undefined;
    const res = rules.digAllowedAt(digPlaces(site), pos, knownPlace);
    if (res.unplaced) {
      if (!warnedUndug.has(site.id)) { warnedUndug.add(site.id); log(`dig site ${site.id} is not placed on the map: dug anywhere`); }
      return undefined;
    }
    // The same numbers in the Abyss are another place.
    if (state.mOf?.(pos) === 'abyss') return { pos, rec: state.recordAt(pos), site, away: 'world' };
    return res.allowed ? undefined : { pos, rec: state.recordAt(pos), site, nearest: res.nearest };
  };
  /** digLockedAt your hex, or for a dig a Folk would do, where it stands ({ ..., folk }), as lockedFor judges a skill. */
  const digLockedFor = (site) => {
    const folk = folkActor(ARCHAEOLOGY);
    if (folk === undefined) return digLockedAt(site, state.position());
    const locked = digLockedAt(site, movesHere(folk, ARCHAEOLOGY) ? state.position() : folk.place);
    return locked === undefined ? undefined : { ...locked, folk };
  };
  /** The dig sites the game lists for you (discovered, at your level), in its order. */
  const openDigSites = () => {
    const arch = game.archaeology;
    if (arch === undefined || !arch.isUnlocked) return [];
    return arch.actions.allObjects.filter((site) => site.isDiscovered && (site.level ?? 1) <= arch.level);
  };
  /** The dig sites you may dig from `pos` (placed on the map, in reach); empty while the gate is off. */
  const digSitesAt = (pos) => (on() && pos !== undefined ? openDigSites().filter((site) => digLockedAt(site, pos) === undefined) : []);
  /** The nearest known POI of a dig site the game lists for you: { hex, distance, site }, or undefined. */
  const digNearest = (pos, sites = openDigSites()) => {
    let best;
    if (state.mOf?.(pos) === 'abyss') return undefined;
    for (const site of sites) {
      for (const h of digPlaces(site)) {
        if (!knownPlace(h)) continue;
        const d = hexDistance(pos, h);
        if (best === undefined || d < best.distance) best = { hex: h, distance: d, site };
      }
    }
    return best;
  };
  const folkDigText = (site, { folk }) => line('MOD_VOY_FOLK_DIG_NEEDS', { name: esc(folk.name), site: esc(site.name ?? site.id) }).text;
  const showLockedDig = (site, { pos, nearest, away }) => {
    const name = site.name ?? site.id;
    if (away !== undefined) {
      log(`refused digging ${site.id}: it is on the other map (${away})`);
      modal(helpLayout.marked(templateLangString, 'MOD_VOY_GATE_AREA_TITLE', {}, { name: helpLayout.titleName(name) }), site.media, describeAway(name, away, pos).lines,
        { guide: 'dig', plan: () => state.planner?.forAction(ARCHAEOLOGY, site, digPlaces(site).filter(knownPlace)) });
      return;
    }
    const lines = [line('MOD_VOY_GATE_DIG_STAND', { name: esc(name) })];
    const others = digSitesAt(pos);
    if (others.length > 0) lines.push(line('MOD_VOY_GATE_DIG_HERE', { names: esc(others.map((s) => s.name).join(getLangString('MOD_VOY_GATE_LIST_SEP'))) }));
    if (nearest !== undefined && knownPlace(nearest.hex)) lines.push(line('MOD_VOY_GATE_AREA_WHERE', { where: whereIs(pos, nearest.hex, nearest.distance) }));
    else {
      lines.push(line('MOD_VOY_GATE_AREA_UNKNOWN', { name: esc(name) }));
      const compass = compassLine(state.compass?.readingTo(digPlaces(site), pos));
      if (compass !== undefined) lines.push(compass);
    }
    log(`refused digging ${site.id} at (${pos?.q},${pos?.r})`);
    modal(helpLayout.marked(templateLangString, 'MOD_VOY_GATE_AREA_TITLE', {}, { name: helpLayout.titleName(name) }), site.media, lines,
      { guide: 'dig', plan: () => state.planner?.forAction(ARCHAEOLOGY, site, digPlaces(site).filter(knownPlace)) });
  };
  // The Excavate button (archaeologyMenu: archaeology.startDigging(digSite)), checked before the game stops the dig
  // that runs. A click on the site being dug stops it, which always works. The idleChecker backstop below covers the rest.
  let ArchaeologyCls;
  try { ArchaeologyCls = Archaeology; } catch { log('entry point Archaeology absent (expansion not loaded)'); }
  if (typeof ArchaeologyCls?.prototype?.startDigging === 'function') {
    ctx.patch(ArchaeologyCls, 'startDigging').replace(function (original, site, ...rest) {
      try {
        if (!(this.isActive && this.currentDigSite === site)) {
          const locked = digLockedFor(site);
          if (locked !== undefined) {
            if (locked.folk !== undefined) toastFolk(folkDigText(site, locked)); else showLockedDig(site, locked);
            return undefined;
          }
        }
      } catch (e) { console.error('[Voyage] dig gate failed open', e); }
      return original(site, ...rest);
    });
  } else if (ArchaeologyCls !== undefined) console.warn('[Voyage] entry point Archaeology.startDigging not found; gated by the backstop only');
  /** The dig sites you may dig here, for the Here panel, the sidebar and the ship's clock. */
  state.digSitesHere = () => { try { return digSitesAt(state.position()); } catch (e) { log('dig sites here failed', e); return []; } };
  /** Archaeology is locked on your hex: the rules on, and no dig site the game lists for you in reach. */
  state.digLockedHere = () => { try { return on() && game.archaeology?.isUnlocked === true && digSitesAt(state.position()).length === 0; } catch { return false; } };
  /** The nearest known dig site POI from `pos`, for the lock tooltips. */
  state.digNearest = (pos) => { try { return pos === undefined ? undefined : digNearest(pos); } catch { return undefined; } };
  /** In the Abyss, where nothing is dug: where Archaeology is done, in plain words. Undefined on the world map. */
  state.digAwayText = (pos) => { try { return state.mOf?.(pos) === 'abyss' ? describeAway(game.archaeology.name, 'world', pos).need : undefined; } catch { return undefined; } };
  /** Every dig site POI the game lists for you, known or not (the compass's targets). */
  state.digTargets = () => { try { return openDigSites().flatMap(digPlaces); } catch { return []; } };
  /** True when this dig site can't be dug from your hex (the ship's clock asks quietly). */
  state.digLocked = (site) => { try { return digLockedAt(site, state.position()) !== undefined; } catch { return false; } };

  // ---------------------------------------------------------------------------------------------------- trade
  const tradeLocked = () => {
    if (!on() || !state.settings.trade()) return undefined;
    try { if (!game.tutorial.complete) return undefined; } catch {}
    const pos = state.position();
    const rec = state.recordAt(pos);
    if (rec === undefined) return undefined;
    if (rules.tradeAllowedAt(rec, state.knownNeighbours(rec))) return undefined;
    return { pos, rec };
  };
  const tradeCandidates = () => {
    const seen = new Set();
    const out = [];
    for (const f of rules.TRADE_FEATURES) for (const rec of state.terrain.withFeature(f)) if (!seen.has(rec)) { seen.add(rec); out.push(rec); }
    return out;
  };
  const showNoTrade = (what, { pos }) => {
    const lines = [line(TRADE_ONLY_KEYS[what] ?? TRADE_ONLY_KEYS.sell)];
    const near = terrainMod.nearestIn(tradeCandidates(), pos, (rec) => state.knowledge?.isKnown(rec) !== false);
    if (near !== undefined) {
      const where = whereIs(pos, near.hex, near.distance);
      lines.push(line('MOD_VOY_GATE_TRADE_NEAREST', { where }));
    } else {
      lines.push(line('MOD_VOY_GATE_TRADE_NONE_KNOWN'));
      const compass = compassLine(state.compass?.readingTo(tradeCandidates(), pos));
      if (compass !== undefined) lines.push(compass);
    }
    log(`refused trade (${what}) at (${pos?.q},${pos?.r})`);
    modal(getLangString('MOD_VOY_GATE_TRADE_TITLE'), undefined, lines, { guide: 'trade' });
  };
  /**
   * Runs a trade (`run`) if it may happen here; else the trader's offer or the refusal (none when `quiet`). A trade
   * another mod makes on its own (Auto Gloves buying gloves after each action, the user 26 Oct 2026) is refused
   * without either; `player` says the call is the player's whatever the event (Voyage's own buttons).
   */
  const quietTrades = new Map(); // what -> when last logged, so a refusal after every action logs once a minute
  const guardTrade = (what, run, quiet = false, player = undefined) => {
    try {
      const locked = tradeLocked();
      if (locked !== undefined) {
        // Selling while stranded: the wandering trader (src/trader.mjs) buys at half price.
        if (what === 'sell' && state.trader?.present()) return run();
        // A Merchant Folk on an outpost within a hex buys at its rate (travel traits, 6f-3).
        if (what === 'sell' && state.folkTraits?.outpostSale?.() !== undefined) return run();
        const mine = player ?? playerInput();
        if (!quiet && !mine) {
          const now = Date.now();
          if (now - (quietTrades.get(what) ?? 0) > 60000) { quietTrades.set(what, now); log(`refused trade (${what}) without a click behind it, quietly`); }
          return undefined;
        }
        if (what === 'sell' && !quiet && state.trader?.offer(run)) return undefined;
        if (!quiet) showNoTrade(what, locked);
        return undefined;
      }
    } catch (e) { console.error('[Voyage] trade gate failed open', e); }
    return run();
  };
  const tradeGate = (cls, method, what, quiet = false) => {
    if (typeof cls !== 'function' || typeof cls.prototype?.[method] !== 'function') { console.warn(`[Voyage] trade entry ${method} not found`); return; }
    ctx.patch(cls, method).replace(function (original, ...args) { return guardTrade(what, () => original(...args), quiet); });
  };
  tradeGate(Bank, 'sellItemOnClick', 'sell');
  tradeGate(Bank, 'sellUnlockedItemsOnClick', 'sell');
  tradeGate(Bank, 'processSellSelectedItems', 'sell');
  tradeGate(Bank, 'processItemSale', 'sell', true); // backstop for any other sale path
  tradeGate(Shop, 'buyItemOnClick', 'buy');
  // Hiring follows Township: a hire needs a town or port. Worker Folks 1.3 asks through its staff guard and shows the
  // reason on its own Shop line, before the click (phase 6a, build .314). An older Worker Folks has no API: the
  // patch below still refuses the purchase, with the lock popup after the click.
  const hireRefusal = () => {
    const locked = lockedHere(HIRING_ID);
    if (locked === undefined) return undefined;
    const d = describe(game.skills.getObjectByID(HIRING_ID), HIRING_ID, locked);
    // One short line on the Shop's hire card (build .386; the full sentences wrapped one word a line at 375 px).
    return { reason: d.where === undefined ? templateLangString('MOD_VOY_GATE_HIRE_SHORT_NONE', { need: d.need }) : templateLangString('MOD_VOY_GATE_HIRE_SHORT', { need: d.need, where: d.where }) };
  };
  ctx.onModsLoaded(() => {
    const api = state.folksApi?.();
    if (api === undefined) return;
    // Every guard fails open: an error, the rules off or no hex means Worker Folks plays as without Voyage. `always`
    // is asked first, the rules on or off: Cartography is yours alone, wherever the Folk stands (rules.FOLK_NEVER).
    const guard = (what, fn, always) => (request) => {
      try {
        const r = request ?? {};
        return always?.(r) ?? (on() ? fn(r) : undefined);
      } catch (e) { console.error(`[Voyage] ${what} guard failed open`, e); return undefined; }
    };
    const yoursOnAssign = ({ action, folk, skillId }) => (action === 'assign' ? yoursAlone(folk, skillId) : undefined);
    // An older Worker Folks keeps a Folk's place as a world-map hex, so no Folk is put down in the Abyss: hiring there,
    // or picking a Folk for a skill there (which puts it on your hex), waits for the world map. Folks with you sail
    // along, and a Folk on the world map keeps its job there while you are away. Rules on or off: a wrong place would be
    // saved. One that keeps the map (folksMapOk) hires and puts Folks down on the Abyss as at home.
    const abyssFolkRefusal = ({ action, folk, skillId }) => {
      if (state.onAbyss?.() !== true || folksMapOk()) return undefined;
      const no = { reason: line('MOD_VOY_ABYSS_FOLKS_WORLD', { home: esc(state.abyss?.names?.().home ?? '') }).text };
      if (action === 'hire') return no;
      if (action === 'assign' && skillId !== null && skillId !== undefined && !keptJob(folk, skillId) && !arriving(folk)) return no;
      return undefined;
    };
    // The Quartermaster (Worker Folks' job, API v11) fills your combat slots from your bank: it has to come along with
    // you to do it (the user, 10 Nov 2026). Other jobs follow the 1-hex rule of promote, gear and fire.
    const isDuty = (jobId) => typeof jobId === 'string' && jobId.startsWith('voyage:Duty_');
    const notAlong = (folk) => (folk !== undefined && folk.travel !== 'with'
      ? { reason: line('MOD_VOY_FOLK_QM_ALONG', { name: esc(folk.name) }).text } : undefined);
    api.registerGuard('staff', guard('staff', ({ action, folk, skillId, jobId }) => {
      if (action === 'hire') return hireRefusal();
      const aboard = packetRefusal(folk);
      if (aboard !== undefined) return aboard;
      if (action === 'job' && jobId === QUARTERMASTER) return walkingRefusal(folk) ?? notAlong(folk);
      // A crew duty (round 7) is given aboard: its own refusal asks for a Folk with you (duties.mjs).
      if (action === 'job' && isDuty(jobId)) return walkingRefusal(folk);
      // A Folk with a saved route takes the job back from anywhere, as a kept job: a strike far away needs no trip.
      if (action === 'job' && jobId === COURIER && state.couriers?.hasRoute?.(folk?.id)) return walkingRefusal(folk);
      // A Folk arriving from a walk (6d) is given the work it was sent for: only the hex it reached has to allow it.
      if (action === 'assign' && arriving(folk)) {
        const locked = lockedAt(skillId, folk.place, folkMap(folk), arrivingAction());
        return locked === undefined ? undefined : { reason: folkWorkText(skillId, { ...locked, folk }) };
      }
      // A Folk in its boat (the Folk fleet) rows or fishes: nothing else until it is called in. Its own Fishing, given
      // again from within a hex, is judged on the water it lies on, never on your hex.
      const boat = state.fleet?.orderRefusal?.(folk, { action, skillId, jobId });
      if (boat !== undefined) return boat;
      if (action === 'assign' && skillId === FISHING && state.fleet?.afloat?.(folk) === true) {
        const far = farRefusal(folk);
        if (far !== undefined) return far;
        const locked = lockedAt(skillId, folk.place, folkMap(folk));
        return locked === undefined ? undefined : { reason: folkWorkText(skillId, { ...locked, folk }) };
      }
      const walking = walkingRefusal(folk);
      if (walking !== undefined) return walking;
      // Its kept job, given from anywhere: only its own hex has to allow it.
      if (action === 'assign' && keptJob(folk, skillId)) {
        const locked = lockedAt(skillId, folk.place, folkMap(folk));
        return locked === undefined ? undefined : { reason: folkWorkText(skillId, { ...locked, folk }) };
      }
      const far = farRefusal(folk);
      if (far !== undefined || action !== 'assign') return far;
      // Picking a Folk for a skill puts it on your hex, as Put ashore does: never on the water, and a Folk with you not
      // while a voyage is under way or you are adrift.
      const ashore = skillId === null || skillId === undefined ? undefined : folk?.travel === 'with' ? state.crew?.ashoreRefusal?.() : state.crew?.waterRefusal?.();
      if (ashore !== undefined) return { reason: ashore };
      // The skill must work here too.
      const locked = lockedHere(skillId);
      return locked === undefined ? undefined : { reason: describe(game.skills.getObjectByID(skillId), skillId, locked).lines[0].text };
    }, (r) => abyssFolkRefusal(r) ?? yoursOnAssign(r)));
    api.registerGuard('gear', guard('gear', ({ folk }) => packetRefusal(folk) ?? walkingRefusal(folk) ?? farRefusal(folk)));
    // A crew duty is never held off: it is paid in port and ashore too, and says itself why it waits (duties.mjs).
    api.registerGuard('work', guard('work', ({ folk, skillId, skill, jobId }) => (jobId === QUARTERMASTER ? notAlong(folk)
      : jobId === COURIER || isDuty(jobId) ? undefined : walkingRefusal(folk) ?? state.fleet?.workRefusal?.(folk) ?? workRefusal(folk, skillId, skill)),
      ({ folk, skillId }) => yoursAlone(folk, skillId)));
    // A new Folk stands where it was hired; a Folk picked for a skill moves to your hex.
    const placeHere = (folk, why) => {
      // Your hex with its map. An older Worker Folks keeps world-map places only: never the Abyss hex you stand on then
      // (hiring there is refused, this is the floor).
      const pos = state.onAbyss?.() && !folksMapOk() ? game.cartography?.worldMaps.getObjectByID('melvorAoD:Melvor')?.playerPosition : state.position();
      if (pos === undefined || folk === undefined) return;
      const place = terrainMod.at(pos, folksMapOk() ? state.mOf?.(pos) : undefined);
      api.setPlace(folk.id, place);
      log(`${folk.name} placed at (${pos.q},${pos.r}${place.m === undefined ? '' : `, ${place.m}`}): ${why}`);
    };
    api.on('folkHired', ({ folk }) => placeHere(folk, 'hired'));
    // A Folk with you picked for a skill steps ashore first (6c): it works where you stand.
    api.on('folkAssigned', ({ folk, previous, skillId }) => {
      const back = skillId !== null && keptJob(folk, skillId);
      updateJobs((CM, jobs) => CM.jobsAfterAssign(jobs, { folkId: folk.id, previous, skillId }));
      if (skillId === null) return;
      // Back on its kept job, or arriving from a walk (6d): it works on where it stands.
      if (arriving(folk)) { log(`${folk.name} arrives on ${skillId} at (${folk.place.q},${folk.place.r})`); return; }
      if (back) { log(`${folk.name} back on ${skillId} at (${folk.place.q},${folk.place.r})`); return; }
      // In its boat, given its Fishing again: it fishes on where the boat lies.
      if (skillId === FISHING && state.fleet?.afloat?.(folk) === true) { log(`${folk.name} fishes on from its boat at (${folk.place.q},${folk.place.r})`); return; }
      if (folk.travel === 'with') api.setTravel(folk.id, 'idle');
      placeHere(folk, `picked for ${skillId}`);
    });
    // A Quartermaster that leaves your crew (put ashore, sent walking) is no longer the Quartermaster.
    api.on('folkMoved', ({ folk }) => {
      try {
        if (!on() || folk?.job !== QUARTERMASTER || folk.travel === 'with' || typeof api.setJob !== 'function') return;
        if (api.setJob(folk.id, null)) {
          notifyPlayer(game.skills.getObjectByID('worker_folks:Hiring') ?? game.attack, line('MOD_VOY_FOLK_QM_LEFT', { name: esc(folk.name) }).text, 'info');
          log(`${folk.name} left the crew: no longer the Quartermaster`);
        }
      } catch (e) { log('quartermaster leave failed', e); }
    });
    // A Folk that moves, comes aboard, is fired or dies no longer keeps a job.
    for (const name of ['folkMoved', 'folkFired', 'folkDied']) api.on(name, ({ folk }) => { if (folk?.id !== undefined) updateJobs((CM, jobs) => CM.jobsWithout(jobs, folk.id)); });
    api.registerLocationText((folk) => { try { return on() ? folkWhere(folk) : ''; } catch (e) { log('folk location failed', e); return ''; } });
    // The map's badges and the Here panel's Folks line follow the crew (6b); one redraw per burst of events.
    let folksDirty = false;
    const folksChanged = () => {
      state.overlay?.folksChanged?.();
      if (folksDirty) return;
      folksDirty = true;
      setTimeout(() => {
        folksDirty = false;
        try { state.herePanel?.render?.(); } catch (e) { log('folks redraw failed', e); }
        // The Voyage page's Crew block (6c).
        try { const s = state.voyageSkill?.(); if (s !== undefined) s.renderQueue.page = true; } catch {}
      }, 0);
    };
    for (const name of ['folkMoved', 'folkHired', 'folkFired', 'folkDied', 'folkPromoted', 'folkAssigned', 'folkStarted', 'folkStruck', 'folkReleased', 'crewChanged']) api.on(name, folksChanged);
    // The skill pages' "Not here" badges speak of the Folk on that skill: written again once another takes it, or it moves.
    for (const name of ['folkAssigned', 'folkFired', 'folkDied']) api.on(name, () => dimSoon());
    api.on('folkMoved', ({ folk }) => { if (folk?.skillId != null) dimSoon(); });
    state.folksGuarded = true;
    log('hiring: Worker Folks guards registered (staff, gear, work)');
  });
  // A place no longer on the map (the table changed) moves to your hex, said once per Folk.
  ctx.onInterfaceReady(() => setTimeout(() => {
    try {
      const api = state.folksGuarded ? state.folksApi?.() : undefined;
      // An older Worker Folks keeps world-map places: the world map's own position, wherever you are now. One that keeps
      // the map takes your hex on the map you are on.
      const pos = state.onAbyss?.() && !folksMapOk() ? game.cartography?.worldMaps.getObjectByID('melvorAoD:Melvor')?.playerPosition : state.position();
      if (api === undefined || pos === undefined || state.terrain === undefined) return;
      // Walking, as Worker Folks keeps it, with no walk in Voyage's save (Voyage was reset or restored while Worker
      // Folks kept its own): it would take no orders for good. It stops where it stands.
      const s = state.voyageSkill?.();
      const roads = s !== undefined && s.futureRaw === undefined && s.record != null ? state.walks?.walks?.() : undefined;
      if (roads !== undefined) {
        for (const f of api.folks()) {
          if (f.travel !== 'walking' || roads[f.id] !== undefined || f.job === COURIER) continue;
          // Rowing its boat (the Folk fleet): its row is kept with the boat, not among the walks.
          if (state.fleet?.rowing?.(f) === true) continue;
          api.setTravel(f.id, 'idle');
          console.warn(`[Voyage] ${f.name} was walking with no walk in the save: stopped where it stands`);
        }
      }
      // A place on the Abyss with no Abyss map loaded (Into the Abyss turned off) is lost the same way: the one case where
      // a Folk crosses the portal without you, as your vessels do.
      const lost = (place) => state.recordAt(place) === undefined || (state.mOf?.(place) === 'abyss' && state.abyss === undefined);
      const yours = terrainMod.at(pos, folksMapOk() ? state.mOf?.(pos) : undefined);
      for (const f of api.folks()) {
        if (f.place === null || f.travel === 'with' || !lost(f.place)) continue;
        api.setPlace(f.id, yours);
        console.warn(`[Voyage] ${f.name}'s place (${f.place.q},${f.place.r}${f.place.m === undefined ? '' : `, ${f.place.m}`}) is not on the map: moved to your hex`);
      }
    } catch (e) { log('folk place check failed', e); }
  }, 0));
  // Registered after the trade gate, so it wraps it and runs first: a hire is a staff change before it is a purchase.
  ctx.patch(Shop, 'buyItemOnClick').replace(function (original, purchase, ...rest) {
    try {
      if (!state.folksGuarded && typeof purchase?.id === 'string' && purchase.id.startsWith(HIRE_PURCHASE_PREFIX)) {
        const locked = lockedHere(HIRING_ID);
        if (locked !== undefined) { showLocked(game.skills.getObjectByID(HIRING_ID), HIRING_ID, locked); return undefined; }
      }
    } catch (e) { console.error('[Voyage] hiring gate failed open', e); }
    return original(purchase, ...rest);
  });
  state.tradeLocked = () => tradeLocked() !== undefined;
  /** The hold's Sell (build .265) goes through the bank's own gate: the same trader, the same refusal. */
  state.guardTrade = (what, run) => guardTrade(what, run, false, true);
  /** True when the area cannot be fought from the player's hex (the trader's GP-source check reads it). */
  state.combatLocked = (area) => combatLocked(area) !== undefined;
  state.combatHere = () => { try { return combatHere(); } catch (e) { log('combat here failed', e); return []; } };

  // ---------------------------------------------------------------------------------------------------- hiring
  // Only signing a hand (the hire purchases above) follows the Township rule (D-2, build .312). Management goes by
  // distance since 6b (build .316): Promote, Fire, Settle, picking a Folk for a skill and its gear need you within 1
  // hex of the Folk (the guards above, below).

  /** Management needs you within 1 hex of the Folk (6b, the user 19 Oct 2026); a Folk with no place yet is free. */
  // A Folk with you (6c) is always at hand.
  const farRefusal = (folk) => {
    if (folk === undefined || folk.travel === 'with' || folk.place === null || folk.place === undefined) return undefined;
    const pos = state.position();
    if (pos === undefined) return undefined;
    // By map: a Folk on the other map is never within a hex, whatever the numbers.
    if (terrainMod.mapDist(pos, folk.place) <= 1) return undefined;
    // No way or distance: the card says where the Folk is already (the user, 29 Oct 2026).
    // One text for every refusal: the card's footer drops exact repeats and runs what's left together.
    return { reason: line(folk.job === COURIER ? 'MOD_VOY_COURIER_TOO_FAR' : 'MOD_VOY_FOLK_TOO_FAR', {}).text };
  };
  /**
   * Why a Folk may not work `skillId` where it stands (6b), resource zones included: the lock ({ pos, rec, folk })
   * from the skill rule, or with `offAction` the zoned action its hex refuses; undefined when it may. `action`, when
   * given, is what it is doing: its realm, not the realm you are in, says which map the work belongs to.
   */
  const folkWorkLock = (folk, skillId, skill, action) => {
    // A Folk with you (6c) is put down on your hex to work: your hex is the one that counts.
    const place = folk?.travel === 'with' ? state.position() : folk?.place;
    if (folk === undefined || place === null || place === undefined) return undefined;
    const locked = lockedAt(skillId, place, folkMap(folk), action);
    if (locked !== undefined) return { ...locked, folk };
    // Archaeology: the dig site it is on (or about to start) must be in reach of its hex.
    if (skillId === ARCHAEOLOGY && skill?.currentDigSite !== undefined) {
      const dig = digLockedAt(skill.currentDigSite, place);
      if (dig !== undefined) return { ...dig, folk, offDig: dig.site };
    }
    const off = skill === undefined ? undefined : runningActions(skill).map((a) => [a, zoneLockedAt(a, place)]).find(([, z]) => z !== undefined);
    return off === undefined ? undefined : { ...off[1], folk, offAction: off[0] };
  };
  /**
   * A Folk works only what its own hex allows (6b): the skill rule, then what it was on. Judged by the realm of what
   * is picked, as when a move stops it: the skill's page may show the other realm (a Melvor recipe picked, the page on
   * the Abyssal realm: the Folk on the Abyss was let start, and the next move stopped it).
   */
  const workRefusal = (folk, skillId, skill) => {
    const lock = folkWorkLock(folk, skillId, skill, runningAction(skill));
    if (lock === undefined) return undefined;
    if (lock.offDig !== undefined) return { reason: folkDigText(lock.offDig, lock) };
    return { reason: lock.offAction === undefined ? folkWorkText(skillId, lock) : folkZoneText(lock.offAction, lock) };
  };
  /** The toast when a Folk's work is stopped where it stands: the skill rule's, or the zone's for what it was on. */
  const folkStoppedText = (skillId, lock) => (lock.offDig !== undefined
    ? line('MOD_VOY_FOLK_STOPPED_DIG', { name: esc(lock.folk.name), site: esc(lock.offDig.name ?? lock.offDig.id) }).text
    : lock.offAction === undefined
    ? line('MOD_VOY_FOLK_STOPPED_WORK', { name: esc(lock.folk.name), here: here(lock.rec).html, skill: esc(skillLabel(skillId, game.skills.getObjectByID(skillId)?.name ?? skillId)), need: need(skillId, lock.rec?.m).html }).text
    : line('MOD_VOY_FOLK_STOPPED_ZONE', { name: esc(lock.folk.name), here: here(lock.rec).html, action: esc(lock.offAction.name ?? lock.offAction.id) }).text);
  /** A Folk walking alone (6d) takes no orders but Stop here until it arrives. */
  const walkingRefusal = (folk) => {
    if (folk?.travel !== 'walking' || arriving(folk) || folk.job === COURIER) return undefined;
    // Rowing its boat (the Folk fleet): the same rule, in the boat's words.
    const row = state.fleet?.rowing?.(folk) === true ? state.fleet.rowingText(folk) : undefined;
    if (row !== undefined) return { reason: row };
    // No name and no way: the card's head and its place line have them (as MOD_VOY_FOLK_TOO_FAR).
    return { reason: line('MOD_VOY_WALK_BUSY', {}).text };
  };
  /** A courier on a packet takes no orders until it lands: its place is still the hex it boarded from. */
  const packetRefusal = (folk) => (folk?.job === COURIER && state.couriers?.onPacket?.(folk.id) === true
    ? { reason: line('MOD_VOY_COURIER_PACKET_BUSY', {}).text } : undefined);
  const arriving = (folk) => folk !== undefined && (state.walks?.arriving?.() === folk.id || state.fleet?.arriving?.() === folk.id);
  /** What it arrives for: a walk's resource, or the fish its boat rowed out for. */
  const arrivingAction = () => state.walks?.arrivingAction?.() ?? state.fleet?.arrivingAction?.();
  /** Why a Folk standing on `hex` can't do `action` of `skillId` there (6d's places), or undefined. Plain text. */
  state.folkWorkAt = (folk, skillId, action, hex) => {
    const yours = yoursAlone(folk, skillId);
    if (yours !== undefined) return yours.reason;
    // Judged on the hex's own map: a walk may end on the map you are not on.
    const locked = lockedAt(skillId, hex, state.mOf?.(hex) === 'abyss' ? 'abyss' : 'world', action);
    if (locked !== undefined) return folkWorkText(skillId, { ...locked, folk });
    if (skillId === ARCHAEOLOGY && action !== undefined && digLockedAt(action, hex) !== undefined) return folkDigText(action, { folk });
    const z = zoneLockedAt(action, hex);
    return z === undefined ? undefined : folkZoneText(action, { ...z, folk });
  };
  /** The land of a hex in a word or two, as the lock popups name it (6d's places): { text, html }. */
  state.landWords = (hex) => { const rec = state.recordAt(hex); return rec === undefined ? { text: '', html: '' } : here(rec); };
  /** The card's and Worker box's line: where the Folk stands, from you. */
  const folkWhere = (folk) => {
    if (folk.travel === 'with') return getLangString('MOD_VOY_FOLK_WITH_YOU');
    // In a boat built for Folks: rowing, or out on its water.
    const boat = state.fleet?.whereText?.(folk);
    if (boat !== undefined) return esc(boat);
    if (folk.travel === 'walking' && folk.job === COURIER && state.couriers !== undefined) return state.couriers.whereText(folk);
    if (folk.travel === 'walking') {
      const w = state.walks?.describe?.(folk.id);
      if (w !== undefined) return line('MOD_VOY_WALK_CARD', { to: esc(w.to), left: esc(w.leftText) }).text;
    }
    if (folk.place === null) return getLangString('MOD_VOY_FOLK_NO_PLACE');
    // Putting a tent up (build .367): its skill is set aside until the tent stands.
    const tent = state.outposts?.builderText?.(folk.id);
    if (tent !== undefined) return tent;
    const rec = state.recordAt(folk.place);
    const pos = state.position();
    if (rec === undefined || pos === undefined) return '';
    // On the other map: the land it stands on and the map, no distance or way (the portal lies between).
    const other = state.abyss !== undefined && state.mOf?.(folk.place) !== state.mOf?.(pos);
    const d = other ? Infinity : hexDistance(pos, folk.place);
    // A Folk on a standing outpost (6f-4): the card names the tent.
    const camp = state.outposts?.list?.().find((o) => terrainMod.sameHex(o, folk.place));
    const words = camp !== undefined ? `<b>${esc(camp.name)}</b>` : here(rec).html;
    const at = other ? (state.mOf?.(folk.place) === 'abyss' ? line('MOD_VOY_FOLK_AT_ABYSS', { here: words }).text
      : line('MOD_VOY_FOLK_AT_HOME', { here: words, home: esc(state.abyss?.names?.().home ?? '') }).text)
      : camp !== undefined ? (d === 0 ? line('MOD_VOY_FOLK_AT_OUTPOST_HERE', { name: `<b>${esc(camp.name)}</b>` }).text : line('MOD_VOY_FOLK_AT_OUTPOST', { name: `<b>${esc(camp.name)}</b>`, where: whereIs(pos, rec, d) }).text)
      : d === 0 ? line('MOD_VOY_FOLK_AT_HERE', { here: here(rec).html }).text : line('MOD_VOY_FOLK_AT', { here: here(rec).html, where: whereIs(pos, rec, d) }).text;
    const job = folk.skillId === null ? jobsRecord()?.jobs[folk.id] : undefined;
    if (job === undefined) return at;
    return `${at}. ${line('MOD_VOY_FOLK_JOB_KEPT', { skill: esc(skillLabel(job, game.skills.getObjectByID(job)?.name ?? job)) }).text}`;
  };
  /** Worker Folks' guarded lines (the Shop's hire line) follow the player's hex and the rules. */
  const refreshFolks = () => { try { if (state.folksGuarded) state.folksApi?.()?.refresh(); } catch (e) { log('folks refresh failed', e); } };

  // ---------------------------------------------------------------------------------------------------- moving
  // A gated skill (or fight) that does not fit the current hex stops, with a notice. Checked on every move
  // (WorldMap.setPlayerPosition is where travel, portals and the dev teleport land; the 'travel' event fires BEFORE the
  // position changes), and whenever the rules tighten: a settings change (rules back on, Strict, combat switch), the
  // tutorial ending, and the first interface load. Without the last three, a skill started while the rules were off
  // kept running when they came back on. The Folks at work are judged the same way, each where it stands (build .400).
  // Nothing is stopped before the interface is ready (build .408): the game replays the time away first, and the
  // checks queued while the character loads (the settings pass, a move) ran before that replay and threw the time
  // away of an action that no longer fit, such as a dig off its site after the update that locked Archaeology.
  let ready = false;
  const stopWhatDoesNotFit = (cause) => {
    try {
      if (!on() || !ready) return;
      stopFolksThatDoNotFit(cause);
      const rec = state.recordAt(state.position());
      // Gated skills, plus Astrology (no rule of its own; ungated skills pass allowedAt, so only its zones stop it).
      const ids = new Set([...rules.gatedSkillIds(), ...(zonesOn() ? Object.keys(state.zoneTable?.skills ?? {}) : []), ...(state.abyss !== undefined ? [ASTROLOGY] : [])]);
      for (const id of ids) {
        const skill = game.skills.getObjectByID(id);
        if (skill === undefined || !skill.isActive || game.activeAction !== skill) continue;
        // Work of the other map's realm stops when you step through, whatever the hex.
        const away = runningAway(skill);
        if (away !== undefined) {
          if (skill.stop()) {
            log(`stopped ${id} (${cause}): its work is on the other map (${away})`);
            try { game.notifications.createErrorNotification('voyage:stopped', templateLangString(away === 'abyss' ? 'MOD_VOY_ABYSS_STOPPED_ABYSS' : 'MOD_VOY_ABYSS_STOPPED_WORLD', { name: skillLabel(id, skill.name), home: state.abyss.names().home })); } catch {}
          }
          continue;
        }
        if (rules.allowedAt(id, rec, state.ruleOpts())) {
          // The skill works here, but what it is doing may be outside its zone (an iron rock on a copper hex).
          const off = runningActions(skill).find((a) => zoneLocked(a) !== undefined);
          if (off !== undefined && skill.stop()) {
            log(`stopped ${off.id} (${cause}): outside its zone`);
            try { game.notifications.createErrorNotification('voyage:stopped', templateLangString('MOD_VOY_ZONE_STOPPED', { name: off.name ?? off.id })); } catch {}
          }
          continue;
        }
        if (skill.stop()) {
          log(`stopped ${id} (${cause}) at (${rec?.q},${rec?.r}) ${rec?.t}`);
          try { game.notifications.createErrorNotification('voyage:stopped', templateLangString('MOD_VOY_GATE_STOPPED', { name: skillLabel(id, skill.name) })); } catch {}
        }
      }
      const arch = game.archaeology;
      const digLock = arch?.isActive && game.activeAction === arch ? digLockedAt(arch.currentDigSite, state.position()) : undefined;
      if (digLock !== undefined) {
        const name = arch.currentDigSite.name ?? arch.currentDigSite.id;
        if (arch.stop()) {
          log(`stopped digging ${name} (${cause})`);
          const text = digLock.away !== undefined ? templateLangString('MOD_VOY_ABYSS_STOPPED_WORLD', { name, home: state.abyss?.names?.().home ?? '' })
            : templateLangString(cause === 'move' ? 'MOD_VOY_GATE_DIG_STOPPED' : 'MOD_VOY_GATE_DIG_OUT_OF_REACH', { name });
          try { game.notifications.createErrorNotification('voyage:stopped', text); } catch {}
        }
      }
      const cm = game.combat;
      if (cm?.isActive && cm.selectedArea !== undefined && combatLocked(cm.selectedArea) !== undefined) {
        const name = cm.selectedArea.name ?? cm.selectedArea.id;
        if (cm.stop()) {
          log(`stopped combat in ${name} (${cause})`);
          const text = templateLangString(cause === 'move' ? 'MOD_VOY_GATE_FIGHT_LEFT' : 'MOD_VOY_GATE_FIGHT_OUT_OF_REACH', { name });
          try { game.notifications.createErrorNotification('voyage:stopped', text); } catch {}
        }
      }
    } catch (e) { console.error('[Voyage] stop check failed open', e); }
  };
  /**
   * A Folk at work is judged where it stands, as its start was (6b): the skill rule and the zone of what it is doing.
   * Until build .400 only your own action was stopped, so a Folk kept cutting out of zone when Resource zones came on
   * or Relaxed turned Strict, until its next start. Stopping its skill is what the Worker box's Stop button does: the
   * Folk keeps the skill and starts again on its next order. A Folk walking alone re-judges its work on arrival.
   */
  const stopFolksThatDoNotFit = (cause) => {
    const api = state.folksGuarded ? state.folksApi?.() : undefined;
    if (api === undefined) return;
    for (const f of api.folks()) {
      try {
        if (f.skillId === null || f.travel === 'walking' || (f.status !== 'working' && f.status !== 'overtime')) continue;
        const skill = game.skills.getObjectByID(f.skillId);
        // The Folk's run beside your action; your own run of the skill is judged on your hex, above.
        if (skill === undefined || !skill.isActive || game.activeAction === skill) continue;
        const away = runningAway(skill, folkMap(f));
        if (away !== undefined) {
          if (skill.stop()) { log(`stopped ${f.name}'s ${f.skillId} (${cause}): its work is on the other map (${away})`); toastFolk(folkAwayText(f.skillId, away, f)); }
          continue;
        }
        // Judged by what it is doing: a Folk cutting a Melvor tree was stopped as Abyss work when you moved on the Abyss
        // (the skill's realm follows the realm you are in; 17 Dec 2026).
        const lock = folkWorkLock(f, f.skillId, skill, runningAction(skill));
        if (lock === undefined || !skill.stop()) continue;
        log(`stopped ${f.name}'s ${f.skillId} (${cause}) at (${lock.pos.q},${lock.pos.r}): ${lock.offDig !== undefined ? `${lock.offDig.id} out of reach` : lock.offAction === undefined ? 'the skill rule' : `${lock.offAction.id} outside its zone`}`);
        toastFolk(folkStoppedText(f.skillId, lock));
      } catch (e) { console.error(`[Voyage] stop check for ${f?.name} failed open`, e); }
    }
  };
  /** Stops what no longer fits, at once: a restored backup is checked before it is saved, not after the reload. */
  state.stopUnfit = (cause) => stopWhatDoesNotFit(cause);
  // ---- "Not here" badges (build .554, the user) ------------------------------------------------------------------------
  // On the Woodcutting, Mining and Fishing pages, each tree, rock and fish that would be refused where it would run (your
  // hex, or a Folk's for a start that goes to it) wears a small red badge; its tooltip says what it needs. Since build
  // .558 (the user: "can we place 'Not here' marks on more skills?") the Thieving NPCs, the constellations and the dig
  // sites too. The game's menus are kept by the game (woodcuttingMenu.treeMenus, rockMenus, fishingAreaMenus,
  // thievingMenu.areaPanels, astrologyMenus.constellations, archaeologyMenus.digSites); a missing one is skipped.
  // An entry may say what counts as reached (`reached`), how it is locked (`lock`, else its zone), its tooltip (`tip`),
  // and `inside`: the badge goes at the end of the name instead of after it (a constellation's name is a heading, a fish's sits in a column).
  const BADGE_MENUS = [
    { skillId: 'melvorD:Woodcutting', each(fn) { if (typeof woodcuttingMenu !== 'undefined') woodcuttingMenu?.treeMenus?.forEach((menu, tree) => fn(tree, menu.treeName)); } },
    { skillId: 'melvorD:Mining', each(fn) { if (typeof rockMenus !== 'undefined') rockMenus.forEach((menu, rock) => fn(rock, menu.nameText)); } },
    // A fish's lines are a flex column (name, unlock, rates): after the name the badge took a line of its own (the
    // user, 6 Nov 2026: "why fishing have badges not near the name"), so it goes inside the name.
    { skillId: 'melvorD:Fishing', inside: true, each(fn) { if (typeof fishingAreaMenus !== 'undefined') fishingAreaMenus.forEach((menu, area) => area.fish?.forEach((fish, i) => fn(fish, menu.fishButtons?.[i]?.fishName))); } },
    { skillId: 'melvorD:Thieving', each(fn) { if (typeof thievingMenu !== 'undefined') thievingMenu?.areaPanels?.forEach((panel) => panel.npcNavs?.forEach((nav, npc) => fn(npc, nav.npcName))); } },
    // A constellation's tip is its sky in words, as its refusal popup says it, and the dark-sky line when it asks one.
    { skillId: ASTROLOGY, inside: true, each(fn) { if (typeof astrologyMenus !== 'undefined') astrologyMenus?.constellations?.forEach((menu, c) => fn(c, menu.name)); },
      tip: (lock) => {
        const where = skyWhere(lock.zone);
        const first = lock.folk !== undefined ? line('MOD_VOY_NOT_HERE_SKY_FOLK', { name: esc(lock.folk.name), where }) : line('MOD_VOY_NOT_HERE_SKY', { where });
        return [first.text, ...(zones.zoneTerms(lock.zone).away.length > 0 ? [getLangString('MOD_VOY_ZONE_SKY_DARK')] : [])].join('\n');
      } },
    // A dig site counts once the game lists it for you (discovered, at your level); it is locked by reach, not a zone.
    { skillId: ARCHAEOLOGY, each(fn) { if (typeof archaeologyMenus !== 'undefined') archaeologyMenus?.digSites?.forEach((menu, site) => fn(site, menu.name)); },
      reached: (site) => site.isDiscovered === true && (site.level ?? 1) <= (game.archaeology?.level ?? 1),
      lock: (site) => digLockedFor(site),
      tip: (lock) => (lock.folk !== undefined ? folkDigText(lock.site, lock) : getLangString('MOD_VOY_NOT_HERE_DIG')) },
  ];
  const badges = new WeakMap();
  const badgeTip = (lock, skillLocked) => {
    if (skillLocked) return templateLangString('MOD_VOY_GATE_SIDEBAR_LOCKED', { need: need(lock.skillId ?? '').text });
    const needs = zoneNeed(lock.zone).text;
    if (needs === '') return getLangString('MOD_VOY_NOT_HERE_ANY');
    return lock.folk !== undefined ? templateLangString('MOD_VOY_NOT_HERE_FOLK', { name: lock.folk.name, need: needs }) : templateLangString('MOD_VOY_NOT_HERE_ZONE', { need: needs });
  };
  const badgePages = () => {
    for (const m of BADGE_MENUS) {
      const skill = game.skills.getObjectByID(m.skillId);
      let skillLock;
      try { skillLock = rules.isGated(m.skillId) ? lockedFor(m.skillId) : undefined; } catch { skillLock = undefined; }
      try {
        m.each((action, anchor) => {
          if (!(anchor instanceof HTMLElement)) return;
          let lock;
          // Only what you could start: a tree, rock or fish above your level shows the game's "Unlocked at" instead.
          const reached = m.reached !== undefined ? m.reached(action, skill) : reach(action, skill).ok;
          try { lock = reached ? skillLock ?? (m.lock ?? zoneLockedFor)(action) : undefined; } catch { lock = undefined; }
          let b = badges.get(anchor);
          if (lock === undefined) { b?.classList.add('d-none'); return; }
          if (b === undefined) {
            b = document.createElement('span');
            b.className = 'badge badge-danger voyage-not-here ml-1';
            badges.set(anchor, b);
          }
          // Read each time: the language may have changed since the badge was made.
          const word = getLangString('MOD_VOY_NOT_HERE');
          if (b.textContent !== word) b.textContent = word;
          // Put (back) in place: a name the game writes again (its textContent) takes an inside badge with it.
          if (m.inside ? b.parentElement !== anchor : b.previousElementSibling !== anchor) { if (m.inside) anchor.append(b); else anchor.after(b); }
          b.classList.remove('d-none');
          const tip = skillLock === undefined && m.tip !== undefined ? m.tip(lock) : badgeTip(skillLock === undefined ? lock : { ...lock, skillId: m.skillId }, skillLock !== undefined);
          if (b.dataset.voyTip !== tip) {
            b.dataset.voyTip = tip;
            if (state.tips !== undefined) state.tips.set(b, tip); else b.title = tip;
          }
        });
      } catch (e) { log(`not-here badges for ${m.skillId} failed`, e); }
    }
  };
  // One sidebar pass per burst (build .481): a hex sailed ran it from each listener call and again after the move, 10 ms
  // each, inside the tick.
  let dimQueued = false;
  const dimSoon = () => {
    if (dimQueued) return;
    dimQueued = true;
    setTimeout(() => { dimQueued = false; dimSidebar(); badgePages(); slayerPlan(); }, 0);
  };
  const onMoved = () => {
    stopWhatDoesNotFit('move');
    refreshRates();
    dimSoon();
    refreshFolks();
  };
  // One deferred pass per burst of moves (build .401): a catch-up replays a voyage hex by hex inside one run of ticks, and
  // every hex used to queue its own stop check, sidebar pass and Folk refresh; they all saw the same final hex anyway.
  let movePending = false;
  // A fish's badge sits inside its name, and the game writes the name again when the fish unlocks, a save's load
  // included (after the first badge pass): the badges are put back after it.
  let FishButtonCls;
  try { FishButtonCls = FishingAreaMenuButtonElement; } catch { FishButtonCls = undefined; }
  if (typeof FishButtonCls?.prototype?.setFishUnlocked === 'function') ctx.patch(FishButtonCls, 'setFishUnlocked').after(() => { dimSoon(); });
  else log('FishingAreaMenuButtonElement.setFishUnlocked not found: fish badges come back on the next move');
  ctx.patch(WorldMap, 'setPlayerPosition').after(function () {
    try {
      if (game.cartography?.activeMap !== this || movePending) return;
      movePending = true;
      setTimeout(() => { movePending = false; onMoved(); }, 0);
    } catch {}
  });
  // Deferred: settings handlers run inside the loader's onChange, before it stores the value.
  state.listeners.push(() => setTimeout(() => stopWhatDoesNotFit('rules'), 0), refreshRates, dimSoon, () => setTimeout(refreshFolks, 0));
  // A level gained can open a zoned skill here (build .280): the sidebar follows at once. An abyssal level does the same.
  const onLevel = function () { try { if (state.zoneTable?.skills?.[this.id] !== undefined || this.id === ARCHAEOLOGY) dimSoon(); } catch {} };
  ctx.patch(Skill, 'onLevelUp').after(onLevel);
  try { ctx.patch(Skill, 'onAbyssalLevelUp').after(onLevel); } catch (e) { log('abyssal level hook skipped', e); }
  // The game awaits the end of its offline catch-up before the interface is ready.
  ctx.onInterfaceReady(() => setTimeout(() => { ready = true; stopWhatDoesNotFit('load'); dimSidebar(); }, 0));
  // The dimmed skills' tooltips and the "Not here" badges are written ones: after a language switch they are written again.
  state.onLanguage?.(() => { if (ready) dimSoon(); });
  // The gates switch on when the tutorial ends (state.active). The entry gates read that live, but the sidebar and
  // the skill pages only redraw on a move or a settings change, so finishing the tutorial must trigger one.
  try {
    ctx.patch(Tutorial, 'completeTutorial').after(() => { setTimeout(() => state.onSettingsChange(), 0); });
  } catch (e) { log('tutorial hook skipped', e); }

  // Layer 2: the universal backstop.
  ctx.patch(Game, 'idleChecker').replace(function (original, action) {
    try {
      const skillId = action?.id;
      if (typeof skillId !== 'string') return original(action);
      // Archaeology: the dig site it is about to start (startDigging sets it before start()).
      if (skillId === ARCHAEOLOGY) {
        const site = action.currentDigSite;
        const dig = site === undefined ? undefined : digLockedFor(site);
        if (dig !== undefined) {
          if (dig.folk !== undefined) toastFolk(folkDigText(site, dig)); else showLockedDig(site, dig);
          console.warn(`[Voyage] backstop refused digging ${site.id}: a start path bypassed startDigging`);
          return true;
        }
      }
      const locked = lockedFor(skillId);
      if (locked === undefined) return original(action);
      if (locked.folk !== undefined) { toastFolk(folkWorkText(skillId, locked)); return true; }
      showLocked(action, skillId, locked);
      if (ENTRY_POINTS.some((ep) => ep.skillId === skillId)) console.warn(`[Voyage] backstop refused ${skillId}: a start path bypassed its entry point`);
      return true;
    } catch (e) {
      console.error('[Voyage] gate failed open', e);
      return original(action);
    }
  });
}
