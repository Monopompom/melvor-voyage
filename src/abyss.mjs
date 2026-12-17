// The Abyss (the user, 16 Dec 2026): a second world map behind the Swirling Abyss, with Into the Abyss's places, trees,
// ores, pools, veins and stars on their own hexes. It is entered and left only through its portal: on the portal hex or
// next to it (the one-hex grace, as for every place), with a button and the player's yes. The ship and its hold come
// along both ways. On the Abyss the abyssal actions work by the same rules as the Melvor ones at home; the other realm's
// actions point back at the portal.

export const ABYSS_ID = 'voyage:Abyss';
export const WORLD_ID = 'melvorAoD:Melvor';
/** The Swirling Gate, where you arrive on the Abyss map. */
export const GATE = { q: 3, r: 0 };
/** The Swirling Abyss on the world map. */
export const PORTAL = { q: 2, r: 26 };
export const ABYSSAL_REALM = 'melvorItA:Abyssal';
export const ETERNAL_REALM = 'melvorItA:Eternal';

const dist = (a, b) => (Math.abs(a.q - b.q) + Math.abs(a.r - b.r) + Math.abs(a.q - b.q + a.r - b.r)) / 2;

/**
 * Registers the Abyss map when Into the Abyss is owned and on (before any character loads). Its tiles are WebP in
 * assets/abyss/, the half-size ones for the Medium and Low map qualities. Returns the map, or undefined.
 */
export async function register(ctx, { log }) {
  // The game's own check for its expansion (owned and turned on), and its data loaded: without both, Voyage stays as it
  // is for Melvor and nothing of the Abyss is registered, shown or saved.
  let ita = false;
  try { ita = Boolean(cloudManager.hasItAEntitlementAndIsEnabled) && game.realms.getObjectByID(ABYSSAL_REALM) !== undefined; } catch { ita = false; }
  if (!ita) { log('Into the Abyss is not on: no Abyss map'); return undefined; }
  await ctx.gameData.addPackage('data/abyss_map.json');
  const map = game.cartography?.worldMaps.getObjectByID(ABYSS_ID);
  if (map === undefined) return undefined;
  map.getTileTexturePath = (i, j, quality) => `assets/abyss/tile_${i}_${j}${quality === 2 ? '' : '@0.5x'}.webp`;
  return map;
}

export function install(ctx, { state, terrainMod, onLanguage, map, table, zoneTable, log, SWAL_CLASS }) {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // The game greys a skill in the sidebar when it has no work in the realm you are in (its "opacity for skill navs"
  // setting): Cartography has none in the Abyssal realm, yet the Abyss map is Cartography's. It is shown as usual
  // there (the user, 16 Dec 2026: "can we show Cartography normally?"), and so is every skill a mod adds (the user:
  // "can we mark mod skills as allowed as well?"): Hiring, and any other mod's skill, whose work the game cannot place in
  // a realm. Every other game skill keeps the game's own answer; Archaeology stays grey, there is nothing to dig there.
  // On the game's base method, not skill by skill: Voyage sets up before mods that load after it add their skills
  // (Worker Folks' Hiring was missed so, seen on slot 8 with .789). A skill that answers for itself without the base
  // (Voyage's own) is left alone; Cartography's own rule asks the base first, so it is covered.
  try {
    ctx.patch(Skill, 'shouldShowSkillInSidebar').after(function (shown) {
      if (shown === true) return shown;
      try {
        if (this.isModded !== true && this.id !== 'melvorAoD:Cartography') return shown;
        return game.currentRealm?.id === ABYSSAL_REALM ? true : shown;
      } catch { return shown; }
    });
    game.renderQueue.sidebarSkillOpacity = true;
  } catch (e) { log('sidebar realm grey not lifted', e); }
  const terrain = terrainMod.createTerrain(table);
  const poiAreas = table.meta?.poiAreas ?? {};
  const abyssAreaIds = new Set(Object.values(poiAreas));
  const cart = () => game.cartography;
  const onAbyss = () => cart()?.activeMap?.id === ABYSS_ID;
  const worldMap = () => cart()?.worldMaps.getObjectByID(WORLD_ID);
  const realmOf = (id) => { try { return game.realms.getObjectByID(id); } catch { return undefined; } };
  /** True for a realm whose work is done in the Abyss (the Abyssal and Eternal realms). */
  const abyssRealm = (realm) => realm !== undefined && realm !== null && (realm.id === ABYSSAL_REALM || realm.id === ETERNAL_REALM);

  /** 'in' on or next to the Swirling Abyss, 'out' on or next to the Swirling Gate, else undefined. */
  const portalHere = () => {
    try {
      const active = cart()?.activeMap;
      const pos = active?.playerPosition;
      if (pos === undefined) return undefined;
      if (active.id === ABYSS_ID) return dist(pos, GATE) <= 1 ? 'out' : undefined;
      if (active.id === WORLD_ID) return dist(pos, PORTAL) <= 1 ? 'in' : undefined;
    } catch {}
    return undefined;
  };

  /** Why the portal cannot be used now, as a language key, or undefined. */
  const blocked = () => {
    try {
      if (game.isGolbinRaid) return 'MOD_VOY_ABYSS_BLOCKED_RAID';
      if (state.clock?.running?.() === true) return 'MOD_VOY_ABYSS_BLOCKED_UNDERWAY';
      // The ship always crosses with you; one hauled out to careen can't, so neither can you until it is afloat.
      const ship = state.ship?.portalRefusal?.();
      if (ship !== undefined) return ship;
    } catch {}
    return undefined;
  };

  /** Lets go of the shown map's picked hex as the game does on a second tap: its highlight, panel and path go. */
  const unselect = () => {
    try {
      const hex = cart()?.activeMap?.selectedHex;
      if (hex !== undefined) cart().deselectHexOnClick(hex);
    } catch (e) { log('hex unselect failed', e); }
  };

  /** Steps through: the ship comes along (ship.mjs), the map and the realm switch. */
  const step = async (dir) => {
    const why = blocked();
    if (why !== undefined) { game.notifications.createErrorNotification('voyage:portal', getLangString(why)); return false; }
    const from = cart().activeMap;
    const dest = dir === 'in' ? map.getHex(new HexCoords(GATE.q, GATE.r)) : worldMap()?.playerPosition;
    if (dest === undefined) return false;
    state.portalSwitching = { dir, from: from.playerPosition };
    try {
      try { state.ship?.beforePortal?.(dir); } catch (e) { log('ship before portal failed', e); }
      // A hex picked on the map left behind would keep its panel open over the new map: let it go first.
      unselect();
      // The game switches the map first and draws it after; the drawing throws when the map page was never opened
      // this session (its marker art isn't loaded). The switch stands then, so the ship and the rest still follow.
      try { await cart().goToWorldMapOnClick({ destination: dest }); } catch (e) {
        log('map drawing failed; the switch stands', e);
        try { cartographyMap.hideLoading(); } catch {}
        if (cart().activeMap === from) return false;
      }
    } finally {
      state.portalSwitching = undefined;
    }
    try { state.ship?.afterPortal?.(dir); } catch (e) { log('ship after portal failed', e); }
    // And one the new map kept from the last visit.
    unselect();
    state.knowledge?.bump?.();
    try {
      const realm = dir === 'in' ? realmOf(ABYSSAL_REALM) : game.defaultRealm;
      if (realm !== undefined && realm.isUnlocked && game.currentRealm !== realm) game.selectRealm(realm);
    } catch (e) { log('realm switch failed', e); }
    state.onSettingsChange();
    return true;
  };

  /** The names the texts use, in the player's language: the two portals, the world map. */
  const names = () => ({
    portal: worldMap()?.pointsOfInterest.getObjectByID('melvorAoD:SwirlingAbyss')?.name ?? '',
    gate: getLangString('MOD_VOY_ABYSS_GATE_NAME'),
    home: worldMap()?.name ?? 'Melvor',
  });

  /** The confirm popup, then the step. */
  const ask = (dir) => {
    // Refused before the question, not after it (17 Dec 2026: a careened ship asked "Enter the Abyss?" and only then
    // said no). step() asks again, for anything that changes while the popup is open.
    const why = blocked();
    if (why !== undefined) { game.notifications.createErrorNotification('voyage:portal', getLangString(why)); return; }
    const n = names();
    const t = (key) => templateLangString(key, n);
    const shipLine = state.ship?.hex?.('ship') !== undefined || state.ship?.hex?.('boat') !== undefined ? `<p class="mb-1">${esc(t('MOD_VOY_ABYSS_ASK_SHIP'))}</p>` : '';
    const html = dir === 'in'
      ? `<p class="mb-1">${esc(t('MOD_VOY_ABYSS_ASK_IN_BODY'))}</p>${shipLine}<p class="mb-0 text-muted">${esc(t('MOD_VOY_ABYSS_ASK_IN_BACK'))}</p>`
      : `<p class="mb-1">${esc(t('MOD_VOY_ABYSS_ASK_OUT_BODY'))}</p>${shipLine}`;
    // The game's own swirl for the Abyssal realm, both ways: the portal's map place is a plain hexagon (the user,
    // 16 Dec 2026: "The Swirling Gate has such a weird icon?").
    const media = gateMedia();
    SwalLocale.fire({
      didRender: state.popupDidRender,
      customClass: typeof createSwalCustomClass === 'function' ? createSwalCustomClass(SWAL_CLASS) : SWAL_CLASS,
      title: t(dir === 'in' ? 'MOD_VOY_ABYSS_ASK_IN_TITLE' : 'MOD_VOY_ABYSS_ASK_OUT_TITLE'),
      html,
      ...(media ? { imageUrl: media, imageWidth: 64, imageHeight: 64, imageAlt: '' } : {}),
      showCancelButton: true,
      confirmButtonText: t('MOD_VOY_ABYSS_GO'),
      cancelButtonText: t('MOD_VOY_ABYSS_STAY'),
    }).then((r) => {
      if (!r.isConfirmed) return;
      step(dir).catch((e) => console.error('[Voyage] portal failed', e));
    });
  };

  /** The Here panel's portal row: on or next to a portal hex. */
  const panelHtml = () => {
    const dir = portalHere();
    if (dir === undefined) return '';
    const label = templateLangString(dir === 'in' ? 'MOD_VOY_ABYSS_ROW_IN' : 'MOD_VOY_ABYSS_ROW_OUT', names());
    const btn = getLangString(dir === 'in' ? 'MOD_VOY_ABYSS_BUTTON_IN' : 'MOD_VOY_ABYSS_BUTTON_OUT');
    return `<div class="voyage-here-ship voyage-portal-row"><span><i class="fa fa-circle-notch text-info mr-1" aria-hidden="true"></i>${esc(label)}</span>` +
      `<button type="button" class="btn btn-sm btn-info voyage-row-btn voyage-portal-go" data-dir="${dir}">${esc(btn)}</button></div>`;
  };

  /** The portal's picture: the Abyssal realm's swirl, as the game draws it in its realm menu. */
  const gateMedia = () => { try { return game.realms.getObjectByID(ABYSSAL_REALM)?.media; } catch { return undefined; } };
  /** Names, descriptions and pictures in the player's language: the places take the game's own. */
  const nameThings = () => {
    try {
      map._name = getLangString('MOD_VOY_ABYSS_MAP_NAME');
      const lists = [game.combatAreas, game.slayerAreas, game.dungeons, game.strongholds, game.abyssDepths];
      const areaOf = (id) => { for (const l of lists) { const a = l?.getObjectByID(id); if (a !== undefined) return a; } return undefined; };
      map.pointsOfInterest.forEach((poi) => {
        const gid = poiAreas[poi.localID];
        if (gid !== undefined) {
          const area = areaOf(gid);
          if (area === undefined) return;
          Object.defineProperty(poi, 'name', { get: () => area.name, configurable: true });
          Object.defineProperty(poi, 'media', { get: () => area.media, configurable: true });
          Object.defineProperty(poi, 'description', { get: () => templateLangString('MOD_VOY_ABYSS_POI_DESC', { place: area.name }), configurable: true });
        } else if (poi.localID === 'SwirlingGate') {
          const home = worldMap()?.pointsOfInterest.getObjectByID('melvorAoD:SwirlingAbyss');
          Object.defineProperty(poi, 'name', { get: () => getLangString('MOD_VOY_ABYSS_GATE_NAME'), configurable: true });
          Object.defineProperty(poi, 'description', { get: () => getLangString('MOD_VOY_ABYSS_GATE_DESC'), configurable: true });
          Object.defineProperty(poi, 'media', { get: () => gateMedia() ?? home?.media ?? '', configurable: true });
        }
      });
    } catch (e) { console.error('[Voyage] Abyss names failed', e); }
  };
  // Again after a language switch: the map's own name is set once; the places' names are read live.
  if (typeof onLanguage === 'function') onLanguage(nameThings); else nameThings();

  /**
   * Which map an action or place belongs to: 'abyss' for an abyssal or eternal action and for a place on the Abyss
   * map, 'world' for the rest. Undefined when it is no one's (no realm).
   */
  const mapOfAction = (action) => {
    if (action === undefined || action === null) return undefined;
    if (typeof action.id === 'string' && abyssAreaIds.has(action.id)) return 'abyss';
    const realm = action.realm;
    if (realm === undefined || realm === null) return undefined;
    return abyssRealm(realm) ? 'abyss' : 'world';
  };
  /** For a skill start: the realm the skill is set to. */
  const mapOfSkill = (skill) => {
    const realm = skill?.currentRealm;
    if (realm === undefined || realm === null) return undefined;
    return abyssRealm(realm) ? 'abyss' : 'world';
  };
  const here = () => (onAbyss() ? 'abyss' : 'world');

  const api = {
    map,
    terrain,
    table,
    zoneTable,
    onAbyss,
    here,
    names,
    portalHere,
    ask,
    step,
    panelHtml,
    mapOfAction,
    mapOfSkill,
    abyssRealm,
    /** An area placed on the Abyss map (the game's id). */
    isAbyssArea: (id) => abyssAreaIds.has(id),
    /** The world map's hex the portal stands on, and the Abyss's. */
    PORTAL,
    GATE,
    ABYSS_ID,
    WORLD_ID,
    /** Hex distance to the portal of the map you are on. */
    portalDistance: () => {
      const pos = cart()?.activeMap?.playerPosition;
      return pos === undefined ? undefined : dist(pos, onAbyss() ? GATE : PORTAL);
    },
    /**
     * Hexes between two places on either map, the portal crossing counted as one step: on one map the plain distance,
     * across maps the way to this map's portal, the step through, and the way from the other side's. Saved
     * coordinates carry `m: 'abyss'` on the Abyss and no `m` on the world map; game hexes are read by their map.
     */
    crossDist: (a, b) => {
      if (a == null || b == null) return Infinity;
      const ma = terrainMod.mapOf(a, WORLD_ID);
      const mb = terrainMod.mapOf(b, WORLD_ID);
      if (ma === mb) return dist(a, b);
      return dist(a, ma === 'abyss' ? GATE : PORTAL) + 1 + dist(mb === 'abyss' ? GATE : PORTAL, b);
    },
    /**
     * The Abyss is open to you: the Abyssal realm unlocked (Into the Abyss cleared). The portal lets anyone with the
     * expansion through before that, but the tasks, runs and boards that join the two maps wait for it (the user, 16 Dec
     * 2026: "open Abyss tasks only when Abyss is available so there are no tasks in Melvor much earlier").
     */
    open: () => { try { return realmOf(ABYSSAL_REALM)?.isUnlocked === true; } catch { return false; } },
    /** The portal hex on a map ('abyss' or undefined for the world map), as a saved coordinate. */
    portalOf: (m) => (m === 'abyss' ? { ...GATE, m: 'abyss' } : { ...PORTAL }),
  };
  state.abyss = api;
  return api;
}
