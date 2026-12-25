// Console helpers for development builds only (setup.mjs loads this when DEV is true; the release
// build leaves it out of player zips). Exposed as `voyageDev` on window.

/** Dev cairns made so far: each gets its own id. */
let devCairns = 0;
export function install(ctx, { state, terrainMod, rules, model, journalModel: jm, log }) {
  const cartography = () => game.cartography;
  const map = () => cartography()?.activeMap;

  /** Game display coords ("Coords: (col, row)" in the hex tooltip and the panel) <-> axial (q, r). */
  const fromDisplay = (col, row) => ({ q: col, r: row - (col - (col & 1)) / 2 });
  const display = (hex) => { const o = hex.to_oddq(); return `(${o.col}, ${o.row})`; };

  /** voyageDev.journal('all'): a late-game book (see there). Returns what went in. */
  const fillJournal = (j) => {
    if (state.terrain === undefined || state.zoneCandidates === undefined) return 'terrain or zones not loaded';
    const start = state.zoneTable?.start ?? { q: 0, r: 0 };
    const dist = (a) => terrainMod.hexDistance(start, a);
    const all = [...state.terrain.all()].filter((rec) => rec.cloud !== true).sort((a, b) => dist(a) - dist(b));
    const known = [];
    const out = { entries: 0, misses: 0, combat: 0, trade: 0, pages: 0 };
    for (const [skillId, sk] of Object.entries(state.zoneTable?.skills ?? {})) {
      for (const id of Object.keys(sk.actions ?? {})) {
        const hexes = state.zoneCandidates(id);
        for (const rec of hexes) jm.addFound(j, id, rec.q, rec.r, start, model.JOURNAL_LIMITS.found);
        if (j.found[id]?.length > 0) out.entries += 1;
        for (const h of j.found[id] ?? []) known.push(jm.parseHex(h));
        // Where the skill works but this zone says no: the first three from the start.
        const works = new Set(hexes.map((rec) => jm.hexStr(rec.q, rec.r)));
        let n = 0;
        for (const rec of all) {
          if (n >= 3) break;
          if (works.has(jm.hexStr(rec.q, rec.r)) || !rules.allowedAt(skillId, rec, state.ruleOpts())) continue;
          if (jm.addMiss(j, id, rec.q, rec.r, model.JOURNAL_LIMITS.missed)) { n += 1; out.misses += 1; }
        }
      }
    }
    for (const list of ['combatAreas', 'slayerAreas', 'dungeons', 'strongholds', 'abyssDepths']) {
      for (const area of game[list]?.allObjects ?? []) {
        const near = [...state.terrain.placesFor(area.id)].sort((a, b) => dist(a) - dist(b))[0];
        if (near !== undefined && jm.addPlace(j, 'combat', area.id, near.q, near.r)) { out.combat += 1; known.push(near); }
      }
    }
    for (const rec of all) {
      if (rules.isTradePlace(rec) && jm.addPlace(j, 'trade', jm.hexStr(rec.q, rec.r), rec.q, rec.r)) { out.trade += 1; known.push(rec); }
    }
    for (const id of model.JOURNAL_GUIDES) if (state.journal?.learn(id, true)) out.pages += 1;
    try { state.knowledge?.markMany(known.filter((h) => h !== undefined)); } catch (e) { log('journal fill: knowledge failed', e); }
    state.journal?.refresh?.();
    return out;
  };

  /**
   * Fully surveys one hex with the same bookkeeping the game does after a survey level-up. Hexes whose survey
   * requirements (Cartography level) are not met are skipped unless `force`: vanilla cannot survey them, and a
   * forced survey leaves the POI undiscovered behind a full survey bar.
   */
  const surveyFully = (hex, force = false) => {
    if (hex.isFullySurveyed) return false;
    if (!force && !game.checkRequirements(hex.requirements ?? [])) return false;
    const c = cartography();
    hex.setSurveyLevel(hex.maxSurveyLevel);
    c.renderQueue.hexProgress.add(hex);
    c.renderQueue.hexBackground.add(hex);
    c.onHexFullSurvey(hex);
    return true;
  };

  const api = {
    /**
     * Reveals every hex within `radius` of the player (default 6, enough for Wet Forest from A New Start) that your
     * Cartography level could survey; `force` reveals the rest too.
     */
    reveal(radius = 6, force = false) {
      const m = map();
      if (m === undefined) return 'no active map';
      let n = 0;
      let skipped = 0;
      m.getHexesInRange(m.playerPosition, radius).forEach((hex) => { if (surveyFully(hex, force)) n++; else if (!hex.isFullySurveyed) skipped++; });
      cartography().render();
      state.onSettingsChange();
      return `revealed ${n} hexes within ${radius}${skipped > 0 ? `; ${skipped} need a higher Cartography level (reveal(${radius}, true) forces them)` : ''}`;
    },
    /** Reveals the whole map (same level rule and `force`). Expect a burst of POI discovery prompts. */
    revealAll(force = false) {
      const m = map();
      if (m === undefined) return 'no active map';
      let n = 0;
      m.forEach((hex) => { if (surveyFully(hex, force)) n++; });
      cartography().render();
      state.onSettingsChange();
      return `revealed ${n} hexes`;
    },
    /** Moves the player for free (no path, no cost) to the game's display coords, as the hex tooltip shows them. */
    teleport(col, row) {
      const m = map();
      const { q, r } = fromDisplay(col, row);
      const hex = m?.getHex(new HexCoords(q, r));
      if (hex === undefined) return `no hex at (${col}, ${row})`;
      m.setPlayerPosition(hex);
      state.ship?.moved(); // on the sea you are aboard: the ship comes along (not loaded(): see ship.mjs)
      // The pin, the vision range and the path redraw only when queued: without this the pin stayed on the old hex.
      const rq = cartography().renderQueue;
      if (rq !== undefined) { rq.playerMarker = true; rq.visionRange = true; rq.hexPath = true; }
      cartography().render();
      state.onSettingsChange();
      return `now at ${display(hex)} ${state.recordAt(hex)?.t ?? '?'}`;
    },
    /**
     * What the next game save will hold for mods: runs the loader's own encoder (`mod.encode`, the call
     * Game.encode makes) into a recording writer and lists each entry's settings sections and characterStorage keys.
     * Voyage is the entry with the "Rules", "Travel", "Display" and "Keys" settings sections (one "Voyage" section
     * until build .387); Worker Folks has "Hiring" and "Wages".
     */
    saveCheck() {
      const out = [];
      const w = {
        writeArray(arr, fn) { arr.forEach((x) => fn(x, w)); return w; },
        writeUint32(v) { out.push(v); },
        writeString(v) { out.push(v); },
      };
      mod.encode(w); // eslint-disable-line no-undef -- the loader's global
      const entries = [];
      for (let i = 0; i + 2 < out.length; i += 3) {
        const settings = JSON.parse(out[i + 1]);
        const storage = JSON.parse(out[i + 2]);
        entries.push({
          modId: out[i],
          sections: Array.isArray(settings) ? settings.map((sec) => `${sec[0]}: ${sec[1].map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(', ')}`) : settings,
          storageKeys: Array.isArray(storage) ? storage.map(([k]) => k) : storage,
        });
      }
      const voyage = entries.find((e) => Array.isArray(e.sections) && e.sections.some((x) => x.startsWith('Voyage:')));
      console.table(entries);
      return voyage === undefined
        ? 'Voyage is NOT in the save: its settings and characterStorage are dropped on reload.'
        : `Voyage is in the save as mod id ${voyage.modId}: ${voyage.sections.join(' | ')}; storage keys: ${voyage.storageKeys}`;
    },
    /** The wandering trader's verdict for the player's hex: stranded or not, and why. */
    stranded() {
      const v = state.trader?.verdict();
      if (v === undefined) return 'trader not loaded';
      return { stranded: v.stranded, reason: v.reason, road: v.road ? { gp: v.road.gp, itemsOwned: v.road.itemsOwned, hexes: v.road.path.length - 1 } : undefined, traderHere: state.trader.present() };
    },
    /** Spends all GP (to test the trader). */
    broke() { const gp = game.gp.amount; if (gp > 0) game.gp.remove(gp); return `removed ${gp} GP`; },
    /**
     * Abyssal Pieces on hand set to `n` (no argument: what you have now). For the Abyss's travel price: the pieces go
     * first, GP for the hexes they don't cover.
     */
    pieces(n) {
      const c = state.apCurrency?.();
      if (c === undefined) return 'no Abyssal Pieces (Into the Abyss off)';
      if (Number.isFinite(n) && n >= 0) { const d = Math.floor(n) - c.amount; if (d > 0) c.add(d); else if (d < 0) c.remove(-d); }
      return `${numberWithCommas(c.amount)} Abyssal Pieces`;
    },
    /**
     * The price of the selected path (or `length` hexes east of you) as Voyage charges it (state.travelPrice), each
     * step's coin, and the game's own Costs object beside it: they must agree.
     */
    price(length = 6) {
      const cart = cartography(), m = map(), here = m?.playerPosition;
      if (here === undefined) return 'no player position';
      let path = m.selectedHexPath;
      if (path === undefined) {
        const line = [here];
        for (let k = 1; k <= length; k++) { const h = m.getHex(new HexCoords(here.q + k, here.r)); if (h === undefined) break; line.push(h); }
        path = [...line].reverse();
      }
      if (path.length < 2) return 'no path';
      const p = state.travelPrice?.(path);
      if (p === undefined) return 'land module not loaded';
      const costs = cart.getTravelCosts(path);
      const game_ = Object.fromEntries(costs.getCurrencyQuantityArray().map(({ currency, quantity }) => [currency.id, quantity]));
      const apc = state.apCurrency?.();
      const ok = (game_['melvorD:GP'] ?? 0) === p.gp && (apc === undefined ? p.ap === 0 : (game_[apc.id] ?? 0) === p.ap);
      return { map: p.m ?? 'world', path: [...path].reverse().map(display).join(' '), gp: p.gp, ap: p.ap, topUp: p.topUp, steps: p.steps,
        have: { gp: game.gp.amount, ap: apc?.amount ?? 0 }, allGp: state.travelPrice(path, { ap: 0 }).gp, game: game_, ok };
    },
    /**
     * Prepares the Township trader check: Township level 15 (tier 2), and the GP and
     * Township resources for one Trading Post in the current town biome, plus 1,000 of each resource for conversions.
     * Does NOT build anything: build the Trading Post yourself on a town or port hex, which tests the Township gate too.
     * Needs the town created first (Township page, pick a worship).
     */
    townshipTrader() {
      const t = game.township;
      if (t === undefined) return 'Township not loaded';
      if (!t.townData.townCreated) return 'Create the town first: open Township and confirm a worship, then run this again.';
      const notes = [];
      if (t.level < 15) { t.setXP(exp.levelToXP(15) + 1); notes.push('Township level 15'); }
      const post = t.buildings.getObjectByID('melvorF:Trading_Post');
      const biome = t.currentTownBiome;
      const costs = post === undefined ? [] : t.getBuildingCostsForBiome(post, biome);
      if (costs.length === 0) notes.push(`no Trading Post cost in ${biome?.name ?? 'the current biome'}: switch to Grasslands in Township`);
      const want = new Map();
      t.resources.forEach((res) => { if (res.id !== 'melvorF:GP' && res.storageType === 'Normal') want.set(res, 1000); });
      for (const { resource, quantity } of costs) {
        if (resource.id === 'melvorF:GP') {
          const gp = quantity + 100000;
          if (game.gp.amount < gp) { game.gp.add(gp - game.gp.amount); notes.push(`GP topped up to ${numberWithCommas(gp)}`); }
          continue;
        }
        want.set(resource, (want.get(resource) ?? 0) + quantity);
      }
      const capped = [];
      want.forEach((amount, res) => {
        const max = t.getMaxResourceAmount(res);
        const target = Math.min(Math.max(res.amount, amount), max);
        if (target < amount) capped.push(`${res.name} capped at ${numberWithCommas(Math.floor(max))}`);
        res.amount = target;
      });
      t.renderQueue.resourceAmounts = true;
      notes.push(`resources set: ${[...want.keys()].map((r) => r.name).join(', ')}`);
      if (capped.length > 0) notes.push(`storage too small (build storage or raise caps): ${capped.join('; ')}`);
      const pos = state.position();
      const rec = pos ? state.recordAt(pos) : undefined;
      const inTown = rec ? rules.allowedAt('melvorD:Township', rec, state.ruleOpts()) : false;
      notes.push(inTown ? 'you are on a town/port hex: build the Trading Post now' : 'not on a town/port hex: voyageDev.teleport(13, 17) (Old Village) before building');
      return notes.join('\n');
    },
    /** Plan a voyage (4.21) to the game's display coords: voyageDev.plan(col, row). Opens the planner block. */
    plan(col, row) {
      if (state.planner === undefined) return 'planner not loaded';
      const { q, r } = fromDisplay(col, row);
      // Named as a player's plan would be: the place there, else the hex (it said "Dev target", which read as nothing).
      let name = `Hex (${col}, ${row})`;
      try { const poi = map()?.getHex(new HexCoords(q, r))?.pointOfInterest; if (poi?.isDiscovered) name = poi.name; } catch {}
      return state.planner.planTo({ name, hexes: [{ q, r }] }) ? `planned: ${name}` : 'not planned';
    },
    /**
     * Plan a voyage to a combat, slayer or dungeon area by id, as its Plan voyage button does (build .130, to see the
     * On arrival refusals): voyageDev.planArea('melvorF:Holy_Isles', 0) preselects that area's first monster.
     */
    planArea(id, monsterIndex) {
      if (state.planner === undefined) return 'planner not loaded';
      const area = game.combatAreas.getObjectByID(id) ?? game.slayerAreas.getObjectByID(id) ?? game.dungeons.getObjectByID(id);
      if (area === undefined) return `no area ${id}`;
      const target = state.planner.forArea(area, monsterIndex === undefined ? undefined : area.monsters?.[monsterIndex]);
      return target !== undefined && state.planner.planTo(target) ? `planned: ${target.name}` : 'not planned (no known place)';
    },
    /** Terrain record under the player. */
    here() {
      const pos = state.position();
      if (pos === undefined) return undefined;
      const rates = Object.fromEntries(rules.gatedSkillIds().map((id) => [id, state.rateAt?.(id) ?? 1]));
      return { coords: display(pos), ...state.recordAt(pos), mode: state.mode, rulesOn: state.settings.rules(), rates };
    },
    /** Nearest hex where a skill works, e.g. voyageDev.nearest('melvorD:Woodcutting'). */
    nearest(skillId) {
      const pos = state.position();
      if (pos === undefined || state.terrain === undefined) return undefined;
      const near = state.nearestFor(skillId, pos);
      if (near === undefined) return undefined;
      const hex = map()?.getHex(new HexCoords(near.hex.q, near.hex.r));
      return { coords: hex ? display(hex) : undefined, ...near.hex, distance: near.distance, dir: terrainMod.directionLabel(pos, near.hex) };
    },
    /**
     * The road a Folk would walk from you to (col, row) in display coords (phase 6d): hexes, time and the hexes it
     * crosses, or why there is none. voyageDev.road(20, 9)
     */
    road(col, row) {
      if (state.walks === undefined) return 'walking not loaded';
      const from = state.position();
      const to = fromDisplay(col, row);
      const road = state.walks.road(from, to);
      if (road === undefined) return { from, to, road: 'none: water, unknown ground or too far', canWalk: state.walks.canWalk() };
      const ms = road.reduce((s, x) => s + x.ms, 0);
      return { from, to, hexes: road.length, minutes: Math.round(ms / 60000), classes: road.map((s) => s.cls).join(' '), canWalk: state.walks.canWalk() };
    },
    /**
     * A courier's route by the Folk's name: courier('Ingrid', [{ kind: 'bank', q, r }, { kind: 'folk', id }]) sets it, with
     * no stops it reads it, with null it deletes it. Answers the route problem, if any.
     */
    courier(name, stops) {
      const a = state.folksApi?.();
      const f = a?.folks().find((x) => x.name.startsWith(name));
      if (f === undefined || state.couriers === undefined) return 'no such Folk, or couriers not loaded';
      if (stops === null) return state.couriers.deleteRoute(f.id);
      if (stops !== undefined) { const problem = state.couriers.setRoute(f.id, stops); if (problem !== undefined) return problem; }
      return { id: f.id, job: f.job, travel: f.travel, place: f.place, courier: state.couriers.all()?.[f.id], room: a.room(f.id) };
    },
    /**
     * What the courier code keeps between looks: roads and packets found, its per-courier maps, the saved routes' size.
     * `problems` is empty when everything is within its cap and no entry is left for a Folk that is gone. Read it before
     * and after a long Welcome Back: voyageDev.courierKept()
     */
    courierKept() {
      return state.couriers?.kept?.() ?? 'couriers not loaded';
    },
    /**
     * The Folks walking alone (6d), or with `minutes` every walk moved that far along (its start set back), so the
     * next tick steps it on or ends it. voyageDev.walks(10)
     */
    walks(minutes) {
      if (state.walks === undefined) return 'walking not loaded';
      const r = state.voyageSkill?.()?.record;
      if (Number.isFinite(minutes) && r?.walks) { for (const w of Object.values(r.walks)) w.start -= minutes * 60000; state.walks.reschedule(); }
      return state.walks.walking().map(({ folk, walk }) => ({ name: folk.name, place: folk.place, travel: folk.travel, to: walk.to, left: walk.leftText, reached: `${walk.reached}/${walk.hexes}` }));
    },
    /**
     * Sets the Voyage skill level (compass stages: 10 adds the hex count, 25 the place name), or shows the skill's
     * record when called without a level. voyageDev.voyage(25)
     */
    voyage(level) {
      const s = state.voyageSkill?.();
      if (s === undefined) return 'Voyage skill not registered';
      if (level !== undefined) {
        s.setXP(exp.levelToXP(Math.max(1, Math.min(level, s.maxLevelCap))) + 1);
        s.renderQueue.page = true;
        state.onSettingsChange();
      }
      return { level: s.level, xp: Math.floor(s.xp), record: { ...s.record }, futureSave: s.futureRaw !== undefined };
    },
    /**
     * Sets any skill's level: `level('Cartography', 60)`. The skill is a name or an id ('melvorAoD:Cartography');
     * without a level it reports the current one. Capped at the skill's current level cap. Raising Cartography lifts the
     * survey requirements on the map, so `reveal()` then works without `force`.
     */
    level(skill = 'Cartography', level) {
      const key = String(skill).toLowerCase();
      const s = game.skills.getObjectByID(skill) ?? game.skills.find((k) => k.localID.toLowerCase() === key || k.name.toLowerCase() === key);
      if (s === undefined) return `no skill "${skill}"`;
      if (level !== undefined) {
        // setXP clamps to the current level cap (gamemode caps included) and runs onLevelUp, which fires the
        // level requirement handlers the map listens to
        s.setXP(exp.levelToXP(Math.max(1, Math.min(level, s.maxLevelCap))) + 1);
        state.onSettingsChange();
      }
      return `${s.name}: level ${s.level}`;
    },
    /** The vessels: where each is, which you are in, and why the dinghy can't be built or the brig bought (if so). */
    ship() {
      const sh = state.ship;
      if (sh === undefined) return 'ship module not loaded';
      const s = sh.boat();
      const b = sh.big();
      return { boat: s === undefined ? 'skill missing' : s, ship: b, inVessel: sh.inVessel(), rules: sh.enabled(), where: s ? sh.whereIs(s) : undefined,
        shipWhere: b ? sh.whereIs(b) : undefined, launchSpot: sh.launchSpot(), buildBlocker: sh.buildBlocker(), buyBlocker: sh.buyInfo()?.blocker };
    },
    /** The welcome popup (compass, purse line with `voyageDev.welcome(500)`), in its current layout. */
    welcome(purse = 0) { if (state.compass?.welcome === undefined) return 'compass module not loaded'; state.compass.welcome(purse); return 'shown'; },
    /**
     * The Captain's Journal record. `voyageDev.journal('reset')` empties it (a new player's book; reload to see the
     * guide footers as new again), `voyageDev.journal('pages')` writes every guide page quietly, `voyageDev.journal('all')`
     * fills the book as a late-game player's would be: every zoned action found on every hex it works on now (the
     * record keeps the nearest to the start, JOURNAL_LIMITS.found), three misses each near the start, every combat area
     * and trading place on the map, every guide page. The hexes become known (the compass). `voyageDev.journal('notes')`
     * puts one of each chart in the bank (Prospector's Notes and the rest). Saved with the game.
     */
    journal(what) {
      const s = state.voyageSkill?.();
      if (s === undefined || s.futureRaw !== undefined) return 'Voyage skill missing';
      if (what === 'reset') s.record.journal = model.emptyJournal();
      else if (what === 'pages') for (const id of model.JOURNAL_GUIDES) state.journal?.learn(id, true);
      else if (what === 'all') return fillJournal(s.record.journal);
      else if (what === 'notes') {
        // One of each chart (build .116), into the bank.
        const got = [];
        for (const id of Object.values(jm.CHART_ITEMS)) {
          const item = game.items.getObjectByID(`voyage:${id}`);
          if (item !== undefined) { game.bank.addItem(item, 1, false, true, true, false, 'Voyage'); got.push(item.name); }
        }
        state.journal?.refresh?.();
        return got;
      }
      return JSON.parse(JSON.stringify(s.record.journal));
    },
    /**
     * The Old Man's letter (build .143) over the open journal, without paying anything. `voyageDev.golbin('reset')`
     * makes the next "goblin" search pay the purse again.
     */
    golbin(what) {
      const j = state.voyageSkill?.()?.record?.journal;
      if (what === 'reset') { if (j !== undefined) j.golbin = false; return 'the next "goblin" search pays again'; }
      if (!state.journal?.isOpen()) state.journal?.open({ tab: 'places' });
      state.journal?.golbinLetter();
      return { given: j?.golbin === true };
    },
    /** The first-load dinghy notice: 'overseas', 'sea' or 'far'. */
    dinghyNotice(kind = 'overseas') { if (state.ship?.demoNotice === undefined) return 'ship module not loaded'; state.ship.demoNotice(kind); return 'shown'; },
    /**
     * Land upgrades bought one by one, on the game's own pricing: lends the mounts in order (0 to 4
     * owned, the shop's purchase counts set by hand), prices one path through Cartography.getTravelCosts each time and
     * puts the shop back as it was. The path: `length` hexes east of you, target first. Each row: tier, mount, GP on
     * land, GP at sea, total, and the phase 5 speed.
     */
    landLadder(length = 8) {
      const L = state.land, M = state.landModel;
      if (L === undefined || M === undefined) return 'land module not loaded';
      const cart = cartography(), m = map(), here = m?.playerPosition;
      if (here === undefined) return 'no player position';
      const line = [here];
      for (let k = 1; k <= length; k++) { const h = m.getHex(new HexCoords(here.q + k, here.r)); if (h === undefined) break; line.push(h); }
      if (line.length < 2) return 'no hexes east of you';
      const path = [...line].reverse();
      const shop = game.shop;
      const ps = M.MOUNTS.map((x) => shop.purchases.getObjectByID(`voyage:${x.id}`));
      const saved = ps.map((p) => (shop.upgradesPurchased.has(p) ? shop.upgradesPurchased.get(p) : undefined));
      const rows = [];
      try {
        for (let tier = 0; tier <= ps.length; tier++) {
          ps.forEach((p, i) => { if (i < tier) shop.upgradesPurchased.set(p, 1); else shop.upgradesPurchased.delete(p); });
          let landGp = 0, seaGp = 0;
          for (let i = 0; i < path.length - 1; i++) {
            if (path[i + 1].canFastTravelTo(path[i])) continue;
            // Priced in GP alone (on the Abyss: as if no pieces were on hand), so the cut shows on every hex.
            const gp = state.travelPrice?.([path[i], path[i + 1]], { ap: 0 })?.gp ?? cart.getTravelCosts([path[i], path[i + 1]])._currencies.get(game.gp) ?? 0;
            if (L.isLand(path[i])) landGp += gp; else seaGp += gp;
          }
          const total = state.travelPrice?.(path, { ap: 0 })?.gp ?? cart.getTravelCosts(path)._currencies.get(game.gp) ?? 0;
          rows.push({ tier, mount: L.nameOf(M.mountAt(tier)), landGp, seaGp, total, speed: M.mountAt(tier).speed });
        }
      } finally {
        ps.forEach((p, i) => { if (saved[i] === undefined) shop.upgradesPurchased.delete(p); else shop.upgradesPurchased.set(p, saved[i]); });
      }
      const ok = rows.every((r, i) => i === 0 || (r.seaGp === rows[0].seaGp && (rows[0].landGp === 0 || r.landGp < rows[i - 1].landGp) && r.speed > rows[i - 1].speed));
      return { path: line.map(display).join(' '), rows, ok };
    },
    /** The moored-dinghy marker: textures, ship record, sprite state. `voyageDev.marker(true)` redraws it first. */
    marker(redraw = false) {
      if (redraw) { try { state.markers?.refresh(); } catch (e) { return `refresh failed: ${e}`; } }
      return state.markers?.debug() ?? 'markers module not loaded';
    },
    /**
     * Cairns (round 5): `voyageDev.cairn()` lists them; `voyageDev.cairn('here', guarded, dq)` leaves a test cairn (a
     * bronze bar stack, 10 Raw Shrimp, 100 GP) `dq` hexes east of you (0: your hex), guarded by Highwaymen (highlands,
     * tier 2) when `guarded`; `voyageDev.cairn('clear')` removes every cairn without banking it.
     */
    cairn(what = 'list', guarded = false, dq = 0) {
      const cs = state.cairns;
      if (cs === undefined) return 'cairns not loaded';
      if (what === 'list') return cs.all();
      if (what === 'clear') { const s = state.voyageSkill?.(); if (s?.record) s.record.cairns = []; try { state.markers?.refresh(); state.herePanel?.render(); } catch {} return 'cleared'; }
      if (what !== 'here') return "cairn('list' | 'here', guarded, dq | 'clear')";
      const pos = state.position();
      if (pos == null) return 'no position';
      const hex = { q: pos.q + dq, r: pos.r };
      const at = Math.floor(state.gameNow?.() ?? Date.now());
      // Each its own id, even two made in the same ms (.711 check: Collect on one took both).
      devCairns += 1;
      const made = {
        id: `dev:cairn${devCairns}@${at}`, folk: `dev:cairn${devCairns}`, name: `Test Folk ${devCairns}`, q: hex.q, r: hex.r, at, cause: guarded ? 'band' : 'hunger',
        items: [{ id: 'melvorD:Bronze_Bar', qty: 25 }, { id: 'melvorD:Raw_Shrimp', qty: 10 }], purse: [{ id: 'melvorD:GP', amount: 100 }],
        ...(guarded ? { guard: { band: 'highwaymen', ground: 'highlands', tier: 2 } } : {}),
      };
      return cs.put(made) ? made : 'no loaded save';
    },
    /** A free dinghy: under you on the sea, else next to your coast hex. `false` removes the ship. */
    giveShip(give = true) {
      const sh = state.ship;
      if (sh?.boat() === undefined) return 'Voyage skill missing';
      if (give === false) { sh.setShip(null, 'removed (dev)'); return 'ship removed'; }
      const pos = state.position();
      const rec = pos ? sh.recOf(pos) : undefined;
      const spot = rec && (rec.t === 'water' || rec.t === 'shoal') ? rec : sh.launchSpot();
      if (spot === undefined) return 'stand on a coast hex (or on the sea)';
      sh.setShip({ hull: 'dinghy', q: spot.q, r: spot.r, cond: 100, hold: [], aboard: false }, 'given (dev)');
      const h = map()?.getHex(new HexCoords(spot.q, spot.r));
      return `dinghy at ${h ? display(h) : `q ${spot.q}, r ${spot.r}`}`;
    },
    /**
     * A free brig (build .150): under you on the sea, else at the quay of the port you stand on or next to; your boat
     * is hoisted aboard when it lies there. `false` removes it, leaving a boat aboard on the brig's hex.
     */
    giveBrig(give = true) {
      const sh = state.ship;
      if (sh?.boat() == null) return 'needs the small boat first: voyageDev.giveShip()';
      const boat = sh.boat();
      if (give === false) {
        const b = sh.big();
        if (b == null) return 'no brig';
        if (boat.aboard === true) sh.setVessel('boat', { ...boat, q: b.q, r: b.r, aboard: false }, 'brig removed (dev)');
        sh.setVessel('ship', null, 'removed (dev)');
        return 'brig removed';
      }
      const pos = state.position();
      const rec = pos ? sh.recOf(pos) : undefined;
      const quay = sh.buyInfo()?.quay;
      const spot = rec && (rec.t === 'water' || rec.t === 'shoal') ? rec : quay;
      if (spot === undefined) return 'stand on the sea, or on a port or next to one';
      sh.setVessel('ship', { hull: 'brig', q: spot.q, r: spot.r, cond: 100, hold: [] }, 'given (dev)');
      if (boat.aboard !== true && boat.q === spot.q && boat.r === spot.r) sh.setVessel('boat', { ...boat, aboard: true }, 'hoisted aboard (dev)');
      const h = map()?.getHex(new HexCoords(spot.q, spot.r));
      return `brig at ${h ? display(h) : `q ${spot.q}, r ${spot.r}`}`;
    },
    /** The brig's price on top of what you have: 10,000,000 GP, 400 Teak Logs, 100 Steel Bars, 75 Pitch, 250 Big Bones. */
    brigMaterials() {
      game.gp.add(10000000);
      for (const [id, q] of [['melvorD:Teak_Logs', 400], ['melvorD:Steel_Bar', 100], ['voyage:Pitch', 75], ['melvorD:Big_Bones', 250]]) game.bank.addItemByID(id, q, false, true, true);
      return 'added 10,000,000 GP, 400 Teak Logs, 100 Steel Bars, 75 Pitch, 250 Big Bones';
    },
    /** The galleon's price on top of what you have (build .152): 50,000,000 GP, 500 Yew Logs, 150 Mithril Bars, 150 Pitch, 550 Big Bones. */
    galleonMaterials() {
      game.gp.add(50000000);
      for (const [id, q] of [['melvorD:Yew_Logs', 500], ['melvorD:Mithril_Bar', 150], ['voyage:Pitch', 150], ['melvorD:Big_Bones', 550]]) game.bank.addItemByID(id, q, false, true, true);
      return 'added 50,000,000 GP, 500 Yew Logs, 150 Mithril Bars, 150 Pitch, 550 Big Bones';
    },
    /** Turns the big ship into a galleon where it lies (`'brig'` turns it back), hold and condition kept. */
    galleon(hull = 'galleon') {
      const sh = state.ship;
      const b = sh?.big();
      if (b == null) return 'no big ship: voyageDev.giveBrig()';
      sh.setVessel('ship', { ...b, hull }, `${hull} (dev)`);
      return `big ship is now a ${hull}`;
    },
    /** Builds-dinghy materials: 500 GP and 50 Normal Logs on top of what you have. */
    shipMaterials() {
      game.gp.add(500);
      game.bank.addItemByID('melvorD:Normal_Logs', 50, false, true, true);
      return 'added 500 GP and 50 Normal Logs';
    },
    /** Forgets the ship and the one-time check, so the next load runs the existing-character placement again. */
    resetShipCheck() {
      const s = state.voyageSkill?.();
      if (s === undefined) return 'Voyage skill missing';
      s.record.boat = null;
      s.record.ship = null;
      s.record.shipChecked = false;
      return 'boat and ship cleared; save and reload to rerun the first-load placement';
    },
    /** Sets the stores (phase 3c), or reads them with no arguments. */
    stores(food, fuel) {
      const api = state.stores;
      if (api?.stores() === undefined) return 'Voyage skill missing';
      if (food !== undefined) api.set(food, fuel ?? api.stores().fuel);
      return { ...api.stores(), loading: api.loadingHere() ?? 'none here' };
    },
    /**
     * Local supply (4.4a): what the places in reach hold now, each source's stock, and the save's entries. `empty`
     * true empties every place in reach (a test of the sold-out paths); `reset` true makes every place full again.
     */
    supply({ empty = false, reset = false } = {}) {
      const api = state.stores;
      const s = state.voyageSkill?.();
      if (api?.stores() === undefined || s === undefined) return 'Voyage skill missing';
      if (reset) s.record.supply = {};
      if (empty) {
        const now = state.gameNow();
        for (const p of api.sourcesAt(state.position())) s.record.supply[p.key] = { f: 0, u: 0, at: now };
      }
      if (reset || empty) state.onSettingsChange();
      return { on: api.supplyOn(), here: api.supplyHere() ?? 'nowhere to load or off', sources: api.sourcesAt(state.position()), saved: { ...s.record.supply } };
    },
    /**
     * The Folk fleet: fleet() lists the boats, who is in each and what each says; fleet('give', kind) puts a free one
     * ('fishing' unless said) on the landing beside you; fleet('cond', id, n) sets a boat's condition; fleet('clear')
     * takes them all away, their Folks set ashore. Dev only.
     */
    fleet(what, a, b) {
      const f = state.fleet;
      if (f === undefined) return 'the fleet is not loaded';
      if (what === 'give') return f.dev.give(a);
      if (what === 'cond') return f.dev.cond(a, b);
      if (what === 'clear') return f.dev.clear();
      return { on: f.on(), boats: f.list().map((x) => ({ ...x, says: f.stateOf(x).text, out: f.outRefusal(x), mend: f.repairInfo(x.id)?.blocker })), offers: ['fishing', 'tender'].map((k) => f.buildInfo(k)), marks: f.marks() };
    },
    /** Sets the hull condition (3d), 0 to 100, or reads it with no argument. `kind` 'boat' or 'ship' (the brig). */
    hull(cond, kind = 'boat') {
      const sh = state.ship;
      if (sh?.vessel(kind) == null) return `no ${kind}`;
      if (cond !== undefined) sh.setCond(cond, kind);
      return { cond: sh.cond(kind), repair: sh.repairInfo(kind) };
    },
    // ---- round 7: fittings and duties ----
    /** Puts n of every fitting in the bank. */
    fittings(n = 1) {
      const F = state.fittingsModel;
      if (F === undefined) return 'no fittings module';
      for (const id of F.FITTING_IDS) { const it = game.items.getObjectByID(F.itemIdOf(id)); if (it !== undefined) game.bank.addItem(it, n, false, true, true, true, 'voyageDev'); }
      return `added ${n} of ${F.FITTING_IDS.join(', ')}`;
    },
    /** Sets a vessel's fittings at once, no bank or timer: fit('ship', ['cannons', 'locker']). */
    fit(kind = 'boat', ids = []) {
      const v = state.ship?.vessel?.(kind);
      if (v == null) return `no ${kind}`;
      state.ship.setVessel(kind, { ...v, fit: state.fittingsModel.cleanFit(ids, v.hull) }, 'voyageDev fit');
      return state.fittings.fitOf(kind);
    },
    /** Ends the fitting change under way now (it completes on the next tick). */
    swapDone() {
      const r = state.voyageSkill?.()?.record;
      if (r?.swap == null) return 'no change under way';
      r.swap.end = state.gameNow();
      return r.swap;
    },
    /** The terms a voyage would sail with now (or sails with), and their effects per vessel. */
    terms() {
      const T = state.fittings?.terms?.() ?? {};
      return { terms: T, effects: Object.fromEntries(Object.keys(T).map((k) => [k, state.fittings.effects(k)])), live: state.fittings?.liveTerms?.() };
    },
    /** Gives a crew Folk a duty by name or id (null: Carried). */
    duty(who, duty = null) {
      const f = state.crew?.list?.().find((x) => x.id === who || x.name === who);
      if (f === undefined) return `no crew Folk ${who}`;
      return state.duties?.set?.(f.id, duty) ?? 'no duties';
    },
    /** Puts Pitch (and logs for the repairs) in the bank: pitch(n, logs?). */
    pitch(n = 10, logs = 0) {
      try {
        const add = (id, q) => { const it = game.items.getObjectByID(id); if (it !== undefined && q > 0) game.bank.addItem(it, q, false, true, true, true, 'voyageDev'); };
        add('voyage:Pitch', n);
        add('melvorD:Normal_Logs', logs);
        return `added ${n} Pitch, ${logs} Normal Logs`;
      } catch (e) { return `failed: ${e}`; }
    },
    /** Forgets the starter kit, so the next load gives it again. */
    resetKit() {
      const s = state.voyageSkill?.();
      if (s === undefined) return 'Voyage skill missing';
      s.record.kitGiven = false;
      return 'kit cleared; save and reload to get it again';
    },
    /**
     * The pace counter (the balance pass): per real day, hexes by land and sea, new hexes, Voyage XP
     * from hexes and from discovery (before the game's XP bonuses), in all (after them), GP paid for travel. Kept in this browser per character. pace('reset')
     * clears it. Returns the days and a daily average.
     */
    pace(cmd) {
      const all = paceRead();
      if (cmd === 'reset') { paceWrite({}); return 'pace cleared'; }
      const rows = Object.entries(all).sort(([a], [b]) => a.localeCompare(b)).map(([day, d]) => ({ day, ...d, xpAll: Math.round(d.xpEnd - d.xpStart) }));
      const n = rows.length;
      const avg = {};
      if (n > 0) for (const k of ['moves', 'land', 'sea', 'newHexes', 'hexXP', 'discoveryXP', 'xpAll', 'gp']) avg[k] = Math.round(rows.reduce((t, r) => t + (r[k] ?? 0), 0) / n);
      try { console.table(rows.map(({ xpStart, xpEnd, ...r }) => r)); } catch {}
      return { days: n, perDay: avg, visited: model.visitedCount(state.voyageSkill?.()?.record.visited ?? '') };
    },
    /**
     * How the harbour boards spread their goods (build .205, cargo-model weigh): `seasons` seasons of every open port's
     * boards from this character's real goods, posted as the game would but not saved. Returns each good's share.
     */
    boardShares(seasons = 10) { return state.cargo?.shares?.(seasons) ?? 'cargo runs not loaded'; },
    /**
     * Adrift (5b part two): adrift() reads the state; adrift('food' | 'gp' | 'hull') makes you adrift here (aboard at
     * sea, more than one hex out); adrift('drift') runs the next hex of drift now; adrift('clear') ends it; adrift(
     * 'kraken' | 'fisherman' | 'bottle' | 'noodle' | 'pushy') plays that rescue now; adrift('tow') the paid tow's price.
     */
    adrift(cmd) {
      const ad = state.adrift;
      const s = state.voyageSkill?.();
      if (ad === undefined || s === undefined) return 'Adrift not loaded';
      if (['food', 'gp', 'hull'].includes(cmd)) { if (s.record.adrift == null) ad.begin(cmd, ''); }
      else if (cmd === 'drift') { if (s.record.adrift != null) s.record.adrift.left = 1; }
      else if (cmd === 'clear') ad.finish('clear');
      else if (cmd === 'tow') { const tow = ad.paidTow(); return tow === undefined ? 'no known port' : { port: tow.port.poi, hexes: tow.hexes, gp: tow.gp, ap: tow.ap ?? 0, min: tow.ms / 60000 }; }
      else if (typeof cmd === 'string') ad.play(cmd);
      return { applies: ad.applies(), cause: ad.cause(), adrift: s.record.adrift, end: s.record.adriftEnd };
    },
    /**
     * Weather (5c-1): season() reads it; season(order) sets Township's season (0 Spring, 1 Summer, 2 Fall, 3 Winter,
     * 4 Nightfall, 5 Eclipse, 6 Lemon, 7 Eternal Darkness) and the next tick sees it change, as a real turn would.
     * Dev only: it writes the town's calendar.
     */
    season(order) {
      const w = state.weather;
      if (w === undefined) return 'weather not loaded';
      if (Number.isInteger(order)) {
        const td = game.township?.townData;
        const next = game.township?.seasons?.allObjects?.find((x) => x.order === order);
        if (td === undefined || next === undefined) return `no season ${order}`;
        if (order > 3 && td.season?.order <= 3) td.previousSeason = td.season;
        td.season = next;
      }
      const here = state.recordAt(state.position());
      return { season: w.season(), here: here === undefined ? undefined : w.describe(here), frozen: w.frozenVessels().map((x) => x.kind) };
    },
    /**
     * The wind (5c-2): wind() reads it ({ wind, seed, applies }); wind(side) forces a side
     * ('N'..'NW' or 0-5) for this session, wind(null) back to the seeded wind. Dev only.
     */
    wind(side) {
      const w = state.weather;
      if (w === undefined) return 'weather not loaded';
      if (side === null) w.forceWind(undefined);
      else if (side !== undefined) w.forceWind(typeof side === 'string' ? ['N', 'NE', 'SE', 'S', 'SW', 'NW'].indexOf(side.toUpperCase()) : side);
      const sk = state.voyageSkill?.();
      return { wind: w.wind(), seed: sk?.record?.wind, applies: w.windOn() };
    },
    /**
     * Storms (5c-3): storm() lists the storms now ({ storms: [{ k, q, r, toward, ends, cells }], near }); storm(q, r,
     * hours) puts one down centred on axial (q, r) from now (3 h unless said), storm('here', dq, dr) as many hexes from
     * where you stand, storm(null) takes it away. The seeded storms stay. Dev only.
     */
    storm(q, r, hours) {
      const w = state.weather;
      if (w === undefined) return 'weather not loaded';
      const p = game.cartography?.activeMap?.playerPosition;
      if (q === null) w.forceStorm(undefined);
      else if (q === 'here' && p !== undefined) w.forceStorm(p.q + (r ?? 0), p.r + (hours ?? 0), 3);
      else if (Number.isInteger(q) && Number.isInteger(r)) w.forceStorm(q, r, hours ?? 3);
      try { state.overlay?.drawStorms?.(); } catch {}
      const now = state.gameNow?.() ?? state.clockNow?.() ?? Date.now();
      return { storms: w.stormsAt(now), near: p === undefined ? [] : w.stormsNear(p.q, p.r, 3), on: w.stormsOn() };
    },
    /**
     * The Abyss's sky (it has no seasons): forceSky(id) holds one of gloom, ash, squalls or still for this session,
     * forceSky(null) lets the sky turn by itself again. Dev only.
     */
    forceSky(id) {
      const w = state.weather;
      if (w === undefined) return 'weather not loaded';
      if (typeof w.forceSky !== 'function') return 'no sky hook in the weather module';
      return w.forceSky(id) ?? (id === null || id === undefined ? 'sky turns by itself' : `sky held at ${id}`);
    },
    /**
     * voyageDev.event('stowaway'): the next voyage with enough sea hexes carries a stowaway. It fires once. (Bands:
     * voyageDev.encounter.)
     */
    event(kind) { return state.events?.force?.(kind) ?? 'events not loaded'; },
    /** voyageDev.passenger(): the board of the port you stand on posts a passenger first (to a place you have found). */
    passenger() { return state.tasks?.devPassenger?.() ?? 'tasks not loaded'; },
    /**
     * voyageDev.story(): the storyline's record. story('reset'): new (reload to seed it from the save); story({ k: ... }):
     * an event noted as the game would (see src/story-model.mjs note); story('scene', 'i2'): a scene popup;
     * story('jump', 'ii3'): every step before it closed with no pay; story('drawing', 'rocks' | 'wreck'): Act II's drawings.
     */
    story(what, id) {
      const d = state.story?.dev;
      if (d === undefined) return 'story not loaded';
      if (what === undefined) return d.show();
      if (what === 'reset') return d.reset();
      if (what === 'scene') return d.scene(id);
      if (what === 'jump') return d.jump(id);
      if (what === 'drawing') return d.drawing(id);
      if (typeof what === 'object') return d.note(what);
      return 'story() | story("reset") | story({ k: "trade" }) | story("scene", "i1") | story("jump", "ii1") | story("drawing", "rocks" | "wreck")';
    },
    /**
     * voyageDev.encounter('sim', n): the starter deck's win % per band at tiers 1 to 4 (fixed strength, n fights);
     * voyageDev.encounter('sample', band, tier, seed): one plain fight's log as words; 'you': your tilt and grade;
     * 'meet', band, tier, where: a band meets you here and now; 'force': the next hex that can meet a band does;
     * 'state': the save's encounter record; 'battered', n: set Battered; 'calibrate': the cached strengths;
     * 'trophy', ...ids: win those trophy charms (all six when none named); 'rare', kind: the next win's rare find is
     * that kind ('token', 'bankslot', 'signet' or 'trophy'); 'away', n, where: n bands met as if you were away (they
     * fold into one encounter on the next tick); 'owe', gp, band, ground: a debt; 'debts': what you owe; 'age', days:
     * every debt's dates moved back (7 makes its raid due); 'raids': where each band would raid and when; 'raid': the
     * raids due run now; 'rival': his record; 'rival', 'out': he sails (10 sea bands met); 'rival', 'next': the next band
     * met at sea is him; 'rival', 'cards', n: he holds n gained cards; 'rival', 'reset': a fresh record.
     */
    /**
     * Road moments (round 5): voyageDev.moments() lists the Folks on the road and the moments that fit each;
     * voyageDev.moments(folkId, 'ShortCut' | 'Farmhouse' | 'Traveller') opens one on that Folk now (Worker Folks' dev
     * hook, skipping its gap and the moment's fit).
     */
    moments(folkId, name) {
      const m = state.roadMoments;
      if (m === undefined) return 'road moments not loaded';
      if (folkId === undefined) return { registered: m.registered(), folks: m.fitting() };
      const h = game.skills.getObjectByID('worker_folks:Hiring');
      // Worker Folks keeps its crew in a Map.
      const f = [...(h?.crew?.all?.values?.() ?? [])].find((x) => x.id === folkId);
      if (f === undefined || typeof h.moments?.force !== 'function') return 'no such Folk, or Worker Folks without moments';
      return h.moments.force(f, `voyage:${name ?? 'Traveller'}`);
    },
    encounter(what = 'sim', ...args) {
      const e = state.encounters;
      if (e === undefined) return 'encounters not loaded';
      if (what === 'sim') return e.sim(...args);
      if (what === 'sample') return e.sample(...args);
      if (what === 'you') return { tilt: e.tilt(), grade: e.grade() };
      if (what === 'meet') return e.meetNow(...args);
      if (what === 'force') return e.force();
      if (what === 'state') return JSON.parse(JSON.stringify(e.enc() ?? null));
      if (what === 'battered') { const r = e.enc(); if (r === undefined) return 'no save'; r.battered = Math.max(0, Math.min(3, args[0] ?? 1)); return `Battered ${r.battered}`; }
      if (what === 'calibrate') return e.enc()?.cal;
      if (what === 'trophy') {
        const r = e.enc(); if (r === undefined) return 'no save';
        const all = Object.keys(e.E.CHARMS).filter((id) => e.E.CHARMS[id].trophy !== undefined);
        for (const id of args.length > 0 ? args : all) if (all.includes(id)) r.trophies[id] = true;
        e.redraw?.();
        return Object.keys(r.trophies);
      }
      if (what === 'rare') { e.rareNext(args[0] ?? 'trophy'); return `next win's rare find: ${args[0] ?? 'trophy'}`; }
      if (what === 'away') return e.awayNow(...args);
      if (what === 'owe') return e.oweNow(...args);
      if (what === 'debts') return e.debts();
      if (what === 'age') return e.ageDebts(...args);
      if (what === 'raids') return state.raids?.targets?.() ?? 'raids not loaded';
      if (what === 'raid') { if (state.raids === undefined) return 'raids not loaded'; state.raids.now(); return e.debts(); }
      if (what === 'rival') return e.rivalDev(...args);
      return 'sim, sample, you, meet, force, state, battered, calibrate, trophy, rare, away, owe, debts, age, raids, raid or rival';
    },
    /**
     * Port happenings (round 6): voyageDev.happen('list'), ('shortage', itemId, marketId?, hoursAgo?),
     * ('festival', 'spring' | 'summer' | 'fall' | 'winter', marketId?), ('festival') to clear it,
     * ('blockade', seaId?, band?), ('clear').
     */
    happen(what = 'list', ...args) {
      const f = state.happenings?.force;
      if (f === undefined) return 'happenings not loaded';
      return typeof f[what] === 'function' ? f[what](...args) : 'list, shortage, festival, blockade or clear';
    },
    /**
     * Treasure maps (round 6): voyageDev.map('list'), ('give', grade 1-3, n?), ('answer', id?) the hex a held map's
     * treasure lies on, ('done') the running dig ends now, ('guard', true | false) the next grade 3 find is guarded or not.
     */
    map(what = 'list', ...args) {
      const f = state.treasure?.force;
      if (f === undefined) return 'treasure maps not loaded';
      return typeof f[what] === 'function' ? f[what](...args) : 'list, give, answer, done or guard';
    },
    /**
     * Standing routes: routes('book') owns the Route Book, routes('unbook') takes it back with every route, routes('due')
     * ends the stay or wait now, routes('tick') runs the route's tick, routes() shows the record; `api` is the module.
     */
    routes(what) {
      const rec = state.voyageSkill?.()?.record?.routes;
      if (state.routes === undefined || rec === undefined) return 'routes not loaded';
      if (what === 'api') return state.routes;
      if (what === 'state') return state;
      if (what === 'book') rec.owned = true;
      else if (what === 'unbook') { rec.owned = false; rec.list = []; rec.run = null; }
      else if (what === 'due' && rec.run !== null) rec.run.until = state.gameNow();
      else if (what === 'tick') for (let i = 0; i < 20; i++) state.routes.tick();
      return JSON.parse(JSON.stringify(rec));
    },
    /** What the stuck-game watchdog knows: loop state, who stopped the loop last, recent errors. */
    watchdog() { return watchdog.report(); },
    state,
  };
  const watchdog = installWatchdog(ctx, log);
  window.voyageDev = api;
  // The pace counter's store and hook (setup.mjs calls state.pace after every paid move).
  const paceKey = () => `voyage-pace-${game.characterName ?? 'unknown'}`;
  function paceRead() { try { return JSON.parse(localStorage.getItem(paceKey()) ?? '{}') ?? {}; } catch { return {}; } }
  function paceWrite(v) { try { localStorage.setItem(paceKey(), JSON.stringify(v)); } catch {} }
  state.pace = (paid) => {
    try {
      const all = paceRead();
      const now = new Date();
      const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      const xp = state.voyageSkill?.()?.xp ?? 0;
      const d = all[day] ?? { moves: 0, land: 0, sea: 0, newHexes: 0, hexXP: 0, discoveryXP: 0, gp: 0, xpStart: paid.xpBefore ?? xp, xpEnd: xp };
      d.moves += 1; d.land += paid.land; d.sea += paid.water; d.newHexes += paid.discovered;
      d.hexXP += paid.hexXP; d.discoveryXP += paid.discoveryXP; d.gp += Math.round(paid.gp); d.xpEnd = xp;
      all[day] = d;
      paceWrite(all);
    } catch (e) { log('pace counter failed', e); }
  };
  log('voyageDev ready: watchdog(), reveal(radius, force), revealAll(force), teleport(col, row) in display coords, here(), nearest(skillId), saveCheck(), stranded(), broke(), pieces(n), price(length), forceSky(id), townshipTrader(), landLadder(length), voyage(level), level(skill, level), ship(), giveShip(false?), giveBrig(false?), brigMaterials(), galleonMaterials(), galleon(hull?), shipMaterials(), resetShipCheck(), stores(food, fuel), resetKit(), hull(cond, kind), pitch(n, logs), pace(reset?), adrift(cmd?)');
}

/**
 * Stuck-game watchdog (dev builds; user report 16 Oct 2026: after the window lost focus the game took no clicks and
 * ran no actions). The game stops its main loop and shows an invisible full-screen #interaction-blocker in
 * Game.stopMainLoop: on blur with "Pause on unfocus" (browser only; its focus handler restarts the loop) and on any
 * error inside the loop (the error box goes through the modal queue, which the offline catch-up pauses, so it can stay
 * hidden). The blocker goes when the loop runs again. This records who stopped the loop and every error, and when the
 * window is in front but the loop stays stopped (or the offline catch-up stops moving), shows a plain banner above
 * the blocker with what it found and a button to restart the loop.
 */
function installWatchdog(ctx, log) {
  const errors = [];
  let lastStop;
  let stuckSince;
  let offlineMark;
  let banner;
  const modsOf = (e) => { try { return mod.getModErrorFromError(e)?.mods?.map((m) => m.name) ?? []; } catch { return []; } };
  const record = (kind, e) => {
    const err = e instanceof Error ? e : new Error(String(e));
    errors.push({ at: new Date().toLocaleTimeString(), kind, message: err.message, mods: modsOf(err), stack: (err.stack ?? '').split('\n').slice(0, 6).join('\n') });
    if (errors.length > 10) errors.shift();
  };
  window.addEventListener('error', (ev) => record('error', ev.error ?? ev.message));
  window.addEventListener('unhandledrejection', (ev) => record('promise', ev.reason));
  ctx.patch(Game, 'showBrokenGame').before(function (error, title) { record(`broken game: ${title}`, error); });
  ctx.patch(Game, 'stopMainLoop').before(function () {
    if (!this.loopStarted) return;
    lastStop = {
      at: new Date().toLocaleTimeString(),
      focused: document.hasFocus(),
      visible: document.visibilityState,
      pauseOnUnfocus: this.settings?.pauseOnUnfocus,
      by: (new Error().stack ?? '').split('\n').slice(2, 8).join('\n'),
    };
    log('main loop stopped', lastStop);
  });

  const blockerOn = () => { const b = document.getElementById('interaction-blocker'); return b !== null && !b.classList.contains('d-none'); };
  const report = () => ({
    now: new Date().toLocaleTimeString(),
    loopStarted: game.loopStarted,
    blockerShown: blockerOn(),
    onlineLoop: game._isInOnlineLoop,
    offline: game._isInOnlineLoop === false ? { processedSeconds: Math.round((game._offlineInfo?.timeProcessed ?? 0) / 1000), tickRate: game._offlineInfo?.tickRate } : undefined,
    activeAction: game.activeAction?.id,
    focused: document.hasFocus(),
    visible: document.visibilityState,
    lastStop,
    errors,
  });
  const show = (why) => {
    const r = report();
    console.warn('[Voyage] watchdog:', why, r);
    if (banner === undefined) {
      banner = document.createElement('div');
      banner.style.cssText = 'position:fixed;left:50%;top:12px;transform:translateX(-50%);z-index:2147483647;max-width:720px;width:calc(100% - 32px);'
        + 'background:#2b1d1d;color:#fff;border:2px solid #e05252;border-radius:8px;padding:12px 14px;font:14px/1.45 sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.6)';
      document.body.appendChild(banner);
    }
    const lines = [`<b>Voyage watchdog (dev build):</b> ${why}`];
    lines.push(`Loop running: ${r.loopStarted}; click blocker: ${r.blockerShown}; offline catch-up: ${r.onlineLoop === false ? `yes, ${r.offline?.processedSeconds}s done` : 'no'}; action: ${r.activeAction ?? 'none'}`);
    if (lastStop !== undefined) lines.push(`Loop stopped at ${lastStop.at} (window focused: ${lastStop.focused}, ${lastStop.visible}, pause on unfocus: ${lastStop.pauseOnUnfocus}).`);
    const e = errors[errors.length - 1];
    if (e !== undefined) lines.push(`Last error (${e.at}, ${e.kind}${e.mods.length ? `, mods: ${e.mods.join(', ')}` : ''}): ${e.message}`);
    else lines.push('No error was caught.');
    banner.innerHTML = lines.map((l) => `<div>${l.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c]).replace(/&lt;(\/?)b&gt;/g, '<$1b>')}</div>`).join('')
      + '<div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap">'
      + '<button data-w="restart" style="padding:4px 10px">Restart game loop</button>'
      + '<button data-w="copy" style="padding:4px 10px">Copy details</button>'
      + '<button data-w="close" style="padding:4px 10px">Dismiss</button></div>';
    banner.onclick = (ev) => {
      const w = ev.target?.dataset?.w;
      if (w === 'restart') { try { game.triggerOfflineLoop(); game.startMainLoop(); log('watchdog: main loop restarted'); } catch (err) { record('restart', err); } banner.remove(); banner = undefined; stuckSince = undefined; }
      if (w === 'copy') { try { navigator.clipboard.writeText(JSON.stringify(report(), null, 2)); ev.target.textContent = 'Copied'; } catch {} }
      if (w === 'close') { banner.remove(); banner = undefined; stuckSince = Date.now() + 60000; }
    };
  };
  // Only once the character is in (character select has no loop and no blocker worth reporting).
  ctx.onInterfaceReady(() => setInterval(() => {
    try {
      const inFront = document.visibilityState === 'visible' && document.hasFocus();
      // The loop is stopped while the window is in front: the vanilla focus handler should have restarted it.
      if (inFront && (!game.loopStarted || blockerOn())) {
        if (stuckSince === undefined) stuckSince = Date.now();
        else if (Date.now() - stuckSince > 6000 && banner === undefined) show('the game loop is stopped while the window is in front, so the game takes no clicks.');
      } else if (stuckSince !== undefined && stuckSince <= Date.now()) stuckSince = undefined;
      // The offline catch-up is running but no longer moves.
      if (game.loopStarted && game._isInOnlineLoop === false) {
        const done = game._offlineInfo?.timeProcessed ?? 0;
        if (offlineMark === undefined || offlineMark.done !== done) offlineMark = { done, since: Date.now() };
        else if (Date.now() - offlineMark.since > 10000 && banner === undefined) show('the offline catch-up has not moved for 10 seconds.');
      } else offlineMark = undefined;
    } catch {}
  }, 2000));
  return { report };
}
