// Worker Folks: Hiring's API (mod.api.worker_folks), read by Voyage for phase 6. Voyage drives Folks only through an
// API it knows: an older Worker Folks (none, or a lower version) is left alone, said once in the console.

// The Courier job's id, as courier-model.mjs names it. A mod's modules come in through ctx.loadModule and can't import
// each other by a relative path (the game then skips the whole mod), so it is written here; a test keeps both equal.
export const COURIER_JOB = 'voyage:Courier';

/** The lowest Worker Folks API version Voyage drives (6a: guards, places, events; 6b: workerOf, location text; 6c: skills, assign, hurt). */
export const FOLKS_API_MIN = 3;

/**
 * The Worker Folks API that keeps a Folk's map with its place (v17: `{ q, r, m: 'abyss' }` on the Abyss). Below it a
 * Folk's place is always a world-map hex, so no Folk is put down, walked or routed on the Abyss. The one number every
 * module reads, through folksMapOk.
 */
export const FOLKS_MAP_API = 17;
/** True when this Worker Folks API keeps a place's map: Folks may live and work on the Abyss. */
export const folksMapOk = (api) => api !== undefined && api !== null && typeof api.version === 'number' && api.version >= FOLKS_MAP_API;

/** The API when it is there and new enough, else undefined. `warn` is told once why an older one is skipped. */
// The game declares `mod` with a top-level let: a global name, but not a property of globalThis (build .314 check).
const gameMods = () => (typeof mod === 'undefined' ? undefined : mod);

export function folksApi({ mods = gameMods(), warn = () => {} } = {}) {
  let api;
  try { api = mods?.api?.worker_folks; } catch { return undefined; }
  if (api === undefined || api === null || typeof api !== 'object') return undefined;
  if (typeof api.version !== 'number' || api.version < FOLKS_API_MIN) {
    warn(`Worker Folks API ${api.version ?? '(none)'} is older than ${FOLKS_API_MIN}: Folks stay as they are`);
    return undefined;
  }
  if (typeof api.registerGuard !== 'function') return undefined;
  return api;
}

/** A Folk's rank as Worker Folks names it (Trainee … Foreman); the tier id where its texts aren't loaded. */
export function rankName(tier) {
  const key = `MOD_WF_ROLE_${tier}`;
  try { const s = getLangString(key); return typeof s === 'string' && s !== '' && !s.includes(key) ? s : tier; } catch { return tier; }
}

const FOLK_STATUS = { idle: 'MOD_VOY_PANEL_FOLK_IDLE', strike: 'MOD_VOY_PANEL_FOLK_STRIKE', cooldown: 'MOD_VOY_PANEL_FOLK_REST', debt: 'MOD_VOY_PANEL_FOLK_DEBT' };
/**
 * What a Folk is doing, in a word or two: Courier, Walking alone, Idle, On strike, Resting, Owes wages, or its skill's
 * name. A courier or a walker has no skill and reads as idle to Worker Folks, but it is on the road, a band's stop
 * included (Sitting 4, 25 Nov 2026: a held courier showed "Idle").
 */
export function folkDoing(f) {
  try {
    if (f.job === COURIER_JOB) return getLangString('MOD_VOY_COURIER_JOB');
    if (f.travel === 'walking') return getLangString('MOD_VOY_WALK_HEAD');
    const key = FOLK_STATUS[f.status];
    if (key !== undefined) return getLangString(key);
    return game.skills.getObjectByID(f.skillId ?? '')?.name ?? getLangString('MOD_VOY_PANEL_FOLK_IDLE');
  } catch { return ''; }
}
