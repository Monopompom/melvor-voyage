// The crew in the game (phase 6c): Folks who go along with you. They come aboard from within a hex, ride in your
// vessel's berths, eat from the stores and burn fuel like you, go hungry with you, and are put ashore to work where you
// stand. Worker Folks keeps them (travel 'with'); the rules are pure (src/crew-model.mjs).
//
// A crew Folk doesn't work and doesn't heal on the road (Worker Folks), and earns no Voyage XP. The crew changes only
// while you stand still: not under way on a voyage, not adrift.

// Modal buttons as the rest of Voyage's: confirm green, cancel blue outline.
const SWAL_CLASS = { popup: 'voyage-ui', confirmButton: 'btn btn-success m-1', cancelButton: 'btn btn-outline-info m-1' };

export function install(ctx, { state, CM, shipModel, terrainMod, helpLayout, menuPlace, log }) {
  const t = (key, vars) => (vars === undefined ? getLangString(key) : templateLangString(key, vars));
  const api = () => (state.folksGuarded ? state.folksApi?.() : undefined);
  const on = () => state.active?.() === true && api() !== undefined;
  // By map: a Folk ashore on the other map is out of reach, whatever the numbers say. A place saved with no map (an
  // older Worker Folks keeps none) is a world hex.
  const hexDistance = (a, b) => terrainMod.mapDist(a, b);

  /** The Folks with you, as Worker Folks views. */
  const list = () => (on() ? api().folks().filter((f) => f.travel === 'with') : []);
  /** A stowaway aboard (events.mjs) is no Folk yet, but it takes a berth and eats as a Newbie. */
  const stowaway = () => (on() ? state.events?.stowaway?.() : undefined);
  const count = () => list().length + (stowaway() === undefined ? 0 : 1);
  /** A passenger you carry (tasks.mjs, round 8): with or without Worker Folks, it takes a berth in every vessel. */
  const passenger = () => (state.tasks?.passenger?.() === undefined ? 0 : 1);
  /** Berths taken: the crew and a passenger. A passenger does not eat, so the crew's load leaves it out. */
  const taken = () => count() + passenger();
  /** The crew's load on the stores (crew-model crewLoad: food by rank, fuel shares, with their travel traits). */
  const load = () => { const s = stowaway(); return CM.crewLoad(s === undefined ? list() : [...list(), { tier: s.tier }], (f, on) => (f.id === undefined ? undefined : state.folkTraits?.effectsOf?.(f, on))); };
  /** Berths in a vessel kind ('boat' | 'ship'), 0 without it. */
  const berthsFor = (kind) => CM.berthsOf(state.ship?.vessel?.(kind)?.hull);
  /** The vessel you are in now, or undefined ashore. */
  const inVessel = () => state.ship?.inVessel?.();
  const atSea = () => shipModel.isSea(state.recordAt(state.position()));
  /** Folks standing within 1 hex who could come along, nearest first (not one walking alone, 6d). */
  const near = () => {
    const pos = state.position();
    if (!on() || pos === undefined) return [];
    return api().folks()
      .filter((f) => f.travel === 'idle' && f.place !== null && hexDistance(pos, f.place) <= 1)
      .sort((a, b) => hexDistance(pos, a.place) - hexDistance(pos, b.place) || a.slot - b.slot);
  };
  /** Why the crew can't change now, or undefined: under way on a voyage, or adrift. */
  const busy = () => {
    if (state.clock?.running?.() === true) return t('MOD_VOY_CREW_BUSY_VOYAGE');
    if (state.adrift?.isAdrift?.() === true) return t('MOD_VOY_CREW_BUSY_ADRIFT');
    return undefined;
  };
  /** Why this Folk can't come along now, or undefined. At sea it needs a free berth in the vessel you are in. */
  const comeRefusal = (id) => {
    const why = busy();
    if (why !== undefined) return why;
    const kind = inVessel();
    if (atSea() && kind !== undefined) {
      const berths = berthsFor(kind);
      if (taken() >= berths) return t(berths === 1 ? 'MOD_VOY_CREW_NO_BERTH_ONE' : 'MOD_VOY_CREW_NO_BERTH', { hull: state.ship.hullName(state.ship.vessel(kind)), berths: `${berths}` });
    }
    const f = api()?.folkById(id);
    if (f === undefined || f.travel !== 'idle') return '';
    // In its boat on the water (the Folk fleet): called in first.
    if (state.fleet?.atSea?.(f) === true) return t('MOD_VOY_FLEET_CALL_IN_FIRST', { name: f.name });
    return undefined;
  };
  const comeAlong = (id) => {
    if (!on()) return false;
    const why = comeRefusal(id);
    if (why !== undefined) { if (why !== '') notify(why, 'danger'); return false; }
    const f = api().folkById(id);
    if (!api().setTravel(id, 'with')) return false;
    log(`${f.name} comes along`);
    return true;
  };
  /**
   * Why no Folk can be put on your hex, or undefined: it is water. A port's own hex is often water in the table, with a
   * quay on it: a Folk stands there, and walks off it to land.
   */
  const waterRefusal = () => (atSea() && !shipModel.isPort(state.recordAt(state.position())) ? t('MOD_VOY_CREW_ASHORE_SEA') : undefined);
  /**
   * Why you can't put a Folk ashore here, or undefined: on land only (a coast hex, a port), not under way, and on the
   * Abyss only with a Worker Folks that keeps a place's map (state.folksMapOk): an older one saves a world-map hex, so
   * the Folk would land on the world map's twin hex. Without it the crew stays aboard there and works its duties.
   */
  const ashoreRefusal = () => busy() ?? (state.onAbyss?.() === true && state.folksMapOk?.() !== true ? t('MOD_VOY_ABYSS_FOLKS_WORLD', { home: state.abyss?.names?.().home ?? '' })
    : waterRefusal());
  /** Puts a Folk down on your hex, then on `skillId` (null: nothing yet). False when refused. */
  const putAshore = (id, skillId) => {
    const pos = state.position();
    if (!on() || pos === undefined) return false;
    const why = ashoreRefusal();
    if (why !== undefined) { notify(why, 'danger'); return false; }
    const f = api().folkById(id);
    if (f === undefined || f.travel !== 'with') return false;
    api().setTravel(id, 'idle');
    // Your hex on the map you are on: the Abyss's keeps its `m` (refused above without a Worker Folks that keeps it).
    api().setPlace(id, terrainMod.at(pos, state.mOf?.(pos)));
    log(`${f.name} put ashore at (${pos.q},${pos.r})`);
    if (skillId !== null && skillId !== undefined && !api().assign(id, skillId)) log(`${f.name}: ${skillId} refused here`);
    return true;
  };

  /**
   * Put ashore: a dialog with the work this hex allows (the skills a Folk can be given that aren't locked here), and
   * "Nothing yet". A skill another Folk holds says so: picking it moves that skill to this Folk, as the Worker box does.
   * `done` redraws the page.
   */
  const askAshore = (id, done) => {
    const f = on() ? api().folkById(id) : undefined;
    if (f === undefined || f.travel !== 'with') return;
    const why = ashoreRefusal();
    if (why !== undefined) { notify(why, 'danger'); return; }
    const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const holderName = (hid) => api().folkById(hid)?.name ?? '';
    const skills = api().skills().filter((sk) => state.skillLockedHere?.(sk.id) !== true && state.folkSkillAllowed?.(sk.id) !== false);
    // The work as every Voyage pick (build .367, the user: "unify dropdowns"): the game's dropdown, each skill with its icon.
    const choices = [{ value: '', label: t('MOD_VOY_CREW_WORK_NOTHING') },
      ...skills.map((sk) => ({
        value: sk.id,
        label: sk.holder === null || sk.holder === id ? sk.name : t('MOD_VOY_CREW_WORK_HELD', { skill: sk.name, name: holderName(sk.holder) }),
        media: (() => { try { return game.skills.getObjectByID(sk.id)?.media; } catch { return undefined; } })(),
      }))];
    // The Folk's portrait on top and the work pick in a band (build .386).
    const html = helpLayout.msgHtml([t('MOD_VOY_CREW_ASHORE_TEXT', { name: `<b>${esc(f.name)}</b>` })]) +
      `<div class="voyage-section voyage-crew-work mt-2"><div id="voyage-crew-work-label" class="font-w600 mb-1">${esc(t('MOD_VOY_CREW_WORK_LABEL'))}</div>` +
      `${helpLayout.pickHtml('voyage-crew-work', 'voyage-crew-work-label', choices, '')}</div>` +
      (skills.length === 0 ? `<small class="d-block text-muted mt-1">${esc(t('MOD_VOY_CREW_WORK_NONE'))}</small>` : '');
    SwalLocale.fire({
      didRender: state.popupDidRender,
      customClass: typeof createSwalCustomClass === 'function' ? createSwalCustomClass({ ...SWAL_CLASS, popup: 'voyage-ui voyage-popup-fit' }) : { ...SWAL_CLASS, popup: 'voyage-ui voyage-popup-fit' },
      title: t('MOD_VOY_CREW_ASHORE_TITLE'),
      html,
      ...(f.portrait ? { imageUrl: f.portrait, ...helpLayout.MSG_IMAGE } : {}),
      showCancelButton: true,
      confirmButtonText: t('MOD_VOY_CREW_ASHORE_BUTTON'),
      cancelButtonText: t('MOD_VOY_CREW_ASHORE_CANCEL'),
      didOpen: (el) => { helpLayout.bindPick(el, 'voyage-crew-work'); helpLayout.followMenus(Swal.getHtmlContainer(), menuPlace, log); },
      preConfirm: () => document.getElementById('voyage-crew-work')?.value ?? '',
    }).then((r) => {
      if (!r.isConfirmed) return;
      try { if (putAshore(id, r.value === '' ? null : r.value)) done?.(); } catch (e) { log('put ashore failed', e); }
    });
  };

  /** The first step of a move the crew has no berths for, or undefined. Checked before the stores (movePlayer). */
  const berthRefusal = (steps) => {
    const n = taken();
    // The stowaway takes a berth only in the vessel it hides in (build .386): a row ashore in the boat is not refused for
    // it. The crew and a passenger keep a berth each everywhere.
    const s = stowaway();
    const aboard = list().length + passenger();
    const inKind = (kind) => aboard + (s !== undefined && (s.v ?? 'ship') === kind ? 1 : 0);
    return n > 0 && Array.isArray(steps) ? CM.berthRefusal(steps, s === undefined ? n : inKind, berthsFor) : undefined;
  };
  /** The berth refusal in words: the plan block's verdict and a voyage's ending say it too. */
  const berthWhy = (r) => {
    const v = state.ship?.vessel?.(r.vessel);
    const hull = v == null ? t('MOD_VOY_SHIP_BOAT') : state.ship.hullName(v);
    // With a passenger aboard, the refusal names them apart from the Folks (who are the ones to put ashore).
    // One Folk is named alone ("your Folk", "put it ashore"), never "your 1 Folks".
    const crew = count();
    const keys = crew === 1
      ? ['MOD_VOY_CREW_REFUSE_BERTHS_SOLO', 'MOD_VOY_CREW_REFUSE_BERTHS_ONE_SOLO', 'MOD_VOY_CREW_REFUSE_BERTHS_PASS_SOLO', 'MOD_VOY_CREW_REFUSE_BERTHS_ONE_PASS_SOLO']
      : ['MOD_VOY_CREW_REFUSE_BERTHS', 'MOD_VOY_CREW_REFUSE_BERTHS_ONE', 'MOD_VOY_CREW_REFUSE_BERTHS_PASS', 'MOD_VOY_CREW_REFUSE_BERTHS_ONE_PASS'];
    const key = keys[(passenger() > 0 ? 2 : 0) + (r.berths === 1 ? 1 : 0)];
    return t(key, { hull, berths: `${r.berths}`, crew: `${crew}` });
  };
  const refuseBerths = (r) => notify(berthWhy(r), 'danger');
  /** After a move landed: every hungry step costs each Folk with you a tenth of its max HP; hunger can kill. */
  const afterMove = (steps) => {
    if (!on() || !Array.isArray(steps)) return;
    const hungry = steps.filter((s) => s.hungry === true).length;
    if (hungry === 0) return;
    for (const f of list()) {
      const each = CM.hungerDamage(f.maxHp);
      const r = api().hurt(f.id, each * hungry, { cause: 'hunger' });
      if (r === undefined) continue;
      log(`${f.name} goes hungry for ${hungry} hex(es): -${each * hungry} HP${r.dead ? ', died' : ''}`);
      if (!r.dead) notify(t('MOD_VOY_CREW_HUNGRY', { name: f.name, hp: numberWithCommas(each * hungry) }), 'warning');
    }
  };

  const notify = (text, kind) => {
    try {
      if (kind === 'danger') game.notifications.createErrorNotification('voyage:crew', text);
      else game.notifications.createInfoNotification('voyage:crew', text, ctx.getResourceUrl('assets/icon.svg'));
    } catch {}
  };

  const out = { list, count, taken, load, berthsFor, inVessel, near, busy, comeRefusal, comeAlong, ashoreRefusal, waterRefusal, putAshore, askAshore, berthRefusal, berthWhy, refuseBerths, afterMove };
  state.crew = out;
  return out;
}
