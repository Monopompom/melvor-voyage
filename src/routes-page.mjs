// Standing routes on the Voyage page: the block with the route under way (or held) and the saved ones, and the Route
// Book in the Shipwright row. The rules are in routes-model.mjs, the running of it in routes.mjs, the editor on the map in
// routes-editor.mjs.

const VOYAGE_PAGE = 'voyage:Voyage';

export function install(ctx, { state, M, helpLayout, shortNumber, log }) {
  const t = (key, vars) => (vars === undefined ? getLangString(key) : templateLangString(key, vars));
  const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const R = () => state.routes;
  const clock = () => state.clock;
  const dur = (ms) => clock()?.duration?.(ms) ?? '';
  const section = (html, cls = '') => `<div class="voyage-section${cls}">${html}</div>`;
  const button = (what, cls, label, { id, why } = {}) => {
    const at = id === undefined ? '' : ` data-id="${id}"`;
    return why === undefined ? `<button type="button" class="btn ${cls}" data-voyage-routes="${what}"${at}>${esc(label)}</button>`
      : `<button type="button" class="btn btn-outline-secondary disabled" data-voyage-routes="${what}"${at} aria-disabled="true" data-why="${esc(why)}" title="${esc(why)}">${esc(label)}</button>`;
  };
  /** A route's name with its arrows, each place whole on its line where it fits. */
  const nameHtml = (route) => route.stops.map((_, i) => `<span class="voyage-keep">${esc(R().nameAt(route, i))}${i < route.stops.length - 1 ? ' →' : ''}</span>`).join(' ');

  // ---- the route under way, or held ----------------------------------------------------------------------------------
  const stay = (r) => {
    if (r.st !== 'work' || r.on !== true) return undefined;
    const all = Math.max(1, r.until - r.at);
    const left = Math.max(0, r.until - state.gameNow());
    return { left, pct: Math.min(100, Math.floor(100 * (1 - left / all))) };
  };
  const runHtml = (r) => {
    const held = r.st === 'held';
    const c = r.stops[r.i].c;
    let html = `<div class="font-w600">${nameHtml(r)}</div>`;
    html += held ? `<div class="text-warning mt-2"><i class="fa fa-exclamation-triangle mr-1" aria-hidden="true"></i>${esc(R().whereText(r))}</div>` : `<div class="mt-2">${esc(R().whereText(r))}</div>`;
    const s = stay(r);
    if (s !== undefined) {
      const label = t('MOD_VOY_ROUTE_LEAVES');
      html += `<div class="voyage-clock-bar-row mt-2"><span>${clock().labelHtml(c)}</span><span class="text-nowrap">${s.left > 0 ? helpLayout.withTime('MOD_VOY_ROUTE_LEAVES_IN', { time: dur(s.left) }) : esc(t('MOD_VOY_ROUTE_LEAVES_NOW'))}</span></div>`
        + `<div class="progress voyage-clock-bar"><div class="progress-bar bg-success" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${s.pct}" aria-label="${esc(label)}" style="width: ${s.pct}%"></div></div>`;
    }
    for (const note of R().noteTexts(r)) html += `<div class="text-warning mt-2">${esc(note)}</div>`;
    const row = (label, value) => `<div class="voyage-plan-label">${esc(label)}</div><div class="voyage-plan-value">${value}</div>`;
    const lap = r.laps > 0 ? t('MOD_VOY_ROUTE_LAP_OF', { n: numberWithCommas(r.lap), of: `${r.laps}` }) : numberWithCommas(r.lap);
    let rows = row(t('MOD_VOY_ROUTE_ROW_LAP'), esc(lap));
    const worked = r.tot.work + (r.on === true ? Math.max(0, state.gameNow() - r.at) : 0);
    if (worked > 0) rows += row(t('MOD_VOY_ROUTE_ROW_WORK'), helpLayout.timeHtml(dur(worked)));
    if (r.tot.hexes > 0) rows += row(t('MOD_VOY_ROUTE_ROW_SAIL'), `${helpLayout.timeHtml(dur(r.tot.sail))}<span class="voyage-route-of text-muted">${esc(t(r.tot.hexes === 1 ? 'MOD_VOY_HEXES_ONE' : 'MOD_VOY_HEXES_MANY', { count: shortNumber(r.tot.hexes) }))}</span>`);
    if (r.tot.gp > 0 || r.tot.ap > 0) rows += row(t('MOD_VOY_ROUTE_SUM_FARES'), R().fareHtml(r.tot));
    if (r.tot.xp > 0) rows += row(t('MOD_VOY_ROUTE_ROW_XP'), `<span class="text-success">${esc(shortNumber(r.tot.xp))}</span>`);
    if (r.tot.ax > 0) rows += row(t('MOD_VOY_CARGO_AXP'), `<span class="text-success">${esc(shortNumber(r.tot.ax))}</span>`);
    return section(html) + section(`<div class="voyage-plan-ledger voyage-route-sum">${rows}</div>`)
      + `<div class="voyage-plan-buttons${held ? ' voyage-loop-buttons' : ''} mb-3">${button('stop', 'btn-outline-danger', t('MOD_VOY_ROUTE_END'))}`
      + (held ? button('resume', 'btn-success', t('MOD_VOY_ROUTE_RESUME'), { why: whyNot(r) }) : '') + '</div>';
  };

  // ---- the saved ones ------------------------------------------------------------------------------------------------
  /** Why it can't be set going now, in words, or undefined. */
  const whyNot = (r) => { const k = R().startBlocker(r); return k === undefined ? undefined : t(k); };
  const worksHtml = (route) => route.stops.map((s) => (s.c === undefined
    ? `<span class="voyage-loop-work" role="img" tabindex="0" aria-label="${esc(t('MOD_VOY_ROUTE_PASS'))}" title="${esc(t('MOD_VOY_ROUTE_PASS'))}"><i class="fa fa-forward text-muted" aria-hidden="true"></i></span>`
    : (() => { const tip = `${clock().labelOf(s.c)}, ${t('MOD_VOY_ROUTE_STAY', { n: `${s.h}` })}`; return `<span class="voyage-loop-work" role="img" tabindex="0" aria-label="${esc(tip)}" title="${esc(tip)}"><img src="${esc(clock().mediaOf(s.c) ?? '')}" alt=""></span>`; })()))
    .join('<i class="fa fa-arrow-right text-muted voyage-loop-arrow" aria-hidden="true"></i>');
  const savedHtml = (route) => {
    const run = R().run();
    const busy = run !== null && run.st !== 'held' ? t('MOD_VOY_ROUTE_BLOCK_BUSY') : undefined;
    const why = busy ?? whyNot(route);
    const otherMap = M.mapOf(route) !== (state.mapM?.() === 'abyss' ? 'abyss' : undefined) ? t('MOD_VOY_ROUTE_BLOCK_MAP') : undefined;
    const work = M.lapSum(route.stops, []).stay;
    return section(`<div class="font-w600">${nameHtml(route)}</div><div class="voyage-loop-works">${worksHtml(route)}</div>`
      + `<div class="voyage-dots text-muted">${work > 0 ? `<span class="voyage-keep">${helpLayout.withTime('MOD_VOY_ROUTE_WORK_LAP', { time: dur(work) })}</span>` : ''}<span class="voyage-keep">${esc(route.laps === 0 ? t('MOD_VOY_ROUTE_LAPS_ALWAYS') : R().lapsText(route.laps))}</span></div>`
      + `<div class="voyage-plan-buttons voyage-loop-buttons">${button('edit', 'btn-outline-info', t('MOD_VOY_ROUTE_EDIT_BUTTON'), { id: route.id, why: otherMap })}${button('start', 'btn-success', t('MOD_VOY_ROUTE_START'), { id: route.id, why })}</div>`);
  };
  const html = () => {
    if (R()?.owned?.() !== true) return '';
    const run = R().run();
    const all = R().list();
    const rest = all.filter((x) => x.id !== run?.id);
    const full = all.length >= M.ROUTES_MAX ? t('MOD_VOY_ROUTE_FULL', { n: `${M.ROUTES_MAX}` }) : undefined;
    const fresh = button('new', 'btn-outline-info', t('MOD_VOY_ROUTE_NEW'), { why: full });
    if (run === null && all.length === 0) return section(`<div class="voyage-empty text-muted">${esc(t('MOD_VOY_ROUTE_EMPTY'))}</div><div class="voyage-hold-main">${fresh}</div>`);
    return (run === null ? '' : runHtml(run)) + (run !== null && rest.length > 0 ? `<div class="voyage-big-head">${esc(t('MOD_VOY_ROUTE_SAVED'))}</div>` : '')
      + rest.map(savedHtml).join('') + `<div class="voyage-hold-main">${fresh}</div>`;
  };
  /** The folded block's title row: what the route is doing, or how many are saved. */
  const sum = () => {
    if (R()?.owned?.() !== true) return '';
    const run = R().run();
    if (run !== null) return run.st === 'held' ? t('MOD_VOY_ROUTE_SUM_HELD') : `${t('MOD_VOY_ROUTE_ROW_LAP')} ${numberWithCommas(run.lap)} · ${R().nameAt(run, run.i)}`;
    const n = R().list().length;
    return n === 0 ? '' : `${n} / ${M.ROUTES_MAX}`;
  };
  /** Why the route is held, for the page's bar while the block is folded; undefined when it is not. */
  const warning = () => { const r = R()?.run?.() ?? null; return R()?.owned?.() === true && r?.st === 'held' ? R().whereText(r) : undefined; };
  const signature = () => {
    if (R()?.owned?.() !== true) return `${R()?.bookBlocker?.()}`;
    const r = R().run();
    const s = r === null ? undefined : stay(r);
    return `${r === null ? '' : `${r.id},${r.st},${r.i},${r.lap},${r.why},${JSON.stringify(r.notes)},${s?.pct},${s === undefined ? '' : dur(s.left)},${Math.floor((r.tot.work + (r.on === true ? state.gameNow() - r.at : 0)) / 60000)},${r.tot.hexes}`}|${R().list().map((x) => `${JSON.stringify(x)}${R().startBlocker(x) ?? ''}`).join()}`;
  };

  // ---- the Route Book, in the Shipwright row -------------------------------------------------------------------------
  const cost = (media, need, have, name, itemId) => {
    const wide = t('MOD_VOY_PAGE_HAVE', { count: '' }).startsWith('（');
    const tip = `${name}${wide ? '' : ' '}${t('MOD_VOY_PAGE_HAVE', { count: shortNumber(have) })}`;
    return `<span class="voyage-cost voyage-cost-cell" title="${esc(tip)}"${itemId ? ` data-tip-item="${esc(itemId)}"` : ` data-tip-media="${esc(media)}"`}><img src="${media}" alt="">`
      + `<b class="${have >= need ? 'voyage-cost-ok' : 'text-danger'}">${shortNumber(need)}</b>${itemId ? `<span class="voyage-cost-name">${esc(name)}</span>` : ''}</span>`;
  };
  /** Offered once Navigator's Charts are yours; '' before that and when the book is owned. */
  const bookHtml = () => {
    const why = R()?.bookBlocker?.();
    if (R() === undefined || why === 'owned' || state.planner?.owned?.() !== true) return '';
    const costs = [cost(game.gp.media, M.ROUTE_BOOK.gp, game.gp.amount, game.gp.name)];
    for (const { id, quantity } of M.ROUTE_BOOK.items) { const it = game.items.getObjectByID(id); if (it !== undefined) costs.push(cost(it.media, quantity, game.bank.getQty(it), it.name, it.id)); }
    const reason = why === 'level' ? t('MOD_VOY_PLAN_NAV_WHY_LEVEL', { level: `${M.ROUTE_BOOK.level}` }) : why === 'port' ? t('MOD_VOY_PLAN_NAV_WHY_PORT') : '';
    return section(`<div class="d-flex align-items-center"><img class="voyage-hull-icon mr-2" src="${ctx.getResourceUrl('assets/route_book.webp')}" alt="">`
      + `<div><div class="voyage-big-head my-0">${esc(t('MOD_VOY_ROUTE_BOOK'))}</div><div>${esc(t('MOD_VOY_ROUTE_BOOK_SHORT'))}</div></div></div>`
      + `<div class="voyage-cost-cells mt-2">${costs.join('')}</div>`
      + (why === undefined ? `<div class="voyage-hold-main">${button('buy', 'btn-success', t('MOD_VOY_ROUTE_BOOK_BUY'))}</div>`
        : reason === '' ? '' : `<div class="text-warning mt-2">${esc(reason)}</div>`));
  };

  /** The Voyage page at this block, unfolded. */
  const show = () => {
    try { state.openPage(game.pages.getObjectByID(VOYAGE_PAGE)); } catch (e) { log('routes page failed', e); }
    state.pageLayout?.unfold?.('routes-block');
    setTimeout(() => { try { document.querySelector('#voyage-container [data-voyage="routes-block"]')?.scrollIntoView({ block: 'start', behavior: 'smooth' }); } catch {} }, 100);
  };
  /** A click in the block or the Shipwright row; true when it was one of ours. */
  const onClick = (e) => {
    const b = e.target instanceof Element ? e.target.closest('[data-voyage-routes]') : null;
    if (b === null || R() === undefined) return false;
    if (b.getAttribute('aria-disabled') === 'true') { state.refused?.(b.dataset.why); return true; }
    const id = Number(b.dataset.id);
    const what = b.dataset.voyageRoutes;
    if (what === 'buy') R().buy();
    else if (what === 'start') R().start(id);
    else if (what === 'resume') R().resume();
    else if (what === 'stop') R().stop();
    else if (what === 'new') state.routesEditor?.open?.();
    else if (what === 'edit') state.routesEditor?.open?.(R().list().find((x) => x.id === id));
    return true;
  };

  const api = { html, sum, warning, signature, bookHtml, bookReady: () => R()?.bookBlocker?.() === undefined, show, onClick };
  state.routesPage = api;
  return api;
}
