// Crew duties (round 7), game side. Each duty is a Worker Folks job (API v11 registerJob) that `travels` with its Folk
// and, from API v15, `learnsOnlyWorking`: a Shift Slot and the tier wage always (in port and ashore too), Hiring XP and
// mastery only while you sail with it aboard. Only a Folk with you (travel 'with') takes one, and only while no voyage
// is under way; putting it ashore ends its duty. What a duty does is read from the voyage's terms (fittings.mjs).
// The rules are in duties-model.mjs.

const JOBS_API = 11;
const LEARNS_API = 15;

export function install(ctx, { state, D, log }) {
  const t = (key, vars) => (vars === undefined ? getLangString(key) : templateLangString(key, vars));
  const raw = () => { try { return state.folksApi?.(); } catch { return undefined; } };
  const folks = () => { const a = raw(); return a !== undefined && a.version >= JOBS_API && typeof a.registerJob === 'function' ? a : undefined; };
  const crew = () => state.crew?.list?.() ?? [];
  const dutyOf = (f) => D.dutyOfJob(f?.job ?? null);
  const running = () => state.clock?.running?.() === true;
  const levelOf = (skillId) => { try { return game.skills.getObjectByID(skillId)?.level ?? 0; } catch { return 0; } };
  const skillName = (skillId) => { try { return game.skills.getObjectByID(skillId)?.name ?? skillId; } catch { return skillId; } };
  const dutyName = (d) => t(`MOD_VOY_DUTY_${d.toUpperCase()}`);

  /** { ok, needs } for the duty's skill: Worker Folks' answer (API v15 knows Ranged), else its table here. */
  const qual = (f, duty) => {
    const a = folks();
    const skillId = D.DUTIES[duty].skill;
    let q;
    try { q = a?.qualifies?.(f.id, skillId); } catch { q = undefined; }
    if (q !== undefined) return q;
    // Before v15 Worker Folks can't answer for a combat skill: its own table, without the Union Charter's tier off.
    if (game.skills.getObjectByID(skillId) === undefined) return undefined;
    return D.qualifyFallback(f.tier, f.mastery, levelOf(skillId));
  };
  /** The vessel you are in and whether a voyage carries you now (a duty learns only then). */
  const where = () => {
    const kind = state.ship?.inVessel?.();
    const v = kind === undefined ? undefined : state.ship?.vessel?.(kind);
    return { kind, hull: v?.hull, aboard: v != null, sailing: v != null && running() };
  };

  /** Why this Folk can't take the duty now, as text ('' when it can). */
  const refusalText = (f, duty) => {
    const q = qual(f, duty);
    const key = D.dutyRefusal({ folk: f, duty, underWay: running(), qual: q });
    if (key === '') return '';
    if (key === 'qualify') return t('MOD_VOY_DUTY_WHY_QUALIFY', { name: f.name, level: `${q?.needs ?? ''}`, skill: skillName(D.DUTIES[duty].skill) });
    if (key === 'notCrew') return t('MOD_VOY_DUTY_WHY_CREW', { name: f.name });
    if (key === 'underway') return t('MOD_VOY_DUTY_WHY_UNDERWAY');
    if (key === 'strike') return t('MOD_VOY_DUTY_WHY_STRIKE', { name: f.name });
    if (key === 'cooldown') return t('MOD_VOY_DUTY_WHY_COOLDOWN', { name: f.name });
    if (key === 'elder') return t('MOD_VOY_DUTY_WHY_ELDER', { name: f.name });
    return t('MOD_VOY_DUTY_WHY_CREW', { name: f?.name ?? '' });
  };
  /** What the duty does at a step, one line (the card, the Crew block, the picker): fit-ui.mjs writes it. */
  const effectLine = (duty, step) => state.fitUi?.dutyLine?.(duty, step) ?? dutyName(duty);

  // ---- the jobs ---------------------------------------------------------------------------------------------------
  const work = (duty) => (f) => {
    const w = where();
    const wait = D.dutyWait({ duty, sailing: w.sailing, aboard: w.aboard, hull: w.hull });
    return wait === '' ? '' : t(`MOD_VOY_DUTY_WAIT_${wait.toUpperCase()}`, { name: f?.name ?? '' });
  };
  let registered = false;
  const register = () => {
    if (registered) return;
    const a = folks();
    if (a === undefined) return;
    try {
      for (const duty of D.DUTY_IDS) {
        a.registerJob({
          id: D.jobIdOf(duty),
          name: () => dutyName(duty),
          media: () => ctx.getResourceUrl(`assets/${MEDIA[duty]}`),
          everyMs: () => D.LOOK_MS,
          work: work(duty),
          unlocked: () => state.active?.() === true,
          lockText: () => t('MOD_VOY_DUTY_LOCK'),
          refusal: (f) => refusalText(f, duty),
          describe: (f) => [effectLine(duty, D.rankOf(f.tier, f.mastery))],
          effects: (f) => [effectLine(duty, D.rankOf(f.tier, f.mastery))],
          working: (f) => t('MOD_VOY_DUTY_WORKING', { duty: dutyName(duty) }),
          travels: true,
          learnsOnlyWorking: true,
        });
      }
      registered = true;
      // Put ashore (or sent walking), a Folk leaves its duty: a duty is work aboard.
      a.on('folkMoved', ({ folk }) => {
        try { if (folk?.travel !== 'with' && dutyOf(folk) !== undefined) a.setJob(folk.id, null); } catch (e) { log('duty move failed', e); }
      });
      // A Folk that dies or is let go on the way takes its duty out of the voyage from the next hex.
      for (const gone of ['folkDied', 'folkFired']) a.on(gone, ({ folk }) => { try { if (folk?.id !== undefined) state.fittings?.forget?.(folk.id); } catch (e) { log('duty not taken out', e); } });
      log(`crew duties registered${a.version >= LEARNS_API ? '' : ' (Worker Folks before API v15: a duty also learns in port)'}`);
    } catch (e) { console.error('[Voyage] the crew duties failed to register', e); }
  };
  ctx.onCharacterSelectionLoaded(register);
  ctx.onCharacterLoaded(register);

  // ---- what the rest reads ----------------------------------------------------------------------------------------
  /** The crew with their duties, for the terms and the Crew block. */
  const crewDuties = () => crew().map((f) => ({ id: f.id, name: f.name, tier: f.tier, mastery: f.mastery, duty: dutyOf(f), working: f.status === 'working', status: f.status }));
  const api = {
    usable: () => folks() !== undefined && registered,
    learnsOnlyWorking: () => (folks()?.version ?? 0) >= LEARNS_API,
    dutyOf,
    crewDuties,
    /** The duties worked in a vessel of this hull now (duties-model dutiesIn). */
    dutiesIn: (hull) => D.dutiesIn(crewDuties(), hull),
    refusalText,
    effectLine,
    dutyName,
    rankOf: (f) => D.rankOf(f.tier, f.mastery),
    worksIn: D.worksIn,
    /** Gives the Folk a duty (null: none), Worker Folks' own refusals included. */
    set: (id, duty) => {
      const a = folks();
      const f = a?.folkById?.(id);
      if (a === undefined || f === undefined) return false;
      if (duty !== null) {
        const why = refusalText(f, duty);
        if (why !== '') { try { game.notifications.createErrorNotification('voyage:duty', why); } catch {} return false; }
        // One Folk a duty: whoever held it is Carried from now on.
        for (const o of crew()) if (o.id !== id && dutyOf(o) === duty) { try { a.setJob(o.id, null); } catch (e) { log('duty hand-over failed', e); } }
      }
      const ok = a.setJob(id, duty === null ? null : D.jobIdOf(duty)) === true;
      if (ok) { log(`${f.name} duty → ${duty ?? 'none'}`); try { state.onSettingsChange?.(); } catch {} }
      // The Guide's "Ship and crew" page, the first time a Folk takes a duty.
      if (ok && duty !== null) { try { state.journal?.learn?.('shipcrew'); } catch {} }
      return ok;
    },
    media: (duty) => ctx.getResourceUrl(`assets/${MEDIA[duty]}`),
  };
  state.duties = api;
  return api;
}

/** Each duty's badge. */
const MEDIA = { cook: 'duty_cook.webp', navigator: 'duty_navigator.webp', lookout: 'duty_lookout.webp', gunner: 'duty_gunner.webp', bosun: 'duty_bosun.webp' };
