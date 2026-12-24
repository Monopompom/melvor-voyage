// Ship fittings and crew duties on screen (round 7): the Ship block's slot row and its picker, the Crew block's duty
// line and picker, and the Set off popup's Aboard band. Every number in a line comes from the rules
// (fittings-model.mjs, duties-model.mjs); the game side is fittings.mjs and duties.mjs.

const SWAL_CLASS = { popup: 'voyage-ui', confirmButton: 'btn btn-success m-1', cancelButton: 'btn btn-outline-info m-1' };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function install(ctx, { state, F, D, shipModel, helpLayout, menuPlace, decimal, log }) {
  const t = (key, vars) => (vars === undefined ? getLangString(key) : templateLangString(key, vars));
  const times = (x) => `×${decimal(x, 2)}`;
  const pct = (x) => `${Math.round(x * 100)}`;
  /** Two pieces of text in a line: a space between them, none after full-width punctuation (Chinese, Japanese). */
  // A duty's effect is a fragment; in a note of sentences it ends with the language's full stop.
  const end = (s) => (s === '' || /[.!?。！？]$/.test(s) ? s : `${s}${t('MOD_VOY_FULL_STOP')}`);
  const join = (a, b) => (a === '' || b === '' ? `${a}${b}` : /[。！？：、）」]$/.test(a) ? `${a}${b}` : `${a} ${b}`);
  const duration = (ms) => state.clock?.duration?.(ms) ?? `${Math.ceil(ms / 60000)} min`;
  const fits = () => state.fittings;
  const voyLevel = () => { try { return state.voyageSkill?.()?.level ?? 1; } catch { return 1; } };
  const itemOf = (id) => fits()?.itemOf?.(id);
  const fitName = (id) => itemOf(id)?.name ?? id;
  const fitMedia = (id) => itemOf(id)?.media ?? '';
  // A slot's name is marked with the game's language (the page itself stays lang="en").
  const nameLang = () => esc(typeof setLang === 'string' ? setLang : 'en');
  // Under its slot a fitting's name may break only where its language string puts a soft hyphen (German compounds:
  // "Zimmermanns-/kiste"), never where the browser guesses ("Cop-/per"). The item's own name stays whole, so a bank
  // search still finds it; a caption that no longer spells the name (a renamed item) falls back to the name.
  const cellName = (id) => {
    const name = fitName(id);
    const key = `MOD_VOY_FIT_CELL_${String(id).toUpperCase()}`;
    let cell;
    try { cell = getLangString(key); } catch { cell = undefined; }
    return typeof cell === 'string' && cell.replace(/­/g, '') === name ? cell : name;
  };
  const hullWord = (hull) => t(shipModel.hullNameKey(hull));
  const hullMedia = (hull) => ctx.getResourceUrl(shipModel.HULLS[hull].media);
  const customClass = (extra = {}) => (typeof createSwalCustomClass === 'function' ? createSwalCustomClass({ ...SWAL_CLASS, ...extra }) : { ...SWAL_CLASS, ...extra });

  // ---- what each does, its numbers from the rules -------------------------------------------------------------------
  /** A fitting's good side, one line. */
  const fitEffect = (id) => {
    if (id === 'stove') return t('MOD_VOY_FIT_STOVE_EFFECT', { x: times(F.STOVE.food) });
    if (id === 'sweeps') return t('MOD_VOY_FIT_SWEEPS_EFFECT');
    if (id === 'copper') return t('MOD_VOY_FIT_COPPER_EFFECT', { n: `${F.COPPER.wearCut}` });
    if (id === 'cannons') return t('MOD_VOY_FIT_CANNONS_EFFECT', { n: `${F.CANNON_DECK.broadsides}` });
    if (id === 'locker') return t('MOD_VOY_FIT_LOCKER_EFFECT', { n: `${F.LOCKER.upTo}`, x: times(F.LOCKER.timeX) });
    if (id === 'smuggler') return t('MOD_VOY_FIT_SMUGGLER_EFFECT', { n: `${F.SMUGGLER.crates}` });
    return '';
  };
  /** What it costs you, one line. */
  const fitCost = (id) => {
    if (id === 'stove') return t('MOD_VOY_FIT_STOVE_COST', { n: decimal(F.STOVE.fuel, 2) });
    if (id === 'sweeps') return t('MOD_VOY_FIT_SWEEPS_COST', { n: decimal(F.SWEEPS.ration, 2) });
    if (id === 'copper') return t('MOD_VOY_FIT_TIME_COST', { x: times(F.COPPER.time) });
    if (id === 'cannons') return t('MOD_VOY_FIT_TIME_COST', { x: times(F.CANNON_DECK.time) });
    if (id === 'locker') return t('MOD_VOY_FIT_LOCKER_COST', { n: `${F.LOCKER.crates}` });
    if (id === 'smuggler') return t('MOD_VOY_FIT_SMUGGLER_COST', { pct: pct(F.SMUGGLER.found) });
    return '';
  };
  /** Which hulls it fits, when not every one. */
  const fitHulls = (id) => {
    const h = F.FITTINGS[id]?.hulls ?? [];
    if (Object.keys(F.SLOTS).every((hull) => h.includes(hull))) return '';
    return t(h.includes('brig') ? 'MOD_VOY_FIT_BIG_ONLY' : 'MOD_VOY_FIT_SMALL_ONLY');
  };
  /** A duty worked by a Folk of this rank (0 Trainee to 4 Foreman), one line: what it does. */
  const dutyLine = (duty, rank) => {
    const s = Math.max(0, Math.min(D.TOP_RANK, rank ?? 0));
    const top = s === D.TOP_RANK;
    // The skill tree (Into the Abyss) makes every duty stronger: the lines show what it does with the tree on.
    let tf;
    try { tf = state.fittings?.treeFx?.(); } catch { tf = undefined; }
    const k = tf?.duty ?? 1;
    const b = (v, none) => F.boost(v, none, k);
    if (duty === 'cook') return t('MOD_VOY_DUTY_COOK_EFFECT', { x: times(b(F.COOK[s], 1)), y: times(b(F.COOK[s + 1], 1)) });
    if (duty === 'navigator') return t('MOD_VOY_DUTY_NAVIGATOR_EFFECT', { n: decimal(b(F.NAVIGATOR[s], 0), 2) });
    if (duty === 'lookout') return t(top ? 'MOD_VOY_DUTY_LOOKOUT_EFFECT_TOP' : 'MOD_VOY_DUTY_LOOKOUT_EFFECT', { x: times(b(F.LOOKOUT[s], 1)) });
    if (duty === 'gunner') return t(top ? 'MOD_VOY_DUTY_GUNNER_EFFECT_TOP' : 'MOD_VOY_DUTY_GUNNER_EFFECT', { n: `${Math.round(b(F.GUNNER[s], F.BROADSIDE_HIT))}`, base: `${F.BROADSIDE_HIT}` });
    if (duty === 'bosun') return t(top ? 'MOD_VOY_DUTY_BOSUN_EFFECT_TOP' : 'MOD_VOY_DUTY_BOSUN_EFFECT', { n: decimal(b(F.BOSUN[s], 0) + (tf?.bosun ?? 0), 2) });
    return '';
  };
  const tipLines = (id) => JSON.stringify([
    { text: fitName(id), item: F.itemIdOf(id), cls: 'font-w600' },
    { text: fitEffect(id), cls: 'text-success' },
    { text: fitCost(id), cls: 'text-warning' },
  ]);

  // ---- the Ship block: a vessel's slots ----------------------------------------------------------------------------
  /** The slot row under a vessel: each slot a cell with its fitting, an empty one, the one being changed, and the
   *  slots a bigger hull of this vessel opens, locked with that hull's name. */
  const slotsHtml = (kind) => {
    const v = state.ship?.vessel?.(kind);
    if (v == null || fits() === undefined) return '';
    // The slots this vessel has at your level; the perk's slot at Voyage 80 shows locked with its level until then.
    const level = voyLevel();
    const n = F.slotsOf(v.hull, level);
    const fit = fits().fitOf(kind);
    const sw = fits().swap();
    const toth = state.toth?.() === true;
    const ladder = F.hullLadder(v.hull, toth);
    const top = ladder[ladder.length - 1];
    const cells = [];
    for (let i = 0; i < F.slotsOf(top, Math.max(level, F.PERK_SLOT_LEVEL)); i++) {
      if (i >= n && level < F.PERK_SLOT_LEVEL && i === F.slotsOf(v.hull)) {
        const label = t('MOD_VOY_FIT_SLOT_LOCKED_LEVEL', { level: `${F.PERK_SLOT_LEVEL}` });
        cells.push(`<div class="voyage-fit-cell"><div class="voyage-crate voyage-fit-slot voyage-fit-locked" role="img" aria-label="${esc(label)}" title="${esc(label)}"><i class="fa fa-lock" aria-hidden="true"></i></div>`
          + `<div class="voyage-fit-name text-muted">${esc(t('MOD_VOY_PAGE_COMPASS_LEVEL', { level: `${F.PERK_SLOT_LEVEL}` }))}</div></div>`);
        continue;
      }
      if (i >= n) {
        const hull = F.slotOpener(v.hull, i, level, toth);
        const label = t('MOD_VOY_FIT_SLOT_LOCKED', { hull: hullWord(hull) });
        cells.push(`<div class="voyage-fit-cell"><div class="voyage-crate voyage-fit-slot voyage-fit-locked" role="img" aria-label="${esc(label)}"><i class="fa fa-lock" aria-hidden="true"></i></div>`
          + `<div class="voyage-fit-name text-muted" lang="${nameLang()}">${esc(hullWord(hull))}</div></div>`);
        continue;
      }
      if (sw !== null && sw.vessel === kind && sw.slot === i) {
        const id = sw.id ?? sw.out;
        const left = duration(fits().swapLeft(kind));
        const word = t(sw.id === null ? 'MOD_VOY_FIT_TAKING_OUT' : 'MOD_VOY_FIT_FITTING');
        // A slot at work is a button: a tap asks to stop the change (12 h is long to wait out a wrong pick).
        cells.push(`<div class="voyage-fit-cell"><button type="button" class="voyage-crate voyage-fit-slot voyage-fit-busy" data-voyage-action="fit-stop" data-kind="${kind}" aria-label="${esc(`${word} ${fitName(id)}`)}" data-tip-item="${esc(F.itemIdOf(id))}" title="${esc(fitName(id))}"><img src="${esc(fitMedia(id))}" alt=""></button>`
          + `<div class="voyage-fit-name text-info">${helpLayout.timeHtml(left)}</div></div>`);
        continue;
      }
      const id = fit[i];
      const name = id === null ? t('MOD_VOY_FIT_SLOT_EMPTY') : fitName(id);
      const caption = id === null ? name : cellName(id);
      const aria = t('MOD_VOY_FIT_SLOT_ARIA', { n: `${i + 1}`, name });
      cells.push(`<div class="voyage-fit-cell"><button type="button" class="voyage-crate voyage-fit-slot${id === null ? ' voyage-fit-empty' : ' voyage-crate-full'}" data-voyage-action="fit-slot" data-kind="${kind}" data-slot="${i}" aria-label="${esc(aria)}"`
        + `${id === null ? '' : ` data-tip-lines="${esc(tipLines(id))}"`}>${id === null ? '<i class="fa fa-plus" aria-hidden="true"></i>' : `<img src="${esc(fitMedia(id))}" alt="">`}</button>`
        + `<div class="voyage-fit-name${id === null ? ' text-muted' : ''}" lang="${nameLang()}">${esc(caption)}</div></div>`);
    }
    return `<div class="voyage-fit"><div class="voyage-big-head">${esc(t('MOD_VOY_FIT_HEAD'))}</div><div class="voyage-fit-slots">${cells.join('')}</div></div>`;
  };

  /** The fitting picker for a slot: what fits this hull, each with what it does and costs; Fit or Take out. */
  const openFit = (kind, slot, done) => {
    const v = state.ship?.vessel?.(kind);
    if (v == null || fits() === undefined) return;
    const cur = fits().fitOf(kind)[slot] ?? null;
    const place = fits().placeWhy(kind, slot);
    const ids = F.FITTING_IDS.filter((id) => F.fitsHull(id, v.hull));
    const owned = (id) => fits().owned(id);
    const choices = ids.map((id) => {
      const why = place !== '' ? '' : fits().refusal(kind, slot, id);
      // What it does, then how many you have (the UI/UX scan, 15 Dec 2026: the list said only "In the bank: 4").
      const have = t('MOD_VOY_FIT_PICK_NOTE', { effect: fitEffect(id), n: numberWithCommas(owned(id)) });
      return { value: id, label: fitName(id), media: fitMedia(id), note: why !== '' && id !== cur ? why : (id === cur ? t('MOD_VOY_FIT_HERE_NOW') : have), off: why !== '' && id !== cur };
    });
    if (cur !== null) choices.unshift({ value: 'out', label: t('MOD_VOY_FIT_TAKE_OUT', { item: fitName(cur) }), fa: 'fa-sign-out-alt', note: t('MOD_VOY_FIT_TAKE_OUT_NOTE') });
    // A slot already holding its pick has nothing to do: the first pick that changes something leads.
    const first = choices.find((c) => !c.off && c.value !== cur)?.value ?? cur ?? '';
    const about = (id) => {
      if (id === 'out' || id === '' || F.FITTINGS[id] === undefined) return '';
      const where = fitHulls(id);
      return `<div class="text-success">${esc(fitEffect(id))}</div><div class="text-warning">${esc(fitCost(id))}</div>${where ? `<div class="text-muted">${esc(where)}</div>` : ''}`;
    };
    const can = place === '' && choices.some((c) => !c.off && c.value !== cur);
    const html = helpLayout.msgHtml([helpLayout.withTime('MOD_VOY_FIT_PICK_TEXT', { n: `${slot + 1}`, hull: state.ship.hullName(v), time: duration(fits()?.swapMs?.() ?? F.SWAP_MS) })]) // the time stays whole ("12時間 / 0分" broke in Japanese)
      + (place !== '' ? `<div class="text-warning mt-2">${esc(place)}</div>` : '')
      // "Slot 1" only where the hull has more than one slot; otherwise the label is for screen readers alone.
      + `<div class="voyage-section voyage-fit-pick mt-2 text-left"><div id="voyage-fit-label" class="${(fits().fitOf(kind)?.length ?? 1) > 1 ? 'font-w600 mb-1' : 'sr-only'}">${esc(t('MOD_VOY_FIT_PICK_LABEL', { n: `${slot + 1}` }))}</div>`
      + (place !== '' ? choices.filter((c) => c.value !== 'out').map((c) => `<div class="voyage-fit-row"><img class="voyage-plan-pick-ico" src="${esc(c.media)}" alt=""><div><b>${esc(c.label)}</b>${about(c.value)}</div></div>`).join('')
        : `${helpLayout.pickHtml('voyage-fit-choice', 'voyage-fit-label', choices, first)}<div class="voyage-fit-about mt-2" data-voyage-fit="about">${about(first)}</div>`)
      + '</div>';
    SwalLocale.fire({
      didRender: state.popupDidRender,
      customClass: customClass({ popup: 'voyage-ui voyage-popup-fit' }),
      title: t('MOD_VOY_FIT_PICK_TITLE', { hull: state.ship.hullName(v) }),
      html,
      imageUrl: hullMedia(v.hull), ...helpLayout.MSG_IMAGE,
      showCancelButton: can,
      confirmButtonText: can ? t('MOD_VOY_FIT_CONFIRM') : t('MOD_VOY_BUTTON_OK'),
      cancelButtonText: t('MOD_VOY_FIT_CANCEL'),
      didOpen: (el) => {
        if (!can) return;
        helpLayout.bindPick(el, 'voyage-fit-choice');
        helpLayout.followMenus(Swal.getHtmlContainer(), menuPlace, log);
        const input = el.querySelector('#voyage-fit-choice');
        const box = el.querySelector('[data-voyage-fit="about"]');
        const sync = () => {
          if (box !== null) box.innerHTML = about(input?.value ?? '');
          const btn = Swal.getConfirmButton();
          // Picking what the slot already holds changes nothing: the button reads so and does nothing.
          if (btn !== null) btn.textContent = t(input?.value === 'out' ? 'MOD_VOY_FIT_CONFIRM_OUT' : 'MOD_VOY_FIT_CONFIRM');
        };
        input?.addEventListener('change', sync);
        sync();
      },
      preConfirm: () => (can ? document.getElementById('voyage-fit-choice')?.value ?? '' : ''),
    }).then((r) => {
      if (!r.isConfirmed || !can || r.value === '' || r.value === cur) return;
      try { if (fits().begin(kind, slot, r.value === 'out' ? null : r.value)) done?.(); } catch (e) { log('fitting failed', e); }
    });
  };

  /** Asks to stop the change at work on this vessel; on yes, everything goes back as it was. */
  const openStop = (kind, done) => {
    const sw = fits()?.swap?.();
    const v = state.ship?.vessel?.(kind);
    if (sw == null || sw.vessel !== kind || v == null) return;
    const text = sw.id === null ? t('MOD_VOY_FIT_STOP_TEXT_OUT', { item: fitName(sw.out) })
      : sw.out !== undefined ? t('MOD_VOY_FIT_STOP_TEXT_SWAP', { item: fitName(sw.id), old: fitName(sw.out) })
        : t('MOD_VOY_FIT_STOP_TEXT_IN', { item: fitName(sw.id) });
    SwalLocale.fire({
      didRender: state.popupDidRender,
      customClass: customClass(),
      title: t('MOD_VOY_FIT_STOP_TITLE', { hull: state.ship.hullName(v) }),
      html: helpLayout.msgHtml([esc(text), helpLayout.withTime('MOD_VOY_WX_PAGE_LEFT', { time: duration(fits().swapLeft(kind)) })]),
      imageUrl: fitMedia(sw.id ?? sw.out), ...helpLayout.MSG_IMAGE,
      showCancelButton: true,
      confirmButtonText: t('MOD_VOY_FIT_STOP_CONFIRM'),
      cancelButtonText: t('MOD_VOY_FIT_STOP_KEEP'),
    }).then((r) => {
      if (!r.isConfirmed) return;
      try { if (fits().stop()) done?.(); } catch (e) { log('fitting stop failed', e); }
    });
  };

  // ---- the Crew block: a Folk's duty --------------------------------------------------------------------------------
  const duties = () => (state.duties?.usable?.() === true ? state.duties : undefined);
  /** The duty line under a crew Folk's name: its duty, step and what it does, or "Carried". */
  /** Why a held duty does nothing, by Worker Folks' status: unpaid (debt, strike), cooling down, or no Shift Slot. */
  const IDLE_KEYS = { debt: 'UNPAID', strike: 'UNPAID', cooldown: 'RESTING', idle: 'NOSLOT' };
  const dutyNote = (f) => {
    const d = duties();
    if (d === undefined) return '';
    const duty = d.dutyOf(f);
    if (duty === undefined) return `<small class="d-block text-muted voyage-crew-duty">${esc(t('MOD_VOY_DUTY_CARRIED'))}</small>`;
    const rank = D.rankOf(f.tier, f.mastery);
    const icon = `<img class="skill-icon-xxs mr-1" src="${esc(d.media(duty))}" alt="">`;
    const head = `<b>${esc(d.dutyName(duty))}</b>`;
    // Unpaid, cooling down or without a Shift Slot, it keeps the duty and does nothing (Worker Folks' own rules).
    const idleKey = IDLE_KEYS[f.status];
    if (idleKey !== undefined) return `<small class="d-block text-warning voyage-crew-duty">${icon}${head}${esc(t(`MOD_VOY_DUTY_IDLE_${idleKey}`))}</small>`;
    const inV = state.ship?.inVessel?.();
    const hull = inV === undefined ? undefined : state.ship?.vessel?.(inV)?.hull;
    const there = hull === undefined || D.worksIn(duty, hull);
    return `<small class="d-block voyage-crew-duty${there ? '' : ' text-muted'}">${icon}${head}${esc(t('MOD_VOY_COLON'))}${esc(there ? dutyLine(duty, rank) : t('MOD_VOY_DUTY_BIG_ONLY'))}</small>`;
  };
  /** The Duty button on a crew row: only with Worker Folks' jobs, and not while a voyage is under way. */
  const dutyButton = (f) => (duties() === undefined || state.clock?.running?.() === true ? ''
    : `<button type="button" class="btn btn-sm btn-outline-info" data-voyage-action="crew-duty" data-folk="${esc(f.id)}">${esc(t('MOD_VOY_DUTY_BUTTON'))}</button>`);
  /** The duty picker: Carried and the five, each with what it does at this Folk's rank or why it can't. */
  const openDuty = (id, done) => {
    const d = duties();
    const f = state.crew?.list?.().find((x) => x.id === id);
    if (d === undefined || f === undefined) return;
    const rank = D.rankOf(f.tier, f.mastery);
    const cur = d.dutyOf(f) ?? '';
    const holders = Object.fromEntries((state.crew.list() ?? []).filter((x) => x.id !== id).map((x) => [d.dutyOf(x), x.name]).filter(([k]) => k !== undefined));
    const choices = [{ value: '', label: t('MOD_VOY_DUTY_CARRIED_PICK'), fa: 'fa-bed', note: t('MOD_VOY_DUTY_CARRIED_NOTE') },
      ...D.DUTY_IDS.map((duty) => {
        const why = d.refusalText(f, duty);
        const what = join(end(dutyLine(duty, rank)), D.DUTIES[duty].big ? t('MOD_VOY_DUTY_BIG_NOTE') : '');
        const held = holders[duty] !== undefined ? t('MOD_VOY_DUTY_HELD', { name: holders[duty] }) : '';
        return { value: duty, label: d.dutyName(duty), media: d.media(duty), note: why !== '' && duty !== cur ? why : join(what, held), off: why !== '' && duty !== cur };
      })];
    const html = helpLayout.msgHtml([helpLayout.marked(t, 'MOD_VOY_DUTY_PICK_TEXT', {}, { name: helpLayout.mark.name(f.name) })])
      + `<div class="voyage-section voyage-fit-pick mt-2 text-left"><div id="voyage-duty-label" class="font-w600 mb-1">${esc(t('MOD_VOY_DUTY_PICK_LABEL'))}</div>`
      + `${helpLayout.pickHtml('voyage-duty-choice', 'voyage-duty-label', choices, cur)}</div>`
      + `<div class="mt-2">${esc(t('MOD_VOY_DUTY_WAGE_NOTE'))}</div>`;
    SwalLocale.fire({
      didRender: state.popupDidRender,
      customClass: customClass({ popup: 'voyage-ui voyage-popup-fit' }),
      title: t('MOD_VOY_DUTY_PICK_TITLE'),
      html,
      ...(f.portrait ? { imageUrl: f.portrait, ...helpLayout.MSG_IMAGE } : {}),
      showCancelButton: true,
      confirmButtonText: t('MOD_VOY_DUTY_CONFIRM'),
      cancelButtonText: t('MOD_VOY_FIT_CANCEL'),
      didOpen: (el) => { helpLayout.bindPick(el, 'voyage-duty-choice'); helpLayout.followMenus(Swal.getHtmlContainer(), menuPlace, log); },
      preConfirm: () => document.getElementById('voyage-duty-choice')?.value ?? '',
    }).then((r) => {
      if (!r.isConfirmed || r.value === cur) return;
      try { if (d.set(id, r.value === '' ? null : r.value)) done?.(); } catch (e) { log('duty failed', e); }
    });
  };

  // ---- the Set off popup: what sails with you ---------------------------------------------------------------------
  /**
   * The Aboard band for the vessels this voyage sails in: their fittings, then each duty worked with its Folk and what
   * it does, and the duties held that do nothing on this voyage (unpaid, or a big-ship duty in the small boat). Empty
   * when nothing is fitted and no duty held.
   */
  const setOffHtml = (kinds) => {
    if (fits() === undefined) return '';
    const live = fits().liveTerms();
    const lines = [];
    // The comma stays with the name before it: outside its box, it could start a line.
    const sep = t('MOD_VOY_LIST_SEP');
    const comma = sep.trimEnd();
    for (const kind of kinds) {
      const terms = live[kind];
      if (terms === undefined) continue;
      const fitted = terms.fit.filter(Boolean);
      // The row's head is the hull's own name ("Brig"), as the Hold block heads it, not the in-sentence word.
      const hull = hullWord(terms.hull);
      if (fitted.length > 0) {
        lines.push(`<div class="voyage-aboard-row voyage-wide"><img class="voyage-clock-icon" src="${esc(hullMedia(terms.hull))}" alt=""><span><b>${esc(hull)}</b>${esc(t('MOD_VOY_COLON'))}`
          + `${fitted.map((id, i) => `<span class="voyage-keep"><img class="skill-icon-xxs mr-1" src="${esc(fitMedia(id))}" alt="">${esc(fitName(id))}${i < fitted.length - 1 ? esc(comma) : ''}</span>`).join(sep.slice(comma.length))}</span></div>`
          // On a phone the fittings are icons right after the vessel's name: a tap says a fitting's name and what it does.
          + `<div class="voyage-aboard-row voyage-aboard-short voyage-phone"><img class="voyage-clock-icon" src="${esc(hullMedia(terms.hull))}" alt=""><span class="voyage-aboard-name"><b>${esc(hull)}</b>${esc(t('MOD_VOY_COLON').trimEnd())}</span><span class="voyage-aboard-fits">${fitted.map((id) => `<span class="voyage-aboard-fit" role="img" tabindex="0" aria-label="${esc(fitName(id))}" data-tip-lines="${esc(tipLines(id))}"><img src="${esc(fitMedia(id))}" alt=""></span>`).join('')}</span></div>`);
      }
      for (const duty of D.DUTY_IDS) {
        const step = terms.duties[duty];
        if (step === undefined) continue;
        lines.push(`<div class="voyage-aboard-row"><img class="voyage-clock-icon" src="${esc(state.duties.media(duty))}" alt=""><span><b>${esc(state.duties.dutyName(duty))}</b>${esc(t('MOD_VOY_COLON'))}`
          + `${esc(terms.names[duty] ?? '')}<span class="text-success voyage-aboard-fx">${esc(dutyLine(duty, step))}</span></span></div>`);
      }
    }
    // A duty held that this voyage won't see: unpaid, or the big ship's duty while you sail the small boat.
    const idle = [];
    const sailHulls = kinds.map((k) => live[k]?.hull).filter(Boolean);
    for (const c of duties()?.crewDuties?.() ?? []) {
      if (c.duty === undefined) continue;
      if (!c.working) idle.push(t(`MOD_VOY_DUTY_ABOARD_${IDLE_KEYS[c.status] ?? 'UNPAID'}`, { name: c.name, duty: state.duties.dutyName(c.duty) }));
      else if (sailHulls.length > 0 && !sailHulls.some((h) => D.worksIn(c.duty, h))) idle.push(t('MOD_VOY_DUTY_ABOARD_ELSEWHERE', { name: c.name, duty: state.duties.dutyName(c.duty) }));
    }
    if (lines.length === 0 && idle.length === 0) return '';
    return `<div class="voyage-section voyage-aboard"><div class="voyage-clock-head"><i class="fa fa-users-cog voyage-clock-fa" aria-hidden="true"></i>${esc(t('MOD_VOY_ABOARD_HEAD'))}</div>`
      + lines.join('') + idle.map((x) => `<div class="text-warning voyage-aboard-idle">${esc(x)}</div>`).join('') + '</div>';
  };

  // ---- the Here panel ----------------------------------------------------------------------------------------------
  /**
   * One row per vessel that can be fitted where you stand and has a fitting in the bank it can take now (as the
   * Shipwright's "can be built here" row): the button opens the Voyage page at that vessel's slots.
   */
  /** Whether a vessel has an empty slot that a fitting in the bank can fill here and now (full slots still swap). */
  const fitReady = (kind) => {
    try {
      const v = state.ship?.vessel?.(kind);
      if (fits() === undefined || v == null) return false;
      const fit = fits().fitOf(kind);
      const at = fit.indexOf(null);
      if (at < 0 || fits().placeWhy(kind, at) !== '') return false;
      return F.FITTING_IDS.some((id) => F.fitsHull(id, v.hull) && !fit.includes(id) && fits().refusal(kind, at, id) === '');
    } catch { return false; }
  };
  /**
   * The Here panel's sign of a fitting ready (the user, 7 Dec 2026: an icon on the vessel's line, not a row of its own):
   * an icon-only button after the hull's name, its words the tooltip; it opens the Ship block at that vessel's slots.
   * `kinds`: the vessels this line speaks for (the ship's line also speaks for the boat on its deck).
   */
  const fitBadge = (kinds) => {
    const ready = kinds.filter(fitReady);
    if (ready.length === 0) return '';
    const words = ready.map((k) => t('MOD_VOY_PANEL_FIT_READY', { hull: state.ship.hullName(state.ship.vessel(k)) })).join('\n');
    return `<button type="button" class="btn btn-sm voyage-fit-badge voyage-fit-link" data-kind="${ready[0]}" title="${esc(words)}" aria-label="${esc(words)}"><i class="fa fa-tools" aria-hidden="true"></i></button>`;
  };

  // ---- the "?" popups ---------------------------------------------------------------------------------------------
  const skillName = (id) => { try { return game.skills.getObjectByID(id)?.name ?? id; } catch { return id; } };
  /** The Ship block's Fittings band: slots by hull, where and how long, then each fitting with what it does and costs. */
  const helpFit = () => (fits() === undefined ? [] : [{ head: t('MOD_VOY_FIT_HEAD'), body: [
    t('MOD_VOY_HELP_FIT', { time: duration(fits()?.swapMs?.() ?? F.SWAP_MS) }),
    { table: { cols: [t('MOD_VOY_HELP_COL_SHIP'), t('MOD_VOY_HELP_COL_SLOTS')], rows: Object.keys(F.SLOTS).filter((h) => h !== 'clipper' || state.toth?.() === true).map((h) => ({ cells: [hullWord(h), `${F.slotsOf(h)}`] })) } },
    t('MOD_VOY_HELP_FIT_PERK', { level: `${F.PERK_SLOT_LEVEL}` }),
    t('MOD_VOY_HELP_FIT_MAKE', { skills: [...new Set(F.FITTING_IDS.map((id) => skillName(F.FITTINGS[id].skill)))].join(t('MOD_VOY_LIST_SEP')) }),
    { table: { cols: [t('MOD_VOY_HELP_COL_FITTING'), t('MOD_VOY_HELP_COL_DOES')], rows: F.FITTING_IDS.map((id) => ({
      cells: [fitName(id), [fitEffect(id), fitCost(id), fitHulls(id)].filter(Boolean).reduce(join, '')],
    })) } },
    t('MOD_VOY_HELP_FIT_TERMS'),
  ] }]);
  /** The Crew block's Duties band: who takes one, what it costs, the ranks, and each duty at its best (a Foreman). */
  const helpDuties = (rankName) => (duties() === undefined ? [] : [{ head: t('MOD_VOY_HELP_HEAD_DUTIES'), body: [
    t('MOD_VOY_HELP_DUTY'),
    t('MOD_VOY_DUTY_WAGE_NOTE'),
    t('MOD_VOY_HELP_DUTY_RANKS', { mastery: `${D.RANK_UP_MASTERY}`, top: rankName('Expert') }),
    { table: { cols: [t('MOD_VOY_HELP_COL_DUTY'), t('MOD_VOY_HELP_COL_SKILL'), rankName('Expert')], rows: D.DUTY_IDS.map((d) => ({
      cells: [state.duties.dutyName(d), skillName(D.DUTIES[d].skill), join(end(dutyLine(d, D.TOP_RANK)), D.DUTIES[d].big ? t('MOD_VOY_DUTY_BIG_NOTE') : '')],
    })) } },
    t('MOD_VOY_HELP_DUTY_FIXED'),
  ] }]);

  const api = { fitBadge, slotsHtml, openFit, openStop, dutyNote, dutyButton, openDuty, setOffHtml, dutyLine, fitEffect, fitCost, helpFit, helpDuties };
  state.fitUi = api;
  return api;
}
