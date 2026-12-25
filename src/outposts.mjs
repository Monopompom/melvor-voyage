// Outposts (phase 6e), the game side. Rules in outpost-model.mjs.
//
// A Tent is an item from the Voyage shop (Voyage 30). Pitched from the Here panel on the land hex you stand on, it
// leaves the bank and the hex becomes an outpost: the terrain reads it as a camp
// (state.terrain.setAdditions, over the table and the winter ice), so the rule table, grace, loading and every Folk on
// it follow; a tent stands on the map at the hex's lower left; the Journal lists it with the places, and Send a Folk
// can pick it. Its store holds food and fuel outside your carry limit, shared from within a hex. Striking camp (within
// a hex) puts the tent back in the bank and the store back in your stores up to the limit; the Folks stay. Outposts
// live in the Voyage save (v21) as { "q,r": { food, fuel, at, build? } }; a tent on the Abyss is keyed "q,r,abyss".
//
// Pitching is not instant (build .367, the user): one Folk on the hex puts the tent up over BUILD_MS, online and
// offline, its skill set aside meanwhile (a second Folk there keeps working) and given back when the tent is up. Until
// then the hex is no camp and the tent stands faded on the map. Cancel gives the Tent back; the builder moved, sent
// off, given a skill or fired stops the work and the Tent goes back to the bank too.
//
// With no Folk on the hex (or no Worker Folks at all), you put it up yourself (build .553, the user: "Pitch a tent
// yourself"): the same time, counted while you stay on the hex, where you may work meanwhile; leaving it stops the work
// and the Tent goes back to the bank, as a builder Folk leaving does.

const SWAL_CLASS = { popup: 'voyage-ui', confirmButton: 'btn btn-success m-1', cancelButton: 'btn btn-outline-info m-1', validationMessage: 'text-warning' };
const SWAL_DANGER = { ...SWAL_CLASS, confirmButton: 'btn btn-danger m-1' };

export function install(ctx, { state, O, terrainMod, helpLayout, log }) {
  const t = (key, vars) => (vars === undefined ? getLangString(key) : templateLangString(key, vars));
  const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // Tents stand on either map, your own camps whatever Worker Folks keeps (a key "q,r,abyss" on the Abyss): a tent of
  // one map is never near you on the other, and each map's camps are laid on that map's own table, wherever you are.
  const hexDistance = (a, b) => terrainMod.mapDist(a, b);
  const same = (a, b) => terrainMod.sameHex(a, b);
  /** One map's table ('abyss', or undefined for the world map); undefined for the Abyss when it has none loaded. */
  const tableOf = (m) => {
    const tr = state.terrain;
    if (tr === undefined) return undefined;
    if (m !== 'abyss') return tr.for?.(undefined) ?? tr;
    const ab = tr.for?.('abyss');
    return ab === undefined || ab === (tr.home ?? tr.for?.(undefined)) ? undefined : ab;
  };
  /** Where you stand, as a saved coordinate with its map. */
  const here = () => { const p = state.position(); return p == null ? p : terrainMod.at(p, state.mOf(p)); };
  const swalClass = (c) => (typeof createSwalCustomClass === 'function' ? createSwalCustomClass(c) : c);
  const media = () => ctx.getResourceUrl('assets/tent.webp');

  const skill = () => state.voyageSkill?.();
  const record = () => { const s = skill(); return s !== undefined && s.futureRaw === undefined ? s.record : undefined; };
  const level = () => skill()?.level ?? 1;
  /** The pitched tents, cleaned: { "q,r": { food, fuel, at, build? } }, the ones going up too. */
  const outposts = () => O.cleanOutposts(record()?.outposts);
  const now = () => { try { return state.gameNow?.() ?? state.clockNow?.() ?? Date.now(); } catch { return Date.now(); } };
  const folksApi = () => (state.folksGuarded ? state.folksApi?.() : undefined);
  const usable = () => state.mode !== 'dormant' && record() !== undefined && state.terrain !== undefined;
  const provisions = () => state.stores?.enabled?.() === true;

  const tentItem = () => { try { return game.items.getObjectByID(`voyage:${O.TENT.id}`); } catch { return undefined; } };
  const skillNameOf = (id) => { try { return game.skills.getObjectByID(id)?.name ?? id; } catch { return id; } };
  const tents = () => { const it = tentItem(); try { return it === undefined ? 0 : game.bank.getQty(it); } catch { return 0; } };

  // ---- words ---------------------------------------------------------------------------------------------------------
  const hexText = (h) => { try { const o = new HexCoords(h.q, h.r).to_oddq(); return `(${o.col},\u00a0${o.row})`; } catch { return `(${h.q},\u00a0${h.r})`; } };
  /** "Outpost, Grasslands (13, 15)": the land under the camp, as the table has it. */
  const nameOf = (h) => {
    const rec = tableOf(h.m)?.base(h.q, h.r);
    let land = '';
    try { land = rec === undefined ? '' : getLangString(terrainMod.recKey(rec)); } catch {}
    return t('MOD_VOY_OUTPOST_NAME', { land, hex: hexText(h) }).trim();
  };
  let noteN = 0;
  const offlineNow = () => { try { return game._isInOnlineLoop === false; } catch { return false; } };
  /** Offline (a tent up or stopped in the catch-up, build .396) the word goes to Welcome Back with the weather's lines. */
  const away = (text, kind) => { try { state.weather?.tellAway?.(`<img class="skill-icon-xs mr-1" src="${esc(media())}" alt=""><span class="${kind === 'danger' ? 'text-danger' : ''}">${esc(text)}</span>`); } catch {} };
  const notify = (text, kind = 'success') => {
    if (offlineNow()) { away(text, kind); return; }
    try {
      if (kind === 'danger') game.notifications.createErrorNotification(`voyage:outpost:${noteN++}`, text);
      else game.notifications.createSuccessNotification(`voyage:outpost:${noteN++}`, text, media());
    } catch {}
  };

  // ---- the camps on the map's table ----------------------------------------------------------------------------------
  /**
   * Lays each map's camps over its own table and redraws what reads it. The Abyss's tents wait in the save while the
   * Abyss has no table (Into the Abyss off): they come back with it.
   */
  const sync = () => {
    if (state.terrain === undefined) return;
    const recs = Object.keys(O.standing(outposts())).map((k) => O.campRecord({ ...O.parseKey(k), f: [] }));
    tableOf(undefined)?.setAdditions(recs.filter((r) => r.m !== 'abyss'));
    tableOf('abyss')?.setAdditions(recs.filter((r) => r.m === 'abyss'));
    try { state.knowledge?.bump?.(); } catch {}
    try { state.overlay?.refresh?.(); } catch {}
    refreshMarkers();
  };
  const changed = () => {
    try { const s = skill(); if (s !== undefined) s.renderQueue.page = true; } catch {}
    state.onSettingsChange();
  };
  const setOutposts = (next, places) => {
    const r = record();
    if (r === undefined) return;
    r.outposts = next;
    if (places) sync();
    changed();
  };

  // ---- pitching ------------------------------------------------------------------------------------------------------
  /** Your Folks placed on this hex who could put a tent up: not with you, not walking through, not on strike or resting. */
  const folksOn = (pos) => {
    try {
      return (folksApi()?.folks() ?? []).filter((f) => f.travel !== 'with' && f.travel !== 'walking' && f.status !== 'strike' && f.status !== 'cooldown' && same(f.place, pos));
    } catch { return []; }
  };
  const duration = (ms) => {
    const m = Math.max(1, Math.ceil(ms / 60000));
    if (m >= 60 && m % 60 === 0) return t('MOD_VOY_CLOCK_H', { h: `${m / 60}` }); // a part of zero is left out
    return m >= 60 ? t('MOD_VOY_CLOCK_H_M', { h: `${Math.floor(m / 60)}`, m: `${m % 60}` }) : t('MOD_VOY_CLOCK_M', { m: `${m}` });
  };
  /** What a tent may do where you stand: the model's answer, or 'busy' while under way or adrift. */
  const pitchHere = () => {
    const pos = state.position();
    if (!usable() || pos === undefined) return 'unknown';
    // The table of the map you stand on: an Abyss record carries its map, so the tent gets the Abyss's key.
    const act = O.pitchAction({ tents: tents(), outposts: outposts(), level: level(), rec: tableOf(state.mOf(pos))?.base(pos.q, pos.r) });
    if (act === 'pitch' && state.crew?.busy?.() !== undefined) return 'busy';
    return act;
  };
  /**
   * Starts the tent going up: a Folk on the hex sets its skill aside (the work stops) until the tent is up; with none
   * there, you put it up yourself.
   */
  const pitch = () => {
    if (pitchHere() !== 'pitch') return false;
    const pos = state.position();
    const folk = O.pickBuilder(folksOn(pos));
    const item = tentItem();
    if (item === undefined) return false;
    if (folk === undefined) {
      game.bank.removeItemQuantity(item, 1, true);
      setOutposts({ ...outposts(), [O.keyOf(pos.q, pos.r, state.mOf(pos))]: O.newOutpost(now(), O.YOU) }, false);
      refreshMarkers();
      log(`tent going up at (${pos.q},${pos.r}) by you`);
      notify(t('MOD_VOY_OUTPOST_BUILD_START_YOU', { time: duration(O.BUILD_MS) }));
      return true;
    }
    const skill = folk.skillId;
    if (skill !== null && folksApi()?.assign(folk.id, null) === false) return false;
    game.bank.removeItemQuantity(item, 1, true);
    setOutposts({ ...outposts(), [O.keyOf(pos.q, pos.r, state.mOf(pos))]: O.newOutpost(now(), folk.id, skill) }, false);
    refreshMarkers();
    log(`tent going up at (${pos.q},${pos.r}) by ${folk.name}${skill === null ? '' : `, ${skill} set aside`}`);
    notify(t('MOD_VOY_OUTPOST_BUILD_START', { name: folk.name, time: duration(O.BUILD_MS) }));
    return true;
  };
  /** The builder gets back the skill it set aside, when that is still its kept job and nobody else took it. */
  const giveBack = (b) => {
    const api = folksApi();
    if (api === undefined || b.skill === null) return;
    const holder = api.skills().find((sk) => sk.id === b.skill)?.holder ?? null;
    if (holder !== null && holder !== b.folk) return;
    const folk = api.folkById(b.folk);
    if (folk === undefined || !api.assign(b.folk, b.skill)) log(`tent builder ${b.folk}: ${b.skill} not given back`);
  };
  /** A tent going up stops: the record goes, the Tent goes back to the bank. `why` 'cancel' gives the skill back. */
  const stopBuild = (key, why) => {
    const all = outposts();
    const o = all[key];
    const item = tentItem();
    if (!O.isBuilding(o) || item === undefined) return false;
    delete all[key];
    setOutposts(all, false);
    refreshMarkers();
    game.bank.addItem(item, 1, false, true, true, true, 'Voyage');
    const name = nameOf(O.parseKey(key));
    log(`tent at ${key} not put up (${why})`);
    if (O.byYou(o)) notify(t(why === 'cancel' ? 'MOD_VOY_OUTPOST_BUILD_CANCELLED' : 'MOD_VOY_OUTPOST_BUILD_STOPPED_YOU', { name }), why === 'cancel' ? 'success' : 'danger');
    else if (why === 'cancel') { giveBack(o.build); notify(t('MOD_VOY_OUTPOST_BUILD_CANCELLED', { name })); }
    else {
      // The builder that stepped off the hex got the Tent back but never its set-aside skill (build .386): given
      // back while it is idle within a hex of the tent; from farther a skill would move it to your hex, so the
      // notice says it keeps no work.
      const f = folksApi()?.folkById(o.build.folk);
      const at = O.parseKey(key);
      const near = f !== undefined && f.travel === 'idle' && f.place != null && at !== undefined && hexDistance(f.place, at) <= 1;
      if (near) giveBack(o.build);
      notify(t('MOD_VOY_OUTPOST_BUILD_STOPPED', { name }), 'danger');
      if (!near && f !== undefined && o.build.skill !== null) notify(t('MOD_VOY_OUTPOST_BUILD_NO_WORK', { folk: f.name, skill: skillNameOf(o.build.skill) }), 'danger');
    }
    return true;
  };
  /** The tent is up: the hex is a camp now, and the builder goes back to its skill. */
  const finishBuild = (key) => {
    const all = outposts();
    const o = all[key];
    if (!O.isBuilding(o)) return;
    const { build, ...rest } = o;
    all[key] = rest;
    setOutposts(all, true);
    giveBack(build);
    log(`tent up at ${key}`);
    notify(t('MOD_VOY_OUTPOST_PITCHED', { name: nameOf(O.parseKey(key)) }));
    // Its depot opens for the Folks within a hex.
    try { state.haul?.syncDepots?.(); } catch {}
  };
  /** The tents going up: [{ key, q, r, name, left, folk, you, paused }]; `you` when you put it up yourself. */
  const building = () => Object.entries(outposts()).filter(([, o]) => O.isBuilding(o))
    .map(([key, o]) => ({ key, ...O.parseKey(key), name: nameOf(O.parseKey(key)), left: O.buildLeft(o, now()), folk: o.build.folk, you: O.byYou(o), paused: O.isPaused(o) }));
  /** Why a paused build waits, from the builder's status: "on strike", "owed wages", "cooling down". */
  const PAUSE_WORD = { strike: 'MOD_VOY_OUTPOST_PAUSE_STRIKE', debt: 'MOD_VOY_OUTPOST_PAUSE_DEBT', cooldown: 'MOD_VOY_OUTPOST_PAUSE_COOLDOWN' };
  const pauseWord = (folkId) => t(PAUSE_WORD[folksApi()?.folkById(folkId)?.status] ?? 'MOD_VOY_OUTPOST_PAUSE_STRIKE');
  /**
   * The build steps, on the skill's passive tick, online and offline (build .396; until then a one-second timer that
   * ran online only, so a pause set before logout lasted the whole time away and a strike begun offline went unseen):
   * a tent whose work is done goes up, one whose builder left goes back to the bank, one whose builder is on strike,
   * owed wages or cooling down (build .387) pauses, and goes on when it is back, the pause's length added to the
   * time. Worker Folks strikes and settles at the replayed moment offline, so the pause lasts as long as the strike.
   * One you put up yourself needs no Worker Folks: it goes up, or stops once you are off its hex.
   */
  const buildTick = () => {
    if (!usable()) return;
    const raw = record()?.outposts;
    if (raw === null || raw === undefined || typeof raw !== 'object') return;
    let going = false;
    for (const key in raw) { if (raw[key]?.build !== undefined) { going = true; break; } }
    if (!going) return;
    const api = folksApi();
    for (const [key, o] of Object.entries(outposts())) {
      if (!O.isBuilding(o)) continue;
      if (O.byYou(o)) {
        const step = O.yourStep(o, key, here(), now());
        if (step === 'up') finishBuild(key);
        else if (step === 'stop') stopBuild(key, 'left');
        continue;
      }
      if (api === undefined) {
        // Worker Folks still coming up: wait. Turned off or gone, nobody is left to put it up: the Tent comes back.
        if (state.folksApi?.() === undefined) stopBuild(key, 'left');
        continue;
      }
      const step = O.buildStep(o, key, api.folkById(o.build.folk), now());
      if (step === 'up') finishBuild(key);
      else if (step === 'stop') stopBuild(key, 'left');
      else if (step === 'paused') { if (!O.isPaused(o)) { setOutposts({ ...outposts(), [key]: O.pauseBuild(o, now()) }, false); log(`tent at ${key} paused: builder ${o.build.folk} is ${api.folkById(o.build.folk)?.status}`); } }
      else if (O.isPaused(o)) { setOutposts({ ...outposts(), [key]: O.resumeBuild(o, now()) }, false); log(`tent at ${key} going on`); }
    }
  };
  /**
   * The skill's passive tick (build .396; every game tick, online and offline): the build steps once a second online and
   * every ten seconds of replayed time offline (build .401). A step is minutes long, and each check reads the builder's
   * view from Worker Folks, so twenty checks a second were wasted: a week's catch-up ran twelve million of them.
   */
  let passiveTicks = 0;
  const passiveTick = () => {
    passiveTicks += 1;
    if (passiveTicks < (offlineNow() ? 200 : 20)) return;
    passiveTicks = 0;
    buildTick();
  };
  /** Each second online: the build steps again (harmless twice), and the Here panel's "N min left" follows the minutes, and the pause. */
  let shown = '';
  const tick = () => {
    buildTick();
    if (!usable()) return;
    const sig = building().map((b) => `${b.key}:${b.paused ? 'p' : ''}${duration(b.left)}`).join('|');
    if (sig !== shown) { shown = sig; try { state.herePanel?.render?.(); } catch {} try { folksApi()?.refresh(); } catch {} }
  };
  setInterval(() => { try { tick(); } catch (e) { log('tent building failed', e); } }, 1000);
  /** The card's line for a Folk putting a tent up, or undefined. */
  const builderText = (folkId) => {
    const b = building().find((x) => x.folk === folkId);
    return b === undefined ? undefined : b.paused ? t('MOD_VOY_OUTPOST_BUILD_CARD_PAUSED', { why: pauseWord(b.folk), time: duration(b.left) }) : t('MOD_VOY_OUTPOST_BUILD_CARD', { time: duration(b.left) });
  };

  // ---- the outposts near you ---------------------------------------------------------------------------------------
  /** Every outpost that is up: [{ key, q, r, name, food, fuel, at }], in the order pitched. */
  const list = () => Object.entries(O.standing(outposts()))
    .map(([key, o]) => ({ key, ...O.parseKey(key), name: nameOf(O.parseKey(key)), food: o.food, fuel: o.fuel, at: o.at }))
    .sort((a, b) => a.at - b.at);
  /** The outposts within a hex of you, your own hex first. */
  const near = () => {
    const pos = state.position();
    if (!usable() || pos === undefined) return [];
    return list().filter((o) => hexDistance(pos, o) <= 1).sort((a, b) => hexDistance(pos, a) - hexDistance(pos, b));
  };
  const nearOne = (key) => near().find((o) => o.key === key);

  // ---- the store -----------------------------------------------------------------------------------------------------
  /**
   * Spoilage (4.4b): `fn(key, { food, fuel })` for each tent's store gives the store after, or undefined to leave it.
   * Written back once, with no redraw of the camps (the store is not on the map).
   */
  const mapStores = (fn) => {
    if (!usable()) return;
    const all = outposts();
    let any = false;
    for (const [key, o] of Object.entries(all)) {
      const next = fn(key, { food: o.food ?? 0, fuel: o.fuel ?? 0 });
      if (next !== undefined) { all[key] = { ...o, food: next.food, fuel: next.fuel }; any = true; }
    }
    if (any) setOutposts(all, false);
  };
  /** Shares food and fuel with the tent's store: you carry `carry`, the rest stays. False when refused. */
  const share = (key, carry) => {
    const o = nearOne(key);
    if (o === undefined || !provisions()) return false;
    const out = O.share(state.stores.stores(), o, carry, state.stores.capacity());
    state.stores.set(out.have.food, out.have.fuel);
    const all = outposts();
    all[key] = { ...all[key], food: out.store.food, fuel: out.store.fuel };
    setOutposts(all, false);
    log(`outpost ${key} store: ${out.store.food} food, ${out.store.fuel} fuel`);
    return true;
  };
  const spoilLine = (o) => {
    const rot = state.stores?.tentRate?.(o);
    if (rot === undefined) return [];
    const words = state.stores.spoilText(rot.food, rot.fuel, { sign: '−', perHour: true });
    if (words === '') return [];
    // One line, worded and coloured as the Stores page's (the user, 5 Nov 2026); why it is slower sits in its tooltip.
    const why = t(rot.parts.some((p) => p.id === 'casks') ? 'MOD_VOY_OUTPOST_STORE_SPOIL_CASKS' : 'MOD_VOY_OUTPOST_STORE_SPOIL');
    return [`<span class="text-warning" title="${esc(why)}">${esc(t('MOD_VOY_PAGE_SPOIL', { amounts: words }))}</span>`];
  };
  const askStore = (key, done) => {
    const o = nearOne(key);
    if (o === undefined || !provisions()) return;
    const have = state.stores.stores();
    const cap = state.stores.capacity();
    const most = { food: Math.min(have.food + o.food, Math.max(cap.food, have.food)), fuel: Math.min(have.fuel + o.fuel, Math.max(cap.fuel, have.fuel)) };
    // The boxes are text, not number inputs (the user, 5 Nov 2026): a number input writes 19.986 as "19,986" in a
    // browser that uses a decimal comma. They show the amount through the game's formatters, as the lines above do
    // (1,938 and 20.0, never 19.986), and a box left at a shown amount keeps the exact one, so pressing Done unchanged
    // moves nothing. The game has no parser, so a typed amount is read here.
    const boxText = (kind, n) => (kind === 'food' ? state.stores.hp(n) : state.stores.fuelText(n));
    const exact = {};
    for (const kind of ['food', 'fuel']) {
      exact[kind] = new Map([[O.cleanAmount(boxText(kind, most[kind])), most[kind]], [O.cleanAmount(boxText(kind, have[kind])), have[kind]], ['0', 0]]);
    }
    const readBox = (kind) => {
      const raw = document.getElementById(`voyage-outpost-${kind}`)?.value;
      const shown = O.cleanAmount(raw);
      return exact[kind].has(shown) ? exact[kind].get(shown) : O.readAmount(raw, kind === 'food');
    };
    const row = (kind) => {
      const label = t(kind === 'food' ? 'MOD_VOY_OUTPOST_STORE_FOOD' : 'MOD_VOY_OUTPOST_STORE_FUEL');
      // "Food (HP)": the bracket stays with what it holds, so a narrow column breaks before "（", never after it.
      const held = /^(.*?\s*)([(（].*[)）])$/u.exec(label);
      const labelHtml = held === null ? esc(label) : `${esc(held[1])}<span class="text-nowrap">${esc(held[2])}</span>`;
      return `<div class="voyage-outpost-row"><label for="voyage-outpost-${kind}" class="font-w600">${labelHtml}</label>`
        + `<input id="voyage-outpost-${kind}" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" class="form-control voyage-outpost-qty" maxlength="16" value="${boxText(kind, have[kind])}">`
        + `<span class="voyage-outpost-of text-muted">${esc(t('MOD_VOY_OUTPOST_STORE_OF', { n: kind === 'food' ? state.stores.hp(most[kind]) : state.stores.fuelText(most[kind]) }))}</span>`
        + `<span class="voyage-outpost-quick"><button type="button" class="btn btn-sm btn-info" data-outpost-fill="${kind}" data-value="${boxText(kind, most[kind])}">${esc(t('MOD_VOY_OUTPOST_STORE_TAKE_ALL'))}</button>`
        + `<button type="button" class="btn btn-sm btn-info" data-outpost-fill="${kind}" data-value="0">${esc(t('MOD_VOY_OUTPOST_STORE_LEAVE_ALL'))}</button></span></div>`;
    };
    const html = helpLayout.msgHtml([
      // One sentence a line (build .367, the user): the tent's half no longer wraps in after yours.
      // On a phone both amounts go under their words, so the two lines break alike (the user, 5 Nov 2026).
      t('MOD_VOY_OUTPOST_STORE_YOU', { have: `<span class="voyage-outpost-break"></span>${state.stores.icons(have.food, have.fuel)}` }),
      t('MOD_VOY_OUTPOST_STORE_TENT', { store: `<span class="voyage-outpost-break"></span>${state.stores.icons(o.food, o.fuel)}` }),
      // Spoilage (4.4b): the tent's store goes off at half the rate of yours, the casks halving it again.
      ...spoilLine(o),
    ]) + `<div class="voyage-section"><div class="voyage-outpost-share">${row('food')}${row('fuel')}</div>`
      + `<small class="d-block text-muted mt-2">${esc(t('MOD_VOY_OUTPOST_STORE_HINT', { amounts: state.stores.amounts(cap.food, cap.fuel) }))}</small></div>`;
    SwalLocale.fire({
      didRender: (el) => {
        try { state.popupDidRender?.(el); } catch {}
        const box = el?.querySelector?.('.voyage-outpost-share');
        if (box == null || box.dataset.voyageBound === '1') return;
        box.dataset.voyageBound = '1';
        box.addEventListener('click', (e) => {
          const b = e.target instanceof Element ? e.target.closest('[data-outpost-fill]') : null;
          if (b === null) return;
          const input = document.getElementById(`voyage-outpost-${b.dataset.outpostFill}`);
          if (input !== null) input.value = b.dataset.value;
        });
      },
      customClass: swalClass(SWAL_CLASS),
      imageUrl: game.items.getObjectByID(`voyage:${O.TENT.id}`)?.media,
      ...helpLayout.MSG_IMAGE,
      title: o.name,
      html,
      width: helpLayout.HELP_WIDTH, // a banded popup: the help popups' width
      showCancelButton: true,
      confirmButtonText: t('MOD_VOY_OUTPOST_STORE_BUTTON'),
      cancelButtonText: t('MOD_VOY_OUTPOST_CANCEL'),
      preConfirm: () => {
        const value = { food: readBox('food'), fuel: readBox('fuel') };
        const bad = value.food === undefined ? 'food' : value.fuel === undefined ? 'fuel' : undefined;
        if (bad === undefined) return value;
        Swal.showValidationMessage(t(bad === 'food' ? 'MOD_VOY_OUTPOST_STORE_BAD_FOOD' : 'MOD_VOY_OUTPOST_STORE_BAD_FUEL'));
        document.getElementById(`voyage-outpost-${bad}`)?.focus();
        return false;
      },
    }).then((res) => {
      if (!res.isConfirmed || res.value == null) return;
      try { if (share(key, res.value)) done?.(); } catch (e) { log('outpost store failed', e); }
    });
  };

  // ---- striking camp -----------------------------------------------------------------------------------------------
  const strike = (key) => {
    const o = nearOne(key);
    const item = tentItem();
    if (o === undefined || item === undefined) return false;
    // With Provisions off too: a store filled while they were on is still yours.
    if (o.food > 0 || o.fuel > 0) {
      const out = O.strike(state.stores.stores(), o, state.stores.capacity());
      state.stores.set(out.have.food, out.have.fuel);
    }
    const all = outposts();
    delete all[key];
    setOutposts(all, true);
    game.bank.addItem(item, 1, false, true, true, true, 'Voyage');
    log(`camp struck at ${key}`);
    notify(t('MOD_VOY_OUTPOST_STRUCK', { name: o.name }));
    // Its depot goes to the bank, and two Folks the tent joined may stand too far apart for their supply line now.
    try { state.haul?.syncDepots?.(); } catch {}
    try { state.haul?.tentsChanged?.(); } catch {}
    return true;
  };
  const askStrike = (key, done) => {
    const o = nearOne(key);
    if (o === undefined) return;
    // A warning, red throughout (the user, 11 Nov 2026: "more like a warning sign, irreversible"): the red triangle on
    // top, what goes for good in a red-edged band, the red Strike camp. Without Worker Folks there are no Folks to stay
    // behind (build .555).
    const lines = [esc(t(folksApi() === undefined ? 'MOD_VOY_OUTPOST_STRIKE_TEXT_NF' : 'MOD_VOY_OUTPOST_STRIKE_TEXT'))];
    const gone = [esc(t('MOD_VOY_OUTPOST_STRIKE_CAMP'))];
    if (o.food > 0 || o.fuel > 0) {
      const out = O.strike(state.stores.stores(), o, state.stores.capacity());
      const lost = out.lost.food > 0 || out.lost.fuel > 0 ? out.lost : undefined;
      const back = { food: o.food - out.lost.food, fuel: o.fuel - out.lost.fuel };
      if (back.food > 0 || back.fuel > 0) lines.push(t('MOD_VOY_OUTPOST_STRIKE_BACK', { amounts: state.stores.icons(back.food, back.fuel) }));
      if (lost !== undefined) gone.push(t('MOD_VOY_OUTPOST_STRIKE_LOST', { amounts: state.stores.icons(lost.food, lost.fuel) }));
    }
    // Its tent depot (Worker Folks' round 3) goes to the bank with the strike, and the lines only it joins end.
    try {
      const d = state.haul?.depotView?.(key);
      if (d !== undefined && d.haul.length + d.stock.length > 0) gone.push(esc(t('MOD_VOY_OUTPOST_STRIKE_DEPOT')));
    } catch {}
    try {
      const cut = state.haul?.linksCutBy?.(key) ?? [];
      if (cut.length > 0) gone.push(esc(t('MOD_VOY_OUTPOST_STRIKE_LINKS', { list: cut.map((c) => `${c.supplier} →\u00a0${c.receiver}`).join(getLangString('MOD_VOY_GATE_LIST_SEP')) })));
    } catch {}
    const warn = '<div class="voyage-strike-warn"><i class="fa fa-exclamation-triangle" aria-hidden="true"></i><div>'
      + `<b>${esc(t('MOD_VOY_OUTPOST_STRIKE_WARN_HEAD'))}</b>`
      + `<ul>${gone.map((g) => `<li>${g}</li>`).join('')}</ul></div></div>`;
    SwalLocale.fire({
      didRender: state.popupDidRender,
      customClass: swalClass({ ...SWAL_DANGER, popup: 'voyage-ui voyage-strike-popup' }),
      icon: 'warning',
      title: t('MOD_VOY_OUTPOST_STRIKE_TITLE', { name: o.name }),
      html: helpLayout.msgHtml(lines) + warn,
      showCancelButton: true,
      confirmButtonText: t('MOD_VOY_OUTPOST_STRIKE_BUTTON'),
      cancelButtonText: t('MOD_VOY_OUTPOST_CANCEL'),
    }).then((res) => { if (!res.isConfirmed) return; try { if (strike(key)) done?.(); } catch (e) { log('strike camp failed', e); } });
  };

  // ---- the Here panel ------------------------------------------------------------------------------------------------
  const btn = (act, key, cls, label) => `<button type="button" class="btn btn-sm ${cls} voyage-row-btn voyage-outpost-btn" data-outpost-act="${act}" data-outpost-key="${esc(key)}">${esc(label)}</button>`;
  /** The outposts within a hex (store, Strike camp) and the tent you carry (Pitch, or why not here). */
  const panelHtml = () => {
    if (!usable()) return '';
    const pos = state.position();
    let html = '';
    for (const o of near()) {
      // Laid out like the Stores row (the user, 29 Oct 2026): its food and fuel, then × (Strike camp) and Store on the
      // right. "On this hex" goes; "next door" stays, and so does "on this hex" when there is no store to show. The text
      // keeps one line and runs when it is longer than the room, as the harbour row's, so the buttons leave the row only
      // when every row's button does (the user, 29 Oct 2026: they dropped under it early).
      const here = same(pos, o);
      const where = here && provisions() ? '' : `${esc(t(here ? 'MOD_VOY_OUTPOST_HERE' : 'MOD_VOY_OUTPOST_NEXT_DOOR'))} `;
      const store = provisions() ? state.stores.icons(o.food, o.fuel) : '';
      const strikeBtn = `<button type="button" class="btn btn-sm btn-outline-danger voyage-outpost-btn voyage-outpost-x" data-outpost-act="strike" data-outpost-key="${esc(o.key)}" title="${esc(t('MOD_VOY_OUTPOST_STRIKE'))}" aria-label="${esc(t('MOD_VOY_OUTPOST_STRIKE'))}"><i class="fa fa-times" aria-hidden="true"></i></button>`;
      html += `<div class="voyage-here-ship voyage-outpost-line voyage-run-row"><span><span class="voyage-here-label">${esc(t('MOD_VOY_OUTPOST_LABEL'))}</span> `
        + `<span class="voyage-run"><span class="voyage-run-text">${where}${store}</span></span></span>`
        + `<span class="voyage-outpost-btns">${strikeBtn}${provisions() ? btn('store', o.key, 'btn-outline-info', t('MOD_VOY_OUTPOST_STORE')) : ''}</span></div>`;
    }
    for (const b of building()) {
      if (hexDistance(pos, b) > 1) continue;
      const folk = folksApi()?.folkById(b.folk);
      const text = b.you ? t('MOD_VOY_OUTPOST_BUILD_GOING_YOU', { time: duration(b.left) }) : b.paused ? t('MOD_VOY_OUTPOST_BUILD_PAUSED', { name: folk?.name ?? '', why: pauseWord(b.folk), time: duration(b.left) })
        : t(same(pos, b) ? 'MOD_VOY_OUTPOST_BUILD_GOING' : 'MOD_VOY_OUTPOST_BUILD_GOING_NEXT', { name: folk?.name ?? '', time: duration(b.left) });
      // Yours: kept short, so the panel's buttons stay on their rows (seen at .553: a longer line pushed every one under
      // its text); the warning is the tooltip.
      const tip = b.you ? ` title="${esc(t('MOD_VOY_OUTPOST_BUILD_GOING_YOU_TIP'))}"` : '';
      html += `<div class="voyage-here-ship voyage-outpost-line"><span${tip}><span class="voyage-here-label">${esc(t('MOD_VOY_OUTPOST_TENT_LABEL'))}</span> ${esc(text)}</span>`
        + `<span class="voyage-outpost-btns">${btn('cancel', b.key, 'btn-outline-danger', t('MOD_VOY_OUTPOST_BUILD_STOP'))}</span></div>`;
    }
    const act = pitchHere();
    if (['no-tent', 'unknown', 'sea', 'pitched'].includes(act)) return html;
    let text;
    let cls = 'text-muted';
    if (act === 'pitch') { text = t('MOD_VOY_OUTPOST_CAN_PITCH'); cls = ''; }
    else if (act === 'place') text = t('MOD_VOY_OUTPOST_PLACE');
    else if (act === 'busy') text = t('MOD_VOY_OUTPOST_BUSY');
    else if (act === 'full') {
      const max = O.maxOutposts(level());
      const next = O.nextOutpostLevel(level());
      // A tent going up counts (build .386): say where, since none is in sight.
      const going = building()[0];
      text = max === 0 ? t('MOD_VOY_OUTPOST_LEVEL', { level: `${O.OUTPOST_LEVELS[0]}` })
        : going !== undefined ? t('MOD_VOY_OUTPOST_FULL_GOING', { n: `${max}`, place: nameOf(going) })
        : t(next === null ? 'MOD_VOY_OUTPOST_FULL' : 'MOD_VOY_OUTPOST_FULL_NEXT', { n: `${max}`, level: `${next}` });
    }
    const pitchBtn = act === 'pitch' ? btn('pitch', '', 'btn-success', t('MOD_VOY_OUTPOST_PITCH')) : '';
    html += `<div class="voyage-here-ship voyage-outpost-line"><span><span class="voyage-here-label">${esc(t('MOD_VOY_OUTPOST_TENT_LABEL'))}</span> <span class="${cls}">${esc(text ?? '')}</span></span>${pitchBtn}</div>`;
    return html;
  };
  /** A click on one of the panel's outpost buttons. */
  const click = (el) => {
    const redraw = () => { try { state.herePanel?.render?.(); } catch {} };
    const key = el.dataset.outpostKey ?? '';
    if (el.dataset.outpostAct === 'pitch') { if (pitch()) redraw(); return; }
    if (el.dataset.outpostAct === 'cancel') {
      // Stopping a build loses the work so far (build .386: a blue "Cancel" fired at once): red, and it asks first.
      const b = building().find((x) => x.key === key);
      if (b === undefined) return;
      SwalLocale.fire({
        didRender: state.popupDidRender,
        customClass: swalClass({ ...SWAL_CLASS, confirmButton: 'btn btn-danger m-1' }),
        icon: 'warning',
        title: t('MOD_VOY_OUTPOST_BUILD_STOP'),
        html: helpLayout.msgHtml([esc(t('MOD_VOY_OUTPOST_BUILD_STOP_ASK', { place: b.name }))]),
        showCancelButton: true,
        confirmButtonText: t('MOD_VOY_OUTPOST_BUILD_STOP'),
        cancelButtonText: t('MOD_VOY_OUTPOST_CANCEL'),
      }).then((r) => { if (r.isConfirmed && stopBuild(key, 'cancel')) redraw(); });
      return;
    }
    if (el.dataset.outpostAct === 'store') { askStore(key, redraw); return; }
    if (el.dataset.outpostAct === 'strike') askStrike(key, redraw);
  };

  // ---- the tents on the map ----------------------------------------------------------------------------------------
  let tex;
  const sprites = new Map();
  const refreshMarkers = () => {
    try {
      if (typeof cartographyMap === 'undefined' || cartographyMap === null || tex === undefined) return;
      const layer = cartographyMap.markerLayer;
      const map = cartographyMap._lastDrawnMap ?? game.cartography?.activeMap;
      if (layer === undefined || map === undefined) return;
      // A tent going up stands faded until it is up. Only the drawn map's tents: one of the other map is never drawn at
      // the same numbers here.
      const drawnM = state.mOf({ map });
      const want = usable() ? [...list(), ...building().map((b) => ({ ...b, going: true }))].filter((o) => o.m === drawnM) : [];
      for (const [key, sp] of sprites) {
        if (want.some((o) => o.key === key)) continue;
        try { sp.destroy(); } catch {}
        sprites.delete(key);
      }
      // At the hex's lower left: the Folks count badge holds the lower right, a walker's boot the upper right and the
      // Crossroads Sign the upper left.
      const scale = (HexCoords.SQRT3 * map.hexScale.y) / tex.orig.height / 3.2;
      for (const o of want) {
        let sp = sprites.get(o.key);
        if (sp === undefined || sp.destroyed) {
          sp = new PIXI.Sprite(tex);
          sp.anchor.set(0.5, 1);
          sp.eventMode = 'none';
          sprites.set(o.key, sp);
        }
        if (sp.parent !== layer) layer.addChildAt(sp, 0);
        let hd;
        try { hd = cartographyMap.getHexDisplay(map.getHex(new HexCoords(o.q, o.r))); } catch {}
        sp.visible = hd !== undefined;
        if (!sp.visible) continue;
        sp.scale.set(scale);
        sp.alpha = o.going === true ? 0.45 : 1;
        // The Folks badge's mirror (build .367, the user: clear of the mastery bar): its centre sits 0.22 of the hex's
        // width and height off the middle, its radius 0.09 of the height; the tent stands where the badge ends.
        const tall = HexCoords.SQRT3 * map.hexScale.y;
        sp.x = hd.x - 2 * map.hexScale.x * 0.22;
        sp.y = hd.y + tall * (0.22 + 0.09);
      }
    } catch (e) { log('tent markers failed', e); }
  };
  ctx.patch(WorldMapDisplayElement, 'movePlayerMarker').after(() => refreshMarkers());
  // Through the portal: the tents go when the Abyss is drawn and come back with the world map.
  state.mapSwitchHooks?.push(() => refreshMarkers());
  ctx.onInterfaceReady(async () => {
    try {
      const img = new Image();
      img.src = ctx.getResourceUrl('assets/marker_tent.webp');
      await img.decode();
      tex = PIXI.Texture.from(img);
      refreshMarkers();
    } catch (e) { log('tent marker not loaded', e); }
  });
  // A Tent bought shows its line on the panel at once.
  ctx.patch(Shop, 'buyItemOnClick').after(function (_ret, p) { try { if (p?.id === `voyage:${O.TENT.id}`) changed(); } catch {} });

  const api = {
    list, near, outposts, tents, pitchHere, pitch, share, strike, mapStores, askStore, askStrike, panelHtml, click, nameOf,
    media, refreshMarkers, building, stopBuild, builderText, tick, buildTick, passiveTick,
    /** On character load, after the terrain and its ice: lays the camps. */
    loaded() { try { sync(); tick(); } catch (e) { log('outposts failed to load', e); } try { state.haul?.syncDepots?.(); } catch {} },
  };
  state.outposts = api;
  return api;
}
