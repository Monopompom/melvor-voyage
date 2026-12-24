// The panel a route is set in on the map (a courier's stops, a standing route's): one panel for both editors, so they
// look and move alike. It sits beside the zoom buttons, on a phone along the bottom, where it folds to its title row by a
// tap or a swipe. An editor opens it with what it draws and does; opening another one closes the first.

/** On a phone the editor folds to its title row, so the map stays free. A browser convenience, kept out of the save. */
const FOLD_KEY = 'voyage-route-folded';

export function install(ctx, { state, sheetSwipe, menuPlace, log }) {
  const t = (key) => getLangString(key);
  const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  /**
   * The editor using the panel: { html() (its insides, '' closes it), click(action, dataset), tapped(hex) (a tap on the
   * map), closed() }.
   */
  let owner;
  let panel;
  let shown;
  let folded = (() => { try { return localStorage.getItem(FOLD_KEY) === '1'; } catch { return false; } })();
  const phone = () => { try { return window.matchMedia('(max-width: 575.98px)').matches; } catch { return false; } };
  const foldedNow = () => folded && phone();
  /** The finger on the title row, and until when the click that ends its swipe is ignored. */
  let drag;
  let ignoreClickUntil = 0;

  const placeMenu = (wrap) => {
    const toggle = wrap.querySelector('[data-toggle="dropdown"]');
    const menu = wrap.querySelector('.dropdown-menu');
    if (toggle === null || menu === null) return;
    menu.classList.remove('voyage-menu-fixed');
    const r = toggle.getBoundingClientRect();
    const box = menuPlace(r, menu.offsetHeight, window.innerHeight);
    menu.style.setProperty('--voyage-menu-top', `${box.top}px`);
    menu.style.setProperty('--voyage-menu-left', `${r.left}px`);
    menu.style.setProperty('--voyage-menu-width', `${r.width}px`);
    menu.style.setProperty('--voyage-menu-height', `${box.height}px`);
    menu.classList.add('voyage-menu-fixed');
  };
  /**
   * On a phone the game's combat bar floats over the bottom of the map: the panel stands above it, so its buttons can
   * be pressed during a fight. The bar shows, hides and grows while the panel is open.
   */
  let barWatch;
  const lift = () => {
    try {
      const map = panel?.parentElement;
      const bar = document.getElementById('combat-footer-minibar')?.getBoundingClientRect();
      if (!map) return;
      const over = phone() && bar !== undefined && bar.height > 0 ? Math.max(0, Math.ceil(map.getBoundingClientRect().bottom - bar.top)) : 0;
      panel.style.setProperty('--voyage-route-lift', `${over}px`);
    } catch (e) { log('route panel not lifted', e); }
  };
  const watchBar = (on) => {
    barWatch?.disconnect();
    barWatch = undefined;
    const bar = document.getElementById('combat-footer-minibar');
    if (!on || bar === null || typeof ResizeObserver === 'undefined') return;
    barWatch = new ResizeObserver(lift);
    barWatch.observe(bar);
  };
  const resized = () => { closeMenus(); lift(); };
  const closeMenus = () => { for (const x of panel?.querySelectorAll('.dropdown.show [data-toggle="dropdown"]') ?? []) window.jQuery?.(x).dropdown('hide'); };

  const render = () => {
    if (owner === undefined) return;
    const next = owner.html();
    if (next === '') { close(); return; }
    if (panel === undefined || !panel.isConnected) {
      panel = document.createElement('div');
      panel.id = 'voyage-route';
      panel.className = 'voyage-ui block block-rounded bg-combat-inner-dark p-2';
      panel.addEventListener('click', onClick);
      panel.addEventListener('pointerdown', onPointerDown);
      // A menu stands over the map at its button's place, so the panel's scroll can't cut it; it closes when the panel
      // scrolls.
      window.jQuery?.(panel).on('shown.bs.dropdown', (e) => { try { placeMenu(e.target); } catch (err) { log('route menu not placed', err); } });
      // Captured: the scroll is the body's, inside the panel.
      panel.addEventListener('scroll', closeMenus, { passive: true, capture: true });
      cartographyMap.append(panel);
    }
    if (next !== shown) {
      // The body is drawn anew: it keeps where it was scrolled to.
      const top = panel.querySelector('.voyage-route-body')?.scrollTop ?? 0;
      const refocus = state.keepFocus?.(panel);
      panel.innerHTML = next;
      shown = next;
      const body = panel.querySelector('.voyage-route-body');
      if (body !== null) body.scrollTop = top;
      refocus?.();
      state.tips?.apply(panel);
    }
    panel.classList.remove('d-none');
    panel.classList.toggle('voyage-route-folded', folded);
    panel.parentElement?.classList.add('voyage-route-open');
  };
  /**
   * Lets go of the hex picked on the map: the game's panel about it stands over this one on a phone (.885), and while a
   * route is being set a tap adds a stop, so nothing else would close it.
   */
  const unpick = () => {
    try {
      const hex = game.cartography?.activeMap?.selectedHex;
      if (hex !== undefined) game.cartography.deselectHexOnClick(hex);
    } catch (e) { log('hex not let go', e); }
  };
  /** Opens the panel for `next`; an editor already in it is closed first, its changes dropped. */
  const open = (next) => {
    if (owner !== undefined && owner !== next) close();
    unpick();
    owner = next;
    shown = undefined;
    window.addEventListener('resize', resized);
    render();
    lift();
    watchBar(true);
  };
  function close() {
    const was = owner;
    owner = undefined;
    shown = undefined;
    panel?.parentElement?.classList.remove('voyage-route-open');
    panel?.classList.add('d-none');
    window.removeEventListener('resize', resized);
    watchBar(false);
    if (panel !== undefined) panel.innerHTML = '';
    try { was?.closed?.(); } catch (e) { log('route editor not closed cleanly', e); }
  }

  const setFolded = (on) => {
    if (on === folded) return;
    folded = on;
    try { localStorage.setItem(FOLD_KEY, on ? '1' : '0'); } catch {}
    render();
  };
  // The grip takes vertical swipes only; the game's sideways menu swipe stays off while a finger is on it.
  const setSwipes = (off) => { try { if (typeof disableSwipeEvents !== 'undefined') disableSwipeEvents = off; } catch {} };
  const endDrag = (e) => {
    if (drag === undefined || e.pointerId !== drag.id) return;
    const { x, y } = drag;
    drag = undefined;
    window.removeEventListener('pointerup', endDrag);
    window.removeEventListener('pointercancel', endDrag);
    setSwipes(false);
    if (e.type !== 'pointerup' || owner === undefined) return;
    const out = sheetSwipe(e.clientX - x, e.clientY - y, folded);
    if (out.moved) ignoreClickUntil = performance.now() + 350;
    setFolded(out.folded);
  };
  function onPointerDown(e) {
    if (e.button !== 0 || !phone() || !(e.target instanceof Element) || e.target.closest('.voyage-route-grab') === null) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    setSwipes(true);
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);
  }
  function onClick(e) {
    const b = e.target instanceof Element ? e.target.closest('[data-route]') : null;
    if (b === null || owner === undefined) return;
    if (b.dataset.route === 'fold') { if (performance.now() >= ignoreClickUntil) setFolded(!folded); return; }
    if (b.getAttribute('aria-disabled') === 'true') { state.refused?.(b.dataset.why); return; }
    try { owner.click(b.dataset.route, b.dataset, b); } catch (err) { log('route editor failed', err); }
  }
  try {
    ctx.patch(Cartography, 'onHexTap').replace(function (original, hex) {
      if (owner !== undefined && hex?.map === this.activeMap) {
        try { owner.tapped(hex); } catch (e) { log('route tap failed', e); }
        return undefined;
      }
      return original(hex);
    });
  } catch (e) { log('route tap not patched', e); }

  // ---- the pieces both editors draw --------------------------------------------------------------------------------
  /** The title row: the name, the state shown while folded (`count` and `time`, trusted), the grip. */
  const headHtml = (title, count, time = '') => `<div class="voyage-route-head"><h5 class="voyage-route-title font-w600">${esc(title)}</h5>`
    + `<span class="voyage-route-count text-muted">${count}${time === '' ? '' : `<span class="voyage-walk-dot" aria-hidden="true">·</span>${time}`}</span>`
    + `<button type="button" class="voyage-route-grab" data-route="fold" data-tip-touch="off" aria-expanded="${!folded}" aria-label="${esc(t(folded ? 'MOD_VOY_ROUTE_UNFOLD' : 'MOD_VOY_ROUTE_FOLD'))}"><svg viewBox="0 0 36 10" aria-hidden="true"><path d="M3 7.5 18 2.5 33 7.5"/></svg></button></div>`;
  const iconBtn = (action, at, icon, label, off, cls = 'btn-outline-info') => `<button type="button" class="btn btn-sm ${off ? 'btn-outline-secondary disabled' : cls} voyage-route-icon" data-route="${action}" data-at="${at}" aria-label="${esc(label)}" title="${esc(label)}"${off ? ' aria-disabled="true"' : ''}><i class="fa ${icon}" aria-hidden="true"></i></button>`;
  /** A footer button: greyed with its reason on hover and in a toast when it can't be used now. */
  const footBtn = (action, cls, label, why) => (why === undefined || why === ''
    ? `<button type="button" class="btn btn-sm ${cls}" data-route="${action}">${esc(label)}</button>`
    : `<button type="button" class="btn btn-sm btn-outline-secondary disabled" data-route="${action}" aria-disabled="true" data-why="${esc(why)}" title="${esc(why)}">${esc(label)}</button>`);
  /** A name of three words or more keeps its last two together, while the pair fits the row beside the buttons ("Beginning Port" does, "du commencement" broke inside the word, .886). */
  const keepEnd = (x) => String(x).replace(/^(.*\S) (\S+) (\S+)$/, (all, a, b, c) => (b.length + c.length < 14 ? `${a} ${b}\u00a0${c}` : all));
  /** One stop's row: its number, name, and the move and remove buttons. */
  const stopRow = (i, n, name) => '<div class="voyage-route-stop">'
    + `<span class="voyage-route-num" aria-hidden="true">${i + 1}</span>`
    + `<span class="voyage-route-name font-w600">${esc(keepEnd(name))}</span>`
    + `<span class="voyage-route-btns">${iconBtn('up', i, 'fa-arrow-up', t('MOD_VOY_ROUTE_UP'), i === 0)}${iconBtn('down', i, 'fa-arrow-down', t('MOD_VOY_ROUTE_DOWN'), i === n - 1)}`
    + `${iconBtn('remove', i, 'fa-times', t('MOD_VOY_ROUTE_REMOVE'), false, 'btn-outline-danger')}</span></div>`;

  const api = { open, close, render, foldedNow, setFolded, unfold: () => { folded = false; }, isOpen: (who) => owner !== undefined && owner === who, /** A route is being set: a hex is shown by moving the map there, never picked (a pick is a stop). */ busy: () => owner !== undefined, headHtml, iconBtn, footBtn, keepEnd, stopRow };
  state.routePanel = api;
  // Drawn again in a new language, once every name in it is set.
  state.onLanguage?.(() => setTimeout(() => { try { render(); } catch (e) { log('route panel not redrawn', e); } }));
  return api;
}
