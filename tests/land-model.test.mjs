// Land upgrades and the Crossroads Sign (src/land-model.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stepMs, LAND_MS } from '../src/clock-model.mjs';
import { MOUNTS, mountTier, mountAt, nextMount, gpFactor, hexGp, pathGp, pricePath, AP_ID, SIGN, SIGN_POIS, signAction, signAdds } from '../src/land-model.mjs';

// The shop as data/package.json sells it: the Voyage purchases and a buy that checks their requirements the way the
// game does (SkillLevel on Voyage, ShopPurchase of the one before), then records the purchase.
const pkg = JSON.parse(readFileSync(new URL('../data/package.json', import.meta.url), 'utf8'));
const findPurchases = (o) => {
  if (Array.isArray(o)) { for (const v of o) { const r = findPurchases(v); if (r) return r; } return undefined; }
  if (o !== null && typeof o === 'object') {
    if (Array.isArray(o.shopPurchases)) return o.shopPurchases;
    for (const v of Object.values(o)) { const r = findPurchases(v); if (r) return r; }
  }
  return undefined;
};
const purchases = new Map(findPurchases(pkg).map((p) => [p.id, p]));
const shop = (level) => {
  const bought = new Set();
  const canBuy = (id) => {
    const p = purchases.get(id);
    if (p === undefined || bought.has(id)) return false;
    return (p.purchaseRequirements ?? []).every((r) => (r.type === 'SkillLevel' ? (r.skillID !== 'voyage:Voyage' || level >= r.level)
      : r.type === 'ShopPurchase' ? bought.has(r.purchaseID.replace(/^voyage:/, '')) : false));
  };
  return { canBuy, buy: (id) => { if (!canBuy(id)) return false; bought.add(id); return true; }, owned: (id) => bought.has(id) };
};
// A path with land and sea, at the Voyage 60 discount (x0.7): 100 + 150 GP on land, 200 at sea.
const PATH = [{ gp: 100, land: true }, { gp: 200, land: false }, { gp: 150, land: true }];
const MULT = 0.7;

test('the ladder: levels 5/25/45/60/90, cuts 10-50%, speeds 1.25-4 (the Griffin since build .837)', () => {
  assert.deepEqual(MOUNTS.map((m) => m.level), [5, 25, 45, 60, 90]);
  assert.deepEqual(MOUNTS.map((m) => m.cut), [0.1, 0.2, 0.3, 0.4, 0.5]);
  assert.deepEqual(MOUNTS.map((m) => m.speed), [1.25, 1.5, 2, 3, 4]);
});

test('tier counts upgrades owned in order; a gap stops it', () => {
  assert.equal(mountTier(() => false), 0);
  assert.equal(mountTier((id) => id === 'Sturdy_Boots'), 1);
  assert.equal(mountTier((id) => ['Sturdy_Boots', 'Pack_Yak', 'Riding_Horse'].includes(id)), 3);
  assert.equal(mountTier(() => true), 5);
  assert.equal(mountTier((id) => id !== 'Pack_Yak'), 1);
});

test('mountAt and nextMount', () => {
  assert.equal(mountAt(0).cut, 0);
  assert.equal(mountAt(2).id, 'Pack_Yak');
  assert.equal(mountAt(4).id, 'Unicorn');
  assert.equal(mountAt(9).id, 'Griffin');
  assert.equal(nextMount(0).id, 'Sturdy_Boots');
  assert.equal(nextMount(4).id, 'Griffin');
  assert.equal(nextMount(5), undefined);
});

test('the cut applies to land hexes only', () => {
  assert.equal(gpFactor(0, true), 1);
  assert.equal(gpFactor(1, true), 0.9);
  assert.ok(Math.abs(gpFactor(4, true) - 0.6) < 1e-9);
  assert.equal(gpFactor(4, false), 1);
});

test('14 sign POIs', () => {
  assert.equal(SIGN_POIS.length, 14);
  assert.equal(new Set(SIGN_POIS).size, 14);
});

test('sign actions', () => {
  const buffed = { id: 'Monolith', buffs: true, discovered: true };
  assert.equal(signAction({ owned: false, placed: '', here: buffed }), 'not-owned');
  assert.equal(signAction({ owned: true, placed: '', here: buffed }), 'place');
  assert.equal(signAction({ owned: true, placed: '', here: undefined }), 'no-poi');
  assert.equal(signAction({ owned: true, placed: '', here: { ...buffed, buffs: false } }), 'no-buffs');
  assert.equal(signAction({ owned: true, placed: '', here: { ...buffed, discovered: false } }), 'undiscovered');
  assert.equal(signAction({ owned: true, placed: 'Monolith', here: buffed }), 'pickup');
  assert.equal(signAction({ owned: true, placed: 'DarkWaters', here: buffed }), 'elsewhere');
  assert.equal(signAction({ owned: true, placed: 'DarkWaters', here: undefined }), 'elsewhere');
});

test('the sign never doubles the POI underfoot', () => {
  assert.equal(signAdds('', 'Monolith'), false);
  assert.equal(signAdds('Monolith', 'Monolith'), false);
  assert.equal(signAdds('Monolith', undefined), true);
  assert.equal(signAdds('Monolith', 'DarkWaters'), true);
});

test('each mount is a recorded one-time purchase at its level (the game records only with contains.modifiers)', () => {
  for (const m of MOUNTS) {
    const p = purchases.get(m.id);
    assert.ok(p !== undefined, m.id);
    assert.equal(p.media, m.media);
    assert.deepEqual(p.contains.modifiers, {});
    assert.equal(p.defaultBuyLimit, 1);
    assert.ok(p.purchaseRequirements.some((r) => r.type === 'SkillLevel' && r.level === m.level), m.id);
  }
  const sign = purchases.get(SIGN.id);
  assert.deepEqual(sign.contains.modifiers, {});
  assert.ok(sign.purchaseRequirements.some((r) => r.type === 'SkillLevel' && r.level === SIGN.level));
});

test('the shop sells the mounts one by one: none ahead of the one before, none below its level', () => {
  const low = shop(4);
  assert.equal(low.buy('Sturdy_Boots'), false, 'level 4: no boots');
  const s = shop(60);
  assert.equal(s.buy('Pack_Yak'), false, 'the yak needs the boots');
  assert.equal(s.buy('Unicorn'), false, 'the unicorn needs the horse');
  const mid = shop(44);
  assert.ok(mid.buy('Sturdy_Boots') && mid.buy('Pack_Yak'));
  assert.equal(mid.buy('Riding_Horse'), false, 'level 44: no horse');
});

test('buying one by one: after each, the land GP drops by the new cut and the sea GP stays', () => {
  const s = shop(90);
  const sea = PATH.filter((h) => !h.land);
  const land = PATH.filter((h) => h.land);
  const full = pathGp(PATH, MULT, 0);
  assert.equal(full, 70 + 140 + 105);
  let before = full;
  for (const [i, m] of MOUNTS.entries()) {
    assert.ok(s.buy(m.id), `buy ${m.id}`);
    const tier = mountTier(s.owned);
    assert.equal(tier, i + 1, `tier after ${m.id}`);
    const now = pathGp(PATH, MULT, tier);
    assert.ok(now < before, `${m.id} makes the path cheaper`);
    assert.equal(pathGp(sea, MULT, tier), pathGp(sea, MULT, 0), `${m.id}: sea unchanged`);
    assert.equal(pathGp(land, MULT, tier), land.reduce((sum, h) => sum + Math.floor(h.gp * MULT * (1 - m.cut)), 0), `${m.id}: land cut ${m.cut}`);
    before = now;
  }
  // Boots 10%, yak 20%, horse 30%, unicorn 40%, griffin 50% off the 175 GP of land: 157, 140, 122, 105, 87 (each hex rounded down).
  assert.deepEqual([1, 2, 3, 4, 5].map((t) => pathGp(land, MULT, t)), [63 + 94, 56 + 84, 49 + 73, 42 + 63, 35 + 52]);
  assert.equal(s.buy('Griffin'), false, 'one of each');
});

test('buying one by one: the land speed rises with each mount (phase 5 data)', () => {
  const s = shop(90);
  let speed = mountAt(mountTier(s.owned)).speed;
  assert.equal(speed, 1, 'on foot');
  for (const m of MOUNTS) {
    s.buy(m.id);
    const now = mountAt(mountTier(s.owned)).speed;
    assert.ok(now > speed, `${m.id} is faster`);
    speed = now;
  }
});

test('phase 5: after each mount bought, a land hex takes 1 / speed of the on-foot travel time (the cut gives way to speed)', () => {
  const s = shop(99);
  const onFoot = stepMs({ cls: 'grasslands' }, { mountSpeed: mountAt(mountTier(s.owned)).speed });
  assert.equal(onFoot, LAND_MS);
  for (const m of MOUNTS) {
    s.buy(m.id);
    const ms = stepMs({ cls: 'grasslands' }, { mountSpeed: mountAt(mountTier(s.owned)).speed });
    assert.equal(ms, Math.round(LAND_MS / m.speed), m.id);
  }
});

test('hexGp rounds each hex down, as the game does', () => {
  assert.equal(hexGp(33, 0.7, 1, true), Math.floor(33 * 0.7 * 0.9));
  assert.equal(hexGp(33, 0.7, 4, false), Math.floor(33 * 0.7));
});

// ---- the price of a path on the Abyss: Abyssal Pieces first, GP for the rest ----------------------------------------
// Three Abyss hexes as the shipped data has them: a sea hex of the sea ring (300 pieces, 400K GP), two land hexes of
// the blight ring (1,500 pieces, 2M GP).
const ABYSS = [{ ap: 300, gp: 400000, land: false }, { ap: 1500, gp: 2000000, land: true }, { ap: 1500, gp: 2000000, land: true }];

test('the Abyss data: every hex costs Abyssal Pieces on the game map and keeps a GP price', () => {
  const map = JSON.parse(readFileSync(new URL('../data/abyss_map.json', import.meta.url), 'utf8'));
  const terrain = JSON.parse(readFileSync(new URL('../data/abyss_terrain.json', import.meta.url), 'utf8'));
  const world = map.data.skillData[0].data.worldMaps[0];
  assert.equal(world.hexes.length, 588);
  assert.equal(world.pointsOfInterest.length, 41);
  assert.ok(world.hexes.every((h) => h.travelCost.currencies.length === 1 && h.travelCost.currencies[0].id === AP_ID && h.travelCost.currencies[0].quantity > 0));
  assert.equal(terrain.hexes.length, 588);
  assert.ok(terrain.hexes.every((r) => r.m === 'abyss' && Number.isInteger(r.gp) && r.gp > 0));
  // The sea is the long road: a water hex costs less than land of its ring, in both coins.
  const ring = terrain.meta.rings;
  const byKey = new Map(world.hexes.map((h) => [`${h.coordinates.q},${h.coordinates.r}`, h]));
  for (const r of terrain.hexes) {
    const land = terrain.hexes.find((x) => x.t !== 'water' && ring[`${x.q},${x.r}`] === ring[`${r.q},${r.r}`]);
    if (r.t !== 'water' || land === undefined) continue;
    assert.ok(r.gp < land.gp, `${r.q},${r.r} GP`);
    assert.ok(byKey.get(`${r.q},${r.r}`).travelCost.currencies[0].quantity < byKey.get(`${land.q},${land.r}`).travelCost.currencies[0].quantity, `${r.q},${r.r} pieces`);
  }
});

test('pricePath: with pieces enough, an Abyss path costs pieces alone', () => {
  const p = pricePath(ABYSS, { apHave: 10000 });
  assert.deepEqual([p.gp, p.ap, p.topUp], [0, 3300, 0]);
  assert.deepEqual(p.steps, [{ gp: 0, ap: 300 }, { gp: 0, ap: 1500 }, { gp: 0, ap: 1500 }]);
});

test('pricePath: no pieces at all (first time through the portal): every hex in GP, never stuck for want of pieces', () => {
  const p = pricePath(ABYSS, { apHave: 0 });
  assert.deepEqual([p.gp, p.ap, p.topUp], [4400000, 0, 3]);
});

test('pricePath: pieces spent hex by hex in the order travelled; the hexes they miss in GP, the rest go on', () => {
  // 1,700 on hand: the sea hex (300), then the first land hex (1,500 > 1,400 left: GP), then the second still in GP.
  assert.deepEqual(pricePath(ABYSS, { apHave: 1700 }), { gp: 4000000, ap: 300, topUp: 2, steps: [{ gp: 0, ap: 300 }, { gp: 2000000, ap: 0 }, { gp: 2000000, ap: 0 }] });
  // 1,600: the sea hex in GP? No: 300 fits first, then 1,300 left misses both land hexes.
  assert.equal(pricePath(ABYSS, { apHave: 1600 }).ap, 300);
  // 1,500: the sea hex (300) leaves 1,200: both land hexes in GP.
  assert.deepEqual(pricePath(ABYSS, { apHave: 1500 }).steps.map((s) => s.ap), [300, 0, 0]);
  // A dear hex missed does not stop a cheaper one after it: land then sea with 400 on hand.
  const p = pricePath([ABYSS[1], ABYSS[0]], { apHave: 400 });
  assert.deepEqual(p.steps, [{ gp: 2000000, ap: 0 }, { gp: 0, ap: 300 }]);
});

test('pricePath: a step at a time charges what the whole path was priced at', () => {
  for (const have of [0, 299, 300, 1700, 1800, 3299, 3300, 99999]) {
    const whole = pricePath(ABYSS, { apHave: have });
    let left = have;
    let gp = 0;
    let ap = 0;
    for (const s of ABYSS) {
      const one = pricePath([s], { apHave: left });
      left -= one.ap;
      gp += one.gp;
      ap += one.ap;
    }
    assert.deepEqual([gp, ap], [whole.gp, whole.ap], `${have} on hand`);
  }
});

test('pricePath: the travel cost multiplier on both coins, the mount cut on the GP part only (land)', () => {
  const p = pricePath(ABYSS, { apHave: 0, mult: 0.7, tier: 4 });
  // sea 400K x0.7, land 2M x0.7 x0.6 each
  assert.equal(p.gp, Math.floor(400000 * 0.7) + 2 * Math.floor(2000000 * 0.7 * 0.6));
  const q = pricePath(ABYSS, { apHave: 99999, mult: 0.7, tier: 4 });
  assert.equal(q.ap, Math.floor(300 * 0.7) + 2 * Math.floor(1500 * 0.7));
});

test('pricePath: world hexes are GP as before (the cut on land), hops free', () => {
  const steps = PATH.map((h) => ({ gp: h.gp, land: h.land }));
  for (let t = 0; t <= 4; t++) assert.equal(pricePath(steps, { mult: MULT, tier: t, apHave: 1e9 }).gp, pathGp(PATH, MULT, t));
  assert.equal(pricePath(steps, { apHave: 1e9 }).ap, 0);
  assert.deepEqual(pricePath([{ free: true }, ...steps], { mult: MULT }).steps[0], { gp: 0, ap: 0 });
});

test('pricePath: an Abyss hex with no GP price asks its pieces even when short (the purse refuses it)', () => {
  assert.deepEqual(pricePath([{ ap: 300, land: false }], { apHave: 100 }), { gp: 0, ap: 300, topUp: 0, steps: [{ gp: 0, ap: 300 }] });
});

test('pricePath: a markup (a tow) on each hex, rounded up, decided before the pieces are counted', () => {
  const p = pricePath(ABYSS, { apHave: 500, markup: 1.5 });
  assert.deepEqual(p.steps, [{ gp: 0, ap: 450 }, { gp: 3000000, ap: 0 }, { gp: 3000000, ap: 0 }]);
  assert.equal(pricePath([{ gp: 33, land: true }], { markup: 1.5 }).gp, Math.ceil(33 * 1.5));
});

test('the portage\'s fee: paid in pieces with the hex while they last, in GP with it when they don\'t, no mount cut', async () => {
  const { withPortageFee } = await import('../src/land-model.mjs');
  const fee = { ap: 1500, gp: 2000000 };
  const hex = { ap: 1500, gp: 2000000, land: true };
  const hauled = withPortageFee(hex, fee);
  assert.deepEqual(hauled, { ap: 3000, gp: 4000000, land: false });
  assert.deepEqual(hex, { ap: 1500, gp: 2000000, land: true }, 'the step given is not changed');
  assert.deepEqual(pricePath([hauled], { apHave: 3000 }), { gp: 0, ap: 3000, topUp: 0, steps: [{ gp: 0, ap: 3000 }] });
  // Short of pieces: the hex and its fee in GP, the mount's cut left out (a hauled hex is no walk).
  assert.deepEqual(pricePath([hauled], { apHave: 2999, tier: 4 }), { gp: 4000000, ap: 0, topUp: 1, steps: [{ gp: 4000000, ap: 0 }] });
  assert.deepEqual(withPortageFee({ ap: 1500, land: true }, fee), { ap: 3000, gp: undefined, land: false }, 'no GP price: still none');
  assert.deepEqual(withPortageFee(hex, undefined), { ...hex, land: false });
});
