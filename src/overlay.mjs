// Terrain tint on the Cartography map. Patches the two getters the map uses for every hex background
// (both the initial draw and later updates go through them), so there is no timing to get right.
// Only fully surveyed hexes are tinted: vanilla fog stays intact. The journal's map marks are a border on top, drawn
// on any hex (the player has been there).

const OVERLAY_ALPHA = 0.38;
/**
 * The journal's "Show on map" (src/journal.mjs, state.mapMarks): a dark gold border inside the hex, so the land still
 * shows (the user, 16 Oct 2026: "not fill the whole hex but a border of 8-10px"). The width is in screen pixels.
 */
const MARK_COLOUR = 0xb8860b;
const MARK_WIDTH_PX = 9;
/** A mark never takes more than this share of the hex's radius, however far the map is zoomed out. */
const MARK_MAX_SHARE = 0.25;

export function install(ctx, { state, terrainMod, log }) {
  const tintFor = (hex) => {
    if (state.terrain === undefined || !state.settings.overlay()) return undefined;
    if (!hex.isFullySurveyed) return undefined;
    // The record of the hex's own map: the world map and the Abyss share hex numbers.
    const rec = state.recordAt(hex);
    if (rec === undefined) return undefined;
    if (rec.cloud === true) return terrainMod.CLOUD_INFO.colour;
    if (rec.ice === true) return terrainMod.ICE_INFO.colour;
    return terrainMod.CLASS_INFO[rec.t]?.colour;
  };

  ctx.patch(WorldMapDisplayElement, 'getHexBGColour').replace(function (original, map, hex) {
    try {
      const tint = tintFor(hex);
      if (tint !== undefined) return tint;
    } catch (e) { log('overlay colour failed open', e); }
    return original(map, hex);
  });
  ctx.patch(WorldMapDisplayElement, 'getHexBgAlpha').replace(function (original, hex) {
    try {
      if (tintFor(hex) !== undefined) return OVERLAY_ALPHA;
      // A sea chart or a rumour cleared the fog: the land shows, untinted until it is surveyed.
      if (state.charts?.cleared(hex)) return 0;
    } catch (e) { log('overlay alpha failed open', e); }
    return original(hex);
  });

  // ---- map marks: one Graphics on the map's viewport, just above the hexes and under the travel path ----
  let markLayer;
  let markTicker;
  let drawnScale;
  // A mark's key is terrain.hexKey(q, r, m): the Abyss's sit 1 << 20 above the world map's.
  const ABYSS_KEY = 1 << 20;
  const unKey = (key) => {
    const m = key >= ABYSS_KEY ? 'abyss' : undefined;
    const k = m === undefined ? key : key - ABYSS_KEY;
    const r512 = ((k % 1024) + 1024) % 1024;
    return { q: (k - r512) / 1024, r: r512 - 512, m };
  };
  function drawMarks() {
    try {
      if (typeof cartographyMap === 'undefined' || cartographyMap.viewport === undefined || typeof PIXI === 'undefined') return;
      const vp = cartographyMap.viewport;
      if (markLayer === undefined || markLayer.destroyed) { markLayer = new PIXI.Graphics(); markLayer.eventMode = 'none'; }
      if (markLayer.parent !== vp) {
        const below = vp.children.indexOf(cartographyMap.hexLayer);
        if (below >= 0) vp.addChildAt(markLayer, below + 1); else vp.addChild(markLayer);
      }
      // Kept at about MARK_WIDTH_PX on screen: redrawn when the zoom changes (wheel, the zoom buttons' animation and
      // the game's own camera moves all zoom differently, so the scale is compared each frame; cheap without marks).
      const ticker = cartographyMap.app?.ticker;
      if (ticker !== undefined && markTicker !== ticker) {
        ticker.add(() => { if (state.mapMarks?.size > 0 && cartographyMap.viewport?.scaled !== drawnScale) drawMarks(); });
        markTicker = ticker;
      }
      drawnScale = vp.scaled;
      markLayer.clear();
      const map = game.cartography?.activeMap;
      if (!(state.mapMarks?.size > 0) || map === undefined || cartographyMap.lastDrawnMap !== map) return;
      const points = cartographyMap.hexPolygon?.points;
      if (points === undefined || points.length === 0) return;
      const radius = Math.max(...points.map(Math.abs));
      const width = Math.min(MARK_WIDTH_PX / (vp.scaled || 1), radius * MARK_MAX_SHARE);
      markLayer.lineStyle({ width, color: MARK_COLOUR, alpha: 1, alignment: 0 });
      const shown = state.mapM?.();
      for (const key of state.mapMarks) {
        const { q, r, m } = unKey(key);
        // Only the marks of the map drawn: an Abyss mark never lands on its world twin, nor the other way.
        if (m !== shown) continue;
        const hex = map.getHex(new HexCoords(q, r));
        if (hex === undefined) continue;
        const o = map.getHexOrigin(hex);
        markLayer.drawPolygon(points.map((v, i) => v + (i % 2 === 0 ? o.x : o.y)));
      }
    } catch (e) { log('map marks failed', e); }
  }

  // ---- storms (phase 5c-3): their cells over the hexes, on any hex (weather is seen from afar), above the marks ----
  const STORM_ALPHA = 0.42;
  let stormLayer;
  /** The bolts go on top of the hexes' icons, in the upper half of each storm's centre hex. */
  let boltLayer;
  let stormTicker;
  let stormDrawn;
  // Drawn on the map the game shows: just after a switch it still draws the old one, and the storms wait for the new.
  const stormsKey = (vp, map) => `${state.weather?.stormKey?.() ?? ''}|${vp?.scaled}|${map?.id}|${cartographyMap.lastDrawnMap === map}|${state.pilotage?.stamp?.() ?? 0}`;
  function drawStorms() {
    try {
      if (typeof cartographyMap === 'undefined' || cartographyMap.viewport === undefined || typeof PIXI === 'undefined') return;
      const vp = cartographyMap.viewport;
      if (stormLayer === undefined || stormLayer.destroyed) { stormLayer = new PIXI.Graphics(); stormLayer.eventMode = 'none'; }
      if (stormLayer.parent !== vp) {
        const below = vp.children.indexOf(cartographyMap.hexLayer);
        if (below >= 0) vp.addChildAt(stormLayer, below + 1); else vp.addChild(stormLayer);
      }
      if (boltLayer === undefined || boltLayer.destroyed) { boltLayer = new PIXI.Graphics(); boltLayer.eventMode = 'none'; }
      if (boltLayer.parent !== vp || vp.children[vp.children.length - 1] !== boltLayer) vp.addChild(boltLayer);
      // Checked each frame, redrawn only when the storms move, the zoom changes (the edge's width) or the map does.
      const ticker = cartographyMap.app?.ticker;
      if (ticker !== undefined && stormTicker !== ticker) {
        ticker.add(() => {
          const key = stormsKey(cartographyMap.viewport, game.cartography?.activeMap);
          if (key !== stormDrawn) drawStorms();
        });
        stormTicker = ticker;
      }
      const map = game.cartography?.activeMap;
      // Called straight (a settings change, the panel's render) as well as by the ticker: nothing moved, nothing redrawn.
      const key = stormsKey(vp, map);
      if (key === stormDrawn && stormLayer.parent === vp) return;
      stormDrawn = key;
      stormLayer.clear();
      boltLayer.clear();
      if (map === undefined || cartographyMap.lastDrawnMap !== map || state.weather?.stormsOn?.() !== true) return;
      const now = state.gameNow?.() ?? state.clockNow?.() ?? Date.now();
      const storms = state.weather.stormsAt(now);
      const tracks = stormTracks(now);
      if (storms.length === 0 && tracks.length === 0) return;
      const points = cartographyMap.hexPolygon?.points;
      if (points === undefined || points.length === 0) return;
      const xs = points.filter((_, i) => i % 2 === 0);
      const ys = points.filter((_, i) => i % 2 === 1);
      // The polygon's points are from the hex's origin (its box's corner): the centre is the middle of the box.
      const mid = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
      const tall = Math.max(...ys) - Math.min(...ys);
      // The map shown's storms: on the Abyss its void squalls, violet where the world's storms are grey.
      const info = state.onAbyss?.() === true ? state.weather.squallInfo ?? terrainMod.STORM_INFO : terrainMod.STORM_INFO;
      const edge = Math.min(4 / (vp.scaled || 1), tall * 0.05);
      for (const st of storms) {
        stormLayer.lineStyle({ width: edge, color: info.edge, alpha: 0.85, alignment: 0 });
        for (const h of st.cells) {
          const hex = map.getHex(new HexCoords(h.q, h.r));
          if (hex === undefined) continue;
          const o = map.getHexOrigin(hex);
          stormLayer.beginFill(info.colour, STORM_ALPHA);
          stormLayer.drawPolygon(points.map((v, i) => v + (i % 2 === 0 ? o.x : o.y)));
          stormLayer.endFill();
        }
        // A bolt on the centre (or the first cell left when the centre is land or shelter).
        const c = st.cells.find((h) => h.q === st.q && h.r === st.r) ?? st.cells[0];
        const hex = map.getHex(new HexCoords(c.q, c.r));
        if (hex === undefined) continue;
        const o = map.getHexOrigin(hex);
        // A bolt about a sixth of the hex tall, in its upper half, clear of the hex's own icon in the middle.
        const k = tall * 0.09;
        const cx = o.x + mid.x;
        const cy = o.y + mid.y - tall * 0.3;
        const bolt = [0.15, -1, -0.45, 0.1, 0, 0.1, -0.2, 1, 0.5, -0.15, 0.05, -0.15, 0.35, -1];
        boltLayer.lineStyle({ width: k * 0.18, color: 0x1b1f24, alpha: 0.9, alignment: 1 });
        boltLayer.beginFill(info.edge, 1);
        boltLayer.drawPolygon(bolt.map((v, i) => v * k + (i % 2 === 0 ? cx : cy)));
        boltLayer.endFill();
      }
      // Pilotage 20 (4.36, the user: "Storm tracks on map"): where each storm's eye will be every half hour for the
      // next hours, a dot fading with time, only on the hexes of an area you know that well.
      for (const { q, r, k } of tracks) {
        const hex = map.getHex(new HexCoords(q, r));
        if (hex === undefined) continue;
        const o = map.getHexOrigin(hex);
        stormLayer.lineStyle({ width: edge * 0.6, color: 0x1b1f24, alpha: 0.6, alignment: 0.5 });
        stormLayer.beginFill(info.edge, Math.max(0.25, 0.85 - k * 0.1));
        stormLayer.drawCircle(o.x + mid.x, o.y + mid.y, tall * Math.max(0.05, 0.11 - k * 0.01));
        stormLayer.endFill();
      }
    } catch (e) { log('storm layer failed', e); }
  }
  /** Half-hour steps of storm eyes ahead (1 to TRACK_STEPS), each on a hex where Pilotage shows the weather ahead. */
  const TRACK_STEPS = 6;
  const stormTracks = (now) => {
    const P = state.pilotage;
    if (P === undefined || state.weather?.stormsOn?.() !== true) return [];
    const step = state.weather.stepMs?.() ?? 30 * 60000;
    const out = [];
    const seen = new Set();
    // The storms are the map shown's; Pilotage is asked about that map's hexes (the Abyss's areas are its rings).
    const m = state.mapM?.();
    for (let k = 1; k <= TRACK_STEPS; k++) {
      for (const st of state.weather.stormsAt(now + k * step)) {
        const id = `${st.q},${st.r}`;
        if (seen.has(id) || !(P.seesStormAt ?? P.seesForecast)({ q: st.q, r: st.r, ...(m === undefined ? {} : { m }) })) continue;
        seen.add(id);
        out.push({ q: st.q, r: st.r, k });
      }
    }
    return out;
  };

  // ---- Worker Folks (phase 6b): a badge with the count on each hex where Folks stand, at the hex's lower right ----
  // Dark with a light green ring: it reads on grass, sand and sea alike.
  const FOLK_FILL = 0x14171b;
  const FOLK_EDGE = 0x74d394;
  const FOLK_STOP_EDGE = 0xf0a63a;
  /** The badge's smallest radius and count size in screen pixels; zoomed in it grows to FOLK_SHARE of the hex, never past FOLK_MAX_SHARE. */
  const FOLK_RADIUS_PX = 11;
  const FOLK_FONT_PX = 13;
  const FOLK_SHARE = 0.09;
  const FOLK_MAX_SHARE = 0.2;
  let folkLayer;
  let folkTicker;
  let folkDrawn;
  /** The badges as drawn, in map coordinates: { x, y, r, q, hr } (hr: the hex's r), for the hover below. */
  let folkSpots = [];
  /** Bumped when a Folk moves, joins or leaves (gate.mjs listens to Worker Folks); part of the redraw key. */
  let folkStamp = 0;
  // The map's own draw counts too: a first call before the map is drawn would otherwise never be redone.
  // One text per count and sharpness, kept; each badge is a sprite over its texture (build .519). The badges are redrawn
  // on every zoom frame, and a new PIXI.Text per badge each time drew its glyphs and sent a texture again: 11.5 ms a
  // frame with 3 badges, up to 51. The texts stay out of the layer, so clearing it leaves them.
  const FOLK_TEXTS_MAX = 64;
  const folkTexts = new Map(); // `${n}|${sharp}` -> PIXI.Text
  const folkTexture = (n, sharp) => {
    const key = `${n}|${sharp}`;
    let text = folkTexts.get(key);
    if (text === undefined || text.destroyed) {
      if (folkTexts.size >= FOLK_TEXTS_MAX) { for (const x of folkTexts.values()) x.destroy(true); folkTexts.clear(); }
      text = new PIXI.Text(`${n}`, { fontFamily: 'Arial', fontSize: FOLK_FONT_PX * sharp, fontWeight: '700', fill: 0xffffff });
      text.updateText(true);
      folkTexts.set(key, text);
    }
    return text.texture;
  };
  const folkKey = (vp, map) => `${folkStamp}|${state.mapM?.()}|${vp?.scaled}|${map?.id}|${cartographyMap.lastDrawnMap === map}|${state.active?.()}|${state.folksGuarded === true}`;
  function drawFolks() {
    try {
      if (typeof cartographyMap === 'undefined' || cartographyMap.viewport === undefined || typeof PIXI === 'undefined') return;
      const vp = cartographyMap.viewport;
      if (folkLayer === undefined || folkLayer.destroyed) { folkLayer = new PIXI.Container(); folkLayer.eventMode = 'none'; }
      // Under the game's markers (the player figure), over the hexes, marks and storms.
      const pins = cartographyMap.markerLayer;
      if (folkLayer.parent !== vp || (pins?.parent === vp && vp.children.indexOf(folkLayer) > vp.children.indexOf(pins))) {
        if (pins?.parent === vp) vp.addChildAt(folkLayer, vp.children.indexOf(pins)); else vp.addChild(folkLayer);
      }
      const ticker = cartographyMap.app?.ticker;
      if (ticker !== undefined && folkTicker !== ticker) {
        ticker.add(() => { if (folkKey(cartographyMap.viewport, game.cartography?.activeMap) !== folkDrawn) drawFolks(); });
        folkTicker = ticker;
      }
      const map = game.cartography?.activeMap;
      // Called straight as well as by the ticker (build .401): the same key is the same drawing.
      const key = folkKey(vp, map);
      if (key === folkDrawn && folkLayer.parent === vp) return;
      folkDrawn = key;
      for (const child of folkLayer.removeChildren()) child.destroy();
      folkSpots = [];
      hideFolkTip();
      bindFolkHover();
      if (map === undefined || cartographyMap.lastDrawnMap !== map || !state.active?.() || !state.folksGuarded) return;
      const counts = new Map();
      const shown = state.mapM?.();
      for (const f of state.folksApi?.()?.folks() ?? []) {
        // A Folk's place with no map is on the world map: no badge for it while the Abyss is drawn.
        if (f.place === null || f.travel !== 'idle' || state.mOf?.(f.place) !== shown) continue;
        const key = `${f.place.q},${f.place.r}`;
        counts.set(key, { q: f.place.q, r: f.place.r, n: (counts.get(key)?.n ?? 0) + 1, stop: counts.get(key)?.stop ?? state.haul?.markAt?.(f.place.q, f.place.r, state.mOf?.(f.place)) });
      }
      if (counts.size === 0) return;
      const points = cartographyMap.hexPolygon?.points;
      if (points === undefined || points.length === 0) return;
      const xs = points.filter((_, i) => i % 2 === 0);
      const ys = points.filter((_, i) => i % 2 === 1);
      const mid = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
      const wide = Math.max(...xs) - Math.min(...xs);
      const tall = Math.max(...ys) - Math.min(...ys);
      const radius = Math.min(Math.max(FOLK_RADIUS_PX / (vp.scaled || 1), tall * FOLK_SHARE), tall * FOLK_MAX_SHARE);
      const k = radius / FOLK_RADIUS_PX;
      const dots = new PIXI.Graphics();
      folkLayer.addChild(dots);
      for (const { q, r, n, stop } of counts.values()) {
        const hex = map.getHex(new HexCoords(q, r));
        if (hex === undefined) continue;
        const o = map.getHexOrigin(hex);
        const cx = o.x + mid.x + wide * 0.22;
        const cy = o.y + mid.y + tall * 0.22;
        // A room that stopped (the haul: full or out of inputs) rings its badge amber.
        dots.lineStyle({ width: 2.5 * k, color: stop === undefined ? FOLK_EDGE : FOLK_STOP_EDGE, alpha: 1, alignment: 1 });
        dots.beginFill(FOLK_FILL, 1);
        dots.drawCircle(cx, cy, FOLK_RADIUS_PX * k);
        folkSpots.push({ x: cx, y: cy, r: FOLK_RADIUS_PX * k, q, hr: r });
        dots.endFill();
        // The count is drawn at (at least) its screen size and scaled down, so it stays sharp at any zoom.
        const sharp = Math.max(2, Math.ceil((vp.scaled || 1) * k * 2));
        const text = new PIXI.Sprite(folkTexture(n, sharp));
        text.anchor.set(0.5, 0.5);
        text.scale.set(k / sharp);
        text.position.set(cx, cy);
        folkLayer.addChild(text);
      }
    } catch (e) { log('folk badges failed', e); }
  }
  const folksChanged = () => { folkStamp += 1; };

  // Who is on a badge (the user, 20 Oct 2026: "can we show on hover who's there?"). The badges take no pointer events,
  // so a click on one still reaches the hex under it; the map's canvas is watched instead, and a pointer over a badge
  // (a little past its ring) shows a tooltip naming each Folk there, its rank and what it does. On a touch screen a
  // tap on a badge shows it for a few seconds (the tap still selects the hex, as before).
  let hoverCanvas;
  let tipKey;
  let tipTimer;
  const TIP_SLACK = 1.4;
  const TOUCH_TIP_MS = 3500;
  function hideFolkTip() {
    if (tipKey === undefined) return;
    tipKey = undefined;
    clearTimeout(tipTimer);
    state.tips?.hideAt?.();
  }
  const canvasOf = () => { const app = cartographyMap.app; return app?.view ?? app?.canvas; };
  /** The badge under a client point, or undefined. */
  const folkSpotAt = (clientX, clientY) => {
    const vp = cartographyMap.viewport;
    const canvas = canvasOf();
    const screen = cartographyMap.app?.renderer?.screen;
    if (vp === undefined || canvas == null || screen === undefined || folkSpots.length === 0) return undefined;
    const b = canvas.getBoundingClientRect();
    if (b.width === 0 || b.height === 0) return undefined;
    const w = vp.toWorld((clientX - b.left) * (screen.width / b.width), (clientY - b.top) * (screen.height / b.height));
    return folkSpots.find((s) => Math.hypot(w.x - s.x, w.y - s.y) <= s.r * TIP_SLACK);
  };
  /** Shows the tooltip over a badge, its arrow at the top of the ring. */
  const showFolkTip = (spot) => {
    if (spot === undefined) { hideFolkTip(); return; }
    const key = `${spot.q},${spot.hr}`;
    if (key === tipKey) return;
    const shown = state.mapM?.();
    const folks = (state.folksApi?.()?.folks() ?? []).filter((f) => f.travel === 'idle' && f.place !== null && f.place.q === spot.q && f.place.r === spot.hr && state.mOf?.(f.place) === shown);
    if (folks.length === 0) { hideFolkTip(); return; }
    const vp = cartographyMap.viewport;
    const canvas = canvasOf();
    const screen = cartographyMap.app?.renderer?.screen;
    if (vp === undefined || canvas == null || screen === undefined) return;
    const b = canvas.getBoundingClientRect();
    const top = vp.toScreen(spot.x, spot.y - spot.r);
    const lines = folks.map((f) => ({
      text: templateLangString('MOD_VOY_MAP_FOLK_TIP', { name: f.name, rank: state.rankName?.(f.tier) ?? f.tier, what: [state.folkDoing?.(f) ?? '', state.haul?.folkWord?.(f) ?? ''].filter((x) => x !== '').join(' ·\u00a0') }),
      media: f.portrait,
    }));
    tipKey = key;
    state.tips?.showAt?.(b.left + top.x * (b.width / screen.width), b.top + top.y * (b.height / screen.height), lines);
  };
  function bindFolkHover() {
    const canvas = canvasOf();
    if (!(canvas instanceof HTMLElement) || hoverCanvas === canvas) return;
    hoverCanvas = canvas;
    let press;
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      if (e.buttons !== 0) { hideFolkTip(); return; }
      try { showFolkTip(folkSpotAt(e.clientX, e.clientY)); } catch (err) { log('folk tooltip failed', err); }
    });
    canvas.addEventListener('pointerleave', () => hideFolkTip());
    canvas.addEventListener('wheel', () => hideFolkTip(), { passive: true });
    canvas.addEventListener('pointerdown', (e) => {
      hideFolkTip();
      press = e.pointerType === 'mouse' ? undefined : { x: e.clientX, y: e.clientY };
    });
    canvas.addEventListener('pointerup', (e) => {
      if (press === undefined || Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10) { press = undefined; return; }
      press = undefined;
      try {
        const spot = folkSpotAt(e.clientX, e.clientY);
        showFolkTip(spot);
        if (spot !== undefined) { clearTimeout(tipTimer); tipTimer = setTimeout(hideFolkTip, TOUCH_TIP_MS); }
      } catch (err) { log('folk tooltip failed', err); }
    });
  }

  /**
   * Redraws every hex background on the currently drawn map (after a settings change), and the marks. Every listener
   * call reaches it (a move, a survey, the stores), so the hexes are redrawn only when what colours them moved
   * (build .401): the overlay setting, the terrain's layer or additions, the mode. The charts queue their own hexes.
   */
  let drawnFor;
  const refresh = () => {
    try {
      const map = game.cartography?.activeMap;
      if (map === undefined || typeof cartographyMap === 'undefined' || cartographyMap.lastDrawnMap !== map) return;
      const key = `${map.id}|${state.settings.overlay()}|${state.terrain?.version}|${state.mode}`;
      if (key !== drawnFor) { drawnFor = key; cartographyMap.updateAllHexBackgrounds(map); }
    } catch (e) { log('overlay refresh failed', e); }
    drawMarks();
    drawStorms();
    drawFolks();
  };
  state.listeners.push(refresh);
  return { refresh, drawStorms, drawFolks, folksChanged };
}
