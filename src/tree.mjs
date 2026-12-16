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
    return true;
  } catch (e) {
    console.error('[Voyage] the skill tree failed to register; Voyage keeps no abyssal levels', e);
    return false;
  }
}

export function install(ctx, { state, T, log, SWAL_CLASS }) {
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

  // The re-plan button sits in the window's header beside the points, shown only while Voyage's tree is the one open
  // (the window's skill menu can switch to a base skill's tree).
  let btn;
  const placeButton = (shown) => {
    try {
      if (btn === undefined) {
        const anchor = skillTreeMenu.pointsCount?.parentElement;
        if (anchor == null) return;
        btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn btn-sm btn-outline-warning ml-2 voyage-tree-replan';
        btn.addEventListener('click', () => ask());
        anchor.after(btn);
      }
      btn.textContent = getLangString('MOD_VOY_TREE_REPLAN');
      btn.classList.toggle('d-none', !shown);
      btn.disabled = tree.unlockedNodes.length === 0;
    } catch (e) { log('re-plan button failed', e); }
  };
  try {
    ctx.patch(SkillTreeMenuElement, 'setSkillTree').after(function (_r, shownTree) { placeButton(shownTree === tree); });
  } catch (e) { log('tree window patch failed', e); }
  tree.on('nodeUnlocked', () => { if (btn !== undefined && !btn.classList.contains('d-none')) btn.disabled = false; });

  // ---- the re-plan ----------------------------------------------------------------------------------------------------
  const ap = () => { try { return state.apCurrency?.() ?? game.currencies.getObjectByID(T.AP_ID); } catch { return undefined; } };
  const replans = () => skill.record?.replans ?? 0;
  const apText = (n) => `${fmt(n)} ${ap()?.name ?? ''}`.trim();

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
    const short = have < price;
    const html = `<p class="mb-1">${esc(t('MOD_VOY_TREE_REPLAN_BODY', { points: fmt(back) }))}</p>` +
      `<p class="mb-1">${esc(t('MOD_VOY_TREE_REPLAN_PRICE', { price: apText(price), next: apText(next) }))}</p>` +
      (short ? `<p class="mb-0 text-danger">${esc(t('MOD_VOY_TREE_REPLAN_SHORT', { have: apText(have) }))}</p>` : '');
    // The tree window stays open beneath the popup; the game's own node popup does the same.
    SwalLocale.fire({
      didRender: state.popupDidRender,
      customClass: typeof createSwalCustomClass === 'function' ? createSwalCustomClass(SWAL_CLASS) : SWAL_CLASS,
      title: getLangString('MOD_VOY_TREE_REPLAN_TITLE'),
      html,
      showConfirmButton: !short,
      showCancelButton: true,
      confirmButtonText: getLangString('MOD_VOY_TREE_REPLAN_GO'),
      cancelButtonText: getLangString('MOD_VOY_TREE_REPLAN_KEEP'),
    }).then((r) => { if (r.isConfirmed) replan(); });
  };

  const api = { tree, effects, read, replan, ask, price: () => T.replanPrice(replans()), T };
  state.tree = api;
  return api;
}
