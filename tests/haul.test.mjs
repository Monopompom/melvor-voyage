// The haul in the game (src/haul.mjs) against a fake Worker Folks API 10: the bank-access hook, collecting within a hex
// after a move, a Folk's room emptied when it comes aboard, the setting turning it off, and an older API left alone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as H from '../src/haul-model.mjs';
import * as rules from '../src/rules.mjs';
import { install } from '../src/haul.mjs';

globalThis.getLangString = (k) => k;
globalThis.templateLangString = (k, v) => `${k} ${JSON.stringify(v)}`;
globalThis.OfflineProgressElement = class { setMessages() {} };
const notes = [];
globalThis.game = {
  _isInOnlineLoop: true,
  gp: { id: 'melvorD:GP' },
  items: { getObjectByID: (id) => ({ name: id }) },
  currencies: { getObjectByID: (id) => (id === 'melvorD:GP' ? globalThis.game.gp : { name: id }) },
  notifications: { createInfoNotification: (k, text) => notes.push(['info', text]), createErrorNotification: (k, text) => notes.push(['error', text]) },
};

const recs = new Map([
  ['0,0', { q: 0, r: 0, t: 'mountain', f: ['rocky'] }],
  ['1,0', { q: 1, r: 0, t: 'mountain', f: [] }],
  ['5,0', { q: 5, r: 0, t: 'beach', f: ['port'] }],
  ['6,0', { q: 6, r: 0, t: 'beach', f: [] }],
]);
// A hex on the Abyss carries m: 'abyss'; a Folk's saved place never does (a world hex), so the two are never near.
const mapOf = (x) => (x?.m === 'abyss' ? 'abyss' : undefined);
const terrainMod = { hexDistance: (a, b) => Math.abs(a.q - b.q) + Math.abs(a.r - b.r), mapDist: (a, b) => (mapOf(a) !== mapOf(b) ? Infinity : Math.abs(a.q - b.q) + Math.abs(a.r - b.r)) };

function fakeFolks(version = 10) {
  const listeners = {};
  const calls = [];
  const folks = [
    { id: 'a', name: 'Ada', slot: 0, travel: 'idle', place: { q: 1, r: 0 } },
    { id: 'b', name: 'Bo', slot: 1, travel: 'idle', place: { q: 6, r: 0 } },
  ];
  const rooms = { a: { sizeMs: 7_200_000, usedMs: 3_600_000, haul: [{ itemId: 'Iron_Ore', qty: 50, ms: 1 }], stock: [], town: [], purse: [{ currencyId: 'melvorD:GP', amount: 300 }], state: 'ok', access: 'room' } };
  const api = {
    version,
    hook: undefined,
    folks: () => folks.map((f) => ({ ...f })),
    folkById: (id) => folks.find((f) => f.id === id),
    on: (name, fn) => { (listeners[name] ??= []).push(fn); },
    registerBankAccess: (fn) => { api.hook = fn; calls.push('register'); return () => { api.hook = undefined; }; },
    refreshBankAccess: (id) => calls.push(id === undefined ? 'refresh' : `refresh:${id}`),
    room: (id) => rooms[id],
    collect: (id) => { calls.push(`collect:${id}`); const r = rooms[id]; const out = { items: r.haul.map((s) => ({ itemId: s.itemId, qty: s.qty })), left: [], purse: r.purse }; rooms[id] = { ...r, haul: [], purse: [] }; return out; },
    restockPlan: () => ({ items: [], freeMs: 0, actions: 0 }),
    restock: () => ({ ok: false, why: 'noInputs' }),
    emptyToBank: (id) => { calls.push(`empty:${id ?? 'all'}`); return id === undefined ? [{ id: 'a', items: [{ itemId: 'Logs', qty: 5 }], left: [], purse: [] }, { id: 'b', items: [], left: [], purse: [] }] : { items: [{ itemId: 'Iron_Ore', qty: 5 }], left: [], purse: [] }; },
  };
  const emit = (name, payload) => (listeners[name] ?? []).forEach((fn) => fn(payload));
  return { api, calls, folks, emit, rooms };
}

function setup(fake, { haulSetting = true } = {}) {
  const loaded = [];
  const charLoaded = [];
  const settings = { haul: () => haulSetting };
  const state = {
    folksGuarded: true,
    folksApi: () => fake.api,
    active: () => true,
    settings,
    listeners: [],
    pos: { q: 0, r: 0 },
    position() { return this.pos; },
    mOf: mapOf,
    shownMap: undefined,
    mapM() { return this.shownMap; },
    recordAt: (p) => recs.get(`${p.q},${p.r}`),
    terrain: { neighbours: (q, r) => [recs.get(`${q - 1},${r}`), recs.get(`${q + 1},${r}`)].filter(Boolean) },
    overlay: { folksChanged: () => {} },
    settingAdds: 0,
    addHaulSetting() { this.settingAdds += 1; },
  };
  const ctx = { patch: () => ({ after: () => {} }), onModsLoaded: (fn) => loaded.push(fn), onCharacterLoaded: (fn) => charLoaded.push(fn), getResourceUrl: (p) => p };
  const out = install(ctx, { state, H, rules, terrainMod, shortNumber: (n) => `${n}`, decimal: (n) => `${n}`, log: () => {} });
  loaded.forEach((fn) => fn());
  return { out, state, settings };
}

test('Voyage registers the bank-access hook and its switch; a Folk in the wild uses its room, one next to a port the bank', () => {
  const fake = fakeFolks();
  const { state } = setup(fake);
  assert.ok(fake.calls.includes('register'));
  assert.equal(state.settingAdds, 1, 'its switch shows in Mod Settings');
  assert.equal(fake.api.hook({ id: 'a', travel: 'idle', place: { q: 1, r: 0 } }), 'room');
  assert.equal(fake.api.hook({ id: 'b', travel: 'idle', place: { q: 6, r: 0 } }), 'bank', 'next to the port');
  assert.equal(fake.api.hook({ id: 'a', travel: 'with', place: null }), 'bank');
});

test('a move that lands within a hex of a Folk collects its haul and purse, said in one notice', () => {
  const fake = fakeFolks();
  const { out } = setup(fake);
  notes.length = 0;
  out.afterMove();
  assert.deepEqual(fake.calls.filter((c) => c.startsWith('collect')), ['collect:a']);
  assert.equal(notes.length, 1);
  assert.match(notes[0][1], /MOD_VOY_HAUL_IN/);
  out.afterMove();
  assert.deepEqual(fake.calls.filter((c) => c.startsWith('collect')), ['collect:a'], 'nothing left to collect');
});

test('a Folk coming aboard empties its room to the bank; one walking keeps it', () => {
  const fake = fakeFolks();
  setup(fake);
  fake.emit('folkAssigned', { folk: { id: 'a', travel: 'idle', place: { q: 1, r: 0 } } });
  fake.emit('folkMoved', { folk: { id: 'a', name: 'Ada', travel: 'walking', place: { q: 1, r: 0 } } });
  assert.ok(!fake.calls.includes('empty:a'), 'a walk takes the room along');
  fake.emit('folkMoved', { folk: { id: 'a', name: 'Ada', travel: 'with', place: null } });
  assert.ok(fake.calls.includes('empty:a'));
});

test('a walking Folk answers its room on the road, joins no tent depot, and empties on reaching a bank place', () => {
  const fake = fakeFolks();
  fake.api.registerDepot = () => true;
  fake.api.depot = () => ({ state: 'ok', haul: [], stock: [], purse: [] });
  const { out, state } = setup(fake);
  state.outposts = { list: () => [{ key: 'camp', name: 'Camp', q: 1, r: 0 }] };
  out.syncDepots();
  assert.deepEqual(fake.api.hook({ id: 'a', travel: 'idle', place: { q: 1, r: 0 } }), { access: 'room', depot: 'camp' }, 'standing by the tent');
  assert.equal(fake.api.hook({ id: 'a', travel: 'walking', place: { q: 1, r: 0 } }), 'room', 'passing the tent');
  assert.equal(fake.api.hook({ id: 'a', travel: 'walking', place: { q: 6, r: 0 } }), 'room', 'passing a port');
  fake.emit('folkAssigned', { folk: { id: 'a', travel: 'walking', place: { q: 1, r: 0 } } });
  fake.emit('folkMoved', { folk: { id: 'a', name: 'Ada', travel: 'walking', place: { q: 6, r: 0 } } });
  assert.ok(!fake.calls.includes('empty:a'), 'walking past keeps it');
  fake.emit('folkMoved', { folk: { id: 'a', name: 'Ada', travel: 'idle', place: { q: 6, r: 0 } } });
  assert.ok(fake.calls.includes('empty:a'), 'arrived at the port');
});

test('a walking Folk with a full room reads no stop word: it is on the road, not stopped', () => {
  const fake = fakeFolks();
  fake.rooms.a = { ...fake.rooms.a, state: 'full' };
  const { out } = setup(fake);
  assert.equal(out.folkWord({ id: 'a', travel: 'idle' }), 'MOD_VOY_HAUL_STATE_FULL');
  assert.equal(out.folkWord({ id: 'a', travel: 'walking' }), '');
});

test('turning the setting off refreshes the access and empties every room; the hook then answers the bank', () => {
  const fake = fakeFolks();
  let on = true;
  const { state, settings } = setup(fake);
  settings.haul = () => on;
  state.listeners.forEach((fn) => fn());
  on = false;
  state.listeners.forEach((fn) => fn());
  assert.ok(fake.calls.includes('refresh'));
  assert.ok(fake.calls.includes('empty:all'));
  assert.equal(fake.api.hook({ id: 'a', travel: 'idle', place: { q: 1, r: 0 } }), 'bank');
  assert.match(notes.at(-1)[1], /MOD_VOY_HAUL_EMPTIED_ONE [^,]*Ada/, 'one Folk gave something: named');
});

test('a Worker Folks older than 10 is left alone: no hook, no switch, nothing collected, no panel rows', () => {
  const fake = fakeFolks(9);
  const { out, state } = setup(fake);
  assert.equal(fake.api.hook, undefined);
  assert.equal(state.settingAdds, 0, 'no switch that would do nothing');
  out.afterMove();
  assert.ok(!fake.calls.some((c) => c.startsWith('collect')));
  assert.equal(out.panelHtml(), '');
});

test('the map marks a hex whose Folk stopped full; the tooltip word says so', () => {
  const fake = fakeFolks();
  const { out } = setup(fake);
  fake.rooms.a = { ...fake.rooms.a, state: 'full' };
  assert.equal(out.markAt(1, 0), 'full');
  assert.equal(out.markAt(6, 0), undefined);
  assert.equal(out.folkWord({ id: 'a' }), 'MOD_VOY_HAUL_STATE_FULL');
});

test('standing by a working Folk collects each new stack quietly; arriving says what came in', async () => {
  const fake = fakeFolks();
  const { out } = setup(fake);
  notes.length = 0;
  fake.emit('roomChanged', { folk: { id: 'a', name: 'Ada', travel: 'idle', place: { q: 1, r: 0 } } });
  await Promise.resolve();
  assert.deepEqual(fake.calls.filter((c) => c.startsWith('collect')), ['collect:a']);
  assert.equal(notes.length, 0, 'no notice for a stack collected while you stand there');
  fake.rooms.a = { ...fake.rooms.a, haul: [{ itemId: 'Iron_Ore', qty: 4, ms: 1 }] };
  out.afterMove();
  assert.equal(notes.length, 1);
});

test('offline, every collection becomes one Welcome Back line, the Folk named once', () => {
  const fake = fakeFolks();
  const { out, state } = setup(fake);
  let shown;
  game._isInOnlineLoop = false;
  try {
    out.afterMove();
    fake.rooms.a = { ...fake.rooms.a, haul: [{ itemId: 'Iron_Ore', qty: 7, ms: 1 }] };
    out.afterMove();
    shown = state.awayTellers.flatMap((f) => f());
  } finally { game._isInOnlineLoop = true; }
  assert.equal(shown.length, 1);
  assert.match(shown[0], /MOD_VOY_HAUL_IN/);
  assert.match(shown[0], /<span class="voyage-keep voyage-haul-piece"><span class="text-success">57<\/span> Iron_Ore<\/span>/, 'both collections summed, the amount green, the piece kept whole');
  assert.match(shown[0], /MOD_VOY_HAUL_FROM_ONE/);
});

test('up to three Folks within reach get their rows in the panel; more, one row says how many and how many stopped', () => {
  const fake = fakeFolks();
  const { out } = setup(fake);
  fake.api.restockPlan = () => ({ items: [{ itemId: 'Raw_Shrimp', qty: 10 }], freeMs: 1, actions: 10 });
  const rowsOf = (html) => (html.match(/voyage-haul-row"/g) ?? []).length;
  assert.equal(out.rows, 3);
  assert.equal(rowsOf(out.panelHtml()), 1);
  assert.match(out.panelHtml(), /voyage-haul-rows voyage-haul-b"/, 'a Restock column; no stop word, no column for it');
  for (const id of ['c', 'd']) {
    fake.folks.push({ id, name: id.toUpperCase(), slot: 2, travel: 'idle', place: { q: 0, r: 0 } });
    fake.rooms[id] = { ...fake.rooms.a, state: id === 'c' ? 'dry' : 'ok' };
  }
  assert.equal(rowsOf(out.panelHtml()), 3);
  assert.match(out.panelHtml(), /voyage-haul-w/, 'a stop word in one row: every row keeps its column');
  fake.folks.push({ id: 'e', name: 'E', slot: 3, travel: 'idle', place: { q: 1, r: 0 } });
  fake.rooms.e = { ...fake.rooms.a, state: 'full' };
  const sum = out.panelHtml();
  assert.equal(rowsOf(sum), 0);
  assert.match(sum, /MOD_VOY_HAUL_SUM [^<]*4/);
  assert.match(sum, /MOD_VOY_HAUL_SUM_STOPPED [^<]*2/);
  assert.match(sum, /data-haul-act="open"/);
});

test('the haul names the Folks its rows show, so the Folks here row can leave them out; a row tells rank and work', () => {
  const fake = fakeFolks();
  const { out, state } = setup(fake);
  assert.deepEqual(out.listed(), ['a'], 'Ada works from her room within reach; Bo is far');
  state.rankName = (n) => `rank${n}`;
  state.folkDoing = () => 'Mining';
  fake.folks[0].tier = 2;
  assert.match(out.panelHtml(), /title="MOD_VOY_PAREN [^"]*Ada[^"]*MOD_VOY_PANEL_FOLK_WHAT [^"]*rank2[^"]*Mining/);
  fake.rooms.a = { ...fake.rooms.a, access: 'bank' };
  assert.deepEqual(out.listed(), [], 'one working from the bank is not in the rows');
});

test('tent depots (API v11): registered while the haul applies, named in the hook, collected near you, dropped when struck', () => {
  const fake = fakeFolks(11);
  const depots = new Map();
  Object.assign(fake.api, {
    registerDepot: (id, opts) => { fake.calls.push(`depot+:${id}:${opts.hours}`); depots.set(id, { haul: [{ itemId: 'Coal_Ore', qty: 7, ms: 1 }], purse: [] }); return true; },
    dropDepot: (id) => { fake.calls.push(`depot-:${id}`); depots.delete(id); return { items: [{ itemId: 'Coal_Ore', qty: 7 }], left: [], purse: [] }; },
    depot: (id) => { const d = depots.get(id); return d === undefined ? undefined : { id, name: 'T', sizeMs: 172_800_000, usedMs: 3_600_000, haul: d.haul, stock: [], members: ['a'], state: 'ok' }; },
    collectDepot: (id) => { fake.calls.push(`depotc:${id}`); const d = depots.get(id); const out = { items: d.haul.map((s) => ({ itemId: s.itemId, qty: s.qty })), left: [], purse: [] }; d.haul = []; return out; },
  });
  const tents = [{ key: '1,0', q: 1, r: 0, name: 'Camp' }];
  const { out, state } = setup(fake);
  state.outposts = { list: () => tents.map((x) => ({ ...x })) };
  state.listeners.forEach((fn) => fn()); // the load's settings change
  assert.ok(fake.calls.includes('depot+:1,0:48'));
  assert.deepEqual(fake.api.hook({ id: 'a', travel: 'idle', place: { q: 1, r: 0 } }), { access: 'room', depot: '1,0' });
  assert.equal(fake.api.hook({ id: 'b', travel: 'idle', place: { q: 6, r: 0 } }), 'bank', 'by the port: the bank, no depot');
  // Standing within a hex: the depot is collected with Ada's room, one notice.
  notes.length = 0;
  out.afterMove();
  assert.ok(fake.calls.includes('depotc:1,0'));
  assert.equal(notes.filter(([k]) => k === 'info').length, 1);
  assert.match(notes[0][1], /MOD_VOY_DEPOT_FROM_ONE/, 'the depot named beside Ada, not counted as a Folk');
  // Struck: dropped to the bank, said; Ada works from her own room again.
  tents.length = 0;
  notes.length = 0;
  out.syncDepots();
  assert.ok(fake.calls.includes('depot-:1,0'));
  assert.match(notes[0][1], /MOD_VOY_DEPOT_EMPTIED/);
  assert.equal(fake.api.hook({ id: 'a', travel: 'idle', place: { q: 1, r: 0 } }), 'room');
  // The haul off drops every depot.
  tents.push({ key: '1,0', q: 1, r: 0, name: 'Camp' });
  out.syncDepots();
  state.settings.haul = () => false;
  state.listeners.forEach((fn) => fn());
  assert.equal(fake.calls.filter((c) => c === 'depot-:1,0').length, 2);
});

test('on load, before offline progress: the tents registered and every answer asked again once Voyage is ready', () => {
  const fake = fakeFolks(11);
  Object.assign(fake.api, {
    registerDepot: (id, opts) => { fake.calls.push(`depot+:${id}:${opts.hours}`); return true; },
    dropDepot: () => ({ items: [], left: [], purse: [] }),
    depot: (id) => ({ id, name: 'Camp', sizeMs: 172_800_000, usedMs: 0, haul: [], stock: [], members: [], state: 'ok' }),
  });
  let ready = false;
  const { out, state } = setup(fake);
  state.active = () => ready;
  state.outposts = { list: () => [{ key: '1,0', q: 1, r: 0, name: 'Camp' }] };
  // Still loading: the hook answers the bank, nothing is registered.
  assert.equal(fake.api.hook({ id: 'a', travel: 'idle', place: { q: 1, r: 0 } }), 'bank');
  out.syncDepots();
  assert.ok(!fake.calls.some((c) => c.startsWith('depot+')));
  // The table checked: loaded() registers the tent and asks every answer again, with no settings change.
  ready = true;
  fake.calls.length = 0;
  out.loaded();
  assert.deepEqual(fake.calls.filter((c) => c.startsWith('depot+')), ['depot+:1,0:48']);
  assert.ok(fake.calls.includes('refresh'));
  assert.deepEqual(fake.api.hook({ id: 'a', travel: 'idle', place: { q: 1, r: 0 } }), { access: 'room', depot: '1,0' });
});

test('a settings change while Voyage is still loading empties nothing: a reload leaves every haul where it is', () => {
  const fake = fakeFolks(11);
  const { state } = setup(fake);
  let stoodDown = 0;
  state.couriers = { standDown: () => { stoodDown += 1; } };
  const active = state.active;
  state.mode = 'dormant';
  state.active = () => false;
  fake.calls.length = 0;
  state.listeners.forEach((fn) => fn());
  assert.ok(!fake.calls.some((c) => c.startsWith('empty:')), 'no room emptied');
  assert.equal(stoodDown, 0, 'no courier taken off its job');
  state.mode = 'strict';
  state.active = active;
  state.listeners.forEach((fn) => fn());
  assert.ok(!fake.calls.some((c) => c.startsWith('empty:')), 'the rules coming up empties nothing either');
  state.settings.haul = () => false;
  state.listeners.forEach((fn) => fn());
  assert.ok(fake.calls.includes('empty:all'), 'a real switch-off still empties');
  assert.equal(stoodDown, 1, 'and takes couriers off first');
});

test('the Abyss: you there are never near a Folk at home, whatever the numbers; the map marks only its own Folks', () => {
  const fake = fakeFolks();
  const { out, state } = setup(fake);
  state.pos = { q: 1, r: 0, m: 'abyss' };
  state.shownMap = 'abyss';
  out.afterMove();
  assert.deepEqual(fake.calls.filter((c) => c.startsWith('collect')), [], 'nothing collected across the maps');
  assert.equal(out.panelHtml(), '', 'no rows for the Folks at home');
  fake.rooms.a = { ...fake.rooms.a, state: 'full' };
  assert.equal(out.markAt(1, 0), undefined, 'the Abyss hex at the same numbers has no Folk');
  assert.equal(out.markAt(1, 0, undefined), 'full', 'asked for the world map');
  state.pos = { q: 0, r: 0 };
  state.shownMap = undefined;
  out.afterMove();
  assert.deepEqual(fake.calls.filter((c) => c.startsWith('collect')), ['collect:a'], 'back home, it collects as before');
});

test('a Folk given a skill has its bank access asked again, though no move was told', () => {
  const fake = fakeFolks();
  setup(fake);
  fake.emit('folkAssigned', { folk: fake.folks[0], previous: null, skillId: 'sk' });
  assert.ok(fake.calls.includes('refresh:a'));
  fake.calls.length = 0;
  fake.emit('folkAssigned', { folk: fake.folks[0], previous: 'sk', skillId: null });
  assert.ok(!fake.calls.includes('refresh:a'), 'a stop changes no place');
  // A courier picked on its road, on the hex you stand on: it was answered as walking.
  fake.emit('folkAssigned', { folk: fake.folks[0], previous: 'voyage:Courier', skillId: 'sk' });
  assert.ok(fake.calls.includes('refresh:a'), 'a courier too');
});

test('a supplier on a carried line is left to its courier, and collected while that courier is off the job', () => {
  const fake = fakeFolks();
  const { out, state } = setup(fake);
  fake.folks[0].supplies = 'b';
  let onJob = true;
  state.couriers = { carries: () => true, fetches: () => onJob };
  out.afterMove();
  assert.deepEqual(fake.calls.filter((c) => c.startsWith('collect')), []);
  onJob = false;
  out.afterMove();
  assert.deepEqual(fake.calls.filter((c) => c.startsWith('collect')), ['collect:a']);
});

test('goods a courier could not unload are told once on the Welcome Back, and not at all once they went in', () => {
  const { out, state } = setup(fakeFolks());
  game._isInOnlineLoop = false;
  try {
    for (let i = 0; i < 3; i += 1) out.tellLeft('c', 'Cora', [{ itemId: 'gem', qty: 7 }]);
    const lines = state.awayTellers.flatMap((f) => f());
    assert.equal(lines.length, 1);
    assert.match(lines[0], /MOD_VOY_HAUL_LEFT/);
    assert.match(lines[0], />7</);
    out.tellLeft('c', 'Cora', [{ itemId: 'gem', qty: 7 }]);
    out.tellLeft('c', 'Cora', []);
    assert.deepEqual(state.awayTellers.flatMap((f) => f()), []);
  } finally { game._isInOnlineLoop = true; }
  notes.length = 0;
  out.tellLeft('c', 'Cora', []);
  assert.equal(notes.length, 0);
  out.tellLeft('c', 'Cora', [{ itemId: 'gem', qty: 7 }]);
  assert.equal(notes.length, 1, 'online it is a notice');
});
