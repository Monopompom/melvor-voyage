// Folks hold what they make, in the game (the haul, Worker Folks API 10). Worker Folks keeps each Folk's room: its haul
// (output), its stock (inputs) and its purse. Voyage answers one question for it, "does this Folk use the bank here?"
// (a bank place within a hex: a city, capital, port or market), and does the rest from where you stand: it collects every
// Folk within a hex as you arrive or as their rooms fill, empties a room when its Folk comes aboard or reaches a bank
// place, lets you restock from the Here panel, and marks a room that stopped on the map. Without Worker Folks 10 or with
// the setting off, every Folk works from the bank as before. The rules are pure (src/haul-model.mjs).

const SWAL_CLASS = { popup: 'voyage-ui' };

export function install(ctx, { state, H, rules, terrainMod, shortNumber, decimal, log }) {
  const t = (key, vars) => (vars === undefined ? getLangString(key) : templateLangString(key, vars));
  const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  /** Worker Folks' API with the room's hooks, once Voyage's guards are on; undefined otherwise. */
  const api = () => {
    const a = state.folksGuarded ? state.folksApi?.() : undefined;
    return a !== undefined && a.version >= H.HAUL_API && typeof a.registerBankAccess === 'function' && typeof a.room === 'function' ? a : undefined;
  };
  /** The haul applies: the API is there, the rules are on and the setting too. */
  const on = () => api() !== undefined && state.active?.() === true && state.settings.haul?.() !== false;
  // By map: a Folk's place and a tent keep theirs (none is the world map); one on the other map is never within a hex.
  const distance = (a, b) => terrainMod.mapDist(a, b);
  const recordAt = (p) => state.recordAt(p);
  /** The records around one, on its own map (a Folk's hex is read on its map, whichever is shown). */
  const neighboursOf = (rec) => (state.terrain === undefined ? [] : (state.terrain.for?.(rec.m) ?? state.terrain).neighbours(rec.q, rec.r));
  const accessOf = (folk) => H.accessFor(folk, { on: on(), recordAt, neighboursOf, isTradePlace: rules.isTradePlace });
  const roomOf = (id) => { try { return api()?.room(id); } catch (e) { log('room read failed', e); return undefined; } };
  const offlineNow = () => { try { return game._isInOnlineLoop === false; } catch { return false; } };

  // ---- what came in: one notice online, one Welcome Back line offline ----------------------------------------------
  const itemName = (id) => { try { return game.items.getObjectByID(id)?.name ?? id; } catch { return id; } };
  const currencyText = (id, amount) => {
    try {
      const c = game.currencies.getObjectByID(id);
      if (c === game.gp) return t('MOD_VOY_HAUL_GP', { gp: shortNumber(amount) });
      return `${shortNumber(amount)} ${c?.name ?? id}`;
    } catch { return `${shortNumber(amount)}`; }
  };
  const SHOWN = 4;
  const listText = (m) => {
    const parts = [...m.purse.map((p) => currencyText(p.currencyId, p.amount)), ...m.items.map((s) => `${shortNumber(s.qty)} ${itemName(s.itemId)}`)];
    if (parts.length <= SHOWN) return parts.join(getLangString('MOD_VOY_GATE_LIST_SEP'));
    return t('MOD_VOY_HAUL_AND_MORE', { list: parts.slice(0, SHOWN).join(getLangString('MOD_VOY_GATE_LIST_SEP')), more: `${parts.length - SHOWN}` });
  };
  const leftText = (m) => m.left.map((s) => `${shortNumber(s.qty)} ${itemName(s.itemId)}`).join(getLangString('MOD_VOY_GATE_LIST_SEP'));
  // On the Welcome Back the list reads as the game's own lines (the user, 6 Nov 2026): the amount (green for what came
  // in), the item's icon, its name, never split across lines; the comma rides with the one before it.
  const mediaOf = (id) => { try { return game.items.getObjectByID(id)?.media; } catch { return undefined; } };
  const piece = ([n, media, name], cls, comma) => `<span class="voyage-keep voyage-haul-piece"><span class="${cls}">${esc(shortNumber(n))}</span> `
    + `${media ? `<img class="skill-icon-xs" src="${esc(media)}" alt=""> ` : ''}${esc(name)}${comma ? ',' : ''}</span>`;
  const currencyPiece = (id, amount) => { try { const c = game.currencies.getObjectByID(id); return [amount, c?.media, c?.name ?? id]; } catch { return [amount, undefined, id]; } };
  const LIST_MARK = '@@voyage-list@@'; // stands in for the list in a translated line until the HTML goes in
  /** `text` escaped, each marker in `map` replaced by its HTML. */
  const fillHtml = (text, map) => Object.entries(map).reduce((h, [k, v]) => h.replace(k, () => v), esc(text));
  const listHtml = (purse, items, cls) => {
    const parts = [...purse.map((x) => currencyPiece(x.currencyId, x.amount)), ...items.map((x) => [x.qty, mediaOf(x.itemId), itemName(x.itemId)])];
    const shown = parts.slice(0, SHOWN);
    const html = shown.map((x, i) => piece(x, cls, i < shown.length - 1)).join(' ');
    if (parts.length <= SHOWN) return html;
    return fillHtml(t('MOD_VOY_HAUL_AND_MORE', { list: LIST_MARK, more: `${parts.length - SHOWN}` }), { [LIST_MARK]: html });
  };
  // The lines for some collections (or emptyings): what came in, then what the bank refused. `whoKey` holds the
  // language keys for one Folk and for several, and `names`, the Folks' names (one name: that Folk is named).
  // Each line has its text (notices) and its HTML (the Welcome Back). `whoKey.left` names the line for what the bank
  // refused (a dropped depot keeps it, not a Folk).
  const linesFor = (m, whoKey) => {
    const names = [...new Set(whoKey.names ?? [])];
    const leftKey = whoKey.left ?? 'MOD_VOY_HAUL_LEFT';
    const head = names.length === 1 ? t(whoKey.one, { name: names[0] }) : t(whoKey.many, { count: `${Math.max(1, names.length || m.folks)}` });
    const lines = [];
    if (m.items.length > 0 || m.purse.length > 0) {
      lines.push({ text: t('MOD_VOY_HAUL_IN', { who: head, list: listText(m) }), warn: false,
        html: () => fillHtml(t('MOD_VOY_HAUL_IN', { who: head, list: LIST_MARK }), { [LIST_MARK]: listHtml(m.purse, m.items, 'text-success') }) });
    }
    if (m.left.length > 0) {
      lines.push({ text: t(leftKey, { list: leftText(m) }), warn: true,
        html: () => fillHtml(t(leftKey, { list: LIST_MARK }), { [LIST_MARK]: listHtml([], m.left, '') }) });
    }
    return lines;
  };
  // Offline, every collection waits for the Welcome Back, where each kind (collected, emptied) is one summary.
  const away = new Map(); // whoKey.one -> { whoKey, results, names }
  // Standing by a working Folk collects each new stack as it comes: those collections are quiet (a notice every few
  // seconds would bury the others), and what the bank refused is said at most once a minute.
  let leftSaidAt = -Infinity;
  const tell = (results, whoKey, { quiet = false } = {}) => {
    const m = H.mergeCollected(results);
    const key = whoKey.key ?? whoKey.one;
    // Offline, a room emptied at last also takes back what it was said to hold.
    if (H.emptySummary(m) && !(offlineNow() && away.has(key))) return;
    if (offlineNow()) {
      const e = away.get(key) ?? { whoKey, results: [], names: [] };
      e.results.push(...results);
      e.names.push(...(whoKey.names ?? []));
      away.set(key, e);
      return;
    }
    if (quiet) {
      if (m.left.length === 0 || Date.now() - leftSaidAt < 60000) return;
      leftSaidAt = Date.now();
      try { game.notifications.createErrorNotification('voyage:haul-left', t('MOD_VOY_HAUL_LEFT', { list: leftText(m) })); } catch {}
      return;
    }
    const lines = linesFor(m, whoKey);
    log(lines.map((l) => l.text).join(' '));
    try {
      for (const { text, warn } of lines) {
        if (!warn) game.notifications.createInfoNotification('voyage:haul', text, ctx.getResourceUrl('assets/icon.svg'));
        else game.notifications.createErrorNotification('voyage:haul-left', text);
      }
    } catch {}
  };
  (state.awayTellers ??= []).push(() => {
    const kinds = [...away.values()];
    away.clear();
    return kinds.flatMap(({ whoKey, results, names }) => linesFor(H.mergeCollected(results), { ...whoKey, names })
      .map(({ html, warn }) => `<img class="skill-icon-xs mr-1" src="${esc(ctx.getResourceUrl('assets/icon.svg'))}" alt=""><span class="${warn ? 'text-warning' : ''}">${html()}</span>`));
  });

  // ---- collecting where you stand ------------------------------------------------------------------------------------
  let collecting = false;
  // A supplier on a carried line keeps its room for the courier, or the line's goods would go to the bank. With its
  // courier off the job nobody fetches them: you do.
  const onCarriedLine = (f) => f?.supplies != null && state.couriers?.fetches?.(f.id, f.supplies) === true;
  /** Collects every Folk within a hex of you that holds something. */
  const collectHere = ({ quiet = false } = {}) => {
    const a = api();
    if (a === undefined || !on() || collecting) return;
    const pos = state.position();
    const folks = H.collectFrom(a.folks(), pos, { distance, rooms: roomOf, keep: onCarriedLine });
    const depots = depotsNear(pos).filter((d) => H.hasHaul(d.view));
    if (folks.length === 0 && depots.length === 0) return;
    collecting = true;
    try {
      const results = [];
      for (const f of folks) { try { results.push({ ...a.collect(f.id), who: f.id }); } catch (e) { log(`collect ${f.name} failed`, e); } }
      for (const d of depots) { try { results.push({ ...a.collectDepot(d.key), who: `tent ${d.key}` }); } catch (e) { log(`collect depot ${d.key} failed`, e); } }
      // The tent depot is named beside the Folks ("Collected from Rolf and the tent depot"), never counted as a Folk.
      const who = depots.length === 0 ? { one: 'MOD_VOY_HAUL_FROM_ONE', many: 'MOD_VOY_HAUL_FROM_MANY', names: folks.map((f) => f.name) }
        : folks.length === 0 ? { one: 'MOD_VOY_HAUL_FROM_ONE', many: 'MOD_VOY_HAUL_FROM_ONE', names: [t('MOD_VOY_DEPOT_NAME')] }
        : { one: 'MOD_VOY_DEPOT_FROM_ONE', many: 'MOD_VOY_DEPOT_FROM_MANY', names: folks.map((f) => f.name) };
      tell(results, who, { quiet });
    } finally { collecting = false; }
  };
  // A room that changes while you stand by it is collected once the event is done (never inside Worker Folks' check).
  let soon = false;
  const collectSoon = (quiet = false) => {
    if (soon) return;
    soon = true;
    queueMicrotask(() => { soon = false; try { collectHere({ quiet }); } catch (e) { log('haul collect failed', e); } });
  };
  const nearYou = (folk) => { const pos = state.position(); return pos !== undefined && folk?.place != null && folk.travel === 'idle' && distance(pos, folk.place) <= H.REACH; };

  // ---- a Folk's room through its moves -------------------------------------------------------------------------------
  const seen = new Map(); // folk id -> { travel, access }
  const remember = (folk) => { if (folk?.id !== undefined) seen.set(folk.id, { travel: folk.travel, access: accessOf(folk) }); };
  const moved = (folk) => {
    const a = api();
    if (a === undefined || folk?.id === undefined) return;
    const before = seen.get(folk.id);
    const after = { travel: folk.travel, access: accessOf(folk) };
    seen.set(folk.id, after);
    if (H.lifeStep(before, after, { line: onCarriedLine(folk) }) !== 'empty') return;
    try { tell([a.emptyToBank(folk.id)], { one: 'MOD_VOY_HAUL_EMPTIED_ONE', many: 'MOD_VOY_HAUL_EMPTIED_MANY', names: [folk.name] }); } catch (e) { log(`empty ${folk.name} failed`, e); }
  };

  // ---- the setting, the rules and the marks -------------------------------------------------------------------------
  let wasOn;
  let marks = '';
  /** The map marks a room that stopped full or dry; redrawn only when one changes. */
  const markOf = (id) => H.roomMark(roomOf(id));
  const refreshMarks = () => {
    const a = api();
    const now = a === undefined || !on() ? '' : a.folks().map((f) => `${f.id}:${markOf(f.id) ?? ''}`).join('|');
    if (now === marks) return;
    marks = now;
    state.overlay?.folksChanged?.();
    try { state.herePanel?.render?.(); } catch {}
  };
  const settingsChanged = () => {
    const a = api();
    if (a === undefined) return;
    // Voyage is still loading: the rules only read as off. Nothing was turned off, so no room is emptied and no courier
    // leaves its job; the load's own steps below set things up once the save is checked.
    if (state.mode === 'dormant') return;
    // The depots first, every time: on a load this is where the rules first apply (the table checked), before offline
    // progress; registering again is a no-op.
    try { syncDepots(); } catch (e) { log('depots sync failed', e); }
    const now = on();
    if (now === wasOn) return;
    wasOn = now;
    try { a.refreshBankAccess?.(); } catch (e) { log('bank access refresh failed', e); }
    for (const f of a.folks()) remember(f);
    if (!now) {
      // Off: every room's haul to the bank at once (what finds no slot stays held, as the buffer has it). Couriers leave
      // their job first, or the inputs they carry would stay on them.
      try {
        state.couriers?.standDown?.();
        const all = a.emptyToBank() ?? [];
        // Named by the Folks that gave something, so one Folk reads as its name, never "1 Folks".
        const names = all.filter((r) => !H.emptySummary(H.mergeCollected([r]))).map((r) => a.folkById?.(r.id)?.name).filter((n) => typeof n === 'string');
        tell(all, { one: 'MOD_VOY_HAUL_EMPTIED_ONE', many: 'MOD_VOY_HAUL_EMPTIED_MANY', names });
      } catch (e) { log('empty all failed', e); }
    } else collectSoon();
    refreshMarks();
  };

  // Installed after gate.mjs, so this runs after its guards are registered on mods loaded and Voyage's Folks are on.
  ctx.onModsLoaded(() => {
    const a = api();
    if (a === undefined) { log('haul: Worker Folks API older than 10 or not loaded: Folks work from the bank'); return; }
    // Its switch in Mod Settings, Rules: only with a Worker Folks that has the haul.
    try { state.addHaulSetting?.(); } catch (e) { console.error('[Voyage] the haul setting was not added', e); }
    try {
      a.registerBankAccess((folk) => { try { return hookAnswer(folk); } catch (e) { console.error('[Voyage] bank access failed open', e); return 'bank'; } });
      a.on('folkMoved', ({ folk }) => moved(folk));
      a.on('folkHired', ({ folk }) => remember(folk));
      // A Folk with you picked for a skill on the hex its place already was: no folkMoved comes, so its access is asked again here.
      a.on('folkAssigned', ({ folk, skillId }) => {
        remember(folk);
        if (skillId === null || skillId === undefined || folk?.id === undefined) return;
        try { a.refreshBankAccess?.(folk.id); } catch (e) { log('bank access refresh failed', e); }
      });
      for (const name of ['roomFull', 'roomDry']) a.on(name, ({ folk }) => { refreshMarks(); if (nearYou(folk)) { collectSoon(true); redrawModalSoon(); } });
      a.on('roomChanged', ({ folk }) => { refreshMarks(); if (nearYou(folk)) { if (H.hasHaul(roomOf(folk.id))) collectSoon(true); redrawModalSoon(); } });
      if (typeof a.registerDepot === 'function') {
        for (const name of ['depotChanged', 'depotFull']) {
          a.on(name, ({ depotId }) => {
            if (!depotIds.has(depotId)) return;
            const pos = state.position();
            const tent = tentsUp().find((x) => x.key === depotId);
            if (pos === undefined || tent === undefined || distance(pos, tent) > H.REACH) return;
            if (H.hasHaul(depotView(depotId))) collectSoon(true);
            panelSoon();
          });
        }
      }
      state.listeners.push(settingsChanged);
      log(`haul: bank access registered (Worker Folks API ${a.version})`);
    } catch (e) { console.error('[Voyage] the haul failed to hook Worker Folks; Folks work from the bank', e); }
  });
  // Every standing tent's depot is registered again on each load (Worker Folks empties one not registered to the bank
  // once the game is up): here the list starts afresh; loaded() below registers them once the table is checked.
  ctx.onCharacterLoaded(() => { depotIds.clear(); try { syncDepots(); } catch (e) { log('depots failed to register', e); } });
  /**
   * Voyage's own load is done (the table checked, the mode set), still before offline progress: the depots registered
   * and every Folk's answer asked again, now. Worker Folks keeps the first answer per Folk until a refresh, and the
   * hook says 'bank' while Voyage is still loading; the load's settings change waits while the game counts as
   * offline, so without this the first catch-up after a reload ran on those answers (a supplier's goods went to the
   * bank, not its receiver's stock).
   */
  const loaded = () => {
    const a = api();
    if (a === undefined) return;
    try { syncDepots(); } catch (e) { log('depots failed to register', e); }
    try { a.refreshBankAccess?.(); } catch (e) { log('bank access refresh failed', e); }
    // Which lines are carried is settled here too, or the first catch-up would hand far goods straight to the receiver.
    try { a.refreshLinks?.(); } catch (e) { log('supply line refresh failed', e); }
  };
  ctx.onCharacterLoaded(() => setTimeout(() => {
    const a = api();
    if (a === undefined) return;
    wasOn = on();
    for (const f of a.folks()) remember(f);
    try { syncDepots(); } catch (e) { log('depots sync failed', e); }
    try { a.refreshBankAccess?.(); } catch {}
    refreshMarks();
    collectSoon();
  }, 0));

  // ---- the Here panel: a row for each Folk within a hex that works from its room -------------------------------------
  const hours = (ms) => decimal((Number(ms) || 0) / 3_600_000, 1);
  const stateWord = { full: 'MOD_VOY_HAUL_STATE_FULL', dry: 'MOD_VOY_HAUL_STATE_DRY' };
  /** The Folks within a hex that work from their room, nearest first, each with its room and whether it can be restocked. */
  const nearRooms = () => {
    const a = api();
    const pos = state.position();
    if (a === undefined || !on() || pos === undefined) return [];
    const rows = [];
    const folks = a.folks().filter((f) => nearYou(f)).sort((x, y) => distance(pos, x.place) - distance(pos, y.place) || x.slot - y.slot);
    for (const f of folks) {
      const room = roomOf(f.id);
      if (room === undefined || room.access !== 'room') continue;
      let plan;
      try { plan = a.restockPlan(f.id); } catch {}
      rows.push({ f, room, word: stateWord[room.state], canRestock: plan !== undefined && (plan.items ?? []).some((s) => s.qty > 0) });
    }
    return rows;
  };
  // One grid for every Folk's row, so the bars, the hours, the stop word and Restock line up in columns whatever the
  // name: the name takes what is left and runs when it is longer (as the harbour row's errand), Restock keeps the
  // right column like every row button and drops under its row when theirs do. A column no row uses is left out.
  // The hours line up too (the user, 6 Nov 2026): each number sits in a box as wide as the widest of its column,
  // right-aligned in even-width digits, so "0 h of 2 h" and "0 h of 12 h" fill the same space. `extra` is a last row
  // (the popup's Restock all), its button in the Restock column, so both buttons are one width.
  // The popup's title says these are hauls, so its rows carry the name alone (`bare`).
  const rowsHtml = (rows, extra = '', bare = false) => {
    const anyWord = rows.some((r) => r.word !== undefined);
    const anyBtn = rows.some((r) => r.canRestock || r.depot !== undefined) || extra !== '';
    const usedW = Math.max(1, ...rows.map((r) => hours(r.room.usedMs).length));
    const sizeW = Math.max(1, ...rows.map((r) => hours(r.room.sizeMs).length));
    const num = (text, w) => `<span class="voyage-haul-num" style="min-width:${w}ch">${esc(text)}</span>`;
    let html = '';
    for (const { f, room, word, canRestock, depot } of rows) {
      const fill = t('MOD_VOY_HAUL_FILL', { used: hours(room.usedMs), size: hours(room.sizeMs) });
      const fillCell = esc(t('MOD_VOY_HAUL_FILL', { used: '\u0001', size: '\u0002' })).replace('\u0001', num(hours(room.usedMs), usedW)).replace('\u0002', num(hours(room.sizeMs), sizeW));
      const pct = Math.round(H.fillShare(room) * 100);
      const label = depot !== undefined ? t('MOD_VOY_DEPOT_LABEL') : bare ? f.name : t('MOD_VOY_HAUL_LABEL', { name: f.name });
      const tip = depot !== undefined ? aboutDepot(depot) : aboutFolk(f);
      html += `<div class="voyage-here-ship voyage-haul-row${depot !== undefined ? ' voyage-depot-row' : ''}">`
        + `<span class="voyage-run" title="${esc(tip)}"><span class="voyage-run-text voyage-here-label">${esc(label)}</span></span>`
        + `<span class="voyage-haul-bar" role="img" aria-label="${esc(fill)}"><span class="voyage-haul-bar-in${word ? ' voyage-haul-bar-stop' : ''}" style="width:${pct}%"></span></span>`
        + `<small class="text-muted voyage-haul-fill" aria-label="${esc(fill)}">${fillCell}</small>`
        + (anyWord ? `<small class="text-warning voyage-haul-word">${word ? esc(t(word)) : ''}</small>` : '')
        + (canRestock ? `<button type="button" class="btn btn-sm btn-success voyage-row-btn voyage-haul-btn" data-haul-act="restock" data-haul-folk="${esc(f.id)}">${esc(t('MOD_VOY_HAUL_RESTOCK'))}</button>` : '')
        + (depot !== undefined && depot.members > 0 ? `<button type="button" class="btn btn-sm btn-success voyage-row-btn voyage-haul-btn" data-haul-act="depot" data-haul-depot="${esc(depot.key)}">${esc(t('MOD_VOY_HAUL_RESTOCK_ALL'))}</button>` : '')
        + '</div>';
    }
    return `<div class="voyage-haul-rows${anyWord ? ' voyage-haul-w' : ''}${anyBtn ? ' voyage-haul-b' : ''}">${html}${extra}</div>`;
  };
  /** A haul row's tooltip: the Folk's name, rank and work, as the Folks here row had them ("Ada (Journeyman, Fishing)"). */
  const aboutFolk = (f) => {
    try { return t('MOD_VOY_PAREN', { name: f.name, detail: t('MOD_VOY_PANEL_FOLK_WHAT', { tier: state.rankName(f.tier), what: state.folkDoing(f) }) }); } catch { return f.name; }
  };
  /** Up to this many Folks get their rows in the panel; more, and one row says how many and opens them all. */
  const PANEL_ROWS = 3;
  const panelHtml = () => {
    const rows = nearRooms();
    const depots = depotRows();
    if (rows.length === 0 && depots.length === 0) return '';
    if (rows.length <= PANEL_ROWS) return rowsHtml([...depots, ...rows]);
    const stopped = rows.filter((r) => r.word !== undefined).length;
    return (depots.length > 0 ? rowsHtml(depots) : '') + `<div class="voyage-here-ship voyage-haul-sum"><span><span class="voyage-here-label">${esc(t('MOD_VOY_HAUL_SUM_LABEL'))}</span> `
      + `${esc(t('MOD_VOY_HAUL_SUM', { count: `${rows.length}` }))}${stopped > 0 ? `, <span class="text-warning">${esc(t('MOD_VOY_HAUL_SUM_STOPPED', { count: `${stopped}` }))}</span>` : ''}</span>`
      + `<button type="button" class="btn btn-sm btn-outline-info voyage-row-btn voyage-haul-btn" data-haul-act="open">${esc(t('MOD_VOY_HAUL_SHOW'))}</button></div>`;
  };

  // ---- every Folk's room in a popup, once the panel would hold too many rows -----------------------------------------
  let modalBox; // the popup's content while it is open
  // The stopped first, then as the panel has them.
  const modalRows = () => { const rows = nearRooms(); return [...rows.filter((r) => r.word !== undefined), ...rows.filter((r) => r.word === undefined)]; };
  const modalHtml = (rows) => {
    if (rows.length === 0) return `<div class="text-center text-muted">${esc(t('MOD_VOY_HAUL_NONE'))}</div>`;
    const all = rows.some((r) => r.canRestock)
      ? `<div class="voyage-here-ship voyage-haul-row voyage-haul-all"><button type="button" class="btn btn-sm btn-success voyage-row-btn" data-haul-act="all">${esc(t('MOD_VOY_HAUL_RESTOCK_ALL'))}</button></div>`
      : '';
    return rowsHtml(rows, all, true);
  };
  const redrawModal = () => {
    if (modalBox === undefined || !modalBox.isConnected) { modalBox = undefined; return; }
    try { modalBox.innerHTML = modalHtml(modalRows()); state.herePanel?.runLines?.(modalBox); } catch (e) { log('hauls popup redraw failed', e); }
  };
  let modalSoon = false;
  const redrawModalSoon = () => { if (modalBox === undefined || modalSoon) return; modalSoon = true; queueMicrotask(() => { modalSoon = false; redrawModal(); }); };
  const openModal = () => {
    const swalClass = typeof createSwalCustomClass === 'function' ? createSwalCustomClass(SWAL_CLASS) : SWAL_CLASS;
    SwalLocale.fire({
      didRender: state.popupDidRender,
      customClass: swalClass,
      title: t('MOD_VOY_HAUL_TITLE'),
      html: `<div class="voyage-haul-modal">${modalHtml(modalRows())}</div>`,
      showConfirmButton: false,
      showCloseButton: true,
      closeButtonAriaLabel: t('MOD_VOY_HAUL_CLOSE'),
      didOpen: (el) => {
        modalBox = el.querySelector('.voyage-haul-modal') ?? undefined;
        if (modalBox === undefined) return;
        state.herePanel?.runLines?.(modalBox);
        modalBox.addEventListener('click', (e) => {
          const b = e.target instanceof Element ? e.target.closest('[data-haul-act]') : null;
          if (b === null) return;
          e.preventDefault();
          if (b.dataset.haulAct === 'all') restockAll(); else if (b.dataset.haulFolk) restock(b.dataset.haulFolk);
          afterAct();
        });
      },
      didClose: () => { modalBox = undefined; },
    });
  };
  const restock = (id) => {
    const a = api();
    const f = a?.folkById(id);
    if (a === undefined || f === undefined) return;
    let r;
    try { r = a.restock(id); } catch (e) { log('restock failed', e); return; }
    const notify = (text, ok) => { try { if (ok) game.notifications.createInfoNotification('voyage:haul', text, ctx.getResourceUrl('assets/icon.svg')); else game.notifications.createErrorNotification('voyage:haul', text); } catch {} };
    if (r?.ok) notify(t('MOD_VOY_HAUL_RESTOCKED', { name: f.name, actions: shortNumber(r.actions ?? 0) }), true);
    else notify(t(RESTOCK_WHY[r?.why] ?? RESTOCK_WHY.noInputs, { name: f.name }), false);
  };
  /** Worker Folks' reasons a restock is refused, in words. */
  const RESTOCK_WHY = { noSkill: 'MOD_VOY_HAUL_RESTOCK_WHY_NOSKILL', noInputs: 'MOD_VOY_HAUL_RESTOCK_WHY_NOINPUTS', noRoom: 'MOD_VOY_HAUL_RESTOCK_WHY_NOROOM', noBank: 'MOD_VOY_HAUL_RESTOCK_WHY_NOBANK', noStock: 'MOD_VOY_HAUL_RESTOCK_WHY_NOBANK' };
  /** Restock every Folk within a hex that can be: one notice for those restocked, one for those refused. */
  const restockAll = () => {
    const a = api();
    if (a === undefined) return;
    let done = 0;
    const refused = [];
    for (const { f, canRestock } of nearRooms()) {
      if (!canRestock) continue;
      let r;
      try { r = a.restock(f.id); } catch (e) { log('restock failed', e); }
      if (r?.ok) done += 1; else refused.push(f.name);
    }
    try {
      if (done > 0) game.notifications.createInfoNotification('voyage:haul', t('MOD_VOY_HAUL_RESTOCKED_ALL', { count: `${done}` }), ctx.getResourceUrl('assets/icon.svg'));
      if (refused.length > 0) game.notifications.createErrorNotification('voyage:haul-left', t('MOD_VOY_HAUL_RESTOCK_REFUSED', { names: refused.join(getLangString('MOD_VOY_GATE_LIST_SEP')) }));
    } catch {}
  };
  const afterAct = () => {
    refreshMarks();
    try { state.herePanel?.render?.(); } catch {}
    redrawModal();
  };
  const click = (el) => {
    const id = el?.dataset?.haulFolk;
    if (el?.dataset?.haulAct === 'open') { openModal(); return; }
    if (el?.dataset?.haulAct === 'restock' && id) restock(id);
    if (el?.dataset?.haulAct === 'depot' && el.dataset.haulDepot) restockDepot(el.dataset.haulDepot);
    afterAct();
  };

  /** The map's badge: 'full' or 'dry' when a Folk on this hex has stopped, else undefined. */
  const markAt = (q, r, ...onMap) => {
    const a = api();
    if (a === undefined || !on()) return undefined;
    // The map the hex is on: the third argument ('abyss', or undefined for the world map), the shown one when not given.
    const map = onMap.length > 0 ? onMap[0] : state.mapM?.();
    for (const f of a.folks()) if (f.travel === 'idle' && f.place?.q === q && f.place?.r === r && state.mOf?.(f.place) === map) { const m = markOf(f.id); if (m !== undefined) return m; }
    return undefined;
  };
  /** A word for a Folk's tooltip: "Haul full", "Out of inputs" or ''. A Folk on the road has not stopped: none. */
  const folkWord = (f) => { const m = on() && f.travel !== 'walking' ? markOf(f.id) : undefined; return m === undefined ? '' : t(stateWord[m]); };

  // ---- tent depots (Worker Folks API v11, round 3) ------------------------------------------------------------------
  // A pitched tent keeps a depot of 48 h of work, shared by the Folks within a hex of it that work from their rooms:
  // their goods fill their own room first, then the depot; their inputs come from their stock, then the depot. Worker
  // Folks keeps the stacks; Voyage registers each standing tent (on load, when one goes up), drops it when struck or
  // when the haul goes off (its goods to the bank), names the depot in its bank-access answer, collects it when you
  // stand within a hex, and restocks it for all its Folks at once from the Here panel.
  const depotIds = new Map(); // tent key -> the name registered with it
  const depotApi = () => { const a = api(); return a !== undefined && typeof a.registerDepot === 'function' ? a : undefined; };
  const depotView = (id) => { try { return depotApi()?.depot(id); } catch (e) { log('depot read failed', e); return undefined; } };
  const tentsUp = () => { try { return state.outposts?.list?.() ?? []; } catch { return []; } };
  const depotTents = () => tentsUp().filter((x) => depotIds.has(x.key));
  /** Worker Folks' answer for a Folk: its access, with the depot of the nearest tent within a hex when it works from its room. */
  const hookAnswer = (folk) => {
    const access = accessOf(folk);
    // A Folk on the road only passes a tent: it shares no depot.
    if (access !== 'room' || depotIds.size === 0 || folk.travel !== 'idle') return access;
    return H.depotAccess(access, H.depotFor(folk.place, depotTents(), distance)?.key);
  };
  /** Registers the standing tents' depots and drops those gone; Worker Folks asks every Folk's access again after. */
  const syncDepots = () => {
    const a = depotApi();
    if (a === undefined) return;
    const tents = tentsUp();
    const { register, drop } = H.depotSync(tents, depotIds, on());
    // One registered that Worker Folks no longer holds (its crew load, right after ours, read the save's depots, where a
    // new one is not yet): registered again.
    if (on()) for (const tent of tents) if (depotIds.has(tent.key) && !register.includes(tent) && ['unregistered', undefined].includes(depotView(tent.key)?.state)) register.push(tent);
    for (const tent of register) {
      try { if (a.registerDepot(tent.key, { hours: H.DEPOT_HOURS, name: tent.name })) depotIds.set(tent.key, tent.name); } catch (e) { log(`depot ${tent.key} not registered`, e); }
    }
    for (const id of drop) {
      depotIds.delete(id);
      let r;
      try { r = a.dropDepot(id); } catch (e) { log(`depot ${id} not dropped`, e); }
      if (r != null) tell([r], { one: 'MOD_VOY_DEPOT_EMPTIED', many: 'MOD_VOY_DEPOT_EMPTIED', left: 'MOD_VOY_DEPOT_LEFT', names: [t('MOD_VOY_DEPOT_NAME')] });
    }
    if (register.length === 0 && drop.length === 0) return;
    log(`depots: ${[...depotIds.keys()].join(' ') || 'none'}`);
    try { a.refreshBankAccess?.(); } catch (e) { log('bank access refresh failed', e); }
    panelSoon();
  };
  /** The registered depots within a hex of `pos`, nearest first: [{ key, name, view }]. */
  const depotsNear = (pos) => {
    if (pos === undefined || depotApi() === undefined || !on()) return [];
    return depotTents().filter((x) => distance(pos, x) <= H.REACH).sort((x, y) => distance(pos, x) - distance(pos, y))
      .map((x) => ({ key: x.key, name: x.name, view: depotView(x.key) })).filter((d) => d.view !== undefined);
  };
  /** The Here panel's depot rows: one for each tent within a hex whose depot has Folks or holds something. */
  const depotRows = () => depotsNear(state.position())
    .filter((d) => d.view.members.length > 0 || d.view.usedMs > 0)
    .map((d) => ({ room: d.view, word: d.view.state === 'full' ? stateWord.full : undefined, depot: { key: d.key, name: d.name, members: d.view.members.length, ids: d.view.members } }));
  /** A depot row's tooltip: the tent, and the Folks that share it. */
  const aboutDepot = (d) => {
    const names = d.ids.map((id) => depotApi()?.folkById(id)?.name).filter((n) => typeof n === 'string');
    return names.length === 0 ? t('MOD_VOY_DEPOT_TIP_NONE', { name: d.name }) : t('MOD_VOY_DEPOT_TIP', { name: d.name, names: names.join(getLangString('MOD_VOY_GATE_LIST_SEP')) });
  };
  /** Worker Folks' reasons a depot restock is refused, in words. */
  const DEPOT_WHY = { unknown: 'MOD_VOY_DEPOT_WHY_UNKNOWN', noMembers: 'MOD_VOY_DEPOT_WHY_NOMEMBERS', noRoom: 'MOD_VOY_DEPOT_WHY_NOROOM', noBank: 'MOD_VOY_DEPOT_WHY_NOBANK' };
  const restockDepot = (id) => {
    const a = depotApi();
    if (a === undefined) return;
    let r;
    try { r = a.restockDepot(id); } catch (e) { log('depot restock failed', e); return; }
    try {
      if (r?.ok) {
        const names = (r.members ?? []).filter((m) => (m.actions ?? 0) > 0).map((m) => a.folkById(m.folkId)?.name).filter((n) => typeof n === 'string');
        game.notifications.createInfoNotification('voyage:haul', t('MOD_VOY_DEPOT_RESTOCKED', { names: names.join(getLangString('MOD_VOY_GATE_LIST_SEP')) }), ctx.getResourceUrl('assets/icon.svg'));
      } else game.notifications.createErrorNotification('voyage:haul', t(DEPOT_WHY[r?.why] ?? DEPOT_WHY.noBank));
    } catch {}
  };
  let panelLater = false;
  const panelSoon = () => { if (panelLater) return; panelLater = true; queueMicrotask(() => { panelLater = false; try { state.herePanel?.render?.(); } catch {} }); };

  // ---- supply lines (Worker Folks' links, API v11) -------------------------------------------------------------------
  // A line is direct under Voyage only while its two Folks stand within a hex of each other, or both within a hex of
  // the same tent (the user, 10 Nov 2026: "Refuse and cut", "a tent joins them"). Setting one also needs you within a
  // hex of the supplier: gate.mjs's staff guard, as for every order. A far line rides with a courier whose one route serves
  // both Folks, with Supply Contracts and Hiring 60. Rules on, haul or not.
  const linksApi = () => {
    const a = state.folksGuarded ? state.folksApi?.() : undefined;
    return a !== undefined && typeof a.setSupply === 'function' && typeof a.supplyLinks === 'function' ? a : undefined;
  };
  const linksOn = () => linksApi() !== undefined && state.active?.() === true;
  /** Where a Folk stands for a line: your hex when with you; null while walking (it has left); its place otherwise. */
  const standsAt = (f) => (f?.travel === 'with' ? state.position() : f?.travel === 'walking' ? null : f?.place);
  const linkClose = (s, r) => {
    if (s?.travel === 'walking' || r?.travel === 'walking') return false;
    return H.linkClose(standsAt(s), standsAt(r), tentsUp(), distance);
  };
  const folkOf = (a, id) => a.folks().find((f) => f.id === id);
  const carried = (s, r) => state.couriers?.carries?.(s.id, r.id) === true;
  /** For Worker Folks: a line far apart holds its goods for a courier and never hands them over the distance. */
  const linkReach = (supplier, receiver) => {
    const a = linksApi();
    if (a === undefined || !linksOn()) return 'direct';
    const s = folkOf(a, supplier?.id);
    const r = folkOf(a, receiver?.id);
    return s === undefined || r === undefined || linkClose(s, r) ? 'direct' : 'carried';
  };
  const linkRefusal = ({ action, folk, receiverId }) => {
    if (action !== 'link' || receiverId == null || folk === undefined || !linksOn()) return undefined;
    const r = folkOf(linksApi(), receiverId);
    if (r === undefined || linkClose(folk, r) || carried(folk, r)) return undefined;
    if (state.couriers?.servesBoth?.(folk.id, r.id) === true) {
      // On the Abyss a far line needs the Abyss's own contracts as well: that reason names them, with Into the Abyss only.
      const here = standsAt(folk);
      const abyss = state.abyss !== undefined && here != null && state.mOf?.(here) === 'abyss';
      return { reason: t(abyss ? 'MOD_VOY_FOLK_LINK_CONTRACTS_ABYSS' : 'MOD_VOY_FOLK_LINK_CONTRACTS', { name: folk.name, receiver: r.name }) };
    }
    return { reason: t('MOD_VOY_FOLK_LINK_APART', { name: folk.name, receiver: r.name }) };
  };
  /** Ends every line whose Folks no longer stand close: after a Folk moves, a tent is struck, the rules come on. */
  const checkLinks = () => {
    const a = linksApi();
    if (a === undefined || !linksOn()) return;
    let links;
    try { links = a.supplyLinks(); } catch (e) { log('supply links read failed', e); return; }
    for (const l of links) {
      const s = folkOf(a, l.supplierId);
      const r = folkOf(a, l.receiverId);
      if (s === undefined || r === undefined || linkClose(s, r) || carried(s, r)) continue;
      try {
        if (a.setSupply(s.id, null)) {
          notifyPlayer(game.skills.getObjectByID('worker_folks:Hiring') ?? game.attack, t('MOD_VOY_FOLK_LINK_CUT', { name: s.name, receiver: r.name }), 'info');
          log(`supply line ${s.name} → ${r.name} cut: too far apart`);
        }
      } catch (e) { log('supply line cut failed', e); }
    }
  };
  /** The lines a strike of tent `key` would end: those only that tent joins, as [{ supplier, receiver }] names. */
  const linksCutBy = (key) => {
    const a = linksApi();
    if (a === undefined || !linksOn()) return [];
    const others = tentsUp().filter((x) => x.key !== key);
    const cut = [];
    for (const l of a.supplyLinks()) {
      const s = folkOf(a, l.supplierId);
      const r = folkOf(a, l.receiverId);
      if (s === undefined || r === undefined || !linkClose(s, r)) continue;
      if (s.travel === 'walking' || r.travel === 'walking' || carried(s, r)) continue;
      if (!H.linkClose(standsAt(s), standsAt(r), others, distance)) cut.push({ supplier: s.name, receiver: r.name });
    }
    return cut;
  };
  ctx.onModsLoaded(() => {
    const a = linksApi();
    if (a === undefined) return;
    try {
      a.registerGuard('staff', (req) => { try { return linkRefusal(req ?? {}); } catch (e) { console.error('[Voyage] link guard failed open', e); return undefined; } });
      a.registerLinkReach?.((s, r) => { try { return linkReach(s, r); } catch (e) { console.error('[Voyage] link reach failed', e); return 'direct'; } });
      a.on('folkMoved', () => checkLinks());
      // Worker Folks keeps each line's answer: it is asked again when the rules turn on or off.
      let rulesWere = linksOn();
      state.listeners.push(() => {
        const rules = linksOn();
        if (rules !== rulesWere) { rulesWere = rules; a.refreshLinks?.(); }
        checkLinks();
      });
      log('haul: supply line guard registered');
    } catch (e) { console.error('[Voyage] the supply line rule failed to hook Worker Folks', e); }
  });
  ctx.onCharacterLoaded(() => setTimeout(() => checkLinks(), 0));

  // listed: the ids of the Folks the haul's rows show (the Folks here row leaves out those it would repeat).
  const listed = () => nearRooms().map((r) => r.f.id);
  /** A tent went up or came down: it may join two Folks, or part them. */
  const tentsChanged = () => { linksApi()?.refreshLinks?.(); checkLinks(); };
  /** What a courier's bank stop could not unload (no slot free), told as for goods you collect. */
  const tellLeft = (id, name, left) => tell([{ items: [], left, purse: [], who: id }], { key: 'courier', one: 'MOD_VOY_HAUL_FROM_ONE', many: 'MOD_VOY_HAUL_FROM_MANY', names: [name] }, { quiet: true });
  /** The same as one line, for the courier's card. */
  const leftLine = (left) => (left.length === 0 ? '' : t('MOD_VOY_HAUL_LEFT', { list: leftText(H.mergeCollected([{ left }])) }));
  const out = { tellLeft, leftLine, checkLinks, tentsChanged, linksCutBy, syncDepots, depotView, loaded, on, rows: PANEL_ROWS, afterMove: () => { collectHere(); redrawModalSoon(); }, panelHtml, click, markAt, folkWord, accessOf, listed };
  state.haul = out;
  return out;
}
