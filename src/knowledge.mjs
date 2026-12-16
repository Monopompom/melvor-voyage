// What the player knows about the map. The "nearest place" hints only ever point at KNOWN hexes, the same
// way vanilla Cartography only shows what you have surveyed.
//
// Known = fully surveyed on the live map, or marked known by the mod (phase 4: visited, rumours, charts).
// The mod-side set is rebuilt on each load from the Captain's Journal (src/journal.mjs): every hex where something was
// found and every place used.
//
// `version` goes up whenever knowledge changes (a survey completes, a mark is added, the shown map changes), so the
// memoised nearest finder can drop stale answers without being cleared by hand.
//
// Keys carry the map (terrain.mjs hexKey): a hex of the Abyss shares its numbers with a world-map hex, and knowing
// one never makes the other known.

export function install(ctx, { state, terrainMod, log }) {
  const marked = new Set(); // hexKey (with the map) -> known by the mod (phase 4)
  let version = 1;
  let cachedVersion = 0;
  let surveyed = new Set();

  /** The key of a record, a saved coordinate ({ q, r, m }) or a game hex, on its own map. */
  const keyOf = (h) => terrainMod.hexKey(h.q, h.r, state.mOf === undefined ? terrainMod.mapOf(h) : state.mOf(h));
  /**
   * Keys of every fully surveyed hex on the maps, rebuilt lazily when the version moves. Both maps are read: a record of
   * either may be asked about (the Abyss's only while Into the Abyss is on).
   */
  const surveyedKeys = () => {
    if (cachedVersion === version) return surveyed;
    const next = new Set();
    try {
      game.cartography?.worldMaps?.forEach((map) => {
        map.forEach((hex) => { if (hex.isFullySurveyed) next.add(keyOf(hex)); });
      });
    } catch (e) { log('survey scan failed', e); }
    surveyed = next;
    cachedVersion = version;
    return surveyed;
  };

  const knowledge = {
    get version() { return version; },
    isKnown(rec) {
      if (rec === undefined) return false;
      const key = keyOf(rec);
      return marked.has(key) || surveyedKeys().has(key);
    },
    /** Phase 4 hook: a rumour, chart or visit reveals a hex to the mod without surveying it. `m`: its map ('abyss'). */
    mark(q, r, m) {
      const key = terrainMod.hexKey(q, r, m);
      if (marked.has(key)) return;
      marked.add(key);
      version++;
      state.onSettingsChange();
    },
    /** Marks many hexes ({ q, r }, { q, r, m } on the Abyss, or game hexes) with one bump (the journal's finds on load). */
    markMany(hexes) {
      let added = 0;
      for (const h of hexes) {
        const key = keyOf(h);
        if (!marked.has(key)) { marked.add(key); added++; }
      }
      if (added === 0) return;
      version++;
      state.onSettingsChange();
    },
    bump() { version++; },
  };
  state.knowledge = knowledge;

  ctx.onCharacterLoaded(() => {
    try {
      const cart = game.cartography;
      if (cart === undefined) return;
      cart.on('hexSurveyed', () => { version++; state.onSettingsChange(); });
      cart.on('poiDiscovered', () => { version++; state.onSettingsChange(); });
    } catch (e) { log('knowledge hooks failed', e); }
  });
  return knowledge;
}
