// "You are here" panel in the map's bottom-left overlay (next to the survey overview), a terrain line in
// the hex overview that opens when a hex is selected, and a legend. Re-rendered on travel, on page
// visible and on settings changes. Everything is wrapped: a failing panel never touches the game.

const PANEL_ID = 'voyage-here';
const CARTOGRAPHY_PAGE = 'melvorAoD:Cartography';
// Modal buttons: confirm green, cancel blue outline.
const SWAL_CLASS = { popup: 'voyage-ui', confirmButton: 'btn btn-success m-1', cancelButton: 'btn btn-outline-info m-1' };

export function install(ctx, { state, rules, terrainMod, storesModel, model, helpLayout, shortNumber, log }) {
  /** No space after full-width punctuation (Chinese, Japanese): "拠点：" runs straight on. */
  const gap = (s) => (/[。！？：、）」]$/.test(s) ? '' : ' ');
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // Display text comes from languages/<code>.json; the English labels in terrain.mjs/rules.mjs are for tests and logs.
  const { pctOf } = helpLayout;
  const classLabel = (cls) => (terrainMod.CLASS_INFO[cls] !== undefined ? getLangString(terrainMod.classKey(cls)) : cls);
  const featureLabel = (f) => (terrainMod.FEATURE_INFO[f] !== undefined ? getLangString(terrainMod.featureKey(f)) : f);

  const describe = (rec) => {
    if (rec === undefined) return { label: getLangString('MOD_VOY_PANEL_UNCHARTED'), features: [] };
    const info = rec.cloud === true ? terrainMod.CLOUD_INFO : rec.ice === true ? terrainMod.ICE_INFO : terrainMod.CLASS_INFO[rec.t];
    const features = (rec.f ?? []).map(featureLabel);
    const label = rec.cloud === true
      ? templateLangString('MOD_VOY_PANEL_CLOUD_OVER', { cloud: getLangString(terrainMod.CLOUD_KEY), terrain: classLabel(rec.t) })
      : rec.ice === true ? getLangString(terrainMod.ICE_KEY) : classLabel(rec.t);
    const places = [rec.area, rec.dungeon].filter(Boolean).map(terrainMod.areaLabel);
    return { label, features, css: info?.css, area: places.length > 0 ? places.join(getLangString('MOD_VOY_GATE_LIST_SEP')) : undefined };
  };

  const poiNameOf = (hex) => {
    const poi = hex?.pointOfInterest;
    return poi !== undefined && poi.isDiscovered ? poi.name : undefined;
  };

  const coordsOf = (hex) => {
    try { const o = hex.to_oddq(); return `(${o.col},\u00a0${o.row})`; } catch { return `(${hex.q},\u00a0${hex.r})`; }
  };

  /**
   * A skill icon: a button, so a tap (no hover on touch) or a click opens what the tooltip says in a popup;
   * the tooltip stays for mouse users. `inner` is the icon (and the % badge).
   */
  /** A locked tooltip's first row: the skill's icon, "Fishing is locked here." in bold red (build .282). */
  const lockedHead = (skill, name) => ({ text: templateLangString('MOD_VOY_PANEL_SKILL_LOCKED', { skill: name, hint: '' }).trim(), media: skill.media, cls: 'text-danger font-w600' });
  /** A skill's icon button; `lines` (tips.mjs data-tip-lines, build .282) styles its tooltip row by row. */
  const skillIcon = (skill, tip, inner, extra = '', lines) =>
    `<button type="button" class="voyage-skill-btn ${extra}" data-voyage-skill="${esc(skill.id)}" data-tip="${esc(tip)}"${lines === undefined ? ` title="${esc(tip)}"` : ` data-tip-lines="${esc(JSON.stringify(lines))}"`} aria-label="${esc(tip)}">${inner}</button>`;
  const showSkillTip = (button) => {
    try {
      const skill = game.skills.getObjectByID(button.dataset.voyageSkill);
      SwalLocale.fire({
        didRender: state.popupDidRender,
        title: skill?.name ?? '',
        imageUrl: skill?.media,
        ...helpLayout.MSG_IMAGE,
        html: helpLayout.msgHtml((button.dataset.tip ?? '').split('\n').map(esc)),
        confirmButtonText: getLangString('MOD_VOY_BUTTON_GOT_IT'),
        customClass: typeof createSwalCustomClass === 'function' ? createSwalCustomClass(SWAL_CLASS) : SWAL_CLASS,
      });
    } catch (e) { log('skill popup failed', e); }
  };

  /**
   * The game page a skill is trained on, or undefined: the page whose `action` is the skill (the game's own), else one
   * that lists it in `skills` (a mod's page, Hiring's; build .269, the user: "click on our Hiring does not open the
   * skill page").
   */
  const skillPage = (id) => {
    try {
      const skill = game.skills.getObjectByID(id);
      if (skill === undefined) return undefined;
      return game.pages.find((p) => p.action === skill) ?? game.pages.find((p) => p.skills?.includes(skill) === true);
    } catch { return undefined; }
  };

  /** A chip's tooltip in a popup, for touch (no hover): one line per line of the tooltip, the chip's own picture on top. */
  const showTip = (text, media) => {
    try {
      SwalLocale.fire({
        didRender: state.popupDidRender,
        ...(media ? { imageUrl: media, ...helpLayout.MSG_IMAGE } : { icon: 'info' }),
        title: getLangString('MOD_VOY_PANEL_TIP_TITLE'),
        html: helpLayout.msgHtml(text.split('\n').filter((x) => x.trim() !== '').map((x) => esc(x))),
        confirmButtonText: getLangString('MOD_VOY_BUTTON_GOT_IT'),
        customClass: typeof createSwalCustomClass === 'function' ? createSwalCustomClass(SWAL_CLASS) : SWAL_CLASS,
      });
    } catch (e) { log('tip popup failed', e); }
  };

  /** One icon per gated skill: full, penalised (with a % badge) or locked (dimmed); a tap or the tooltip says why. */
  /** Works here and Locked here apart (build .296): what you can do sits high in the panel, what you can't at its foot. */
  const worksRows = (lists) => skillRowsHtml({ ...lists, locked: [] });
  const lockedRows = (lists) => (lists.locked.length > 0 ? skillRowsHtml({ ...lists, works: null }) : '');
  /** The working and locked skill icons for this hex: { works, locked, off }. */
  const skillLists = (pos) => {
    const works = [];
    const locked = [];
    const off = !state.active();
    for (const id of rules.gatedSkillIds()) {
      const skill = game.skills.getObjectByID(id);
      if (skill === undefined) continue;
      const labelKey = rules.ruleLabelKey(id);
      const name = labelKey !== undefined ? getLangString(labelKey) : skill.name;
      const rate = off ? 1 : state.rateAt(id);
      // Resource zones: which of the skill's ores, trees, fish, crops or targets work on this hex, at your level.
      let zoneNote = '';
      if (!off && rate > 0 && state.zonesOn?.() && state.zoneTable?.skills?.[id] !== undefined) {
        const here = state.zoneActionsHere(id);
        // Nothing here for your level: locked, not "works" (build .277, the user: "it says I can fish here … all of
        // them are locked. fishing 11"; a river's fish start at 20). The tooltip says from which level.
        if (here.length === 0) {
          const later = state.zoneActionsHere(id, { later: true });
          // An Abyss action may ask for the abyssal level instead of the ordinary one (gate.mjs actionReach).
          const need = state.actionReach(later[0], skill);
          const first = need.level;
          const names = later.filter((a) => { const r = state.actionReach(a, skill); return r.level === first && r.abyssal === need.abyssal; }).map((a) => a.name).join(getLangString('MOD_VOY_GATE_LIST_SEP'));
          // The level it opens at, red under the icon as the amber "80%" in Works (build .280, the user: "show red
          // 'lvl' as '80%'").
          const lvl = later.length > 0 ? `<small class="text-danger">${esc(templateLangString('MOD_VOY_PANEL_ZONE_LVL', { level: `${first}` }))}</small>` : '';
          // Styled as the other locked tooltips (build .282): the verdict, then from which level.
          const lines = [lockedHead(skill, name), later.length > 0 ? templateLangString(need.abyssal ? 'MOD_VOY_PANEL_ZONE_FROM_ABYSS' : 'MOD_VOY_PANEL_ZONE_FROM', { level: `${first}`, names }) : getLangString('MOD_VOY_PANEL_ZONE_NONE_HERE')];
          locked.push(skillIcon(skill, later.length > 0
            ? templateLangString(need.abyssal ? 'MOD_VOY_PANEL_ZONE_LATER_ABYSS' : 'MOD_VOY_PANEL_ZONE_LATER', { skill: name, level: `${first}`, names })
            : templateLangString('MOD_VOY_PANEL_ZONE_NEVER', { skill: name }), `<img class="skill-icon-xs voyage-skill-locked" src="${skill.media}" alt="">${lvl}`, lvl === '' ? '' : 'voyage-skill-rate', lines));
          continue;
        }
        zoneNote = here.slice(0, 8).map((a) => a.name).join(getLangString('MOD_VOY_GATE_LIST_SEP')) + (here.length > 8 ? `${getLangString('MOD_VOY_GATE_LIST_SEP')}…` : '');
      }
      // One sentence each (build .279, the user: "Thieving: works here Here: Man." read badly): "Thieving works here:
      // Man.", "Woodcutting works here at 80%: Normal Tree, Oak Tree."
      const pct = `${Math.round(rate * 100)}`;
      const worksTip = (full) => (zoneNote === ''
        ? templateLangString(full ? 'MOD_VOY_PANEL_SKILL_WORKS' : 'MOD_VOY_PANEL_SKILL_WORKS_AT', { skill: name, percent: pct })
        : templateLangString(full ? 'MOD_VOY_PANEL_SKILL_WORKS_LIST' : 'MOD_VOY_PANEL_SKILL_WORKS_AT_LIST', { skill: name, percent: pct, names: zoneNote }));
      if (rate >= 1) { works.push(skillIcon(skill, worksTip(true), `<img class="skill-icon-xs" src="${skill.media}" alt="">`)); continue; }
      if (rate > 0) { works.push(skillIcon(skill, worksTip(false), `<img class="skill-icon-xs" src="${skill.media}" alt=""><small class="text-warning">${pctOf(pct)}</small>`, 'voyage-skill-rate')); continue; }
      // Tooltip in sentences: "Fishing is locked here. Needs water. Nearest known: 1 hex SW." The compass reading only
      // shows when no place is known; a known one already gives distance and direction.
      // The Abyss may ask for other ground than the world map (Harvesting's veins): the noun of the map you stand on.
      const noun = getLangString(rules.ruleNounKey(id, state.mOf?.(pos)));
      const sentences = [templateLangString('MOD_VOY_PANEL_NEEDS', { noun })];
      // The tooltip's rows, styled (build .282, the user: "needs styling"): locked in red with the skill's icon, the
      // need plain, none known dimmed, the compass with its icon and its warmth word in colour.
      const lines = [lockedHead(skill, name), sentences[0]];
      const near = state.nearestFor(id, pos);
      if (near !== undefined) {
        const dir = getLangString(`MOD_VOY_DIR_SHORT_${terrainMod.directionLabel(pos, near.hex)}`);
        const hexes = templateLangString(near.distance === 1 ? 'MOD_VOY_HEXES_ONE' : 'MOD_VOY_HEXES_MANY', { count: `${near.distance}` });
        let n;
        try {
          const hex = game.cartography?.activeMap?.getHex(new HexCoords(near.hex.q, near.hex.r));
          n = poiNameOf(hex) ?? (near.hex.area ? terrainMod.areaLabel(near.hex.area) : undefined);
        } catch {}
        sentences.push(n !== undefined
          ? templateLangString('MOD_VOY_PANEL_NEAREST_KNOWN_AT', { hexes, dir, place: n })
          : templateLangString('MOD_VOY_PANEL_NEAREST_KNOWN', { hexes, dir }));
        lines.push({ text: sentences[sentences.length - 1], cls: 'text-info' });
      } else {
        sentences.push(getLangString('MOD_VOY_PANEL_NONE_KNOWN'));
        lines.push({ text: sentences[sentences.length - 1], cls: 'voyage-tip-dim' });
        const reading = state.compass?.readingFor(id, pos);
        const said = state.compass?.describe(reading);
        if (said !== undefined) {
          sentences.push(said.text);
          lines.push({ text: said.text, item: 'voyage:Wayfinder_Compass', mark: said.word === undefined ? undefined : { text: said.word, cls: `voyage-compass-${reading.word}` } });
        }
      }
      // A row each (build .281, the user: "break that tooltip text onto 3 rows", "or even 4"): locked, what it needs,
      // the nearest known (or none known), the compass. The tooltip keeps line breaks (tips.mjs, pre-line).
      const hint = sentences.join('\n');
      locked.push(skillIcon(skill, templateLangString('MOD_VOY_PANEL_SKILL_LOCKED', { skill: name, hint }), `<img class="skill-icon-xs voyage-skill-locked" src="${skill.media}" alt="">`, '', lines));
    }
    // Zoned skills without a terrain rule (Astrology): works where one of your constellations shows, else locked.
    for (const id of off ? [] : state.zonedUngated?.() ?? []) {
      const skill = game.skills.getObjectByID(id);
      if (skill === undefined) continue;
      const here = state.zoneActionsHere(id);
      if (here.length > 0) {
        const names = here.slice(0, 8).map((a) => a.name).join(getLangString('MOD_VOY_GATE_LIST_SEP')) + (here.length > 8 ? `${getLangString('MOD_VOY_GATE_LIST_SEP')}…` : '');
        works.push(skillIcon(skill, templateLangString('MOD_VOY_PANEL_SKILL_WORKS_LIST', { skill: skill.name, names }), `<img class="skill-icon-xs" src="${skill.media}" alt="">`));
      } else {
        locked.push(skillIcon(skill, templateLangString('MOD_VOY_PANEL_SKY_NONE', { skill: skill.name }), `<img class="skill-icon-xs voyage-skill-locked" src="${skill.media}" alt="">`, '', [lockedHead(skill, skill.name), getLangString('MOD_VOY_PANEL_SKY_NONE_ROW')]));
      }
    }
    // Archaeology (the user, 23 Oct 2026): works where a dig site the game lists for you is in reach, named in the tip.
    const arch = off ? undefined : game.archaeology;
    if (arch !== undefined && arch.isUnlocked) {
      const sites = state.digSitesHere?.() ?? [];
      if (sites.length > 0) {
        works.push(skillIcon(arch, templateLangString('MOD_VOY_PANEL_SKILL_WORKS_LIST', { skill: arch.name, names: sites.map((s) => s.name).join(getLangString('MOD_VOY_GATE_LIST_SEP')) }), `<img class="skill-icon-xs" src="${arch.media}" alt="">`));
      } else {
        const sentences = [templateLangString('MOD_VOY_PANEL_NEEDS', { noun: getLangString('MOD_VOY_DIG_NOUN') })];
        const lines = [lockedHead(arch, arch.name), sentences[0]];
        const away = state.digAwayText?.(pos);
        const near = state.digNearest?.(pos);
        if (away !== undefined) {
          sentences.push(away);
          lines.push({ text: away, cls: 'text-info' });
        } else if (near !== undefined) {
          const dir = getLangString(`MOD_VOY_DIR_SHORT_${terrainMod.directionLabel(pos, near.hex)}`);
          const hexes = templateLangString(near.distance === 1 ? 'MOD_VOY_HEXES_ONE' : 'MOD_VOY_HEXES_MANY', { count: `${near.distance}` });
          sentences.push(templateLangString('MOD_VOY_PANEL_NEAREST_KNOWN_AT', { hexes, dir, place: near.site.name }));
          lines.push({ text: sentences[1], cls: 'text-info' });
        } else {
          sentences.push(getLangString('MOD_VOY_PANEL_DIG_NONE_KNOWN'));
          lines.push({ text: sentences[1], cls: 'voyage-tip-dim' });
          const reading = state.compass?.readingTo?.(state.digTargets?.() ?? [], pos);
          const said = state.compass?.describe(reading);
          if (said !== undefined) {
            sentences.push(said.text);
            lines.push({ text: said.text, item: 'voyage:Wayfinder_Compass', mark: said.word === undefined ? undefined : { text: said.word, cls: `voyage-compass-${reading.word}` } });
          }
        }
        locked.push(skillIcon(arch, templateLangString('MOD_VOY_PANEL_SKILL_LOCKED', { skill: arch.name, hint: sentences.join('\n') }), `<img class="skill-icon-xs voyage-skill-locked" src="${arch.media}" alt="">`, '', lines));
      }
    }
    return { works, locked, off };
  };
  const skillRowsHtml = ({ works, locked, off }) => {
    const note = off ? 'MOD_VOY_PANEL_RULES_OFF' : state.settings.strictness() === 'relaxed' ? 'MOD_VOY_PANEL_RELAXED' : undefined;
    const rulesNote = note !== undefined ? ` <small class="text-warning">${esc(getLangString(note))}</small>` : '';
    // Working skills fold behind "Works here: N" like the locked ones (user feedback, build .83: the rows ran long on a
    // phone); open by default, since this is what you can do here.
    return (works === null ? '' : works.length > 0
      ? `<div class="voyage-skillrow"><button type="button" class="voyage-legend-toggle voyage-works-toggle" aria-expanded="${worksOpen}">` +
        `<i class="fa fa-caret-${worksOpen ? 'down' : 'right'} mr-1"></i>${esc(templateLangString('MOD_VOY_PANEL_WORKS_COUNT', { count: `${works.length}` }))}</button>${rulesNote}</div>` +
        (worksOpen ? `<div class="voyage-skillrow voyage-locked-row">${works.join('')}</div>` : '')
      : `<div class="voyage-skillrow"><span class="voyage-here-label">${esc(getLangString('MOD_VOY_PANEL_WORKS'))}</span> <span>${esc(getLangString('MOD_VOY_PANEL_WORKS_NONE'))}</span>${rulesNote}</div>`) +
      // Locked skills fold away behind "Locked here: N" (user feedback, build .53: the full row was long and wrapped;
      // the sidebar dims them too). Open, the icons keep their tooltips (needs, nearest known, compass).
      (locked.length > 0
        ? `<div class="voyage-skillrow"><button type="button" class="voyage-legend-toggle voyage-locked-toggle" aria-expanded="${lockedOpen}">` +
          `<i class="fa fa-caret-${lockedOpen ? 'down' : 'right'} mr-1"></i>${esc(templateLangString('MOD_VOY_PANEL_LOCKED_COUNT', { count: `${locked.length}` }))}</button></div>` +
          (lockedOpen ? `<div class="voyage-skillrow voyage-locked-row">${locked.join('')}</div>` : '')
        : '');
  };

  /** "Manage voyage": the cross-link to the Voyage skill page; hidden when the page is not registered. */
  const manageLink = () => {
    try { if (game.pages.getObjectByID('voyage:Voyage') === undefined) return ''; } catch { return ''; }
    const journal = state.journal === undefined ? ''
      : `<button type="button" class="btn btn-sm voyage-journal-link" aria-label="${esc(getLangString('MOD_VOY_JOURNAL_OPEN'))}" title="${esc(getLangString('MOD_VOY_JOURNAL_TITLE'))}"><img src="${state.journal.iconUrl}" alt=""></button>`;
    // Under 768 the ship alone, its name in the tooltip and the aria label, so the head is one row on a phone (the UI/UX review).
    const manage = getLangString('MOD_VOY_PANEL_MANAGE');
    return `<button type="button" class="btn btn-sm btn-outline-info voyage-manage-link" title="${esc(manage)}" aria-label="${esc(manage)}"><i class="fa fa-ship mr-1" aria-hidden="true"></i><span class="voyage-manage-word">${esc(manage)}</span></button>${journal}`;
  };

  /** The trader's status for this render: 'here', 'stranded' or undefined. */
  const traderStatus = () => {
    if (!state.active()) return undefined;
    try { return state.trader?.status(); } catch (e) { log('trader status failed', e); return undefined; }
  };
  // Built like the other panel rows (text, then its button; the buttons agree, alignRowButtons), build .86.
  const strandedRow = (text, hint, cls, button = getLangString('MOD_VOY_PANEL_STRANDED_BUTTON'), icon = 'exclamation-triangle', note = hint) =>
    `<div class="voyage-here-ship voyage-here-stranded" title="${esc(hint)}"><span class="text-warning"><i class="fa fa-${icon} mr-1"></i>${esc(text)}</span>` +
    `<button type="button" class="btn btn-sm btn-warning voyage-row-btn ${cls}">${esc(button)}</button></div>` +
    // The reason in sight, not tooltip-only (.309, scan B-02); a stranded row adds the road's cost and what you have (B-28).
    (note === '' ? '' : `<div class="voyage-here-note text-muted">${esc(note)}</div>`);
  const strandedNote = () => {
    let out = getLangString('MOD_VOY_PANEL_STRANDED_HINT');
    try {
      const v = state.trader?.verdict?.();
      const cost = v?.road?.gp;
      if (Number.isFinite(cost)) out += ` ${templateLangString('MOD_VOY_PANEL_STRANDED_ROAD', { cost: shortNumber(Math.round(cost)), have: shortNumber(game.gp.amount) })}`;
    } catch (e) { log('stranded road failed', e); }
    return out;
  };
  /** The level this sea's fish start at when yours is under it, { level, abyssal }, else undefined (resource zones on). */
  const fishingLevelHere = () => {
    try {
      if (!state.zonesOn?.()) return undefined;
      if (state.zoneActionsHere('melvorD:Fishing').length > 0) return undefined;
      const first = state.zoneActionsHere('melvorD:Fishing', { later: true })[0];
      const need = first === undefined ? undefined : state.actionReach(first, game.fishing);
      return need?.ok === false ? need : undefined;
    } catch { return undefined; }
  };
  /** Adrift: Fishing is all that works, and from which level where yours is short. */
  const fishOnlyText = () => {
    const need = fishingLevelHere();
    if (need === undefined) return getLangString('MOD_VOY_ADRIFT_PANEL_ONLY');
    return templateLangString(need.abyssal ? 'MOD_VOY_ADRIFT_PANEL_ONLY_ABYSSAL' : 'MOD_VOY_ADRIFT_PANEL_ONLY_LEVEL', { level: `${need.level}` });
  };
  /**
   * Stranded rows, right under "You are here" (user feedback, build .60): out of GP with the road out unaffordable
   * (Adventure starts with every skill locked), and the stores short of any way to easier ground or a place to load.
   * Each is a row of its own with a button, even where trade works or is not gated (a small link was easy to miss).
   */
  const strandedLines = (status) => {
    // Adrift at sea (5b part two) first, in the same amber row; the trader's rows stay ashore. Under it, what still works.
    const adrift = state.adrift?.chip?.();
    if (adrift !== undefined) {
      return strandedRow(adrift.row, adrift.tip, 'voyage-adrift-link', getLangString('MOD_VOY_ADRIFT_PANEL_BUTTON'), 'water')
        + `<div class="voyage-here-ship text-muted"><span><i class="fa fa-fish mr-1"></i>${esc(fishOnlyText())}</span></div>`; // the level this sea's fish start at, when yours is under it (.309, scan B-48)
    }
    let out = status === 'stranded' ? strandedRow(getLangString('MOD_VOY_PANEL_STRANDED'), getLangString('MOD_VOY_PANEL_STRANDED_HINT'), 'voyage-trader-link', undefined, undefined, strandedNote()) : '';
    try {
      const api = state.stores;
      if (api?.enabled() && api.rescue() !== undefined) {
        out += strandedRow(getLangString('MOD_VOY_PANEL_HUNGRY'), getLangString('MOD_VOY_PANEL_HUNGRY_HINT'), 'voyage-rescue-link');
      }
    } catch (e) { log('provisions status failed', e); }
    return out;
  };

  /** At a port: the harbour board's button (cargo runs, phase 4) and what waits here. */
  const harbourLine = () => {
    try { return state.cargo?.panelLine() ?? ''; } catch (e) { log('harbour line failed', e); return ''; }
  };
  /** The planned voyage as a row: the strip's chip had it, the open panel did not (.309, scan B-30). */
  const planLine = () => {
    const plan = state.planner?.summary?.();
    if (plan === undefined) return homePlanLine();
    const hexes = plan.distance === undefined ? '?' : templateLangString(plan.distance === 1 ? 'MOD_VOY_HEXES_ONE' : 'MOD_VOY_HEXES_MANY', { count: `${plan.distance}` });
    return `<div class="voyage-here-place voyage-harbour-line"><span><span class="voyage-here-label">${esc(getLangString('MOD_VOY_PANEL_PLAN_LABEL'))}</span> ${esc(templateLangString('MOD_VOY_PANEL_PLAN_AWAY', { name: plan.name, hexes }))}</span>` +
      `<button type="button" class="btn btn-sm btn-outline-info voyage-row-btn voyage-mini-plan">${esc(getLangString('MOD_VOY_PANEL_PLAN_BUTTON'))}</button></div>`;
  };
  /** No voyage planned and a home away from here: the home and Plan home (save v29), where the plan would stand. */
  const homePlanLine = () => {
    const h = state.planner?.home?.();
    if (h === undefined || h.here) return '';
    const hexes = h.distance === undefined ? '?' : templateLangString(h.distance === 1 ? 'MOD_VOY_HEXES_ONE' : 'MOD_VOY_HEXES_MANY', { count: `${h.distance}` });
    // Plan home sits beside its line, as Show and Pay off do (build .587, the user).
    const name = String(h.name).replace(/\((-?\d+), (-?\d+)\)/g, '($1,\u00a0$2)');
    return `<div class="voyage-here-ship"><span><span class="voyage-here-label">${esc(getLangString('MOD_VOY_PANEL_HOME_LABEL'))}</span>${gap(getLangString('MOD_VOY_PANEL_HOME_LABEL'))}${esc(templateLangString('MOD_VOY_PANEL_PLAN_AWAY', { name, hexes }))}</span>` +
      `<button type="button" class="btn btn-sm btn-outline-info voyage-row-btn voyage-home-plan">${esc(getLangString('MOD_VOY_PLAN_HOME_BUTTON'))}</button></div>`;
  };
  /** On a place: it is home, or Make home (save v29). Nothing off a place or below the planner's level. */
  const homeLine = () => {
    const can = state.planner?.homeHere?.();
    if (can !== true && can !== 'home') return '';
    const label = `<span class="voyage-here-label">${esc(getLangString('MOD_VOY_PANEL_HOME_LABEL'))}</span>${gap(getLangString('MOD_VOY_PANEL_HOME_LABEL'))}`;
    if (can === 'home') return `<div class="voyage-here-ship"><span>${label}${esc(getLangString('MOD_VOY_PANEL_HOME_HERE'))}</span></div>`;
    // "Home:" labels the saved home only; the offer says the action, and Make home is green like Pay off and Stock up,
    // the buttons that act at once (the user, 7 Dec 2026: colour and text only, the row stays where it is).
    return `<div class="voyage-here-ship"><span>${esc(getLangString('MOD_VOY_PANEL_HOME_OFFER'))}</span>` +
      `<button type="button" class="btn btn-sm btn-success voyage-row-btn voyage-home-set">${esc(getLangString('MOD_VOY_PANEL_HOME_SET'))}</button></div>`;
  };
  /** Pilotage (4.36): "Pilotage: Vibrant Port waters 34", the next unlock in the tooltip; empty off the areas. */
  const pilotLine = (pos) => {
    const P = state.pilotage;
    const area = P?.areaAt?.(pos);
    if (area === undefined) return '';
    const a = P.all().find((x) => x.area === area);
    if (a === undefined) return '';
    // The area's name and the next unlock in the tooltip, so the line stays one line in the narrow panel (the user,
    // 15 Dec 2026: the name pushed the pill to a line of its own).
    const tipText = a.next === undefined ? a.name : `${a.name}\n${templateLangString('MOD_VOY_PANEL_PILOT_NEXT', { level: `${a.next}`, n: `${Math.max(0, P.hexesFor(a.next) - a.hexes)}` })}`;
    const tip = ` title="${esc(tipText)}"`;
    // A pill with the next level and a bar to it (the UI/UX scan, as the Voyage page's heads); the count in the tooltip.
    let bar = '';
    if (a.next !== undefined) {
      try {
        const lo = P.hexesFor(a.level) ?? 0; const hi = P.hexesFor(a.next);
        const pct = hi > lo ? Math.max(0, Math.min(100, ((a.hexes - lo) / (hi - lo)) * 100)) : 0;
        bar = `<span class="voyage-head-bar" aria-hidden="true"><i style="width: ${Math.round(pct)}%"></i></span>`;
      } catch {}
    }
    // The pill holds the level (in the language's own level form) and the next.
    const level = templateLangString('MOD_VOY_PANEL_PILOT', { area: '', level: `${a.level}` }).trim();
    const text = `${level}${a.next === undefined ? '' : ` →\u00a0${a.next}`}`;
    return `<div class="voyage-here-ship"><span class="voyage-pilot-line"><span class="voyage-here-label">${esc(getLangString('MOD_VOY_PANEL_PILOT_LABEL'))}</span>`
      + `<span class="voyage-head-pill voyage-pilot-pill"${tip}><span class="voyage-head-pill-text"${a.gold ? ' style="color:var(--voyage-gold)"' : ''}>${esc(text)}</span>${bar}</span></span></div>`;
  };
  /** Trade status on its own line under the terrain line; empty while trade is not gated. */
  const tradeLine = (status) => {
    if (!state.active()) return '';
    // A shortage or a festival at the market here (round 6), after the bank's link.
    let on = '';
    try { on = state.happenings?.hereWords?.() ?? ''; } catch {}
    // With the Trade rule off the row only comes for a shortage or festival here: selling is open everywhere,
    // but where it pays more is still news (.742).
    const gated = state.settings.trade();
    if (!gated && on === '') return '';
    // "Trade: OK" / "Trade: not here", laid out like the "Combat:" and "Works:" rows (label muted, same size as the value).
    const label = `<span class="voyage-here-label">${esc(getLangString('MOD_VOY_PANEL_TRADE_LABEL'))}</span> `;
    // "OK" opens the bank, where the selling is (build .267).
    // A row like Harbour and Pay off (the UI/UX review, 7 Dec 2026): the news as text, the bank as the row's button;
    // the link mid-sentence wrapped across two lines with the news after it.
    if (!gated || !state.tradeLocked?.()) {
      const text = on === '' ? `<span>${esc(getLangString('MOD_VOY_PANEL_TRADE_OPEN'))}</span>` : `<span class="text-success">${esc(on)}</span>`;
      return `<div class="voyage-here-ship voyage-trade-row"><span>${label}${text}</span>` +
        `<button type="button" class="btn btn-sm btn-outline-info voyage-row-btn voyage-bank-link" title="${esc(getLangString('MOD_VOY_PANEL_TRADE_OK_HINT'))}">${esc(getLangString('MOD_VOY_PANEL_TRADE_BANK'))}</button></div>`;
    }
    const trader = status === 'here' ? ` <span class="text-warning" title="${esc(getLangString('MOD_VOY_PANEL_TRADER_HERE_HINT'))}">· ${esc(getLangString('MOD_VOY_PANEL_TRADER_HERE'))}</span>` : '';
    // With a trader here the row says so, not "not here" beside "is here" (.308, scan B-36).
    // The tooltip sits on the value it explains, as Open bank's does, so its arrow points at "Not here", not at the
    // row's middle (.310, the user); "Not here" says where trade is in it, not on a line under the row.
    if (status === 'here') return `<div class="voyage-here-place">${label}<span class="text-warning" title="${esc(getLangString('MOD_VOY_PANEL_TRADER_HERE_HINT'))}">${esc(getLangString('MOD_VOY_PANEL_TRADE_TRADER'))}</span></div>`;
    return `<div class="voyage-here-place">${label}<span class="text-danger" title="${esc(getLangString('MOD_VOY_PANEL_NO_TRADE_HINT'))}">${esc(getLangString('MOD_VOY_PANEL_NO_TRADE'))}</span>${trader}</div>`;
  };

  /**
   * What you owe bands met on the road (encounters): the total, each band in its tooltip, and Pay off, which pays the
   * biggest debt first as far as your GP goes. It works wherever you can trade; elsewhere the button keeps why as its
   * tooltip only, as the cargo buttons do (aria-disabled, so the tooltip still shows).
   */
  const DEBT_WHY = { trade: 'MOD_VOY_ENC_DEBT_WHY_TRADE', gp: 'MOD_VOY_ENC_DEBT_WHY_GP', band: 'MOD_VOY_ENC_DEBT_WHY_BAND', none: 'MOD_VOY_ENC_DEBT_WHY_NONE' };
  /** The soonest raid of what you owe: { ms, text } ("Raid in 14m", "Raid due"), or undefined with none. */
  const soonestRaid = () => {
    const enc = state.encounters;
    if (!((enc?.debtTotal?.() ?? 0) > 0)) return undefined;
    const ms = enc.debts().map((d) => enc.raidIn?.(d.key)).filter((x) => x !== undefined).sort((a, b) => a - b)[0];
    if (ms === undefined) return undefined;
    return { ms, text: ms <= 0 ? getLangString('MOD_VOY_ENC_DEBT_RAID_DUE') : templateLangString('MOD_VOY_ENC_DEBT_RAID_IN', { time: state.clock?.duration?.(ms) ?? '' }) };
  };
  const debtLine = () => {
    const enc = state.encounters;
    const total = enc?.debtTotal?.() ?? 0;
    if (!(total > 0)) return '';
    // Each band's raid (build .715): "Raid in 3 days" (the 7 days, then a day between raids), "Raid due" at 0. The
    // soonest stands in the row, each band's in the tooltip.
    const raidText = (ms) => (ms === undefined ? '' : ms <= 0 ? getLangString('MOD_VOY_ENC_DEBT_RAID_DUE')
      : templateLangString('MOD_VOY_ENC_DEBT_RAID_IN', { time: state.clock?.duration?.(ms) ?? '' }));
    const rows = enc.debts().map((d) => ({ d, ms: enc.raidIn?.(d.key) }));
    const list = rows.map(({ d, ms }) => (ms === undefined
      ? templateLangString('MOD_VOY_ENC_DEBT_ROW', { who: d.name, gp: shortNumber(d.gp) })
      : templateLangString('MOD_VOY_ENC_DEBT_ROW_RAID', { who: d.name, gp: shortNumber(d.gp), raid: raidText(ms) }))).join('\n');
    const soon = rows.filter((x) => x.ms !== undefined).sort((a, b) => a.ms - b.ms)[0];
    const soonText = soon === undefined ? '' : raidText(soon.ms);
    // The time in it is the panel's own (an hourglass, never split); "Raid due" has none. The note moves as one piece:
    // German and Chinese split "Raid / in 23h" across lines.
    const soonHtml = soon === undefined ? '' : soon.ms <= 0 ? esc(soonText)
      : helpLayout.withTime('MOD_VOY_ENC_DEBT_RAID_IN', { time: state.clock?.duration?.(soon.ms) ?? '' });
    const raidSpan = soonText === '' ? '' : ` <span class="text-danger voyage-keep voyage-debt-raid"><i class="fa fa-skull-crossbones mr-1" aria-hidden="true"></i>${soonHtml}</span>`;
    const why = enc.payOffWhy();
    const btn = why === ''
      ? `<button type="button" class="btn btn-sm btn-success voyage-row-btn voyage-debt-pay">${esc(getLangString('MOD_VOY_ENC_DEBT_PAY'))}</button>`
      : `<button type="button" class="btn btn-sm btn-outline-secondary disabled voyage-row-btn voyage-debt-pay" aria-disabled="true" title="${esc(getLangString(DEBT_WHY[why] ?? 'MOD_VOY_ENC_DEBT_WHY_TRADE'))}">${esc(getLangString('MOD_VOY_ENC_DEBT_PAY'))}</button>`;
    return `<div class="voyage-here-ship voyage-debt-row"><span><span class="voyage-here-label">${esc(getLangString('MOD_VOY_ENC_DEBT_LABEL'))}</span> ` +
      `<span class="text-warning" title="${esc(list)}"><i class="fa fa-file-invoice-dollar mr-1" aria-hidden="true"></i>${esc(templateLangString('MOD_VOY_ENC_GP', { gp: shortNumber(total) }))}</span>${raidSpan}</span>${btn}</div>`;
  };

  /**
   * "Folks here: Tobin (Junior, Mining), Mira (Middle, Idle)": Worker Folks standing on this hex (phase 6b), and "With
   * you: …", the crew (6c). Up to two names stand in the line; from three on it says how many, the names in its tooltip
   * (a galleon's twelve took ten rows of the panel), and the crew's line has a button to the Crew block.
   */
  const INLINE_FOLKS = 2;
  const folkList = (label, folks, about, button = '') => {
    const named = (f) => templateLangString('MOD_VOY_PAREN', { name: f.name, detail: about(f) });
    // Brackets and the list mark as the language writes them: "（…）" and "、" with no space in Chinese and Japanese.
    const wide = templateLangString('MOD_VOY_PAREN', { name: '', detail: '' }).startsWith('（');
    const comma = getLangString('MOD_VOY_GATE_LIST_SEP').trim();
    const body = folks.length <= INLINE_FOLKS
      // The comma inside the name's unbreakable span, so a wrap never starts a line with it (the user, 29 Oct 2026).
      ? folks.map((f, i) => `<span class="voyage-keep">${esc(f.name)}${wide ? '' : ' '}<small class="text-muted">${wide ? '（' : '('}${esc(about(f))}${wide ? '）' : ')'}</small>${i < folks.length - 1 ? comma : ''}</span>`).join(wide ? '' : ' ')
      : `<span class="voyage-folks-count" title="${esc(folks.map(named).join('\n'))}">${esc(templateLangString('MOD_VOY_PANEL_FOLKS_COUNT', { count: `${folks.length}` }))}</span>`;
    // With its Crew button it is a row like Stores and Show: the button goes full width when the panel stacks its row
    // buttons (the user, 29 Oct 2026), and until then the names wrap beside it.
    const row = button === '' ? 'voyage-here-place' : 'voyage-here-ship voyage-folks-row';
    return `<div class="${row} voyage-here-folks"><span><span class="voyage-here-label">${esc(getLangString(label))}</span> ${body}</span>${button}</div>`;
  };
  /**
   * The same hex on the same map: a Folk's place or a tent with no map is on the world map, so on the Abyss a world hex
   * with the same numbers is never "here".
   */
  const onHex = (a, b) => a != null && b != null && a.q === b.q && a.r === b.r && state.mOf?.(a) === state.mOf?.(b);
  /** The Folks standing on this hex (6b): with the place's lines. */
  const folksLine = (pos) => {
    if (!state.active() || !state.folksGuarded) return '';
    const folks = (state.folksApi?.()?.folks() ?? []).filter((f) => f.travel !== 'with' && f.place !== null && onHex(f.place, pos));
    if (folks.length === 0) return '';
    // Every Folk here already in the haul's rows (in the wild, each works from its room within reach): the row would
    // only repeat them, and their rank and work are in those rows' tooltips (the user, 6 Nov 2026). At a bank place,
    // or with one working from the bank, the row stays.
    const listed = new Set(state.haul?.listed?.() ?? []);
    if (folks.every((f) => listed.has(f.id))) return '';
    return folkList('MOD_VOY_PANEL_FOLKS_LABEL', folks, (f) => templateLangString('MOD_VOY_PANEL_FOLK_WHAT', { tier: state.rankName(f.tier), what: state.folkDoing(f) }));
  };
  /** The Folks with you (6c): in the vessel group, under the stores they eat from. */
  const crewLine = () => {
    if (!state.active() || !state.folksGuarded) return '';
    const crew = (state.folksApi?.()?.folks() ?? []).filter((f) => f.travel === 'with');
    if (crew.length === 0) return '';
    const crewBtn = `<button type="button" class="btn btn-sm btn-outline-info voyage-row-btn voyage-crew-link">${esc(getLangString('MOD_VOY_PANEL_CREW_BUTTON'))}</button>`;
    return folkList('MOD_VOY_PANEL_CREW_LABEL', crew, (f) => state.rankName(f.tier), crewBtn);
  };
  /** "Combat: Golbin Village, …" or "Combat: Not here": the areas combat works in from this hex (empty while combat is not gated). */
  const fightLine = () => {
    if (!state.active() || !state.settings.combat()) return '';
    const areas = state.combatHere?.() ?? [];
    const names = areas.length > 0
      ? `<span class="voyage-fight-links" title="${esc(getLangString('MOD_VOY_PANEL_COMBAT_HINT'))}">${areas.map((a) => `<button type="button" class="btn btn-sm btn-outline-info voyage-fight-link" data-area="${esc(a.id)}">${esc(a.name)}</button>`).join('')}</span>`
      : `<span class="voyage-here-label" title="${esc(getLangString('MOD_VOY_PANEL_COMBAT_NONE_HINT'))}">${esc(getLangString('MOD_VOY_PANEL_COMBAT_NONE'))}</span>`; // grey: a usual state, not trouble (the UI/UX scan)
    // The tooltip on the value, not the row: its arrow points at what it explains (.310, the user).
    return `<div class="voyage-here-place"><span class="voyage-here-label">${esc(getLangString('MOD_VOY_PANEL_COMBAT_LABEL'))}</span> ${names}</div>`;
  };

  /**
   * A "Combat:" name opens the Combat page with the area's category open (Combat Areas, Slayer Areas, …) and the
   * area opened (its monster list shown, CombatAreaMenuElement.toggleOptions: what clicking the area does) and
   * scrolled into view: CombatAreaMenuManager.openCategory, as the game itself does for events. Switches realm first
   * when the area is in another one. Picking the monster stays with the player.
   */
  const openArea = (id) => {
    const area = game.combatAreas.getObjectByID(id);
    if (area === undefined) return;
    if (area.realm !== undefined && game.currentRealm !== area.realm && area.realm.isUnlocked) game.selectRealm(area.realm);
    const page = game.pages.getObjectByID('melvorD:Combat');
    state.openPage(page);
    let category;
    game.combatAreaCategories.forEach((c) => { if (category === undefined && c.areas.includes(area)) category = c; });
    if (category === undefined || typeof combatAreaMenus === 'undefined') return;
    combatAreaMenus.openCategory(category);
    setTimeout(() => {
      try {
        const el = combatAreaMenus.all.get(category)?.menuElems?.get(area);
        if (el === undefined) return;
        if (!el.isOpen) el.toggleOptions(area);
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } catch {}
    }, 50);
  };

  /**
   * Where your vessels are (phase 3b): aboard, or moored with a link that centres the map on it. With the big ship
   * (build .150) one line each; the small boat riding aboard the big ship has none of its own.
   */
  const shipLine = () => {
    const sh = state.ship;
    if (sh?.boat() == null || !sh.enabled()) return '';
    const kinds = sh.big?.() != null ? ['ship', 'boat'] : ['boat'];
    return kinds.map((kind) => {
      const v = sh.vessel(kind);
      if (v == null || (kind === 'boat' && v.aboard === true)) return '';
      const name = sh.hullName?.(v) ?? getLangString('MOD_VOY_SHIP_BOAT');
      // Hull condition (3d), only once it is worn: amber below 50%, red when worn through.
      const c = sh.cond?.(kind) ?? 100;
      const wide = templateLangString('MOD_VOY_PAREN', { name: '', detail: '' }).startsWith('（');
      const hull = c >= 100 ? '' : `${wide ? '' : ' '}<span class="voyage-keep ${c <= 0 ? 'text-danger' : c < 50 ? 'text-warning' : 'text-muted'}">${wide ? '（' : '('}${esc(templateLangString('MOD_VOY_PANEL_HULL', { cond: `${c}` }))}${wide ? '）' : ')'}</span>`;
      // A fitting ready: an icon after the name (round 7); the ship's line speaks for the boat on its deck too.
      const fit = state.fitUi?.fitBadge?.(kind === 'ship' && sh.vessel('boat')?.aboard === true ? ['ship', 'boat'] : [kind]) ?? '';
      if (sh.inVessel() === kind) return `<div class="voyage-here-ship text-info"><span><i class="fa fa-ship mr-1"></i>${esc(templateLangString('MOD_VOY_PANEL_ABOARD', { hull: name }))}${hull}${fit}</span></div>`;
      return `<div class="voyage-here-ship voyage-ship-moored"><span><i class="fa fa-anchor mr-1"></i>${esc(templateLangString('MOD_VOY_PANEL_MOORED', { hull: name, where: sh.whereIs(v, true) }))}${hull}${fit}</span>` +
        `<button type="button" class="btn btn-sm btn-outline-info voyage-row-btn voyage-find-ship" data-kind="${kind}">${esc(getLangString('MOD_VOY_PANEL_SHOW_SHIP'))}</button></div>`;
    }).join('');
  };

  /**
   * A hull upgrade ready to build where you stand (build .183, the user: the map gave no sign of it): at a port, with
   * the hull at the quay, the level and every material. One line per vessel; the button opens the Voyage page at the
   * upgrade, where the build itself is.
   */
  const shipyardLine = () => {
    const sh = state.ship;
    if (sh?.boat() == null || !sh.enabled()) return '';
    return ['boat', 'ship'].map((kind) => {
      const info = sh.upgradeInfo?.(kind);
      if (info === undefined || info.blocker !== undefined) return '';
      const hull = sh.hullName({ hull: info.id });
      return `<div class="voyage-here-ship"><span><i class="fa fa-hammer mr-1"></i>${esc(templateLangString('MOD_VOY_PANEL_SHIPYARD_READY', { hull }))}</span>` +
        `<button type="button" class="btn btn-sm btn-outline-info voyage-row-btn voyage-shipyard-link" data-kind="${kind}">${esc(getLangString('MOD_VOY_PANEL_SHIPYARD_BUTTON'))}</button></div>`;
    }).join('');
  };

  /**
   * The Crossroads Sign on this hex (build .162): "Plant here" on a place with buffs while it is
   * carried, "Pick up" where it stands. Nothing anywhere else.
   */
  const signLine = () => {
    const L = state.land;
    if (L === undefined) return '';
    const act = L.signAction();
    if (act !== 'place' && act !== 'pickup') return '';
    const text = getLangString(act === 'place' ? 'MOD_VOY_PANEL_SIGN_CAN_PLACE' : 'MOD_VOY_PANEL_SIGN_HERE');
    const btn = act === 'place'
      ? `<button type="button" class="btn btn-sm btn-success voyage-row-btn voyage-sign-place">${esc(getLangString('MOD_VOY_PAGE_SIGN_PLACE'))}</button>`
      : `<button type="button" class="btn btn-sm btn-outline-info voyage-row-btn voyage-sign-pickup">${esc(getLangString('MOD_VOY_PAGE_SIGN_PICKUP'))}</button>`;
    return `<div class="voyage-here-ship"><span><span class="voyage-here-label">${esc(getLangString('MOD_VOY_PANEL_SIGN_LABEL'))}</span> ${esc(text)}</span>${btn}</div>`;
  };

  /** What the stores hold (phase 3c), and the loading rates when this is a place to load; the button opens the page. */
  const storesLine = () => {
    const api = state.stores;
    const have = api?.stores();
    if (have === undefined || !api.enabled()) return '';
    const rates = api.loadingHere();
    // Local supply (4.4a): the places in reach say what is left only when it is less than your room; sold out of
    // both, Stock up is greyed with the reason as its tooltip.
    const sup = rates === undefined ? undefined : api.supplyHere?.();
    const at = (ms) => { try { return state.clock.duration(Math.max(60000, ms)); } catch { return ''; } };
    const sold = sup !== undefined && sup.food < storesModel.RATION_HP && sup.fuel < 1 && (sup.room.food > 0 || sup.room.fuel > 0);
    const soon = sup === undefined ? Infinity : Math.min(sup.back.food, sup.back.fuel);
    const load = rates === undefined ? ''
      : sold ? `<button type="button" class="btn btn-sm btn-outline-secondary disabled voyage-row-btn voyage-load-link" aria-disabled="true" title="${esc(templateLangString('MOD_VOY_PANEL_SUPPLY_SOLD_OUT', { time: at(soon) }))}">${esc(getLangString('MOD_VOY_PANEL_STORES_LOAD'))}</button>`
      : `<button type="button" class="btn btn-sm btn-outline-info voyage-row-btn voyage-manage-link voyage-load-link" title="${esc(templateLangString('MOD_VOY_PANEL_STORES_LOAD_HINT', { food: `${Math.round(rates.food * 100)}`, fuel: `${Math.round(rates.fuel * 100)}` }))}">${esc(getLangString('MOD_VOY_PANEL_STORES_LOAD'))}</button>`;
    const short = sup !== undefined && (sup.short.food || sup.short.fuel)
      ? `<div class="voyage-here-supply small text-warning">${esc(templateLangString('MOD_VOY_PANEL_SUPPLY_SHORT', { food: api.hp(sup.food), fuel: api.fuelText(storesModel.roundFuel(sup.fuel)), time: at(sup.full) }))}</div>` : '';
    // Amber when either runs low, red when either is empty (the same LOW the Voyage page uses).
    const low = have.food <= 0 || have.fuel <= 0 ? ' text-danger' : have.food < storesModel.LOW.food || have.fuel < storesModel.LOW.fuel ? ' text-warning' : '';
    return `<div class="voyage-here-ship"><span><span class="voyage-here-label">${esc(getLangString('MOD_VOY_PANEL_STORES_LABEL'))}</span> <span class="${low}">${api.icons(have.food, have.fuel)}</span>${short}</span>${load}</div>`;
  };

  // The wind's "turns in" moves on between redraws; a turn redraws the panel (phase 5c-2).
  let windSeen;
  let stormSeen;
  let skySeen;
  setInterval(() => {
    try {
      const w = state.weather?.wind?.();
      const side = w === undefined ? -1 : w.from;
      if (windSeen !== undefined && side !== windSeen) { windSeen = side; render(); return; }
      windSeen = side;
      // The storms move each half-hour (phase 5c-3): the panel's storm line and chip follow.
      const sk = state.weather?.stormKey?.() ?? '';
      if (stormSeen !== undefined && sk !== stormSeen) { stormSeen = sk; render(); return; }
      stormSeen = sk;
      // The Abyss's sky turns with the wind's turns: its line and chip follow.
      const sky = state.weather?.sky?.()?.sky ?? '';
      if (skySeen !== undefined && sky !== skySeen) { skySeen = sky; render(); return; }
      skySeen = sky;
      if (w === undefined) return;
      const left = windLeft(w);
      document.querySelectorAll('[data-voyage-wind="left"]').forEach((x) => { if (x.dataset.left !== left) { x.dataset.left = left; x.innerHTML = windLeftHtml(w); } });
    } catch {}
  }, 15000);

  /** Under way (phase 5a): where to and the time left, as of the hex entered last. */
  const wayFill = (way) => `<span class="voyage-way-fill" data-voyage-way="fill" style="width:${(way.frac * 100).toFixed(1)}%" aria-hidden="true"></span>`;
  // The bars and times move twice a second while under way, between the panel's own redraws.
  setInterval(() => {
    try {
      // Within the panel only (build .401): every element with these marks is the panel's, and the page's whole tree
      // is thousands of nodes to search twice a second.
      const root = document.getElementById(PANEL_ID);
      if (root === null) return;
      const fills = root.querySelectorAll('[data-voyage-way="fill"]');
      if (fills.length === 0) return;
      const way = state.clock?.chip?.();
      if (way === undefined) return;
      const w = `${(way.frac * 100).toFixed(1)}%`;
      fills.forEach((f) => { if (f.style.width !== w) f.style.width = w; });
      const left = templateLangString('MOD_VOY_PANEL_UNDERWAY_LEFT', { left: way.text });
      root.querySelectorAll('[data-voyage-way="left"]').forEach((x) => { if (x.textContent !== left) x.textContent = left; });
      root.querySelectorAll('[data-voyage-way="chip"]').forEach((x) => { if (x.textContent !== way.text) x.textContent = way.text; });
    } catch {}
  }, 500);
  const underwayLine = () => {
    const way = state.clock?.chip?.();
    if (way === undefined) return '';
    // Where to in blue, the time left in the plain text colour on the right, as the stores line's values (the user,
    // build .246: "show in diff color").
    const to = templateLangString(way.tow ? 'MOD_VOY_PANEL_TOW_TO' : 'MOD_VOY_PANEL_UNDERWAY_TO', { name: way.name ?? '' });
    // A travel bar (the user, 19 Oct 2026: "a horizontal fill bar with running overlay"): the line fills as the voyage
    // goes; wayFill moves it between redraws.
    return `<div class="voyage-here-ship voyage-way" title="${esc(way.tip)}">${wayFill(way)}<span class="text-info"><i class="fa fa-${way.tow ? 'anchor' : 'route'} mr-1"></i>${esc(to)}</span>`
      + `<span class="voyage-here-left" data-voyage-way="left">${esc(templateLangString('MOD_VOY_PANEL_UNDERWAY_LEFT', { left: way.text }))}</span></div>`;
  };

  /** The ship and stores lines in one band with its own background (user feedback, build .58). */
  // Night first (the user, build .228), then the boat, then the voyage under way (the user, build .233).
  //
  // The vessel group (the user, 20 Oct 2026: "boat info collapsible (3 rows)"): your vessel, a voyage under way, a
  // hull ready at the shipyard, the stores and the Folks with you, in one band that folds to its first row. Folded,
  // stores running low or out still show: a warning never hides. The hour moved up to the panel's head.
  const VESSEL_KEY = 'voyage-vessel-open';
  let vesselOpen = (() => { try { return localStorage.getItem(VESSEL_KEY) !== '0'; } catch { return true; } })();
  const storesLow = () => {
    try {
      const api = state.stores;
      const have = api?.enabled() ? api.stores() : undefined;
      return have !== undefined && (have.food < storesModel.LOW.food || have.fuel < storesModel.LOW.fuel);
    } catch { return false; }
  };
  const vesselGroup = () => {
    const stores = storesLine();
    const rows = [shipLine(), underwayLine(), shipyardLine(), stores, crewLine()].filter((r) => r !== '');
    if (rows.length === 0) return '';
    const [first, ...rest] = rows;
    const shown = vesselOpen ? rest : rest.filter((r) => r === stores && storesLow());
    const label = getLangString(vesselOpen ? 'MOD_VOY_PANEL_VESSEL_FOLD' : 'MOD_VOY_PANEL_VESSEL_UNFOLD');
    const toggle = rows.length < 2 ? ''
      : `<button type="button" class="voyage-legend-toggle voyage-vessel-toggle" aria-expanded="${vesselOpen}" title="${esc(label)}" aria-label="${esc(label)}"><i class="fa fa-caret-${vesselOpen ? 'down' : 'right'} mr-1"></i></button>`;
    return `<div class="voyage-vessel-group"><div class="voyage-vessel-head">${toggle}${first}</div>${shown.join('')}</div>`;
  };
  // What the place offers: trade, the harbour, combat, the Folks on this hex, the sign and the outposts (6e). A block
  // that folds like the weather's, no band (build .367, the user: "remove grayish BG from block and make it
  // collapsible"); folded, a line of what there is.
  /** The folded This place's summary, as HTML: a raid first, in red (it costs GP and has a timer), then the rest. */
  const placeSum = (pos) => {
    const raid = soonestRaid();
    const rest = placeSumText(pos);
    return (raid === undefined ? '' : `<span class="text-danger voyage-keep"><i class="fa fa-skull-crossbones mr-1" aria-hidden="true"></i>${esc(raid.text)}</span>${rest === '' ? '' : ' ·\u00a0'}`)
      + `<span class="text-muted">${esc(rest)}</span>`;
  };
  const placeSumText = (pos) => {
    const parts = [];
    const add = (key, on) => { try { if (on() === true) parts.push(getLangString(key)); } catch (e) { log('place summary failed', e); } };
    // What waits for you here comes first: a run to hand over, the story's step, loot or a dig on this hex, a blockade.
    add('MOD_VOY_PANEL_PLACE_SUM_CARGO', () => (state.cargo?.pill?.()?.due ?? 0) > 0);
    add('MOD_VOY_PANEL_PLACE_SUM_STORY', () => (state.story?.panelHtml?.() ?? '') !== '');
    add('MOD_VOY_PANEL_PLACE_SUM_MAP', () => state.treasure?.busyHere?.() === true);
    add('MOD_VOY_PANEL_PLACE_SUM_BLOCKADE', () => (state.happenings?.panelHtml?.() ?? '') !== '');
    if (state.active() && state.settings.trade() && !state.tradeLocked?.()) parts.push(getLangString('MOD_VOY_PANEL_PLACE_SUM_TRADE'));
    if (state.active() && state.settings.combat() && (state.combatHere?.() ?? []).length > 0) parts.push(getLangString('MOD_VOY_PANEL_PLACE_SUM_COMBAT'));
    const n = state.active() && state.folksGuarded
      ? (state.folksApi?.()?.folks() ?? []).filter((f) => f.travel !== 'with' && f.place !== null && onHex(f.place, pos)).length : 0;
    if (n > 0) parts.push(n === 1 ? getLangString('MOD_VOY_PANEL_PLACE_SUM_FOLK') : templateLangString('MOD_VOY_PANEL_PLACE_SUM_FOLKS', { count: `${n}` }));
    if ((state.cairns?.near?.() ?? []).length > 0) parts.push(getLangString('MOD_VOY_PANEL_PLACE_SUM_CAIRN'));
    if ((state.outposts?.list?.() ?? []).some((o) => onHex(o, pos))) parts.push(getLangString('MOD_VOY_PANEL_PLACE_SUM_OUTPOST'));
    if (state.planner?.homeHere?.() === 'home') parts.push(getLangString('MOD_VOY_PANEL_PLACE_SUM_HOME'));
    return parts.join(' ·\u00a0');
  };
  const placeBox = (status, pos) => {
    let blockade = '';
    try { blockade = state.happenings?.panelHtml?.() ?? ''; } catch {}
    const inner = (state.abyss?.panelHtml?.() ?? '') + tradeLine(status) + debtLine() + harbourLine() + fightLine() + blockade + folksLine(pos) + (state.cairns?.panelHtml?.() ?? '') + (state.treasure?.panelHtml?.() ?? '') + (state.story?.panelHtml?.() ?? '') + (state.haul?.panelHtml?.() ?? '') + signLine() + homeLine() + pilotLine(pos) + (state.outposts?.panelHtml?.() ?? '');
    if (inner === '') return '';
    const toggle = `<button type="button" class="voyage-legend-toggle voyage-place-toggle" aria-expanded="${placeOpen}">` +
      `<i class="fa fa-caret-${placeOpen ? 'down' : 'right'} mr-1"></i>${esc(getLangString('MOD_VOY_PANEL_PLACE_TITLE'))}</button>`;
    if (!placeOpen) return `<div class="voyage-wx voyage-place"><div class="voyage-wx-head">${toggle}<span>${placeSum(pos)}</span></div></div>`;
    return `<div class="voyage-wx voyage-place"><div class="voyage-wx-head">${toggle}</div>${inner}</div>`;
  };
  /** The hour for the panel's head (3e): { text, night, hint }, or undefined while provisions don't apply. */
  const headTime = () => {
    const api = state.stores;
    const tod = api?.enabled() ? api.timeOfDay?.() : undefined;
    if (tod === undefined) return undefined;
    const hint = templateLangString('MOD_VOY_PANEL_NIGHT_HINT', { land: `${storesModel.LIGHT.land}`, sea: `${storesModel.LIGHT.sea}`, bonus: `${Math.round(model.STAR_XP * 100)}` });
    const text = tod.season ? getLangString('MOD_VOY_PANEL_NIGHT_SEASON') : templateLangString(tod.night ? 'MOD_VOY_PANEL_NIGHT' : 'MOD_VOY_PANEL_DAY', { time: tod.until });
    return { text, night: tod.night === true, hint };
  };

  /**
   * The weather (phase 5c-1): a block of its own that folds (the user's comment on the canvas). Open: the season's icon,
   * the degrees here, the season and what its band does, then a vessel frozen in and when the season turns. Folded:
   * the icon and the degrees beside the toggle.
   */
  const seasonImg = (s) => (s.media ? `<img class="voyage-wx-icon" src="${esc(s.media)}" alt="">` : '');
  /** The wind's arrow (phase 5c-2): pointing where it blows, so the NW wind's arrow points SE. */
  const windArrow = (w) => `<i class="fa fa-long-arrow-alt-up voyage-wind-arrow" style="transform:rotate(${w.toward * 60}deg)" aria-hidden="true"></i>`;
  const windLeft = (w) => templateLangString('MOD_VOY_WX_WIND_TURNS', { time: state.clock?.duration?.(w.msLeft) ?? '' });
  const windLeftHtml = (w) => helpLayout.withTime('MOD_VOY_WX_WIND_TURNS', { time: state.clock?.duration?.(w.msLeft) ?? '' });
  const windTip = (w) => `${templateLangString('MOD_VOY_WX_WIND_FROM', { side: w.word })}, ${windLeft(w)}.`;
  /** The wind's line in the open block: its arrow, where it comes from, when it turns. */
  const windRow = (w) => (w === undefined ? '' : `<div class="voyage-wx-row" title="${esc(templateLangString('MOD_VOY_WX_WIND_HINT_SHORT', hintVars()))}"><span class="voyage-wx-icon voyage-wind-box">${windArrow(w)}</span>`
    + `<span>${esc(templateLangString('MOD_VOY_WX_WIND_FROM', { side: w.short }))} ·\u00a0<span class="text-muted" data-voyage-wind="left" data-left="${esc(windLeft(w))}">${windLeftHtml(w)}</span></span></div>`);
  /**
   * The storm nearest to you within 3 hexes (phase 5c-3), or undefined: { dist, sideWord, driftWord } from weather.mjs
   * stormsNear. Its words: "In a storm" on a stormy hex, else "A storm 2 hexes to the north-east, drifting south-east".
   */
  const stormNear = () => {
    // The storms of the map you stand on: the world map's, or the Abyss's void squalls (weather.mjs asks the map shown).
    try { const p = game.cartography?.activeMap?.playerPosition; return p === undefined ? undefined : state.weather?.stormsNear?.(p.q, p.r, 3)?.[0]; } catch { return undefined; }
  };
  /** On the Abyss the storms are void squalls: their own words. */
  const sq = () => state.onAbyss?.() === true;
  const hintVars = () => { try { return state.weather?.hintVars?.() ?? {}; } catch { return {}; } };
  const stormHint = () => templateLangString(sq() ? 'MOD_VOY_SQUALL_HINT' : 'MOD_VOY_STORM_HINT', hintVars());
  const stormWords = (n) => (n.dist === 0 ? getLangString(sq() ? 'MOD_VOY_SQUALL_HERE' : 'MOD_VOY_STORM_HERE')
    : templateLangString(sq() ? 'MOD_VOY_SQUALL_NEAR' : 'MOD_VOY_STORM_NEAR', { hexes: templateLangString(n.dist === 1 ? 'MOD_VOY_HEXES_ONE' : 'MOD_VOY_HEXES_MANY', { count: `${n.dist}` }), side: n.sideWord, drift: n.driftWord }));
  const stormRow = (n) => (n === undefined ? '' : `<div class="voyage-wx-row voyage-storm-row" title="${esc(stormHint())}"><span class="voyage-wx-icon voyage-wind-box"><i class="fa fa-bolt" aria-hidden="true"></i></span><span>${esc(stormWords(n))}</span></div>`);
  /** The Abyss's sky as the season's icon stands (a Font Awesome icon: the Abyss has no season art). */
  const skyIcon = (k, cls = 'voyage-wx-icon voyage-wind-box') => `<span class="${cls}"><i class="fa ${esc(k.icon)}" aria-hidden="true"></i></span>`;
  /**
   * On the Abyss (no seasons, no degrees): the sky now and what it does on land, when it changes, then the wind (none in
   * still air) and a void squall near, as the world's block. Folded: the sky's icon, the wind and a bolt.
   */
  const skyBlock = (rec, k) => {
    const w = state.weather;
    const d = rec === undefined ? undefined : w?.describe?.(rec);
    const toggle = `<button type="button" class="voyage-legend-toggle voyage-weather-toggle" aria-expanded="${weatherOpen}">` +
      `<i class="fa fa-caret-${weatherOpen ? 'down' : 'right'} mr-1"></i>${esc(getLangString('MOD_VOY_WX_PANEL_TITLE'))}</button>`;
    const wind = w.wind?.();
    const storm = stormNear();
    const fx = d === undefined || d.sea ? '' : d.fx;
    if (!weatherOpen) {
      const tip = `${k.name}${d === undefined || d.sea || d.effect === '' ? '' : ` ·\u00a0${d.effect}`}${wind === undefined ? '' : `\n${windTip(wind)}`}${storm === undefined ? '' : `\n${stormWords(storm)}.`}`;
      const sum = `${skyIcon(k)}${wind === undefined ? '' : `<span class="voyage-wind-sum">${windArrow(wind)}${esc(wind.short)}</span>`}${storm === undefined ? '' : '<i class="fa fa-bolt voyage-storm-sum" aria-hidden="true"></i>'}`;
      return `<div class="voyage-wx"><div class="voyage-wx-head">${toggle}<span class="voyage-wx-sum" title="${esc(tip)}">${sum}</span></div></div>`;
    }
    const next = w.skyNextHtml?.(k) ?? '';
    return `<div class="voyage-wx"><div class="voyage-wx-head">${toggle}</div>` +
      `<div class="voyage-wx-row" title="${esc(k.hint)}">${skyIcon(k)}<span><b>${esc(k.name)}</b>${fx === '' ? '' : ` ·\u00a0<span class="text-muted">${fx}</span>`}</span></div>` +
      (next === '' || k.next === undefined ? '' : `<div class="voyage-wx-line voyage-wx-next text-muted">${skyIcon(k.next)}<span>${next}</span></div>`) +
      windRow(wind) + stormRow(storm) + '</div>';
  };
  const weatherBlock = (rec) => {
    const w = state.weather;
    const k = w?.sky?.();
    if (k !== undefined) return skyBlock(rec, k);
    const s = w?.season?.();
    const d = rec === undefined ? undefined : w?.describe?.(rec);
    if (s === undefined || d === undefined) return '';
    const toggle = `<button type="button" class="voyage-legend-toggle voyage-weather-toggle" aria-expanded="${weatherOpen}">` +
      `<i class="fa fa-caret-${weatherOpen ? 'down' : 'right'} mr-1"></i>${esc(getLangString('MOD_VOY_WX_PANEL_TITLE'))}</button>`;
    const deg = `<b class="${d.tone}">${esc(d.deg)}</b>`;
    const wind = w.wind?.();
    const storm = stormNear();
    if (!weatherOpen) {
      const tip = `${d.effect === '' ? s.name : `${s.name} ·\u00a0${d.effect}`}${wind === undefined ? '' : `\n${windTip(wind)}`}${storm === undefined ? '' : `\n${stormWords(storm)}.`}`;
      const sum = `${seasonImg(s)}${deg}${wind === undefined ? '' : `<span class="voyage-wind-sum">${windArrow(wind)}${esc(wind.short)}</span>`}${storm === undefined ? '' : '<i class="fa fa-bolt voyage-storm-sum" aria-hidden="true"></i>'}`;
      return `<div class="voyage-wx"><div class="voyage-wx-head">${toggle}<span class="voyage-wx-sum" title="${esc(tip)}">${sum}</span></div></div>`;
    }
    const next = w.nextHtml?.(s) ?? esc(w.nextWords(s));
    const frozen = (w.frozenVessels?.() ?? []).map(({ v }) => `<div class="voyage-wx-line text-info"><i class="fa fa-snowflake mr-1" aria-hidden="true"></i>${esc(templateLangString('MOD_VOY_WX_PANEL_FROZEN', { hull: state.ship?.hullName?.(v) ?? '' }))}</div>`).join('');
    return `<div class="voyage-wx"><div class="voyage-wx-head">${toggle}</div>` +
      `<div class="voyage-wx-row" title="${esc(getLangString('MOD_VOY_WX_PANEL_HINT'))}">${seasonImg(s)}<span>${deg} ${esc(s.name)}${d.effect === '' ? '' : ` ·\u00a0<span class="${d.tone || 'text-muted'}">${esc(d.head)}${d.head !== '' && d.fx !== '' ? ': ' : ''}${d.fx}</span>`}</span></div>` +
      frozen +
      // The coming season's icon before its line, as the season's own line and the wind's have theirs (the user, 19 Oct 2026).
      (next === '' ? '' : `<div class="voyage-wx-line voyage-wx-next text-muted">${s.noTown ? '' : seasonImg(s.next)}<span>${next}</span></div>`) +
      // The wind last, under the season's lines (the user, build .292: "move wind to the bottom"); a storm near under it.
      windRow(wind) + stormRow(storm) + '</div>';
  };
  /** The strip's weather chip: the season's icon and the degrees, no name (the user's comment); the rest in its tooltip. */
  const weatherChip = (rec) => {
    const w = state.weather;
    // On the Abyss: the sky's icon and the wind, the sky's name and what it does in the tooltip.
    const k = w?.sky?.();
    if (k !== undefined) {
      const d = rec === undefined ? undefined : w.describe?.(rec);
      const wind = w.wind?.();
      const windBit = wind === undefined ? '' : `<span class="voyage-wind-sum">${windArrow(wind)}${esc(wind.short)}</span>`;
      const next = w.skyNextWords?.(k) ?? '';
      const effect = d === undefined || d.sea || d.effect === '' ? '' : ` ·\u00a0${d.effect}`;
      return chip(`<i class="fa ${esc(k.icon)}${wind === undefined ? '' : ' mr-1'}" aria-hidden="true"></i>${windBit}`, `${k.name}${effect}.\n${k.hint}${wind === undefined ? '' : `\n${windTip(wind)}`}${next === '' ? '' : `\n${next}`}`, 'voyage-chip-plain', 'voyage-chip-tip');
    }
    const s = w?.season?.();
    const d = rec === undefined ? undefined : w?.describe?.(rec);
    if (s === undefined || d === undefined) return undefined;
    const next = w.nextWords(s);
    const img = s.media ? `<img class="voyage-chip-img mr-1" src="${esc(s.media)}" alt="">` : '';
    // The wind rides in the same chip (phase 5c-2): its arrow and side, so the strip keeps its chip count.
    const wind = w.wind?.();
    const windBit = wind === undefined ? '' : `<span class="voyage-wind-sum">${windArrow(wind)}${esc(wind.short)}</span>`;
    // A button like the other chips: a tap reads the weather in a popup (.308, scan B-11).
    return chip(`${img}<span class="${d.tone}">${esc(d.deg)}</span>${windBit}`, `${s.name} ·\u00a0${d.deg}${d.effect === '' ? '' : ` ·\u00a0${d.effect}`}${getLangString('MOD_VOY_FULL_STOP')}${wind === undefined ? '' : `\n${windTip(wind)}`}${next === '' ? '' : `\n${next}`}`, 'voyage-chip-plain', 'voyage-chip-tip');
  };

  /**
   * The mini panel: the folded panel as one short strip, as wide as its content. The terrain, then
   * chips chosen by the situation, in priority order, at most MINI_CHIPS of them besides a stranded warning.
   */
  const MINI_CHIPS = 6; // 5 until phase 5c-1 added the weather chip
  const chip = (inner, tip, cls = '', btn = '', attrs = '') => btn === ''
    ? `<span class="voyage-chip ${cls}" title="${esc(tip)}" aria-label="${esc(tip)}">${inner}</span>`
    : `<button type="button" class="voyage-chip voyage-chip-btn ${cls} ${btn}" title="${esc(tip)}" aria-label="${esc(tip)}"${attrs}>${inner}</button>`;
  const miniChips = (pos, status) => {
    const out = [];
    const st = state.stores;
    const on = st?.enabled?.() === true;
    // 1b. Under way (phase 5a): the time left, as of the hex entered last.
    const way = state.clock?.chip?.();
    // A tooltip says what a chip is about, never what a tap does: a chip that goes somewhere wears a ring instead (the
    // user, 20 Oct 2026: "remove tooltip's texts about clicking on element and instead 'show' with UI").
    // The strip's chips go where they are about (build .267, the user: "maybe every skill icon can open respective
    // skill page?"): under way to its block on the Voyage page, the stores to Stores, the hull to the vessel.
    if (way !== undefined) out.push(chip(`${wayFill(way)}<i class="fa fa-${way.tow ? 'anchor' : 'route'} mr-1"></i><span data-voyage-way="chip">${esc(way.text)}</span>`, way.tip, 'text-info voyage-way', 'voyage-chip-link voyage-way-link'));
    // 2. Stores, coloured like the panel's line: Stock up itself where you can stock up (the user: "move Stock up
    // button onto the Stores stats"), ringed blue with a plus then.
    const have = on ? st.stores() : undefined;
    if (have !== undefined) {
      const low = have.food <= 0 || have.fuel <= 0 ? 'text-danger' : have.food < storesModel.LOW.food || have.fuel < storesModel.LOW.fuel ? 'text-warning' : '';
      const cap = st.capacity();
      const load = st.loadingHere() !== undefined && (have.food < cap.food || have.fuel < cap.fuel);
      out.push(chip(st.icons(have.food, have.fuel, false) + (load ? '<i class="fa fa-plus-circle text-info ml-1" aria-hidden="true"></i>' : ''),
        `${st.amounts(have.food, have.fuel)}.${load ? `\n${getLangString('MOD_VOY_MINI_LOAD_HINT')}` : ''}`, `${low}${load ? ' voyage-chip-load' : ''}`, 'voyage-chip-link voyage-load-link'));
    }
    // 2a. On a port or next to it (build .419, the user: "If in Port, show pill on the minimized Here panel"): a tap
    // opens its harbour board, as the open panel's Harbour button does; green while cargo waits to be delivered here.
    let port;
    try { port = state.cargo?.pill?.(); } catch (e) { log('port chip failed', e); }
    if (port !== undefined) {
      const due = port.due > 0 ? `\n${templateLangString(port.due === 1 ? 'MOD_VOY_CARGO_PANEL_DUE_ONE' : 'MOD_VOY_CARGO_PANEL_DUE', { n: `${port.due}` })}.` : '';
      out.push(chip(`<i class="fa fa-anchor mr-1" aria-hidden="true"></i>${esc(getLangString('MOD_VOY_MINI_PORT'))}`, `${port.name}${due}`,
        port.due > 0 ? 'text-success' : 'text-info', 'voyage-chip-link voyage-port-link')); // not voyage-harbour-link: that one is full width
    }
    // 2b. The Folks with you (6c, the user: "an icon on the minimized map panel that a player is with a crew"): how
    // many, named in the tooltip; red once the food is out, as each hex then costs them HP. A tap opens the Crew block.
    const crew = state.active() && state.folksGuarded === true ? (state.crew?.list?.() ?? []) : [];
    if (crew.length > 0) {
      const hungry = have !== undefined && have.food <= 0;
      const names = crew.map((f) => templateLangString('MOD_VOY_PAREN', { name: f.name, detail: state.rankName?.(f.tier) ?? f.tier })).join('\n');
      out.push(chip(`<i class="fa fa-users mr-1" aria-hidden="true"></i>${crew.length}`,
        `${getLangString('MOD_VOY_PANEL_CREW_LABEL')}\n${names}${hungry ? `\n${getLangString('MOD_VOY_MINI_CREW_HUNGRY')}` : ''}`,
        hungry ? 'text-danger' : 'text-info', 'voyage-chip-link voyage-crew-link'));
    }
    // 3. Hull, once worn.
    const sh = state.ship;
    if (sh?.boat?.() != null && sh.enabled()) {
      // The more worn of your vessels (build .150: the big ship has its own hull).
      const cs = sh.cond?.('ship') ?? 100;
      const cb = sh.cond?.('boat') ?? 100;
      const kind = sh.big?.() != null && (cs < cb || (cs === cb && sh.inVessel?.() === 'ship')) ? 'ship' : 'boat'; // a tie goes to the vessel you are aboard (.309, scan B-39)
      const c = sh.cond?.(kind) ?? 100;
      if (c < 100) {
        // The name starts the tooltip, so it takes a capital (build .270, the user: "ship name - capitalize").
        const named = sh.hullName?.(sh.vessel(kind)) ?? getLangString('MOD_VOY_SHIP_BOAT');
        const tip = `${named.charAt(0).toUpperCase()}${named.slice(1)}${getLangString('MOD_VOY_COLON')}${templateLangString('MOD_VOY_PANEL_HULL', { cond: `${c}` })}`;
        out.push(chip(`<i class="fa fa-ship mr-1"></i>${pctOf(c)}`, `${tip}.`, c <= 0 ? 'text-danger' : c < 50 ? 'text-warning' : '', 'voyage-chip-link voyage-find-ship', ` data-kind="${kind}"`));
      }
    }
    // 3b. A storm within 3 hexes (phase 5c-3, the canvas's board 4: "a storm chip only when one is within 3 hexes").
    const near = stormNear();
    // A button like the other chips (.308, B-11), the distance with its unit (B-38).
    if (near !== undefined) out.push(chip(`<i class="fa fa-bolt mr-1" aria-hidden="true"></i>${near.dist === 0 ? esc(getLangString(sq() ? 'MOD_VOY_SQUALL_CHIP_HERE' : 'MOD_VOY_STORM_CHIP_HERE')) : esc(templateLangString(near.dist === 1 ? 'MOD_VOY_HEXES_ONE' : 'MOD_VOY_HEXES_MANY', { count: `${near.dist}` }))}`, `${helpLayout.ended(stormWords(near))}\n${stormHint()}`, 'voyage-storm-chip voyage-chip-plain', 'voyage-chip-tip'));
    // 4. Night only: fuel buys light then.
    const tod = on ? st.timeOfDay?.() : undefined;
    if (tod?.night) {
      const hint = templateLangString('MOD_VOY_PANEL_NIGHT_HINT', { land: `${storesModel.LIGHT.land}`, sea: `${storesModel.LIGHT.sea}`, bonus: `${Math.round(model.STAR_XP * 100)}` });
      out.push(tod.season
        ? chip('<i class="fa fa-moon"></i>', helpLayout.sentences(getLangString('MOD_VOY_PANEL_NIGHT_SEASON'), hint), 'text-info voyage-chip-plain', 'voyage-chip-tip') // a 32px button; a tap reads the rules (.308, B-54)
        : chip(`<i class="fa fa-moon mr-1"></i>${esc(tod.until)}`, helpLayout.sentences(templateLangString('MOD_VOY_PANEL_NIGHT', { time: tod.until }), hint), 'text-info voyage-chip-plain', 'voyage-chip-tip'));
    }
    // 5. The weather here (phase 5c-1).
    const wx = weatherChip(state.recordAt(pos));
    if (wx !== undefined) out.push(wx);
    // 6. The planned voyage.
    const plan = state.planner?.summary?.();
    if (plan !== undefined) {
      // A small hexagon before the count reads as "hexes away" (the user, build .126); the tooltip says it in words.
      const hexIcon = '<svg class="voyage-chip-hex" viewBox="0 0 16 18" aria-hidden="true"><path d="M8 1.5 L14.5 5.25 V12.75 L8 16.5 L1.5 12.75 V5.25 Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>';
      const dist = plan.distance === undefined ? '' : `<span class="voyage-chip-dist">${hexIcon}${plan.distance}</span>`;
      const tip = templateLangString('MOD_VOY_MINI_PLAN_HINT', { name: plan.name, hexes: plan.distance === undefined ? '?' : templateLangString(plan.distance === 1 ? 'MOD_VOY_HEXES_ONE' : 'MOD_VOY_HEXES_MANY', { count: `${plan.distance}` }) });
      const icon = plan.media ? `<img class="voyage-chip-img" src="${esc(plan.media)}" alt="">` : '';
      out.push(chip(`<i class="fa fa-route mr-1"></i>${icon}<span class="voyage-chip-name">${esc(plan.name)}</span>${dist}`, tip, 'text-info', 'voyage-chip-link voyage-mini-plan')); // one chip look (build .386)
    }
    // 7. What works here: four icons, then +N. Combat first when an area is in reach (build .278, the user: "we need
    // some indication that combat available at the place"): the Combat icon, its areas in the tooltip, a tap opens the
    // first as the panel's Combat button does. In the skills chip, so the chip limit never drops it.
    const { works, off } = skillLists(pos);
    if (!off) {
      let fight = '';
      try {
        const areas = state.settings.combat() ? state.combatHere?.() ?? [] : [];
        if (areas.length > 0) {
          // Several in reach: the tap unfolds the panel, its Combat row has a button each (build .280, the user's pick).
          const one = areas.length === 1;
          const tip = templateLangString('MOD_VOY_MINI_COMBAT', { areas: areas.map((a) => a.name).join(getLangString('MOD_VOY_GATE_LIST_SEP')) });
          const media = game.pages.getObjectByID('melvorD:Combat')?.media ?? '';
          fight = `<button type="button" class="voyage-skill-btn voyage-fight-chip"${one ? ` data-area="${esc(areas[0].id)}"` : ''} title="${esc(tip)}" aria-label="${esc(tip)}"><img class="skill-icon-xs" src="${esc(media)}" alt=""></button>`;
        }
      } catch (e) { log('combat chip failed', e); }
      out.push(works.length === 0
        // The Combat icon beside the "nothing" chip, not in it: one tooltip each (build .283).
        ? `${fight === '' ? '' : `<span class="voyage-chip voyage-chip-skills">${fight}</span>`}${chip(`<span class="text-danger">${esc(getLangString('MOD_VOY_MINI_WORKS_NONE'))}</span>`, getLangString('MOD_VOY_PANEL_WORKS_NONE'))}`
        : `<span class="voyage-chip voyage-chip-skills">${fight}${works.slice(0, 4).join('')}${works.length > 4 ? `<small class="text-muted">+${works.length - 4}</small>` : ''}</span>`);
    }
    return out.slice(0, MINI_CHIPS);
  };
  /** The stranded or hungry warning, or the wandering trader on your hex: the strip's first chips, and beside the phone square. */
  const warnChips = (status) => {
    const warn = [];
    // Adrift (5b part two): the amber slot, first; the trader's warnings stay ashore.
    const adrift = state.adrift?.chip?.();
    if (adrift !== undefined) warn.push(chip(`<i class="fa fa-water mr-1"></i>${esc(adrift.text)}`, adrift.tip, 'btn btn-sm btn-warning', 'voyage-adrift-link'));
    else if (status === 'stranded') warn.push(chip(`<i class="fa fa-exclamation-triangle mr-1"></i>${esc(getLangString('MOD_VOY_PANEL_STRANDED_BUTTON'))}`, getLangString('MOD_VOY_PANEL_STRANDED_HINT'), 'btn btn-sm btn-warning', 'voyage-trader-link'));
    else {
      try { if (state.stores?.enabled() && state.stores.rescue() !== undefined) warn.push(chip(`<i class="fa fa-exclamation-triangle mr-1"></i>${esc(getLangString('MOD_VOY_PANEL_HUNGRY_BUTTON'))}`, getLangString('MOD_VOY_PANEL_HUNGRY_HINT'), 'btn btn-sm btn-warning', 'voyage-rescue-link')); } catch {}
    }
    // A raid on what you owe (the UI/UX review, 7 Dec 2026): one red chip with its countdown, here with the warnings so
    // the chip limit never drops it.
    const raid = soonestRaid();
    if (raid !== undefined) warn.push(chip(`<i class="fa fa-skull-crossbones mr-1" aria-hidden="true"></i>${esc(raid.ms <= 0 ? raid.text : state.clock?.duration?.(raid.ms) ?? raid.text)}`, raid.text, 'voyage-chip-plain text-danger', 'voyage-chip-tip'));
    // The wandering trader on your hex: he comes with being stranded, so he stands with its warning (seen on .123:
    // as the last chip he fell off a full strip).
    if (status === 'here' && state.settings.trade()) warn.push(chip('<i class="fa fa-store"></i>', getLangString('MOD_VOY_PANEL_TRADER_HERE_HINT'), 'voyage-chip-plain text-warning', 'voyage-chip-tip'));
    return warn;
  };
  /**
   * The square (the user, 18 Oct 2026, on a 375 x 667 phone: "one more level of collapsing if user with the
   * phone/touchscreen holds ones finger on the grasslands"): press and hold the strip's caret and the strip
   * shrinks to one small square with a captain's cap at the map's top left; a tap on it brings the strip back. A dot
   * on it says the stores or the hull need a look (amber low, red empty); a stranded warning stays beside it.
   */
  const PHONE = '(max-width: 767.98px)';
  const phone = () => window.matchMedia?.(PHONE).matches === true;
  // The Voyage skill's own icon, the captain (the user, 18 Oct 2026).
  const captainIcon = () => `<img class="voyage-tuck-icon" src="${ctx.getResourceUrl('assets/icon.webp')}" alt="">`;
  /** '' when all is well, 'warn' or 'bad' for the square's dot: stores low or empty, hull below half or at 0. */
  const tuckAlert = () => {
    let level = '';
    const raise = (l) => { if (l === 'bad' || (l === 'warn' && level === '')) level = l; };
    try {
      const st = state.stores;
      const have = st?.enabled?.() === true ? st.stores() : undefined;
      if (have !== undefined) raise(have.food <= 0 || have.fuel <= 0 ? 'bad' : have.food < storesModel.LOW.food || have.fuel < storesModel.LOW.fuel ? 'warn' : '');
      const sh = state.ship;
      if (sh?.boat?.() != null && sh.enabled()) for (const kind of ['boat', 'ship']) {
        if (kind === 'ship' && sh.big?.() == null) continue;
        const c = sh.cond?.(kind) ?? 100;
        raise(c <= 0 ? 'bad' : c < 50 ? 'warn' : '');
      }
    } catch (e) { log('square alert failed', e); }
    return level;
  };
  const tuckHtml = (tip, status) => {
    const alert = tuckAlert();
    const said = `${getLangString('MOD_VOY_PANEL_YOU_ARE_HERE')}${getLangString('MOD_VOY_COLON')}${tip}.${alert === '' ? '' : ` ${getLangString(alert === 'bad' ? 'MOD_VOY_PANEL_TUCK_BAD' : 'MOD_VOY_PANEL_TUCK_WARN')}`}`;
    const label = `${said} ${getLangString('MOD_VOY_PANEL_UNTUCK')}`;
    return `<div class="voyage-tuck-row"><button type="button" class="voyage-panel-toggle voyage-tuck" aria-expanded="false" title="${esc(said)}" aria-label="${esc(label)}">`
      + `${captainIcon()}${alert === '' ? '' : `<span class="voyage-tuck-dot voyage-tuck-${alert}" aria-hidden="true"></span>`}</button>${warnChips(status).join('')}</div>`;
  };
  const miniHtml = (pos, d, tip, status) => {
    const swatch = d.css ? `<span class="voyage-swatch" style="background:${d.css}"></span>` : '';
    const warn = warnChips(status);
    const unfold = getLangString('MOD_VOY_PANEL_UNFOLD');
    const hold = getLangString('MOD_VOY_PANEL_HOLD_TUCK');
    // The caret is its own button (the user, 18 Oct 2026): a tap unfolds, a press and hold on a touchscreen shrinks the
    // strip to the square. The terrain name unfolds too and keeps its tooltip.
    return `<div class="voyage-mini-row"><button type="button" class="voyage-panel-toggle voyage-mini-caret" data-tip-touch="off" aria-expanded="false" aria-label="${esc(`${unfold}. ${hold}`)}"><i class="fa fa-caret-right"></i></button>` +
      `<button type="button" class="voyage-panel-toggle voyage-mini-toggle" aria-expanded="false" title="${esc(tip)}" aria-label="${esc(`${tip}. ${unfold}`)}">` +
      `<span class="voyage-toggle-pill">${swatch}${esc(d.label)}</span></button>${warn.join('')}${miniChips(pos, status).join('')}</div>`;
  };

  // The other folds below are browser conveniences kept in localStorage (not the save), so they never need a migration.
  // The Legend's card is not kept (the user, 1.8.1: "this Legend should be closed by default"): it lies over the map,
  // so it starts closed on every load and opens only on a tap; the key it was kept under is cleared once.
  const LEGEND_KEY = 'voyage-legend-open';
  try { localStorage.removeItem(LEGEND_KEY); } catch {}
  const LOCKED_KEY = 'voyage-locked-open';
  const WORKS_KEY = 'voyage-works-open';
  let worksOpen = (() => { try { return localStorage.getItem(WORKS_KEY) !== '0'; } catch { return true; } })();
  let lockedOpen = (() => { try { return localStorage.getItem(LOCKED_KEY) === '1'; } catch { return false; } })();
  let legendOpen = false;
  const WEATHER_KEY = 'voyage-weather-open';
  let weatherOpen = (() => { try { return localStorage.getItem(WEATHER_KEY) !== '0'; } catch { return true; } })();
  const PLACE_KEY = 'voyage-place-open';
  // On a phone's first visit This place starts folded (its summary leads with a raid); once opened or folded it stays so.
  let placeOpen = (() => {
    try {
      const v = localStorage.getItem(PLACE_KEY);
      return v === null ? window.matchMedia?.('(max-width: 575.98px)')?.matches !== true : v !== '0';
    } catch { return true; }
  })();
  // The whole panel folds behind "You are here" (open by default); folded it keeps the title, the terrain line and a
  // stranded warning.
  const PANEL_KEY = 'voyage-panel-open';
  let panelOpen = (() => { try { return localStorage.getItem(PANEL_KEY) !== '0'; } catch { return true; } })();
  const TUCK_KEY = 'voyage-panel-tucked';
  // The square remembers what it was shrunk from (the user, build .208): '1' the strip, 'open' the open panel; a tap on
  // it gives that back.
  let tuckFrom = (() => { try { const v = localStorage.getItem(TUCK_KEY); return v === 'open' ? 'open' : v === '1' ? 'strip' : undefined; } catch { return undefined; } })();
  let panelTucked = tuckFrom !== undefined;
  const setTucked = (on, from = 'strip') => {
    panelTucked = on;
    tuckFrom = on ? from : undefined;
    try { localStorage.setItem(TUCK_KEY, on ? (from === 'open' ? 'open' : '1') : '0'); } catch {}
  };
  /** Locked here, last (build .296), under a rule like the blocks above it. */
  const lockedBlock = (lists) => { const html = lockedRows(lists); return html === '' ? '' : `<div class="voyage-skills voyage-locked-block">${html}</div>`; };
  /**
   * The legend on the map (the user, build .296: "move the legend, as a clickable badge that expands, to the place where
   * the wind badge was"): a round button under the zoom and centre buttons; a tap opens the colours in a card beside it,
   * another closes it. It starts closed on every load (1.8.1, the user). 1.8.1 (the user): the card's first line
   * is the Map colours switch, moved here from Mod Settings, so the badge shows with the tint off too (the card is then
   * the switch alone).
   */
  const legendBadge = (box) => {
    let wrap = box.querySelector(':scope > .voyage-legend-badge');
    if (state.mode === 'dormant') { wrap?.remove(); return; }
    if (wrap === null) {
      wrap = document.createElement('div');
      wrap.className = 'voyage-legend-badge m-2 pointer-events-auto';
      wrap.addEventListener('click', (e) => {
        if (!(e.target instanceof Element) || e.target.closest('.voyage-legend-btn') === null) return;
        legendOpen = !legendOpen;
        // One card at a time (1.8.1): the Places card folds when the Legend's opens.
        if (legendOpen) try { state.places?.close?.(); } catch {}
        legendBadge(box);
      });
      wrap.addEventListener('change', (e) => {
        if (!(e.target instanceof HTMLInputElement) || !e.target.matches('.voyage-legend-tint')) return;
        state.setOverlay?.(e.target.checked);
        legendBadge(box);
      });
      box.append(wrap);
    }
    const label = getLangString('MOD_VOY_PANEL_LEGEND');
    const tint = state.settings.overlay();
    const tintSwitch = `<div class="custom-control custom-switch voyage-legend-switch" title="${esc(getLangString('MOD_VOY_SETTING_OVERLAY_HINT'))}">`
      + `<input type="checkbox" class="custom-control-input voyage-legend-tint" id="voyage-legend-tint"${tint ? ' checked' : ''}>`
      + `<label class="custom-control-label" for="voyage-legend-tint">${esc(getLangString('MOD_VOY_LEGEND_TINT'))}</label></div>`;
    const html = `<button type="button" class="btn btn-primary border border-2x border-dark btn-sm-mobile voyage-legend-btn${legendOpen ? ' active' : ''}" aria-expanded="${legendOpen}" aria-label="${esc(label)}" title="${esc(label)}"><i class="fa fa-palette" aria-hidden="true"></i></button>`
      + (legendOpen ? `<div class="voyage-legend-card voyage-ui block block-rounded bg-combat-inner-dark p-2 mb-0"><div class="voyage-legend-card-title">${esc(label)}</div>${tintSwitch}${tint ? `<div class="voyage-legend">${legend()}</div>` : ''}</div>` : '');
    if (wrap.dataset.html !== html) {
      const refocus = helpLayout.keepFocus?.(wrap);
      wrap.dataset.html = html;
      wrap.innerHTML = html;
      refocus?.();
      try { state.tips?.apply(wrap); } catch {}
    }
    if (legendOpen) fitCard(wrap);
  };
  /**
   * Keeps the open Legend card inside the map (1.8.1, seen at phone width, where it opens under its badge and the Map
   * colours switch made it taller): past the map's foot it is cut to the room left and scrolls, and with too little
   * room under the badge it opens upwards, its foot level with the badge's.
   */
  const fitCard = (wrap) => {
    const card = wrap.querySelector(':scope > .voyage-legend-card');
    const map = wrap.closest('.voyage-map-controls')?.offsetParent;
    if (card === null || !(map instanceof HTMLElement)) return;
    card.classList.remove('voyage-card-up');
    card.style.maxHeight = '';
    const m = map.getBoundingClientRect();
    const c = card.getBoundingClientRect();
    if (c.height === 0 || c.bottom <= m.bottom - 6) return;
    const below = Math.floor(m.bottom - c.top - 6);
    const above = Math.floor(wrap.getBoundingClientRect().bottom - m.top - 6);
    if (below >= Math.min(c.height, 160) || below >= above) { card.style.maxHeight = `${Math.max(below, 96)}px`; return; }
    card.classList.add('voyage-card-up');
    card.style.maxHeight = `min(60vh, 480px, ${above}px)`;
  };

  /** Folds the Legend's card (the Places card opening, 1.8.1). */
  state.closeLegend = () => {
    if (!legendOpen) return;
    legendOpen = false;
    const box = document.querySelector('.voyage-map-controls');
    if (box !== null) legendBadge(box);
  };

  const legend = () => [
    ...Object.entries(terrainMod.CLASS_INFO).map(([cls, info]) => ({ css: info.css, label: classLabel(cls) })),
    { css: terrainMod.CLOUD_INFO.css, label: getLangString(terrainMod.CLOUD_KEY) },
    ...(state.weather?.season?.()?.ice && state.weather?.absent?.() !== true ? [{ css: terrainMod.ICE_INFO.css, label: getLangString(terrainMod.ICE_KEY) }] : []),
    // Storms (phase 5c-3): their grey cells on the map, while any is out.
    // On the Abyss they are void squalls, violet (weather-model SQUALL_INFO).
    ...((state.weather?.stormKey?.() ?? '') !== '' ? [state.onAbyss?.() === true
      ? { css: state.weather.squallInfo?.css ?? terrainMod.STORM_INFO.css, label: getLangString('MOD_VOY_SQUALL_LEGEND') }
      : { css: terrainMod.STORM_INFO.css, label: getLangString('MOD_VOY_STORM_LEGEND') }] : []),
  ]
    .map((info) => `<span class="voyage-legend-item"><span class="voyage-swatch" style="background:${info.css}"></span>${esc(info.label)}</span>`)
    .join('');

  /** Pushes the panel below any game control of the top bar that sits under the search bar (phone layout). */
  const placeUnderBar = () => {
    try {
      const panel = document.getElementById(PANEL_ID);
      const box = panel?.parentElement;
      const top = typeof cartographyMap !== 'undefined' ? cartographyMap?.topOverlay : undefined;
      if (!panel || !box || !top || !panel.classList.contains('voyage-here-top')) return;
      const b = box.getBoundingClientRect();
      let bottom = b.bottom;
      for (const el of top.querySelectorAll('button, input, select, a, .btn-group')) {
        if (box.contains(el) || el.contains(box) || el.closest('.dropdown-menu') !== null) continue; // open menus don't count
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue; // hidden
        if (r.right <= b.left || r.left >= b.right || r.bottom <= b.top) continue; // beside or above the search box
        bottom = Math.max(bottom, r.bottom);
      }
      const push = Math.round(bottom - b.bottom);
      panel.style.marginTop = push > 0 ? `${push + 6}px` : '';
    } catch (e) { log('panel placement failed', e); }
    moveMapControls();
    clearOfControls();
    capHeight();
  };

  /**
   * On a phone the open panel stops a little past the middle of the map and scrolls inside (the user, 18 Oct 2026:
   * it ran to the bottom of a 375 x 667 screen). Measured from the map's visible height, again on every resize.
   */
  const CAP = 0.55;
  /**
   * At every other width the panel stops at the map's bottom edge (.308: at 768–1280 it ran 100–350px past the map
   * and the page scrolled, scan B-03/B-42/B-56), or at the top of the game's hex overview when that card is up in
   * the same corner (it drew over the panel's lower half, scan B-04). It scrolls inside only when it has to.
   */
  const capHeight = () => {
    try {
      const panel = document.getElementById(PANEL_ID);
      if (!panel) return;
      const map = typeof cartographyMap !== 'undefined' ? cartographyMap?.bottomLeftOverlay?.parentElement : undefined;
      const on = panel.classList.contains('voyage-here-top') && !panel.classList.contains('voyage-mini') && !panel.classList.contains('voyage-tucked') && map != null;
      if (!on) { panel.classList.remove('voyage-capped'); panel.style.maxHeight = ''; return; }
      const m = map.getBoundingClientRect();
      let bottom = Math.min(m.bottom, window.innerHeight);
      const p = panel.getBoundingClientRect();
      if (!phone()) {
        const card = cartographyMap?.bottomLeftOverlay;
        const c = card?.getBoundingClientRect();
        if (c !== undefined && c.height > 0 && c.width > 0 && c.left < p.right && c.right > p.left) bottom = Math.min(bottom, c.top);
      }
      const limit = phone() ? m.top + (bottom - m.top) * CAP - p.top : bottom - 12 - p.top;
      panel.style.maxHeight = `${Math.max(160, Math.round(limit))}px`;
      panel.classList.toggle('voyage-capped', phone() || panel.scrollHeight > panel.clientHeight + 1);
    } catch (e) { log('panel height failed', e); }
  };

  /** At phone width the panel spans the map and ran under the zoom buttons, hiding "Manage voyage" (16 Oct 2026, 500px): it stops short of them. */
  const clearOfControls = () => {
    try {
      const panel = document.getElementById(PANEL_ID);
      if (!panel || !panel.classList.contains('voyage-here-top')) return;
      panel.style.right = '';
      panel.style.width = '';
      let p = panel.getBoundingClientRect();
      const lefts = [...document.querySelectorAll('.voyage-map-controls > *')].map((c) => c.getBoundingClientRect()).filter((r) => r.width > 0).map((r) => r.left);
      const left = Math.min(...lefts);
      // At 576 to 767 the search bar shares its row with the game's buttons and is under 200px wide; the open panel
      // took that width. It takes the room the map gives, up to its usual 480 (.309, scan B-58).
      if (Number.isFinite(left) && panelOpen && !panel.classList.contains('voyage-mini') && p.width > 0 && p.width < 300) {
        const room = Math.floor(left - 4 - p.left);
        if (room > p.width) { panel.style.width = `${Math.min(480, room)}px`; p = panel.getBoundingClientRect(); }
      }
      if (Number.isFinite(left) && p.width > 0 && p.right > left - 4) panel.style.right = `${Math.ceil(p.right - left + 4)}px`;
    } catch (e) { log('panel gutter failed', e); }
  };

  /**
   * The map's own zoom and centre buttons (bottom-left overlay) sat on top of a tall panel and hid its lines. They
   * move to the map's right edge, under the top bar (the user, 16 Oct 2026: "move all the way to the right side"),
   * clear of the panel at every width and of the game's minibar in the bottom-right corner. The game keeps its
   * references to the buttons, so moving the nodes keeps their handlers. The hex overview stays bottom-left.
   */
  const moveMapControls = () => {
    try {
      if (typeof cartographyMap === 'undefined') return;
      const host = cartographyMap?.bottomLeftOverlay;
      const top = cartographyMap?.topOverlay;
      const map = host?.parentElement;
      if (!host || !map) return;
      let box = map.querySelector(':scope > .voyage-map-controls');
      if (box === null) {
        box = document.createElement('div');
        box.className = 'voyage-map-controls pointer-events-none';
        map.append(box);
      }
      for (const el of [...host.children].filter((c) => c.matches('.btn-group-vertical, button'))) box.append(el);
      box.style.top = top && top.parentElement === map ? `${top.offsetTop + top.offsetHeight}px` : '';
      legendBadge(box);
      try { state.places?.badge(box); } catch (e) { log('places badge failed', e); }
      // The storms' and the Folks' layers (overlay.mjs) hook the map's ticker the first time the map is up.
      state.overlay?.drawStorms?.();
      state.overlay?.drawFolks?.();
    } catch (e) { log('map controls move failed', e); }
  };

  /**
   * Row buttons (Manage voyage, Show, Load) agree on one layout: when any of them has to drop under its text, all of
   * them do and fill the line; otherwise all sit beside their text (user feedback, build .85: a full-width Show
   * above an inline Load looked broken). Measured with the stacked class off, so a wider panel can go back.
   */
  let rowsWidth = -1;
  const alignRowButtons = (force = false) => {
    try {
      const panel = document.getElementById(PANEL_ID);
      if (!panel) return;
      const width = panel.clientWidth;
      if (!force && width === rowsWidth) return;
      rowsWidth = width;
      panel.classList.remove('voyage-stacked');
      // The outpost row's × and Store sit in one group, which counts as its row's button.
      const wrapped = [...panel.querySelectorAll('.voyage-here-head > .btn, .voyage-here-ship > .btn, .voyage-here-ship > .voyage-outpost-btns')]
        // Wrapped = the button starts below its text, not beside two lines of it (the harbour row's errand wraps).
        .some((btn) => { const first = btn.parentElement.firstElementChild; return first !== btn && btn.offsetTop >= first.offsetTop + first.offsetHeight; });
      panel.classList.toggle('voyage-stacked', wrapped);
      runLines(panel);
    } catch (e) { log('row buttons failed', e); }
  };
  /**
   * A line longer than its room stays on one line and runs to its end and back, resting at each end (the user, 29 Oct
   * 2026: the harbour errand beside Quay). Set again only when the overflow changes, so a redraw doesn't restart it.
   */
  const runLines = (panel) => panel.querySelectorAll('.voyage-run').forEach((box) => {
    const text = box.firstElementChild;
    if (text === null) return;
    const over = Math.max(0, Math.ceil(text.scrollWidth - box.clientWidth));
    const now = over > 1 ? `${over}` : '0';
    if (box.dataset.run === now) return;
    box.dataset.run = now;
    box.classList.toggle('voyage-run-on', now !== '0');
    box.style.setProperty('--voyage-run-d', `-${now}px`);
    box.style.setProperty('--voyage-run-s', `${(2 + over / 25).toFixed(1)}s`); // about 35px a second while moving
  });

  const HOLD_MS = 500;
  let holdUntil = 0;
  // Made once: a panel rebuilt after the game redraws its top bar watches the new elements, not one more copy each time.
  let sizeWatch;
  let rowWatch;
  let resizeHooked = false;
  const ensurePanel = () => {
    if (typeof cartographyMap === 'undefined' || cartographyMap === null) return undefined;
    let panel = document.getElementById(PANEL_ID);
    if (panel !== null) return panel;
    panel = document.createElement('div');
    panel.id = PANEL_ID;
    panel.className = 'voyage-ui block block-rounded bg-combat-inner-dark p-2 mb-2';
    panel.addEventListener('click', (e) => {
      if (e.target instanceof Element && e.target.closest('.voyage-trader-link')) { e.preventDefault(); state.trader?.offer(); }
      if (e.target instanceof Element && e.target.closest('.voyage-harbour-link, .voyage-port-link')) { e.preventDefault(); state.cargo?.open(); }
      if (e.target instanceof Element && e.target.closest('.voyage-rescue-link')) { e.preventDefault(); state.stores?.offer(); }
      if (e.target instanceof Element && e.target.closest('.voyage-adrift-link')) { e.preventDefault(); state.adrift?.explain(); }
      if (e.target instanceof Element && e.target.closest('.voyage-sign-place')) { e.preventDefault(); state.land?.place(); render(); return; }
      if (e.target instanceof Element && e.target.closest('.voyage-sign-pickup')) { e.preventDefault(); state.land?.pickup(); render(); return; }
      // Outposts (6e): pitch, the store and Strike camp.
      const outpostBtn = e.target instanceof Element ? e.target.closest('.voyage-outpost-btn') : null;
      if (outpostBtn !== null) { e.preventDefault(); state.outposts?.click(outpostBtn); return; }
      // A cairn (round 5): Collect, or its guard's fight.
      const cairnBtn = e.target instanceof Element ? e.target.closest('.voyage-cairn-btn') : null;
      if (cairnBtn !== null) { e.preventDefault(); state.cairns?.click(cairnBtn); render(); return; }
      // Dig here and its Stop (round 6, src/treasure.mjs).
      const digBtn = e.target instanceof Element ? e.target.closest('.voyage-dig-btn') : null;
      if (digBtn !== null) { e.preventDefault(); state.treasure?.click(digBtn, render); render(); return; }
      // The storyline's row (src/story.mjs): I.2's action, Kit's passage.
      const storyBtn = e.target instanceof Element ? e.target.closest('.voyage-story-btn') : null;
      if (storyBtn !== null) { e.preventDefault(); state.story?.panelClick?.(storyBtn); render(); return; }
      // The haul: Restock a Folk's room.
      const haulBtn = e.target instanceof Element ? e.target.closest('.voyage-haul-btn') : null;
      if (haulBtn !== null) { e.preventDefault(); state.haul?.click(haulBtn); return; }
      if (e.target instanceof Element && e.target.closest('.voyage-locked-toggle')) {
        lockedOpen = !lockedOpen;
        try { localStorage.setItem(LOCKED_KEY, lockedOpen ? '1' : '0'); } catch {}
        render();
        return;
      }
      // A skill icon opens the skill's page (build .267, the user); what it finds here is its tooltip (press and hold
      // on touch). A skill with no page of its own keeps the popup.
      const skillBtn = e.target instanceof Element ? e.target.closest('.voyage-skill-btn:not(.voyage-fight-chip)') : null;
      if (skillBtn !== null) {
        const page = skillPage(skillBtn.dataset.voyageSkill);
        if (page !== undefined) state.openPage(page); else showSkillTip(skillBtn);
        return;
      }
      if (e.target instanceof Element && e.target.closest('.voyage-way-link')) {
        e.preventDefault();
        try {
          state.openPage(game.pages.getObjectByID('voyage:Voyage'));
          state.pageLayout?.unfold('underway-block');
          setTimeout(() => document.querySelector('#voyage-container [data-voyage="underway-block"]')?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 100);
        } catch (err) { log('Under way link failed', err); }
        return;
      }
      // The crew's line (6c): its button opens the Voyage page at the Crew block.
      if (e.target instanceof Element && e.target.closest('.voyage-crew-link')) {
        e.preventDefault();
        try {
          state.openPage(game.pages.getObjectByID('voyage:Voyage'));
          state.pageLayout?.unfold('crew-block');
          setTimeout(() => document.querySelector('#voyage-container [data-voyage="crew-block"]')?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 100);
        } catch (err) { log('Crew link failed', err); }
        return;
      }
      if (e.target instanceof Element && e.target.closest('.voyage-bank-link')) {
        e.preventDefault();
        try { state.openPage(game.pages.getObjectByID('melvorD:Bank')); } catch (err) { log('bank link failed', err); }
        return;
      }
      if (e.target instanceof Element && e.target.closest('.voyage-vessel-toggle')) {
        vesselOpen = !vesselOpen;
        try { localStorage.setItem(VESSEL_KEY, vesselOpen ? '1' : '0'); } catch {}
        render();
        return;
      }
      if (e.target instanceof Element && e.target.closest('.voyage-weather-toggle')) {
        weatherOpen = !weatherOpen;
        try { localStorage.setItem(WEATHER_KEY, weatherOpen ? '1' : '0'); } catch {}
        render();
        return;
      }
      if (e.target instanceof Element && e.target.closest('.voyage-place-toggle')) {
        placeOpen = !placeOpen;
        try { localStorage.setItem(PLACE_KEY, placeOpen ? '1' : '0'); } catch {}
        render();
        return;
      }
      if (e.target instanceof Element && e.target.closest('.voyage-works-toggle')) {
        worksOpen = !worksOpen;
        try { localStorage.setItem(WORKS_KEY, worksOpen ? '1' : '0'); } catch {}
        render();
        return;
      }
      if (e.target instanceof Element && e.target.closest('.voyage-mini-caret, .voyage-open-caret, .voyage-mini-toggle, .voyage-tuck') && Date.now() < holdUntil) { e.preventDefault(); return; } // the hold just tucked it: its lift is no tap
      if (e.target instanceof Element && e.target.closest('.voyage-tuck')) {
        const back = tuckFrom;
        setTucked(false);
        if (back === 'open') { panelOpen = true; try { localStorage.setItem(PANEL_KEY, '1'); } catch {} }
        render();
        return;
      }
      if (e.target instanceof Element && e.target.closest('.voyage-panel-toggle')) {
        panelOpen = !panelOpen;
        try { localStorage.setItem(PANEL_KEY, panelOpen ? '1' : '0'); } catch {}
        render();
        return;
      }
      const findShip = e.target instanceof Element ? e.target.closest('.voyage-find-ship') : null;
      if (findShip !== null) {
        e.preventDefault();
        try { const hex = state.ship?.hex(findShip.dataset.kind ?? 'boat'); if (hex !== undefined) state.ship.centreOn(hex); } catch (err) { log('find ship failed', err); }
      }
      const fight = e.target instanceof Element ? e.target.closest('.voyage-fight-link, .voyage-fight-chip') : null;
      if (fight !== null && fight.dataset.area === undefined) {
        e.preventDefault();
        panelOpen = true;
        try { localStorage.setItem(PANEL_KEY, '1'); } catch {}
        render();
        return;
      }
      if (fight !== null) {
        e.preventDefault();
        try { openArea(fight.dataset.area); } catch (err) { log('Combat link failed', err); }
      }
      if (e.target instanceof Element && e.target.closest('.voyage-mini-plan')) { e.preventDefault(); state.planner?.reopen?.(); return; }
      if (e.target instanceof Element && e.target.closest('.voyage-home-plan')) { e.preventDefault(); state.planner?.planHome?.(); return; }
      if (e.target instanceof Element && e.target.closest('.voyage-portal-go')) { e.preventDefault(); state.abyss?.ask(e.target.closest('.voyage-portal-go').dataset.dir); return; }
      if (e.target instanceof Element && e.target.closest('.voyage-home-set')) { e.preventDefault(); state.planner?.setHome?.(); return; }
      const tipChip = e.target instanceof Element ? e.target.closest('.voyage-chip-tip') : null;
      // tips.apply moves `title` to `data-tip-text` (.308: the chip opened an empty popup, scan B-01).
      if (tipChip !== null) { showTip(tipChip.dataset.tipText ?? tipChip.getAttribute('title') ?? '', tipChip.querySelector('img')?.getAttribute('src') ?? undefined); return; }
      if (e.target instanceof Element && e.target.closest('.voyage-journal-link')) {
        e.preventDefault();
        state.journal?.open();
      }
      if (e.target instanceof Element && e.target.closest('.voyage-debt-pay')) {
        e.preventDefault();
        if (e.target.closest('.voyage-debt-pay').getAttribute('aria-disabled') !== 'true') state.encounters?.payOff?.();
      }
      // A fitting ready for a vessel (round 7, the icon on its line): the Voyage page at that vessel's slots.
      const fitLink = e.target instanceof Element ? e.target.closest('.voyage-fit-link') : null;
      if (fitLink !== null) {
        e.preventDefault();
        state.showShip?.('fit', fitLink.dataset.kind);
        return;
      }
      const yardLink = e.target instanceof Element ? e.target.closest('.voyage-shipyard-link') : null;
      if (yardLink !== null) {
        e.preventDefault();
        state.showShip?.('hull', yardLink.dataset.kind);
        return;
      }
      // Stock up (the open panel's stores row and the strip's chip; build .266, the user: "open skill page and scroll
      // to block"): the Voyage page at its Stores block, opened if it was folded.
      if (e.target instanceof Element && e.target.closest('.voyage-load-link')) {
        e.preventDefault();
        // Sold out (local supply): greyed, the tooltip says when it loads again.
        if (e.target.closest('.voyage-load-link').getAttribute('aria-disabled') === 'true') return;
        try {
          state.openPage(game.pages.getObjectByID('voyage:Voyage'));
          state.pageLayout?.unfold('stores-block');
          setTimeout(() => document.querySelector('#voyage-container [data-voyage="stores-block"]')?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 100);
        } catch (err) { log('Stock up link failed', err); }
        return;
      }
      if (e.target instanceof Element && e.target.closest('.voyage-manage-link')) {
        e.preventDefault();
        try { state.openPage(game.pages.getObjectByID('voyage:Voyage')); } catch (err) { log('Manage voyage link failed', err); }
      }
    });
    // Press and hold the strip's caret, or the open panel's "You are here" (touch only; the user, 18 Oct 2026), to
    // shrink it to the square. A tap on the square gives back what it was shrunk from (build .208).
    let holdTimer = 0;
    let holdAt = undefined;
    const stopHold = () => { clearTimeout(holdTimer); holdTimer = 0; holdAt = undefined; };
    panel.addEventListener('pointerdown', (e) => { pressedOn = e.target instanceof Element ? e.target : null; });
    panel.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch' || !(e.target instanceof Element) || e.target.closest('.voyage-mini-caret, .voyage-open-caret') === null) return;
      stopHold();
      holdAt = { x: e.clientX, y: e.clientY };
      holdTimer = setTimeout(() => {
        holdTimer = 0;
        holdUntil = Date.now() + 800;
        try { navigator.vibrate?.(15); } catch {}
        const from = panelOpen ? 'open' : 'strip';
        if (panelOpen) { panelOpen = false; try { localStorage.setItem(PANEL_KEY, '0'); } catch {} }
        setTucked(true, from);
        pressedOn = null; // the shrink shows while the finger is still down
        render();
      }, HOLD_MS);
    });
    panel.addEventListener('pointermove', (e) => { if (holdAt !== undefined && Math.hypot(e.clientX - holdAt.x, e.clientY - holdAt.y) > 10) stopHold(); });
    for (const type of ['pointerup', 'pointercancel', 'pointerleave']) panel.addEventListener(type, stopHold);
    panel.addEventListener('contextmenu', (e) => { if (e.target instanceof Element && e.target.closest('.voyage-mini-caret, .voyage-open-caret, .voyage-tuck')) e.preventDefault(); });
    // Under the location search bar (top-left of the map), after its results drop-down so results still open
    // right below the input. Falls back to the bottom-left overlay if the search bar is not where we expect.
    const results = cartographyMap.searchResultsCont;
    const bar = cartographyMap.locationSearchBar;
    if (results?.parentElement && bar && results.parentElement.contains(bar)) {
      // Absolutely positioned below the search box so the box's own dark background does not grow around
      // the panel; the results drop-down still pushes the panel down because it sits at the box's bottom edge.
      const box = results.parentElement;
      if (getComputedStyle(box).position === 'static') box.style.position = 'relative';
      box.append(panel);
      panel.classList.add('voyage-here-top');
      // On a phone the game wraps its Create / ? / filter buttons onto a row under the search bar, over the panel
      // (user report, build .83). Measure instead of guessing the game's layout: the panel goes below the lowest
      // top-bar control that overlaps it sideways; on a wide screen nothing overlaps and it stays under the bar.
      const top = cartographyMap.topOverlay;
      if (top && typeof ResizeObserver === 'function') {
        sizeWatch ??= new ResizeObserver(() => requestAnimationFrame(placeUnderBar));
        rowWatch ??= new ResizeObserver(() => requestAnimationFrame(() => alignRowButtons()));
        // Drops the elements an earlier panel watched, which may be gone from the page.
        sizeWatch.disconnect();
        rowWatch.disconnect();
        sizeWatch.observe(top);
        sizeWatch.observe(box);
        rowWatch.observe(panel);
      }
      if (!resizeHooked) { resizeHooked = true; window.addEventListener('resize', () => requestAnimationFrame(placeUnderBar)); }
      return panel;
    }
    const host = cartographyMap.bottomLeftOverlay;
    if (!host) return undefined;
    host.prepend(panel);
    return panel;
  };

  // The HTML the panel was last given (on the element: a rebuilt panel starts empty). The same string is the same
  // panel, so it is neither set again nor given its tooltips again (build .401): a render per move and per listener call
  // destroyed and remade every tooltip in it.
  let drew = false;
  // A press held down on the panel, and whether a redraw waits for its release: a button replaced between the press and
  // the release never gets its click.
  let pressedOn = null;
  let drawWaits = false;
  const releasePress = () => { pressedOn = null; if (drawWaits) { drawWaits = false; setTimeout(render, 0); } };
  window.addEventListener('pointerup', releasePress, true);
  window.addEventListener('pointercancel', releasePress, true);
  /** The keyboard's place in the panel (a focus that shows), as a selector and its index, to put back after a redraw. */
  const focusOf = (panel) => {
    const el = document.activeElement;
    if (!(el instanceof Element) || !panel.contains(el) || !el.matches(':focus-visible')) return undefined;
    const data = [...el.attributes].filter((a) => /^data-(?!tip)/.test(a.name)).map((a) => `[${a.name}="${CSS.escape(a.value)}"]`).join('');
    const sel = `${el.tagName.toLowerCase()}${[...el.classList].filter((c) => c.startsWith('voyage-')).map((c) => `.${CSS.escape(c)}`).join('')}${data}`;
    return { sel, i: [...panel.querySelectorAll(sel)].indexOf(el) };
  };
  // The placement pass (placeUnderBar, alignRowButtons) reads the layout between its writes, so each one laid out the
  // whole map page again: 19 ms a draw on average, up to 54 (build .519, measured on slot 8). It runs only when the
  // panel's HTML changed, or once after the map page is shown again; a resize of the panel, the search box or the top
  // bar runs it through their ResizeObservers, as before.
  let layoutDue = true;
  const settle = (rows) => {
    if (!drew && !layoutDue) return;
    layoutDue = false;
    placeUnderBar();
    if (rows) alignRowButtons(true);
  };
  const put = (panel, raw) => {
    // A row's label is followed by a space; after a full-width colon (Chinese, Japanese) the value runs straight on.
    const html = raw.replace(/(：<\/span>) /g, '$1');
    if (panel.voyageHtml === html && panel.childNodes.length > 0) return;
    if (pressedOn !== null && panel.contains(pressedOn)) { drawWaits = true; return; }
    const focused = focusOf(panel);
    panel.voyageHtml = html;
    panel.innerHTML = html;
    drew = true;
    if (focused !== undefined) panel.querySelectorAll(focused.sel)[focused.i]?.focus({ preventScroll: true });
  };
  const draw = () => {
    try {
      const panel = ensurePanel();
      if (panel === undefined) return;
      if (state.mode === 'dormant') { panel.classList.add('d-none'); return; }
      panel.classList.remove('d-none');
      const pos = state.position();
      if (pos === undefined) { put(panel, `<div class="font-w600">${esc(getLangString('SKILL_NAME_Voyage'))}</div><small class="text-muted">${esc(getLangString('MOD_VOY_PANEL_NO_POSITION'))}</small>`); return; }
      const rec = state.recordAt(pos);
      const d = describe(rec);
      const poi = poiNameOf(pos);
      // A dungeon's POI and area share a name: once (.308, scan B-52).
      const place = [...new Set([poi ? esc(poi) : undefined, d.area ? esc(d.area) : undefined].filter(Boolean))].join(getLangString('MOD_VOY_GATE_LIST_SEP'));
      // The place's name and its coordinates move to the next line as one, never split (build .286, the user: "if name +
      // cords don't fit in line it goes on next line as whole"); a name wider than the panel still wraps inside.
      // The name in the body's ink; the terrain's features and the coordinates stay muted (.309, scan B-31).
      const where = place ? `<span class="voyage-keep">${place} <small class="text-muted">${coordsOf(pos)}</small></span>` : ` <small class="text-muted"><span class="voyage-keep">${coordsOf(pos)}</span></small>`;
      const swatch = d.css ? `<span class="voyage-swatch" style="background:${d.css}"></span>` : '';
      const features = d.features.length > 0 ? ` ·\u00a0${esc(d.features.join(getLangString('MOD_VOY_GATE_LIST_SEP')))}` : '';
      const mode = state.mode === 'relaxed' ? `<div><small class="text-warning">${esc(getLangString('MOD_VOY_PANEL_TABLE_MISMATCH'))}</small></div>` : '';
      const status = traderStatus();
      const tucked = !panelOpen && panelTucked;
      panel.classList.toggle('voyage-mini', !panelOpen && !tucked);
      panel.classList.toggle('voyage-tucked', tucked);
      if (!panelOpen) {
        const tip = `${d.label}${d.features.length > 0 ? ` ·\u00a0${d.features.join(getLangString('MOD_VOY_GATE_LIST_SEP'))}` : ''}${place ? ` ·\u00a0${[poi, d.area].filter(Boolean).join(getLangString('MOD_VOY_GATE_LIST_SEP'))}` : ''} ${coordsOf(pos)}`;
        put(panel, tucked ? tuckHtml(tip, status) : miniHtml(pos, d, tip, status) + mode);
        settle(false);
        return;
      }
      // The head: the fold toggle, which shows the hour when there is one (the user, 20 Oct 2026, a mock-up of the
      // panel with "Day until 21:00" at its top), else "You are here"; then Manage voyage and the book.
      const time = headTime();
      const lists = skillLists(pos);
      const fold = getLangString(panelOpen ? 'MOD_VOY_PANEL_FOLD' : 'MOD_VOY_PANEL_UNFOLD');
      const headLabel = time === undefined ? esc(getLangString('MOD_VOY_PANEL_YOU_ARE_HERE'))
        : `<span class="voyage-here-clock ${time.night ? 'text-info' : ''}"><i class="fa fa-${time.night ? 'moon' : 'sun'} mr-1"></i>${esc(time.text)}</span>`;
      put(panel,
        `<div class="voyage-here-head"><button type="button" class="voyage-panel-toggle voyage-open-caret" data-tip-touch="off" aria-expanded="${panelOpen}" aria-label="${esc(`${getLangString('MOD_VOY_PANEL_YOU_ARE_HERE')}. ${fold}. ${getLangString('MOD_VOY_PANEL_HOLD_TUCK')}`)}">` +
        `<i class="fa fa-caret-${panelOpen ? 'down' : 'right'} mr-1"></i><span class="voyage-toggle-pill"${time === undefined ? '' : ` title="${esc(`${time.text}. ${time.hint}`)}"`}>${headLabel}</span></button>${manageLink()}</div>` +
        // In groups (the user's mock-up, 20 Oct 2026): any warning; where you are; the weather; your vessel, stores and
        // crew, folding; what the place offers (trade, harbour, combat, the Folks on it, the sign); then what works and
        // what is locked here. The planned voyage stands under the vessel group, outside its fold.
        strandedLines(status) +
        `<div${place ? ' class="voyage-dots"' : ''}><span>${swatch}${esc(d.label)}<small class="text-muted">${features}</small></span>${where}</div>` +
        mode +
        weatherBlock(rec) +
        vesselGroup() +
        planLine() +
        placeBox(status, pos) +
        `<div class="voyage-skills">${worksRows(lists)}</div>` +
        lockedBlock(lists));
      settle(true);
    } catch (e) { log('here panel failed', e); }
  };
  /** The map page is the one open: the panel lives on it and is drawn only then. */
  const mapShown = () => { try { return game.openPage?.id === CARTOGRAPHY_PAGE; } catch { return true; } };
  /**
   * Draws the panel, then gives its titles Melvor's tooltips (build .160). Only while the map page is open (build
   * .481): on another page the panel is hidden, yet its layout reads made the open page lay out again, 32 ms a call on
   * the Bank while sailing. Opening the map draws it (onPageVisible below).
   */
  const render = () => {
    if (!mapShown()) return;
    drew = false;
    draw();
    if (!drew) return;
    try { state.tips?.apply(document.getElementById(PANEL_ID)); } catch (e) { log('tooltips failed', e); }
  };

  // Terrain line in the hex overview (selected hex).
  ctx.patch(HexOverviewElement, 'displayHex').after(function (_ret, hex) {
    try {
      let line = this.querySelector('.voyage-overview');
      if (line === null) {
        line = document.createElement('div');
        line.className = 'voyage-overview voyage-ui mt-1';
        this.poiInfo?.after(line) ?? this.append(line);
      }
      if (state.mode === 'dormant' || !hex.isFullySurveyed) { line.classList.add('d-none'); return; }
      const d = describe(state.recordAt(hex));
      const swatch = d.css ? `<span class="voyage-swatch" style="background:${d.css}"></span>` : '';
      const features = d.features.length > 0 ? ` <span class="text-muted">· ${esc(d.features.join(getLangString('MOD_VOY_GATE_LIST_SEP')))}</span>` : '';
      line.innerHTML = `${swatch}${esc(d.label)}${features}`;
      line.classList.remove('d-none');
    } catch (e) { log('overview line failed', e); }
  });

  // One draw per burst (build .481): a hex sailed called the listeners two or three times and the travel event once
  // more, each a full draw inside the tick; now they share one, after it.
  let renderQueued = false;
  const renderSoon = () => {
    if (renderQueued) return;
    renderQueued = true;
    setTimeout(() => { renderQueued = false; render(); }, 0);
  };
  // Through the portal: the panel reads the other map's ground, weather and Folks.
  try { state.mapSwitchHooks?.push(() => renderSoon()); } catch {}
  ctx.patch(Cartography, 'onPageVisible').after(() => { layoutDue = true; renderSoon(); });
  // A level gained can open a zoned skill here (build .280): Works and Locked follow at once.
  ctx.patch(Skill, 'onLevelUp').after(function () { try { if (state.zoneTable?.skills?.[this.id] !== undefined) renderSoon(); } catch {} });
  ctx.onCharacterLoaded(() => {
    try { game.cartography?.on('travel', renderSoon); } catch (e) { log('travel hook failed', e); }
  });
  state.listeners.push(renderSoon);
  // A language switch on the open map: the panel is drawn again in the new words, not at the next hex.
  state.onLanguage?.(renderSoon);
  // runLines: the haul's popup runs its long names as the panel does.
  return { render, runLines };
}
