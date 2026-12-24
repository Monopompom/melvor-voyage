// The storyline, "The fare for Jonas", live: the game's moments as the story's events, the rewards paid, the pill on
// the Voyage page, the Journal's Story tab and the Here panel's Story row. The rules are src/story-model.mjs (pure).
//
// Events reach it two ways: calls placed at the commit points (stores.mjs load, tasks.mjs a notice paid, cargo.mjs a
// run finished, encounters.mjs a band settled, encounter-practice.mjs a hand finished, setup.mjs the steps a move
// paid), and arrival on a hex (the market in reach, the story's places). Each event is noted, then everything due is
// paid at once, in order. Worker Folks only colours two lines (an Elder, a Folk aboard); no Folks state is written.
//
// Act II adds the smith's crate (a story run through cargo.mjs), the relief parcel (a pick of two supplies from the
// bank), Bess's map (a story map among the maps held, dug with treasure.mjs's own dig) and Kit's two drawings, played in
// small popups of their own before each step's scene.
//
// Act III adds Vane's word at his picket and the watch under cloud (both aboard a ship that sails under cloud), Mara as
// an ordinary paying passenger from the watch (tasks.mjs takeStoryFare), the captain's ship put down in Nell's book at
// Beginning Port, and a Plan button on the card for the step's place (the picket and the watch are sea hexes with no
// name on the map).

export function install(ctx, { state, S, CM, D, storesModel, shipModel, rules, helpLayout, hexes, log }) {
  // The story's texts name five places by the game's own names (in fog, by their ids, spaced): ${home} Beginning Port,
  // ${light} Southern Lighthouse, ${beacon} Beacon Port, ${village} Old Village, ${west} Western Lighthouse.
  const t = (key, vars) => (key.startsWith('MOD_VOY_STORY_') ? templateLangString(key, { ...placeVars(), ...(vars ?? {}) })
    : vars === undefined ? getLangString(key) : templateLangString(key, vars));
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const SWAL_CLASS = { popup: 'voyage-ui', confirmButton: 'btn btn-success m-1', cancelButton: 'btn btn-outline-info m-1' };
  const swalClass = (c) => (typeof createSwalCustomClass === 'function' ? createSwalCustomClass(c) : c);
  const iconUrl = ctx.getResourceUrl('assets/journal.webp');
  const up = (id) => id.toUpperCase();

  // ---- the record ----------------------------------------------------------------------------------------------------
  const skill = () => state.voyageSkill?.();
  const rec = () => { const s = skill(); return s !== undefined && s.futureRaw === undefined ? s.record : undefined; };
  let cleanedFor;
  const story = () => {
    const r = rec();
    if (r === undefined) return undefined;
    if (cleanedFor !== r) { r.story = S.withSeed(S.cleanStory(r.story), 1 + Math.floor(Math.random() * S.SEED_MAX)); cleanedFor = r; }
    return r.story;
  };
  const put = (s) => { const r = rec(); if (r !== undefined) { r.story = s; cleanedFor = r; } };
  const changed = () => {
    try { const s = skill(); if (s !== undefined) s.renderQueue.page = true; } catch {}
    try { state.journal?.refresh?.(); } catch {}
    try { state.onSettingsChange?.(); } catch {}
  };

  // ---- what the rules read ---------------------------------------------------------------------------------------------
  const hull = () => { const r = rec(); return Math.max(shipModel.tierOf(r?.boat), shipModel.tierOf(r?.ship)); };
  /** Lessons the settings switch off: a market anywhere (trade off), no stores to load (provisions off). */
  const off = () => {
    const out = new Set();
    try { if (state.settings?.trade?.() === false) out.add('p1'); } catch {}
    try { if (state.settings?.provisions?.() === false) out.add('p2'); } catch {}
    return out;
  };
  /** Act II's door: the Beginning Port cargo board open (a dungeon near it cleared). */
  const board = () => { try { return state.cargo?.portOpen?.(S.GRATE.from) === true; } catch { return false; } };
  const now = () => ({ level: skill()?.level ?? 0, hull: hull(), off: off(), board: board() });

  // ---- places ----------------------------------------------------------------------------------------------------------
  const POI = new Map(hexes.filter((h) => h.poi !== undefined).map((h) => [h.poi, { q: h.q, r: h.r }]));
  const worldMap = () => { try { return game.cartography.worldMaps.getObjectByID('melvorAoD:Melvor'); } catch { return undefined; } };
  const liveHex = (poi) => { const h = POI.get(poi); try { return h === undefined ? undefined : worldMap()?.getHex(new HexCoords(h.q, h.r)); } catch { return undefined; } };
  const known = (poi) => liveHex(poi)?.pointOfInterest?.isDiscovered === true;
  /** A place by the game's own name for it (a place in fog by its id, spaced). */
  const placeName = (poi) => liveHex(poi)?.pointOfInterest?.name ?? poi.replace(/([a-z])([A-Z])/g, '$1 $2');
  const placeVars = () => ({ home: placeName('BeginningPort'), light: placeName('SouthernLighthouse'), beacon: placeName('BeaconPort'), village: placeName('OldVillage'), west: placeName('WesternLighthouse') });
  /** The story place you stand on, on the world map, or undefined: a port also from next door, as its board. */
  const STORY_POIS = new Set([...Object.values(S.PLACES), S.KIT.from, S.KIT.to, ...Object.values(S.PLACES2), ...Object.values(S.PLACES3), S.MARA.to]);
  /** Standing on hex `h` of the world map (II.4's beach, II.5's wreck). */
  const onHex = (h) => {
    const pos = state.position?.();
    return pos != null && state.mOf?.(pos) !== 'abyss' && pos.q === h.q && pos.r === h.r;
  };
  /** Aboard a ship that sails under cloud (a brig or bigger), on hex `h` of the world map (III.2, III.3, III.4). */
  const aboardAt = (h) => onHex(h) && state.ship?.inVessel?.() === 'ship' && shipModel.sailsCloud(rec()?.ship);
  /** A voyage under way (the Voyage skill is the action running). */
  const sailing = () => { try { return game.activeAction !== undefined && game.activeAction === skill(); } catch { return false; } };
  const placeHere = () => {
    const pos = state.position?.();
    if (pos == null || state.mOf?.(pos) === 'abyss') return undefined;
    for (const poi of STORY_POIS) { const h = POI.get(poi); if (h !== undefined && h.q === pos.q && h.r === pos.r) return poi; }
    let port;
    try { port = state.cargo?.portHere?.()?.poi; } catch {}
    return STORY_POIS.has(port) ? port : undefined;
  };

  // ---- noting and paying -----------------------------------------------------------------------------------------------
  /** Notes an event and pays what is due. */
  const note = (ev) => {
    try {
      const s = story();
      if (s === undefined) return;
      const r = S.note(s, ev, now());
      put(r.story);
      settle();
    } catch (e) { log('story event failed', e); }
  };
  const settle = () => {
    const s = story();
    if (s === undefined) return;
    const doors = `${s.open1}${s.open2}${s.open3}`;
    const r = S.settle(s, now());
    put(r.story);
    for (const p of r.paid) pay(p);
    // An act's door opening changes the card and the Journal too.
    if (r.paid.length === 0 && r.closed.length === 0 && `${r.story.open1}${r.story.open2}${r.story.open3}` === doors) return;
    changed();
    // The next step's place may be the one you stand on: it counts without leaving and coming back.
    queueHere();
  };
  const toast = (text, media = iconUrl) => { try { game.notifications.createSuccessNotification('voyage:story', text, media); } catch (e) { log('story toast failed', e); } };
  const spareFor = (g) => S.spareFor(g, rec()?.enc?.owned, D.COPIES.shop);
  /**
   * One grant into the game: true when it went in. An item into a full bank does not, and waits; one that failed waits
   * too, its `tries` counted (the next load tries it again), unless it went in before the failure.
   */
  const grant = (due) => {
    // Judged as it is paid: a copy bought since, or while it waited for bank room, counts.
    const g = spareFor(due);
    let item;
    const amount = () => { try { return g.gp !== undefined ? game.gp.amount : item === undefined ? 0 : game.bank.getQty(item); } catch { return 0; } };
    let before = 0;
    try {
      if (g.item !== undefined) item = game.items.getObjectByID(g.item);
      before = amount();
      if (g.item !== undefined) {
        if (item === undefined) return true;
        return game.bank.addItem(item, g.n, false, true, false, true, 'Voyage') !== false;
      }
      if (g.gp !== undefined) { game.gp.add(g.gp); return true; }
      if (g.card !== undefined) {
        const e = rec()?.enc;
        const cap = D.COPIES.shop;
        if (e === undefined || e === null) throw new Error('no deck to add the card to');
        e.owned ??= {};
        e.owned[g.card] = Math.min(cap, (e.owned[g.card] ?? 0) + 1);
        return true;
      }
      if (g.chart !== undefined) {
        const h = POI.get(g.chart);
        if (h !== undefined) state.charts?.clear?.(CM.ringOf(h, hexes));
        return true;
      }
      return true; // the yard note lives in the story record
    } catch (e) {
      log('story grant failed', e);
      if (amount() > before) return true;
      due.tries = (due.tries ?? 0) + 1;
      return false;
    }
  };
  const pay = ({ id, grants }) => {
    const waiting = grants.filter((g) => !grant(g));
    if (waiting.length > 0) { put(S.queue(story(), waiting)); if (waiting.some((g) => g.tries === undefined)) toast(t('MOD_VOY_STORY_BANK_FULL')); }
    if (id.startsWith('p')) toast(t('MOD_VOY_STORY_DAY_DONE', { n: `${S.WEEK.indexOf(id) + 1}`, title: t(`MOD_VOY_STORY_${up(id)}_TITLE`) }));
    else scene(id);
    // II.2 done: Bess hands over her map (among the maps held, or at her light again while the case is full).
    if (id === 'ii2') giveTin();
    log(`story ${id} paid`);
  };
  /** Grants a full bank held back, tried again until there is room; one that failed only on a load (`failed`). */
  const payWaiting = (failed = false) => {
    const s = story();
    if (s === undefined || !s.pend.some((g) => failed || g.tries === undefined)) return;
    const r = S.unqueue(s);
    put(r.story);
    const still = r.pend.filter((g) => (g.tries !== undefined && !failed) || !grant(g));
    if (still.length > 0) put(S.queue(story(), still));
  };

  // ---- the scenes -------------------------------------------------------------------------------------------------------
  /** Worker Folks' Elder for I.2, a Folk aboard for I.4: a name, or undefined (no Folks, none such). */
  const elderName = () => { try { const e = (state.folksGuarded ? state.folksApi?.() : undefined)?.elders?.(); return Array.isArray(e) && e.length > 0 ? e[0].name : undefined; } catch { return undefined; } };
  const folkAboard = () => { try { return state.crew?.list?.()?.[0]?.name; } catch { return undefined; } };
  /** A step's scene, as lines: its text, and the Folks line where one fits. */
  const sceneLines = (id) => {
    const lines = t(`MOD_VOY_STORY_${up(id)}_DONE`).split('\n');
    if (id === 'i2') { const n = elderName(); lines.push(n === undefined ? t('MOD_VOY_STORY_I2_WITNESS') : t('MOD_VOY_STORY_I2_ELDER', { name: n })); }
    if (id === 'i4') { const n = folkAboard(); lines.splice(1, 0, n === undefined ? t('MOD_VOY_STORY_I4_WINDOW') : t('MOD_VOY_STORY_I4_FOLK', { name: n })); }
    // II.2: Bess's word on each supply left, before the tally.
    if (id === 'ii2') lines.unshift(...(story()?.parcel ?? []).map((k) => t(`MOD_VOY_STORY_II2_${up(k)}`)));
    // III.2: Vane's greeting for a captain who has beaten him.
    if (id === 'iii2' && story()?.hat === true) lines.unshift(t('MOD_VOY_STORY_III2_HAT'));
    // III.5: who mounts the signed ticket, after Mara signs (the first line).
    if (id === 'iii5') { const n = elderName(); lines.splice(1, 0, n === undefined ? t('MOD_VOY_STORY_III5_TICKET') : t('MOD_VOY_STORY_III5_ELDER', { name: n })); }
    return lines;
  };
  /** An act's step done: its scene in a popup, once nothing else is open. */
  const scene = (id) => {
    const title = t(`MOD_VOY_STORY_${up(id)}_TITLE`);
    state.whenNoModal?.(() => {
      try {
        const got = rewardText(id);
        SwalLocale.fire({
          didRender: state.popupDidRender,
          title: esc(title),
          imageUrl: iconUrl, ...helpLayout.MSG_IMAGE,
          width: helpLayout.HELP_WIDTH,
          html: helpLayout.helpHtml([
            { body: sceneLines(id).map((l) => ({ html: esc(l), cls: 'voyage-story-line' })) },
            ...(got === '' ? [] : [{ head: t('MOD_VOY_STORY_GOT'), body: [{ html: got }] }]),
          ], { notice: true }),
          confirmButtonText: t('MOD_VOY_BUTTON_GOT_IT'),
          customClass: swalClass({ popup: 'voyage-ui', confirmButton: 'btn btn-success m-1' }),
        });
      } catch (e) { log('story scene failed', e); }
    });
  };

  // ---- rewards in words ------------------------------------------------------------------------------------------------
  const cardName = (id) => { try { return t(`MOD_VOY_CARD_${up(id)}`); } catch { return id; } };
  /** A step's rewards: each its icon, then its name (the shared item pattern), joined. */
  const rewardText = (id, cls = 'voyage-story-got') => S.grantsFor(story() ?? S.defaultStory(), id).map(spareFor).map((g) => {
    if (g.item !== undefined) {
      const item = game.items.getObjectByID(g.item);
      return item === undefined ? '' : `<span class="${cls}"><img src="${item.media}" alt="">${esc(numberWithCommas(g.n))} ${esc(item.name)}</span>`;
    }
    if (g.gp !== undefined) return `<span class="${cls}"><img src="${game.gp.media}" alt="">${esc(numberWithCommas(g.gp))} ${esc(game.gp.name)}</span>`;
    if (g.card !== undefined) return `<span class="${cls}"><i class="fa fa-clone" aria-hidden="true"></i>${esc(t('MOD_VOY_STORY_REWARD_CARD', { card: cardName(g.card) }))}</span>`;
    if (g.chart !== undefined) return `<span class="${cls}"><i class="fa fa-map" aria-hidden="true"></i>${esc(t('MOD_VOY_STORY_REWARD_CHART', { place: placeName(g.chart) }))}</span>`;
    if (g.yard !== undefined) return `<span class="${cls}"><img src="${game.gp.media}" alt="">${esc(t('MOD_VOY_STORY_REWARD_YARD', { gp: numberWithCommas(g.yard) }))}</span>`;
    if (g.keeper !== undefined) {
      // The title, and its pace only while it saves something: timed travel on, the gear below its cap.
      const n = keeperSaves(g.keeper);
      // A wide bracket ("（…）" in Chinese and Japanese) takes no space before it.
      const said = n <= 0 ? '' : t(n === 1 ? 'MOD_VOY_STORY_KEEPER_PACE_ONE' : 'MOD_VOY_STORY_KEEPER_PACE', { n: `${n}` });
      const pace = said === '' ? '' : `${said.startsWith('（') ? '' : ' '}${esc(said)}`;
      return `<span class="${cls}"><i class="fa fa-award" aria-hidden="true"></i>${esc(t('MOD_VOY_STORY_KEEPER'))}${pace}</span>`;
    }
    return '';
  }).filter((x) => x !== '').join(' ');

  /** Points of travel pace Keeper of a Berth would add now (before it is earned) or adds (after): 0 at the cap or untimed. */
  const keeperSaves = (pts) => {
    try {
      if (state.timed?.() !== true) return 0;
      const cap = 25;
      // The gear's own points, without the title's (the modifier table, as gear.mjs reads it before adding them).
      const gear = Math.min(cap, Math.max(0, game.combat?.player?.modifiers?.getValue('voyage:paceCut', ModifierQuery.EMPTY) ?? 0));
      return Math.max(0, Math.min(cap, gear + pts) - gear);
    } catch { return 0; }
  };

  // ---- the goal line ---------------------------------------------------------------------------------------------------
  const goal = (id) => {
    if (id === 'i4') return t('MOD_VOY_STORY_I4_GOAL', { from: placeName(S.KIT.from), to: placeName(S.KIT.to) });
    if (S.ACT2.includes(id) || S.ACT3.includes(id)) return t(`MOD_VOY_STORY_${up(id)}_GOAL`);
    if (S.PLACES[id] !== undefined) return t(`MOD_VOY_STORY_${up(id)}_GOAL`, { place: placeName(S.PLACES[id]) });
    return t(`MOD_VOY_STORY_${up(id)}_GOAL`);
  };

  // ---- the pill (the Voyage page, under the skill's header) ------------------------------------------------------------
  const levelPct = (level) => {
    const sk = skill();
    try { const a = exp.levelToXP(sk.level); const b = exp.levelToXP(level); return b > a ? Math.max(0, Math.min(100, ((sk.xp - a) / (b - a)) * 100)) : 100; } catch { return 0; }
  };
  /** The step shown now in a line: its text, and the bar and count when it has progress. */
  const pillParts = (p) => {
    let text;
    let pct;
    let count = '';
    if (p.kind === 'week') {
      text = t('MOD_VOY_STORY_PILL_WEEK', { n: `${p.n}`, of: `${p.of}`, title: t(`MOD_VOY_STORY_${up(p.id)}_TITLE`) });
      if (p.need > 1) { pct = (p.prog / p.need) * 100; count = `${p.prog} / ${p.need}`; }
    } else if (p.kind === 'act') {
      text = t(p.act === 3 ? 'MOD_VOY_STORY_PILL_ACT3' : p.act === 2 ? 'MOD_VOY_STORY_PILL_ACT2' : 'MOD_VOY_STORY_PILL_ACT', { title: t(`MOD_VOY_STORY_${up(p.id)}_TITLE`) });
    } else if (p.act === 3) {
      // Act III's door: the level (with its bar), then a brig.
      const levelShort = (skill()?.level ?? 0) < p.level;
      text = levelShort ? t('MOD_VOY_STORY_PILL_WAIT3', { level: `${p.level}` }) : t('MOD_VOY_STORY_PILL_WAIT3_BOAT');
      if (levelShort) pct = levelPct(p.level);
    } else if (p.act === 2) {
      // Act II's door: the level (with its bar), then the longboat, then the home board.
      const levelShort = (skill()?.level ?? 0) < p.level;
      text = levelShort ? t('MOD_VOY_STORY_PILL_WAIT2', { level: `${p.level}` }) : hull() < p.hull ? t('MOD_VOY_STORY_PILL_WAIT2_BOAT') : t('MOD_VOY_STORY_PILL_WAIT2_BOARD');
      if (levelShort) pct = levelPct(p.level);
    } else {
      // The level first (with its bar); with the level reached, the boat.
      const levelShort = (skill()?.level ?? 0) < p.level;
      text = t(levelShort || hull() >= p.hull ? 'MOD_VOY_STORY_PILL_WAIT' : 'MOD_VOY_STORY_PILL_WAIT_BOAT', { level: `${p.level}` });
      if (levelShort) pct = levelPct(p.level);
    }
    const bar = pct === undefined ? '' : `<span class="voyage-head-bar" aria-hidden="true"><i style="width: ${Math.round(pct)}%"></i></span>`;
    const num = count === '' ? '' : `<span class="font-w600 voyage-head-pill-pct">${esc(count)}</span>`;
    return { text, bar, num };
  };
  const pillHtml = () => {
    const s = story();
    if (s === undefined) return '';
    const p = S.pill(s, now());
    if (p === null) return '';
    const { text, bar, num } = pillParts(p);
    return `<button type="button" class="voyage-head-pill voyage-story-pill" data-voyage-story="open"><i class="fa fa-book-open" aria-hidden="true"></i>`
      + `<span class="voyage-head-pill-text">${esc(text)}</span>${bar}${num}</button>`;
  };
  /**
   * The story's card in the empty room under the Compass (the user, 18 Dec 2026: "use this place for story-related
   * info"): the step shown now, its line from the book, what to do and how far, what it pays, and the way to the book.
   */
  const cardHtml = () => {
    const s = story();
    if (s === undefined) return '';
    const p = S.pill(s, now());
    if (p === null) return '';
    const { text, bar, num } = pillParts(p);
    const prog = bar + num === '' ? '' : `<span class="voyage-story-card-prog">${bar}${num}</span>`; // the bar and its count wrap as one
    let body;
    if (p.kind === 'wait') {
      // Act II's shut board: what opens it.
      const line = p.act === 2 && (skill()?.level ?? 0) >= p.level && hull() >= p.hull && !p.board ? `<p class="voyage-story-card-line">${esc(t('MOD_VOY_STORY_BOARD_LINE'))}</p>` : '';
      body = (prog === '' ? '' : `<div class="voyage-story-card-goal">${prog}</div>`) + line;
    } else {
      const got = rewardText(p.id);
      body = `<p class="voyage-story-card-hook">${esc(t(`MOD_VOY_STORY_${up(p.id)}_HOOK`))}</p>`
        + `<div class="voyage-story-card-goal"><span class="voyage-story-card-what">${esc(goal(p.id))}</span>${prog}</div>`
        + (p.id === 'i4' && kitAboard() ? `<p class="voyage-story-card-line">${esc(t('MOD_VOY_STORY_KIT_ABOARD'))}</p>` : '')
        + (p.id === 'iii4' && maraAboard() ? `<p class="voyage-story-card-line">${esc(t('MOD_VOY_STORY_III4_ABOARD'))}</p>` : '')
        + (got === '' ? '' : `<div class="voyage-story-card-pays"><span class="voyage-story-pays">${esc(t('MOD_VOY_STORY_PAYS'))}</span>${got}</div>`);
    }
    return '<div class="voyage-section voyage-story-card">'
      + `<div class="voyage-story-card-book"><i class="fa fa-book-open" aria-hidden="true"></i>${esc(t('MOD_VOY_STORY_TITLE'))}</div>`
      + `<div class="voyage-story-card-title">${esc(text)}</div>${body}`
      + `<div class="voyage-story-card-foot">${p.kind === 'act' && planTarget(p.id) !== undefined && state.planner?.open?.() === true ? `<button type="button" class="btn btn-sm btn-outline-info" data-voyage-story="plan">${esc(t('MOD_VOY_PLACES_PLAN'))}</button>` : ''}<button type="button" class="btn btn-sm btn-outline-info" data-voyage-story="open">${esc(t('MOD_VOY_STORY_OPEN'))}</button></div>`
      + '</div>';
  };
  /** Where Act III's step shown now is played, for the planner: { name, q, r }, or undefined. */
  const planTarget = (id) => {
    const poi = (p) => { const h = POI.get(p); return h === undefined ? undefined : { name: placeName(p), q: h.q, r: h.r }; };
    if (id === 'iii1') return poi(S.PLACES3.iii1);
    if (id === 'iii2') return { name: t('MOD_VOY_STORY_PICKET'), ...S.PICKET };
    if (id === 'iii3') return { name: t('MOD_VOY_STORY_WATCH'), ...S.WATCH };
    if (id === 'iii4') return maraAboard() ? poi(S.MARA.to) : { name: t('MOD_VOY_STORY_WATCH'), ...S.WATCH };
    if (id === 'iii5') return poi(S.PLACES3.iii5);
    return undefined;
  };
  /** The card's Plan: the planner set for the step's place. */
  const planStep = () => {
    try {
      const s = story();
      const id = s === undefined ? null : S.act3Step(s, now());
      const to = id === null ? undefined : planTarget(id);
      if (to !== undefined) state.planner?.planTo?.({ name: to.name, media: iconUrl, hexes: [{ q: to.q, r: to.r }] });
    } catch (e) { log('story plan failed', e); }
  };
  // From the card the book opens at the pages being written, wherever it was last turned to.
  // Once Act I has begun, the act being played is the latest spread's right page (on a phone, the page shown first).
  const openBook = () => { bookAt = null; try { state.journal?.open?.({ tab: 'story', right: story()?.open1 === true }); } catch (e) { log('story book failed', e); } };

  // ---- the Journal's Story tab -----------------------------------------------------------------------------------------
  const PAST = { hist: 'MOD_VOY_STORY_PAST_HIST', skip: 'MOD_VOY_STORY_PAST_SKIP', off: 'MOD_VOY_STORY_PAST_OFF' };
  const stepHtml = (row, n) => {
    const { id, state: st } = row;
    const title = `<h3 class="vj-h3 voyage-story-head"><span class="voyage-story-n">${n}</span>${esc(t(`MOD_VOY_STORY_${up(id)}_TITLE`))}`
      + (st === 'done' ? `<i class="fa fa-check voyage-story-tick" aria-label="${esc(t('MOD_VOY_STORY_DONE_MARK'))}"></i>` : '') + '</h3>';
    if (st === 'later') return `<div class="voyage-story-step vj-faint">${title}</div>`;
    if (st === 'past') return `<div class="voyage-story-step">${title}<p class="vj-p vj-faint">${esc(t(PAST[row.how] ?? PAST.skip))}</p></div>`;
    if (st === 'ready') return `<div class="voyage-story-step">${title}<p class="vj-p vj-faint">${esc(t('MOD_VOY_STORY_READY'))}</p></div>`;
    if (st === 'done') return `<div class="voyage-story-step">${title}${sceneLines(id).map((l) => `<p class="vj-p">${esc(l)}</p>`).join('')}</div>`;
    // The step shown now: its line from the book, what to do, how far, and what it pays.
    const s = story();
    const need = S.NEED[id];
    const raw = s?.prog?.[id] ?? 0;
    const prog = id === 'p2' ? (raw & S.FOOD ? 1 : 0) + (raw & S.FUEL ? 1 : 0) : raw;
    const got = rewardText(id, 'vj-cost');
    return `<div class="voyage-story-step voyage-story-now">${title}`
      + `<p class="vj-p voyage-story-hook">${esc(t(`MOD_VOY_STORY_${up(id)}_HOOK`))}</p>`
      + `<p class="vj-p voyage-story-goal">${esc(goal(id))}${need > 1 ? ` <span class="voyage-story-count">${prog} / ${need}</span>` : ''}</p>`
      + (id === 'i4' && kitAboard() ? `<p class="vj-p">${esc(t('MOD_VOY_STORY_KIT_ABOARD'))}</p>` : '')
      + (id === 'iii4' && maraAboard() ? `<p class="vj-p">${esc(t('MOD_VOY_STORY_III4_ABOARD'))}</p>` : '')
      + (got === '' ? '' : `<p class="vj-p vj-costs"><span class="voyage-story-pays">${esc(t('MOD_VOY_STORY_PAYS'))}</span>${got}</p>`)
      + '</div>';
  };
  /** The book's spread: null shows the latest two pages, a number the pages from that one. */
  let bookAt = null;
  const need = (ok, text) => `<p class="vj-p voyage-story-need${ok ? ' voyage-story-need-ok' : ''}"><i class="fa ${ok ? 'fa-check' : 'fa-circle'} mr-2" aria-hidden="true"></i>${esc(text)}</p>`;
  /** Act II's page: its door while shut, else its steps. */
  const act2Page = (h, s, c, l) => {
    let html = h.runningHead(t('MOD_VOY_JOURNAL_TAB_STORY'), t('MOD_VOY_STORY_TITLE')) + `<h2 class="vj-h1">${esc(t('MOD_VOY_STORY_ACT2'))}</h2>`;
    if (l.act2.length === 0) {
      return html + `<p class="vj-p vj-faint">${esc(t('MOD_VOY_STORY_ACT2_NEEDS'))}</p>`
        + need(c.level >= S.ACT2_LEVEL, t('MOD_VOY_STORY_NEED_LEVEL', { level: `${S.ACT2_LEVEL}` }))
        + need(c.hull >= S.ACT2_HULL, t('MOD_VOY_STORY_NEED_LONGBOAT'))
        + need(c.board, t('MOD_VOY_STORY_NEED_BOARD'));
    }
    html += l.act2.map((row, i) => stepHtml(row, `${i + 1}`)).join('');
    return html;
  };
  /** Act III's page: its door while shut, else its steps. Book One ends on its last scene, with nothing after. */
  const act3Page = (h, s, c, l) => {
    const html = h.runningHead(t('MOD_VOY_JOURNAL_TAB_STORY'), t('MOD_VOY_STORY_TITLE')) + `<h2 class="vj-h1">${esc(t('MOD_VOY_STORY_ACT3'))}</h2>`;
    if (l.act3.length === 0) {
      return html + `<p class="vj-p vj-faint">${esc(t('MOD_VOY_STORY_ACT3_NEEDS'))}</p>`
        + need(c.level >= S.ACT3_LEVEL, t('MOD_VOY_STORY_NEED_LEVEL', { level: `${S.ACT3_LEVEL}` }))
        + need(c.hull >= S.ACT3_HULL, t('MOD_VOY_STORY_NEED_BRIG'));
    }
    return html + l.act3.map((row, i) => stepHtml(row, `${i + 1}`)).join('');
  };
  /** How many pages the book has now: the week and Act I, then Act II's once Act I is done, Act III's after Act II. */
  const pageCount = (s) => 2 + (s?.st?.i4 === 'paid' ? 1 : 0) + (s?.st?.ii5 === 'paid' ? 1 : 0);
  /** The spread: two of the book's pages (the week, Act I, Act II once Act I is done). `h` is the book's own helpers (journal.mjs). */
  const spread = (h) => {
    const s = story();
    if (s === undefined) return { left: h.empty('MOD_VOY_JOURNAL_ENTRY_NONE'), right: '' };
    const c = now();
    const l = S.ledger(s, c);
    const weekRecap = s.st.p7 === 'paid' || S.weekClosed(s) ? `<p class="vj-p voyage-story-recap">${esc(t('MOD_VOY_STORY_RECAP_WEEK'))}</p>` : '';
    // On a phone the book shows one page at a time: a turn to Act I's page, and back.
    const skipBtn = S.weekClosed(s) ? '' : `<button type="button" class="vj-btn" data-vj-story="skip">${esc(t('MOD_VOY_STORY_SKIP'))}</button>`;
    const weekPage = h.runningHead(t('MOD_VOY_JOURNAL_TAB_STORY'), t('MOD_VOY_STORY_TITLE'))
      + `<h2 class="vj-h1">${esc(t('MOD_VOY_STORY_WEEK'))}</h2>` + weekRecap
      + l.week.map((row, i) => stepHtml(row, `${i + 1}`)).join('');
    let right = h.runningHead(t('MOD_VOY_JOURNAL_TAB_STORY'), t('MOD_VOY_STORY_TITLE')) + `<h2 class="vj-h1">${esc(t('MOD_VOY_STORY_ACT1'))}</h2>`;
    if (l.act1.length === 0) {
      // The shut door: what opens it, each with a tick once it is so.
      right += `<p class="vj-p vj-faint">${esc(t('MOD_VOY_STORY_ACT1_NEEDS'))}</p>`
        + need(s.st.p6 !== undefined || s.skip, t('MOD_VOY_STORY_NEED_DAY6'))
        + need(c.level >= S.ACT1_LEVEL, t('MOD_VOY_STORY_NEED_LEVEL', { level: `${S.ACT1_LEVEL}` }))
        + need(c.hull >= S.ACT1_HULL, t('MOD_VOY_STORY_NEED_BOAT'));
    } else {
      const recap = s.st.i4 === 'paid' ? 'MOD_VOY_STORY_RECAP_I4' : s.st.i2 === 'paid' ? 'MOD_VOY_STORY_RECAP_I2' : undefined;
      if (recap !== undefined) right += `<p class="vj-p voyage-story-recap">${esc(t(recap))}</p>`;
      right += l.act1.map((row, i) => stepHtml(row, `${i + 1}`)).join('');
    }
    // The pages in order; Act II's once Act I is done. Two show at a time; on a phone one, with its turns.
    const pages = [weekPage, right];
    if (s.st.i4 === 'paid') pages.push(act2Page(h, s, c, l));
    if (s.st.ii5 === 'paid') pages.push(act3Page(h, s, c, l));
    const last = pages.length - 2;
    const at = Math.max(0, Math.min(last, bookAt ?? last));
    const turnTo = (dir) => `<button type="button" class="vj-turn" data-vj-story="${dir > 0 ? 'next' : 'prev'}">${dir < 0 ? '<span aria-hidden="true">‹</span>&nbsp;' : ''}${esc(t(dir > 0 ? 'MOD_VOY_JOURNAL_TURN' : 'MOD_VOY_JOURNAL_TURN_BACK'))}${dir > 0 ? '&nbsp;<span aria-hidden="true">›</span>' : ''}</button>`;
    const phoneTurn = `<button type="button" class="vj-turn vj-one-only" data-vj-story="right">${esc(t('MOD_VOY_JOURNAL_TURN'))}&nbsp;<span aria-hidden="true">›</span></button>`;
    const phoneBack = `<button type="button" class="vj-turn vj-one-only vj-one-back" data-vj-story="left"><span aria-hidden="true">‹</span>&nbsp;${esc(t('MOD_VOY_JOURNAL_TURN_BACK'))}</button>`;
    const left = pages[at] + `<div class="vj-foot vj-foot-end">${at > 0 ? turnTo(-1) : ''}${phoneTurn}${at === 0 ? skipBtn : ''}</div>`;
    const rightPage = phoneBack + pages[at + 1] + (at < last ? `<div class="vj-foot vj-foot-end">${turnTo(1)}</div>` : '');
    return { left, right: rightPage };
  };
  /** A click in the Story tab: true when it was ours. */
  const bookClick = (el, redraw, showPage) => {
    const b = el.closest('[data-vj-story]');
    if (b === null) return false;
    const act = b.dataset.vjStory;
    if (act === 'skip') askSkip(redraw);
    else if (act === 'right' || act === 'left') showPage?.(act === 'right' ? '.vj-right' : '.vj-left');
    else if (act === 'next' || act === 'prev') {
      // A spread's turn: the next pair shows its new page (the right one going on, the left one going back).
      const s = story();
      const pages = pageCount(s);
      const cur = Math.max(0, Math.min(pages - 2, bookAt ?? pages - 2));
      bookAt = Math.max(0, Math.min(pages - 2, cur + (act === 'next' ? 1 : -1)));
      redraw?.();
      showPage?.(act === 'next' ? '.vj-right' : '.vj-left');
    }
    return true;
  };
  const askSkip = (redraw) => {
    try {
      SwalLocale.fire({
        didRender: state.popupDidRender,
        title: esc(t('MOD_VOY_STORY_SKIP_TITLE')),
        html: helpLayout.msgHtml([esc(t('MOD_VOY_STORY_SKIP_BODY', { level: `${S.ACT1_LEVEL}` }))]),
        showCancelButton: true,
        confirmButtonText: t('MOD_VOY_STORY_SKIP_YES'),
        cancelButtonText: t('MOD_VOY_STORY_SKIP_NO'),
        customClass: swalClass({ ...SWAL_CLASS, confirmButton: 'btn btn-warning m-1' }),
      }).then((r) => {
        if (!r.isConfirmed) return;
        const s = story();
        if (s === undefined) return;
        put(S.skipWeek(s));
        settle();
        changed();
        redraw?.();
      });
    } catch (e) { log('story skip failed', e); }
  };

  // ---- the Here panel's Story row ---------------------------------------------------------------------------------------
  const storyBtn = (act, cls, label, attrs = '') => `<button type="button" class="btn btn-sm ${cls} voyage-row-btn voyage-story-btn" data-story-act="${act}"${attrs}>${esc(label)}</button>`;
  const lab = () => `<span class="voyage-here-label">${esc(t('MOD_VOY_STORY_LABEL'))}</span> `;
  /** Why Kit can't come aboard now ('' when he can). */
  const kitWhy = () => state.tasks?.storyWhy?.(S.KIT.from) ?? t('MOD_VOY_STORY_KIT_NOT_HERE');
  const panelHtml = () => {
    const s = story();
    if (s === undefined) return '';
    const act3 = act3Row(s);
    if (act3 !== '') return act3;
    const act2 = act2Row(s);
    if (act2 !== '') return act2;
    const step = S.act1Step(s, now());
    const here = placeHere();
    if (step === 'i2' && here === S.PLACES.i2) {
      return `<div class="voyage-here-ship voyage-story-here"><span>${lab()}${esc(t('MOD_VOY_STORY_I2_ROW'))}</span>${storyBtn('tickets', 'btn-success', t('MOD_VOY_STORY_I2_ACT'))}</div>`;
    }
    if (step === 'i4' && here === S.KIT.from && !kitAboard()) {
      const why = kitWhy();
      const text = t('MOD_VOY_STORY_KIT_ROW', { place: placeName(S.KIT.to) });
      const btn = why === ''
        ? storyBtn('kit', 'btn-success', t('MOD_VOY_TASK_TAKE'))
        : storyBtn('kit', 'btn-outline-secondary disabled', t('MOD_VOY_TASK_TAKE'), ` aria-disabled="true" title="${esc(why)}"`);
      return `<div class="voyage-here-ship voyage-story-here"><span>${lab()}${esc(text)}</span>${btn}</div>`;
    }
    return '';
  };
  const panelClick = (btn) => {
    const act = btn.dataset.storyAct;
    if (act3Click(act)) return;
    if (act2Click(act)) return;
    if (act === 'tickets') { note({ k: 'tickets', poi: placeHere() }); return; }
    if (act === 'kit') {
      const why = kitWhy();
      if (why !== '') { try { game.notifications.createErrorNotification('voyage:story', why); } catch {} return; }
      const h = POI.get(S.KIT.to);
      const ok = state.tasks?.takeStory?.({ id: S.KIT.id, k: 'pass', name: S.KIT.name, poi: S.KIT.to, q: h.q, r: h.r, hexes: 0, gp: 0, xp: 0 }, S.KIT.from);
      if (ok === true) { put(S.setPass(story(), S.KIT.id)); changed(); }
    }
  };
  const kitAboard = () => state.tasks?.cur?.()?.id === S.KIT.id;
  const maraAboard = () => state.tasks?.cur?.()?.id === S.MARA.id;

  // ---- Act III: the Here rows -------------------------------------------------------------------------------------------
  /** Why Mara can't come aboard now ('' when she can): the board's own rules (one task, the wait, a berth). */
  const maraWhy = () => state.tasks?.storyWhy?.(null) ?? t('MOD_VOY_STORY_KIT_NOT_HERE');
  /** Act III's row on the hex you stand on, or ''. */
  const act3Row = (s) => {
    const step = S.act3Step(s, now());
    if (step === null) return '';
    const row = (text, btn) => `<div class="voyage-here-ship voyage-story-here"><span>${lab()}${esc(text)}</span>${btn}</div>`;
    if (step === 'iii2' && aboardAt(S.PICKET)) return row(t('MOD_VOY_STORY_III2_ROW'), storyBtn('promise', 'btn-success', t('MOD_VOY_STORY_III2_ACT')));
    if (step === 'iii4' && aboardAt(S.WATCH) && !maraAboard()) {
      const why = maraWhy();
      const fare = state.tasks?.storyFare?.(S.MARA, S.WATCH);
      const text = t('MOD_VOY_STORY_III4_ROW', { gp: numberWithCommas(fare?.gp ?? 0) });
      return row(text, why === '' && fare !== undefined ? storyBtn('mara', 'btn-success', t('MOD_VOY_TASK_TAKE'))
        : storyBtn('mara', 'btn-outline-secondary disabled', t('MOD_VOY_TASK_TAKE'), ` aria-disabled="true" title="${esc(why === '' ? t('MOD_VOY_STORY_III4_UNKNOWN') : why)}"`));
    }
    if (step === 'iii5' && placeHere() === S.PLACES3.iii5) {
      return row(t('MOD_VOY_STORY_III5_ROW'), sailing() ? storyBtn('sign', 'btn-outline-secondary disabled', t('MOD_VOY_STORY_III5_ACT'), ` aria-disabled="true" title="${esc(t('MOD_VOY_STORY_III5_STOP'))}"`)
        : storyBtn('sign', 'btn-success', t('MOD_VOY_STORY_III5_ACT')));
    }
    return '';
  };
  /** A click on Act III's row: true when it was one of its buttons. */
  const act3Click = (act) => {
    const s = story();
    const step = s === undefined ? null : S.act3Step(s, now());
    const err = (text) => { try { game.notifications.createErrorNotification('voyage:story', text); } catch {} };
    if (act === 'promise') {
      if (step === 'iii2' && aboardAt(S.PICKET)) note({ k: 'promise', hat: (state.encounters?.rivalView?.()?.wins ?? 0) > 0 });
      return true;
    }
    if (act === 'mara') {
      if (step !== 'iii4' || !aboardAt(S.WATCH)) return true;
      const why = maraWhy();
      if (why !== '') { err(why); return true; }
      if (state.tasks?.takeStoryFare?.(S.MARA, S.WATCH) === true) { changed(); try { state.herePanel?.render?.(); } catch {} }
      return true;
    }
    if (act === 'sign') {
      if (step !== 'iii5' || placeHere() !== S.PLACES3.iii5) return true;
      if (sailing()) { err(t('MOD_VOY_STORY_III5_STOP')); return true; }
      note({ k: 'sign' });
      return true;
    }
    return false;
  };

  // ---- Act II: the Here rows and their popups ---------------------------------------------------------------------------
  const bankOf = (id) => { try { const it = game.items.getObjectByID(id); return it === undefined ? 0 : game.bank.getQty(it); } catch { return 0; } };
  const itemOf = (id) => { try { return game.items.getObjectByID(id); } catch { return undefined; } };
  const itemHtml = (id, n) => { const it = itemOf(id); return `<span class="voyage-story-got">${it === undefined ? '' : `<img src="${it.media}" alt="">`}<b>${esc(numberWithCommas(n))}</b> ${esc(it?.name ?? id)}</span>`; };
  const take = (id, n) => { const it = itemOf(id); if (it !== undefined && n > 0) game.bank.removeItemQuantity(it, n, false); };
  const SPEC = { id: S.GRATE.id, item: '', from: S.GRATE.from, to: S.GRATE.to };
  const grateSpec = (s) => ({ ...SPEC, item: S.METALS[s.grate]?.item ?? '' });
  const crateHeld = () => state.cargo?.hasRun?.(S.GRATE.id) === true;
  const tinHeld = () => state.treasure?.held?.().some((m) => m.id === S.TIN.id) === true;
  /** Act II's row on the hex you stand on, or ''. */
  const act2Row = (s) => {
    const step = S.act2Step(s, now());
    if (step === null) return '';
    const here = placeHere();
    const row = (text, btn) => `<div class="voyage-here-ship voyage-story-here"><span>${lab()}${esc(text)}</span>${btn}</div>`;
    if (step === 'ii1' && here === S.GRATE.from && !crateHeld()) {
      if (s.grate === null) return row(t('MOD_VOY_STORY_II1_ROW'), storyBtn('bill', 'btn-success', t('MOD_VOY_STORY_II1_ACT')));
      const why = state.cargo?.storyWhy?.(grateSpec(s)) ?? '';
      const text = t('MOD_VOY_STORY_II1_ROW_CRATE', { item: itemOf(S.METALS[s.grate].item)?.name ?? '' });
      return row(text, why === '' ? storyBtn('crate', 'btn-success', t('MOD_VOY_STORY_II1_LOAD'))
        : storyBtn('crate', 'btn-outline-secondary disabled', t('MOD_VOY_STORY_II1_LOAD'), ` aria-disabled="true" title="${esc(why)}"`));
    }
    if (step === 'ii2' && here === S.PLACES2.ii2) return row(t('MOD_VOY_STORY_II2_ROW'), storyBtn('parcel', 'btn-success', t('MOD_VOY_STORY_II2_ACT')));
    if (step === 'ii3' && here === S.PLACES2.ii2 && !tinHeld()) return row(t('MOD_VOY_STORY_II3_ROW'), storyBtn('tin', 'btn-success', t('MOD_VOY_STORY_II3_ACT')));
    if (step === 'ii4' && onHex(S.BEACH)) return row(t('MOD_VOY_STORY_II4_ROW'), storyBtn('rocks', 'btn-success', t('MOD_VOY_STORY_II4_ACT')));
    if (step === 'ii5' && onHex(S.WRECK) && hull() >= S.ACT2_HULL) return row(t('MOD_VOY_STORY_II5_ROW'), storyBtn('wreck', 'btn-success', t('MOD_VOY_STORY_II5_ACT')));
    return '';
  };
  /** A click on Act II's row: true when it was one of its buttons. */
  const act2Click = (act) => {
    if (act === 'bill') { billPopup(); return true; }
    if (act === 'crate') {
      const s = story();
      if (s?.grate == null) return true;
      const why = state.cargo?.storyWhy?.(grateSpec(s)) ?? '';
      if (why !== '') { try { game.notifications.createErrorNotification('voyage:story', why); } catch {} return true; }
      if (state.cargo?.takeStory?.(grateSpec(s)) === true) changed();
      return true;
    }
    if (act === 'parcel') { parcelPopup(); return true; }
    if (act === 'tin') { giveTin(); return true; }
    if (act === 'rocks') { rocksPopup(); return true; }
    if (act === 'wreck') { wreckPopup(); return true; }
    return false;
  };
  /** A popup of rows, each a band with its words and a button; `wire` gets the popup's element. */
  /** The rows' buttons (and an "Aboard" in a button's place) share one width, the widest one's, so they stand in a column. */
  const evenBtns = (el) => {
    try {
      const bs = [...el.querySelectorAll('.voyage-story-pick .d-flex > div + *')].filter((b) => b.offsetParent !== null);
      for (const b of bs) b.style.minWidth = '';
      if (matchMedia('(max-width: 575.98px)').matches) return; // on a phone each takes its own full line (css)
      const w = Math.max(0, ...bs.map((b) => b.getBoundingClientRect().width));
      for (const b of bs) b.style.minWidth = `${Math.ceil(w)}px`;
    } catch {}
  };
  const rowsPopup = ({ title, intro, rows, confirm, wire, onConfirm }) => {
    try {
      SwalLocale.fire({
        didRender: (el) => { try { state.popupDidRender?.(el); } catch {} wire?.(el); evenBtns(el); },
        // At render the popup is not laid out yet: the widths are measured once it shows.
        didOpen: (el) => evenBtns(el),
        title: esc(title),
        imageUrl: iconUrl, ...helpLayout.MSG_IMAGE,
        width: helpLayout.HELP_WIDTH,
        html: `<div class="voyage-help-body">${intro === '' ? '' : `<p class="voyage-help-p voyage-story-line">${intro}</p>`}<div class="voyage-story-rows">${rows}</div></div>`,
        showConfirmButton: confirm !== undefined,
        ...(confirm === undefined ? {} : { confirmButtonText: confirm }),
        showCancelButton: true,
        cancelButtonText: t('MOD_VOY_OUTPOST_CANCEL'),
        customClass: swalClass(SWAL_CLASS),
      }).then((r) => { if (r.isConfirmed) onConfirm?.(); });
    } catch (e) { log('story popup failed', e); }
  };
  const pickRow = (inner, btn) => `<div class="voyage-section voyage-map-pick-row voyage-story-pick text-left"><div class="d-flex justify-content-between align-items-center"><div>${inner}</div>${btn}</div></div>`;
  const haveLine = (n, short) => `<small class="d-block ${short ? 'text-danger' : 'text-muted'}">${esc(t('MOD_VOY_STORY_HAVE', { n: numberWithCommas(n) }))}</small>`;

  /** II.1: the smith's bill. One metal: the yard's share out of the bank now, the crate loaded for Beacon Port. */
  const billPopup = () => {
    const rows = Object.entries(S.METALS).map(([key, m]) => {
      const all = m.yard + S.GRATE.crate;
      const have = bankOf(m.item);
      const ok = have >= all;
      const btn = ok ? `<button type="button" class="btn btn-sm btn-success voyage-story-pickbtn" data-metal="${key}">${esc(t('MOD_VOY_STORY_II1_CHOOSE'))}</button>`
        : `<button type="button" class="btn btn-sm btn-outline-secondary disabled voyage-story-pickbtn" aria-disabled="true" data-metal="${key}">${esc(t('MOD_VOY_STORY_II1_CHOOSE'))}</button>`;
      return pickRow(`${itemHtml(m.item, all)}<small class="d-block text-muted">${esc(t('MOD_VOY_STORY_II1_SPLIT', { yard: numberWithCommas(m.yard), crate: `${S.GRATE.crate}` }))}</small>${haveLine(have, !ok)}`, btn);
    }).join('');
    rowsPopup({
      title: t('MOD_VOY_STORY_II1_BILL_TITLE'), intro: esc(t('MOD_VOY_STORY_II1_BILL')), rows,
      wire: (el) => {
        for (const b of el.querySelectorAll('[data-metal]')) b.addEventListener('click', () => {
          const key = b.dataset.metal;
          const m = S.METALS[key];
          // Once only: a second press on the closing popup would hand the yard its share again.
          if (story()?.grate != null) return;
          if (bankOf(m.item) < m.yard + S.GRATE.crate) { try { game.notifications.createErrorNotification('voyage:story', t('MOD_VOY_STORY_SHORT')); } catch {} return; }
          const why = state.cargo?.storyWhy?.({ ...SPEC, item: m.item }) ?? '';
          if (why !== '') { try { game.notifications.createErrorNotification('voyage:story', why); } catch {} return; }
          try { Swal.close(); } catch {}
          take(m.item, m.yard);
          put(S.setGrate(story(), key));
          state.cargo?.takeStory?.({ ...SPEC, item: m.item });
          log(`story: the yard took ${m.yard} ${m.item}`);
          changed();
          try { state.herePanel?.render?.(); } catch {}
        });
      },
    });
  };

  /** II.2: the relief parcel, two different supplies out of the bank. */
  const parcelPopup = () => {
    const haveOf = (o) => Object.fromEntries(o.items.map((id) => [id, bankOf(id)]));
    const allHave = () => Object.fromEntries(Object.values(S.SUPPLIES).flatMap((opts) => opts.flatMap((o) => o.items)).map((id) => [id, bankOf(id)]));
    const rows = Object.entries(S.SUPPLIES).map(([key, opts]) => {
      const have = allHave();
      const o = S.supplyOption(key, have);
      const shown = o ?? opts[0];
      const count = shown.items.reduce((n, id) => n + (have[id] ?? 0), 0);
      const others = opts.filter((x) => x !== shown).map((x) => t('MOD_VOY_STORY_II2_OR', { what: `${numberWithCommas(x.n)} ${itemOf(x.items[0])?.name ?? ''}` }));
      const btn = o !== undefined ? `<button type="button" class="btn btn-sm btn-outline-info voyage-story-pickbtn" aria-pressed="false" data-supply="${key}">${esc(t('MOD_VOY_STORY_II2_PICK'))}</button>`
        : `<button type="button" class="btn btn-sm btn-outline-secondary disabled voyage-story-pickbtn" aria-disabled="true" data-supply="${key}">${esc(t('MOD_VOY_STORY_II2_PICK'))}</button>`;
      return pickRow(`${itemHtml(shown.items[0], shown.n)}${others.map((x) => `<small class="d-block text-muted">${esc(x)}</small>`).join('')}${haveLine(count, o === undefined)}`, btn);
    }).join('');
    const picked = [];
    rowsPopup({
      title: t('MOD_VOY_STORY_II2_PICK_TITLE'), intro: esc(t('MOD_VOY_STORY_II2_PICK_INTRO')), rows, confirm: t('MOD_VOY_STORY_II2_LEAVE'),
      wire: (el) => {
        const ok = () => { try { const c = Swal.getConfirmButton(); if (c) c.disabled = picked.length !== S.PARCEL; } catch {} };
        ok();
        for (const b of el.querySelectorAll('[data-supply]')) b.addEventListener('click', () => {
          if (b.classList.contains('disabled')) return;
          const key = b.dataset.supply;
          const at = picked.indexOf(key);
          if (at >= 0) picked.splice(at, 1);
          else { if (picked.length >= S.PARCEL) picked.shift(); picked.push(key); }
          for (const x of el.querySelectorAll('[data-supply]')) {
            const on = picked.includes(x.dataset.supply);
            x.classList.toggle('btn-info', on);
            x.classList.toggle('btn-outline-info', !on && !x.classList.contains('disabled'));
            x.setAttribute('aria-pressed', on ? 'true' : 'false');
            x.textContent = t(on ? 'MOD_VOY_STORY_II2_PICKED' : 'MOD_VOY_STORY_II2_PICK');
          }
          evenBtns(el);
          ok();
        });
      },
      onConfirm: () => {
        if (picked.length !== S.PARCEL) return;
        const plans = picked.map((key) => { const o = S.supplyOption(key, allHave()); return o === undefined ? [] : S.supplyTake(o, haveOf(o)); });
        if (plans.some((x) => x.length === 0)) { try { game.notifications.createErrorNotification('voyage:story', t('MOD_VOY_STORY_SHORT')); } catch {} return; }
        for (const plan of plans) for (const g of plan) take(g.item, g.n);
        put(S.setParcel(story(), picked));
        log(`story: the parcel ${picked.join(', ')}`);
        note({ k: 'parcel' });
      },
    });
  };

  /** II.3: Bess's map, among the maps held; a full case keeps it at her light. */
  const giveTin = () => {
    const ok = state.treasure?.giveStory?.(S.TIN) === true;
    const s = story();
    if (s !== undefined) put(S.setTin(s, ok));
    if (ok) toast(t('MOD_VOY_STORY_TIN_GIVEN')); else { try { game.notifications.createErrorNotification('voyage:story', t('MOD_VOY_STORY_TIN_FULL')); } catch {} }
    changed();
    try { state.herePanel?.render?.(); } catch {}
  };
  /** treasure.mjs: a map's own name ('' never), or undefined when it is not the story's. */
  const mapName = (id) => (id === S.TIN.id ? t('MOD_VOY_STORY_TIN_NAME') : undefined);
  /** treasure.mjs: the story map dug up ('found') or fallen apart ('apart': offered again at Western Lighthouse). */
  const mapDone = (id, out) => {
    if (id !== S.TIN.id) return;
    if (out === 'found') { note({ k: 'tin' }); return; }
    const s = story();
    if (s !== undefined) { put(S.setTin(s, false)); changed(); }
  };

  /** The water in Kit's drawing: marks below the painted line (2, 1, 0 at the line), in words and as a bar. */
  const water = (marks) => `<div class="voyage-section voyage-story-water text-left"><span class="voyage-help-head">${esc(t('MOD_VOY_STORY_WATER'))}</span>`
    + `<span class="voyage-head-bar" aria-hidden="true"><i style="width: ${Math.round(((2 - marks) / 2) * 100)}%"></i></span>`
    + `<b>${esc(t(`MOD_VOY_STORY_MARK_${marks}`))}</b></div>`;
  const drawBtn = (act, label, main = false) => `<button type="button" class="btn btn-sm ${main ? 'btn-success' : 'btn-outline-info'} voyage-story-pickbtn" data-draw="${act}">${esc(label)}</button>`;
  /**
   * A popup that redraws its own body as the drawing is played; `body(st)` gives its html, `act(st, a)` plays a button.
   * `order` (optional): the popup's own confirm button, `{ label, shown(st), done(st) }`, shown only while `shown` holds.
   */
  const drawingPopup = (title, body, act, order) => {
    const st = { said: '' };
    rowsPopup({
      title, intro: '', rows: '<div data-draw-body></div>',
      confirm: order?.label,
      onConfirm: () => order?.done(st),
      wire: (el) => {
        const host = el.querySelector('[data-draw-body]');
        if (host === null) return;
        const draw = () => {
          host.innerHTML = body(st) + (st.said === '' ? '' : `<p class="voyage-help-p voyage-story-said text-warning">${esc(st.said)}</p>`);
          if (order !== undefined) { try { Swal.getConfirmButton().style.display = order.shown(st) ? '' : 'none'; } catch {} }
          evenBtns(host);
        };
        host.addEventListener('click', (e) => {
          const b = e.target instanceof Element ? e.target.closest('[data-draw]') : null;
          if (b === null) return;
          st.said = '';
          if (act(st, b.dataset.draw) === 'done') { try { Swal.close(); } catch {} return; }
          draw();
        });
        draw();
      },
    });
  };
  /** II.4: the last boat. Two men off the rocks, the water at the line, and the only order left. */
  const rocksPopup = () => drawingPopup(t('MOD_VOY_STORY_DRAW_TITLE'), (st) => {
    st.men ??= [false, false];
    const marks = 2 - st.men.filter(Boolean).length;
    const men = st.men.map((on, i) => pickRow(esc(t('MOD_VOY_STORY_ROCK_MAN')), on ? `<span class="text-success font-w600">${esc(t('MOD_VOY_STORY_ABOARD'))}</span>` : drawBtn(`man${i}`, t('MOD_VOY_STORY_TAKE_ABOARD')))).join('');
    const lamp = marks === 0 ? pickRow(esc(t('MOD_VOY_STORY_LAMP')), drawBtn('lamp', t('MOD_VOY_STORY_TAKE_ABOARD'))) : '';
    return `<p class="voyage-help-p voyage-story-line">${esc(t('MOD_VOY_STORY_II4_INTRO'))}</p>${water(marks)}${men}${lamp}`;
  }, (st, a) => {
    if (a === 'man0' || a === 'man1') { st.men[Number(a.slice(3))] = true; return ''; }
    if (a === 'lamp') { st.said = t('MOD_VOY_STORY_II4_FULL'); return ''; }
    return '';
  }, { label: t('MOD_VOY_STORY_ORDER'), shown: (st) => (st.men ?? []).every(Boolean), done: () => note({ k: 'rocks' }) });
  /** II.5: alongside the wreck. The boat at the line; the chest goes over to make room for the man with the lamp. */
  const wreckPopup = () => drawingPopup(t('MOD_VOY_STORY_DRAW_TITLE'), (st) => {
    const cut = st.cut === true;
    const rows = [
      pickRow(esc(t('MOD_VOY_STORY_II5_LAMP')), drawBtn('lamp', t('MOD_VOY_STORY_TAKE_ABOARD'), cut)),
      pickRow(esc(t('MOD_VOY_STORY_II5_MEN')), drawBtn('men', t('MOD_VOY_STORY_II5_PUT_BACK'))),
      pickRow(esc(t('MOD_VOY_STORY_II5_PAINT')), drawBtn('paint', t('MOD_VOY_STORY_II5_PAINT_UP'))),
      cut ? pickRow(esc(t('MOD_VOY_STORY_II5_CUT_DONE')), '') : pickRow(esc(t('MOD_VOY_STORY_II5_CHEST')), drawBtn('chest', t('MOD_VOY_STORY_II5_CUT'))),
    ].join('');
    return `<p class="voyage-help-p voyage-story-line">${esc(t('MOD_VOY_STORY_II5_INTRO'))}</p>${water(cut ? 1 : 0)}${rows}`;
  }, (st, a) => {
    if (a === 'lamp') { if (st.cut === true) { note({ k: 'wreck' }); return 'done'; } st.said = t('MOD_VOY_STORY_II5_NO_ROOM'); return ''; }
    if (a === 'men') { st.said = t('MOD_VOY_STORY_II5_MAN'); return ''; }
    if (a === 'paint') { st.said = t('MOD_VOY_STORY_II5_LINE'); return ''; }
    if (a === 'chest') { st.cut = true; return ''; }
    return '';
  });
  /** tasks.mjs: Kit set down at Beginning Port (the task already cleared). */
  const passArrived = (task) => { if (task?.id === S.KIT.id) note({ k: 'kit' }); else if (task?.id === S.MARA.id) note({ k: 'keeper' }); };
  const isStoryPass = (id) => id === S.KIT.id;

  // ---- arrival -----------------------------------------------------------------------------------------------------------
  // The places that count by standing there, by one number for a hex: a catch-up sails past them before the check below
  // runs, so each move notes the one it stands on (a lookup) and the check credits them in order.
  const hexKey = (q, r) => (q + 512) * 1024 + r + 512;
  const WATCH_KEY = hexKey(S.WATCH.q, S.WATCH.r);
  const MARKS = new Set([WATCH_KEY]);
  for (const poi of [S.PLACES.i1, S.PLACES.i3, S.PLACES3.iii1]) {
    const h = POI.get(poi);
    // With the hexes next door: a port counts from there too (placeHere tells which place it is).
    if (h !== undefined) for (const [dq, dr] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, -1], [-1, 1]]) MARKS.add(hexKey(h.q + dq, h.r + dr));
  }
  let passed = []; // [{ poi, aboard }]
  const notePassed = (pos) => {
    if (pos == null || !MARKS.has(hexKey(pos.q, pos.r)) || state.mOf?.(pos) === 'abyss' || passed.length >= 32) return;
    const poi = hexKey(pos.q, pos.r) === WATCH_KEY ? 'watch' : placeHere();
    if (poi === undefined || passed[passed.length - 1]?.poi === poi) return;
    passed.push({ poi, aboard: poi === 'watch' && aboardAt(S.WATCH) });
  };
  const checkHere = () => {
    try {
      for (const x of passed.splice(0)) {
        if (x.poi !== 'watch') note({ k: 'at', poi: x.poi, known: known(x.poi) });
        else if (x.aboard) note({ k: 'watch' });
      }
      const pos = state.position?.();
      if (pos == null) return;
      const r = state.recordAt?.(pos);
      if (r !== undefined && r.cloud !== true && state.mOf?.(pos) !== 'abyss' && rules.tradeAllowedAt(r, state.knownNeighbours?.(r) ?? [])) note({ k: 'trade' });
      const poi = placeHere();
      if (poi !== undefined) note({ k: 'at', poi, known: known(poi) });
      // III.3: the watch, reached aboard a ship that sails under cloud.
      const s3 = story();
      if (s3 !== undefined && S.act3Step(s3, now()) === 'iii3' && aboardAt(S.WATCH)) note({ k: 'watch' });
      // A Kit dropped anywhere goes back to the offer at Beacon Port.
      const s = story();
      if (s !== undefined && s.pass !== null && !kitAboard()) put(S.setPass(s, null));
    } catch (e) { log('story arrival check failed', e); }
  };
  let hereQueued = false;
  const queueHere = () => {
    if (hereQueued) return;
    hereQueued = true;
    setTimeout(() => { hereQueued = false; checkHere(); }, 0);
  };
  try {
    ctx.patch(WorldMap, 'setPlayerPosition').after(function () {
      if (game.cartography?.activeMap !== this) return;
      try { notePassed(state.position?.()); } catch (e) { log('story place not noted', e); }
      queueHere();
    });
  } catch (e) { log('story travel hook failed', e); }

  // ---- an older character: the week's lessons its save already shows ------------------------------------------------------
  const history = () => {
    const r = rec();
    const j = r?.journal ?? {};
    const ports = Object.values(j.ports ?? {});
    const kit = storesModel.STARTER_KIT;
    return {
      trade: Object.keys(j.places ?? {}).some((k) => k.startsWith('trade|')),
      stores: (r?.stores?.food ?? 0) > kit.food || (r?.stores?.fuel ?? 0) > kit.fuel,
      hexes: (r?.landHexes ?? 0) + (r?.waterHexes ?? 0) > 30,
      vessel: r?.boat != null || r?.ship != null,
      met: (r?.enc?.met ?? 0) > 0,
      hand: ports.some((p) => (p?.hand ?? 0) > 0),
      deliver: ports.some((p) => (p?.deliver ?? 0) > 0),
    };
  };

  /** Now and then: rewards waiting for bank room, and an act's door your level or a new hull opened. */
  const tick = () => {
    if (rec() === undefined || game._isInOnlineLoop === false) return;
    payWaiting();
    settle();
  };
  let ticking = false;
  ctx.onCharacterLoaded(() => {
    cleanedFor = undefined;
    passed = [];
    if (!ticking) { ticking = true; setInterval(() => { try { tick(); } catch (e) { log('story tick failed', e); } }, 5000); }
    try {
      const s = story();
      if (s !== undefined && !s.seeded) { put(S.seed(s, history())); log('story: the week seeded from the save'); }
      payWaiting(true);
      settle();
      setTimeout(checkHere, 0);
    } catch (e) { log('story load failed', e); }
  });

  // ---- the yard note: 200,000 GP off the longboat ------------------------------------------------------------------------
  const yardOff = (hullId) => { const s = story(); return s === undefined ? 0 : S.yardOff(s, hullId); };
  const useYard = () => { const s = story(); if (s !== undefined) put(S.useYard(s)); };

  // ---- dev -----------------------------------------------------------------------------------------------------------------
  const dev = {
    show: () => JSON.parse(JSON.stringify(story() ?? null)),
    note: (ev) => { note(ev); return JSON.parse(JSON.stringify(story() ?? null)); },
    reset: () => { put(S.withSeed(S.defaultStory(), 1 + Math.floor(Math.random() * S.SEED_MAX))); changed(); return 'story reset (not seeded: reload to seed from the save)'; },
    scene: (id) => { scene(id); return id; },
    /** Jump to a step (for checks): every step before it paid with no rewards, Act I done; 'ii1' opens Act II. */
    jump: (id) => {
      const order = [...S.WEEK, ...S.ACT1, ...S.ACT2, ...S.ACT3];
      const at = order.indexOf(id);
      if (at < 0) return 'no such step';
      const s = S.cleanStory({ ...story(), skip: true, seeded: true, open1: true, open2: S.ACT2.includes(id) || S.ACT3.includes(id), open3: S.ACT3.includes(id), got: {},
        st: Object.fromEntries(order.slice(0, at).map((x) => [x, S.WEEK.includes(x) ? 'skip' : 'paid'])) });
      put(s);
      changed();
      return JSON.parse(JSON.stringify(s));
    },
    drawing: (which) => { if (which === 'wreck') wreckPopup(); else rocksPopup(); return which ?? 'rocks'; },
  };

  /** setup.mjs: the steps a move paid (the world map's; the Abyss's are no lesson). Sea steps with a vessel of your own. */
  const stepped = (paid) => { if (paid !== undefined && !paid.abyssal && paid.land + paid.water > 0) note({ k: 'steps', land: paid.land, sea: paid.water, own: hull() > 0 }); };

  const keeperPace = () => S.keeperPace(story());
  const api = { note, stepped, settle, keeperPace, planStep, pillHtml, cardHtml, openBook, spread, bookClick, panelHtml, panelClick, passArrived, isStoryPass, yardOff, useYard, mapName, mapDone, dev };
  state.story = api;
  return api;
}
