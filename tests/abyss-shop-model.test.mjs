// The Abyss's own shop entries (data/abyss_shop.json, src/abyss-shop-model.mjs): each after its world purchase, a few
// Voyage levels above it, behind Into the Abyss, priced in Abyssal Pieces and abyssal goods; and the same package with
// the expansion left out, which names nothing of it and can't be bought.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ABYSSAL, ITA, purchaseFor, itaRefs, withoutItA, freeOfItA } from '../src/abyss-shop-model.mjs';
import { PURCHASE_ID, ABYSS_PURCHASE_ID } from '../src/walks.mjs';
import { LICENCE_ID, CONTRACTS_ID, ABYSS_LICENCE_ID, ABYSS_CONTRACTS_ID } from '../src/courier-model.mjs';

const json = (path) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'));
const pkg = json('data/abyss_shop.json');
const world = new Map(json('data/package.json').data.shopPurchases.map((p) => [`voyage:${p.id}`, p]));
const abyssal = new Map(pkg.data.shopPurchases.map((p) => [`voyage:${p.id}`, p]));
const level = (p) => p.purchaseRequirements.find((r) => r.type === 'SkillLevel' && r.skillID === 'voyage:Voyage')?.level;

test('the walks and couriers code names the same purchases as the data', () => {
  assert.equal(ABYSSAL[PURCHASE_ID], ABYSS_PURCHASE_ID);
  assert.equal(ABYSSAL[LICENCE_ID], ABYSS_LICENCE_ID);
  assert.equal(ABYSSAL[CONTRACTS_ID], ABYSS_CONTRACTS_ID);
  assert.deepEqual([...abyssal.keys()].sort(), Object.values(ABYSSAL).sort());
  assert.equal(purchaseFor(PURCHASE_ID, 'abyss'), ABYSS_PURCHASE_ID);
  assert.equal(purchaseFor(PURCHASE_ID, undefined), PURCHASE_ID);
  assert.equal(purchaseFor('voyage:Tent', 'abyss'), 'voyage:Tent', 'a purchase with no Abyss twin covers both maps');
});

test('each Abyssal purchase: its world one first, a higher Voyage level, Into the Abyss done, one to buy', () => {
  for (const [worldId, id] of Object.entries(ABYSSAL)) {
    const p = abyssal.get(id);
    const w = world.get(worldId);
    assert.ok(p !== undefined && w !== undefined, id);
    assert.equal(p.category, 'voyage:Voyage', id);
    assert.equal(p.defaultBuyLimit, 1, id);
    assert.equal(p.allowQuantityPurchase, false, id);
    assert.ok(level(p) > level(w), `${id} above ${worldId}`);
    assert.ok(level(p) <= 99, id);
    assert.ok(p.purchaseRequirements.some((r) => r.type === 'ShopPurchase' && r.purchaseID === worldId && r.count === 1), `${id} needs ${worldId}`);
    assert.ok(p.purchaseRequirements.some((r) => r.type === 'DungeonCompletion' && r.dungeonID === 'melvorItA:Into_The_Abyss' && r.count === 1), id);
    // Its own picture: the world one with the Abyss badge, so the two never look alike in the shop.
    assert.equal(p.media, w.media.replace('assets/', 'assets/abyssal_'), `${id} has the world image's Abyssal twin`);
    // Each Abyssal one also needs the Abyssal one before it, as the world chain does.
    for (const r of w.purchaseRequirements.filter((x) => x.type === 'ShopPurchase' && ABYSSAL[x.purchaseID] !== undefined)) {
      assert.ok(p.purchaseRequirements.some((x) => x.type === 'ShopPurchase' && x.purchaseID === ABYSSAL[r.purchaseID]), `${id} needs ${ABYSSAL[r.purchaseID]}`);
    }
  }
});

test('priced in Abyssal Pieces at the world GP ÷20, plus abyssal goods', () => {
  for (const [worldId, id] of Object.entries(ABYSSAL)) {
    const p = abyssal.get(id);
    const gp = world.get(worldId).cost.currencies.find((c) => c.currency === 'melvorD:GP').cost;
    assert.deepEqual(p.cost.currencies, [{ currency: 'melvorItA:AbyssalPieces', type: 'Fixed', cost: gp / 20 }], id);
    assert.ok(p.cost.items.length > 0 && p.cost.items.every((x) => x.id.startsWith(`${ITA}:`) && x.quantity > 0), id);
  }
});

test('the shop lists them after Supply Contracts', () => {
  assert.deepEqual(pkg.data.shopDisplayOrder, [{ insertAt: 'After', afterID: 'voyage:Supply_Contracts', ids: Object.values(ABYSSAL) }]);
});

test('itaRefs lists what of Into the Abyss the package names, each once', () => {
  const refs = itaRefs(pkg);
  assert.deepEqual(refs.currencies, ['melvorItA:AbyssalPieces']);
  assert.deepEqual(refs.dungeons, ['melvorItA:Into_The_Abyss']);
  assert.deepEqual(refs.items.sort(), ['melvorItA:Abyssal_Leather_Boots', 'melvorItA:Abyssia_Logs', 'melvorItA:Abyssium_Bar', 'melvorItA:Azurian_Nightopal_Amulet_I']);
  assert.deepEqual(itaRefs(undefined), { items: [], currencies: [], dungeons: [] });
});

test('without Into the Abyss: nothing of it named, the rest kept, and each needs itself, so none can be bought', () => {
  const before = JSON.stringify(pkg);
  const out = withoutItA(pkg);
  assert.equal(JSON.stringify(pkg), before, 'the package read is left as it was');
  assert.equal(freeOfItA(pkg), false);
  assert.equal(freeOfItA(out), true);
  assert.deepEqual(out.data.shopDisplayOrder, pkg.data.shopDisplayOrder);
  for (const p of out.data.shopPurchases) {
    const was = pkg.data.shopPurchases.find((x) => x.id === p.id);
    assert.deepEqual(p.cost.items, [], p.id);
    assert.deepEqual(p.cost.currencies, [], p.id);
    assert.equal(p.purchaseRequirements.some((r) => r.type === 'DungeonCompletion'), false, p.id);
    assert.deepEqual(p.purchaseRequirements.filter((r) => r.type === 'SkillLevel'), was.purchaseRequirements.filter((r) => r.type === 'SkillLevel'), p.id);
    assert.deepEqual(p.purchaseRequirements.at(-1), { type: 'ShopPurchase', purchaseID: `voyage:${p.id}`, count: 1 }, p.id);
    assert.equal(p.customName, was.customName);
    assert.equal(p.defaultBuyLimit, 1);
  }
});
