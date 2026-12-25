// Voyage backups on the page's foot (the user, 5 Nov 2026: "Export code only"): Back up shows a code to copy or
// download; Restore takes a pasted code or a file, shows what it holds and, once confirmed, writes it back, saves and
// reloads the game, as the game itself does after changing a save. These two run only when pressed; the automatic
// safety copies are src/safety.mjs, using `safety` below. The shape, the code and the restore's arithmetic are
// src/backup-model.mjs.

const SWAL_CLASS = { popup: 'voyage-ui', confirmButton: 'btn btn-success m-1', cancelButton: 'btn btn-outline-info m-1', validationMessage: 'text-warning' };
const SWAL_WARN = { ...SWAL_CLASS, confirmButton: 'btn btn-warning m-1' };

export function install(ctx, { state, model, B, shipModel, helpLayout, BUILD, settingsIO, log }) {
  const t = (key, vars) => (vars === undefined ? getLangString(key) : templateLangString(key, vars));
  const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const swalClass = (c) => (typeof createSwalCustomClass === 'function' ? createSwalCustomClass(c) : c);
  // These titles name the mod, so the skill's icon stays off them.
  const restoreTitle = () => `<span data-no-skill-names>${esc(t('MOD_VOY_RESTORE_TITLE'))}</span>`;
  const backupTitle = () => `<span data-no-skill-names>${esc(t('MOD_VOY_BACKUP_TITLE'))}</span>`;
  /** The recovery popups' titles: the mod's name, not the skill's, as in the two above. */
  const safetyTitle = (key) => `<span data-no-skill-names>${esc(t(key))}</span>`;
  const skill = () => state.voyageSkill?.();
  const STORAGE_KEYS = ['save'];
  /** Why a pasted code was refused (backup-model decode's reasons). */
  const WHY = {
    empty: 'MOD_VOY_RESTORE_WHY_EMPTY', notCode: 'MOD_VOY_RESTORE_WHY_NOTCODE', broken: 'MOD_VOY_RESTORE_WHY_BROKEN',
    checksum: 'MOD_VOY_RESTORE_WHY_CHECKSUM', format: 'MOD_VOY_RESTORE_WHY_FORMAT', newer: 'MOD_VOY_RESTORE_WHY_NEWER',
    record: 'MOD_VOY_RESTORE_WHY_RECORD', cantUnzip: 'MOD_VOY_RESTORE_WHY_CANTUNZIP', folks: 'MOD_VOY_RESTORE_WHY_FOLKS',
  };
  /** Why all of Worker Folks in a backup can't come back here (its restorePlan's reasons, and an older Worker Folks). */
  const WHOLE_WHY = { newer: 'MOD_VOY_RESTORE_WHOLE_WHY_NEWER', old: 'MOD_VOY_RESTORE_WHOLE_WHY_OLD', unavailable: 'MOD_VOY_RESTORE_WHOLE_WHY_UNAVAILABLE' };
  const dateLang = () => B.dateLocale(typeof setLang === 'string' ? setLang : 'en', globalThis.navigator?.language);
  const when = (at) => { try { return new Date(at).toLocaleString(dateLang(), { dateStyle: 'medium', timeStyle: 'short' }); } catch { return new Date(at).toISOString(); } };
  const level = (xp) => { try { return exp.xpToLevel(xp); } catch { return 1; } };
  /** The abyssal level of an abyssal XP, or undefined where the game can't say. */
  const abyssalLevel = (xp) => { try { const n = abyssalExp.xpToLevel(xp); return Number.isFinite(n) ? n : undefined; } catch { return undefined; } };
  const nameOf = (id, list) => { try { return list.getObjectByID(id)?.name ?? id; } catch { return id; } };
  /** A refusal or a failure: a sentence (or a few) under the Swal sign, OK green, as the mod's other refusals (gate, fog). */
  const tell = (title, line, icon = 'info', button = 'MOD_VOY_BUTTON_OK') => SwalLocale.fire({
    customClass: swalClass(SWAL_CLASS), icon, title, html: helpLayout.msgHtml([line].flat().map(esc)), confirmButtonText: t(button), didRender: state.popupDidRender,
  });

  // ---- the popups' look: the help bands, a heading each, amber-edged where something is lost (help-layout.mjs) -----
  const H = helpLayout;
  const num = (n) => { try { return numberWithCommas(Math.floor(n)); } catch { return `${Math.floor(n)}`; } };
  const count = (n, one, many) => t(n === 1 ? one : many, { n: num(n) });
  /** The abyssal level and the skill tree in a backup that has them. */
  const treeRows = (b) => {
    const rows = [];
    const lv = b.abyssalXP > 0 ? abyssalLevel(b.abyssalXP) : undefined;
    if (lv !== undefined) rows.push({ cells: [t('MOD_VOY_BACKUP_ROW_ABYSSAL_LEVEL'), num(lv)] });
    if ((b.nodes?.length ?? 0) > 0) rows.push({ cells: [t('MOD_VOY_BACKUP_ROW_TREE'), count(b.nodes.length, 'MOD_VOY_BACKUP_NODES_ONE', 'MOD_VOY_BACKUP_NODES')] });
    return rows;
  };
  /** What a backup holds, as label and value rows: level, items, purchases, and Folks when it has Worker Folks' half. */
  const holdsRows = (b) => {
    const rows = [
      { cells: [t('MOD_VOY_BACKUP_ROW_LEVEL'), num(level(b.xp))] },
      ...treeRows(b),
      { cells: [t('MOD_VOY_BACKUP_ROW_ITEMS'), count(Object.keys(b.items).length, 'MOD_VOY_BACKUP_KIND', 'MOD_VOY_BACKUP_KINDS')] },
      { cells: [t('MOD_VOY_BACKUP_ROW_BUYS'), num(Object.keys(b.buys).length)] },
    ];
    const n = b.folks?.length ?? 0;
    // All of Worker Folks when it backed itself up (its API 8), else only where its Folks stand and travel. "All of it"
    // alone: a longer value squeezes the labels onto two lines at phone width; Folks' own band gives the count.
    if (b.whole !== null) rows.push({ cells: [t('MOD_VOY_BACKUP_ROW_FOLKS'), t('MOD_VOY_BACKUP_FOLKS_WHOLE')] });
    else if (n > 0) rows.push({ cells: [t('MOD_VOY_BACKUP_ROW_FOLKS'), count(n, 'MOD_VOY_BACKUP_FOLK', 'MOD_VOY_BACKUP_FOLKS_N')] });
    // The Abyss map's surveyed hexes, when the backup holds any (a game with Into the Abyss).
    const hexes = b.abyss?.hexes.length ?? 0;
    if (hexes > 0) rows.push({ cells: [t('MOD_VOY_BACKUP_ROW_ABYSS'), count(hexes, 'MOD_VOY_JOURNAL_HEXES_ONE', 'MOD_VOY_JOURNAL_PILOT_HEXES')] });
    return { table: { rows } };
  };
  /** The body around the bands, a closing line under them, and the popup's width (the help popups'). */
  const body = (sections, foot) => H.helpHtml(sections) + (foot === undefined ? '' : `<p class="voyage-help-p voyage-backup-foot-line">${esc(foot)}</p>`);
  const codeBox = (attrs) => `<textarea class="form-control voyage-backup-code" rows="4" spellcheck="false" autocomplete="off" aria-label="${esc(t('MOD_VOY_BACKUP_CODE'))}" ${attrs}`;

  // ---- what there is now ----------------------------------------------------------------------------------------
  const bankItems = () => {
    const out = {};
    try { for (const [item, b] of game.bank.items) if (item.namespace === 'voyage') out[item.id] = b.quantity; } catch (e) { log('backup: bank read failed', e); }
    return out;
  };
  const shopBuys = () => {
    const out = {};
    try { for (const [p, n] of game.shop.upgradesPurchased) if (p.namespace === 'voyage') out[p.id] = n; } catch (e) { log('backup: shop read failed', e); }
    return out;
  };
  /** An item's count in the bank, how many were ever found, and whether the game has it now (an expansion can be off). */
  const itemOf = (id) => { try { return game.items.getObjectByID(id); } catch { return undefined; } };
  const bankOf = (id) => { const it = itemOf(id); try { return it === undefined ? 0 : game.bank.getQty(it); } catch { return 0; } };
  const foundOf = (id) => { const it = itemOf(id); try { return it === undefined ? 0 : game.stats.itemFindCount(it); } catch { return 0; } };
  /** What the bank and the finds say of the game's own items in the holds (backup-model restorePlan's `held`). */
  const heldNow = (record) => Object.fromEntries(Object.keys(B.looseIn(record)).filter((id) => !id.startsWith('voyage:')).map((id) => [id, [bankOf(id), foundOf(id)]]));
  /** The skill's tree (Into the Abyss), or undefined. */
  const treeOf = (s) => { try { return s.hasAbyssalLevels === true ? s.skillTrees?.getObjectByID('voyage:Abyssal') : undefined; } catch { return undefined; } };
  /** The abyssal XP and the bought nodes now; nothing without Into the Abyss. */
  const abyssalNow = (s) => { const tree = treeOf(s); return tree === undefined ? {} : { abyssalXP: s.abyssalXP, nodes: tree.unlockedNodes.map((n) => n.id) }; };
  /** Both back as the backup has them; a backup without them (made before they were kept) leaves them alone. */
  const writeAbyssal = (s, b) => {
    const tree = treeOf(s);
    if (tree === undefined || b.abyssalXP === null) return;
    s.setAbyssalXP(b.abyssalXP);
    const nodes = [];
    tree.nodes.forEach((n) => nodes.push({ id: n.id, cost: n.costs?.points ?? 0, parents: (n.parents ?? []).map((p) => p.id) }));
    const plan = B.treePlan(b.nodes, nodes, s.abyssalLevel);
    tree.nodes.forEach((n) => { n.isUnlocked = false; });
    tree.unlockedNodes.length = 0;
    for (const id of plan.nodes) { const n = tree.nodes.getObjectByID(id); n.isUnlocked = true; tree.unlockedNodes.push(n); }
    // The level just set may have given points of its own: the plan's count is the whole of them.
    tree._points = plan.points;
    s.computeProvidedStats(true);
    log(`backup restored the skill tree: abyssal level ${s.abyssalLevel}, ${plan.nodes.length} nodes, ${plan.points} points free`);
  };
  /**
   * What a restore of `b` does to the bank, the holds and the shop. `lost`: Voyage's block was missing, not older;
   * so too while the game's Voyage stands in for a lost one, however far it was played on.
   * `crew` what restoring all of Worker Folks does around it (backup-model crewShift), and `ahead` true while that is
   * still to come: the bank is then read as it will be.
   */
  const planOf = (b, after, { lost = false, crew, ahead = false } = {}) => B.restorePlan(b, {
    items: ahead ? B.counts(Object.fromEntries([...new Set([...Object.keys(bankItems()), ...Object.keys(crew?.bank ?? {})])].map((id) => [id, bankOf(id) + (crew?.bank[id] ?? 0)]))) : bankItems(),
    buys: shopBuys(), record: skill()?.record, after, crew, foundOf,
    bankOf: (id) => bankOf(id) + (ahead ? crew?.bank[id] ?? 0 : 0),
    lost: lost || skill()?.blockLost === true || (b.name !== '' && b.name !== game.characterName),
    known: (id) => itemOf(id) !== undefined,
    fitItem: (f) => state.fittingsModel?.itemIdOf?.(f),
  });
  /** Worker Folks when it is loaded and new enough, else undefined. */
  const folksApi = () => { try { return state.folksApi?.(); } catch { return undefined; } };
  /** Worker Folks when it makes and restores its own backups (API 8: backup, restorePlan, restore), else undefined. */
  const wholeApi = () => {
    const api = folksApi();
    return api !== undefined && api.version >= 8 && ['backup', 'restorePlan', 'restore'].every((k) => typeof api[k] === 'function') ? api : undefined;
  };
  /** What restoring all of Worker Folks (`code`) will do around it (backup-model crewShift), or undefined when it can't be read. */
  const crewShift = async (wa, code) => {
    try {
      const [then, r] = [await B.readCrew(code), await wa.backup()];
      const now = r?.ok === true ? await B.readCrew(r.code) : null;
      return B.crewShift(then, now, { bankOf, coinOf: (id) => { try { return game.currencies.getObjectByID(id)?.amount ?? 0; } catch { return 0; } } });
    } catch (e) { log('backup: what the crew holds could not be read', e); return undefined; }
  };
  /** One of Worker Folks' confirm bands in the mod's band shape, its heading named for Folks. */
  const folksSection = (sec) => ({
    head: t('MOD_VOY_RESTORE_FOLKS_PART', { head: String(sec?.head ?? '') }),
    warn: sec?.warn === true,
    body: (Array.isArray(sec?.body) ? sec.body : []).map((line) => {
      if (typeof line === 'string') return line;
      if (Array.isArray(line?.rows)) return { table: { rows: line.rows.map(([label, value, media]) => ({ cells: [String(label ?? ''), String(value ?? '')], icon: media })) } };
      if (typeof line?.html === 'string') return { html: line.html };
      return String(line ?? '');
    }),
  });
  /** Each Folk now as the backup keeps it: hex, travel and its traits held and waiting (backup-model cleanFolks). */
  const folksNow = (api) => {
    try {
      return api.folks().map((f) => {
        let traits = f.traits ?? [];
        try { const x = api.traitsOf?.(f.id); if (x !== undefined) traits = [...x.held, ...x.waiting]; } catch {}
        return { id: f.id, name: f.name, place: f.place, travel: f.travel, traits };
      });
    } catch (e) { log('backup: Folks read failed', e); return undefined; }
  };
  const names = (list) => list.map((x) => (typeof x === 'string' ? x : x.name)).join(getLangString('MOD_VOY_GATE_LIST_SEP'));
  const storage = () => {
    const out = {};
    for (const k of STORAGE_KEYS) { try { const v = ctx.characterStorage.getItem(k); if (v !== undefined) out[k] = v; } catch {} }
    return out;
  };

  /** The Abyss map as the game keeps it (backup-model cleanAbyss's shape), or null without Into the Abyss. */
  const abyssNow = () => {
    const map = state.abyss?.map;
    if (map == null) return null;
    try {
      const hexes = [];
      map.forEach((hex) => { if (hex.surveyXP > 0) hexes.push([hex.q, hex.r, hex.surveyXP]); });
      const pois = map.pointsOfInterest.allObjects.map((poi) => [poi.id, poi.isDiscovered ? 1 : 0,
        poi.fastTravel === undefined ? 0 : poi.fastTravel.isUnlocked ? 1 : 2, poi.surveyOrder ?? -1, poi.discoveryModifiers?.movesLeft ?? 0]);
      const bonuses = map.masteryBonuses.allObjects.filter((b) => b.awarded).map((b) => b.id);
      const p = map.playerPosition;
      return { hexes, pois, bonuses, pos: p == null ? null : [p.q, p.r] };
    } catch (e) { log('backup: Abyss map read failed', e); return null; }
  };
  /**
   * The Abyss map back as the backup has it, never below now (backup-model abyssPlan). Written as the game's own load
   * writes it, with no discovery popups, rewards or travel: a restore saves and reloads next, and the load counts the
   * surveyed hexes and places found again.
   */
  const writeAbyss = (b) => {
    const map = state.abyss?.map;
    if (map == null || b.abyss === null) return;
    const plan = B.abyssPlan(b.abyss, abyssNow());
    for (const [q, r, xp] of plan.hexes) {
      try { const hex = map.getHex(new HexCoords(q, r)); if (hex !== undefined && xp > hex.surveyXP) hex.addSurveyXP(xp - hex.surveyXP); } catch (e) { log(`backup: Abyss hex ${q},${r} not restored`, e); }
    }
    for (const [id, found, travel, order, moves] of plan.pois) {
      try {
        const poi = map.pointsOfInterest.getObjectByID(id);
        if (poi === undefined) continue;
        poi.isDiscovered = found === 1;
        if (poi.fastTravel !== undefined && travel !== 0) poi.fastTravel.isUnlocked = travel === 1;
        poi.surveyOrder = order;
        if (poi.discoveryModifiers !== undefined) poi.discoveryModifiers.movesLeft = moves;
      } catch (e) { log(`backup: Abyss place ${id} not restored`, e); }
    }
    for (const id of plan.bonuses) { try { const x = map.masteryBonuses.getObjectByID(id); if (x !== undefined) x.awarded = true; } catch (e) { log(`backup: Abyss bonus ${id} not restored`, e); } }
    // Your hex on the Abyss only while you stand on the other map: where you stand now is the game's.
    if (plan.pos !== null && game.cartography?.activeMap !== map) {
      try { const hex = map.getHex(new HexCoords(plan.pos[0], plan.pos[1])); if (hex !== undefined) map._playerPosition = hex; } catch (e) { log('backup: Abyss position not restored', e); }
    }
    log(`backup restored the Abyss map: ${plan.hexes.length} hexes raised, ${plan.pois.length} places, ${plan.bonuses.length} bonuses`);
  };

  /** The game now as a backup; `whole` all of Worker Folks as its own code, or null. */
  const current = (s, whole) => B.make({
    record: model.serializeSave(s.record), xp: s.xp, ...abyssalNow(s), items: bankItems(), held: heldNow(s.record), buys: shopBuys(),
    settings: settingsIO?.read?.() ?? {}, storage: storage(), whole, abyss: abyssNow(),
    folks: (() => { const api = folksApi(); return api === undefined ? null : folksNow(api) ?? null; })(),
    name: game.characterName, mode: game.currentGamemode?.id, mod: ctx.version, build: BUILD, save: model.SAVE_VERSION, at: Date.now(),
  });

  // ---- a code to copy or download ---------------------------------------------------------------------------------
  /** The band with a backup's code and its two buttons. */
  const codeBand = (code) => ({ head: t('MOD_VOY_BACKUP_CODE_HEAD'), body: [{ raw: `${codeBox('readonly')}>${esc(code)}</textarea>`
    + `<div class="voyage-backup-acts"><button type="button" class="btn btn-outline-info" data-voyage-backup="copy">${esc(t('MOD_VOY_BACKUP_COPY'))}</button>`
    + `<button type="button" class="btn btn-outline-info" data-voyage-backup="download">${esc(t('MOD_VOY_BACKUP_DOWNLOAD'))}</button></div>`
    + `<p class="voyage-help-p voyage-backup-note text-muted" data-voyage-backup="note" aria-live="polite">${esc(t('MOD_VOY_BACKUP_SIZE', { kb: num(Math.max(1, Math.round(code.length / 1024))) }))}</p>` }] });
  /** Its buttons, bound once in the popup `el`; `file` the download's name. */
  const bindCode = (el, code, file) => {
    const box = el?.querySelector?.('.voyage-backup-acts');
    if (box == null || box.dataset.voyageBound === '1') return;
    box.dataset.voyageBound = '1';
    const note = el.querySelector('[data-voyage-backup="note"]');
    const area = el.querySelector('.voyage-backup-code');
    // What the last button did, under them: green when done, amber when it needs the player's hand.
    const say = (key, ok, vars) => { if (note === null) return; note.textContent = t(key, vars); note.className = `voyage-help-p voyage-backup-note ${ok ? 'text-success' : 'text-warning'}`; };
    box.addEventListener('click', async (e) => {
      const b = e.target instanceof Element ? e.target.closest('[data-voyage-backup]') : null;
      if (b === null) return;
      if (b.dataset.voyageBackup === 'copy') {
        // The old copy first: it runs inside the click and never waits. The clipboard API can hang without focus.
        let ok = false;
        try { area.focus(); area.select(); ok = document.execCommand('copy') === true; } catch {}
        if (!ok && navigator.clipboard?.writeText !== undefined) {
          try { ok = await Promise.race([navigator.clipboard.writeText(code).then(() => true), new Promise((res) => setTimeout(() => res(false), 2000))]); } catch {}
        }
        say(ok ? 'MOD_VOY_BACKUP_COPIED' : 'MOD_VOY_BACKUP_COPY_FAILED', ok);
      } else {
        try {
          const url = URL.createObjectURL(new Blob([code], { type: 'text/plain' }));
          const a = document.createElement('a');
          a.href = url; a.download = file; document.body.append(a); a.click(); a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 10_000);
          say('MOD_VOY_BACKUP_SAVED', true, { file });
        } catch (err) { log('backup: download failed', err); say('MOD_VOY_BACKUP_DOWNLOAD_FAILED', false); }
      }
    });
  };

  // ---- Back up ----------------------------------------------------------------------------------------------------
  const backUp = async () => {
    const s = skill();
    if (s === undefined) return;
    if (s.futureRaw !== undefined) { tell(backupTitle(), t('MOD_VOY_BACKUP_FUTURE'), 'warning'); return; }
    const why = B.blockedBy(s.record);
    if (why === 'voyage' || why === 'adrift') { tell(backupTitle(), t(why === 'voyage' ? 'MOD_VOY_BACKUP_NOT_AT_SEA' : 'MOD_VOY_BACKUP_NOT_ADRIFT'), 'warning'); return; }
    // All of Worker Folks too when it backs itself up; if it can't now, Voyage's backup goes on with its Folks half.
    let whole = null;
    const wa = wholeApi();
    if (wa !== undefined) {
      try { const r = await wa.backup(); if (r?.ok === true) whole = r.code; else log(`backup: Worker Folks' backup refused (${r?.why})`); } catch (e) { log('backup: Worker Folks\' backup failed', e); }
    }
    const backup = current(s, whole);
    let code;
    try { code = await B.encode(backup); } catch (e) { log('backup: encode failed', e); tell(backupTitle(), t('MOD_VOY_BACKUP_FAILED'), 'error'); return; }
    const file = B.fileName(backup.name, backup.at);
    const html = body([
      { head: t('MOD_VOY_BACKUP_IN_HEAD'), body: [holdsRows(backup), t('MOD_VOY_BACKUP_ALSO')] },
      { head: t('MOD_VOY_BACKUP_KEEP_HEAD'), warn: true, body: [t('MOD_VOY_BACKUP_KEEP'), ...(backup.whole === null ? [] : [t('MOD_VOY_BACKUP_KEEP_WHOLE')])] },
      codeBand(code),
    ]);
    SwalLocale.fire({
      customClass: swalClass(SWAL_CLASS),
      width: H.HELP_WIDTH,
      title: backupTitle(),
      html,
      confirmButtonText: t('MOD_VOY_BACKUP_DONE'),
      didRender: (el) => { try { state.popupDidRender?.(el); } catch {} bindCode(el, code, file); },
    });
  };

  // ---- Restore ----------------------------------------------------------------------------------------------------
  /** The restored record's walks and courier routes (both keep a Folk on the road), for the Folks plan. */
  const walksOf = (b) => { try { const s = model.loadSave(b.record).save; return { ...(s?.walks ?? {}), ...(s?.couriers ?? {}) }; } catch { return {}; } };
  const planFolks = (b) => {
    const api = folksApi();
    if (api === undefined) return undefined;
    const now = folksNow(api);
    return now === undefined ? undefined : { api, plan: B.folksPlan(b, now, walksOf(b)) };
  };
  /**
   * Worker Folks' side, before the record: a Folk moved or stopped fires Voyage's own listeners (kept jobs, trait
   * counts), and those then touch the record being replaced, not the restored one.
   */
  const applyFolks = (b) => {
    const p = planFolks(b);
    if (p === undefined) return;
    const { api, plan } = p;
    for (const m of plan.moves) {
      try { api.setPlace(m.id, m.place); if (!api.setTravel(m.id, m.travel)) log(`backup: ${m.name} kept its travel`); } catch (e) { log(`backup: ${m.name} not moved`, e); }
    }
    for (const h of plan.halt) { try { api.setTravel(h.id, 'idle'); } catch (e) { log(`backup: ${h.name} not stopped`, e); } }
    for (const [id, x] of plan.drop) { try { api.dropTrait(id, x); } catch (e) { log(`backup: ${x} not dropped`, e); } }
    for (const [id, x] of plan.earn) { try { if (!api.earnTrait(id, x)) log(`backup: ${x} not learned by ${id}`); } catch (e) { log(`backup: ${x} not learned`, e); } }
    log(`backup: Folks ${plan.moves.length} moved, ${plan.halt.length} stopped, ${plan.earn.length} traits learned, ${plan.drop.length} dropped, ${plan.gone.length} not hired now`);
  };

  /**
   * The restore: all of Worker Folks first when the confirm planned it (its restore writes it back and leaves the game
   * loop stopped, no save), then Voyage's record and its Folks half, then one save and one reload. Throws `halfDone`
   * when Folks was restored and Voyage's part broke: nothing is saved, the game must reload without saving.
   */
  const apply = async (b, whole) => {
    let crew;
    if (whole?.plan !== undefined) {
      // Read before Worker Folks touches the bank.
      crew = await crewShift(whole.api, b.whole);
      const r = await whole.api.restore(b.whole);
      if (r?.ok !== true) {
        log(`backup: Worker Folks' restore refused (${r?.why})`);
        // 'failed': broken part way, nothing saved; reload without saving. Any other refusal changed nothing.
        throw Object.assign(new Error('Worker Folks restore'), { halfDone: r?.why === 'failed' });
      }
    }
    try { applyVoyage(b, crew); } catch (e) { throw Object.assign(e, { halfDone: true }); }
  };
  /**
   * Voyage's part written back in memory: no save, no reload. `place` adjusts the record to the map as it is now;
   * `lost` when the save had no Voyage of its own, `crew` as planOf's.
   */
  const writeVoyage = (b, { place = (save) => save, lost = false, crew } = {}) => {
    const s = skill();
    applyFolks(b);
    const plan = planOf(b, model.loadSave(b.record).save, { lost, crew });
    s.futureRaw = undefined;
    s.record = place(plan.record);
    s.blockKept?.();
    s.setXP(b.xp);
    try { writeAbyssal(s, b); } catch (e) { log('backup: the skill tree was not restored', e); }
    // Out of the bank first, so an item only moving to the hold is never in both.
    for (const [id, n] of plan.take) { try { game.bank.removeItemQuantity(itemOf(id), n, false); } catch (e) { log(`backup: ${id} not taken`, e); } }
    for (const [id, n] of plan.add) { try { game.bank.addItemByID(id, n, false, false, true); } catch (e) { log(`backup: ${id} not added`, e); } }
    for (const [id, n] of plan.coins) { try { (id === 'melvorD:GP' ? game.gp : game.currencies.getObjectByID(id))?.add(n); } catch (e) { log(`backup: ${id} not paid`, e); } }
    for (const [id, n] of plan.buys) {
      try { const p = game.shop.purchases.getObjectByID(id); if (p !== undefined) game.shop.upgradesPurchased.set(p, n); } catch (e) { log(`backup: ${id} not bought`, e); }
    }
    try { settingsIO?.write?.(b.settings); } catch (e) { log('backup: settings not restored', e); }
    for (const [k, v] of Object.entries(b.storage)) { if (STORAGE_KEYS.includes(k)) { try { ctx.characterStorage.setItem(k, v); } catch (e) { log('backup: storage not restored', e); } } }
    try { writeAbyss(b); } catch (e) { log('backup: Abyss map not restored', e); }
    log(`backup restored: Voyage ${level(b.xp)}, ${plan.add.length} items to the bank, ${plan.take.length} moved to the holds, ${plan.buys.length} purchases, ${plan.cairns.done.length} cairns already collected, ${plan.cairns.back.length} back with their Folks`);
  };
  const applyVoyage = (b, crew) => {
    writeVoyage(b, { crew });
    // Work the restored places don't allow stops before the save: left running, it went on through the reload, and for
    // as long as the game stayed closed.
    try { state.stopUnfit?.('restore'); } catch (e) { log('backup: unfit work not stopped', e); }
    saveData();
    setTimeout(() => location.reload(), 300);
  };

  /** "100 Coal Ore, 5 Pitch and 3 more kinds": at most four items, then how many more. */
  const itemList = (list) => {
    const shown = list.slice(0, 4).map(([id, n]) => t('MOD_VOY_RESTORE_ITEM_N', { n: num(n), item: itemOf(id)?.name ?? id }));
    if (list.length > 4) shown.push(t('MOD_VOY_RESTORE_ITEMS_REST', { more: num(list.length - 4) }));
    return shown.join(getLangString('MOD_VOY_GATE_LIST_SEP'));
  };

  const confirmRestore = async (b) => {
    const s = skill();
    const sections = [];
    // All of Worker Folks: planned by Folks itself, or why it can't come back here; undefined with no such part or
    // with Worker Folks not loaded (the Folks-off band below).
    let whole;
    if (b.whole !== null && folksApi() !== undefined) {
      const wa = wholeApi();
      if (wa === undefined) whole = { why: 'old' };
      else {
        try { const r = await wa.restorePlan(b.whole); whole = r?.ok === true ? { api: wa, plan: r } : { why: r?.why ?? 'failed' }; } catch (e) { log('backup: Worker Folks\' plan failed', e); whole = { why: 'failed' }; }
      }
    }
    // A Creator Toolkit zip has no version: the line leaves it out.
    const from = H.marked(t, b.mod !== '' ? 'MOD_VOY_RESTORE_FROM' : 'MOD_VOY_RESTORE_FROM_DEV', { mod: b.mod }, { name: H.mark.name(b.name || '?'), when: H.mark.name(when(b.at)) });
    sections.push({ head: t('MOD_VOY_BACKUP_IN_HEAD'), body: [{ html: from }, holdsRows(b), t('MOD_VOY_BACKUP_ALSO')] });
    // What is lost: the skill as it is now, and a backup of another character.
    const lost = [];
    if (s.xp > 0) lost.push({ html: H.marked(t, 'MOD_VOY_RESTORE_REPLACES', {}, { now: H.mark.name(num(level(s.xp))), then: H.mark.name(num(level(b.xp))) }) });
    if (b.name !== '' && b.name !== game.characterName) lost.push({ html: H.marked(t, 'MOD_VOY_RESTORE_OTHER', {}, { name: H.mark.name(b.name), here: H.mark.name(game.characterName) }) });
    const crew = whole?.plan === undefined ? undefined : await crewShift(whole.api, b.whole);
    const plan = planOf(b, model.loadSave(b.record).save, { crew, ahead: true });
    // Sold or used up since: the backup's hold can't bring it back.
    if (plan.gone.length > 0) lost.push(t('MOD_VOY_RESTORE_HOLD_GONE', { items: itemList(plan.gone) }));
    // Cairns collected since are not there to collect twice; one whose Folk comes back goes with it.
    if (plan.cairns.done.length > 0) lost.push(t('MOD_VOY_RESTORE_CAIRNS_DONE', { names: names(plan.cairns.done) }));
    if (plan.cairns.back.length > 0) lost.push(t('MOD_VOY_RESTORE_CAIRNS_BACK', { names: names(plan.cairns.back) }));
    // An older code knows nothing of the abyssal level and the tree: they stay as they are now.
    if (b.abyssalXP === null && treeOf(s) !== undefined) lost.push(t('MOD_VOY_RESTORE_NO_TREE'));
    if (lost.length > 0) sections.push({ head: t('MOD_VOY_RESTORE_LOST_HEAD'), warn: true, body: lost });
    // What comes back to the bank (from the holds too) and the shop, and what goes from the bank to a hold.
    const bank = [];
    if (plan.add.length > 0) {
      const rows = plan.add.slice(0, 6).map(([id, n]) => ({ cells: [itemOf(id)?.name ?? id, num(n)], icon: itemOf(id)?.media }));
      bank.push({ table: { rows } });
      if (plan.add.length > 6) bank.push(t('MOD_VOY_RESTORE_ITEMS_MORE', { more: num(plan.add.length - 6) }));
    }
    if (plan.take.length > 0) bank.push(t('MOD_VOY_RESTORE_TO_HOLD', { items: itemList(plan.take) }));
    if (plan.buys.length > 0) bank.push(t('MOD_VOY_RESTORE_BUYS', { buys: plan.buys.map(([id]) => nameOf(id, game.shop.purchases)).join(getLangString('MOD_VOY_GATE_LIST_SEP')) }));
    if (bank.length === 0) bank.push(t('MOD_VOY_RESTORE_BANK_NONE'));
    sections.push({ head: t('MOD_VOY_RESTORE_BANK_HEAD'), body: bank });
    // Worker Folks' side: put back, made without it, or held by a backup while Worker Folks is off now.
    const fp = planFolks(b);
    let goKey = 'MOD_VOY_RESTORE_GO';
    if (fp === undefined) {
      if (b.whole !== null) {
        sections.push({ head: t('MOD_VOY_BACKUP_ROW_FOLKS'), warn: true, body: [t('MOD_VOY_RESTORE_WHOLE_OFF'), t('MOD_VOY_RESTORE_WHOLE_OFF_FIX')] });
        goKey = 'MOD_VOY_RESTORE_GO_NO_FOLKS';
      } else if (b.folks !== null && b.folks.length > 0) {
        sections.push({ head: t('MOD_VOY_BACKUP_ROW_FOLKS'), warn: true, body: [t('MOD_VOY_RESTORE_FOLKS_OFF', { n: count(b.folks.length, 'MOD_VOY_BACKUP_FOLK', 'MOD_VOY_BACKUP_FOLKS_N') }), t('MOD_VOY_RESTORE_FOLKS_OFF_FIX')] });
        goKey = 'MOD_VOY_RESTORE_GO_NO_FOLKS';
      }
    } else if (whole?.plan !== undefined) {
      // Folks restores itself whole, places and traits included: its own bands say what comes back and what goes.
      for (const sec of Array.isArray(whole.plan.sections) ? whole.plan.sections : []) sections.push(folksSection(sec));
    } else {
      const f = fp.plan;
      const lines = [];
      if (f.none) lines.push(t('MOD_VOY_RESTORE_FOLKS_NONE'));
      else if (f.moves.length === 1) lines.push(t('MOD_VOY_RESTORE_FOLKS_ONE', { name: f.moves[0].name }));
      else if (f.moves.length > 1) lines.push(t('MOD_VOY_RESTORE_FOLKS', { n: num(f.moves.length) }));
      else if (f.back > 0 && f.earn.length + f.drop.length === 0) lines.push(t(f.back === 1 ? 'MOD_VOY_RESTORE_FOLKS_SAME_ONE' : 'MOD_VOY_RESTORE_FOLKS_SAME', { n: num(f.back) }));
      // Only the parts that happen: "1 learned again", "2 dropped", or both.
      if (f.earn.length > 0 || f.drop.length > 0) {
        const key = f.drop.length === 0 ? 'MOD_VOY_RESTORE_TRAITS_EARN' : f.earn.length === 0 ? 'MOD_VOY_RESTORE_TRAITS_DROP' : 'MOD_VOY_RESTORE_TRAITS';
        lines.push(t(key, { earn: num(f.earn.length), drop: num(f.drop.length) }));
      }
      if (f.halt.length > 0) lines.push(t('MOD_VOY_RESTORE_HALT', { names: names(f.halt) }));
      if (f.gone.length > 0) lines.push({ text: t('MOD_VOY_RESTORE_GONE', { names: names(f.gone) }), cls: 'text-warning' });
      // All of Worker Folks is in the code but can't come back here: said first, the half above still applies.
      if (whole?.why !== undefined) lines.unshift({ text: t('MOD_VOY_RESTORE_WHOLE_NO', { why: t(WHOLE_WHY[whole.why] ?? 'MOD_VOY_RESTORE_WHOLE_WHY_BAD') }), cls: 'text-warning' });
      if (lines.length > 0) sections.push({ head: t('MOD_VOY_BACKUP_ROW_FOLKS'), warn: f.gone.length > 0 || whole?.why !== undefined, body: lines });
    }
    SwalLocale.fire({
      customClass: swalClass(SWAL_WARN),
      width: H.HELP_WIDTH,
      title: restoreTitle(),
      html: body(sections, t('MOD_VOY_RESTORE_RELOAD')),
      showCancelButton: true,
      confirmButtonText: t(goKey),
      cancelButtonText: t('MOD_VOY_RESTORE_CANCEL'),
      didRender: (el) => { try { state.popupDidRender?.(el); } catch {} },
    }).then(async (res) => {
      if (!res.isConfirmed) return;
      try { await apply(b, whole); } catch (e) {
        log('backup: restore failed', e);
        // Broken part way (Folks moved, the record or the bank half written): the game reloads unsaved, nothing half done.
        const told = tell(restoreTitle(), t(e?.halfDone === true ? 'MOD_VOY_RESTORE_FAILED_RELOAD' : 'MOD_VOY_RESTORE_FAILED'), 'error');
        if (e?.halfDone === true) told.then(() => location.reload());
      }
    });
  };

  const restore = () => {
    const s = skill();
    if (s === undefined) return;
    // A save from a newer Voyage is kept untouched by this one; a restore would overwrite it.
    if (s.futureRaw !== undefined) { tell(restoreTitle(), t('MOD_VOY_BACKUP_FUTURE'), 'warning'); return; }
    const why = B.blockedBy(s.record);
    if (why === 'voyage' || why === 'adrift') { tell(restoreTitle(), t(why === 'voyage' ? 'MOD_VOY_RESTORE_NOT_AT_SEA' : 'MOD_VOY_RESTORE_NOT_ADRIFT'), 'warning'); return; }
    const html = body([{ head: t('MOD_VOY_BACKUP_CODE_HEAD'), body: [t('MOD_VOY_RESTORE_PASTE'), { raw: `${codeBox('id="voyage-restore-code"')}></textarea>`
      + `<div class="voyage-backup-acts"><button type="button" class="btn btn-outline-info" data-voyage-backup="pick">${esc(t('MOD_VOY_RESTORE_FILE'))}</button>`
      + `<input type="file" accept=".txt,text/plain" class="d-none" data-voyage-backup="file" tabindex="-1" aria-hidden="true"></div>`
      + '<p class="voyage-help-p voyage-backup-note text-success" data-voyage-backup="loaded" aria-live="polite"></p>' }] }]);
    SwalLocale.fire({
      customClass: swalClass(SWAL_CLASS),
      width: H.HELP_WIDTH,
      title: restoreTitle(),
      html,
      showCancelButton: true,
      confirmButtonText: t('MOD_VOY_RESTORE_NEXT'),
      cancelButtonText: t('MOD_VOY_RESTORE_CANCEL'),
      didRender: (el) => {
        try { state.popupDidRender?.(el); } catch {}
        const input = el?.querySelector?.('[data-voyage-backup="file"]');
        if (input == null || input.dataset.voyageBound === '1') return;
        input.dataset.voyageBound = '1';
        el.querySelector('[data-voyage-backup="pick"]')?.addEventListener('click', () => input.click());
        // A new code or file clears the last refusal under the field: it was about the code before.
        const fresh = () => { try { Swal.resetValidationMessage(); } catch {} };
        el.querySelector('#voyage-restore-code')?.addEventListener('input', fresh);
        input.addEventListener('change', async () => {
          const f = input.files?.[0];
          if (f === undefined) return;
          fresh();
          const loaded = el.querySelector('[data-voyage-backup="loaded"]');
          input.value = '';
          try {
            // A picture or a zip stays out of the box: only a file that starts like a backup code is loaded.
            const text = f.size > B.MAX_CODE ? '' : await f.text();
            if (!B.looksLikeCode(text)) {
              if (loaded !== null) { loaded.textContent = t('MOD_VOY_RESTORE_WHY_NOTCODE'); loaded.className = 'voyage-help-p voyage-backup-note text-warning'; }
              return;
            }
            document.getElementById('voyage-restore-code').value = text;
            if (loaded !== null) { loaded.textContent = t('MOD_VOY_RESTORE_LOADED', { file: f.name }); loaded.className = 'voyage-help-p voyage-backup-note text-success'; }
          } catch (e) {
            log('backup: file read failed', e);
            if (loaded !== null) { loaded.textContent = t('MOD_VOY_RESTORE_LOAD_FAILED'); loaded.className = 'voyage-help-p voyage-backup-note text-warning'; }
          }
        });
      },
      preConfirm: async () => {
        const r = await B.decode(document.getElementById('voyage-restore-code')?.value ?? '', model.SAVE_VERSION);
        if (r.backup !== undefined) return r.backup;
        Swal.showValidationMessage(t(WHY[r.why] ?? WHY.broken));
        return false;
      },
    }).then((res) => { if (res.isConfirmed && res.value) confirmRestore(res.value).catch((e) => log('backup: confirm failed', e)); });
  };

  // ---- the page's foot --------------------------------------------------------------------------------------------
  const mount = (container) => {
    const foot = container?.querySelector?.('[data-voyage="backup-foot"]');
    if (foot == null || foot.firstChild !== null) return;
    foot.innerHTML = '<button type="button" class="btn btn-sm btn-outline-info" data-voyage-backup="out"></button>'
      + '<button type="button" class="btn btn-sm btn-outline-info" data-voyage-backup="in"></button>';
    const [out, inn] = foot.querySelectorAll('button');
    const tip = (el, key) => { if (state.tips !== undefined) state.tips.set(el, t(key)); else el.title = t(key); };
    const words = () => {
      out.textContent = t('MOD_VOY_BACKUP_BUTTON');
      inn.textContent = t('MOD_VOY_RESTORE_BUTTON');
      tip(out, 'MOD_VOY_BACKUP_HINT');
      tip(inn, 'MOD_VOY_RESTORE_HINT');
    };
    words();
    state.onLanguage?.(words); // the buttons are made once: they follow a language switched while playing
    out.onclick = () => { backUp().catch((e) => log('backup failed', e)); };
    inn.onclick = () => restore();
  };

  // ---- the automatic safety copies (src/safety.mjs) ------------------------------------------------------------------
  /** A copy made at sea, its vessel brought to where the game has you now (backup-model settleAtSea). */
  const settle = (save) => {
    try {
      const p = game.cartography?.activeMap?.playerPosition;
      if (p == null || state.terrain === undefined) return save;
      // Each hex read on its own map (the world map or the Abyss: they share coordinates).
      const m = state.mOf?.(p);
      const terrain = typeof state.terrain.for === 'function' ? state.terrain.for(m) : state.terrain;
      const recOf = (h) => state.recordAt(h);
      return B.settleAtSea(save, { q: p.q, r: p.r, ...(m === 'abyss' ? { m } : {}) }, {
        isSea: (h) => { const r = recOf(h); return r !== undefined && shipModel.isSea(r); },
        // Any landmass counts here: no start to compare it with.
        coast: (h) => shipModel.freeBoatSpot(recOf(h), { q: Infinity, r: Infinity }, terrain, shipModel.hexDist),
      });
    } catch (e) { log('safety copy: the vessel stays where the copy has it', e); return save; }
  };
  const safety = {
    /**
     * The game as a copy, at sea and Adrift too: both count in game ticks, kept in the record, so they go on from where
     * the copy stood. None over a newer save. Worker Folks keeps its own copies of its whole self.
     */
    take: () => { const s = skill(); return s === undefined || s.futureRaw !== undefined || B.blockedBy(s.record) === 'empty' ? undefined : current(s, null); },
    encode: (b) => B.encode(b),
    decode: (code) => B.decode(code, model.SAVE_VERSION),
    // Asked again at the moment of writing: a save with a Voyage of its own, a newer one's above all, is never replaced.
    writeBack: (b) => { const s = skill(); if (s.futureRaw === undefined && s.blockLost !== false) writeVoyage(b, { place: settle, lost: true }); },
    /**
     * The save's block stands in for a lost one: written while no copy had come back yet. It says so itself; one from
     * before it did (`marked`, the device remembers the loss) is known by a Voyage that never set out.
     */
    placeholder: (marked) => {
      const s = skill();
      if (s === undefined) return false;
      const r = s.record;
      if (marked && s.futureRaw === undefined && r.landHexes + r.waterHexes === 0 && r.boat === null && r.ship === null) s.blockLost = true;
      return s.blockLost === true;
    },
    settled: () => skill()?.blockKept?.(),
    /** The XP a copy has to match before it replaces such a block: earned in it, not the start XP for hexes travelled before. */
    xpNow: () => {
      const s = skill();
      if (s === undefined) return 0;
      let start = 0;
      try { start = model.backfillXP(game.stats.Cartography.get(19 /* CartographyStats.HexesTravelled */)); } catch {}
      return Math.max(0, s.xp - start);
    },
    notify: ({ xp, at, ax }) => tell(safetyTitle('MOD_VOY_SAFETY_TITLE'), [
      t('MOD_VOY_SAFETY_BACK', { level: num(level(xp)), when: when(at) }),
      ...(ax === undefined && treeOf(skill()) !== undefined ? [t('MOD_VOY_SAFETY_NO_TREE')] : []),
    ], 'success', 'MOD_VOY_BUTTON_GOT_IT'),
    /** Every try of this session failed: what happened, that the copy is still there, and the copy itself to keep or restore by hand. */
    gaveUp: ({ xp, at, code }) => SwalLocale.fire({
      customClass: swalClass(SWAL_CLASS),
      width: H.HELP_WIDTH,
      title: safetyTitle('MOD_VOY_SAFETY_FAILED_TITLE'),
      html: body([
        { head: t('MOD_VOY_SAFETY_FAILED_HEAD'), warn: true, body: [t('MOD_VOY_SAFETY_FAILED', { level: num(level(xp)), when: when(at) })] },
        { head: t('MOD_VOY_SAFETY_NEXT_HEAD'), body: [t('MOD_VOY_SAFETY_NEXT_RETRY'), t('MOD_VOY_SAFETY_NEXT_HAND')] },
        codeBand(code),
      ]),
      confirmButtonText: t('MOD_VOY_BUTTON_GOT_IT'),
      didRender: (el) => { try { state.popupDidRender?.(el); } catch {} bindCode(el, code, B.fileName(game.characterName, at)); },
    }),
  };

  return { mount, backUp, restore, safety };
}
