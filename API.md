# Voyage for mod authors

What another mod can rely on when Voyage: Far Shores is loaded, for Melvor Idle v1.3.1.

**There is no `mod.api.voyage`.** Voyage does not publish functions or events of its own yet. What it does offer is on this
page: game objects with fixed ids, modifiers any item can carry, open data files, and game methods that behave
differently while its rules are on. Everything else (the modules in `src/`, the skill's `record`, the layout of the save,
`window.voyageDev` in test builds) is internal and changes without notice.

Need something that isn't here? Open an issue and say what your mod wants to do.

- [Is Voyage loaded?](#is-voyage-loaded)
- [Ids](#ids)
- [Modifiers](#modifiers)
- [Starts Voyage can refuse](#starts-voyage-can-refuse)
- [Travel](#travel)
- [Content from your mod](#content-from-your-mod)
- [Map data](#map-data)
- [Patching the same methods](#patching-the-same-methods)
- [Worker Folks](#worker-folks)

## Is Voyage loaded?

Ask once every mod is loaded, so the load order doesn't matter:

```js
export function setup(ctx) {
  ctx.onModsLoaded(() => {
    const voyage = game.skills.getObjectByID('voyage:Voyage');
    if (voyage === undefined) return; // not installed, or Atlas of Discovery is missing
    // …
  });
}
```

Voyage needs Atlas of Discovery. Its namespace is `voyage`. The player's settings (Voyage rules, Strictness, Resource zones and
the rest) can't be read from another mod.

## Ids

These are stored in players' saves, so they stay as they are.

| What | Id | Note |
|---|---|---|
| Skill | `voyage:Voyage` | A `Skill` with the usual `level`, `xp` and `addXP`; abyssal levels with Into the Abyss |
| Page | `voyage:Voyage` | `changePage(game.pages.getObjectByID('voyage:Voyage'))` |
| World map | `voyage:Abyss` | With Into the Abyss only; in `game.cartography.worldMaps` |
| Pet | `voyage:Barnacle` | |

**Items**

- Tools and goods: `Wayfinder_Compass`, `Pitch`, `Tent`, `Sack`, `Crate`, `Curing_Salt`
- For bands: `Grapeshot`, `Smoke_Pot`, `Hot_Meal`
- Potions (Herblore): `Bitter_Draught_I`, `Bitter_Draught_II`, `Bitter_Draught_III`, `Bitter_Draught_IV`
- Ship fittings: `Galley_Stove`, `Sweeps`, `Copper_Sheathing`, `Cannon_Deck`, `Carpenters_Locker`, `Smugglers_Hold`
- Resource charts: `Prospectors_Notes`, `Foresters_Survey`, `Anglers_Log`, `Farmers_Almanac`, `Fences_Ledger`, `Star_Chart`
- Sea charts, rumours and treasure maps: `Tavern_Tale`, `Sailors_Rumour`, `Starlit_Chart`, `Torn_Map`, `Weathered_Chart`,
  `Captains_Map`
- Gear: `Seafarers_Hat`, `Seafarers_Coat`, `Seafarers_Breeches`, `Seafarers_Boots`, `Voyage_Skillcape`,
  `Superior_Voyage_Skillcape` (Throne of the Herald), `Summoning_Familiar_Albatross`, `Voyage_Lesser_Relic`

All of them take the `voyage:` prefix: `game.items.getObjectByID('voyage:Pitch')`.

**Shop purchases** (category `voyage:Voyage`): `Wayfinder_Compass`, `Sturdy_Boots`, `Pack_Yak`, `Riding_Horse`, `Unicorn`,
`Griffin`, `Crossroads_Sign`, `Walking_Orders`, `Couriers_Licence`, `Supply_Contracts`, `Tent`, `Dry_Casks`, and for the Abyss
`Abyssal_Walking_Orders`, `Abyssal_Couriers_Licence`, `Abyssal_Supply_Contracts`. The mounts, licences and orders are
upgrades: `game.shop.isUpgradePurchased(purchase)` says whether the player has one.

## Modifiers

Ordinary game modifiers. Give them to your own items, pets, potions or skill trees as you would any other; Voyage reads the
player's total. A total under 0 counts as 0, and one over the cap counts as the cap.

| Modifier | Effect of `value` | Cap |
|---|---|---|
| `voyage:rationCut` | -value% rations per hex | 50 |
| `voyage:fuelCut` | -value% fuel per hex | 50 |
| `voyage:wearCut` | -value% hull wear | 50 |
| `voyage:paceCut` | -value% time per hex on a timed voyage | 25 |
| `voyage:pirateCut` | Bands ask value% less toll | 75 |
| `voyage:cargoPay` | +value% GP from cargo runs and harbour tasks | 50 |
| `voyage:nightSight` | +value hexes of sight on a lit sea hex at night | 2 |

These come from the skill tree and exist only with Into the Abyss. Check
`game.modifierRegistry.getObjectByID('voyage:walkPace')` before you use one:

| Modifier | Effect of `value` | Cap |
|---|---|---|
| `voyage:walkPace` | -value% time per land hex walked | 25 |
| `voyage:sailPace` | -value% time per sea hex sailed | 25 |
| `voyage:pilotageCut` | -value% hexes needed for each Pilotage level | 50 |
| `voyage:stormWearCut` | -value% extra hull wear in storms | 50 |
| `voyage:abyssTravelCut` | -value% travel cost on the Abyss | 50 |
| `voyage:windRunning` | value% faster with the wind, value% slower into it | 50 |
| `voyage:spoilCut` | -value% spoiling | 50 |
| `voyage:holdSlots` | +value% slots in the ship's hold | 50 |
| `voyage:shortRations` | -value% rations per hex (Short rations) | 50 |
| `voyage:bandResolveLoss` | -value Resolve at the start of every band fight | 10 |
| `voyage:repairTime` | -value% time to repair a hull | 50 |
| `voyage:wearAdd` | +value% hull wear at sea | 100 |
| `voyage:fitWork` | -value% time to change a fitting | 50 |
| `voyage:dutyStrength` | +value% to every crew duty's effect | 100 |
| `voyage:bosunBack` | +value wear given back by the Bosun | 5 |

A data package that names a `voyage:` modifier fails to load without Voyage, so add it only when Voyage is there:

```js
ctx.onModsLoaded(async () => {
  if (game.modifierRegistry.getObjectByID('voyage:rationCut') === undefined) return;
  await ctx.gameData.addPackage('data/with-voyage.json');
});
```

## Starts Voyage can refuse

While Voyage's rules are on, a skill, a fight or a trade works only where the map allows it. The rules are off in the
tutorial, in Golbin Raid, when the player switches them off, and when the world map isn't the one Voyage knows
([Map data](#map-data)). An error inside a check lets the start through.

**Always look at the result, never assume a start went through:**

```js
game.mining.onRockClick(rock);
if (!game.mining.isActive || game.mining.selectedRock !== rock) {
  // Refused: try another rock, or wait until the player has moved.
}
```

| Call | When refused |
|---|---|
| The skill page's own start methods: `selectTree`, `onRockClick`, `onAreaStartButtonClick`, `startThieving`, `burnLog`, `onActiveCookButtonClick`, `createButtonOnClick`, `castButtonOnClick`, `onVeinClick`, `studyConstellationOnClick`, `startDigging` | Return without starting; the player's selection stays as it was |
| Farming's planting and harvesting, from the page | Return without acting; `plantPlot` returns `-1` for a seed that doesn't grow here |
| Township's building, repairs and trader | Return without acting, except repairs made without a click, which go through |
| `game.idleChecker(action)`, so also a skill's `start()` | Returns `true`, and `start()` doesn't start it |
| `CombatManager.checkAreaEntryRequirements(area)` | Returns `false` |
| `Mining.canMineOre(ore)` | Returns `false` for an ore that isn't found here, so it is a safe question to ask first |
| `Bank.sellItemOnClick`, `sellUnlockedItemsOnClick`, `processSellSelectedItems`, `processItemSale`; `Shop.buyItemOnClick` | Return `undefined`; nothing is sold or bought |

**Popups.** A refused trade, and an ore, tree, fish, target or seed that isn't found on this hex, show the player a popup
only when a real click or key press is behind the call. A mod acting on a timer is refused quietly. A skill that doesn't
work on the hex at all, or a combat area or dig site that isn't here, shows its popup either way, so don't retry those in a
loop.

**Moving stops work too.** A running skill that doesn't suit the hex the player arrives on is stopped. Some hexes only slow a
skill down: `Skill.modifyInterval` already includes that, so intervals you read from the game are right.

**Prices.** `Bank.getItemSalePrice` includes the market the player stands at, so the same item sells for different amounts in
different places, and a big stack for a little less each.

## Travel

- **Where the player is:** `game.cartography.activeMap.playerPosition`, a game hex with `q` and `r`. The same numbers exist on
  both maps, so compare `activeMap.id` too: `melvorAoD:Melvor` or `voyage:Abyss`.
- **Under way:** during a timed voyage `game.activeAction` is the Voyage skill, and its `isActive` is `true`. Starting another
  action asks the player whether to stop; offline it ends the voyage.
- **Each hex:** a voyage moves the player one hex at a time, online and offline. Patch `WorldMap.setPlayerPosition` to hear
  about every one, and keep the work small, as an offline catch-up can run through hundreds:

```js
ctx.patch(WorldMap, 'setPlayerPosition').after(function () {
  if (this !== game.cartography.activeMap) return;
  const { q, r } = this.playerPosition;
  // …
});
```

- **`Cartography.movePlayer(path)`** moves at once, with no timed voyage, but still pays stores and hull wear. It is refused,
  and the player stays put, without the provisions, the vessel or the berths for the way. Compare `playerPosition` before and
  after.
- **`Cartography.movePlayer(path, true)`** skips the costs and those checks, and pays no Voyage XP.
- **`Cartography.travelOnClick()`** opens the Set off popup while Timed travel is on.
- **`WorldMap.computePath(start, goal)`** follows Voyage's rules about boats, and may return the route the player picked in the
  planner. The path runs from the destination back to the start, as in the game.
- **`Cartography.getTravelCosts(path)`** includes the player's mount and, on the Abyss, Abyssal Pieces.

## Content from your mod

New content works without any change. What Voyage doesn't know, it leaves alone:

| You add | With Voyage |
|---|---|
| A skill | Works everywhere |
| An action in one of the game's skills (an ore, a tree, a recipe) | Follows the skill's rule; has no places of its own |
| A combat area, dungeon or stronghold | Open from anywhere |
| A dig site | Dug from anywhere, unless it uses a point of interest on Voyage's map |
| Food (anything with `healsFor`) | Can be loaded as rations: `healsFor` × 5 HP each |
| A log with a Firemaking recipe | Can be loaded as fuel: 1 unit each |
| A change to the world map's hexes or its water | Voyage's location rules switch off for that player |

There is no way yet to give your ore or dungeon a place on Voyage's map from outside. If you would like one, open an issue.

## Map data

Plain JSON in `data/`, under the repo's MIT licence. Another mod can't load these files from Voyage, so ship a copy of what
you use. They follow the game's map and may change with any version.

- **`hex_terrain.json`**: the 944 hexes of the world map, `{ meta, hexes }`.
- **`abyss_terrain.json`**: the 588 hexes of the Abyss, the same shape, each with `m: "abyss"`.
- **`zones.json`**, **`abyss_zones.json`**: where each ore, tree, fish, crop, thieving target and constellation is found.

A hex:

| Field | Meaning |
|---|---|
| `q`, `r` | Axial coordinates, as in the game's `HexCoords` |
| `t` | Terrain: `water`, `shoal`, `grasslands`, `kingslands`, `beach`, `desert`, `badlands`, `wastelands`, `highlands`, `lavalands`, `mountain`, `snowlands`, `swamplands`, `cursedlands` |
| `f` | Features, a list: `forest`, `river`, `port`, `city`, `cave` and more |
| `coast` | `true` on land beside the sea |
| `shore` | On a sea hex, how many hexes from land |
| `cloud` | `true` under cloud |
| `poi`, `area`, `dungeon` | Local ids of the point of interest, combat area and dungeon there |
| `gp` | On the Abyss, the hex's price in GP when Abyssal Pieces run short |

An action's zone is a list of `terms`, and the action is found where any one of them holds. A term holds when all its keys do:

| Key | Holds when |
|---|---|
| `t`, `f`, `area`, `poi` | The hex has one of the values listed |
| `coast: true` | The hex is on the coast |
| `shore: [min, max]` | A sea hex that far from land; `max` can be left out |
| `lat: [min, max]` | The map row is in that range, 0 at the top; `max` can be left out |
| `near: { t, f, area, poi, r }` | A hex within `r` steps (1 if left out) has one of the values |
| `not: [{ … , r }]` | No hex within `r` steps (0 if left out) has them |
| `at: [[q, r], …]` | The hex is one of these (the Abyss only) |

A hex under cloud never matches. `src/zones.mjs` reads the zones and `src/rules.mjs` holds the skills' own rules; both are plain
functions without game code, so they are easy to copy.

## Patching the same methods

Voyage uses `ctx.patch`, so patches from several mods chain. To keep them working together:

- Call `original(...args)` in a `replace` unless you mean to stop the call, and pass its result on.
- `Game.idleChecker` returning `true` means "not now". Pass a `true` from `original` through.
- Don't replace `WorldMap.computePath` or `Cartography.movePlayer` outright. If you skip `original`, ships, provisions and
  voyage XP are skipped with it.

The game classes Voyage patches: `Cartography`, `WorldMap`, `WorldMapDisplayElement`, `HexOverviewElement`, `Game`, `Skill`,
`GatheringSkill`, the skills listed above, `CombatManager`, `SlayerTask`, `SlayerTaskMenuElement`, `Bank`, `BankSelectedItemMenuElement`, `Shop`,
`ShopTabMenu`, `Currency`, `OfflineProgressElement`, `Tutorial`, `CookingMenuElement`, the fish buttons' element and the skill
tree's elements. `ctx.patch(` in `src/` shows each one.

## Worker Folks

Voyage works with [Worker Folks](https://github.com/Monopompom/melvor-worker-folks) through that mod's own public API,
`mod.api.worker_folks`; the calls to it start in `src/folks-link.mjs`. Voyage adds these to it, which you will meet if your mod
reads Folks:

- **Jobs:** `voyage:Courier`, and the crew duties `voyage:Duty_Cook`, `voyage:Duty_Navigator`, `voyage:Duty_Lookout`,
  `voyage:Duty_Gunner`, `voyage:Duty_Bosun`.
- **Travel traits:** ids that start with `voyage:`.
- **Places:** a Folk's `place` is a hex, `{ q, r }`, with `m: 'abyss'` when it is on the Abyss.
- **Moments:** the moment ids Voyage registers start with `voyage:`.
- **Depots:** each pitched tent keeps a depot of its own.
- **The death keeper:** a Folk that dies while walking leaves its goods in a cairn on the map, so nothing of it reaches the
  bank until the player collects it. Worker Folks takes one death keeper at a time, and Voyage is it.
