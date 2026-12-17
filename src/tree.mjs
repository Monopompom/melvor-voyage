// The Voyage skill tree (Into the Abyss): its data, the game's tree window, one keystone at a time and the paid
// re-plan. The rules and numbers are in src/tree-model.mjs; each effect is read where it happens, through state.tree.
//
// Only with Into the Abyss owned and on: without it nothing here registers, and the skill keeps no abyssal levels. The
// game saves the tree (points, bought nodes) in the skill's own save block; Voyage's record keeps only the re-plan count.

/**
 * Registers the tree and abyssal levels on the Voyage skill (data/tree.json), after the skill's own data. Returns
 * true when it took. A failure leaves the skill as it was: the game drops a whole mod on a throw in its data.
 */
export async function register(ctx, { ita, log }) {
  if (!ita) return false;
  try {
    await ctx.gameData.addPackage('data/tree.json');
    log('skill tree registered');
    // The data lists Voyage in the tree window's skill dropdown (17 Dec 2026: only the Voyage page's button opened the
    // tree). The dropdown's points count reads each skill's tree melvorItA:Abyssal and throws for any other id, so
    // Voyage's entry reads its own tree; set here, before the window first counts.
    try {
      ctx.patch(SkillTreeMenuElement, 'updateDropdownItem').replace(function (o, skill) {
        if (skill?.id !== 'voyage:Voyage') return o(skill);
        const own = skill.skillTrees?.getObjectByID('voyage:Abyssal');
        const menu = this.dropdownItemMap.get(skill);
        if (menu === undefined || own === undefined) return undefined;
        if (own.points > 0) {
          menu.textContent = ` (${own.points})`;
          toggleDangerSuccess(menu, own.canAffordAnyNode());
        } else {
          menu.textContent = '';
        }
        return undefined;
      });
    } catch (e) { log('tree dropdown patch failed', e); }
    // The window reuses its node boxes for every tree, and a box keeps the requirement lines it built for the node it
    // showed last: a node with more requirements than that one threw while the window switched trees, which stopped the
    // switch halfway (17 Dec 2026: Voyage's tree, then the Guild tree, kept Voyage's re-plan button). A box shown a new
    // node builds its lines afresh.
    try {
      const shown = new WeakMap();
      ctx.patch(SkillTreeNodeInfoElement, 'setNode').before(function (_tree, node) {
        if (shown.get(this) !== node) { this.clearRequirements(); shown.set(this, node); }
      });
    } catch (e) { log('tree node box patch failed', e); }
    return true;
  } catch (e) {
    console.error('[Voyage] the skill tree failed to register; Voyage keeps no abyssal levels', e);
    return false;
  }
}

export function install(ctx, { state, T, helpLayout, shortNumber, log, SWAL_CLASS }) {
  const skill = state.voyageSkill?.();
  const tree = skill?.skillTrees?.getObjectByID(T.TREE_ID);
  if (skill === undefined || tree === undefined) { state.tree = undefined; return undefined; }
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const t = (key, args) => templateLangString(key, args ?? {});
  const fmt = (n) => (typeof numberWithCommas === 'function' ? numberWithCommas(n) : String(n));

  // ---- the effects, read from the player's modifier table (a bought node's modifiers land there) ------------------
  const read = (id) => { try { return game.combat?.player?.modifiers?.getValue(`voyage:${id}`, ModifierQuery.EMPTY) ?? 0; } catch { return 0; } };
  const effects = () => T.effects(read);

  // ---- one keystone of three ------------------------------------------------------------------------------------
  // The game opens a node once every parent is bought; a keystone is also shut while another keystone is owned. Set on
  // the three nodes themselves, so the window's lock, the popup and unlockNode all read it.
  const owned = () => tree.unlockedNodes.map((n) => n.id);
  for (const id of T.KEYSTONES) {
    const node = tree.nodes.getObjectByID(`voyage:${id}`);
    if (node === undefined) continue;
    Object.defineProperty(node, 'canUnlock', {
      get() { return this.parentsUnlocked && this.requirementsMet && !T.keystoneShut(this.id, owned()); },
      configurable: true,
    });
  }
  // A click on a shut keystone did nothing at all (the game ignores a node it can't open): it says why instead.
  const baseClick = tree.onNodeIconClick.bind(tree);
  tree.onNodeIconClick = function onNodeIconClick(node) {
    if (!node.isUnlocked && node.parentsUnlocked && T.keystoneShut(node.id, owned())) {
      try { game.notifications.createErrorNotification('voyage:keystone', getLangString('MOD_VOY_TREE_KEYSTONE_SHUT')); } catch {}
      return Promise.resolve();
    }
    return baseClick(node);
  };

  // ---- the window ---------------------------------------------------------------------------------------------------
  // The game's button opens only the tree with the id melvorItA:Abyssal; Voyage's is voyage:Abyssal.
  skill.openSkillTreeModal = function openVoyageTree() {
    $('#modal-skill-tree').modal('show');
    skillTreeMenu.updateMenu(this);
    skillTreeMenu.setSkillTree(tree, this.game);
  };

  // The re-plan button sits under the window's zoom buttons, stacked with them in one column so it has their left
  // edge, width and height (the user, 17 Dec 2026: it stood 6px left of them, then "make it same size as +/-"); a
  // longer word widens both, the two zoom buttons sharing the width. Shown only while Voyage's tree is the one open
  // (the window's skill menu can switch to a base skill's tree).
  let btn;
  const placeButton = (shown) => {
    try {
      if (btn === undefined) {
        const zoom = skillTreeMenu.pointsCount?.closest('.row')?.querySelector('.btn-group');
        if (zoom == null) return;
        const stack = document.createElement('div');
        stack.className = 'd-inline-flex flex-column voyage-tree-zoom';
        btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn btn-outline-warning voyage-tree-replan';
        btn.addEventListener('click', () => ask());
        zoom.before(stack);
        stack.append(zoom, btn);
      }
      btn.textContent = getLangString('MOD_VOY_TREE_REPLAN');
      btn.classList.toggle('d-none', !shown);
      btn.disabled = tree.unlockedNodes.length === 0;
    } catch (e) { log('re-plan button failed', e); }
  };
  // A node's effect lines sit in a box of fixed height that scrolls with the browser's own bar when they don't fit
  // (French at the smallest zoom, 17 Dec 2026: the keystone's two effects took 143px of a 90px box). On Voyage's tree
  // each box that overflows gets a smaller font, step by step down to 70% of its own; the tooltip keeps the full size.
  // The game reuses the boxes for every tree, so another tree's boxes get their own size back (only those set here:
  // Worker Folks fits its own tree the same way, with its own mark).
  const FIT_MIN = 0.7;
  const fitNodes = (menu) => {
    const ours = menu.currentSkillTree === tree;
    for (const icon of menu.nodeIcons ?? []) {
      const box = icon.querySelector?.('.overflow-y-auto');
      if (box === null || box === undefined) continue;
      if (box.dataset.voyageFit !== undefined) { box.style.removeProperty('font-size'); delete box.dataset.voyageFit; }
      if (!ours || box.clientHeight === 0 || box.scrollHeight <= box.clientHeight + 1) continue;
      const base = parseFloat(getComputedStyle(box).fontSize);
      if (!(base > 0)) continue;
      box.dataset.voyageFit = '';
      // The game's size class is !important, so the smaller size has to be too.
      for (let size = base - 0.5; size >= base * FIT_MIN && box.scrollHeight > box.clientHeight + 1; size -= 0.5) box.style.setProperty('font-size', `${size}px`, 'important');
    }
  };
  /** Now and once the window has drawn it (the boxes have no height while it is hidden). */
  const fitSoon = (menu) => {
    try { fitNodes(menu); } catch (e) { log('node fit failed', e); }
    requestAnimationFrame(() => { try { fitNodes(menu); } catch (e) { log('node fit failed', e); } });
  };
  try {
    ctx.patch(SkillTreeMenuElement, 'setSkillTree').after(function (_r, shownTree) { placeButton(shownTree === tree); fitSoon(this); });
    ctx.patch(SkillTreeMenuElement, 'onZoomChange').after(function () { fitSoon(this); });
    $('#modal-skill-tree').on('shown.bs.modal', () => { if (typeof skillTreeMenu !== 'undefined') fitSoon(skillTreeMenu); });
  } catch (e) { log('tree window patch failed', e); }
  tree.on('nodeUnlocked', () => { if (btn !== undefined && !btn.classList.contains('d-none')) btn.disabled = false; });

  // ---- the re-plan ----------------------------------------------------------------------------------------------------
  const ap = () => { try { return state.apCurrency?.() ?? game.currencies.getObjectByID(T.AP_ID); } catch { return undefined; } };
  const replans = () => skill.record?.replans ?? 0;
  // The glossary's name from the language file: the game's own name for the currency read "AP" in Chinese (17 Dec 2026).
  // Prices in the short form the shop and the tow use ("2.5M", "268T"); points stay whole.
  const short = (n) => (typeof shortNumber === 'function' ? shortNumber(n) : fmt(n));
  const apText = (n) => templateLangString('MOD_VOY_AP_AMOUNT', { n: short(n) });

  /** Every node back unbought and every point back; the price taken. Returns false when refused. */
  const replan = () => {
    if (skill.futureRaw !== undefined) return false;
    const back = T.refund(tree.unlockedNodes.map((n) => ({ id: n.id, points: n.costs.points })));
    if (back <= 0) return false;
    const price = T.replanPrice(replans());
    const cur = ap();
    if (cur === undefined || cur.amount < price) return false;
    cur.remove(price);
    tree.nodes.forEach((n) => { n.isUnlocked = false; });
    tree.unlockedNodes.length = 0;
    tree.addPoints(back);
    skill.record.replans = replans() + 1;
    skill.computeProvidedStats(true);
    try { game.queueRequirementRenders(); } catch {}
    try { skillTreeMenu.setSkillTree(tree, game); } catch (e) { log('tree window redraw failed', e); }
    state.onSettingsChange?.();
    log(`tree re-planned: ${back} points back for ${price} AP`);
    return true;
  };

  const ask = () => {
    const back = T.refund(tree.unlockedNodes.map((n) => ({ id: n.id, points: n.costs.points })));
    if (back <= 0) return;
    const price = T.replanPrice(replans());
    const next = T.replanPrice(replans() + 1);
    const have = ap()?.amount ?? 0;
    const lacking = have < price;
    // What it does, then the price in a grey band as the shop's own confirm shows it (red when short), then the next one.
    const coin = ap();
    // The next price only while it still rises (at the cap it would repeat this one); what you have when it is short.
    const tail = [...(next > price ? [esc(t('MOD_VOY_TREE_REPLAN_NEXT', { next: apText(next) }))] : []),
      ...(lacking ? [`<span class="text-danger">${esc(t('MOD_VOY_TREE_REPLAN_SHORT', { have: apText(have) }))}</span>`] : [])];
    const html = helpLayout.msgHtml([esc(t('MOD_VOY_TREE_REPLAN_BODY', { points: fmt(back) }))])
      + helpLayout.priceBand([helpLayout.costHtml(coin?.media ?? '', short(price), lacking, coin?.name ?? '', fmt(price))])
      + (tail.length > 0 ? helpLayout.msgHtml(tail) : '');
    // The tree window stays open beneath the popup; the game's own node popup does the same.
    SwalLocale.fire({
      didRender: state.popupDidRender,
      customClass: typeof createSwalCustomClass === 'function' ? createSwalCustomClass(SWAL_CLASS) : SWAL_CLASS,
      title: getLangString('MOD_VOY_TREE_REPLAN_TITLE'),
      html,
      width: helpLayout.HELP_WIDTH,
      showConfirmButton: !lacking,
      showCancelButton: true,
      confirmButtonText: getLangString('MOD_VOY_TREE_REPLAN_GO'),
      cancelButtonText: getLangString('MOD_VOY_TREE_REPLAN_KEEP'),
    }).then((r) => { if (r.isConfirmed) replan(); });
  };

  const api = { tree, effects, read, replan, ask, price: () => T.replanPrice(replans()), T };
  state.tree = api;
  return api;
}
