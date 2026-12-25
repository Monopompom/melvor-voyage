// The courier route editor (round 4): a panel on the map while you set a courier's stops. A tap on the map adds what stands
// on that hex (a Folk, a tent, a bank place); the panel lists the stops in order with each leg's time, and saves. Nothing
// changes until Save. The rules are in courier-model.mjs, the courier's side in courier.mjs, the panel itself in
// route-panel.mjs; the route line on the map is drawn by walk-line.mjs from `line()`.

const MAP_PAGE = 'melvorAoD:Cartography';
const SWAL_DELETE = { popup: 'voyage-ui', confirmButton: 'btn btn-danger m-1', cancelButton: 'btn btn-outline-info m-1' };

export function install(ctx, { state, M, N, P, helpLayout, log }) {
  const t = (key, vars) => (vars === undefined ? getLangString(key) : templateLangString(key, vars));
  const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const couriers = () => state.couriers;
  const folk = (id) => state.folksApi?.()?.folkById(id);
  const hexes = (n) => t(n === 1 ? 'MOD_VOY_HEXES_ONE' : 'MOD_VOY_HEXES_MANY', { count: numberWithCommas(n) });

  /**
   * What is being edited: { id, stops, choices (a hex's stops to pick from), note (the last tap's reason), lent (the card
   * it carries for its bands, round 5) }.
   */
  let editing;
  /** Bumped when the stops change, so the map line redraws only then. */
  let version = 0;

  const isOpen = () => editing !== undefined;
  const sameRoute = (a, b) => a.length === b.length && a.every((s, i) => M.sameStop(s, b[i]));

  // ---- what can stop it saving ---------------------------------------------------------------------------------------
  const problemText = (stops, p, id) => {
    // A route on the Abyss needs the Abyss's own Licence (the user, 16 Dec 2026): named first, nothing else matters yet.
    const licence = id === undefined ? undefined : couriers().licenceRefusal?.(id, stops);
    if (licence !== undefined) return licence;
    const problem = M.routeProblem(stops);
    if (problem === 'few') return t('MOD_VOY_ROUTE_FEW');
    if (problem === 'noBank') return t('MOD_VOY_ROUTE_NO_BANK');
    if (problem === 'repeat') return t('MOD_VOY_ROUTE_SAME');
    if (problem === 'maps') return t('MOD_VOY_ROUTE_ONE_MAP');
    if (problem !== undefined) return t('MOD_VOY_ROUTE_UNREADABLE');
    if (p?.noRoad === true) return t('MOD_VOY_ROUTE_NO_ROAD_SAVE');
    // A bank stop whose way on the places could never feed, even full (round 5): it would stand there for good.
    const food = id === undefined ? undefined : couriers().foodCheck?.(id, stops);
    if (food !== undefined) {
      return t('MOD_VOY_ROUTE_FOOD_NEVER', { stop: couriers().stopName(stops[food.at]), amounts: state.stores?.shortAmounts?.(food.short.food, food.short.fuel) ?? '' });
    }
    return '';
  };

  // ---- the panel --------------------------------------------------------------------------------------------------
  const legHtml = (leg) => {
    if (leg.unreached === true) return '';
    if (leg.state === 'noRoad') return `<div class="voyage-route-leg text-danger">${esc(t('MOD_VOY_ROUTE_NO_ROAD'))}</div>`;
    if (leg.state === 'away') return `<div class="voyage-route-leg text-warning">${esc(t(leg.afloat === true ? 'MOD_VOY_ROUTE_AFLOAT' : 'MOD_VOY_ROUTE_AWAY'))}</div>`;
    const dot = '<span class="voyage-walk-dot" aria-hidden="true">·</span>';
    if (leg.state === 'packet') {
      const fare = leg.fare > 0 ? `${dot}<span class="text-nowrap"><img class="skill-icon-xxs" src="${esc(game.gp.media)}" alt=""> ${esc(t('MOD_VOY_HAUL_GP', { gp: N.shortNumber(leg.fare) }))}</span>` : '';
      return `<div class="voyage-route-leg text-muted"><span class="text-nowrap"><i class="fa fa-ship" aria-hidden="true"></i> ${esc(t('MOD_VOY_ROUTE_PACKET'))}</span>${dot}${helpLayout.timeHtml(state.clock?.duration?.(leg.ms) ?? '')}${fare}</div>`;
    }
    const parts = leg.hexes === 0 ? esc(t('MOD_VOY_ROUTE_NEXT_DOOR')) : `${helpLayout.timeHtml(state.clock?.duration?.(leg.ms) ?? '')}<span class="voyage-walk-dot" aria-hidden="true">·</span>${esc(hexes(leg.hexes))}`;
    return `<div class="voyage-route-leg text-muted">${parts}</div>`;
  };
  const stopsHtml = (stops, p) => {
    if (stops.length === 0) return '';
    const n = stops.length;
    return `<ol class="voyage-route-stops">${stops.map((s, i) => `<li>${P.stopRow(i, n, couriers().stopName(s))}`
      + (p?.legs[i] === undefined ? '' : legHtml(p.legs[i])) + '</li>').join('')}</ol>`;
  };
  // ---- the card it carries for its bands (round 5): one of your deck's, as for a Folk you send ----------------------
  const lendables = () => state.encounters?.lendables?.() ?? { cards: [], first: undefined };
  /** The card a route opens with: the one it carries, while still in your deck; else the last one lent. */
  const lentOf = (saved) => { const lend = lendables(); return lend.cards.some((c) => c.id === saved?.lent) ? saved.lent : lend.first; };
  const cardFace = (c) => `<i class="fa fa-layer-group voyage-plan-pick-ico voyage-enc-s-${esc(c?.suit ?? 'curse')}" aria-hidden="true"></i><span>${esc(c?.name ?? '')}</span>`;
  const lendHtml = (f, saved) => {
    const lend = lendables();
    if (lend.cards.length === 0) return '';
    const c = lend.cards.find((x) => x.id === editing.lent) ?? lend.cards[0];
    const held = saved?.held !== undefined;
    const pick = held || lend.cards.length === 1 ? `<div class="voyage-walk-one">${cardFace(c)}</div>`
      : helpLayout.dropdownHtml({ id: 'voyage-route-lend', labelId: 'voyage-route-lend-label', face: cardFace(c), attrs: ' data-display="static"',
        items: lend.cards.map((x) => `<a class="dropdown-item pointer-enabled${x.id === c.id ? ' active' : ''}" role="button" data-route="lend" data-card="${esc(x.id)}">${cardFace(x)}</a>`).join('') });
    const note = held ? `<div class="voyage-walk-note text-warning">${esc(t('MOD_VOY_ROUTE_LEND_HELD', { name: f.name }))}</div>`
      : `<div class="voyage-walk-note text-muted">${esc(t('MOD_VOY_ROUTE_LEND_NOTE', { name: f.name, n: `${state.encounters.folkDeckOf(f).length}` }))}</div>`;
    return `<div class="voyage-section mt-2"><div class="font-w600 mb-2" id="voyage-route-lend-label">${esc(t('MOD_VOY_WALK_LEND_LABEL'))}</div>${pick}${note}</div>`;
  };
  const html = () => {
    if (editing === undefined) return '';
    const { id, stops, choices, note } = editing;
    const f = folk(id);
    if (f === undefined) return '';
    const c = couriers();
    const p = stops.length >= 2 ? c.preview(id, stops) : undefined;
    const saved = c.all()?.[id];
    const far = c.editRefusal(id);
    const problem = problemText(stops, p, id);
    const unchanged = saved !== undefined && saved.retired !== true && sameRoute(stops, saved.pending ?? saved.stops);
    // Stops left as saved: Save only lends the card, so what is wrong with the route doesn't stop it (.711 check: a
    // route with a leg of no road could not change its card). The problem still shows.
    const why = far ?? (unchanged ? '' : problem);
    const edited = saved !== undefined && saved.retired !== true && !unchanged;
    const pick = choices === undefined ? ''
      : `<div class="voyage-route-pick"><div class="font-w600">${esc(t('MOD_VOY_ROUTE_ADD_HERE'))}</div><div class="voyage-route-chips">${choices.map((s, i) => `<button type="button" class="btn btn-sm btn-outline-info" data-route="pick" data-at="${i}">${esc(P.keepEnd(c.stopName(s)))}</button>`).join('')}</div></div>`;
    const round = p !== undefined && !p.noRoad && p.ms > 0 ? `<div class="voyage-route-round">${helpLayout.withTime('MOD_VOY_COURIER_LOOP', { time: state.clock?.duration?.(p.ms) ?? '' })}</div>`
      + (p.fares > 0 ? `<div class="voyage-route-round">${esc(t('MOD_VOY_COURIER_FARES', { gp: N.shortNumber(p.fares) }))}</div>` : '') : '';
    const count = t(stops.length === 1 ? 'MOD_VOY_ROUTE_STOPS_ONE' : 'MOD_VOY_ROUTE_STOPS_MANY', { count: numberWithCommas(stops.length) });
    return P.headHtml(t('MOD_VOY_ROUTE_TITLE', { name: f.name }), esc(count), p !== undefined && !p.noRoad && p.ms > 0 ? helpLayout.timeHtml(state.clock?.duration?.(p.ms) ?? '') : '')
      // The hint only teaches the first tap: it goes once the list has a stop.
      // The middle scrolls; the title and the buttons stay in the panel's flow, never a pinned row with the stops and
      // the card's note sliding under it (.711 check: the footer hid the note's last line).
      + '<div class="voyage-route-body">'
      + `<div class="voyage-section">${stops.length === 0 ? `<div>${esc(t('MOD_VOY_ROUTE_HINT'))}</div>` : ''}${pick}`
      + (note === '' || note === undefined ? '' : `<div class="text-warning mt-2">${esc(note)}</div>`)
      + stopsHtml(stops, p) + round + '</div>'
      + lendHtml(f, saved) + '</div>'
      + '<div class="voyage-route-foot">'
      + (why !== '' ? `<div class="text-warning voyage-route-why">${esc(why)}</div>`
        : unchanged && problem !== '' ? `<div class="text-warning voyage-route-why">${esc(problem)}</div>`
          : edited ? `<div class="text-muted voyage-route-why">${esc(t('MOD_VOY_ROUTE_PENDING'))}</div>` : '')
      + (saved === undefined || saved.retired === true ? '' : P.footBtn('delete', 'btn-outline-danger', t('MOD_VOY_ROUTE_DELETE'), far))
      + `<span class="voyage-route-pair"><button type="button" class="btn btn-sm btn-outline-info" data-route="cancel">${esc(t('MOD_VOY_ROUTE_CANCEL'))}</button>`
      + `${P.footBtn('save', 'btn-success', t('MOD_VOY_ROUTE_SAVE'), why)}</span></div>`;
  };
  const render = () => P.render();
  const changed = (stops) => {
    editing = { ...editing, stops, choices: undefined, note: '' };
    version += 1;
    render();
  };
  const close = () => P.close();
  const closed = () => {
    editing = undefined;
    version += 1;
    couriers()?.forgetRoads?.();
  };

  /** Why a tap added nothing: in the panel, or in a toast while the panel is folded and its note can't be seen. */
  const refuse = (note) => {
    const toast = P.foldedNow();
    editing = { ...editing, choices: undefined, note: toast ? '' : note };
    if (toast) state.refused?.(note);
    render();
  };
  const add = (stop) => {
    const out = M.addStop(editing.stops, stop);
    if (out.why === undefined) { changed(out.stops); return; }
    refuse(t(out.why === 'many' ? 'MOD_VOY_ROUTE_MANY' : 'MOD_VOY_ROUTE_REPEAT', { n: `${M.STOPS_MAX}` }));
  };
  const save = () => {
    const c = couriers();
    if ((c.editRefusal(editing.id) ?? '') !== '') { render(); return; }
    const saved = c.all()?.[editing.id];
    // The card goes with it at once: no edit to wait for at the next bank stop.
    const lend = () => { if (editing.lent !== undefined) c.setLent(editing.id, editing.lent); };
    // Nothing changed: no edit to wait for at the next bank stop.
    if (saved !== undefined && saved.retired !== true && sameRoute(editing.stops, saved.pending ?? saved.stops)) { lend(); close(); return; }
    const problem = c.setRoute(editing.id, editing.stops);
    if (problem === undefined) { lend(); close(); return; }
    const why = problem === 'licence' ? c.licenceRefusal?.(editing.id, editing.stops) ?? ''
      : problem === 'otherMap' ? t('MOD_VOY_COURIER_OTHER_MAP', { name: folk(editing.id)?.name ?? '' })
      : problem === 'abyss' ? t('MOD_VOY_COURIER_ABYSS', { home: state.abyss?.names?.().home ?? 'Melvor' }) : problemText(editing.stops, undefined, editing.id);
    editing = { ...editing, note: why || t('MOD_VOY_ROUTE_UNREADABLE') };
    render();
  };
  /** Deletes the route; asked first when road food goes with it: what its pack still holds after the last unloading is lost. */
  const askDelete = () => {
    const c = couriers();
    const { id } = editing;
    const gone = () => { if (editing?.id !== id) return; c.deleteRoute(id); close(); };
    const pack = state.stores?.enabled?.() === true ? c.all()?.[id]?.pack : undefined;
    const f = folk(id);
    if (f === undefined || !((pack?.food ?? 0) >= 1 || (pack?.fuel ?? 0) >= 0.1)) { gone(); return; }
    SwalLocale.fire({
      didRender: state.popupDidRender,
      customClass: typeof createSwalCustomClass === 'function' ? createSwalCustomClass(SWAL_DELETE) : SWAL_DELETE,
      icon: 'warning',
      title: t('MOD_VOY_ROUTE_DELETE_TITLE', { name: esc(f.name) }),
      html: helpLayout.msgHtml([t(c.holds(f) ? 'MOD_VOY_ROUTE_DELETE_FOOD' : 'MOD_VOY_ROUTE_DELETE_FOOD_OFF',
        { name: `<b>${esc(f.name)}</b>`, amounts: esc(state.stores.shortAmounts(pack.food ?? 0, pack.fuel ?? 0)) })]),
      showCancelButton: true,
      confirmButtonText: t('MOD_VOY_ROUTE_DELETE'),
      cancelButtonText: t('MOD_VOY_ROUTE_DELETE_KEEP'),
    }).then((res) => { if (!res.isConfirmed) return; try { gone(); } catch (e) { log('route not deleted', e); } });
  };
  const click = (action, data) => {
    if (editing === undefined) return;
    const at = Number(data.at);
    if (action === 'up') changed(M.moveStop(editing.stops, at, -1));
    else if (action === 'down') changed(M.moveStop(editing.stops, at, 1));
    else if (action === 'remove') changed(M.removeStop(editing.stops, at));
    else if (action === 'pick') { const s = editing.choices?.[at]; if (s !== undefined) add(s); }
    else if (action === 'lend') { if (data.card !== editing.lent) { editing = { ...editing, lent: data.card }; render(); } }
    else if (action === 'cancel') close();
    else if (action === 'save') save();
    else if (action === 'delete') askDelete();
  };

  /** A tap on the map while editing: what stands on that hex becomes a stop, or a choice when several do. */
  const tapped = (hex) => {
    // A route keeps to the map its courier walks: no road crosses the portal. With a Worker Folks that keeps no map,
    // that is the world map, and a hex of the Abyss is never a stop.
    const m = state.mOf?.(hex) === 'abyss' ? 'abyss' : undefined;
    if (m === 'abyss' && state.folksMapOk?.() !== true) { refuse(t('MOD_VOY_COURIER_ABYSS', { home: state.abyss?.names?.().home ?? 'Melvor' })); return; }
    if (m !== (couriers().courierMap?.(editing.id) ?? undefined)) { refuse(t('MOD_VOY_ROUTE_ONE_MAP')); return; }
    // No stop is added on the Abyss without the Abyss's own Licence: the reason names it.
    const licence = couriers().licenceRefusal?.(editing.id, editing.stops);
    if (licence !== undefined) { refuse(licence); return; }
    const found = couriers().stopsHere(editing.id, m === 'abyss' ? { q: hex.q, r: hex.r, m } : { q: hex.q, r: hex.r });
    if (found.length === 1) { add(found[0]); return; }
    if (found.length === 0) { refuse(t('MOD_VOY_ROUTE_NOTHING')); return; }
    editing = { ...editing, choices: found, note: '' };
    if (P.foldedNow()) P.setFolded(false); // the choice of stops sits in the open panel
    render();
  };
  const owner = { html, click, tapped, closed };

  /** Opens the editor on the map for a Folk, with its route (the edit waiting at its next bank stop, if there is one). */
  const open = (id) => {
    const c = couriers();
    if (c === undefined || folk(id) === undefined) return;
    const saved = c.all()?.[id];
    c.forgetRoads();
    editing = { id, stops: saved === undefined || saved.retired === true ? [] : [...(saved.pending ?? saved.stops)], choices: undefined, note: '', lent: lentOf(saved) };
    if (editing.stops.length === 0) P.unfold(); // an empty route opens with its hint in view; the kept choice returns with the next route
    version += 1;
    try { state.openPage(game.pages.getObjectByID(MAP_PAGE)); } catch (e) { log('route editor: map not opened', e); }
    P.open(owner);
  };

  /** For the map: the route being edited, each leg a list of hexes, and its stops. */
  let lineMemo;
  const line = () => {
    if (editing === undefined || editing.stops.length === 0) return undefined;
    if (lineMemo?.version === version) return lineMemo.value;
    const c = couriers();
    const p = editing.stops.length >= 2 ? c.preview(editing.id, editing.stops) : undefined;
    // On the courier's map only (the map draws the line there): a stop away on the other map has no mark.
    const m = c.courierMap?.(editing.id);
    const marks = editing.stops.map((s) => c.stopPlace?.(s)).filter((h) => h != null && state.mOf?.(h) === m).map((h) => ({ q: h.q, r: h.r }));
    lineMemo = { version, value: { key: `edit${version}`, lines: p?.lines ?? [], marks, m } };
    return lineMemo.value;
  };

  return { open, close, isOpen, line };
}
