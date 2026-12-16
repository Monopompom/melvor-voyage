// The Abyss's own shop entries (the user, 16 Dec 2026): Walking Orders, the Courier's Licence and Supply Contracts for
// the Abyss side of the map, each after its world one. Pure: the package as data, what of Into the Abyss it names, and
// the same package with that left out for a game without the expansion.

/** Into the Abyss's namespace: an id in it exists only with the expansion owned and turned on. */
export const ITA = 'melvorItA';
/** Each world purchase and the Abyss's own after it. */
export const ABYSSAL = {
  'voyage:Walking_Orders': 'voyage:Abyssal_Walking_Orders',
  'voyage:Couriers_Licence': 'voyage:Abyssal_Couriers_Licence',
  'voyage:Supply_Contracts': 'voyage:Abyssal_Supply_Contracts',
};

/** The purchase that covers map `m` (undefined: the world map; 'abyss') for a world purchase id. */
export const purchaseFor = (worldId, m) => (m === 'abyss' ? ABYSSAL[worldId] ?? worldId : worldId);

const isIta = (id) => typeof id === 'string' && id.startsWith(`${ITA}:`);
const namesIta = (x) => JSON.stringify(x ?? null).includes(`"${ITA}:`);

/** Every object of Into the Abyss the package's purchases name: { items, currencies, dungeons }, each id once. */
export function itaRefs(pkg) {
  const items = new Set();
  const currencies = new Set();
  const dungeons = new Set();
  for (const p of pkg?.data?.shopPurchases ?? []) {
    for (const x of p.cost?.items ?? []) if (isIta(x.id)) items.add(x.id);
    for (const x of p.cost?.currencies ?? []) if (isIta(x.currency)) currencies.add(x.currency);
    for (const r of [...(p.purchaseRequirements ?? []), ...(p.unlockRequirements ?? [])]) if (r.type === 'DungeonCompletion' && isIta(r.dungeonID)) dungeons.add(r.dungeonID);
  }
  return { items: [...items], currencies: [...currencies], dungeons: [...dungeons] };
}

/**
 * The package for a game without Into the Abyss, a new object: every cost and requirement naming the expansion left out,
 * and each purchase needing itself bought, so nobody can buy one. The game reads a purchase's costs and requirements
 * when it registers it and throws at an id it doesn't know, which would take the whole package down; and a save that
 * names a modded purchase the game doesn't know loses it. Registered this way the purchases stay known, a save that
 * bought one keeps it while the expansion is off, and the shop hides them (the Abyss isn't there to use them in).
 */
export function withoutItA(pkg) {
  const out = JSON.parse(JSON.stringify(pkg ?? {}));
  const ns = typeof out.namespace === 'string' ? out.namespace : 'voyage';
  for (const p of out.data?.shopPurchases ?? []) {
    p.cost = {
      ...(p.cost ?? {}),
      items: (p.cost?.items ?? []).filter((x) => !isIta(x.id)),
      currencies: (p.cost?.currencies ?? []).filter((x) => !isIta(x.currency)),
    };
    p.unlockRequirements = (p.unlockRequirements ?? []).filter((r) => !namesIta(r));
    p.purchaseRequirements = [
      ...(p.purchaseRequirements ?? []).filter((r) => !namesIta(r)),
      { type: 'ShopPurchase', purchaseID: `${ns}:${p.id}`, count: 1 },
    ];
  }
  return out;
}

/** True when nothing in the package names Into the Abyss (the package `withoutItA` gives). */
export const freeOfItA = (pkg) => !namesIta(pkg?.data?.shopPurchases);
