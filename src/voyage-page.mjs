// The Voyage skill page: ship, hold, stores, travels and the compass stages, plus "Show map". The
// ship block builds the first dinghy and says where the ship is (phase 3b, src/ship.mjs). The container is inserted
// on interfaceAvailable because the game calls skill.initMenus() right after that hook and SkillHeaderElement looks
// for <skill-header data-skill-id> then.

// Modal buttons: confirm green, cancel blue outline (the game's default cancel is red; grey means disabled).
const SWAL_CLASS = { popup: 'voyage-ui', confirmButton: 'btn btn-success m-1', cancelButton: 'btn btn-outline-info m-1' };

export const CONTAINER_ID = 'voyage-container';
export const PAGE_ID = 'voyage:Voyage';
const CARTOGRAPHY_PAGE_ID = 'melvorAoD:Cartography';

export function install(ctx, { state, model, shipModel, storesModel, supplyModel, rules, pageLayout, helpLayout, helpHtml, HELP_WIDTH, shortNumber, decimal, wideCount, log }) {
  const t = (key, vars) => (vars === undefined ? getLangString(key) : templateLangString(key, vars));
  /** "Load (+500 food)": the brackets come from the language, full-width in Chinese and Japanese. */
  const paren = (name, detail) => (detail ? t('MOD_VOY_PAREN', { name, detail }) : name);
  /** The same brackets round HTML, and the space before them (none before "（"). */
  const wideParen = () => t('MOD_VOY_PAREN', { name: '', detail: '' }).startsWith('（');
  const br = (html) => (wideParen() ? `（${html}）` : `(${html})`);
  const sp = () => (wideParen() ? '' : ' ');
  const { pctOf } = helpLayout;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  /** A name of three words or more never leaves its last word alone on a line. */
  const keepEnd = (x) => String(x).replace(/^(\S+ .*\S) (\S+)$/, '$1\u00a0$2');
  const part = (name) => document.querySelector(`#${CONTAINER_ID} [data-voyage="${name}"]`);
  const skill = () => { try { return game.skills.getObjectByID(model.SKILL_ID); } catch { return undefined; } };
  const pageOf = (id) => { try { return game.pages.getObjectByID(id); } catch { return undefined; } };

  /**
   * Amounts typed into the action blocks, per block: { item, n }. Kept across redraws (the page redraws as GP, logs
   * or the bank change) and dropped when another item is picked.
   */
  const amounts = {};
  const amountFor = (action, itemId, fallback, max) => {
    const a = amounts[action];
    const n = a !== undefined && a.item === itemId ? a.n : fallback;
    return Math.max(1, Math.min(max, Math.floor(n)));
  };

  ctx.onInterfaceAvailable(() => {
    try {
      if (document.getElementById(CONTAINER_ID) !== null) return;
      const template = document.getElementById('voyage-page-template');
      if (template === null) { console.error('[Voyage] page template missing'); return; }
      // Two elements share id="main-container": anchor on a known page container instead.
      const anchor = document.getElementById('township-container') ?? document.getElementById('thieving-container');
      const fragment = document.importNode(template.content, true);
      if (anchor !== null) anchor.after(fragment); else document.querySelector('main')?.append(fragment);
      const container = document.getElementById(CONTAINER_ID);
      const button = part('show-map');
      const map = pageOf(CARTOGRAPHY_PAGE_ID);
      if (button !== null) {
        if (map === undefined) button.classList.add('d-none');
        else button.onclick = () => showMap(false); // the map as it was left (user feedback, build .50)
      }
      // The "?" next to each block title: that block's chapter in the Captain's Journal (phase 4), else its popup.
      container?.querySelectorAll('[data-voyage-help]').forEach((b) => {
        // Standing routes are a page of the Guide, not a chapter.
        b.onclick = () => { const topic = b.dataset.voyageHelp; if (topic === 'routes') { state.journal?.learn?.('routes', true); state.journal?.open({ guide: 'routes' }); } else if (state.journal !== undefined) state.journal.open({ chapter: topic }); else showHelp(topic); };
      });
      // The storyline's pill opens its tab in the Captain's Journal.
      const storyRow = part('story-row');
      const openStory = (e) => {
        if (!(e.target instanceof Element)) return;
        if (e.target.closest('[data-voyage-story="open"]') !== null) state.story?.openBook?.();
        else if (e.target.closest('[data-voyage-story="plan"]') !== null) state.story?.planStep?.();
      };
      if (storyRow !== null) storyRow.onclick = openStory;
      const storyCard = part('story-card');
      if (storyCard !== null) storyCard.onclick = openStory;
      // The status row's second line (compass and travels, build .146) folds; the time stays. Open or closed is a
      // per-browser choice.
      const toggle = part('status-toggle');
      const more = part('status-more');
      if (toggle !== null && more !== null) {
        const STATUS_KEY = 'voyage-status-open';
        const show = (open) => {
          toggle.setAttribute('aria-expanded', `${open}`);
          toggle.querySelector('i')?.classList.replace(open ? 'fa-caret-right' : 'fa-caret-down', open ? 'fa-caret-down' : 'fa-caret-right');
          more.classList.toggle('d-none', !open);
        };
        show((() => { try { return localStorage.getItem(STATUS_KEY) !== '0'; } catch { return true; } })());
        toggle.onclick = () => {
          const open = toggle.getAttribute('aria-expanded') !== 'true';
          show(open);
          try { localStorage.setItem(STATUS_KEY, open ? '1' : '0'); } catch {}
          render(); // the season chip shows while the fold is shut (.367)
        };
      }
      // The blocks move and fold (build .203).
      try {
        if (container !== null && pageLayout !== undefined) state.pageLayout = pageLayout.mod.install(ctx, { container, L: pageLayout.L, t, tips: state.tips, onLanguage: state.onLanguage, log });
      } catch (e) { log('page layout failed', e); }
      try { watchHeads(container); watchBar(container?.querySelector('.voyage-status-top') ?? null); } catch (e) { log('title rows failed', e); }
      try { state.backup?.mount(container); } catch (e) { log('backup buttons failed', e); }
      // Delegated listeners: the blocks are re-rendered as innerHTML.
      part('ship')?.addEventListener('click', (e) => {
        state.planner?.onClick(e); // Navigator's Charts, in the Shipwright row (build .205)
        state.routesPage?.onClick(e); // the Route Book, beside them (round 8)
        if (state.fleet?.onClick?.(e, render) === true) { render(); return; } // a Folk boat's line, or one to build
        const target = e.target instanceof Element ? e.target.closest('[data-voyage-action]') : null;
        if (target === null) return;
        const kind = target.dataset.kind ?? 'boat';
        if (target.dataset.voyageAction === 'build') { if (state.ship?.build()) render(); }
        else if (target.dataset.voyageAction === 'shipwright') { shipwrightOpen(!shipwrightOpen()); render(); }
        else if (target.dataset.voyageAction === 'upgrade' || target.dataset.voyageAction === 'buy') {
          // A hull purchase asks first, by the game's shop-confirm setting (build .386); a blocked one speaks its blocker.
          const up = target.dataset.voyageAction === 'upgrade';
          const k = target.dataset.kind === 'ship' ? 'ship' : 'boat';
          const go = () => { if (up ? state.ship?.upgrade(k) : state.ship?.buy()) render(); };
          const info = up ? state.ship?.upgradeInfo?.(k) : state.ship?.buyInfo?.();
          if (info === undefined || info.blocker !== undefined) go();
          else helpLayout.confirmBuy({ name: t(shipModel.tierNameKey(info.hull.tier)), picture: ctx.getResourceUrl(info.hull.media), didRender: state.popupDidRender, costs: up ? state.ship.upgradeCosts(k) : state.ship.buyCosts(), num: shortNumber, upgrade: up }, go);
        }
        else if (target.dataset.voyageAction === 'find') showMap(true, kind);
        else if (target.dataset.voyageAction === 'fit-slot') state.fitUi?.openFit?.(kind, Number(target.dataset.slot), render);
        else if (target.dataset.voyageAction === 'fit-stop') state.fitUi?.openStop?.(kind, render);
      });
      // The land and sign squares (build .162): the shop and the sign's place on the map (planting and picking it up: the
      // Here panel, builds .166 and .169).
      // A chip on the bar opens what it is about (build .367): Compass & Travels, or the folded block, scrolled to.
      part('status')?.addEventListener('click', (e) => {
        if (e.target instanceof Element && e.target.closest('[data-voyage-wait="cancel"]') !== null) { state.clock?.cancelWait?.(); render(); }
      });
      part('status-chips')?.addEventListener('click', (e) => {
        const to = e.target instanceof Element ? e.target.closest('[data-voyage-open]')?.dataset.voyageOpen : undefined;
        if (to === undefined) return;
        if (to === 'status') {
          if (part('status-toggle')?.getAttribute('aria-expanded') !== 'true') part('status-toggle')?.click();
          part('status-more')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
          return;
        }
        state.pageLayout?.unfold?.(to);
        const b = part(to);
        b?.scrollIntoView({ block: 'start', behavior: 'smooth' });
        b?.querySelector('.voyage-block-fold')?.focus({ preventScroll: true });
        render();
      });
      part('land-col')?.addEventListener('click', (e) => {
        const target = e.target instanceof Element ? e.target.closest('[data-voyage-land]') : null;
        if (target === null || state.land === undefined) return;
        const what = target.dataset.voyageLand;
        if (what === 'shop') state.land.openShop();
        else if (what === 'locate') { const poi = state.land.signPoi(); if (poi !== undefined) showMap(false, 'boat', poi.hex); }
      });
      // Plan a voyage (build .119): src/planner.mjs draws and handles its block.
      part('plan')?.addEventListener('click', (e) => state.planner?.onClick(e));
      part('routes')?.addEventListener('click', (e) => { if (state.routesPage?.onClick(e) === true) render(); });
      part('hold')?.addEventListener('click', (e) => {
        // The runs you carry sit under the hold (build .205): their board and plan buttons, and their "?".
        if (e.target instanceof Element && e.target.closest('[data-errands-help]') !== null) { if (state.journal !== undefined) state.journal.open({ guide: state.cargo?.count?.() === 0 ? 'board' : 'cargo' }); return; }
        state.cargo?.onPageClick(e);
        const target = e.target instanceof Element ? e.target.closest('[data-voyage-action], [data-voyage-preset]') : null;
        if (target === null) return;
        const kind = target.closest('[data-hold-kind]')?.dataset.holdKind ?? 'boat';
        if (target.dataset.voyagePreset !== undefined) { preset(target, `take-${kind}`); return; }
        if (target.dataset.voyageAction === 'hold-pick') { holdPicked[kind] = target.dataset.item; render(); }
        else if (target.dataset.voyageAction === 'hold-fold') { holdOpen[target.dataset.kind] = target.getAttribute('aria-expanded') !== 'true'; render(); }
        else if (target.dataset.voyageAction === 'take') {
          const item = boxItem(`take-${kind}`);
          const n = wholeTyped(`take-${kind}`);
          if (item !== undefined && n === 0) { state.hold?.refuseAmount(); return; }
          if (item !== undefined && state.hold?.take(item, n, kind) > 0) { delete amounts[`take-${kind}`]; render(); }
        } else if (target.dataset.voyageAction === 'sell') {
          const item = boxItem(`take-${kind}`);
          const n = wholeTyped(`take-${kind}`);
          if (item !== undefined && n === 0) { state.hold?.refuseAmount(); return; }
          if (item !== undefined) state.hold?.sell(item, n, kind, () => { delete amounts[`take-${kind}`]; render(); });
        }
      });
      // The Crew (phase 6c): Come with me, and Put ashore with its work dialog.
      if (part('crew') !== null && typeof ResizeObserver === 'function') new ResizeObserver(() => fitCrew(part('crew'))).observe(part('crew'));
      part('crew')?.addEventListener('click', (e) => {
        const target = e.target instanceof Element ? e.target.closest('[data-voyage-action]') : null;
        if (target === null || state.crew === undefined) return;
        const id = target.dataset.folk;
        if (target.dataset.voyageAction === 'crew-come') { if (state.crew.comeAlong(id)) render(); }
        else if (target.dataset.voyageAction === 'crew-ashore') state.crew.askAshore(id, render);
        // A stowaway aboard (the flat mechanics): hired at the usual price.
        else if (target.dataset.voyageAction === 'stow-hire') {
          if (target.getAttribute('aria-disabled') === 'true') state.refused?.(target.dataset.why);
          else if (state.events?.hire?.()) render();
        }
        // Walking alone (6d): Send… and Stop here.
        else if (target.dataset.voyageAction === 'crew-send') state.walks?.askSend(id, render);
        else if (target.dataset.voyageAction === 'walk-stop') state.walks?.askStop(id, render);
        // Couriers (round 4): the route editor, on the map.
        else if (target.dataset.voyageAction === 'courier-route') state.routeEditor?.open(id);
        // Crew duties (round 7): the duty picker.
        else if (target.dataset.voyageAction === 'crew-duty') state.fitUi?.openDuty?.(id, render);
      });
      part('stores')?.addEventListener('click', (e) => {
        const target = e.target instanceof Element ? e.target.closest('[data-voyage-action], [data-voyage-preset]') : null;
        if (target === null) return;
        if (target.dataset.voyagePreset !== undefined) { preset(target, 'load'); return; }
        const action = target.dataset.voyageAction;
        if (action === 'pick') { picked = target.dataset.item; render(); return; }
        if (action === 'never') {
          const item = game.items.getObjectByID(target.dataset.item ?? '');
          if (item !== undefined && target instanceof HTMLInputElement && state.stores?.setNever?.(item, target.checked)) render();
          return;
        }
        if (action === 'repair') { if (state.ship?.repair(target.dataset.kind ?? 'boat')) render(); return; }
        if (action === 'careen-stop') { if (state.ship?.stopCareen?.(target.dataset.kind ?? 'boat')) render(); return; }
        if (action === 'load') {
          const item = boxItem('load');
          const n = typed('load');
          if (item === undefined || n <= 0) return;
          // Eaten or sold since the page was drawn: nothing is loaded in its place.
          if (game.bank.getQty(item) <= 0) { render(); return; }
          if (state.stores?.load(item, n) !== undefined) { delete amounts.load; render(); }
        }
      });
      // Typing keeps the amount and updates the main button's preview ("Load (+120 HP)").
      container?.addEventListener('input', (e) => {
        const input = e.target instanceof HTMLInputElement ? e.target : null;
        const action = input?.dataset.voyageAmount;
        if (action === undefined) return;
        amounts[action] = { item: input.dataset.item, n: Number(input.value) || 0 };
        refreshMain(action);
        helpLayout.capLine?.(input, input.closest('.voyage-action'), t);
      });
      // A redraw waits while you type (focus in an amount box); it runs when the box loses focus.
      container?.addEventListener('focusout', () => { if (deferred) { deferred = false; setTimeout(render, 0); } });
      if (container !== null) window.jQuery?.(container).on('hidden.bs.dropdown', () => { if (deferred) { deferred = false; setTimeout(render, 0); } });
      // A redraw also waits while a pointer is held down on the page (put, below): the click lands on the button pressed.
      container?.addEventListener('pointerdown', (e) => { pressed = e.target instanceof Element ? e.target : null; });
      const release = () => { pressed = null; if (deferred) { deferred = false; setTimeout(render, 0); } };
      window.addEventListener('pointerup', release);
      window.addEventListener('pointercancel', release);
    } catch (e) { console.error('[Voyage] page insert failed', e); }
  });

  /**
   * The item an action block's amount box was drawn for. The buttons act on this one, never on the latest pick: a
   * redraw that waits (a press held down) can already have moved the pick to another item.
   */
  const boxItem = (action) => game.items.getObjectByID(document.querySelector(`#${CONTAINER_ID} [data-voyage-amount="${action}"]`)?.dataset.item ?? '');
  /** The amount box of an action block, clamped to 1..max; 0 when there is none or it is empty. */
  const typed = (action) => {
    const input = document.querySelector(`#${CONTAINER_ID} [data-voyage-amount="${action}"]`);
    if (input === null) return 0;
    const max = Number(input.max) || 0;
    const n = Math.floor(Number(input.value) || 0);
    return n <= 0 ? 0 : Math.min(max, n);
  };
  /** The same box for Take and Sell: only plain whole digits count, so "1.5" or "1e9" never moves a surprising amount. */
  const wholeTyped = (action) => {
    const input = document.querySelector(`#${CONTAINER_ID} [data-voyage-amount="${action}"]`);
    return input !== null && /^\d+$/.test(input.value.trim()) ? typed(action) : 0;
  };
  /** A blue preset puts its amount in the box (it never acts on its own). */
  const preset = (button, action) => {
    const input = document.querySelector(`#${CONTAINER_ID} [data-voyage-amount="${action}"]`);
    if (input === null) return;
    input.value = button.dataset.voyagePreset;
    amounts[action] = { item: input.dataset.item, n: Number(input.value) };
    refreshMain(action);
    helpLayout.capLine?.(input, input.closest('.voyage-action'), t); // an amount that fits takes "At most N" away
  };
  /** The load preview: what the typed amount adds to the stores. */
  let loadPreview;
  /** The load button's verb: "Stock up", or "Salt the stores" with Curing Salt picked. */
  let loadVerb = 'MOD_VOY_PAGE_STORES_LOAD';
  // Local supply (4.4a): where a load of n comes from when it draws more than one place, or ''.
  let loadSplit;
  const refreshMain = (action) => {
    if (action !== 'load' || loadPreview === undefined) return;
    const btn = document.querySelector(`#${CONTAINER_ID} [data-voyage-action="load"]`);
    const n = typed('load');
    if (btn !== null) btn.textContent = n > 0 ? paren(t(loadVerb), loadPreview(n)) : t(loadVerb);
    if (btn !== null) btn.disabled = n <= 0;
    const split = document.querySelector(`#${CONTAINER_ID} .voyage-load-split`);
    if (split !== null) split.textContent = n > 0 ? loadSplit?.(n) ?? '' : '';
  };

  /**
   * Opens the map. `onShip`: centred on the moored vessel `kind` ('boat' or 'ship', the ship block's buttons);
   * otherwise as it was left.
   */
  const showMap = (onShip, kind = 'boat', at = undefined) => {
    const map = pageOf(CARTOGRAPHY_PAGE_ID);
    if (map === undefined) return;
    state.openPage(map);
    const hex = at ?? (!onShip || state.ship?.inVessel?.() === kind ? undefined : state.ship?.hex(kind));
    if (hex !== undefined) setTimeout(() => { try { state.ship.centreOn(hex); } catch (e) { log('map centre failed', e); } }, 100);
  };

  const qty = (n) => numberWithCommas(n);
  /** "(you have …)" in a full-width bracket (Chinese, Japanese), which brings its own space: no word space or margin. */
  const wideBracket = () => t('MOD_VOY_PAGE_HAVE', { count: '' }).startsWith('（');
  /** No space after full-width punctuation (Chinese, Japanese): "船体：" runs straight on. */
  const gap = (s) => (/[。！？：、）」]$/.test(s) ? '' : ' ');
  /** A cost: icon, amount and what you have, both short (2.5M (you have 12.3M); the brackets are in the string, full-width in Chinese and Japanese); red with the words when short (never colour alone). */
  // A cost as a cell (the UI/UX scan, 15 Dec 2026): the amount green when you have it, red when short, the item named
  // (.309, scan C-10); what you have is in its tooltip, which a tap reaches. A full-width bracket brings its own space.
  const costIcon = (media, need, have, title, itemId) => {
    const tip = `${title}${wideBracket() ? '' : ' '}${t('MOD_VOY_PAGE_HAVE', { count: shortNumber(have) })}`;
    return `<span class="voyage-cost voyage-cost-cell" title="${esc(tip)}"${itemId ? ` data-tip-item="${esc(itemId)}"` : ` data-tip-media="${esc(media)}"`}><img src="${media}" alt="">`
      + `<b class="${have >= need ? 'voyage-cost-ok' : 'text-danger'}">${shortNumber(need)}</b>${itemId ? `<span class="voyage-cost-name">${esc(title)}</span>` : ''}</span>`;
  };
  /** A hull's traits as chips (short forms); the full sentence is the row's tooltip. */
  const hullChips = (id) => {
    const key = `MOD_VOY_HULL_CHIPS_${String(id).toUpperCase()}`;
    const raw = t(key);
    if (raw === key || raw === '') return `<small class="text-muted">${esc(t(shipModel.hullBlurbKey(id)))}</small>`;
    return `<div class="voyage-hull-chips" title="${esc(t(shipModel.hullBlurbKey(id)))}">${raw.split('|').map((x) => `<span class="voyage-hull-chip">${esc(x.trim())}</span>`).join('')}</div>`;
  };
  /** A block head's pill (the UI/UX scan, Folks' Overview look): text, then a bar when `pct` is given. */
  const headPill = (text, pct, cls = '') => headPillHtml(esc(text), pct, cls);
  const headPillHtml = (html, pct, cls = '') => `<span class="voyage-head-pill-text${cls ? ` ${cls}` : ''}">${html}</span>`
    + (pct === undefined ? '' : `<span class="voyage-head-bar" aria-hidden="true"><i style="width: ${Math.max(0, Math.min(100, Math.round(pct)))}%"></i></span>`);
  /** The Compass & Travels fold's finished compass: its rows open or shut (shut at first). */
  let compassOpen = false;
  /**
   * The Travels head's pill (the UI/UX scan, as Folks' Overview): the next Voyage level that unlocks something, what it
   * unlocks, and the XP from the last such level to it. Empty past the last one.
   */
  const milestonePill = () => {
    const sk = state.voyageSkill?.();
    if (sk === undefined) return '';
    const ms = (sk.milestones ?? []).filter((m) => typeof CustomSkillMilestone === 'undefined' || m instanceof CustomSkillMilestone).slice().sort((a, b) => a.level - b.level);
    const next = ms.find((m) => sk.level < m.level);
    if (next === undefined) return '';
    const prev = ms.filter((m) => m.level <= sk.level).pop()?.level ?? 1;
    let pct = 0;
    try { const a = exp.levelToXP(prev); const b = exp.levelToXP(next.level); pct = b > a ? ((sk.xp - a) / (b - a)) * 100 : 0; } catch {}
    const text = t('MOD_VOY_PAGE_NEXT_PILL', { level: `${next.level}`, text: String(next.name) });
    // Its two parts apart, so the dot between them goes when the second drops to a line of its own.
    const [when, ...what] = text.split(/ ·[ \u00a0]/);
    const html = what.length === 0 ? esc(text) : `<span>${esc(when)}</span><span>${esc(what.join(' ·\u00a0'))}</span>`;
    return headPillHtml(html, pct, `voyage-head-pill-long${what.length === 0 ? '' : ' voyage-pill-parts'}`) + `<span class="font-w600 voyage-head-pill-pct">${Math.max(0, Math.min(99, Math.floor(pct)))}%</span>`;
  };
  /**
   * The Ship head's pill (the UI/UX scan): the next hull the Shipwright builds and how many of its costs you have, with
   * a bar; the level it needs while you are below it. The small boat's next hull comes before the first big ship: it
   * is the nearer step. What keeps it from being built is the tooltip. Empty when there is none.
   */
  const shipNext = () => { const api = state.ship; return api.big() != null ? api.upgradeInfo?.('ship') : api.upgradeInfo?.('boat') ?? api.buyInfo?.(); };
  const shipPill = () => {
    const api = state.ship;
    if (api?.boat?.() == null) return '';
    const info = shipNext();
    if (info === undefined) return '';
    const spec = info.upgrade ?? info.spec;
    if (spec === undefined) return '';
    const parts = [[spec.gp, game.gp.amount]];
    for (const { id, quantity } of spec.items ?? []) { const it = game.items.getObjectByID(id); if (it !== undefined) parts.push([quantity, game.bank.getQty(it)]); }
    if (info.why === 'level') {
      const level = state.voyageSkill?.()?.level ?? 1;
      return headPill(`${t(shipModel.hullNameKey(info.hull.id))} ·\u00a0${t('MOD_VOY_HELP_HOLD_AT_LEVEL', { level: `${spec.level}` })}`, (level / spec.level) * 100);
    }
    const k = parts.filter(([need, have]) => have >= need).length;
    return headPill(t('MOD_VOY_PAGE_SHIP_PILL', { hull: t(shipModel.hullNameKey(info.hull.id)), k: `${k}`, n: `${parts.length}` }), (k / parts.length) * 100);
  };
  /** A grey section band inside a block. */
  const section = (html) => `<div class="voyage-section">${html}</div>`;
  /**
   * An action block, one row (the user, build .157): the amount box and its blue presets on the left, the
   * green main button on the right. Too narrow for one line, the button drops under them and fills the line.
   */
  /** `before`: a second action ahead of the main one ({ action, label, cls }), as the hold's red Sell (build .265). */
  const actionBlock = ({ action, amount = action, itemId, max, value, presets, main, before }) =>
    `<div class="voyage-action"><div class="voyage-hold-row${before === undefined ? '' : ' voyage-hold-row-pair'}">` +
    `<input type="number" min="1" max="${max}" value="${value}" inputmode="numeric" class="form-control voyage-hold-qty" data-voyage-amount="${amount}" data-item="${esc(itemId)}" aria-label="${esc(t('MOD_VOY_PAGE_AMOUNT'))}">` +
    `<div class="voyage-hold-presets">${presets.filter((p) => p.n > 0).map((p) => `<button type="button" class="btn btn-sm btn-info" data-voyage-preset="${p.n}">${esc(p.label)}</button>`).join('')}</div>` +
    (before === undefined
      ? `<button type="button" class="btn btn-success voyage-hold-go" data-voyage-action="${action}">${esc(main)}</button>`
      : `<div class="voyage-hold-gos"><button type="button" class="btn ${before.cls} voyage-hold-before" data-voyage-action="${before.action}">${esc(before.label)}</button>` +
        `<button type="button" class="btn btn-success voyage-hold-go" data-voyage-action="${action}">${esc(main)}</button></div>`) +
    '</div></div>';
  /** Item chips (bank-style), the picked one filled blue; the name is in a line under them for touch. */
  // A food marked Never load (food priority) is dimmed with a badge, its title saying so.
  const chips = (items, pickedId, action, title) =>
    `<div class="voyage-store-items">${items.map((x) => {
      const name = x.never === true ? t('MOD_VOY_PAGE_STORES_NEVER_TIP', { item: title(x) }) : title(x);
      return `<button type="button" class="btn btn-sm voyage-store-item ${x.item.id === pickedId ? 'btn-info' : 'btn-outline-info'}${x.never === true ? ' voyage-store-never' : ''}" ` +
        `data-voyage-action="${action}" data-item="${esc(x.item.id)}" data-tip-item="${esc(x.item.id)}" title="${esc(name)}" aria-label="${esc(name)}" aria-pressed="${x.item.id === pickedId}">` +
        `<img src="${x.item.media}" alt=""><small>${shortNumber(x.qty)}</small>${x.never === true ? '<i class="fa fa-ban voyage-store-never-badge" aria-hidden="true"></i>' : ''}</button>`;
    }).join('')}</div>`;

  const shipHtml = () => {
    const api = state.ship;
    const ship = api?.boat();
    if (api === undefined || ship === undefined) return `<div class="text-warning">${t('MOD_VOY_PAGE_NO_SHIP')}</div>`;
    const icon = (hull) => `<img class="voyage-hull-icon mr-2" src="${ctx.getResourceUrl(hull.media)}" alt="">`;
    if (ship === null) {
      const hull = shipModel.HULLS.dinghy;
      const b = shipModel.dinghyBuild(api.canFish?.() !== false);
      const costs = [costIcon(game.gp.media, b.gp, game.gp.amount, game.gp.name)];
      for (const { id, quantity } of b.items) {
        const item = game.items.getObjectByID(id);
        if (item !== undefined) costs.push(costIcon(item.media, quantity, game.bank.getQty(item), item.name, item.id));
      }
      const why = api.buildBlocker();
      // No dead disabled button: the reason stands where the button would be.
      return section(`<div class="d-flex align-items-center">${icon(hull)}<div><div>${t('MOD_VOY_PAGE_NO_SHIP_YET')}</div>` +
          `${hullChips(hull.id)}</div></div>`) +
        section(`<div class="voyage-big-head mt-0">${t('MOD_VOY_PAGE_BUILD_COST')}</div><div class="voyage-cost-cells">${costs.join('')}</div>` + // one sub-heading look (.309, scan A-19)
          // A cost short says nothing more (the user, 7 Dec 2026): the red amount says it.
          (why
            ? (why === t('MOD_VOY_SHIP_BLOCK_NO_MATERIALS') ? '' : `<div class="text-warning mt-2">${esc(why)}</div>`)
            : `<div class="voyage-hold-main"><button type="button" class="btn btn-success" data-voyage-action="build">${t('MOD_VOY_PAGE_BUILD_BUTTON')}</button></div>` +
              `<small class="d-block text-center text-muted mt-1">${t('MOD_VOY_PAGE_BUILD_HINT')}${api.canFish?.() !== false ? ` ${t('MOD_VOY_PAGE_BUILD_HINT_HAT')}` : ''}</small>`));
    }
    // The hull's wear is in Stores (build .205: what a sail costs); what you can buy is in the Shipwright row.
    // One band per vessel, read alike (the UI/UX review, 7 Dec 2026): no "Your big ship" head repeating the brig's picture.
    // The boats built for Folks lie under your own vessels.
    return vesselRow('boat') + (api.big() != null ? vesselRow('ship') : '') + (state.fleet?.html?.() ?? '') + shipwrightHtml();
  };
  /**
   * The Crew (phase 6c): the Folks with you and the berths they ride in, and the Folks within a hex who could come
   * along. Put ashore asks what the Folk should work here; a reason stands where a button can't be.
   */
  const crewHtml = () => {
    const c = state.crew;
    const crew = c.list();
    const near = c.near();
    const busy = c.busy();
    const ashoreWhy = c.ashoreRefusal();
    // A row as the Folk's card has it: its rank's portrait, the name, and its health as a bar coloured like the card's
    // (green over half, amber over a quarter, red below), the game's heart before it.
    const CM = state.crewModel;
    const pctOf = (share) => `${Math.round(share * 100)}`;
    const foodOut = (state.stores?.stores?.()?.food ?? 1) <= 0;
    const heart = (() => { try { return game.hitpoints.media; } catch { return undefined; } })();
    const hpBlock = (f, along) => {
      if (f.maxHp === undefined) return '';
      const hp = f.hp ?? f.maxHp;
      const pct = Math.max(0, Math.min(100, Math.round((hp / f.maxHp) * 100)));
      const tone = pct > 50 ? 'success' : pct > 25 ? 'warning' : 'danger';
      let out = `<div class="voyage-crew-hp">${heart ? `<img class="skill-icon-xxs" src="${esc(heart)}" alt="">` : ''}`
        + `<div class="progress voyage-crew-hpbar" role="presentation"><div class="progress-bar bg-${tone}" style="width:${pct}%"></div></div>`
        + `<small class="text-${tone}">${esc(t('MOD_VOY_CREW_HP', { hp: numberWithCommas(hp), max: numberWithCommas(f.maxHp) }))}</small>`;
      // Along with you: its share of your food by rank, and how many hexes on empty stores it would live through,
      // amber once the food is gone.
      if (along && CM !== undefined) {
        const share = CM.foodShare(f.tier);
        out += `<small class="voyage-crew-eats ${share < 1 ? 'text-success' : share > 1 ? 'text-warning' : 'text-muted'}" title="${esc(t('MOD_VOY_CREW_EATS_TIP', { rank: rankName(f.tier), pct: pctOf(share) }))}">`
          + `<img class="skill-icon-xxs mr-1" src="${esc(ctx.getResourceUrl('assets/ration.webp'))}" alt="">${esc(t('MOD_VOY_CREW_EATS', { pct: pctOf(share) }))}</small>`;
        const n = CM.hungryHexes(f.hp, f.maxHp);
        const key = n === 0 ? 'MOD_VOY_CREW_LASTS_NONE' : n === 1 ? 'MOD_VOY_CREW_LASTS_ONE' : 'MOD_VOY_CREW_LASTS';
        const cls = !foodOut ? 'text-muted' : n === 0 ? 'text-danger font-w600' : 'text-warning';
        out += `<small class="voyage-crew-lasts ${cls}" title="${esc(t('MOD_VOY_CREW_LASTS_TIP', { hp: numberWithCommas(CM.hungerDamage(f.maxHp)) }))}">`
          + `<i class="fa fa-skull mr-1" aria-hidden="true"></i>${esc(t(key, { n: `${n}` }))}</small>`;
      }
      return `${out}</div>`;
    };
    const row = (f, extra, button, along = false, skillIcon = '', note = '') => `<div class="voyage-crew-row">`
      + (f.portrait ? `<img class="voyage-crew-face" src="${esc(f.portrait)}" alt="">` : '')
      + `<div class="voyage-crew-who"><div>${nameWithBracket(f.name, `<small class="text-muted">${br(`${esc(rankName(f.tier))}${skillIcon}${extra}`)}</small>`, Boolean(extra))}</div>${hpBlock(f, along)}${note}</div>`
      + `${button}</div>`;
    // Berths: each vessel you own, the one you are in marked.
    const inV = c.inVessel();
    const berths = ['boat', 'ship'].filter((kind) => state.ship?.vessel?.(kind) != null).map((kind) => {
      const v = state.ship.vessel(kind);
      return `<span class="voyage-crew-berth${kind === inV ? ' font-w600' : ' text-muted'}"><img class="voyage-hold-part-icon mr-1" src="${ctx.getResourceUrl(shipModel.HULLS[v.hull].media)}" alt="">${esc(t(c.berthsFor(kind) === 1 ? 'MOD_VOY_CREW_BERTHS_ONE' : 'MOD_VOY_CREW_BERTHS', { hull: t(shipModel.hullNameKey(v.hull)), n: `${c.berthsFor(kind)}` }))}</span>`;
    });
    let html = berths.length > 0 ? `<div class="voyage-crew-berths">${berths.join('')}</div>` : `<div class="text-muted">${esc(t('MOD_VOY_CREW_NO_VESSEL'))}</div>`;
    // Send… (6d): with Walking Orders, for a Folk with you or within a hex; the dialog says where and what it costs.
    const wk = state.walks;
    const sendBtn = (f) => (wk === undefined || wk.sendRefusal(f) !== undefined ? ''
      : `<button type="button" class="btn btn-sm btn-outline-info" data-voyage-action="crew-send" data-folk="${esc(f.id)}">${esc(t('MOD_VOY_WALK_SEND_OPEN'))}</button>`);
    const buttons = (...parts) => { const b = parts.filter((x) => x !== ''); return b.length > 1 ? `<div class="voyage-crew-buttons">${b.join('')}</div>` : b.join(''); };
    const ashoreBtn = (f) => buttons(state.fitUi?.dutyButton?.(f) ?? '', ashoreWhy !== undefined ? ''
      : `<button type="button" class="btn btn-sm btn-outline-info" data-voyage-action="crew-ashore" data-folk="${esc(f.id)}">${esc(t('MOD_VOY_CREW_ASHORE_BUTTON'))}</button>`, sendBtn(f));
    html += crew.length === 0
      ? `<div class="text-muted mt-2">${esc(t('MOD_VOY_CREW_NONE'))}</div>`
      : `<div class="voyage-big-head">${esc(t('MOD_VOY_CREW_WITH_HEAD'))}</div>${crew.map((f) => row(f, '', ashoreBtn(f), true, '', state.fitUi?.dutyNote?.(f) ?? '')).join('')}` +
        (ashoreWhy !== undefined && ashoreWhy !== busy ? `<small class="d-block text-warning mt-1">${esc(ashoreWhy)}</small>` : '');
    // A stowaway aboard (the flat mechanics): Hire at its share of the Shop's price, or it goes ashore at the next land
    // you stand on.
    const stow = state.events?.stowaway?.();
    if (stow !== undefined) {
      // The Hire button stays, greyed with its reason under it (licence, slot or coin, build .386), so the price shows.
      const why = state.events.hireRefusal();
      const gp = shortNumber(state.events.price() ?? 0);
      const off = why !== undefined;
      const btn = `<button type="button" class="btn btn-sm ${off ? 'btn-outline-secondary disabled' : 'btn-success'}" data-voyage-action="stow-hire"${off ? ` aria-disabled="true" data-why="${esc(why)}" title="${esc(why)}"` : ''}>${esc(t('MOD_VOY_STOW_HIRE', { name: stow.name, gp }))}</button>`;
      const note = `<small class="d-block text-muted">${esc(t('MOD_VOY_STOW_LATER_LINE', { name: stow.name }))}</small>`;
      html += `<div class="voyage-big-head">${esc(t('MOD_VOY_STOW_HEAD'))}</div>${row({ name: stow.name, tier: stow.tier, portrait: stow.portrait }, '', btn, false, '', note)}`;
    }
    if (near.length > 0) {
      const statusWord = (f) => {
        if (f.status === 'idle') return t('MOD_VOY_PANEL_FOLK_IDLE');
        return game.skills.getObjectByID(f.skillId ?? '')?.name ?? '';
      };
      const comeBtn = (f) => {
        const why = c.comeRefusal(f.id);
        return buttons(why !== undefined ? '' : `<button type="button" class="btn btn-sm btn-outline-success" data-voyage-action="crew-come" data-folk="${esc(f.id)}">${esc(t('MOD_VOY_CREW_COME_BUTTON'))}</button>`, sendBtn(f));
      };
      const refusal = near.map((f) => c.comeRefusal(f.id)).find((w) => w !== undefined && w !== '' && w !== busy);
      html += `<div class="voyage-big-head">${esc(t('MOD_VOY_CREW_NEAR_HEAD'))}</div>${near.map((f) => {
        const w = statusWord(f);
        const media = f.status === 'idle' ? undefined : game.skills.getObjectByID(f.skillId ?? '')?.media;
        const sep = getLangString('MOD_VOY_GATE_LIST_SEP');
        return row(f, w === '' ? '' : `${media ? '' : sep}${w}`, comeBtn(f), false, media ? `${sep}<img class="skill-icon-xxs voyage-crew-skill" src="${esc(media)}" alt="">` : '');
      }).join('')}` +
        (refusal !== undefined ? `<small class="d-block text-warning mt-1">${esc(refusal)}</small>` : '') +
        (near.some((f) => f.skillId !== null) && refusal === undefined && busy === undefined ? `<small class="d-block text-muted mt-1">${esc(t('MOD_VOY_CREW_COME_STOPS'))}</small>` : '');
    }
    // Under way or adrift: one line says why no button shows, under both lists.
    if (busy !== undefined && (crew.length > 0 || near.length > 0)) html += `<small class="d-block text-warning mt-2">${esc(busy)}</small>`;
    // Walking alone (6d): where each is going and the time left; Stop here from anywhere.
    const walking = wk?.walking?.() ?? [];
    if (walking.length > 0) {
      html += `<div class="voyage-big-head">${esc(t('MOD_VOY_WALK_HEAD'))}</div>${walking.map(({ folk, walk }) => row(folk, '',
        `<button type="button" class="btn btn-sm btn-outline-danger" data-voyage-action="walk-stop" data-folk="${esc(folk.id)}">${esc(t('MOD_VOY_WALK_STOP_BUTTON'))}</button>`,
        false, '', `<small class="d-block text-muted voyage-walk-line">${esc(t('MOD_VOY_WALK_CARD', { to: walk.to, left: walk.leftText }))}</small>`
          // What it foraged on the way (round 2), kept for a hungry hex.
          + (walk.found > 0 && state.stores?.hp ? `<small class="d-block text-muted voyage-walk-line">${esc(t('MOD_VOY_WALK_CARD_FOUND', { amount: t('MOD_VOY_UNIT_FOOD', { n: state.stores.hp(walk.found) }) }))}</small>` : ''))).join('')}`;
    }
    // Couriers (round 4): where each is heading, and its route.
    const couriers = state.couriers?.rows?.() ?? [];
    if (couriers.length > 0) {
      html += `<div class="voyage-big-head">${esc(t('MOD_VOY_COURIER_HEAD'))}</div>${couriers.map(({ folk, line, warn }) => row(folk, '',
        `<button type="button" class="btn btn-sm btn-outline-info" data-voyage-action="courier-route" data-folk="${esc(folk.id)}">${esc(t('MOD_VOY_COURIER_ROUTE_BUTTON'))}</button>`,
        false, '', `<small class="d-block ${warn ? 'text-warning' : 'text-muted'} voyage-walk-line">${esc(line)}</small>`)).join('')}`;
    }
    // No standing hint (the UI/UX review, 7 Dec 2026: the rule sits behind the Crew "?"): one amber line only with Folks
    // aboard and the stores low or out, the conditional pattern the under-way crew line uses.
    const have = state.stores?.enabled?.() === true ? state.stores.stores() : undefined;
    const low = have !== undefined && crew.length > 0 && (have.food < storesModel.LOW.food || have.fuel < storesModel.LOW.fuel);
    return section(html + (low ? `<div class="text-warning voyage-crew-low"><i class="fa fa-exclamation-triangle mr-1" aria-hidden="true"></i>${esc(t('MOD_VOY_CREW_LOW'))}</div>` : ''));
  };
  /** The Shipwright row folds open (closed by default), per browser. */
  const SHIPWRIGHT_KEY = 'voyage-shipwright-open';
  const shipwrightOpen = (set) => {
    if (set !== undefined) { try { localStorage.setItem(SHIPWRIGHT_KEY, set ? '1' : '0'); } catch {} return set; }
    try { return localStorage.getItem(SHIPWRIGHT_KEY) === '1'; } catch { return false; }
  };
  /**
   * The Shipwright (build .205, the user: one folded row for what you buy): the next hull of each vessel, the brig
   * while you have none, Navigator's Charts, then the Route Book. Folded, it says how many are ready to buy now.
   */
  const shipOffers = () => {
    const api = state.ship;
    const offers = [];
    const up = api.upgradeInfo?.('boat');
    if (up !== undefined) offers.push({ html: upgradeHtml('boat'), ready: up.blocker === undefined });
    if (api.big() != null) {
      const big = api.upgradeInfo?.('ship');
      if (big !== undefined) offers.push({ html: upgradeHtml('ship'), ready: big.blocker === undefined });
    } else {
      const buy = api.buyInfo?.();
      if (buy !== undefined) offers.push({ html: bigHtml(), ready: buy.blocker === undefined });
    }
    const nav = state.planner?.open?.() === true && state.planner.owned?.() !== true ? state.planner.navHtml?.() ?? '' : '';
    if (nav !== '') offers.push({ html: nav, ready: state.planner.navReady?.() === true });
    const book = state.routesPage?.bookHtml?.() ?? '';
    if (book !== '') offers.push({ html: book, ready: state.routesPage.bookReady() });
    for (const o of state.fleet?.offers?.() ?? []) offers.push(o); // the boats built for Folks
    return offers;
  };
  const shipwrightHtml = () => {
    const offers = shipOffers();
    if (offers.length === 0) return '';
    const open = shipwrightOpen();
    const ready = offers.filter((o) => o.ready).length;
    const note = ready > 0
      ? `<span class="text-success">${esc(t(ready === 1 ? 'MOD_VOY_PAGE_SHIPWRIGHT_READY_ONE' : 'MOD_VOY_PAGE_SHIPWRIGHT_READY', { n: `${ready}` }))}</span>`
      : `<span class="text-muted">${esc(t(offers.length === 1 ? 'MOD_VOY_PAGE_SHIPWRIGHT_OFFER_ONE' : 'MOD_VOY_PAGE_SHIPWRIGHT_OFFER', { n: `${offers.length}` }))}</span>`;
    return `<div class="voyage-shipwright"><button type="button" class="voyage-shipwright-head" data-voyage-action="shipwright" aria-expanded="${open}">` +
      `<i class="fa ${open ? 'fa-caret-down' : 'fa-caret-right'}" aria-hidden="true"></i><b class="voyage-big-head my-0">${esc(t('MOD_VOY_PAGE_SHIPWRIGHT'))}</b>${note}</button>` +
      (open ? `<div class="voyage-shipwright-body">${offers.map((o) => o.html).join('')}</div>` : '') + '</div>';
  };
  /** A vessel's line: its name, where it is, and Find it on the map while you are not in it. */
  const vesselRow = (kind) => {
    const api = state.ship;
    const v = api.vessel(kind);
    const hull = shipModel.HULLS[v.hull];
    const where = api.inVessel() === kind ? t('MOD_VOY_PAGE_ABOARD')
      : kind === 'boat' && v.aboard === true ? t('MOD_VOY_PAGE_ON_BIG', { hull: esc(api.hullName(api.big())) })
        : t(kind === 'ship' ? 'MOD_VOY_PAGE_AT_ANCHOR' : 'MOD_VOY_PAGE_MOORED', { where: esc(api.whereIs(v)) });
    const off = !api.enabled() && kind === 'boat' ? `<div class="text-warning">${t(game.tutorial?.complete === false ? 'MOD_VOY_PAGE_TUTORIAL' : 'MOD_VOY_PAGE_RULES_OFF')}</div>` : '';
    const find = api.inVessel() === kind || (kind === 'boat' && v.aboard === true) ? ''
      : `<button type="button" class="btn btn-sm btn-outline-info" data-voyage-action="find" data-kind="${kind}">${t('MOD_VOY_PAGE_FIND_SHIP')}</button>`;
    return section(`<div class="voyage-row"><div class="d-flex align-items-center"><img class="voyage-hull-icon mr-2" src="${ctx.getResourceUrl(hull.media)}" alt="">` +
      `<div><div><b>${esc(t(shipModel.hullNameKey(hull.id)))}</b>${esc(t('MOD_VOY_COLON'))}${where}</div>${off}</div></div>${find}</div>` +
      // Its fittings (round 7): a slot a cell, tapped for the picker.
      (state.fitUi?.slotsHtml?.(kind) ?? ''));
  };
  /**
   * The big ship (build .150): bought at a port, shown from the start with what it
   * costs and why it can't be bought yet, like the longboat; once owned, nothing here (its line is in the Ship block,
   * its hull in Stores, build .205).
   */
  const bigHtml = () => {
    const api = state.ship;
    if (api.big() != null) return '';
    const info = api.buyInfo?.();
    if (info === undefined) return '';
    const { hull, spec, blocker, why } = info;
    const costs = [costIcon(game.gp.media, spec.gp, game.gp.amount, game.gp.name)];
    for (const { id, quantity } of spec.items) {
      const item = game.items.getObjectByID(id);
      if (item !== undefined) costs.push(costIcon(item.media, quantity, game.bank.getQty(item), item.name, item.id));
    }
    return section(`<div class="d-flex align-items-center"><img class="voyage-hull-icon mr-2" src="${ctx.getResourceUrl(hull.media)}" alt="">` +
        `<div><div class="voyage-big-head my-0">${esc(t('MOD_VOY_PAGE_BRIG_COST'))}</div>${hullChips(hull.id)}</div></div>` +
      `<div class="voyage-cost-cells mt-2">${costs.join('')}</div>` +
      // A cost short says nothing more: the cost in red, with what you have in brackets, says it (the user, 7 Dec 2026).
      (blocker !== undefined
        ? (why === 'cost' ? '' : `<div class="text-warning mt-2">${esc(blocker)}</div>`)
        : `<div class="voyage-hold-main"><button type="button" class="btn btn-success" data-voyage-action="buy">${esc(t('MOD_VOY_PAGE_BRIG_BUTTON'))}</button></div>` +
          `<small class="d-block text-center text-muted mt-1">${esc(t('MOD_VOY_PAGE_BRIG_HINT'))}</small>`));
  };

  /**
   * The next hull (phase 4, build .142): shown from the start with the reason it can't be built yet, so the longboat
   * is a goal before it is a button. `kind` 'ship': the brig's galleon (.152).
   */
  const upgradeHtml = (kind = 'boat') => {
    const info = state.ship?.upgradeInfo?.(kind);
    if (info === undefined) return '';
    const { hull, upgrade, blocker, why } = info;
    const word = t(shipModel.tierNameKey(hull.tier));
    const costs = [costIcon(game.gp.media, upgrade.gp, game.gp.amount, game.gp.name)];
    for (const { id, quantity } of upgrade.items) {
      const item = game.items.getObjectByID(id);
      if (item !== undefined) costs.push(costIcon(item.media, quantity, game.bank.getQty(item), item.name, item.id));
    }
    const old = state.ship.hullName(state.ship.vessel(kind));
    return section(`<div class="d-flex align-items-center"><img class="voyage-hull-icon mr-2" src="${ctx.getResourceUrl(hull.media)}" alt="">` +
        `<div><div class="voyage-big-head my-0">${esc(t('MOD_VOY_PAGE_UPGRADE_COST', { hull: word }))}</div>${hullChips(hull.id)}</div></div>` +
      `<div class="voyage-cost-cells mt-2">${costs.join('')}</div>` +
      (info.yard > 0 ? `<small class="d-block text-center text-muted mt-1">${esc(t('MOD_VOY_STORY_YARD_LINE', { gp: numberWithCommas(info.yard) }))}</small>` : '') +
      // Blue, not green: spending to make the ship better for good is an upgrade (the user, 8 Dec 2026).
      (blocker !== undefined
        ? (why === 'cost' ? '' : `<div class="text-warning mt-2">${esc(blocker)}</div>`)
        : `<div class="voyage-hold-main"><button type="button" class="btn btn-primary" data-voyage-action="upgrade" data-kind="${kind}">${esc(t('MOD_VOY_PAGE_UPGRADE_BUTTON'))}</button></div>` +
          `<small class="d-block text-center text-muted mt-1">${esc(t('MOD_VOY_PAGE_UPGRADE_HINT', { old }))}</small>`));
  };

  /**
   * The hold's slots as crates (build .133, the user: "sockets waiting for cargo"): one recessed cell per slot with a
   * crate drawn side-on, an empty one waiting, a stowed item sitting inside its crate with its count. A filled crate
   * picks the item, as the chips did.
   */
  const CRATE_SVG = '<svg class="voyage-crate-art" viewBox="0 0 48 40" aria-hidden="true" fill="none" stroke="currentColor" stroke-linejoin="round">'
    + '<rect x="2.5" y="4.5" width="43" height="33" rx="2" stroke-width="2.2"/>'
    + '<path d="M8.5 5v32M39.5 5v32" stroke-width="2"/>'
    + '<path d="M8.5 15.5h31M8.5 26.5h31" stroke-width="1.2" opacity=".7"/>'
    + '<path d="M9.5 36 38.5 6" stroke-width="2"/>'
    + '<circle cx="5.5" cy="8" r=".9" fill="currentColor" stroke="none"/><circle cx="42.5" cy="8" r=".9" fill="currentColor" stroke="none"/>'
    + '<circle cx="5.5" cy="34" r=".9" fill="currentColor" stroke="none"/><circle cx="42.5" cy="34" r=".9" fill="currentColor" stroke="none"/></svg>';
  const holdOpen = {};
  const crates = (items, slots, pickedId, kind) => {
    const cells = [];
    // The full crates, then the empty slots as one tile with their count (build .367, the user, picking it from three
    // ways): a fixed cell that wraps as any slot does, so it needs no row length, and an empty galleon's hold stays one
    // tile, not rows of empty crates (.309, scan A-16/A2-15). A tap shows every empty slot; one empty slot is just drawn.
    const empty = Math.max(0, slots - items.length);
    const open = holdOpen[kind] === true || empty === 1;
    const shown = open ? empty : 0;
    for (let i = 0; i < items.length + shown; i++) {
      const x = items[i];
      if (x === undefined) { cells.push(`<div class="voyage-crate" role="img" aria-label="${esc(t('MOD_VOY_HOLD_CRATE_EMPTY'))}">${CRATE_SVG}</div>`); continue; }
      // Packed cargo (phase 4): a sealed sack or crate with its goods on it, not picked or taken out.
      const seal = state.cargo?.sealOf(x.entry);
      if (seal !== undefined) {
        const label = t(seal.c === 'sack' ? 'MOD_VOY_HOLD_SEALED_SACK' : 'MOD_VOY_HOLD_SEALED_CRATE', { item: x.item.name, n: numberWithCommas(x.qty), port: seal.port ?? '?' });
        cells.push(`<div class="voyage-crate voyage-crate-sealed" role="img" data-tip-item="${esc(x.item.id)}" title="${esc(label)}" aria-label="${esc(label)}">${state.cargo.art(seal.c, x.item, 'voyage-cargo-art voyage-cargo-art-cell')}</div>`);
        continue;
      }
      const label = `${x.item.name}${t('MOD_VOY_COLON')}${numberWithCommas(x.qty)}`;
      cells.push(`<button type="button" class="voyage-crate voyage-crate-full${x.item.id === pickedId ? ' voyage-crate-picked' : ''}" data-voyage-action="hold-pick" data-item="${esc(x.item.id)}" data-tip-item="${esc(x.item.id)}" title="${esc(label)}" aria-label="${esc(label)}" aria-pressed="${x.item.id === pickedId}">`
        + `${CRATE_SVG}<img src="${x.item.media}" alt=""><span class="voyage-crate-qty${wideCount(shortNumber(x.qty)) ? ' voyage-crate-qty-wide' : ''}">${shortNumber(x.qty)}</span></button>`);
    }
    if (!open && empty > 0) {
      cells.push(`<button type="button" class="voyage-crate voyage-crate-more" data-voyage-action="hold-fold" data-kind="${kind}" aria-expanded="false" aria-label="${esc(t('MOD_VOY_HOLD_MORE_SLOTS', { n: `${empty}` }))}">`
        + `${CRATE_SVG}<span class="voyage-crate-more-n">${numberWithCommas(empty)}</span><span class="voyage-crate-more-word">${esc(t('MOD_VOY_HOLD_EMPTY_WORD'))}</span></button>`);
    }
    const fold = open && empty > 1 ? `<button type="button" class="voyage-hold-fold" data-voyage-action="hold-fold" data-kind="${kind}" aria-expanded="true"><i class="fa fa-caret-up mr-1" aria-hidden="true"></i>${esc(t('MOD_VOY_HOLD_FOLD_SLOTS'))}</button>` : ''; // up: the slots above fold away (the user, 29 Oct 2026)
    return `<div class="voyage-crates">${cells.join('')}</div>${fold}`;
  };

  /**
   * The hold (build .72; its own block since build .86): what it carries, and taking things back to the bank. One per
   * vessel (build .150): `kind` 'boat' or 'ship'.
   */
  const holdPicked = {};
  const holdHtml = (kind) => {
    const h = state.hold;
    if (h === undefined) return '';
    const all = h.contents(kind);
    const why = h.blocker(kind);
    // Packed cargo sits in the grid but is never picked: it leaves the hold only where it is going.
    const items = all.filter((x) => x.entry?.cargo === undefined);
    const sealed = items.length < all.length ? `<div class="mt-2">${esc(t('MOD_VOY_HOLD_SEALED_NOTE'))}</div>` : '';
    // Empty: the crates say so ("18 empty"); how to stow is in the block's "?" (the user, 7 Dec 2026).
    if (items.length === 0) return crates(all, h.slots(kind), undefined, kind) + sealed;
    if (!items.some((x) => x.item.id === holdPicked[kind])) holdPicked[kind] = items[0].item.id;
    const sel = items.find((x) => x.item.id === holdPicked[kind]);
    let html = crates(all, h.slots(kind), holdPicked[kind], kind) + sealed +
      `<div class="mt-2">${esc(t('MOD_VOY_PAGE_HOLD_SELECTED', { item: sel.item.name, count: numberWithCommas(sel.qty) }))}</div>`;
    if (why !== undefined) return `${html}<div class="text-warning mt-2">${esc(why)}</div>`;
    html += actionBlock({
      action: 'take', amount: `take-${kind}`, itemId: sel.item.id, max: sel.qty, value: amountFor(`take-${kind}`, sel.item.id, sel.qty, sel.qty),
      presets: [{ n: sel.qty - 1, label: t('MOD_VOY_HOLD_ALL_BUT_ONE') }, { n: sel.qty, label: t('MOD_VOY_PAGE_STORES_LOAD_ALL') }],
      main: t('MOD_VOY_HOLD_TAKE'),
      // Sell from the hold (build .265): red as the bank's Sell; where no trade is, the bank's own refusal says why.
      before: { action: 'sell', label: t('MOD_VOY_HOLD_SELL'), cls: 'btn-danger' },
    });
    return html;
  };

  /** Hull condition and repairs (phase 3d), for the vessel `kind`; in Stores since build .205. `named`: two vessels, so
   * the line says whose hull. */
  const hullHtml = (kind = 'boat', named = false) => {
    const info = state.ship?.repairInfo?.(kind);
    if (info === undefined) return '';
    const label = named ? esc(t('MOD_VOY_PAGE_HULL_OF', { hull: t(shipModel.hullNameKey(state.ship.vessel(kind).hull)) })) : t('MOD_VOY_PAGE_HULL_LABEL');
    const c = info.cond;
    const cls = c <= 0 ? 'bg-danger' : c < storesModel.WORN ? 'bg-warning' : 'bg-success';
    const pitch = game.items.getObjectByID('voyage:Pitch');
    const logs = game.items.getObjectByID('melvorD:Normal_Logs');
    // Any logs count, the cheapest first, so the tooltip names any logs, not Normal Logs; the rate is in the line under
    // the costs (the user, build .176: the tooltip only names the item).
    const costs = [costIcon(logs?.media ?? '', info.plan.full.logs, info.logs, t('MOD_VOY_PAGE_HULL_LOGS'), logs?.id)];
    if (pitch !== undefined) costs.push(costIcon(pitch.media, info.plan.full.pitch, info.pitch, pitch.name, pitch.id));
    // Careening (the flat mechanics): hauled out, the time left and Stop (the steps done so far stand).
    if (info.careen != null) {
      const left = state.clock?.duration?.(info.left) ?? '';
      return section(`<div class="d-flex align-items-center"><img class="voyage-hull-icon mr-2" src="${ctx.getResourceUrl('assets/hull_condition.webp')}" alt="">` +
        `<div class="flex-grow-1"><div><b>${label}</b>${gap(label)}${pctOf(c)} <span class="text-info">${esc(t(info.careen.patch === true ? 'MOD_VOY_PAGE_HULL_PATCHING' : 'MOD_VOY_PAGE_HULL_CAREENING', { cond: `${info.careen.to}`, left }))}</span></div>` +
        `<div class="progress voyage-hull-bar"><div class="progress-bar bg-info" style="width:${c}%"></div></div></div></div>` +
        // Not muted: it says the ship can't sail and what Stop loses, and what matters is never muted.
        // A patch at sea (round 7) holds the ship the same way, unless a seasoned Bosun patches under way.
        `<div class="mt-2">${esc(t(info.careen.patch !== true ? 'MOD_VOY_PAGE_HULL_CAREEN_NOTE' : state.fittings?.effects?.('ship')?.patchUnderWay === true ? 'MOD_VOY_PAGE_HULL_PATCH_UNDERWAY' : 'MOD_VOY_PAGE_HULL_PATCH_NOTE'))}</div>` +
        `<div class="voyage-hold-main"><button type="button" class="btn btn-outline-danger" data-voyage-action="careen-stop" data-kind="${kind}">${esc(t(info.careen.patch === true ? 'MOD_VOY_PAGE_HULL_PATCH_STOP' : 'MOD_VOY_PAGE_HULL_CAREEN_STOP'))}</button></div>`);
    }
    const worn = c < storesModel.WORN ? `<div class="text-warning mt-2">${esc(t('MOD_VOY_PAGE_HULL_WORN', { worn: `${storesModel.WORN}`, pct: `${Math.round((shipModel.WORN_TIME - 1) * 100)}` }))}</div>` : '';
    const action = info.blocker === undefined
      ? `${info.patch ? `<div class="mt-2">${esc(t('MOD_VOY_PAGE_HULL_PATCH_WHAT', { cond: `${state.fittingsModel.LOCKER.upTo}` }))}</div>` : ''}` +
        `<div class="voyage-hold-main"><button type="button" class="btn btn-success" data-voyage-action="repair" data-kind="${kind}">${t(info.patch ? 'MOD_VOY_PAGE_HULL_PATCH_TIME' : 'MOD_VOY_PAGE_HULL_REPAIR_TIME', { cond: `${info.plan.to}`, time: state.clock?.duration?.(info.ms) ?? '' })}</button></div>`
      : (c < 100 ? `<div class="text-warning mt-2">${esc(info.blocker)}</div>` : '');
    return section(`<div class="d-flex align-items-center"><img class="voyage-hull-icon mr-2" src="${ctx.getResourceUrl('assets/hull_condition.webp')}" alt="">` +
      `<div class="flex-grow-1"><div><b>${label}</b>${gap(label)}<span class="${c <= 0 ? 'text-danger' : c < storesModel.WORN ? 'text-warning' : ''}">${pctOf(c)}</span></div>` +
      `<div class="progress voyage-hull-bar"><div class="progress-bar ${cls}" style="width:${c}%"></div></div></div></div>` +
      worn + (c < 100 ? `<div class="d-flex flex-wrap align-items-center mt-2">${costs.join('')}</div>` : '') + action);
  };

  /** The item picked in the stores block (an id), kept while the page lives. */
  let picked;
  const PLACE_KEY = { port: 'MOD_VOY_STORES_PLACE_PORT', town: 'MOD_VOY_STORES_PLACE_TOWN', market: 'MOD_VOY_STORES_PLACE_MARKET', farm: 'MOD_VOY_STORES_PLACE_FARM' };
  const pct = (x) => pctOf(Math.round(x * 100));

  /**
   * The status row at the top of the page, under the skill header (user feedback, build .72): day or night and when it
   * turns, for now; other status items join it later. Each item is a chip; the row hides when it has none.
   */
  const statusItems = () => {
    const items = [];
    // The realm you stand in (Abyss round 3, the user): its picture and the game's own name for it, first in the row,
    // once there is a second map to be on (the Abyssal realm open, or you already across the portal).
    try {
      const abyss = state.abyss;
      const across = abyss?.onAbyss?.() === true;
      if (abyss !== undefined && (across || abyss.open?.() === true)) {
        const realm = across ? game.realms.getObjectByID('melvorItA:Abyssal') : game.defaultRealm;
        if (realm !== undefined) items.push(`<span class="voyage-status-item voyage-realm-chip"><img class="voyage-wx-icon mr-1" src="${esc(realm.media)}" alt="">${esc(realm.name)}</span>`);
      }
    } catch (e) { log('realm chip failed', e); }
    // Waiting out a storm (the flat mechanics): the voyage, the time left, Cancel; it may wrap on a phone.
    const ww = state.clock?.waitingStorm?.();
    if (ww !== undefined) {
      items.push(`<span class="voyage-status-item voyage-wait-chip text-info"><span><i class="fa fa-hourglass-half mr-1" aria-hidden="true"></i>${esc(t('MOD_VOY_STORM_WAIT_CHIP', { name: ww.name.replace(/\((-?\d+), (-?\d+)\)/g, '($1,\u00a0$2)'), left: state.clock.duration(ww.left) }))}</span>`
        + `<button type="button" class="btn btn-sm btn-outline-info" data-voyage-wait="cancel">${esc(t('MOD_VOY_STORM_WAIT_CANCEL'))}</button></span>`);
    }
    const tod = state.stores?.enabled() ? state.stores.timeOfDay?.() : undefined;
    if (tod !== undefined) {
      const now = tod.season ? t('MOD_VOY_PANEL_NIGHT_SEASON') : t(tod.night ? 'MOD_VOY_PANEL_NIGHT' : 'MOD_VOY_PANEL_DAY', { time: tod.until });
      items.push(`<span class="voyage-status-item ${tod.night ? 'text-info' : ''}"><i class="fa fa-${tod.night ? 'moon' : 'sun'} mr-1"></i>${esc(now)}</span>`);
    }
    return items;
  };
  /**
   * The season (phase 5c-1, the canvas's board 4): the year's four seasons with this one ringed and its time left, then
   * what it does in a sentence. A rare season names itself in the sentence. Nothing with the setting "Weather" off.
   */
  const seasonHtml = () => {
    const s = state.weather?.season?.();
    // "Weather" off with "Abyss weather" on: no Melvor year, but the Abyss keeps its sky and wind (17 Dec 2026).
    if (s === undefined) { const a = abyssSkyHtml(); return a === '' ? '' : `<div class="voyage-season">${a}</div>`; }
    const year = ['spring', 'summer', 'fall', 'winter'];
    // Build .296 (the user: "delete 'The north stays cold…', there is an entry in the Journal"): the season's sentence
    // and the calendar note moved to the band's tooltip; the time left sits on its own short line in the ringed cell
    // ("72h 0m", the compact time, builds .298 and .301, the hourglass before it), so the cell no longer wraps on a phone.
    const full = s.msLeft === undefined ? '' : (state.clock?.duration?.(s.msLeft) ?? '');
    const short = full;
    const left = short === '' ? '' : `<span class="voyage-season-left">${helpLayout.withTime('MOD_VOY_WX_PAGE_LEFT', { time: short })}</span>`;
    const icon = s.media ? `<img class="voyage-wx-icon mr-1" src="${esc(s.media)}" alt="">` : '';
    // Build .360 (the user, an iPhone SE: four names don't fit): every season has its picture, and on a phone the cells
    // show only the pictures, the names kept for screen readers; wider, only the season now shows its picture.
    const cells = year.map((k, i) => {
      const now = s.key === k;
      const media = now ? s.media : state.weather.seasonMedia?.(i);
      const pic = media ? `<img class="voyage-wx-icon voyage-season-pic${now ? '' : ' voyage-season-pic-phone'}" src="${esc(media)}" alt="">` : '';
      return `<span class="voyage-season-cell${now ? ' voyage-season-now text-info' : ''}"><span class="voyage-season-name">${pic}<span class="voyage-season-word">${esc(state.weather.seasonName?.(i) ?? k)}</span></span>${now ? left : ''}</span>`;
    }).join('');
    // A rare season is none of the four: its name and time left on a line of their own under the year.
    const rare = year.includes(s.key) ? '' : `<div class="voyage-season-text voyage-season-mid text-info font-w600">${icon}${esc(s.name)}${short === '' ? '' : ` ·\u00a0${helpLayout.withTime('MOD_VOY_WX_PAGE_LEFT', { time: short })}`}</div>`;
    const from = s.noTown ? t('MOD_VOY_WX_NO_TOWN') : t('MOD_VOY_WX_PAGE_FROM_TOWN');
    const tip = `${t(`MOD_VOY_WX_PAGE_${s.key.toUpperCase()}`)} ${from}`;
    // The Abyss (the user, 16 Dec 2026: "I don't really wanna hide Melvor seasons"): the year stays, named as the Melvor
    // realm's calendar, and the Abyss's own sky (it has no seasons) sits above its wind, with when it changes.
    let realmLabel = '';
    try {
      // The label whenever the Abyss is shown; the sky line only with "Abyss weather" on (sky() is undefined off).
      if (state.onAbyss?.() === true) {
        const melvor = game.defaultRealm?.name ?? '';
        if (melvor !== '') realmLabel = `<div class="voyage-season-text voyage-season-mid text-muted font-size-sm">${esc(t('MOD_VOY_WX_REALM_SEASONS', { realm: melvor }))}</div>`;
      }
    } catch (e) { log('Abyss realm label failed', e); }
    return `<div class="voyage-season">${realmLabel}<div class="voyage-season-year" title="${esc(tip)}">${cells}</div>${rare}${abyssSkyHtml()}</div>`;
  };
  /**
   * Under the year: the Abyss's sky (only with "Abyss weather" on; sky() is undefined off) with when it changes, then
   * the wind (phase 5c-2): where it blows from and when it turns, with Timed travel on; centred under the year (.296).
   */
  /** The muted second half of a centred line: after a dot, or on a line of its own without one where there is no room. */
  const sideNote = (html) => `<span class="voyage-side-note text-muted"><span class="voyage-side-dot"> ·\u00a0</span><span class="voyage-keep">${html}</span></span>`;
  const abyssSkyHtml = () => {
    let skyLine = '';
    try {
      const sk = state.weather?.sky?.();
      if (sk !== undefined) {
        const next = state.weather.skyNextHtml?.(sk) ?? '';
        skyLine = `<div class="voyage-season-text voyage-season-mid" title="${esc(sk.hint)}"><i class="fa ${esc(sk.icon)} fa-fw mr-2" aria-hidden="true"></i>`
          + `<span class="font-w600">${esc(sk.name)}</span>${next === '' ? '' : sideNote(next)}</div>`;
      }
    } catch (e) { log('Abyss sky line failed', e); }
    const w = state.weather?.wind?.();
    const wind = w === undefined ? '' : `<div class="voyage-season-text voyage-season-mid" title="${esc(t('MOD_VOY_WX_WIND_HINT_SHORT', state.weather?.hintVars?.() ?? {}))}"><i class="fa fa-long-arrow-alt-up voyage-wind-arrow mr-2" style="transform:rotate(${w.toward * 60}deg)" aria-hidden="true"></i>`
      + `${esc(t('MOD_VOY_WX_WIND_FROM', { side: w.word }))}${sideNote(helpLayout.withTime('MOD_VOY_WX_WIND_TURNS', { time: state.clock?.duration?.(w.msLeft) ?? '' }))}</div>`;
    return skyLine + wind;
  };
  /**
   * The Travels stats (build .146): read from what the save and the map already keep, so
   * nothing new is saved. A row whose source is missing is left out.
   */
  /** Hexes under no cloud, counted once per terrain version (the page counted all 944 per render before .401). */
  let openMemo = { version: undefined, n: 0 };
  const openCount = () => {
    const v = state.terrain?.version;
    if (openMemo.version !== v || v === undefined) {
      let n = 0;
      for (const h of state.terrain?.all() ?? []) if (h.cloud !== true) n++;
      openMemo = { version: v, n };
    }
    return openMemo.n;
  };
  const travelStats = (rec) => {
    const j = rec.journal ?? {};
    const rows = [];
    // Build .155 (the user: "coloring, bolding, icons"): an icon per row, the value bold, a thin bar under an "n of all".
    const img = (src) => `<img class="voyage-stat-icon" src="${src}" alt="">`;
    const fa = (cls) => `<i class="fa ${cls} voyage-stat-icon voyage-stat-fa" aria-hidden="true"></i>`;
    const row = (icon, key, value, cls = '', share) => rows.push(`<div class="voyage-stat"><span class="voyage-stat-label">${icon}${esc(t(key))}</span><span class="font-w600 ${cls}">${value}</span>` +
      (share === undefined ? '' : `<span class="voyage-stat-bar ${cls}" aria-hidden="true"><span style="width:${Math.round(Math.min(1, share) * 100)}%"></span></span>`) + '</div>');
    const of = (n, all) => `${numberWithCommas(n)} <small class="text-muted font-w400">${esc(t('MOD_VOY_PAGE_STAT_OF_ALL', { all: numberWithCommas(all) }))}</small>`;
    // The balance pass: hexes ever entered (each paid discovery XP once) and the level's travel cut.
    try {
      // The map shown (the world map or the Abyss): its open hexes against the hexes entered on it.
      const open = openCount();
      const m = state.mapM?.();
      const seen = model.visitedCount(typeof model.visitedOn === 'function' ? model.visitedOn(rec, m) : m === undefined ? rec.visited : '');
      if (open > 0) row(img(game.cartography.media), 'MOD_VOY_PAGE_STAT_VISITED', of(seen, open), 'voyage-stat-sea', seen / open);
    } catch {}
    try {
      const map = game.cartography.activeMap;
      const all = map?.pointsOfInterest?.size;
      const found = map === undefined ? 0 : [...map.discoveredPOIs].length;
      if (map !== undefined && all > 0) row(fa('fa-landmark'), 'MOD_VOY_PAGE_STAT_DISCOVERIES', of(found, all), 'voyage-stat-gold', found / all);
    } catch {}
    row(img(ctx.getResourceUrl('assets/chart_mining.webp')), 'MOD_VOY_PAGE_STAT_CHARTS', numberWithCommas((j.charted ?? []).length));
    const cut = model.travelDiscount(skill()?.level ?? 1);
    if (cut > 0) { try { row(img(game.gp.media), 'MOD_VOY_PAGE_STAT_DISCOUNT', t('MOD_VOY_PAGE_STAT_DISCOUNT_VALUE', { pct: decimal(cut, 2) }), 'text-success'); } catch {} }
    // Every world Voyage XP is multiplied by the level's factor (voyage-model xpFactor).
    const factor = model.xpFactor(skill()?.level ?? 1);
    if (factor > 1) { try { row(img(skill()?.media), 'MOD_VOY_PAGE_STAT_XP_FACTOR', `×${decimal(factor, 1)}`, 'text-success'); } catch {} }
    return `<div class="voyage-stats">${rows.join('')}</div>`;
  };
  /** The Travels head: the hexes behind you, large, with on foot and under sail as two coloured chips. */
  const travelHead = (rec) => {
    const total = rec.landHexes + rec.waterHexes;
    return `<div class="voyage-travel-head"><span class="voyage-travel-total">${numberWithCommas(total)}</span><span class="voyage-travel-label">${esc(t('MOD_VOY_PAGE_HEXES_BEHIND'))}</span></div>` +
      `<div class="voyage-travel-split">` +
      `<span class="voyage-travel-chip voyage-travel-foot"><i class="fa fa-shoe-prints mr-1" aria-hidden="true"></i>${esc(t('MOD_VOY_PAGE_HEXES_ON_FOOT', { n: numberWithCommas(rec.landHexes) }))}</span>` +
      `<span class="voyage-travel-chip voyage-travel-sail"><i class="fa fa-ship mr-1" aria-hidden="true"></i>${esc(t('MOD_VOY_PAGE_HEXES_UNDER_SAIL', { n: numberWithCommas(rec.waterHexes) }))}</span></div>`;
  };
  /**
   * The Crossroads Sign's square (build .162): one of not bought, carried or planted. Build .165 (the user): only the
   * portrait and the name show. Build .167 (the user): the portrait's tooltip says only "In the shop from level 35",
   * "Look for a special place..." while carried, or the place and its coords with its buffs under, one per line.
   */
  const signTile = (L) => {
    const face = (lines) => `<div class="voyage-land-face" data-tip-lines="${esc(JSON.stringify(lines))}"><div class="voyage-land-ring voyage-sign-ring"><img src="${L.signMedia()}" alt=""></div>` +
      `<div class="voyage-land-name">${esc(keepEnd(L.signName()))}</div></div>`;
    const plain = (lines) => helpLayout.sentences(...lines.map((l) => (typeof l === 'string' ? l : l.text)));
    if (!L.signOwned()) {
      const lines = [t('MOD_VOY_PAGE_SIGN_IN_SHOP', { level: `${state.landModel?.SIGN.level ?? 35}` })];
      return `<button type="button" class="voyage-land-body voyage-land-btn voyage-sign-off" data-voyage-land="shop" aria-label="${esc(helpLayout.sentences(L.signName(), plain(lines), t('MOD_VOY_PAGE_SIGN_SHOP')))}">${face(lines)}</button>`;
    }
    const poi = L.signPoi();
    if (poi === undefined) {
      const lines = [t('MOD_VOY_PAGE_SIGN_LOOK')];
      // No Plant here on the page (the user, build .169): the Here panel has it on a place with buffs.
      return `<div class="voyage-land-body" role="group" aria-label="${esc(helpLayout.sentences(L.signName(), plain(lines)))}">${face(lines)}</div>`;
    }
    // The game's display coords, as the hex tooltip and the Here panel show them, centred (the user, build .168); the
    // buffs under it in the game's colours.
    const at = (() => { try { const o = poi.hex.to_oddq(); return `(${o.col},\u00a0${o.row})`; } catch { return `(${poi.hex.q},\u00a0${poi.hex.r})`; } })();
    const lines = [{ text: `${poi.name} ${at}`, cls: 'text-center' }, ...L.signBuffSpans().map((b) => ({ text: b.textContent, cls: b.className || 'text-success' }))];
    // No Pick up here (the user, build .166): it is picked up from the Here panel on its hex.
    return `<div class="voyage-land-body" role="group" aria-label="${esc(helpLayout.sentences(L.signName(), plain(lines)))}">` +
      `<button type="button" class="btn btn-sm voyage-sign-locate" data-voyage-land="locate" title="${esc(t('MOD_VOY_PAGE_SIGN_LOCATE'))}" aria-label="${esc(t('MOD_VOY_PAGE_SIGN_LOCATE'))}"><i class="fa fa-map-marker-alt"></i></button>` +
      `${face(lines)}</div>`;
  };
  /** Rounded percentage of a cut: 0.245 -> 24.5. */
  const cutOf = (factor) => Math.round((1 - factor) * 1000) / 10;
  const clock = (h) => `${String(h).padStart(2, '0')}:00`;

  /**
   * The rules behind each block (user feedback, build .68: the page had too much text). Shown in a popup from the
   * block title's "?", which opens them as the Captain's Journal's "How it works" chapters (src/journal.mjs, phase 4); the
   * popup stays for a build where the journal failed to load.
   *
   * Help layout (build .87 user feedback): one grey band per idea, each with a short heading;
   * one sentence per paragraph; numbers in tables, not in sentences; the player's own skill bonuses together in a
   * "Your skills" band with the skill icon and the bonus in green. A section is { head?, warn?, body: [...] }; a body
   * item is a paragraph string, { text, cls } for a coloured one, or { table: { cols, rows } }, where a row is
   * { cells: [label, ...values], cls?: [per-value class], icon? }.
   */
  const skillName = (id, fallback) => { try { return game.skills.getObjectByID(id)?.name ?? fallback; } catch { return fallback; } };
  const terrainList = (classes) => classes.map((c) => t(`MOD_VOY_TERRAIN_${c}`)).join(getLangString('MOD_VOY_GATE_LIST_SEP'));

  /** Terrains grouped by what a hex costs, land first (cheapest first), then the sea. */
  const costRows = () => {
    const groups = new Map();
    for (const [cls, c] of Object.entries(storesModel.HEX_COST)) {
      const key = `${c.rations}|${c.fuel}`;
      if (!groups.has(key)) groups.set(key, { ...c, classes: [] });
      groups.get(key).classes.push(cls);
    }
    const sea = (g) => g.classes.every((c) => c === 'water' || c === 'shoal');
    return [...groups.values()]
      .sort((a, b) => (sea(a) - sea(b)) || (a.fuel - b.fuel) || (a.rations - b.rations))
      .map((g) => {
        const heavy = g.rations > 1 || g.fuel > 1;
        return {
          cells: [sea(g) ? t('MOD_VOY_HELP_AT_SEA') : terrainList(g.classes), t('MOD_VOY_UNIT_FOOD', { n: qty(g.rations * storesModel.RATION_HP) }), g.fuel > 0 ? decimal(g.fuel) : t('MOD_VOY_HELP_NONE')],
          cls: heavy ? ['text-warning', 'text-warning'] : ['', ''],
        };
      });
  };
  const HELP_PLACE_KEY = { port: 'MOD_VOY_HELP_PLACE_PORT', town: 'MOD_VOY_HELP_PLACE_TOWN', market: 'MOD_VOY_HELP_PLACE_MARKET', farm: 'MOD_VOY_HELP_PLACE_FARM' };
  const loadRows = () => [
    ...storesModel.LOAD_PLACES.map((p) => ({
      cells: [t(HELP_PLACE_KEY[p.id] ?? 'MOD_VOY_HELP_PLACE_FARM'), pct(p.food), pct(p.fuel)],
      cls: [p.food >= 1 ? 'text-success' : '', p.fuel >= 1 ? 'text-success' : ''],
    })),
    { cells: [t('MOD_VOY_HELP_PLACE_WILD'), t('MOD_VOY_HELP_NONE'), t('MOD_VOY_HELP_NONE')], cls: ['text-danger', 'text-danger'] },
  ];
  // The skill's icon comes from the popup's skill-name pass, so the row carries only the name.
  const skillRow = (id, fallback, level, text) => ({
    cells: [t('MOD_VOY_HELP_SKILL_LEVEL', { skill: skillName(id, fallback), level: `${level}` }), text],
    cls: ['text-success'],
  });

  /** A Folk's rank as Worker Folks names it (Trainee … Foreman). */
  const rankName = (tier) => state.rankName?.(tier) ?? tier;
  /** A Folk's name and its bracket: the name's last word moves with the bracket, so the bracket is never alone on a line. */
  const nameWithBracket = (name, bracket, several = false) => {
    if (several) return `<span class="font-w600">${esc(name)}</span>${sp()}<span class="voyage-keep">${bracket}</span>`;
    const words = String(name).trim().split(/\s+/);
    const last = words.pop();
    return `${words.length > 0 ? `<span class="font-w600">${esc(words.join(' '))}</span> ` : ''}<span class="voyage-keep"><span class="font-w600">${esc(last)}</span>${sp()}${bracket}</span>`;
  };
  const helpSections = (topic) => {
    const R = shipModel.REPAIR;
    const st = state.stores;
    const xpCols = [t('MOD_VOY_HELP_COL_HEX'), t('MOD_VOY_HELP_COL_XP')];
    // The gear's cuts (4.31): what is worn now and the ceiling, from gear.mjs; no line without the gear module.
    const gear = state.gear;
    const ge = () => { try { return gear?.effects?.() ?? {}; } catch { return {}; } };
    // Outside Ancient Relics mode the lines leave the relics out (the user, 22 Oct 2026: "drop if not on").
    const relicsOn = () => { try { return gear?.relicsOn?.() === true; } catch { return false; } };
    const NO_RELICS = {
      MOD_VOY_HELP_GEAR_WEAR: 'MOD_VOY_HELP_GEAR_WEAR_NR', MOD_VOY_HELP_GEAR_TOLL: 'MOD_VOY_HELP_GEAR_TOLL_NR',
      MOD_VOY_HELP_GEAR_SIGHT: 'MOD_VOY_HELP_GEAR_SIGHT_NR', MOD_VOY_HELP_GEAR_STORES: 'MOD_VOY_HELP_GEAR_STORES_NR',
    };
    const gearLine = (key, id, vars = {}) => {
      if (gear === undefined) return [];
      const v = ge()[id] ?? 0;
      const text = t(relicsOn() ? key : NO_RELICS[key] ?? key, { ...vars, pct: `${v}`, cap: `${gear.CAPS?.[id] ?? ''}` });
      return [v > 0 ? { text, cls: 'text-success' } : text];
    };
    if (topic === 'ship') {
      const s = state.ship?.boat();
      const hull = shipModel.HULLS[s?.hull ?? 'dinghy'];
      return [
        { body: [t(shipModel.hullBlurbKey(hull.id))] },
        { head: t('MOD_VOY_HELP_HEAD_WEAR'), body: [
          { table: { cols: [t('MOD_VOY_HELP_COL_HEX'), t('MOD_VOY_HELP_COL_WEAR')], rows: [
            { cells: [t('MOD_VOY_HELP_SEA_HEX'), pctOf(storesModel.WEAR.near)] },
            { cells: [t('MOD_VOY_HELP_DEEP_HEX'), pctOf(storesModel.WEAR.deep)], cls: ['text-warning'] },
          ] } },
          { text: t('MOD_VOY_HELP_WORN', { worn: `${storesModel.WORN}`, pct: `${Math.round((shipModel.WORN_TIME - 1) * 100)}` }), cls: 'text-warning' },
          { text: t('MOD_VOY_HELP_WORN_THROUGH'), cls: 'text-danger' },
          ...gearLine('MOD_VOY_HELP_GEAR_WEAR', 'wearCut'),
        ] },
        { head: t('MOD_VOY_HELP_HEAD_REPAIR'), body: [
          t('MOD_VOY_HELP_REPAIR', { step: `${R.step}`, logs: `${R.logs}`, pitch: `${R.pitch}` }),
          t('MOD_VOY_HELP_REPAIR_WHERE'),
          t('MOD_VOY_HELP_CAREEN', { step: `${R.step}`, time: state.clock?.duration?.(shipModel.CAREEN_STEP_MS) ?? '' }),
          t('MOD_VOY_HELP_REPAIR_LOGS'),
          t(state.abyss === undefined ? 'MOD_VOY_HELP_PITCH_NOITA' : 'MOD_VOY_HELP_PITCH', { chance: decimal(shipModel.pitchChance(1), 2) }),
        ] },
        // Bands at sea (4.33): the big ship on deep sea; the toll, or run. The fight itself is the Journal's.
        ...(state.encounters?.R === undefined ? [] : [(() => {
          const ER = state.encounters.R;
          const odds = (tier) => `${Math.round(1 / ER.ODDS[tier])}`;
          return { head: t('MOD_VOY_HELP_HEAD_BANDS'), body: [
            t('MOD_VOY_HELP_BANDS', { home: odds(1), far: odds(ER.MAX_TIER) }),
            { text: t('MOD_VOY_HELP_BANDS_PAY', { low: `${ER.TOLL_PCT[1]}`, high: `${ER.TOLL_PCT[ER.MAX_TIER]}`, hold: `${Math.round(ER.HOLD_SHARE * 100)}`, hexes: `${ER.FARE_HEXES}` }), cls: 'text-warning' },
            { text: t('MOD_VOY_HELP_BANDS_RUN', { wear: `${state.encounters.runWear()}` }), cls: 'text-warning' },
            t('MOD_VOY_HELP_BANDS_AWAY'),
            ...gearLine('MOD_VOY_HELP_GEAR_TOLL', 'pirateCut'),
          ] };
        })()]),
        // Fittings (round 7).
        ...(state.fitUi?.helpFit?.() ?? []),
      ];
    }
    // Outposts (phase 6e): the crafts a camp gives, read from the rule table, and the levels from the outpost model.
    // Without the crew (no Worker Folks) it sits in the Stores help, worded for a tent you put up yourself (build .553).
    const outpostHelp = (alone = false) => {
      const O = state.outpostModel;
      if (O === undefined || rules === undefined) return [];
      const skillName = (id) => { try { return game.skills.getObjectByID(id)?.name ?? id; } catch { return id; } };
      const camp = Object.entries(rules.SKILL_RULES).filter(([, r]) => (r.features?.[O.OUTPOST_FEATURE] ?? 0) > 0);
      const crafts = camp.filter(([, r]) => r.features[O.OUTPOST_FEATURE] >= 1).map(([id]) => skillName(id)).join(getLangString('MOD_VOY_GATE_LIST_SEP'));
      const partial = camp.filter(([, r]) => r.features[O.OUTPOST_FEATURE] < 1)
        .map(([id, r]) => t('MOD_VOY_HELP_CREW_OUTPOST_RATE', { skill: skillName(id), pct: `${Math.round(r.features[O.OUTPOST_FEATURE] * 100)}` })).join(getLangString('MOD_VOY_GATE_LIST_SEP'));
      const [one, two, three, four] = O.OUTPOST_LEVELS.map((l) => `${l}`);
      return [{ head: t('MOD_VOY_HELP_HEAD_CREW_OUTPOST'), body: [
        t(alone ? 'MOD_VOY_HELP_OUTPOST_NF' : 'MOD_VOY_HELP_CREW_OUTPOST', { level: `${O.TENT.level}`, crafts, partial }),
        t(alone ? 'MOD_VOY_HELP_OUTPOST_BUILD_NF' : 'MOD_VOY_HELP_CREW_OUTPOST_BUILD', { time: state.clock?.duration?.(O.BUILD_MS) ?? '' }),
        t('MOD_VOY_HELP_CREW_OUTPOST_COUNT', { one, two, three, four }),
        t('MOD_VOY_HELP_CREW_OUTPOST_STORE'),
        t(alone ? 'MOD_VOY_HELP_OUTPOST_STRIKE_NF' : 'MOD_VOY_HELP_CREW_OUTPOST_STRIKE'),
      ] }];
    };
    // Travel traits (phase 6f): what the road teaches a Folk. As with Worker Folks' own traits, one shows only once a
    // Folk of yours has learned it; Merchant's and Haggler's lines likewise.
    const traitsHelp = () => {
      const ft = state.folkTraits;
      if (ft?.usable?.() !== true) return [];
      const known = ft.known?.() ?? [];
      const has = (id) => known.some((k) => k.id === id);
      const vars = (id) => ft.vars?.(id) ?? {};
      const does = (k) => helpLayout.sentences(t(`MOD_VOY_TRAIT_${k.id}_DESC`, vars(k.id)), k.fades ? t(`MOD_VOY_TRAIT_${k.id}_FADES`, vars(k.id)) : '');
      return [{ head: t('MOD_VOY_HELP_HEAD_CREW_TRAITS'), body: [
        t('MOD_VOY_HELP_CREW_TRAITS'),
        known.length === 0 ? t('MOD_VOY_HELP_CREW_TRAITS_NONE') : { table: { cols: [t('MOD_VOY_HELP_COL_TRAIT'), t('MOD_VOY_HELP_COL_DOES')], rows: known.map((k) => ({
          cells: [t(`MOD_VOY_TRAIT_${k.id}`), does(k)], cls: k.kind === 'good' ? ['text-success'] : k.kind === 'bad' ? ['text-danger'] : [],
        })) } },
        ...(has('Merchant') ? [t('MOD_VOY_HELP_CREW_TRAITS_MERCHANT', { pct: vars('Merchant').sellAtOutpost ?? '' })] : []),
        ...(has('Haggler') ? [t('MOD_VOY_HELP_CREW_TRAITS_HAGGLER', { pct: vars('Haggler').sales ?? '' })] : []),
        ...(state.settings.night?.() === false ? [{ text: t('MOD_VOY_HELP_CREW_TRAITS_NO_NIGHT'), cls: 'text-warning' }] : []),
      ] }];
    };
    // Cartography is yours alone (build .388): the skills no Folk is given, named from the rule table.
    const yoursAlone = () => (rules?.FOLK_NEVER ?? []).map((id) => {
      let name = id;
      try { name = game.skills.getObjectByID(id)?.name ?? id; } catch { name = id; }
      return t('MOD_VOY_HELP_CREW_CARTOGRAPHY', { skill: name });
    });
    if (topic === 'crew') {
      return [
        { body: [t('MOD_VOY_HELP_CREW_WHAT'), t('MOD_VOY_CREW_NEAR_NONE')] },
        { head: t('MOD_VOY_HELP_HEAD_BERTHS'), body: [
          t('MOD_VOY_HELP_CREW_BERTHS'),
          { table: { cols: [t('MOD_VOY_HELP_COL_SHIP'), t('MOD_VOY_HELP_COL_BERTHS')], rows: Object.keys(shipModel.HULLS).map((id) => ({ cells: [t(shipModel.hullNameKey(id)), `${state.crewModel?.berthsOf?.(id) ?? ''}`] })) } },
        ] },
        { head: t('MOD_VOY_HELP_HEAD_CREW_STORES'), body: [
          t('MOD_VOY_HELP_CREW_EATS'),
          { table: { cols: [t('MOD_VOY_HELP_COL_RANK'), t('MOD_VOY_HELP_COL_EATS')], rows: Object.entries(state.crewModel?.FOOD_SHARE ?? {}).map(([tier, share]) => ({
            cells: [rankName(tier), pctOf(Math.round(share * 100))], cls: share === 1 ? ['font-w600'] : share < 1 ? ['text-success'] : ['text-warning'],
          })) } },
          { text: t('MOD_VOY_HELP_CREW_HUNGER', { pct: `${Math.round((state.crewModel?.HUNGER_SHARE ?? 0.1) * 100)}` }), cls: 'text-danger' },
          t('MOD_VOY_HELP_CREW_BLOCK'),
        ] },
        { head: t('MOD_VOY_HELP_HEAD_CREW_ASHORE'), body: [t('MOD_VOY_HELP_CREW_ASHORE'), t('MOD_VOY_HELP_CREW_FIXED'), ...yoursAlone()] },
        { head: t('MOD_VOY_HELP_HEAD_CREW_WALK'), body: [t('MOD_VOY_HELP_CREW_WALK'),
          // With Into the Abyss and a Worker Folks that keeps a Folk's map: the walk there needs its own orders.
          ...(state.abyss !== undefined && state.folksMapOk?.() === true ? [t('MOD_VOY_WALK_ABYSS_ORDERS', { name: game.shop.purchases.getObjectByID('voyage:Abyssal_Walking_Orders')?.name ?? '' })] : []),
          t('MOD_VOY_HELP_CREW_WALK_PACK'), t('MOD_VOY_HELP_CREW_WALK_ARRIVE'),
          // Bands on its road (6c): only with the encounters module.
          ...(state.encounters === undefined ? [] : [t('MOD_VOY_HELP_CREW_WALK_BANDS', { wound: `${Math.round(state.encounters.R.FOLK_WOUND * 100)}` })])] },
        // The haul (Worker Folks API 10, setting on): what a Folk in the wild keeps, and how it reaches your bank.
        ...(state.haul?.on?.() === true ? [{ head: t('MOD_VOY_HELP_HEAD_CREW_HAUL'), body: [t('MOD_VOY_HELP_CREW_HAUL'),
          t('MOD_VOY_HELP_CREW_HAUL_COLLECT', { rows: `${state.haul.rows}` }), t('MOD_VOY_HELP_CREW_HAUL_EMPTY'), t('MOD_VOY_HELP_CREW_HAUL_OFF')] }] : []),
        // Duties aboard (round 7).
        ...(state.fitUi?.helpDuties?.(rankName) ?? []),
        ...outpostHelp(),
        ...traitsHelp(),
        // A stowaway (the flat mechanics): with Worker Folks' hire.
        ...(state.events?.canHire?.() === true ? [{ head: t('MOD_VOY_HELP_HEAD_STOWAWAY'), body: [
          t('MOD_VOY_HELP_STOWAWAY', { chance: `${Math.round(1 / state.events.model.STOWAWAY_CHANCE)}`, hexes: `${state.events.model.STOWAWAY_MIN_SEA}` }),
          { text: t('MOD_VOY_HELP_STOWAWAY_COST', { rank: state.events.rank(), share: `${Math.round(state.events.model.STOWAWAY_PRICE_SHARE * 100)}` }), cls: 'text-warning' },
        ] }] : []),
      ];
    }
    if (topic === 'hold') {
      return [
        { head: t('MOD_VOY_HELP_HEAD_SLOTS'), body: [
          t('MOD_VOY_HELP_HOLD_SLOTS'),
          { table: { cols: [t('MOD_VOY_HELP_COL_SHIP'), t('MOD_VOY_HELP_COL_SLOTS')], rows: [
            ...Object.entries(shipModel.HOLD_SLOTS).map(([id, n]) => ({ cells: [t(shipModel.hullNameKey(id)), `${n}`] })),
            // Build .134: a row of six crates at each of HOLD_ROW_LEVELS.
            ...shipModel.HOLD_ROW_LEVELS.map((level) => ({ cells: [t('MOD_VOY_HELP_HOLD_AT_LEVEL', { level: `${level}` }), `+${shipModel.HOLD_ROW}`], cls: ['text-success'] })),
          ] } },
        ] },
        { head: t('MOD_VOY_HELP_HEAD_STOW'), body: [t('MOD_VOY_HELP_HOLD_HOW'), t('MOD_VOY_HELP_HOLD_WHERE'), t('MOD_VOY_HELP_HOLD_SELL')] },
        { head: t('MOD_VOY_HELP_HEAD_CARGO'), body: [t('MOD_VOY_HELP_HOLD_CARGO')] },
        { head: t('MOD_VOY_HELP_HEAD_REMOVING'), warn: true, body: [{ text: t('MOD_VOY_HELP_HOLD_SAVE'), cls: 'text-warning' }] },
      ];
    }
    if (topic === 'stores') {
      const out = [{ head: t('MOD_VOY_HELP_HEAD_COSTS'), body: [
        { table: { cols: [t('MOD_VOY_HELP_COL_TERRAIN'), t('MOD_VOY_HELP_COL_FOOD'), t('MOD_VOY_HELP_COL_FUEL')], rows: costRows() } },
        t('MOD_VOY_HELP_FUEL_WHY'),
        ...(state.crew !== undefined && state.folksGuarded === true ? [t('MOD_VOY_HELP_CREW_COSTS')] : []),
      ] }];
      if (st !== undefined) {
        const cap = st.capacity();
        out.push({ head: t('MOD_VOY_HELP_HEAD_ROOM'), body: [
          { table: { cols: [t('MOD_VOY_HELP_COL_STORE'), t('MOD_VOY_HELP_COL_ROOM')], rows: [
            { cells: [t('MOD_VOY_HELP_COL_FOOD'), st.hp(cap.food)] },
            { cells: [t('MOD_VOY_HELP_COL_FUEL'), st.fuelText(cap.fuel)] },
          ] } },
          t('MOD_VOY_HELP_ROOM_LEVEL', { level: `${skill()?.level ?? 1}`, food: `${storesModel.CAPACITY.foodPerLevel}`, fuel: decimal(storesModel.CAPACITY.fuelPerLevel) }),
        ] });
      }
      out.push({ head: t('MOD_VOY_HELP_HEAD_LOADING'), body: [
        t('MOD_VOY_HELP_LOAD_WHERE'),
        { table: { cols: [t('MOD_VOY_HELP_COL_PLACE'), t('MOD_VOY_HELP_COL_FOOD'), t('MOD_VOY_HELP_COL_FUEL')], rows: loadRows() } },
        t('MOD_VOY_HELP_LOAD_NEVER'),
      ] });
      if (!(state.crew !== undefined && state.folksGuarded === true)) out.push(...outpostHelp(true));
      // Local supply (4.4a): a day's worth by place at your level's carry limit, or a line saying it is off.
      // Off by the settings, not by supplyOn(): that is also false for a moment while a save loads (the rules not yet
      // active), and the help once said "off" with the setting on (build .554).
      const setOff = (k) => state.settings.provisions?.() === false || state.settings[k]?.() === false;
      // Provisions off (scan .555): nothing loads, spoils or is foraged, so one line stands for all three sections.
      const provOff = state.settings.provisions?.() === false;
      if (provOff) out.push({ head: t('MOD_VOY_SETTING_PROVISIONS'), body: [t('MOD_VOY_HELP_PROVISIONS_OFF')] });
      if (st !== undefined && !provOff) {
        if (setOff('supply')) out.push({ head: t('MOD_VOY_HELP_HEAD_SUPPLY'), body: [t('MOD_VOY_HELP_SUPPLY_OFF')] });
        else {
          const cap = st.capacity();
          out.push({ head: t('MOD_VOY_HELP_HEAD_SUPPLY'), body: [
            t('MOD_VOY_HELP_SUPPLY_WHAT'),
            { table: { cols: [t('MOD_VOY_HELP_COL_PLACE'), t('MOD_VOY_HELP_COL_FOOD_DAY'), t('MOD_VOY_HELP_COL_FUEL_DAY')], rows: storesModel.LOAD_PLACES.map((p) => {
              const day = supplyModel.dayOf(p.id, cap);
              return { cells: [t(HELP_PLACE_KEY[p.id] ?? 'MOD_VOY_HELP_PLACE_FARM'), st.hp(day.food), st.fuelText(storesModel.roundFuel(day.fuel))] };
            }) } },
            t('MOD_VOY_HELP_SUPPLY_REFILL'),
          ] });
        }
      }
      // Foraging (build .554): the odds and finds by level, on good ground; driftwood the same for all.
      const FM = st?.forageModel;
      if (FM !== undefined && !provOff) {
        const wc = Object.keys(FM.FORAGE_SKILLS)[0];
        const at = (level) => FM.forageAt({ t: 'grasslands', f: [FM.FORAGE_SKILLS[wc][0]] }, { [wc]: level }).food;
        out.push({ head: t('MOD_VOY_HELP_HEAD_FORAGE'), body: [
          t('MOD_VOY_HELP_FORAGE_WHAT'),
          { table: { cols: [t('MOD_VOY_HELP_COL_LEVEL'), t('MOD_VOY_HELP_COL_CHANCE'), t('MOD_VOY_HELP_COL_FOOD')], rows: [1, 25, 50, 75, 99].map((l) => {
            const f = at(l);
            return { cells: [`${l}`, pctOf(Math.round(f.chance * 100)), t('MOD_VOY_UNIT_FOOD', { n: st.hp(f.amount) })] };
          }) } },
          t('MOD_VOY_HELP_FORAGE_MORE', { fuel: st.fuelText(FM.FORAGE.driftFuel), pct: `${Math.round(FM.FORAGE.driftChance * 100)}` }),
        ] });
      }
      // Spoilage (4.4b): the rates and every multiplier, in the Stores help and so in the Journal's Victuals chapter.
      const SP = st?.spoilModel;
      if (SP !== undefined && !provOff) {
        if (setOff('spoilage')) out.push({ head: t('MOD_VOY_HELP_HEAD_SPOIL'), body: [t('MOD_VOY_HELP_SPOIL_OFF')] });
        else {
          const x = (n) => `×${decimal(n, 2)}`;
          const one = x(1);
          const casksOn = st.casks?.() === true;
          const band = (b) => ({ cells: [t(`MOD_VOY_WX_BAND_${b.toUpperCase()}`), x(SP.WARMTH[b]), one] });
          out.push({ head: t('MOD_VOY_HELP_HEAD_SPOIL'), body: [
            t('MOD_VOY_HELP_SPOIL_WHAT', { food: decimal(SP.RATE.food * 100, 2), fuel: decimal(SP.RATE.fuel * 100, 2) }),
            { table: { cols: [t('MOD_VOY_HELP_COL_SPOIL'), t('MOD_VOY_HELP_COL_FOOD'), t('MOD_VOY_HELP_COL_FUEL')], rows: [
              { cells: [t('MOD_VOY_HELP_SPOIL_PLACE'), x(SP.AT_FOOD_PLACE), x(SP.AT_FOOD_PLACE)] },
              { cells: [t('MOD_VOY_HELP_SPOIL_TENT'), x(SP.IN_TENT), x(SP.IN_TENT)] },
              // The warmth and the sea's damp come from the weather: off, every hex is mild and dry (scan .555).
              ...(state.settings.weather?.() === false ? [] : [band('bitter'), band('cold'), band('warm'), band('scorching'),
                { cells: [t('MOD_VOY_HELP_SPOIL_SEA'), one, x(SP.SEA_DAMP)] }]),
              { cells: [t(casksOn ? 'MOD_VOY_HELP_SPOIL_CASKS_ON' : 'MOD_VOY_HELP_SPOIL_CASKS'), x(SP.PRESERVE), x(SP.PRESERVE)], ...(casksOn ? { cls: ['text-success', 'text-success'] } : {}) },
              { cells: [t('MOD_VOY_HELP_SPOIL_SALT', { h: `${SP.CURE_MS / SP.HOUR_MS}` }), x(SP.PRESERVE), x(SP.PRESERVE)] },
            ] } },
            t('MOD_VOY_HELP_SPOIL_STACK'),
            t('MOD_VOY_HELP_SPOIL_GET', { max: `${SP.CURE_MAX / SP.HOUR_MS}` }),
            t('MOD_VOY_HELP_SPOIL_FLOOR'),
            ...(state.crew !== undefined && state.folksGuarded === true ? [t('MOD_VOY_HELP_SPOIL_PACK')] : []),
          ] });
        }
      }
      const night = st?.timeOfDay?.() !== undefined;
      if (!night) out.push({ head: t('MOD_VOY_HELP_HEAD_NIGHT'), body: [t('MOD_VOY_PAGE_NIGHT_OFF')] });
      else {
        const hours = storesModel.nightHours(st.shift());
        out.push({ head: t('MOD_VOY_HELP_HEAD_NIGHT'), body: [
          t('MOD_VOY_HELP_NIGHT_HOURS', { start: clock(hours.start), end: clock(hours.end) }),
          t('MOD_VOY_HELP_NIGHT_LIGHT'),
          { table: { cols: [t('MOD_VOY_HELP_COL_HEX'), t('MOD_VOY_HELP_COL_LIGHT')], rows: [
            { cells: [t('MOD_VOY_HELP_LAND_HEX'), decimal(storesModel.LIGHT.land)] },
            { cells: [t('MOD_VOY_HELP_SEA_HEX'), decimal(storesModel.LIGHT.sea)] },
          ] } },
          { text: t('MOD_VOY_HELP_NIGHT_XP', { bonus: `${Math.round(model.STAR_XP * 100)}` }), cls: 'text-success' },
          { text: t('MOD_VOY_HELP_NIGHT_SIGHT', { hexes: t(storesModel.NIGHT_SIGHT === 1 ? 'MOD_VOY_HEXES_ONE' : 'MOD_VOY_HEXES_MANY', { count: `${storesModel.NIGHT_SIGHT}` }) }), cls: 'text-warning' },
          ...gearLine('MOD_VOY_HELP_GEAR_SIGHT', 'nightSight'),
          t('MOD_VOY_HELP_NIGHT_STARS'),
        ] });
      }
      if (st !== undefined) {
        const rows = [skillRow('melvorD:Firemaking', 'Firemaking', st.fmLevel(), t('MOD_VOY_HELP_BUFF_FUEL', { cut: decimal(cutOf(storesModel.fuelFactor(st.fmLevel())), 1) }))];
        if (night) rows.push(skillRow('melvorD:Astrology', 'Astrology', st.astroLevel(), t('MOD_VOY_HELP_BUFF_LIGHT', { cut: decimal(cutOf(storesModel.lightFactor(st.astroLevel())), 1) })));
        out.push({ head: t('MOD_VOY_HELP_HEAD_SKILLS'), body: [
          { table: { cols: [t('MOD_VOY_HELP_COL_SKILL'), t('MOD_VOY_HELP_COL_BONUS')], rows } },
          t('MOD_VOY_HELP_SKILLS_PER_LEVEL', { cut: decimal(Math.round(storesModel.FIREMAKING_CUT * 1000) / 10, 1) }),
          ...gearLine('MOD_VOY_HELP_GEAR_STORES', 'rationCut', { fuel: `${ge().fuelCut ?? 0}` }),
        ] });
      }
      return out;
    }
    if (topic === 'travels') {
      return [
        { head: t('MOD_VOY_HELP_HEAD_XP'), body: [
          { table: { cols: xpCols, rows: [
            { cells: [t('MOD_VOY_HELP_LAND_HEX'), `${model.XP_PER_HEX.land}`] },
            { cells: [t('MOD_VOY_HELP_WATER_HEX'), `${model.XP_PER_HEX.water}`] },
            { cells: [t('MOD_VOY_HELP_LIT_HEX'), helpLayout.pctUp(Math.round(model.STAR_XP * 100))], cls: ['text-success'] },
            { cells: [t('MOD_VOY_HELP_FIRST_HEX'), `+${model.DISCOVERY_XP}`], cls: ['text-success'] },
          ] } },
          t('MOD_VOY_HELP_XP_FAST_TRAVEL'),
          t('MOD_VOY_HELP_XP_CURVE', { now: `×${decimal(model.xpFactor(skill()?.level ?? 1), 1)}`, top: `×${decimal(model.xpFactor(state.toth?.() === false ? 99 : model.XP_CURVE_TOP), 1)}`, max: `${state.toth?.() === false ? 99 : model.XP_CURVE_TOP}` }),
          ...(gear === undefined ? [] : [t(relicsOn() ? 'MOD_VOY_HELP_XP_GEAR' : 'MOD_VOY_HELP_XP_GEAR_NR')]),
        ] },
        { head: t('MOD_VOY_HELP_HEAD_DISCOUNT'), body: [
          t('MOD_VOY_HELP_DISCOUNT', { per: decimal(model.TRAVEL_DISCOUNT_PER_LEVEL, 2), pct: decimal(model.travelDiscount(skill()?.level ?? 1), 2), max: decimal(model.travelDiscount(99), 2) }),
        ] },
        { head: t('MOD_VOY_HELP_HEAD_NO_XP'), body: [
          { text: t('MOD_VOY_HELP_NO_XP_HUNGRY', { pct: `${Math.round(storesModel.HUNGRY_GP * 100)}` }), cls: 'text-warning' },
          { text: t('MOD_VOY_HELP_NO_XP_REACH'), cls: 'text-warning' },
        ] },
      ];
    }
    if (topic === 'compass') {
      return [
        { body: [t('MOD_VOY_HELP_COMPASS_BANK'), t('MOD_VOY_HELP_COMPASS_POINTS')] },
        { head: t('MOD_VOY_HELP_HEAD_COMPASS_SEE'), body: [t('MOD_VOY_HELP_COMPASS_REFUSED'), t('MOD_VOY_HELP_COMPASS_PANEL'),
          t('MOD_VOY_HELP_COMPASS_LEVELS', { steps: `${model.COMPASS_LEVELS.steps}`, name: `${model.COMPASS_LEVELS.name}` })] },
      ];
    }
    return [];
  };

  const TITLE_KEY = { crew: 'MOD_VOY_CREW_TITLE', ship: 'MOD_VOY_PAGE_SHIP_TITLE', hold: 'MOD_VOY_HOLD_LABEL', stores: 'MOD_VOY_PAGE_STORES_TITLE', travels: 'MOD_VOY_PAGE_TRAVELS_TITLE', compass: 'MOD_VOY_PAGE_COMPASS_TITLE' };
  const showHelp = (topic) => {
    try {
      SwalLocale.fire({
        didRender: state.popupDidRender,
        title: t(TITLE_KEY[topic]),
        html: helpHtml(helpSections(topic)),
        width: HELP_WIDTH,
        confirmButtonText: t('MOD_VOY_BUTTON_GOT_IT'),
        customClass: typeof createSwalCustomClass === 'function' ? createSwalCustomClass(SWAL_CLASS) : SWAL_CLASS,
      });
    } catch (e) { log('help popup failed', e); }
  };

  /**
   * Spoilage (4.4b): what the stores lose an hour where you stand, its tooltip the multipliers that are not ×1. Empty
   * with spoilage off or nothing to lose.
   */
  const spoilHtml = (api) => {
    const rot = api.spoilRate?.();
    if (rot === undefined) return '';
    const x = (n) => `×${decimal(n, 2)}`;
    const partWords = (p) => {
      if (p.id === 'warmth') return t('MOD_VOY_SPOIL_PART_WARMTH', { band: t(`MOD_VOY_WX_BAND_${String(p.band).toUpperCase()}`), x: x(p.x) });
      const key = { place: 'MOD_VOY_SPOIL_PART_PLACE', tent: 'MOD_VOY_SPOIL_PART_TENT', damp: 'MOD_VOY_SPOIL_PART_DAMP', casks: 'MOD_VOY_SPOIL_PART_CASKS', cured: 'MOD_VOY_SPOIL_PART_CURED', tree: 'MOD_VOY_SPOIL_PART_TREE' }[p.id];
      return key === undefined ? '' : t(key, { x: x(p.x) });
    };
    // The tooltip (the user, 4 Nov 2026: "hard to read/understand"): the base rate, then what slows it here and what
    // speeds it up, one multiplier a line; the curing time is on the line itself.
    const slower = rot.parts.filter((p) => p.x < 1).map(partWords);
    const faster = rot.parts.filter((p) => p.x > 1).map(partWords);
    const tip = [t('MOD_VOY_SPOIL_TIP'), ...(slower.length > 0 ? [t('MOD_VOY_SPOIL_SLOWER'), ...slower] : []), ...(faster.length > 0 ? [t('MOD_VOY_SPOIL_FASTER'), ...faster] : [])].join('\n');
    const words = api.spoilText(rot.food, rot.fuel, { sign: '−', perHour: true });
    const line = words === '' ? t('MOD_VOY_PAGE_SPOIL_TINY') : t('MOD_VOY_PAGE_SPOIL', { amounts: words });
    // The curing left beside it (Curing Salt), so the tooltip is not the only place it shows.
    const cured = rot.cure > 0 ? ` ·\u00a0${t('MOD_VOY_PAGE_SPOIL_CURED', { time: state.clock?.duration?.(Math.max(60000, rot.cure)) ?? '' })}` : '';
    return `<div class="voyage-spoil-line text-warning mt-1" title="${esc(tip)}"><i class="fa fa-hourglass-half mr-1" aria-hidden="true"></i>${esc(line + cured)}</div>`;
  };

  const storesHtml = () => {
    const api = state.stores;
    const have = api?.stores();
    loadPreview = undefined;
    loadSplit = undefined;
    if (api === undefined || have === undefined) return `<div class="text-warning">${t('MOD_VOY_PAGE_NO_SHIP')}</div>`;
    const cap = api.capacity();
    // What you carry against what fits: 600 / 620 HP, 15 / 15.5 fuel. Amber when low, red when empty.
    // Red when empty, amber when low or over the limit (.308, A-10), and the word beside the colour (B-20/B-47).
    const level = (kind) => (have[kind] <= 0 ? 'text-danger' : have[kind] < storesModel.LOW[kind] || have[kind] > cap[kind] ? 'text-warning' : '');
    const word = (kind) => (have[kind] <= 0 ? `${sp()}<small>${br(esc(t('MOD_VOY_PAGE_STORES_EMPTY_WORD')))}</small>` : have[kind] < storesModel.LOW[kind] ? `${sp()}<small>${br(esc(t('MOD_VOY_PAGE_STORES_LOW_WORD')))}</small>`
      // Over the limit: the long word, a short one on a phone (the UI/UX scan, 15 Dec 2026: it ran to the band's edge).
      : have[kind] > cap[kind] ? `${sp()}<small>${br(`<span class="d-none d-sm-inline">${esc(t('MOD_VOY_PAGE_STORES_OVER_WORD'))}</span><span class="d-sm-none">${esc(t('MOD_VOY_PAGE_STORES_OVER_SHORT'))}</span>`)}</small>` : '');
    const of = (n) => `<small class="text-muted">/ ${n}</small>`;
    // Food and fuel each never split; the fuel drops under the food where both don't fit (build .360, the user, an
    // iPhone SE: it ran past the band).
    const carried = `<span class="voyage-stores-carried"><span class="voyage-stores-icons"><img src="${ctx.getResourceUrl('assets/ration.webp')}" alt="" title="${esc(t('MOD_VOY_PAGE_STORES_FOOD_TIP', { ration: `${storesModel.RATION_HP}\u00a0HP` }))}"><span class="${level('food')}">${api.hp(have.food)}${word('food')}</span> ${of(api.hp(cap.food))} ${esc(t('MOD_VOY_UNIT_FOOD', { n: '' })).trim()}</span>` +
      `<span class="voyage-stores-icons"><img src="${ctx.getResourceUrl('assets/fuel.webp')}" alt="" title="${esc(t('MOD_VOY_HELP_COL_FUEL'))}"><span class="${level('fuel')}">${api.fuelText(have.fuel)}${word('fuel')}</span> ${of(api.fuelText(cap.fuel))} ${esc(t('MOD_VOY_PAGE_STORES_FUEL_WORD'))}</span></span>`;
    let html = section(`<div class="d-flex align-items-center"><img class="voyage-hull-icon mr-2" src="${ctx.getResourceUrl('assets/ship_stores.webp')}" alt=""><b>${carried}</b></div>` +
      spoilHtml(api) + (api.enabled() ? '' :`<div class="text-warning">${t(game.tutorial?.complete === false ? 'MOD_VOY_PAGE_TUTORIAL' : 'MOD_VOY_PAGE_STORES_OFF')}</div>`)); // (.308, C-01)
    // What a sail costs (build .205, the user): food, fuel and the hull's wear, in one block.
    const big = state.ship?.big?.() != null;
    html += hullHtml('boat', big) + (big ? hullHtml('ship', true) : '');
    const rates = api.loadingHere();
    if (rates === undefined) return `${html}${section(`<div class="text-warning">${t('MOD_VOY_PAGE_STORES_NO_LOADING')}</div>`)}`;
    // One line for the head (the UI/UX review, 7 Dec 2026: two lines, three on a phone, to say nothing unusual).
    let load = `<div>${t('MOD_VOY_PAGE_STORES_LOADING_SHORT', { place: esc(t(PLACE_KEY[rates.place])), food: pct(rates.food), fuel: pct(rates.fuel) })}</div>`;
    // Local supply (4.4a): what the places in reach have left today, and when they are full again. As a duration on
    // the game clock, never a clock time: a refill can run past midnight, and spent from a time bank the game clock
    // runs ahead of the real one.
    const sup = api.supplyHere?.();
    const at = (ms) => { try { return state.clock.duration(Math.max(60000, ms)); } catch { return ''; } };
    // Only when something is short: a full supply is the usual case and says nothing (the UI/UX review).
    if (sup !== undefined && (sup.short?.food === true || sup.short?.fuel === true)) {
      const left = t('MOD_VOY_PAGE_STORES_SUPPLY', { food: t('MOD_VOY_UNIT_FOOD', { n: api.hp(sup.food) }), fuel: t('MOD_VOY_UNIT_FUEL', { n: api.fuelText(storesModel.roundFuel(sup.fuel)) }) });
      load += `<div class="voyage-supply-line small">${esc(left)}${sup.full > 0 ? ` ${esc(t('MOD_VOY_PAGE_STORES_SUPPLY_FULL_IN', { time: at(sup.full) }))}` : ''}</div>`;
    }
    // Curing Salt (4.4b) loads at any loading place, in its own strip under the wells (the user, 4 Nov 2026: "Salt in
    // fuel slots? Where are the kegs, then?"), beside the Dry Casks.
    const items = api.loadable({ all: true }).filter((x) => x.kind === 'cure' || rates[x.kind] > 0);
    const unit = (x) => `${x.item.name}${getLangString('MOD_VOY_GATE_LIST_SEP')}${x.kind === 'food' ? t('MOD_VOY_PAGE_STORES_UNIT_FOOD', { hp: numberWithCommas(x.unit) }) : x.kind === 'cure' ? t('MOD_VOY_PAGE_STORES_UNIT_CURE', { h: decimal(x.unit, 2) }) : t('MOD_VOY_PAGE_STORES_UNIT_FUEL', { fuel: decimal(x.unit, 2) })}`;
    // The first pick is the best food not marked Never load (food priority).
    if (items.length > 0 && !items.some((x) => x.item.id === picked)) picked = (items.find((x) => x.never !== true) ?? items[0]).item.id;
    // Two wells, food | fuel, at most four chip rows tall, scrolling past that (build .149, the user). An empty well says why in its middle.
    const well = (kind) => {
      const mine = items.filter((x) => x.kind === kind);
      const why = rates[kind] <= 0 ? 'MOD_VOY_PAGE_STORES_NOT_HERE' : kind === 'food' ? 'MOD_VOY_PAGE_STORES_NO_FOOD' : 'MOD_VOY_PAGE_STORES_NO_FUEL';
      const icon = `<img class="voyage-store-col-icon" src="${ctx.getResourceUrl(kind === 'food' ? 'assets/ration.webp' : 'assets/fuel.webp')}" alt="">`;
      return `<div class="voyage-store-col"><div class="voyage-store-col-head">${icon}${esc(t(kind === 'food' ? 'MOD_VOY_PAGE_STORES_FOOD' : 'MOD_VOY_PAGE_STORES_FUEL'))}</div>` +
        (mine.length === 0
          ? `<div class="voyage-store-well voyage-store-well-empty"><span>${esc(t(why))}</span></div>`
          : `<div class="voyage-store-well">${chips(mine, picked, 'pick', unit)}</div>`) + '</div>';
    };
    load += `<div class="voyage-store-cols mt-2">${well('food')}${well('fuel')}</div>`;
    // Against spoiling (4.4b): the Dry Casks (bought or where to buy them) and the Curing Salt (its chips, or where it
    // comes from). Only with Spoilage on.
    if (api.spoilOn?.() === true) {
      // Icons only, as the salt's chip (the user, 4 Nov 2026: "extra text for casks but not for salt?"): the words
      // are the tooltip, a dim icon is not bought / none in the bank.
      // Working now (casks bought, curing running): a green outline and a check badge (the user, 4 Nov 2026: "can we
      // show that casks are active if bought?").
      const badge = '<i class="fa fa-check voyage-store-keep-badge" aria-hidden="true"></i>';
      const tile = (media, text, on) => `<div class="voyage-store-keep-tile ${on ? 'voyage-store-keep-on' : 'voyage-store-keep-off'}" title="${esc(text)}" aria-label="${esc(text)}" role="img"><img src="${esc(media)}" alt="">${on ? badge : ''}</div>`;
      const casksBuy = game.shop.purchases.getObjectByID('voyage:Dry_Casks');
      const casksLevel = casksBuy?.purchaseRequirements?.find((r) => r.type === 'SkillLevel')?.level ?? '';
      const casks = casksBuy === undefined ? '' : tile(casksBuy.media, t(api.casks?.() ? 'MOD_VOY_PAGE_KEEP_CASKS_ON' : 'MOD_VOY_PAGE_KEEP_CASKS_OFF', { level: `${casksLevel}` }), api.casks?.() === true);
      const salts = items.filter((x) => x.kind === 'cure');
      const saltItem = game.items.getObjectByID('voyage:Curing_Salt');
      const saltLevel = game.cooking?.actions?.getObjectByID?.('voyage:Curing_Salt')?.level ?? '';
      const curing = (api.cureLeft?.() ?? 0) > 0;
      const salt = salts.length > 0
        ? (curing ? chips(salts, picked, 'pick', unit).replace('<button type="button" class="btn btn-sm voyage-store-item ', '<button type="button" class="btn btn-sm voyage-store-item voyage-store-keep-on ').replace('</button>', `${badge}</button>`) : chips(salts, picked, 'pick', unit))
        : saltItem === undefined ? '' : tile(saltItem.media, t(curing ? 'MOD_VOY_PAGE_KEEP_SALT_CURING' : 'MOD_VOY_PAGE_KEEP_SALT_NONE', { level: `${saltLevel}` }), curing);
      load += `<div class="voyage-store-col-head mt-2"><i class="fa fa-hourglass-half" aria-hidden="true"></i>${esc(t('MOD_VOY_PAGE_KEEP_HEAD'))}</div>` +
        `<div class="voyage-store-keep">${casks}${salt}</div>`;
    }
    if (items.length === 0) return html + section(load);
    const sel = items.find((x) => x.item.id === picked);
    const cure = sel.kind === 'cure';
    loadVerb = cure ? 'MOD_VOY_PAGE_STORES_CURE_GO' : 'MOD_VOY_PAGE_STORES_LOAD';
    const rate = cure ? 1 : rates[sel.kind];
    // The limit (build .66): no more items than it takes to fill the room left.
    const room = cure ? Infinity : Math.max(0, cap[sel.kind] - have[sel.kind]);
    // Up to the room and the stocks in reach (local supply, 4.4a): the best place first, then the next.
    const plan = (n) => api.loadPlan?.(sel.unit, n, sel.kind) ?? { n: storesModel.loadCount(sel.unit, rate, n, room), parts: [] };
    const most = plan(sel.qty).n;
    load += `<div class="mt-2">${esc(t('MOD_VOY_PAGE_SELECTED', { item: unit(sel), count: numberWithCommas(sel.qty) }))}</div>`;
    // Food priority: a food can be marked Never load, so Load and the planner's stops leave it in the bank.
    if (sel.kind === 'food' && typeof api.setNever === 'function') {
      load += '<div class="custom-control custom-checkbox voyage-store-never-row mt-1">' +
        `<input type="checkbox" class="custom-control-input" id="voyage-never-load" data-voyage-action="never" data-item="${esc(sel.item.id)}"${sel.never === true ? ' checked' : ''}>` +
        `<label class="custom-control-label" for="voyage-never-load">${esc(t('MOD_VOY_PAGE_STORES_NEVER'))}</label></div>`;
      if (sel.never === true) return html + section(`${load}<div class="mt-1 text-muted">${esc(t('MOD_VOY_PAGE_STORES_NEVER_KEPT'))}</div>`);
    }
    if (most <= 0 && cure) return html + section(`${load}<div class="mt-2 text-warning">${esc(t('MOD_VOY_PAGE_STORES_CURE_FULL'))}</div>`);
    if (most <= 0 && room > 0 && sup !== undefined) {
      return html + section(`${load}<div class="mt-2 text-warning">${esc(t(sel.kind === 'food' ? 'MOD_VOY_PAGE_STORES_SOLD_OUT_FOOD' : 'MOD_VOY_PAGE_STORES_SOLD_OUT_FUEL', { time: at(sup.back[sel.kind]) }))}</div>`);
    }
    if (most <= 0) return html + section(`${load}<div class="mt-2 text-warning">${t(sel.kind === 'food' ? 'MOD_VOY_PAGE_STORES_FULL_FOOD' : 'MOD_VOY_PAGE_STORES_FULL_FUEL')}</div>`);
    const amountText = (v) => (sel.kind === 'food' ? t('MOD_VOY_UNIT_FOOD', { n: api.hp(v) }) : cure ? t('MOD_VOY_PAGE_STORES_CURE_H', { h: numberWithCommas(v) }) : t('MOD_VOY_UNIT_FUEL', { n: api.fuelText(storesModel.roundFuel(v)) }));
    loadSplit = (n) => {
      const parts = plan(Math.min(n, most)).parts;
      if (parts.length < 2) return '';
      return t('MOD_VOY_PAGE_STORES_SPLIT', { parts: parts.map((x) => t('MOD_VOY_PAGE_STORES_SPLIT_PART', { amount: amountText(x.added), place: t(PLACE_KEY[x.place]) })).join(getLangString('MOD_VOY_GATE_LIST_SEP')) });
    };
    loadPreview = (n) => {
      const v = Math.min(room, plan(Math.min(n, most)).added ?? storesModel.loadAmount(sel.unit, Math.min(n, most), rate));
      return `+${amountText(v)}`; // units on both (.308, A-11/A2-18)
    };
    const value = amountFor('load', sel.item.id, most, most);
    load += actionBlock({
      action: 'load', itemId: sel.item.id, max: most, value,
      presets: [10, 100].filter((n) => n < most).map((n) => ({ n, label: numberWithCommas(n) }))
        .concat([{ n: most, label: t(most < sel.qty ? 'MOD_VOY_PAGE_STORES_LOAD_FILL' : 'MOD_VOY_PAGE_STORES_LOAD_ALL') }]),
      main: paren(t(loadVerb), loadPreview(value)),
    });
    if (sup !== undefined) load += `<div class="voyage-load-split small text-muted mt-1">${esc(loadSplit(value))}</div>`;
    return html + section(load);
  };

  /**
   * What each block's title row says while it is folded (build .367): where the plan goes, what you carry (low or
   * empty said in words), the vessel and what the Shipwright has ready, the runs you carry, the Folks within a hex.
   */
  const blockSums = () => {
    const out = {};
    const plan = state.planner?.summary?.();
    out['plan-block'] = plan === undefined ? '' : [plan.name, plan.distance === undefined ? '' : t(plan.distance === 1 ? 'MOD_VOY_HEXES_ONE' : 'MOD_VOY_HEXES_MANY', { count: `${plan.distance}` })].filter((x) => x !== '').join(' ·\u00a0');
    out['routes-block'] = state.routesPage?.sum?.() ?? '';
    const st = state.stores;
    const have = st?.enabled?.() === true ? st.stores() : undefined;
    const word = (kind) => (have[kind] <= 0 ? t('MOD_VOY_PAGE_STORES_EMPTY_WORD') : have[kind] < storesModel.LOW[kind] ? t('MOD_VOY_PAGE_STORES_LOW_WORD') : '');
    out['stores-block'] = have === undefined ? '' : `${paren(t('MOD_VOY_UNIT_FOOD', { n: st.hp(have.food) }), word('food'))} ·\u00a0${paren(t('MOD_VOY_UNIT_FUEL', { n: st.fuelText(have.fuel) }), word('fuel'))}`;
    const sh = state.ship;
    const v = sh?.boat?.();
    if (v == null) out['ship-block'] = '';
    else {
      const ready = shipOffers().filter((o) => o.ready).length;
      const big = sh.big?.();
      out['ship-block'] = [t(shipModel.hullNameKey((big ?? v).hull)), ready === 0 ? '' : t(ready === 1 ? 'MOD_VOY_PAGE_SHIPWRIGHT_READY_ONE' : 'MOD_VOY_PAGE_SHIPWRIGHT_READY', { n: `${ready}` })].filter((x) => x !== '').join(' ·\u00a0');
    }
    out['hold-block'] = state.cargo?.has?.() === true ? t('MOD_VOY_CARGO_RUNS_COUNT', { n: `${state.cargo.count()}`, max: `${state.cargo.max}` }) : '';
    const near = state.crew?.near?.()?.length ?? 0;
    out['crew-block'] = near > 0 ? t('MOD_VOY_CREW_SUM_NEAR', { count: `${near}` }) : '';
    try { out['deck-block'] = state.deck?.sum?.() ?? ''; } catch { out['deck-block'] = ''; }
    return out;
  };
  /**
   * The bar's chips (build .367): the season and the wind while Compass & Travels is shut, then a warning that sits
   * in a folded block (low stores or a worn hull in Stores) or in the shut fold (the compass not in the bank). A chip
   * opens what it is about.
   */
  const statusChips = () => {
    const chips = [];
    const shut = part('status-more')?.classList.contains('d-none') === true;
    const folded = (id) => state.pageLayout?.folded?.(id) === true;
    const chip = (to, cls, html, tip) => chips.push(`<button type="button" class="voyage-travel-chip voyage-status-chip ${cls}" data-voyage-open="${to}"${tip === undefined ? '' : ` title="${esc(tip)}"`}>${html}</button>`);
    const warn = (to, text) => chip(to, 'voyage-chip-warn', `<i class="fa fa-exclamation-triangle mr-1" aria-hidden="true"></i>${esc(text)}`);
    if (shut) {
      const s = state.weather?.season?.();
      const w = state.weather?.wind?.();
      if (s !== undefined) {
        const left = s.msLeft === undefined ? '' : ` ·\u00a0${helpLayout.withTime('MOD_VOY_WX_PAGE_LEFT', { time: state.clock?.duration?.(s.msLeft) ?? '' })}`;
        const wind = w === undefined ? '' : ` ·\u00a0<i class="fa fa-long-arrow-alt-up voyage-wind-arrow mx-1" style="transform:rotate(${w.toward * 60}deg)" aria-hidden="true"></i>${esc(t('MOD_VOY_WX_WIND_SHORT', { side: w.short }))}`; // "Wind N": the chip fits one line on a phone
        // One span for the words: loose text in the flex chip would lose the spaces at its edges ("·⌛ 65h", "0mleft").
        chip('status', 'voyage-status-season', `${s.media ? `<img class="voyage-wx-icon mr-1" src="${esc(s.media)}" alt="">` : ''}<span>${esc(s.name)}${left}${wind}</span>`);
      }
    }
    const st = state.stores;
    const have = st?.enabled?.() === true ? st.stores() : undefined;
    const heldRoute = folded('routes-block') ? state.routesPage?.warning?.() : undefined;
    if (heldRoute !== undefined) warn('routes-block', heldRoute);
    if (have !== undefined && folded('stores-block')) {
      // One chip for the folded Stores (the UI/UX review, 7 Dec 2026): the first warning, the rest in its tooltip.
      const words = [];
      if (have.food < storesModel.LOW.food) words.push(t(have.food <= 0 ? 'MOD_VOY_PAGE_WARN_FOOD_EMPTY' : 'MOD_VOY_PAGE_WARN_FOOD_LOW'));
      if (have.fuel < storesModel.LOW.fuel) words.push(t(have.fuel <= 0 ? 'MOD_VOY_PAGE_WARN_FUEL_EMPTY' : 'MOD_VOY_PAGE_WARN_FUEL_LOW'));
      for (const kind of ['boat', 'ship']) {
        if (state.ship?.vessel?.(kind) == null) continue;
        const c = state.ship.cond(kind);
        if (c < storesModel.WORN) words.push(t('MOD_VOY_PAGE_WARN_HULL', { hull: t(shipModel.hullNameKey(state.ship.vessel(kind).hull)), cond: `${c}` }));
      }
      if (words.length === 1) warn('stores-block', words[0]);
      else if (words.length > 1) chip('stores-block', 'voyage-chip-warn', `<i class="fa fa-exclamation-triangle mr-1" aria-hidden="true"></i>${esc(words[0])}<span class="ml-1">+${words.length - 1}</span>`, words.join('\n'));
    }
    if (shut && state.compass?.owned?.() !== true && state.compass?.everOwned?.() === true) warn('status', t('MOD_VOY_PAGE_WARN_COMPASS'));
    return chips.join('');
  };

  /**
   * True while you type in one of this part's amount boxes: its redraw waits for the box to lose focus. A checkbox
   * (Never load) is not typed in: its click redraws at once.
   */
  let deferred = false;
  const typing = (el) => {
    const a = document.activeElement;
    if (el === null || !(a instanceof HTMLInputElement) || a.type === 'checkbox' || !el.contains(a)) return false;
    deferred = true;
    return true;
  };
  /**
   * Writes a part's HTML only when it changed (build .367, the user: "Come with me" flickered and missed clicks). The
   * page redraws on GP, logs and the bank, so a working Folk's logs and wages replaced every button several times a
   * minute: a replaced button loses its hover, and a click pressed on it never lands. While a pointer is held down
   * in a part, its redraw waits for the release.
   */
  const drawn = new WeakMap();
  let pressed = null;
  /**
   * Every Crew row's buttons drop under their Folk together once any row's would wrap (.450, the user): measured with
   * the drop off, a row's buttons wrapped when they start below the Folk's lines.
   */
  const fitCrew = (el) => {
    if (el === null) return;
    el.classList.remove('voyage-crew-drop');
    const drop = [...el.querySelectorAll('.voyage-crew-row')].some((row) => {
      const who = row.querySelector('.voyage-crew-who');
      const b = row.lastElementChild;
      return who !== null && b !== null && b !== who && b.getBoundingClientRect().top >= who.getBoundingClientRect().bottom - 1;
    });
    el.classList.toggle('voyage-crew-drop', drop);
  };
  const put = (el, html) => {
    if (el === null || drawn.get(el) === html) return;
    if (pressed !== null && el.contains(pressed)) { deferred = true; return; }
    // An open menu would close under the pointer: its part waits until it has closed.
    if (el.querySelector('.dropdown-menu.show') !== null) { deferred = true; return; }
    el.innerHTML = html;
    drawn.set(el, html);
  };
  /**
   * A block's title row keeps its title whole on one line; its pill shares that line only while all of it fits, else
   * it takes a line of its own under the title. Measured on the row itself: the words change with the language, the
   * state and the fold.
   */
  const fitHead = (head) => {
    head.classList.remove('voyage-head-low');
    if (head.clientWidth === 0 || ![...head.querySelectorAll(':scope > .voyage-head-pill')].some((p) => p.offsetWidth > 0)) return;
    head.classList.add('voyage-head-measure');
    const low = head.scrollWidth > head.clientWidth;
    head.classList.remove('voyage-head-measure');
    head.classList.toggle('voyage-head-low', low);
  };
  /** The bar at the top the same way: the realm and the time go under the title when they don't fit beside it. */
  const fitBar = (bar) => {
    bar.classList.remove('voyage-status-low');
    if (bar.clientWidth === 0) return;
    bar.classList.add('voyage-status-measure');
    // Show map ends the line: pushed past the bar's edge, even by part of a pixel (scrollWidth rounds it off), it is too long.
    const map = bar.querySelector(':scope > .voyage-status-map');
    const low = map !== null && map.getBoundingClientRect().right > bar.getBoundingClientRect().right + 0.05;
    bar.classList.remove('voyage-status-measure');
    bar.classList.toggle('voyage-status-low', low);
  };
  const watchBar = (bar) => {
    if (bar === null || typeof ResizeObserver !== 'function') return;
    const watch = new ResizeObserver(() => fitBar(bar));
    [bar, ...bar.querySelectorAll(':scope > .voyage-status-toggle, :scope > .voyage-status-row, :scope > .voyage-status-map')].forEach((el) => watch.observe(el));
  };
  let headWatch;
  const watchHeads = (root) => {
    if (headWatch !== undefined || typeof ResizeObserver !== 'function') return;
    // The row, its title and its pill: a new width, language, text or fold changes one of them.
    headWatch = new ResizeObserver((entries) => { for (const h of new Set(entries.map((e) => e.target.closest('.voyage-block-head')))) if (h !== null) fitHead(h); });
    root.querySelectorAll('.voyage-block-head').forEach((h) => { headWatch.observe(h); h.querySelectorAll(':scope > h5, :scope > .voyage-head-pill').forEach((x) => headWatch.observe(x)); });
  };

  /**
   * The runs you carry (phase 4 canvas; their own Errands block until build .205, the user: "into Hold"): under the
   * holds, each with where to go next, the runs with nothing aboard yet too. Shown while you hold a run.
   */
  const errandsHtml = () => {
    if (state.cargo?.has() !== true) return '';
    let body = '';
    try { body = state.cargo.errandsHtml(); } catch (e) { log('errands render failed', e); }
    return `<div class="voyage-hold-errands"><div class="voyage-hold-part-head"><span>${esc(t('MOD_VOY_CARGO_ERRANDS'))}` +
      `<button type="button" class="btn btn-sm voyage-help" data-errands-help="1" aria-label="${esc(t('MOD_VOY_HELP_BUTTON'))}"><i class="fa fa-question-circle"></i></button></span>` +
      `<span>${esc(t('MOD_VOY_CARGO_RUNS_COUNT', { n: `${state.cargo.count()}`, max: `${state.cargo.max}` }))}</span></div>${body}</div>`;
  };

  /**
   * The "?" buttons named for their blocks: six "How this works" read the same to a screen reader (.308, scan A-17).
   * At every draw, so a new language names them again.
   */
  const nameHelps = (root) => root.querySelectorAll('[data-voyage-help]').forEach((b) => {
    const name = b.closest('h5, h6')?.querySelector('lang-string, span')?.textContent.trim() ?? '';
    const label = name === '' ? t('MOD_VOY_HELP_BUTTON') : t('MOD_VOY_HELP_BUTTON_OF', { name });
    if (b.getAttribute('aria-label') !== label) b.setAttribute('aria-label', label);
  });
  /** Where the keyboard focus is inside the page, as a selector and index, so a redraw can put it back (.308, scan C-26). */
  const focusKey = () => {
    const el = document.activeElement;
    const root = document.getElementById(CONTAINER_ID);
    if (!(el instanceof Element) || root === null || !root.contains(el)) return undefined;
    // A button that acts is found again by what it does and on what item, never by its classes: a picked chip turns
    // from outlined to filled, and its old classes then matched another chip, which took the focus and opened its
    // tooltip beside the clicked one's (the user, 5 Nov 2026).
    const attr = (name) => (el.hasAttribute(name) ? `[${name}="${CSS.escape(el.getAttribute(name))}"]` : '');
    const of = ['data-item', 'data-folk', 'data-kind', 'data-slot'].map(attr).join('');
    const own = [...el.attributes].map((a) => a.name).filter((n) => /^data-(?!tip|original-title|toggle)/.test(n)).map(attr).join('');
    const sel = el.hasAttribute('data-voyage-action')
      ? `${el.tagName.toLowerCase()}${attr('data-voyage-action')}${of}`
      : own !== '' ? `${el.tagName.toLowerCase()}${own}` : `${el.tagName.toLowerCase()}${[...el.classList].map((c) => `.${CSS.escape(c)}`).join('')}`;
    return { el, sel, idx: [...root.querySelectorAll(sel)].indexOf(el), of: el.hasAttribute('data-voyage-action') && of !== '' ? `[data-voyage-action]${of}` : undefined };
  };
  const refocus = (k) => {
    if (k === undefined || k.el.isConnected) return;
    try {
      const root = document.getElementById(CONTAINER_ID);
      // The button itself, or, when the press took it away ("Come along" becomes "Put ashore"), one of the same Folk or thing.
      (root?.querySelectorAll(k.sel)[k.idx] ?? (k.of === undefined ? undefined : root?.querySelector(k.of)))?.focus({ preventScroll: true });
    } catch {}
  };
  const render = () => {
    const s = skill();
    if (s === undefined || document.getElementById(CONTAINER_ID) === null) return;
    const focused = focusKey();
    nameHelps(document.getElementById(CONTAINER_ID));
    const level = s.level;
    const rec = s.record;

    const status = part('status');
    if (status !== null) {
      const items = statusItems();
      const before = drawn.get(status);
      put(status, items.join(''));
      status.classList.toggle('d-none', items.length === 0);
      // New words in a line of the same size: its watcher sees no change.
      if (drawn.get(status) !== before) fitBar(status.parentElement);
    }
    const planBlock = part('plan-block');
    // From Voyage level PLAN_LEVEL (build .133): before it the block is not there.
    const planOpen = state.planner?.open?.() === true;
    planBlock?.classList.toggle('d-none', !planOpen);
    const plan = part('plan');
    if (plan !== null && planOpen) {
      try { put(plan, state.planner.html()); } catch (e) { log('planner render failed', e); }
    }
    // Standing routes (round 8): there once the Route Book is owned.
    const routesPart = part('routes');
    if (routesPart !== null) {
      let html = '';
      try { html = state.routesPage?.html?.() ?? ''; } catch (e) { log('routes render failed', e); }
      part('routes-block')?.classList.toggle('d-none', html === '');
      put(routesPart, html);
    }
    const ship = part('ship');
    if (ship !== null && !typing(ship)) put(ship, shipHtml());
    // The Crew (phase 6c): with Worker Folks' API and the rules on.
    const crewBlock = part('crew-block');
    const crewOn = state.crew !== undefined && state.folksGuarded === true && state.active();
    crewBlock?.classList.toggle('d-none', !crewOn);
    const crewPart = part('crew');
    if (crewPart !== null && crewOn) {
      try {
        const was = drawn.get(crewPart);
        put(crewPart, crewHtml());
        if (drawn.get(crewPart) !== was) fitCrew(crewPart);
        const n = state.crew.count();
        const head = part('crew-count');
        if (head !== null) {
          // The berths of the vessel you are in, as a pill (the UI/UX scan); on land, how many are with you.
          const inV = state.crew.inVessel?.();
          const m = inV == null ? undefined : state.crew.berthsFor?.(inV);
          // A passenger takes a berth too (round 8).
          const used = state.crew.taken?.() ?? n;
          const html = m !== undefined ? headPill(t('MOD_VOY_CREW_BERTHS_PILL', { n: `${used}`, m: `${m}` }), undefined, used > m ? 'text-warning' : '')
            : n > 0 ? headPill(t('MOD_VOY_CREW_COUNT', { count: `${n}` })) : '';
          put(head, html);
          head.classList.toggle('d-none', html === '');
        }
      } catch (e) { log('crew render failed', e); }
    }
    // The Deck (encounters, slice 3): there while encounters run.
    const deckBlock = part('deck-block');
    const deckOn = state.deck !== undefined && state.encounters?.enc?.() !== undefined;
    deckBlock?.classList.toggle('d-none', !deckOn);
    const deckPart = part('deck');
    if (deckPart !== null && deckOn) {
      try { state.deck.bind(deckPart); if (!typing(deckPart)) put(deckPart, state.deck.html()); } catch (e) { log('deck render failed', e); }
    }
    const holdBlock = part('hold-block');
    const holdKinds = state.hold?.kinds?.() ?? [];
    const hasShip = holdKinds.length > 0;
    holdBlock?.classList.toggle('d-none', !hasShip && state.cargo?.has() !== true);
    if (hasShip || state.cargo?.has() === true) {
      // One vessel: its count in the block's header. Two (build .150): each hold under its own heading and count.
      const slotLine = (kind) => {
        const used = state.hold.hold(kind).length;
        const max = state.hold.slots(kind);
        return { text: t('MOD_VOY_HOLD_SLOTS', { used: `${used}`, slots: `${max}` }), full: used >= max };
      };
      const slotsEl = part('hold-slots');
      if (slotsEl !== null) {
        // Every hold summed, as a pill with a bar (the UI/UX scan); two holds keep their own counts under it.
        const used = holdKinds.reduce((a, k) => a + state.hold.hold(k).length, 0);
        const max = holdKinds.reduce((a, k) => a + state.hold.slots(k), 0);
        const full = max > 0 && used >= max;
        put(slotsEl, max > 0 ? headPill(t('MOD_VOY_HOLD_SLOTS', { used: `${used}`, slots: `${max}` }), (used / max) * 100, full ? 'text-warning' : '') : '');
        slotsEl.classList.toggle('d-none', max <= 0);
        slotsEl.title = full ? t('MOD_VOY_HOLD_FULL_PAGE') : '';
      }
      const hold = part('hold');
      if (hold !== null && !typing(hold)) {
        put(hold, (holdKinds.length === 1
          ? `<div data-hold-kind="${holdKinds[0]}">${holdHtml(holdKinds[0])}</div>`
          : holdKinds.map((kind) => {
            const line = slotLine(kind);
            const v = state.ship.vessel(kind);
            return `<div class="voyage-hold-part" data-hold-kind="${kind}"><div class="voyage-hold-part-head"><span><img class="voyage-hold-part-icon mr-1" src="${ctx.getResourceUrl(shipModel.HULLS[v.hull].media)}" alt="">${esc(t(shipModel.hullNameKey(v.hull)))}</span>` +
              `<span class="font-w600 ${line.full ? 'text-warning' : ''}">${esc(line.text)}</span></div>${holdHtml(kind)}</div>`;
          }).join('')) + errandsHtml());
      }
    }
    const storesPart = part('stores');
    if (storesPart !== null && !typing(storesPart)) {
      // The wells scroll (build .149): a redraw keeps where each was, so picking a chip low down doesn't jump to the top.
      const scrolled = [...storesPart.querySelectorAll('.voyage-store-well')].map((w) => w.scrollTop);
      put(storesPart, storesHtml());
      storesPart.querySelectorAll('.voyage-store-well').forEach((w, i) => { if (scrolled[i]) w.scrollTop = scrolled[i]; });
    }

    const storyRow = part('story-row');
    if (storyRow !== null) {
      let html = '';
      try { html = state.story?.pillHtml?.() ?? ''; } catch (e) { log('story pill failed', e); }
      put(storyRow, html);
      storyRow.classList.toggle('d-none', html === '');
    }
    const storyCard = part('story-card');
    if (storyCard !== null) {
      let html = '';
      try { html = state.story?.cardHtml?.() ?? ''; } catch (e) { log('story card failed', e); }
      put(storyCard, html);
      storyCard.classList.toggle('d-none', html === '');
    }

    const travels = part('travels');
    if (travels !== null) {
      const ticon = part('travels-icon');
      // The Travels title's icon: the biggest vessel you own (the dinghy's when you have none yet).
      try { const v = state.ship?.big?.() ?? state.ship?.boat?.(); if (ticon !== null) ticon.src = ctx.getResourceUrl(shipModel.HULLS[v?.hull ?? 'dinghy'].media); } catch {}
      const tpill = part('travels-pill');
      if (tpill !== null) {
        const html = milestonePill();
        put(tpill, html);
        tpill.classList.toggle('d-none', html === '');
        // Beside the Compass the pill keeps to the title's line and cuts its text: the whole of it on hover.
        const text = tpill.querySelector('.voyage-head-pill-text');
        // Its parts are parted by the stylesheet's dot, which textContent does not hold.
        const full = text?.classList.contains('voyage-pill-parts') ? [...text.children].map((x) => x.textContent).join(' ·\u00a0') : text?.textContent ?? '';
        if ((tpill.dataset.tipText ?? tpill.getAttribute('title')) !== full) tpill.setAttribute('title', full); // the tooltip helper keeps it as data-tip-text
      }
      put(travels,
        // One grey band, like the compass stages beside it (the user, build .146: "and grayish box").
        section(travelHead(rec) + travelStats(rec)) +
        (s.futureRaw !== undefined ? `<div class="text-warning">${t('MOD_VOY_PAGE_FUTURE_SAVE')}</div>` : ''));
    }

    // The season and the wind across Compass & Travels, at its top under the clock bar (the user, build .297).
    const seasonRow = part('season');
    if (seasonRow !== null) {
      const html = seasonHtml();
      seasonRow.classList.toggle('d-none', html === '');
      put(seasonRow, html === '' ? '' : section(html));
    }

    const compass = part('compass');
    if (compass !== null) {
      const icon = part('compass-icon');
      try { const it = game.items.getObjectByID('voyage:Wayfinder_Compass'); if (icon !== null && it !== undefined) icon.src = it.media; } catch {}
      // Build .157 (the user: "icons, bolding, styling"), in the Travels look: how many readings work, large in gold;
      // chips for the bank and the next stage; a row per stage with an icon, its level on the right (green when
      // reached, muted with a lock when not).
      // Stage texts: MOD_VOY_PAGE_COMPASS_STAGE_<n>, n = 1.. in model.COMPASS_STAGES order (English kept there).
      // Build .837: 80 the nearest place never stood on, 110 the trip time, listed only with Throne of the Herald.
      const stageIcons = ['fa-thermometer-half', 'fa-ruler-horizontal', 'fa-map-marker-alt', 'fa-flag', 'fa-hourglass-half'];
      const stages = model.COMPASS_STAGES.map((stage, i) => ({ ...stage, n: i + 1 })).filter((stage) => stage.toth !== true || state.toth?.() !== false);
      const reachedCount = stages.filter((stage) => level >= stage.level).length;
      const rows = stages.map((stage) => {
        const reached = level >= stage.level;
        const lvl = esc(t('MOD_VOY_PAGE_COMPASS_LEVEL', { level: `${stage.level}` }));
        const value = reached
          ? `<span class="font-w600 text-success text-nowrap"><i class="fa fa-check mr-1" aria-hidden="true"></i>${lvl}</span>`
          : `<span class="font-w600 text-muted text-nowrap"><i class="fa fa-lock mr-1" aria-hidden="true"></i>${lvl}</span>`;
        return `<div class="voyage-stat${reached ? '' : ' voyage-stat-locked'}"><span class="voyage-stat-label"><i class="fa ${stageIcons[stage.n - 1] ?? 'fa-compass'} voyage-stat-icon voyage-stat-fa" aria-hidden="true"></i>` +
          `<span>${esc(t(`MOD_VOY_PAGE_COMPASS_STAGE_${stage.n}`))}</span></span>${value}</div>`;
      });
      const owned = state.compass?.owned?.() === true;
      // Never had one yet: no warning chip, and the note says "a compass", not "another" (.308, scan C-02).
      const everHad = owned || reachedCount > 0 || state.compass?.everOwned?.() === true;
      const next = model.nextCompassStage(level, state.toth?.() !== false);
      const head = `<div class="voyage-travel-head"><span class="voyage-travel-total">${reachedCount} / ${stages.length}</span><span class="voyage-travel-label">${esc(t('MOD_VOY_PAGE_COMPASS_READINGS'))}</span></div>` +
        '<div class="voyage-travel-split">' +
        (owned
          ? `<span class="voyage-travel-chip voyage-chip-ok"><i class="fa fa-check mr-1" aria-hidden="true"></i>${esc(t('MOD_VOY_PAGE_COMPASS_IN_BANK'))}</span>`
          : everHad ? `<span class="voyage-travel-chip voyage-chip-warn"><i class="fa fa-exclamation-triangle mr-1" aria-hidden="true"></i>${esc(t('MOD_VOY_PAGE_COMPASS_NOT_IN_BANK'))}</span>` : '') +
        (next === undefined ? '' : `<span class="voyage-travel-chip voyage-chip-next"><i class="fa fa-arrow-up mr-1" aria-hidden="true"></i>${esc(t('MOD_VOY_PAGE_COMPASS_NEXT', { level: `${next.level}` }))}</span>`) +
        '</div>';
      // Without the compass, where to get another sits at the bottom of the band (the user, build .148).
      const note = owned ? '' : `<div class="voyage-compass-note${everHad ? ' text-warning' : ''}">${esc(t(everHad ? 'MOD_VOY_PAGE_COMPASS_SHOP' : 'MOD_VOY_PAGE_COMPASS_SHOP_FIRST'))}</div>`;
      // Every reading reached and the compass in the bank: one line, the rows behind a tap (the UI/UX scan).
      const done = owned && reachedCount === stages.length;
      // Level 80: the reading toward the nearest place never stood on, live under the head.
      let fresh = '';
      try {
        const said = state.compass?.describe(state.compass?.unvisited?.(state.position()));
        if (said !== undefined) fresh = `<div class="voyage-compass-note"><span class="font-w600">${esc(t('MOD_VOY_PAGE_COMPASS_UNVISITED'))}</span>${gap(t('MOD_VOY_PAGE_COMPASS_UNVISITED'))}${said.bare ?? said.html}</div>`;
      } catch {}
      put(compass, done
        ? section(`<details class="voyage-compass-done"${compassOpen ? ' open' : ''}><summary class="voyage-compass-done-sum">${head}</summary><div class="voyage-stats">${rows.join('')}</div></details>${fresh}`)
        : section(`${head}${fresh}<div class="voyage-stats">${rows.join('')}</div>${note}`));
      const det = compass.querySelector('.voyage-compass-done');
      const spill = part('ship-pill');
      if (spill !== null) { const h = shipPill(); put(spill, h); spill.classList.toggle('d-none', h === ''); spill.title = h === '' ? '' : shipNext()?.blocker ?? ''; }
      if (det !== null && det.dataset.voyageBound !== '1') { det.dataset.voyageBound = '1'; det.addEventListener('toggle', () => { compassOpen = det.open; }); }
    }

    // The land tile between Compass and Travels (build .160, the user): a round portrait of how you travel on land,
    // the mount once bought (build .162). A tap opens the shop while a better mount is for sale.
    const land = part('land');
    const L = state.land;
    if (land !== null) {
      const m = L?.mount();
      const name = m === undefined ? t('MOD_VOY_PAGE_LAND_ON_FOOT') : L.nameOf(m);
      const next = L?.next();
      // Build .165 (the user): one portrait, the mount bought last. Build .167: its tooltip is only what it gives, in green.
      // Phase 5a: with timed travel the mount gives speed, not a GP cut.
      const lines = state.timed?.() === true
        ? [m === undefined || !(m.speed > 1) ? t('MOD_VOY_PAGE_LAND_NO_SPEED') : { text: t('MOD_VOY_PAGE_LAND_SPEED', { speed: decimal(m.speed, 2) }), cls: 'text-success' }]
        : [m === undefined || m.cut === 0 ? t('MOD_VOY_PAGE_LAND_NO_CUT') : { text: t('MOD_VOY_PAGE_LAND_CUT', { pct: `${Math.round(m.cut * 100)}` }), cls: 'text-success' }];
      const tipText = helpLayout.sentences(...lines.map((l) => (typeof l === 'string' ? l : l.text)));
      const inner = `<div class="voyage-land-face" data-tip-lines="${esc(JSON.stringify(lines))}"><div class="voyage-land-ring"><img src="${m === undefined ? ctx.getResourceUrl('assets/marker_traveller_figure.webp') : L.mediaOf(m)}" alt=""></div>` +
        `<div class="voyage-land-name"><small class="voyage-land-kicker text-muted">${esc(t('MOD_VOY_PAGE_LAND_KICKER'))}</small>${esc(keepEnd(name))}</div></div>`;
      const shopHint = next === undefined ? [] : [t('MOD_VOY_PAGE_LAND_NEXT', { name: L.nameOf(next), level: `${next.level}` }), t('MOD_VOY_PAGE_LAND_SHOP')];
      const label = helpLayout.sentences(t('MOD_VOY_PAGE_LAND_TIP', { mount: m === undefined ? t('MOD_VOY_PAGE_LAND_TIP_ON_FOOT') : name }), tipText, ...shopHint);
      put(land, next === undefined
        ? `<div class="voyage-land-body" role="group" aria-label="${esc(label)}">${inner}</div>`
        : `<button type="button" class="voyage-land-body voyage-land-btn" data-voyage-land="shop" aria-label="${esc(label)}">${inner}</button>`);
    }
    // The sign tile under it (build .162, the user): to the shop while not bought; carried; planted, a
    // button that finds it on the map (where and its buffs: the tooltip). Planting and picking up: the Here panel.
    const sign = part('sign');
    if (sign !== null) {
      sign.classList.toggle('d-none', L === undefined);
      if (L !== undefined) put(sign, signTile(L));
    }
    // Build .367 (the layout canvas the user approved): the page's state, each block's folded summary, the bar's chips.
    try { state.pageLayout?.situate?.({ noVessel: state.ship?.enabled?.() === true && state.ship.boat?.() === null }); } catch (e) { log('layout state failed', e); }
    try {
      for (const [id, text] of Object.entries(blockSums())) { const el = part(`${id}-sum`); if (el !== null && el.textContent !== text) el.textContent = text; }
      const chips = part('status-chips');
      if (chips !== null) { const html = statusChips(); put(chips, html); chips.classList.toggle('d-none', html === ''); }
    } catch (e) { log('summaries failed', e); }
    try { state.tips?.apply(document.getElementById(CONTAINER_ID)); } catch (e) { log('tooltips failed', e); }
    refocus(focused);
  };

  /** What the page depends on beyond the skill's own events. Cheap: read a few times a second while the page is open. */
  const signature = () => {
    const p = state.position();
    let logs = 0;
    for (const { id } of shipModel.DINGHY_BUILD.items) { const it = game.items.getObjectByID(id); if (it !== undefined) logs += game.bank.getQty(it); }
    const st = state.stores?.stores();
    const pickedQty = picked === undefined ? 0 : game.bank.getQty(game.items.getObjectByID(picked));
    const sh = state.ship?.boat();
    const bg = state.ship?.big?.();
    const held = [...(sh?.hold ?? []), ...(bg?.hold ?? [])];
    const pitch = game.items.getObjectByID('voyage:Pitch');
    // The Crew block's lines: what a courier heads for or waits for, and the time each walker has left.
    let roads = '';
    try { roads = [...(state.couriers?.rows?.() ?? []).map((x) => x.line), ...(state.walks?.walking?.() ?? []).map(({ walk }) => `${walk.to} ${walk.leftText}`)].join('|'); } catch {}
    let allLogs = 0;
    try { game.firemaking.actions.forEach((a) => { if (a.log !== undefined) allLogs += game.bank.getQty(a.log); }); } catch {}
    return `${held.length}:${held.reduce((n, e) => n + e.qty, 0)}|${sh?.q},${sh?.r},${sh?.m},${sh?.cond},${sh?.aboard}|${bg?.q},${bg?.r},${bg?.m},${bg?.cond}|${pitch === undefined ? 0 : game.bank.getQty(pitch)}|${allLogs}|${game.gp.amount}|${logs}|${p?.q},${p?.r},${p?.map?.id}|${state.compass?.owned?.()}|${state.active()}|${st?.food},${st?.fuel}|${game.bank.items.size}|${pickedQty}|${skill()?.level}|${state.stores?.night?.()}|${state.planner?.signature?.()}|${state.routesPage?.signature?.()}|${state.fleet?.signature?.()}|${state.land?.tier?.()}|${state.land?.signOwned?.()}|${state.land?.signPoi?.()?.id}|${state.land?.signAction?.()}|${state.cargo?.count?.()}|${roads}|${typeof setLang === 'string' ? setLang : ''}`; // the language: a live switch draws the page again
  };

  /**
   * The Voyage page at the Ship block, unfolded, from a link on the map: `what` 'fit' for the fitting slots of the
   * vessel `kind`, 'hull' for its next hull (the Shipwright's row opened with it).
   */
  state.showShip = (what, kind = 'boat') => {
    try {
      state.openPage(pageOf('voyage:Voyage'));
      state.pageLayout?.unfold?.('ship-block');
      if (what === 'hull') shipwrightOpen(true);
      render();
      const sel = what === 'hull' ? `[data-voyage-action="upgrade"][data-kind="${kind}"]` : `[data-voyage-action="fit-slot"][data-kind="${kind}"]`;
      setTimeout(() => { try { (document.querySelector(`#${CONTAINER_ID} ${sel}`) ?? part('ship-block'))?.scrollIntoView({ block: 'center' }); } catch {} }, 100);
    } catch (e) { log('Ship block link failed', e); }
  };

  return { render, signature, helpSections };
}
