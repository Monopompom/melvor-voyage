// The storyline, "The fare for Jonas", live: the game's moments as the story's events, the rewards paid, the pill on
// the Voyage page, the Journal's Story tab and the Here panel's Story row. The rules are src/story-model.mjs (pure).
//
// Events reach it two ways: calls placed at the commit points (stores.mjs load, tasks.mjs a notice paid, cargo.mjs a
// run finished, encounters.mjs a band settled, encounter-practice.mjs a hand finished, setup.mjs the steps a move
// paid), and arrival on a hex (the market in reach, the story's places). Each event is noted, then everything due is
// paid at once, in order. Worker Folks only colours two lines (an Elder, a Folk aboard); no Folks state is written.

export function install(ctx, { state, S, CM, D, storesModel, shipModel, rules, helpLayout, hexes, log }) {
  // The story's texts name four places by the game's own names (in fog, by their ids, spaced): ${home} Beginning Port,
  // ${light} Southern Lighthouse, ${beacon} Beacon Port, ${village} Old Village.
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
    if (cleanedFor !== r) { r.story = S.cleanStory(r.story); cleanedFor = r; }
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
  const now = () => ({ level: skill()?.level ?? 0, hull: hull(), off: off() });

  // ---- places ----------------------------------------------------------------------------------------------------------
  const POI = new Map(hexes.filter((h) => h.poi !== undefined).map((h) => [h.poi, { q: h.q, r: h.r }]));
  const worldMap = () => { try { return game.cartography.worldMaps.getObjectByID('melvorAoD:Melvor'); } catch { return undefined; } };
  const liveHex = (poi) => { const h = POI.get(poi); try { return h === undefined ? undefined : worldMap()?.getHex(new HexCoords(h.q, h.r)); } catch { return undefined; } };
  const known = (poi) => liveHex(poi)?.pointOfInterest?.isDiscovered === true;
  /** A place by the game's own name for it (a place in fog by its id, spaced). */
  const placeName = (poi) => liveHex(poi)?.pointOfInterest?.name ?? poi.replace(/([a-z])([A-Z])/g, '$1 $2');
  const placeVars = () => ({ home: placeName('BeginningPort'), light: placeName('SouthernLighthouse'), beacon: placeName('BeaconPort'), village: placeName('OldVillage') });
  /** The story place you stand on, on the world map, or undefined: a port also from next door, as its board. */
  const STORY_POIS = new Set([...Object.values(S.PLACES), S.KIT.from, S.KIT.to]);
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
    const r = S.settle(s, now());
    put(r.story);
    for (const p of r.paid) pay(p);
    if (r.paid.length > 0 || r.closed.length > 0) changed();
  };
  const toast = (text, media = iconUrl) => { try { game.notifications.createSuccessNotification('voyage:story', text, media); } catch (e) { log('story toast failed', e); } };
  /** One grant into the game: true when it went in (an item into a full bank does not, and waits). */
  const grant = (g) => {
    try {
      if (g.item !== undefined) {
        const item = game.items.getObjectByID(g.item);
        if (item === undefined) return true;
        return game.bank.addItem(item, g.n, false, true, false, true, 'Voyage') !== false;
      }
      if (g.gp !== undefined) { game.gp.add(g.gp); return true; }
      if (g.card !== undefined) {
        const e = rec()?.enc;
        const cap = D.COPIES.shop;
        if (e !== undefined && e !== null) { e.owned ??= {}; e.owned[g.card] = Math.min(cap, (e.owned[g.card] ?? 0) + 1); }
        return true;
      }
      if (g.chart !== undefined) {
        const h = POI.get(g.chart);
        if (h !== undefined) state.charts?.clear?.(CM.ringOf(h, hexes));
        return true;
      }
      return true; // the yard note lives in the story record
    } catch (e) { log('story grant failed', e); return true; }
  };
  const pay = ({ id, grants }) => {
    const waiting = grants.filter((g) => !grant(g));
    if (waiting.length > 0) { put(S.queue(story(), waiting)); toast(t('MOD_VOY_STORY_BANK_FULL')); }
    if (id.startsWith('p')) toast(t('MOD_VOY_STORY_DAY_DONE', { n: `${S.WEEK.indexOf(id) + 1}`, title: t(`MOD_VOY_STORY_${up(id)}_TITLE`) }));
    else scene(id);
    log(`story ${id} paid`);
  };
  /** Grants a full bank held back, tried again on load. */
  const payWaiting = () => {
    const s = story();
    if (s === undefined || s.pend.length === 0) return;
    const r = S.unqueue(s);
    put(r.story);
    const still = r.pend.filter((g) => !grant(g));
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
  const rewardText = (id, cls = 'voyage-story-got') => S.REWARDS[id].map((g) => {
    if (g.item !== undefined) {
      const item = game.items.getObjectByID(g.item);
      return item === undefined ? '' : `<span class="${cls}"><img src="${item.media}" alt="">${esc(numberWithCommas(g.n))} ${esc(item.name)}</span>`;
    }
    if (g.gp !== undefined) return `<span class="${cls}"><img src="${game.gp.media}" alt="">${esc(numberWithCommas(g.gp))} ${esc(game.gp.name)}</span>`;
    if (g.card !== undefined) return `<span class="${cls}"><i class="fa fa-clone" aria-hidden="true"></i>${esc(t('MOD_VOY_STORY_REWARD_CARD', { card: cardName(g.card) }))}</span>`;
    if (g.chart !== undefined) return `<span class="${cls}"><i class="fa fa-map" aria-hidden="true"></i>${esc(t('MOD_VOY_STORY_REWARD_CHART', { place: placeName(g.chart) }))}</span>`;
    if (g.yard !== undefined) return `<span class="${cls}"><img src="${game.gp.media}" alt="">${esc(t('MOD_VOY_STORY_REWARD_YARD', { gp: numberWithCommas(g.yard) }))}</span>`;
    return '';
  }).filter((x) => x !== '').join(' ');

  // ---- the goal line ---------------------------------------------------------------------------------------------------
  const goal = (id) => {
    if (id === 'i4') return t('MOD_VOY_STORY_I4_GOAL', { from: placeName(S.KIT.from), to: placeName(S.KIT.to) });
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
      text = t('MOD_VOY_STORY_PILL_ACT', { title: t(`MOD_VOY_STORY_${up(p.id)}_TITLE`) });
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
      body = prog === '' ? '' : `<div class="voyage-story-card-goal">${prog}</div>`;
    } else {
      const got = rewardText(p.id);
      body = `<p class="voyage-story-card-hook">${esc(t(`MOD_VOY_STORY_${up(p.id)}_HOOK`))}</p>`
        + `<div class="voyage-story-card-goal"><span class="voyage-story-card-what">${esc(goal(p.id))}</span>${prog}</div>`
        + (p.id === 'i4' && s.pass !== null ? `<p class="voyage-story-card-line">${esc(t('MOD_VOY_STORY_KIT_ABOARD'))}</p>` : '')
        + (got === '' ? '' : `<div class="voyage-story-card-pays"><span class="voyage-story-pays">${esc(t('MOD_VOY_STORY_PAYS'))}</span>${got}</div>`);
    }
    return '<div class="voyage-section voyage-story-card">'
      + `<div class="voyage-story-card-book"><i class="fa fa-book-open" aria-hidden="true"></i>${esc(t('MOD_VOY_STORY_TITLE'))}</div>`
      + `<div class="voyage-story-card-title">${esc(text)}</div>${body}`
      + `<div class="voyage-story-card-foot"><button type="button" class="btn btn-sm btn-outline-info" data-voyage-story="open">${esc(t('MOD_VOY_STORY_OPEN'))}</button></div>`
      + '</div>';
  };
  const openBook = () => { try { state.journal?.open?.({ tab: 'story' }); } catch (e) { log('story book failed', e); } };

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
      + (id === 'i4' && s?.pass !== null ? `<p class="vj-p">${esc(t('MOD_VOY_STORY_KIT_ABOARD'))}</p>` : '')
      + (got === '' ? '' : `<p class="vj-p vj-costs"><span class="voyage-story-pays">${esc(t('MOD_VOY_STORY_PAYS'))}</span>${got}</p>`)
      + '</div>';
  };
  /** The spread: the week on the left page, Act I on the right. `h` is the book's own helpers (journal.mjs). */
  const spread = (h) => {
    const s = story();
    if (s === undefined) return { left: h.empty('MOD_VOY_JOURNAL_ENTRY_NONE'), right: '' };
    const c = now();
    const l = S.ledger(s, c);
    const weekRecap = s.st.p7 === 'paid' || S.weekClosed(s) ? `<p class="vj-p voyage-story-recap">${esc(t('MOD_VOY_STORY_RECAP_WEEK'))}</p>` : '';
    // On a phone the book shows one page at a time: a turn to Act I's page, and back.
    const turn = `<button type="button" class="vj-turn vj-one-only" data-vj-story="right">${esc(t('MOD_VOY_JOURNAL_TURN'))}&nbsp;<span aria-hidden="true">›</span></button>`;
    const skipBtn = S.weekClosed(s) ? '' : `<button type="button" class="vj-btn" data-vj-story="skip">${esc(t('MOD_VOY_STORY_SKIP'))}</button>`;
    const skip = `<div class="vj-foot vj-foot-end">${turn}${skipBtn}</div>`;
    const left = h.runningHead(t('MOD_VOY_JOURNAL_TAB_STORY'), t('MOD_VOY_STORY_TITLE'))
      + `<h2 class="vj-h1">${esc(t('MOD_VOY_STORY_WEEK'))}</h2>` + weekRecap
      + l.week.map((row, i) => stepHtml(row, `${i + 1}`)).join('') + skip;
    let right = `<button type="button" class="vj-turn vj-one-only vj-one-back" data-vj-story="left"><span aria-hidden="true">‹</span>&nbsp;${esc(t('MOD_VOY_JOURNAL_TURN_BACK'))}</button>`
      + h.runningHead(t('MOD_VOY_JOURNAL_TAB_STORY'), t('MOD_VOY_STORY_TITLE')) + `<h2 class="vj-h1">${esc(t('MOD_VOY_STORY_ACT1'))}</h2>`;
    if (l.act1.length === 0) {
      // The shut door: what opens it, each with a tick once it is so.
      const need = (ok, text) => `<p class="vj-p voyage-story-need${ok ? ' voyage-story-need-ok' : ''}"><i class="fa ${ok ? 'fa-check' : 'fa-circle'} mr-2" aria-hidden="true"></i>${esc(text)}</p>`;
      right += `<p class="vj-p vj-faint">${esc(t('MOD_VOY_STORY_ACT1_NEEDS'))}</p>`
        + need(s.st.p6 !== undefined || s.skip, t('MOD_VOY_STORY_NEED_DAY6'))
        + need(c.level >= S.ACT1_LEVEL, t('MOD_VOY_STORY_NEED_LEVEL', { level: `${S.ACT1_LEVEL}` }))
        + need(c.hull >= S.ACT1_HULL, t('MOD_VOY_STORY_NEED_BOAT'));
    } else {
      const recap = s.st.i4 === 'paid' ? 'MOD_VOY_STORY_RECAP_I4' : s.st.i2 === 'paid' ? 'MOD_VOY_STORY_RECAP_I2' : undefined;
      if (recap !== undefined) right += `<p class="vj-p voyage-story-recap">${esc(t(recap))}</p>`;
      right += l.act1.map((row, i) => stepHtml(row, `${i + 1}`)).join('');
      if (s.st.i4 === 'paid') right += `<p class="vj-p vj-faint">${esc(t('MOD_VOY_STORY_ACT1_END'))}</p>`;
    }
    return { left, right };
  };
  /** A click in the Story tab: true when it was ours. */
  const bookClick = (el, redraw, showPage) => {
    const b = el.closest('[data-vj-story]');
    if (b === null) return false;
    const act = b.dataset.vjStory;
    if (act === 'skip') askSkip(redraw);
    else if (act === 'right' || act === 'left') showPage?.(act === 'right' ? '.vj-right' : '.vj-left');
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
  /** tasks.mjs: Kit set down at Beginning Port (the task already cleared). */
  const passArrived = (task) => { if (task?.id === S.KIT.id) note({ k: 'kit' }); };
  const isStoryPass = (id) => id === S.KIT.id;

  // ---- arrival -----------------------------------------------------------------------------------------------------------
  const checkHere = () => {
    try {
      const pos = state.position?.();
      if (pos == null) return;
      const r = state.recordAt?.(pos);
      if (r !== undefined && r.cloud !== true && state.mOf?.(pos) !== 'abyss' && rules.tradeAllowedAt(r, state.knownNeighbours?.(r) ?? [])) note({ k: 'trade' });
      const poi = placeHere();
      if (poi !== undefined) note({ k: 'at', poi, known: known(poi) });
      // A Kit dropped anywhere goes back to the offer at Beacon Port.
      const s = story();
      if (s !== undefined && s.pass !== null && !kitAboard()) put(S.setPass(s, null));
    } catch (e) { log('story arrival check failed', e); }
  };
  let hereQueued = false;
  try {
    ctx.patch(WorldMap, 'setPlayerPosition').after(function () {
      if (game.cartography?.activeMap !== this || hereQueued) return;
      hereQueued = true;
      setTimeout(() => { hereQueued = false; checkHere(); }, 0);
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

  ctx.onCharacterLoaded(() => {
    cleanedFor = undefined;
    try {
      const s = story();
      if (s !== undefined && !s.seeded) { put(S.seed(s, history())); log('story: the week seeded from the save'); }
      payWaiting();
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
    reset: () => { put(S.defaultStory()); changed(); return 'story reset (not seeded: reload to seed from the save)'; },
    scene: (id) => { scene(id); return id; },
  };

  /** setup.mjs: the steps a move paid (the world map's; the Abyss's are no lesson). Sea steps with a vessel of your own. */
  const stepped = (paid) => { if (paid !== undefined && !paid.abyssal && paid.land + paid.water > 0) note({ k: 'steps', land: paid.land, sea: paid.water, own: hull() > 0 }); };

  const api = { note, stepped, settle, pillHtml, cardHtml, openBook, spread, bookClick, panelHtml, panelClick, passArrived, isStoryPass, yardOff, useYard, dev };
  state.story = api;
  return api;
}
