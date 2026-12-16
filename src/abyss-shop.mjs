// The Abyss's own shop entries (the user, 16 Dec 2026): Walking Orders, the Courier's Licence and Supply Contracts for
// the Abyss side of the map. They cost Abyssal Pieces and abyssal goods and need Into the Abyss done, so they name the
// expansion's objects: with every one of them there the package registers as written; without, it registers with
// those left out and nobody able to buy (abyss-shop-model withoutItA), so a save that bought one keeps it.

export async function register(ctx, { A, log }) {
  const pkg = await ctx.loadData('data/abyss_shop.json');
  const refs = A.itaRefs(pkg);
  const has = (registry, id) => { try { return registry?.getObjectByID(id) !== undefined; } catch { return false; } };
  let ita = false;
  try {
    ita = refs.items.every((id) => has(game.items, id))
      && refs.currencies.every((id) => has(game.currencies, id))
      && refs.dungeons.every((id) => has(game.dungeons, id));
  } catch { ita = false; }
  await ctx.gameData.addPackage(ita ? pkg : A.withoutItA(pkg));
  log(ita ? 'Abyssal shop entries registered' : 'Into the Abyss is not on: the Abyssal shop entries are kept, hidden and unbuyable');
  return ita;
}
