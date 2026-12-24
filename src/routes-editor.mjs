// The standing route editor: the panel on the map while you set a loop's stops. A tap on a charted hex adds it and asks
// what to do there and for how long; the panel lists the stops with each leg's time and fare, the laps, and what a lap
// takes in all. Nothing changes until Save. The rules are in routes-model.mjs, the running of it in routes.mjs, the panel
// itself in route-panel.mjs.

const MAP_PAGE = 'melvorAoD:Cartography';
const PASS = 'pass';

export function install(ctx, { state, M, P, S, helpLayout, menuPlace, shortNumber, log }) {
  const t = (key, vars) => (vars === undefined ? getLangString(key) : templateLangString(key, vars));
  const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const clock = () => state.clock;
  const dur = (ms) => clock()?.duration?.(ms) ?? '';
  const mapNow = () => (state.mapM?.() === 'abyss' ? 'abyss' : undefined);
  const dot = '<span class="voyage-walk-dot" aria-hidden="true">·</span>';
  const hexes = (n) => t(n === 1 ? 'MOD_VOY_HEXES_ONE' : 'MOD_VOY_HEXES_MANY', { count: numberWithCommas(n) });

  /** What is being edited: { id? (none: a new one), m?, stops, laps, mend, note (the last tap's reason) }. */
  let editing;
  /** Bumped when the stops change, so the map line redraws only then. */
  let version = 0;
  const isOpen = () => editing !== undefined;
  const hexOf = (s) => state.routes?.hexOnMap?.(s, editing?.m);
  const nameOf = (s) => { const h = hexOf(s); return h === undefined ? `(${s.q},\u00a0${s.r})` : clock()?.nameOfHex?.(h) ?? ''; };

  // ---- the legs ----------------------------------------------------------------------------------------------------
  /** The loop's legs, planned once for each order of stops. */
  let legMemo;
  const legsOf = (stops) => {
    if (stops.length < 2) return [];
    const key = stops.map((s) => `${s.q},${s.r}`).join('>');
    if (legMemo?.key !== key) {
      let legs;
      try { legs = state.planner?.loopLegs?.(stops.map(hexOf)); } catch (e) { log('route legs failed', e); }
      legMemo = { key, legs: legs ?? stops.map(() => undefined) };
    }
    return legMemo.legs;
  };

  // ---- the panel -----------------------------------------------------------------------------------------------------
  const problemText = (stops) => { const p = M.routeProblem(stops); return p === undefined ? '' : t(`MOD_VOY_ROUTE_BLOCK_${p.toUpperCase()}`); };
  const legHtml = (l) => {
    if (l === undefined) return `<div class="voyage-route-leg text-danger">${esc(t('MOD_VOY_ROUTE_LEG_NONE'))}</div>`;
    const price = state.routes.fareHtml(l);
    const fare = price === '' ? '' : `${dot}${price}`;
    return `<div class="voyage-route-leg text-muted">${helpLayout.timeHtml(dur(l.ms))}${dot}<span class="text-nowrap">${esc(hexes(l.hexes))}</span>${fare}</div>`;
  };
  /** The work at a stop: a button that opens its choice. What could not start there now says why under it. */
  const workHtml = (s, i) => {
    const label = s.c === undefined ? `<i class="fa fa-forward voyage-plan-pick-ico" aria-hidden="true"></i><span>${esc(t('MOD_VOY_ROUTE_PASS'))}</span>`
      : `<span>${clock().labelHtml(s.c)} ${dot} <span class="text-nowrap">${esc(t('MOD_VOY_ROUTE_STAY', { n: `${s.h}` }))}</span></span>`;
    const why = s.c === undefined ? '' : clock().workRefusal?.(hexOf(s), s.c) || clock().workHeld?.(s.c) || clock().workLack?.(s.c) || '';
    return `<button type="button" class="btn btn-sm btn-outline-info voyage-route-work" data-route="work" data-at="${i}">${label}</button>`
      + (why === '' ? '' : `<div class="voyage-route-leg text-warning">${esc(why)}</div>`);
  };
  const sumRow = (label, value) => `<div class="voyage-plan-label">${esc(label)}</div><div class="voyage-plan-value">${value}</div>`;
  const sumHtml = (legs) => {
    const s = M.lapSum(editing.stops, legs);
    if (!s.whole) return '';
    let rows = sumRow(t('MOD_VOY_ROUTE_SUM_LAP'), `${helpLayout.timeHtml(dur(s.ms))}<span class="voyage-route-of text-muted">${esc(t('MOD_VOY_ROUTE_SUM_SAIL', { time: dur(s.sail) }))}</span>`);
    if (s.gp > 0 || s.ap > 0) rows += sumRow(t('MOD_VOY_ROUTE_SUM_FARES'), state.routes.fareHtml(s) + (s.gp > 0 ? `<span class="voyage-route-of text-muted">${esc(t('MOD_VOY_ROUTE_SUM_DAY', { gp: shortNumber(s.day) }))}</span>` : ''));
    if (state.stores?.enabled?.() === true && (s.food > 0 || s.fuel > 0)) rows += sumRow(t('MOD_VOY_ROUTE_SUM_STORES'), esc(state.stores.amounts(s.food, S.roundFuel(s.fuel))));
    if (s.wear > 0 && state.ship?.enabled?.() === true) rows += sumRow(t('MOD_VOY_ROUTE_SUM_WEAR'), esc(helpLayout.pctOf(Math.max(1, Math.round(s.wear)))));
    return `<div class="voyage-section mt-2"><div class="voyage-plan-ledger voyage-route-sum">${rows}</div>`
      + (editing.laps === 1 ? '' : `<div class="voyage-walk-note text-muted">${esc(t('MOD_VOY_ROUTE_XP_NOTE', { n: `${Math.round(M.LAP_XP_SHARE * 100)}` }))}</div>`) + '</div>';
  };
  const lapsLabel = (n) => (n === 0 ? t('MOD_VOY_ROUTE_LAPS_ALWAYS') : state.routes.lapsText(n));
  const optionsHtml = () => {
    const face = (n) => `<i class="fa ${n === 0 ? 'fa-infinity' : 'fa-redo'} voyage-plan-pick-ico" aria-hidden="true"></i><span>${esc(lapsLabel(n))}</span>`;
    return `<div class="voyage-section mt-2"><div class="font-w600 mb-1" id="voyage-route-laps-label">${esc(t('MOD_VOY_ROUTE_LAPS_LABEL'))}</div>`
      + helpLayout.dropdownHtml({ id: 'voyage-route-laps', labelId: 'voyage-route-laps-label', face: face(editing.laps), attrs: ' data-display="static"',
        items: M.LAP_CHOICES.map((n) => `<a class="dropdown-item pointer-enabled${n === editing.laps ? ' active' : ''}" role="button" data-route="laps" data-n="${n}">${face(n)}</a>`).join('') })
      + (state.ship?.enabled?.() === true ? '<div class="custom-control custom-checkbox voyage-store-never-row mt-2">'
        + `<input type="checkbox" class="custom-control-input" id="voyage-route-mend" data-route="mend"${editing.mend ? ' checked' : ''}>`
        + `<label class="custom-control-label" for="voyage-route-mend">${esc(t('MOD_VOY_ROUTE_MEND', { n: `${M.MEND_AT}` }))}</label></div>` : '') + '</div>';
  };
  const html = () => {
    if (editing === undefined || editing.m !== mapNow()) return '';
    const { id, stops, note } = editing;
    const n = stops.length;
    const legs = legsOf(stops);
    const sum = M.lapSum(stops, legs);
    const count = t(n === 1 ? 'MOD_VOY_ROUTE_STOPS_ONE' : 'MOD_VOY_ROUTE_STOPS_MANY', { count: `${n}` });
    const why = problemText(stops);
    return P.headHtml(t(id === undefined ? 'MOD_VOY_ROUTE_EDIT_NEW' : 'MOD_VOY_ROUTE_EDIT'), esc(count), n >= 2 && sum.whole ? helpLayout.timeHtml(dur(sum.ms)) : '')
      + '<div class="voyage-route-body"><div class="voyage-section">'
      + (n < 2 ? `<div>${esc(t('MOD_VOY_ROUTE_EDIT_HINT'))}</div>` : '')
      + (note === '' ? '' : `<div class="text-warning${n < 2 ? ' mt-2' : ''}">${esc(note)}</div>`)
      + (n === 0 ? '' : `<ol class="voyage-route-stops voyage-route-loop">${stops.map((s, i) => `<li>${P.stopRow(i, n, nameOf(s))}${workHtml(s, i)}${n < 2 ? '' : legHtml(legs[i])}</li>`).join('')}</ol>`)
      + '</div>' + (n < 2 ? '' : optionsHtml() + sumHtml(legs)) + '</div>'
      + '<div class="voyage-route-foot">'
      + (why === '' || n < 2 ? '' : `<div class="text-warning voyage-route-why">${esc(why)}</div>`)
      + (id === undefined ? '' : P.footBtn('delete', 'btn-outline-danger', t('MOD_VOY_ROUTE_DELETE')))
      + `<span class="voyage-route-pair"><button type="button" class="btn btn-sm btn-outline-info" data-route="cancel">${esc(t('MOD_VOY_ROUTE_CANCEL'))}</button>`
      + `${P.footBtn('save', 'btn-success', t('MOD_VOY_ROUTE_SAVE'), why)}</span></div>`;
  };
  const changed = (part) => {
    editing = { ...editing, note: '', ...part };
    if (part.stops !== undefined) version += 1;
    P.render();
  };
  /** Why a tap added nothing: in the panel, or in a toast while the panel is folded and its note can't be seen. */
  const refuse = (note) => {
    const toast = P.foldedNow();
    editing = { ...editing, note: toast ? '' : note };
    if (toast) state.refused?.(note);
    P.render();
  };

  // ---- the work at a stop ------------------------------------------------------------------------------------------
  const groupOf = (c) => (c === undefined ? PASS : c.k === 'skill' ? c.skill : c.k);
  const mediaOfGroup = (g) => { try { return g === 'fight' ? game.combat.media : g === 'dungeon' ? undefined : game.skills.getObjectByID(g)?.media; } catch { return undefined; } };
  const nameOfGroup = (g) => (g === 'fight' ? t('MOD_VOY_ROUTE_FIGHT') : g === 'dungeon' ? t('MOD_VOY_ROUTE_DUNGEON') : game.skills.getObjectByID(g)?.name ?? g);
  /** Asks what to do at stop `at` and for how long; Cancel leaves it as it is. */
  const askWork = (at) => {
    const stop = editing?.stops[at];
    const hex = stop === undefined ? undefined : hexOf(stop);
    if (hex === undefined) return;
    const opts = clock().optionsFor(hex, undefined, true, true);
    // The kept work stays a choice when the place no longer offers it (a map with no charges left, a level lost).
    if (stop.c !== undefined && !opts.some((o) => JSON.stringify(o.choice) === JSON.stringify(stop.c))) opts.push({ choice: stop.c, label: clock().labelOf(stop.c), name: clock().labelOf(stop.c), media: clock().mediaOf(stop.c), level: 0, note: '' });
    const groups = [...new Set(opts.map((o) => groupOf(o.choice)))];
    const ofGroup = (g) => {
      const list = opts.map((o, i) => ({ ...o, i })).filter((o) => groupOf(o.choice) === g);
      // The best first: what you go somewhere for is seldom the first recipe of the book.
      if (g !== 'fight' && g !== 'dungeon') list.sort((a, b) => b.level - a.level);
      return list;
    };
    const lack = (c) => { const note = clock().workLack?.(c) ?? ''; return note === '' ? {} : { note, lack: true }; };
    const what = (g) => {
      if (g === PASS) return '';
      const choices = ofGroup(g).map((o) => {
        const why = clock().workRefusal?.(hex, o.choice) ?? '';
        const kept = JSON.stringify(o.choice) === JSON.stringify(stop.c);
        return { value: `${o.i}`, label: o.name, media: o.media, ...(why !== '' ? { note: why, off: !kept } : o.note ? { note: o.note } : lack(o.choice)) };
      });
      const now = choices.find((c) => JSON.stringify(opts[Number(c.value)].choice) === JSON.stringify(stop.c)) ?? choices.find((c) => c.off !== true && c.lack !== true) ?? choices.find((c) => c.off !== true);
      if (now === undefined) return '';
      return `<div class="font-w600 mb-1 mt-3" id="voyage-route-what-label">${esc(t('MOD_VOY_ROUTE_WORK_WHAT'))}</div>`
        + helpLayout.pickHtml('voyage-route-what', 'voyage-route-what-label', choices, now.value)
        + `<div class="font-w600 mb-1 mt-3" id="voyage-route-stay-label">${esc(t('MOD_VOY_ROUTE_WORK_STAY'))}</div>`
        + helpLayout.pickHtml('voyage-route-stay', 'voyage-route-stay-label', M.STAY_HOURS.map((h) => ({ value: `${h}`, label: t('MOD_VOY_ROUTE_HOURS', { n: `${h}` }), fa: 'fa-hourglass-half' })), stay)
        + `<div class="voyage-walk-note text-muted">${esc(t(g === 'fight' || g === 'dungeon' ? 'MOD_VOY_ROUTE_WORK_NOTE_FIGHT' : 'MOD_VOY_ROUTE_WORK_NOTE'))}</div>`;
    };
    let stay = `${stop.h}`;
    // A kind with nothing you can start there is greyed with its reason (a skill's easiest one's): picked, Set would leave the stop with no work.
    const shut = (g) => {
      const whys = ofGroup(g).map((o) => (JSON.stringify(o.choice) === JSON.stringify(stop.c) ? '' : clock().workRefusal?.(hex, o.choice) ?? ''));
      if (whys.length > 0 && !whys.includes('')) return { off: true, note: whys.at(-1) };
      const held = clock().workHeld?.(ofGroup(g)[0]?.choice ?? {}) ?? '';
      return held === '' ? {} : { note: held };
    };
    const kinds = [{ value: PASS, label: t('MOD_VOY_ROUTE_PASS'), fa: 'fa-forward' }, ...groups.map((g) => ({ value: g, label: nameOfGroup(g), media: mediaOfGroup(g), fa: 'fa-dungeon', ...shut(g) }))];
    const first = groupOf(stop.c);
    const swalClass = { popup: 'voyage-ui voyage-popup-fit', confirmButton: 'btn btn-success m-1', cancelButton: 'btn btn-outline-info m-1' };
    SwalLocale.fire({
      didRender: state.popupDidRender,
      customClass: typeof createSwalCustomClass === 'function' ? createSwalCustomClass(swalClass) : swalClass,
      title: helpLayout.titleName(nameOf(stop)),
      html: `<div class="voyage-section voyage-fit-pick text-left"><div class="font-w600 mb-1" id="voyage-route-kind-label">${esc(t('MOD_VOY_ROUTE_WORK_KIND'))}</div>`
        + `${helpLayout.pickHtml('voyage-route-kind', 'voyage-route-kind-label', kinds, first)}<div data-voyage-route="what">${what(first)}</div></div>`,
      showCancelButton: true,
      confirmButtonText: t('MOD_VOY_ROUTE_WORK_SET'),
      cancelButtonText: t('MOD_VOY_ROUTE_CANCEL'),
      didOpen: (el) => {
        const box = el.querySelector('[data-voyage-route="what"]');
        const bind = () => {
          for (const id of ['voyage-route-what', 'voyage-route-stay']) if (el.querySelector(`#${id}`) !== null) helpLayout.bindPick(el, id);
          el.querySelector('#voyage-route-stay')?.addEventListener('change', (e) => { stay = e.target.value; });
        };
        helpLayout.bindPick(el, 'voyage-route-kind');
        helpLayout.followMenus(Swal.getHtmlContainer(), menuPlace, log);
        el.querySelector('#voyage-route-kind')?.addEventListener('change', (e) => {
          box.innerHTML = what(e.target.value);
          bind();
          state.tips?.apply(box);
        });
        bind();
      },
      preConfirm: () => ({ what: document.getElementById('voyage-route-what')?.value ?? '', h: Number(stay) }),
    }).then((r) => {
      if (!r.isConfirmed || editing?.stops[at] === undefined || !M.sameHex(editing.stops[at], stop)) return;
      const c = r.value.what === '' ? undefined : opts[Number(r.value.what)]?.choice;
      changed({ stops: M.setStop(editing.stops, at, { c, h: r.value.h }) });
    });
  };

  // ---- the player's hand -------------------------------------------------------------------------------------------
  const save = () => {
    if (problemText(editing.stops) !== '') { P.render(); return; }
    const { id, m, stops, laps, mend } = editing;
    if (state.routes.save({ ...(id === undefined ? {} : { id }), ...(m === undefined ? {} : { m }), stops, laps, mend }) === undefined) { refuse(t('MOD_VOY_ROUTE_FULL', { n: `${M.ROUTES_MAX}` })); return; }
    P.close();
    state.routesPage?.show?.();
  };
  const click = (action, data, el) => {
    if (editing === undefined) return;
    const at = Number(data.at);
    if (action === 'up') changed({ stops: M.moveStop(editing.stops, at, -1) });
    else if (action === 'down') changed({ stops: M.moveStop(editing.stops, at, 1) });
    else if (action === 'remove') changed({ stops: M.removeStop(editing.stops, at) });
    else if (action === 'work') askWork(at);
    else if (action === 'laps') changed({ laps: Number(data.n) });
    else if (action === 'mend') changed({ mend: el.checked === true });
    else if (action === 'cancel') { P.close(); state.routesPage?.show?.(); }
    else if (action === 'save') save();
    else if (action === 'delete') { state.routes.remove(editing.id); P.close(); state.routesPage?.show?.(); }
  };
  /** A tap on the map: the hex joins the loop, then its work is asked for. */
  const tapped = (hex) => {
    if (hex.isFullySurveyed !== true) { refuse(t('MOD_VOY_ROUTE_TAP_UNKNOWN')); return; }
    if (editing.stops.length >= M.STOPS_MAX) { refuse(t('MOD_VOY_ROUTE_MANY', { n: `${M.STOPS_MAX}` })); return; }
    const stops = M.addStop(editing.stops, { q: hex.q, r: hex.r });
    if (stops === editing.stops) { refuse(t('MOD_VOY_ROUTE_REPEAT')); return; }
    changed({ stops });
    askWork(stops.length - 1);
  };
  const owner = { html, click, tapped, closed: () => { editing = undefined; version += 1; } };

  /** Opens the editor on the map: for a saved route, or for a new one with no `route`. */
  const open = (route) => {
    legMemo = undefined;
    const m = route === undefined ? mapNow() : M.mapOf(route);
    editing = { ...(route === undefined ? {} : { id: route.id }), m, stops: route === undefined ? [] : route.stops.map((s) => ({ ...s })), laps: route?.laps ?? 0, mend: route?.mend !== false, note: '' };
    if (editing.stops.length === 0) P.unfold();
    version += 1;
    try { state.openPage(game.pages.getObjectByID(MAP_PAGE)); } catch (e) { log('route editor: map not opened', e); }
    P.open(owner);
    // A saved route shows itself: the map goes to its first stop, wherever it was last looking.
    const first = m === mapNow() && editing.stops.length > 0 ? hexOf(editing.stops[0]) : undefined;
    if (first !== undefined) state.ship?.centreOn?.(first);
  };

  /** For the map (walk-line.mjs): the loop being set, each leg a list of hexes, and its stops. */
  let lineMemo;
  const line = () => {
    if (editing === undefined || editing.stops.length === 0) return undefined;
    if (lineMemo?.version !== version) {
      lineMemo = { version, value: { key: `loop${version}`, lines: legsOf(editing.stops).map((l) => l?.path ?? []), marks: editing.stops.map((s) => ({ q: s.q, r: s.r })), m: editing.m } };
    }
    return lineMemo.value;
  };

  const api = { open, close: () => P.close(), isOpen, line };
  state.routesEditor = api;
  return api;
}
