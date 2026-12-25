# Voyage: Far Shores

A mod for **Melvor Idle v1.3.1** that needs **Atlas of Discovery**. Every hex of the world map has a biome
(grasslands, kingslands, beach, desert, badlands, wastelands, highlands, lavalands, mountain, snowlands, swamplands,
cursedlands, shoals and open water) and features such as forest, river or snow, and skills only work where their
terrain is. Woodcutting needs trees. You have to go there.

Version 1.0.0 brings the map overlay, the "You are here" panel, the full set of location rules, combat and trade tied
to the map, a compass to find your way, boats and ships for the water, provisions, cargo runs and markets, harbour
notices, sea charts and rumours, a Random start, the Captain's Journal, timed travel and its storms, mounts,
the Seafarer's gear, and crews and outposts for Worker Folks (1.3.0 or later, optional).

Version 1.1.0 adds bands on road and sea, met with a card game: build a deck from your skills, ports and ships, find
tricks for your trick book, and read up on every band in the Journal's new chapter. The old pirates are gone.

## What it does

- **Terrain overlay.** Surveyed hexes on the Cartography map are tinted by terrain. Fog is untouched: hexes
  you have not surveyed show nothing new. The map's Legend (the palette button) names the colours, and its Map
  colours switch turns the tint off and on.
- **Places.** The pin button under the Legend lists your home, your camps, the ports you have found and the places
  you set off for lately, with a search box: a name centres the map on it and selects it, and Plan plans the voyage.
  P opens it from any page; on a phone it fills the screen.
- **You are here.** A panel on the map shows the biome under you, the place name, the hex's features, which
  locked skills work here, and for the rest the nearest hex where they do and how far.
- **Locked skills.** Starting a skill where it cannot run shows a message with a "Go to map" button instead of
  starting. Gathering needs terrain: Woodcutting wants forest (a small stand of trees cuts at 80%), Mining wants
  mountains, highlands or a mine (or the hex next to one), Fishing wants a river, lake, beach or coast, Farming wants
  grasslands or a farm, Thieving a town, market or port. Crafting skills need a workshop: a town, port, camp, forge,
  temple, magic site or monolith depending on the skill. Firemaking and Cooking work on any land. Astrology,
  Cartography, Agility and Prayer work anywhere. Penalised hexes run slower, never faster.
- **Combat on the map.** Fighting an area, dungeon or stronghold needs you on its hex or next to it. Walking away ends
  the fight. Tick **Near you** on the Slayer task menu and new tasks come only from monsters fought within 8 hexes
  of you, in places you know (at least the three nearest), at the game's own prices and rewards. At a port, the
  harbour board's **Slayer** tab posts one contract a tier each season, a monster fought near that port: taking one costs
  the tier's new-task price and makes it your Slayer task (it replaces a running one, after asking).
- **Dig sites on the map.** Archaeology digs a dig site only from its place on the map, or the hex next to it, under
  Strict and Relaxed alike. Walking away ends the dig. On the Archaeology page each dig site out of reach says "Not here".
- **Trade near people.** Selling and buying work in a town, port or market, or next to one. Township, its trader
  included, works in a town or port.
  The bank is your cargo hold until you get there.
- **The Wayfinder's Compass.** A free item in your bank, with 2,500 GP to reach your first trading place. When a skill
  is locked and you know of nowhere it works, the message tells you how far the nearest place is (Hot, Warm, Cold,
  Freezing) and which way. At first it never names the place: survey in Cartography for that, or level the Voyage skill. Sellable; the shop sells another.
- **Stranded?** Broke, far from any market, and nothing here earns GP: try to sell and a wandering trader turns up. He
  pays half, and only until you can afford the road.
- **The Voyage skill.** A passive skill in the sidebar with its own page. Every hex you travel gives Voyage XP
  (water hexes more), and earlier travels count once when you first load. All Voyage XP is multiplied, more
  as your level rises, so travelling nonstop reaches each level up to 120 in about the hours Fishing takes. Levels sharpen the compass: at 10 it says
  how many hexes away, at 25 the name of the place, at 80 the nearest place you have never been, at 110 how long the
  trip takes. Past 60 the levels keep giving: perks at 65 (cargo pay) and 95 (hull wear), one more fitting slot on every
  vessel at 80, a deck card at 85, the Griffin at 90. With Throne of the Herald, levels 100 to 120 add perks at 100
  (pace) and 110 (tolls), the Clipper at 105 and a second card at 115; without it nothing is gated, as the skill stops
  at 99. "Manage voyage" on the map and "Show map" on the page link the
  two.
- **Pilotage.** Each of the 13 seas and each land region (the land nearest a city, capital or port) has its own
  level, 1 to 99, from the hexes you travel there by any means but fast travel; it never fades. At 20 the map shows
  where storms will drift over the next three hours: a sea's own, and for a land region those within 2 hexes of its
  shore; at 40 Set off names the toughest band waiting on the
  parts of your route you know that well; from 60 you travel there 2% faster, then 4, 6, 8 and 10% at 99, when the
  name turns gold. The Journal's Places lists every area you have travelled, the map's panel the one you stand in.
- **A boat for the water.** On foot you walk on land only. Build a dinghy on the Voyage page (500 GP, 50 Normal
  Logs and an Old Hat from Fishing (not in Adventure until you unlock Fishing), standing on a coast); it goes into the water next to you. Step onto it to board, sail up to 2 hexes from land,
  and step ashore on any coast: the boat waits where you left it, shown on the map with its anchor. Some islands
  need a bigger ship, in step with the dungeons on them: a dinghy can't land on the Cursed or the Ominous Isle. If you were already
  out on the water or on another island when you installed this version, you get a dinghy for free.
- **Bigger hulls.** You own one small boat and one big ship. At a port a shipwright turns the dinghy into a longboat
  (Voyage 30, rows 4 hexes from land, lands on the Cursed Isle), sells a brig (Voyage 45, a sailing ship for the open
  sea and the Ominous Isle) and turns the brig into a galleon (Voyage 70, any sea, under cloud too); with Throne of the Herald the galleon
  becomes a clipper (Voyage 105), the fastest hull. The big ships tie
  up at ports and carry your small boat for every other shore. All of it is in the Ship block's Shipwright row.
- **Provisions.** Every hex costs food from your stores, and fuel for the campfire on land: a little on easy ground,
  more on hills, mountains and wastes, most in snow and lava (Firemaking levels make the fuel go further). Load food
  and fuel from the bank on the Voyage page at a port (everything at full measure), a town or market, or a farm or camp
  (less), standing on it or next to it. Mark a food Never load and it stays in the bank, at the planner's stops too
  (a Shark kept for combat). The stores hold only so much, and every Voyage level adds room. You start with
  a kit. A place packs only so much a day, a share of your carry limit (a farm or camp an eighth of a load, a market
  half and a third of its fuel, a town one load, a port two), and what you take comes back over a game day, offline
  too; next to two places the better one is drawn first, then the other. The page, the Here panel, the planner and
  the Journal's Places say what is left. On the two islands with no easy ground a place never runs out. With empty stores you can still walk easy ground, for no Voyage XP and 30% more GP a hex (Set off counts it in the cost). At sea you always keep the food to get
  back ashore, and fast travel between ports sails your ship, so it has to be waiting at the port.
- **Spoilage.** What you carry goes off with the game clock, offline too: food 1% of what is left an hour, fuel 0.25%.
  A quarter as fast where food loads, half as fast in a tent's store; food slower in the cold and faster in the heat,
  fuel faster at sea. Dry Casks (the Voyage shop, Voyage 40) halve it for good, and Curing Salt (Cooking 20, from
  Seaweed and Coal Ore) halves your stores' loss for 6 hours each. It never takes the food you need to get ashore or
  what a voyage under way still needs, and a walking Folk's pack carries the extra. The Stores block, the planner,
  Set off, a tent's store and the Welcome Back box say how much.
- **Foraging.** Walking (never sailing or fast travel) into woods or fresh water may find food on the way: the woods
  by your Woodcutting level, rivers, lakes and waterfalls by your Fishing level, from a quarter of a chance and 1 food at
  level 1 to three in four and half a ration at 99, half as much on hard ground. A shore, a beach or a lake may wash up
  a little driftwood for the fire. The snow, the lava, the wastes and the sea give nothing. The Travel Cost box and
  Set off show the most a walk could find, but a plan never counts on it. A Folk walking alone forages too, by your
  levels in the skills it is qualified for, and eats what it finds only on the hexes a band leaves it hungry.
- **Tents.** A Tent from the Voyage shop (Voyage level 30) makes an outpost: pitch it from the Here panel on the land
  hex you stand on (not on a town, port, market or camp). You put it up over about an hour, offline too, while you stay
  on the hex, and you may work there meanwhile; leaving the hex, or Stop the build, puts it back in your bank (Set off
  warns you first). Then the
  hex counts as a camp: Smithing, Crafting and Fletching work there, and Thieving at 80%. One tent may stand at Voyage
  30, up to four at 90. The tent shows on the map and in the Journal's places, and its store keeps food and fuel
  outside your carry limit. Strike camp puts the tent back in your bank. With Worker Folks, a tent is also a depot for
  the Folks around it (see Worker Folks).
- **Hull wear.** Every sea hex wears your ship's hull a little. Repair it in the Voyage page's Stores block with logs
  and Pitch. Any log burned in the Melvor realm, mods' logs too, has a chance to make Pitch (better logs more often;
  Abyssal logs never do): the small boat on a beach,
  the big ship at a port. Repairing is careening: the hull is hauled out 6 minutes for every 10% and can't sail
  meanwhile (offline too; Stop keeps the work done so far, and the logs and Pitch for the rest are lost). Below 50% a
  sea hex takes 25% longer and the hull keeps out of deep water. A worn-out hull can always limp back to the coast.
- **Fittings.** Six fittings are made in Smithing, Crafting and Fletching and go into a vessel's slots in the Voyage
  page's Ship block: the dinghy has 1, the longboat 2, the brig 2, the galleon 3, the clipper 4, one more on each from Voyage 80, and a
  hull upgrade keeps them. A
  fitting goes in or comes out where the vessel is mended (the big ship at a port, the small boat on a beach or on the
  big ship's deck) and takes 12 hours of game time, offline too; the vessel can't sail meanwhile. Tap the slot at work
  to stop: everything goes back as it was. What is fitted when you set off counts for the whole voyage.
  - **Galley Stove:** by day the rations aboard ×0.85; it burns 0.25 fuel a hex while lit, and is out at night or
    with no fuel.
  - **Sweeps** (small boat): rows into the wind at calm-weather time, half a ration more for each rowed hex.
  - **Copper Sheathing:** 25 more hull wear given back; sea hexes take ×1.08 the time.
  - **Cannon Deck** (big ship): 2 more Broadsides in a fight at sea; sea hexes take ×1.1 the time.
  - **Carpenter's Locker** (big ship): patch the hull up to 50% at sea, at twice the careening time; it takes 3 hold
    slots.
  - **Smuggler's Hold** (big ship): a toll leaves out the 4 hold slots worth most, but a lost fight or a run at sea
    finds it 1 time in 4 and takes those 4 slots.
- **Bands on road and sea.** Six bands (Highwaymen, Deserters, Smugglers, Corsairs, Cultists and Wreckers) wait on
  the rough ground and in deep water, timed travel or not. On land the ground sets a hex's tier (0 to 4), at sea the
  chart's sea; the land within 2 hexes of Bandit Hideout is a tier worse, and at sea they meet only the big ship in
  deep water. After a band the road stays quiet for 20 hexes. When one stops you, the trip waits for your answer:
  - **Fight** it out with your deck.
  - **Pay** the toll: 5% of the GP you carry at tier 1 up to 14% at tier 4, never under three hexes of fare, and at
    sea never under a quarter of what your hold would sell for.
  - **Run**: at sea hull wear, a fifth of the crates overboard and a hex more at sea; on land 15% of your food and
    fuel and the hex's time again.
  - **Auto-resolve**: one fight played for you at the chance it shows.

  New to it? **Practice fight** (on the Deck block, in the Journal, and on the first band you meet) plays your real
  deck against any band and tier, with tips, and costs nothing: no GP, supplies, loot or Battered.

  What the GP you carry can't cover is owed to that band on that ground: you meet bands there twice as often until
  you pay it off wherever you can trade. Offline nobody stops you; the bands met wait for you as one when you are
  back, and you fight, auto-resolve or pay.

  A Folk walking alone (with Worker Folks) meets them too, and the quiet road after a band is shared. Online its walk
  waits while you answer in the same popup with its own deck (a base, a card for its rank, a swap for each travel
  trait) and one card you lent it when you sent it, from 22 Resolve. It stakes its pack and its HP, never your GP:
  Pay takes 25% of the pack left at tier 1 up to 70% at tier 4, a draw or loss that share times the band's Nerve
  left, Run 15% and the next hex's time again, and the last hexes it can't feed it walks hungry. A loss, or a failed
  Press on, also wounds it 30% of its max HP, which can kill it. A win's purse and loot go to your bank. Offline its bands fold in with
  yours; each Folk answers from its pack, and a fold only your Folks met puts none of your GP at stake.

  A debt left unpaid for 7 days (with Worker Folks 1.13.0 or later) brings a raid once a day on that band's ground:
  a tent depot first, else a Folk's room there, the dearest goods first up to what you owe, never gear and never a
  Folk travelling with you. What they take lowers the debt; the Here panel's "Owed:" row counts the days left.
- **The rival captain.** After 10 bands met at sea, Captain Sable Vane of the *Gannet* is out on the deep water, met
  only by you in a ship, at most once a day, likelier on the seas you sail most. He plays a deck of captain cards that
  grows by one each time you pay him or run, up to 12, each card making him a little stronger. Once you have met him,
  every port board posts his bounty: 20,000 GP and 5,000 more for each card he has gained. Beat him for the bounty and,
  the first time, the Rival's Tricorn, a charm that takes 10% off the Nerve of every band at sea. He comes back after
  10 more bands at sea, a card stronger, and the bounty grows by 10,000 GP for every win. The Journal keeps his record.
- **The card game.** A fight is your Resolve against the band's Nerve over at most 6 rounds. Each round you draw up
  to 5 cards and make up to 3 plays (a Quick card costs none), and once a round you may toss a card. The band shows
  its next move (a Strike, a Grab at your purse, a Call for help, a Brace), and you block it, race it or trick it.
  Cards come in four suits, Steel, Powder, Coin and Wits, and lean on their skill: +1 when it is 10 or more levels
  above your average, −1 when as far below. Two or three cards of a suit in a round, or three or four suits, set off
  a combo; combos and tricks build Edge, which Finisher cards spend. Tricks are set runs of cards that no card prints:
  play one and it goes into your **trick book**, opened from the deck builder or the fight. A win pays the band's
  purse (2,000 GP on land at tier 1 up to 45,000 GP at sea at tier 4) and loot, and 10% of wins bring a rare card;
  after a played win you may Press on against their captain for twice the purse. A loss costs the toll and 10% of
  what you carry, times the share of their Nerve still standing, and leaves you Battered until you rest 8 hours in a
  town or port or eat 200 food from your stores.
- **The deck.** Build it on the Voyage page, 15 to 25 cards, and keep up to 5 presets beside the starter deck; it is
  locked while a trip is under way or a band waits. Starter cards are every captain's; each skill gives a card at
  levels 30, 60 and 90; ports, markets, cities and capitals sell shop cards; supply cards are made in your skills
  (Smithing's Grapeshot, Crafting's Smoke Pot, Herblore's Bitter Draught, Cooking's Hot Meal) and used up as they are
  played; rare cards drop from bands; a brig or a bigger ship adds a Broadside for each cannon and a Brace. Three charm
  slots take rule-benders: the Wayfinder's Compass, the Seafarer's Hat and Coat, the Albatross, a Defence Skillcape
  and the trophies bands drop. Owning one is enough.
- **The hold.** Each vessel has a hold for bank items: one kind of item a slot, in any amount (dinghy 6, longboat 12,
  brig 18, galleon 24, clipper 30, and a row of six more at Voyage 35 and 55). Stow items from the bank's item panel and take them
  back on the Voyage page, standing on the vessel or next to it. The hold is kept in the mod's save data: back up first
  (see Backups) or take everything out before you remove the mod.
- **Cargo runs.** Once a dungeon near a port is cleared, its harbour board (on the map's Here panel at the port)
  posts requests: goods from your bank, packed 50 to a Sack or Crate (made in Crafting), carried in your hold to a
  port you have found at least 12 hexes away by sea (so a board stays bare until you know a second port). Requests
  grow with your level in their trade, and a big one goes in several loads. Delivering pays twice what the goods sell
  for, plus GP and Voyage XP for every hex. Boards change every 3 days; you can carry 3 runs at once, listed under the
  Hold on the Voyage page. Packed cargo stays in the hold until it is delivered. When the way needs a bigger hull
  than yours (open sea, or an island your boat can't land on), the request says which one. With timed travel on, a
  run is due half again its plain trip after you take it (every load there and back for the next at your fastest
  ship's pace), and keeps that deadline if timed travel is turned off later; late, it pays only what its goods sell
  for, and no XP.
- **Notices.** Every harbour board posts a few tasks each season: set foot on a place you have not found yet and
  can reach today, or bring goods you gather after taking it to a port you know. Once no place is left to find near a
  port, its board posts a passenger instead: carry them to a place you have found, a berth taken in every vessel, and
  they pay their fare when you stand there. One task at a time; it pays GP and Voyage XP, now and then a rumour besides.
  Goods to bring and passengers are on a deadline with timed travel on, as cargo is; late, goods pay only what they sell
  for and a passenger half the fare, and no XP.
- **Sea charts and rumours.** A board sells the chart of its port's sea and its neighbours': it clears the fog, and
  the price falls as you clear the fog yourself. Working near a town, port or market, you sometimes hear a Tavern
  Tale or a Sailor's Rumour; read it from the bank to lift the fog round a place you have not found. Surveying stays
  yours.
- **Where you start.** A new character chooses once: the game's own start, or a random start somewhere else you can
  live and grow from. On an island, the boat that brought you there is yours.
- **Markets with prices.** Each market pays well for some goods (140 to 180%) and little for others (60 to 80%);
  worked goods fetch 20 points more than raw ones. You learn a market's prices by visiting it: the bank's Sell block
  shows the price here and the best and worst you know, and the journal keeps a ledger. A market can be flooded:
  selling a lot of one kind of goods there brings its price down, to half at most (a city takes twice as much before
  it gives, the Capital City four times, and every Voyage level a little more), and it climbs back to full within 24 h
  of game time. The Sell block says how far down it is and when it is back.
- **Port happenings.** The ports don't stand still, offline too:
  - **Shortages:** a market wants one item you have owned at 250% of its price for 48 h, up to 5,000 of it; once that
    many are sold there, it is filled.
  - **Festivals:** each season a city or the capital holds a fair for its first 24 h (the Planting Fair, the Regatta,
    the Harvest Feast, the Midwinter Market) and pays ×1.5 for that season's goods.
  - **Blockades:** a band shuts a sea for up to 72 h: its bands are a tier worse and met twice as often on the deep
    water, by you, your walking Folks and your couriers' packets alike. Win 3 fights there (your own or a courier's)
    to lift it, for a bounty from its port and Pilotage on that sea. While it holds, a cargo run to or from its port
    pays 25% more.
  - **News travels:** a port's board lists "Word from the harbours", the happenings at the markets and seas you know,
    each once its news has reached that port (30 minutes of game time a hex). A place you don't know is never named,
    but a Tavern Tale read while one has something on names it. Welcome Back tells you what you would have heard.

  The Journal's chapter "The world moves" has the rules; the Sell block, the Here panel and Places show what is on.
- **Treasure maps.** Bands drop them now and then (the rougher the ground, the better the map), beating the rival
  always gives one, and a cargo delivery near a wreck sometimes turns one up. Read one from the bank (a Weathered Chart needs
  Cartography 40, a Captain's Map 80; at most 5 held) and it gives a clue that fits one hex on the whole map: the
  Journal's Maps held band keeps it. Dig there from the Here panel: 30 minutes, an hour or two by the map, a timer
  that runs beside your skill and offline, stopped if you leave the hex. A wrong hex costs the time; three and the map
  falls apart. The right one pays GP and Pitch, and maybe a Bank Slot Token, a card, a Mastery Token or half a Signet
  Ring. One Captain's Map in four is guarded by a band.
- **Into the fog.** On a hex not surveyed yet, Explore there sets off a voyage that surveys its own way: each fog hex
  ahead is surveyed at Cartography's pace (its XP and finds as usual) before you sail in, and you may survey a hex or
  two beside the route as well. A hex your Cartography can't survey, nor will by the time you get there, bars the trip.
  Fog hexes are paid as you reach them.
- **Timed travel.** Travel is the work you are doing, like a skill: a land hex takes 6 minutes on foot (longer on
  rough ground, snow and lava), a sea hex 5 minutes in the dinghy down to 2 in the galleon and 1.5 in the clipper. Each hex is paid as you
  enter it, and Stop here on the Voyage page keeps the hexes reached. Before setting off, pick up to three things to
  do on arrival; the first that can start, starts. When the route meets a storm and a set-off up to 3 hours later
  meets none, Set off offers Wait out the storm: the voyage then sets off by itself (moving, or Cancel on the Voyage
  page, calls it off). Starting something else under way asks first. The voyage goes on
  while the game is closed, and Welcome Back tells where it ended. It is a setting, on by default; off, travel is
  instant as in the base game. The journal's Miles behind me keeps a receipt for each of the last five voyages: the
  fares, food, fuel, spoilage, hull wear and encounter tolls against the XP, foraging, encounter purses and loot, and
  the cargo pay collected where it ended, and what the fittings and duties did: the food the Cook and the stove saved,
  the wear the copper and the Bosun saved, the bands the Lookout kept off and the fights the Gunner was at the guns.
- **Plan a voyage.** From Voyage 15, Plan voyage (on a journal page, a cargo run, your Slayer task or a popup that sends you elsewhere)
  shows the route, the stops to stock up and the cost. Choose the cheapest way, the fastest (it weighs the wind, storms and
  the ground; with Timed travel on) or the fewest hexes (a hop between ports counts as one). With Navigator's Charts (Voyage 50, bought once at a port for
  10,000,000 GP and 100 Pitch) Set off makes the whole trip in one go (in time, with Timed travel on), and On arrival starts the work you planned.
  Make a place your home from the map's panel and Plan home is one click away; the last places you set off for wait
  under Recent places.
- **Standing routes.** With the Route Book (Voyage 85, bought once at a port for 75,000,000 GP and 200 Pitch, Navigator's
  Charts owned) you set a loop of 2 to 6 stops on the map, with the work to do at each and how long to stay. Start it and
  it sails, works and sails on by itself, online and offline, until stopped or for the laps you pick. Every lap pays the
  fares, food, fuel and wear of an ordinary voyage; from the second lap its hexes pay half their Voyage XP. It never takes
  cargo, sells or answers a notice for you, and it is held, with the reason, when a leg can't be sailed.
- **On land.** The shop's Voyage tab sells Sturdy Boots, a Pack Yak, a Riding Horse, a Unicorn and a Griffin, each making land
  hexes quicker to cross (cheaper instead with Timed travel off), and from Voyage 35 a Crossroads sign that carries a place's gifts with you.
- **The Seafarer's Outfit.** Hat, Coat, Breeches and Boots in the Shop's Township tab, right before the Skilling
  Outfit Upgrade, at the game's outfit price and gating (100,000 GP each; Township 10 / 20 / 40 / 60 and 20 / 40 /
  60 / 80 tasks). Each piece gives +2% Voyage XP; all four worn also cut the rations and fuel every hex costs by 10%.
- **The Albatross.** A Summoning familiar of your own (Summoning 40, tier 2: 8 Green and 6 Silver shards and nine
  Sacks or seven Crates). Worn, it cuts rations and fuel per hex by 10% and spends one charge every hex
  you travel; its mark turns up while you travel with Summoning unlocked. Pair it with an Ent (-20% fuel), an Octopus
  (-20% rations), a Leprechaun (+15% GP from cargo runs and harbour tasks), a Salamander (one hull-wear point in four
  forgiven after each leg) or a Minotaur (bands ask half the toll). With Throne of the Herald, an Eagle makes a timed voyage
  10% quicker and an Owl lights one hex further at night.
- **The Voyage Skillcape.** At Voyage 99, in the Shop's Skillcapes tab before the Cape of Completion, 1,000,000 GP:
  +15% GP from cargo runs and harbour tasks, one hull-wear point in ten forgiven, timed voyages 5% quicker. With
  Throne of the Herald the Superior Voyage Skillcape follows at 120 (10,000,000 GP: +25% GP, three wear points in
  twenty forgiven, 10% quicker, bands ask 15% less toll).
- **Barnacle.** Voyage's pet, a ship's cat found on the hexes you travel, likelier the higher your level: every hex
  rolls as a six-minute action does for the game's own pets, so at 99 the cat turns up in some 700 hexes. Aboard, the
  rats keep off the stores and the rigging: -5% rations a hex, one wear point in twenty forgiven.
- **Ancient Relics.** In that game mode Voyage's level cap rises with the game's own skills (the dungeons' random
  picks, to 100 and 120 with Impending Darkness and Throne of the Herald, abyssal levels with the Abyss depths). Voyage has its own relic set, found hex by hex at sea and on land (0.05% a
  hex each) and on reaching Voyage 20 and 99: Relic 1 (-10% rations a hex), Relic 2 (-10% fuel), Relic 3 (+10% GP
  from cargo runs and tasks), Relic 4 (one hull-wear point in five forgiven), Relic 5 (+10% Voyage XP, timed voyages
  10% quicker) and, with all five, the Voyage Master Relic (+5% non-combat skill XP, +5% of your max hit added to
  your min hit, bands ask half the toll, one hex more of sight on a lit hex at night). Hexes also have a 1% chance to drop 150 **Voyage Lesser Relics**, a consumable for
  your Consumable slot (+5% Voyage XP, -5% rations and fuel a hex, -5% damage taken) that spends a charge every hex and
  every attack of yours. Every cut has a ceiling, whatever you wear: rations, fuel and forgiven wear stop at 50%,
  time at 25%, tolls at 75% off.
- **The Captain's Journal.** The book button on the Voyage page (or the J key) opens a journal of chapters on every
  rule (notices, charts and rumours too), guide pages that turn up as you meet things, the markets' ledger and maps of where resources are.
  Its Places list where you fought, the ports you used and what you did there, the markets, and the islands you set
  foot on; search them by place, land, monster or what a monster drops.
- **The storyline, "The fare for Jonas".** A story card under the Wayfinder's Compass shows the step you are on, its
  goal and what it pays; the Journal's Story tab keeps every scene. It begins with a captain's first week, seven
  lessons on the page, the map and the ports (an older character finds the ones it has already done behind it, and
  the week can be skipped). Then three acts on the world map, each opening when you are ready for it:
  - **Act I, the Old Man's chart** (Voyage 15 and a boat): four steps from the Beginning Port to the Beacon Port and
    home with Kit. It pays 200,000 GP off the longboat and a quarter to a half of its goods.
  - **Act II, the Long Run** (a longboat, and a dungeon near the Beginning Port cleared so its cargo board is open):
    five steps, from a smith's bill and a relief parcel to a cook's tin and a boat on the rocks. It pays toward the
    brig's goods, the runes for 25 casts of Superheat II, and a Galley Stove.
  - **Act III, the last lighthouse** (Voyage 45 and a brig): five steps under cloud to the lighthouse watch and Mara's
    passage home. It pays toward the galleon's goods and ends with Keeper of a Berth: timed voyages take 3% less time.

  Each step pays in the game's own items, a help with the next step, never a carry. With Worker Folks, an Elder and
  one of your Folks have a line in the scenes.
- **Your page, your panel.** Drag the Voyage page's blocks by their title (hold a moment on a phone), into the other
  column or across the whole page above or below both, and fold the ones you seldom need; Reset layout puts them
  back. On the map, tap the panel's top line to fold it to a strip; on a phone, hold its triangle to shrink it to a
  small square, and tap the square to get it back as it was.
- **Night.** From 21:00 to 05:00 on your own clock, the fuel a trip leaves over lights the way, and every lit hex gives
  25% more Voyage XP, and at sea it sees a hex further into the fog; a dark sea hex (no spare fuel) sees a hex less.
  Light never takes the fuel a trip needs.
  Astrology levels make the light go further. You can move the night in the settings, or switch it off. Very rarely
  a lit hex at sea turns up a Steersman's Chart: read it from the bank to clear the fog of the sea you are on.
- **Worker Folks.** Needs Worker Folks 1.3.0 or later; an older one is left alone and works as it always did. With
  Worker Folks loaded, hiring needs a town or port, like Township. Every Folk stands on a hex:
  it is hired or picked for a skill on yours, works only what its hex allows, and you manage it from within a hex. A
  Folk whose skill you take back keeps that job in mind, and you can give it back from anywhere. Cartography stays
  yours: its page has no Worker box while Voyage is loaded, its rules on or off.
  Folks can also come along with you: each needs a berth on the water (dinghy 1, longboat 2, brig 6, galleon 12), and
  each eats from the stores by its rank and burns fuel as you do. On empty stores they go hungry and lose a tenth of
  their HP every hex, and hunger can kill. Put them ashore on land and pick their work there. The Crew block on the
  Voyage page lists them.
  A Folk with you can take one duty aboard from its Duty button in the Crew block, one Folk a duty: Cook (rations go
  further, more at a lit Galley Stove), Navigator (sailing into the wind slows you less), Lookout (fewer sea bands by
  day), Gunner (Broadsides hit harder) and Bosun (more hull wear given back). A duty is a paid job: the Folk's wage,
  and Hiring XP while you sail (Worker Folks 1.15.0 or later; with an older one a duty earns Hiring XP in port too). Each rank works a duty better, and Hiring mastery 99 counts as one rank up; a Foreman
  adds more: the Lookout shows a band's first card, the Gunner gives a card more in round 1, and the Bosun with a
  Carpenter's Locker patches under way. The duties worked when you set off count for the whole voyage; a Folk unpaid,
  on strike, cooling down or without a free Shift Slot does nothing, and the Set off popup says so.
  With Walking Orders from the Voyage shop (Voyage level 30), a Folk with you or within a hex can be sent alone to
  work at a place your Journal found: pick the skill, the resource and the place, or press Send a Folk here on a
  Journal resource page. It walks on foot over land you know, packing its food and fuel from the stores, and starts
  the work when it arrives, offline too. The map shows it with a boot badge and its road dashed; Stop here halts it.
  On rough ground it can meet a band, as you do (see Bands on road and sea); the Send dialog lets you lend it one card
  from your deck for those fights.
  A Folk on the hex where you pitch a tent puts it up for you (see Tents), its own skill set aside meanwhile, so you
  can go on; the camp works for your Folks as for you, and they stay when you strike it.
  Folks learn travel traits from the road, through Worker Folks' trait slots: time at sea in a berth, rough ground and
  long walks alone, the miles travelled, a week's work on one hex, work and sales near a market, nights on the road,
  storms and hungry hexes each teach one. Some help (walk faster alone, eat less at sea), some trade one thing for
  another, and two only hurt until they fade. You see a
  trait once it is learned; the Crew help lists the ones your Folks have. A Folk with Merchant on an outpost lets you
  sell there at half price, and a Haggler near a market adds to your sales. The card names the outpost a Folk is on.
  **Folks hold what they make** (needs Worker Folks 1.9.0 or later). A Folk away from a city, capital,
  port or market, and the hex next to one, keeps what it makes and the GP it earns in its own room, and works only from
  the inputs in that room: it stops "Haul full" or "Out of inputs" until you come. Stand within a hex of it (arriving
  or standing) and its haul goes to your bank on its own; Restock in the map's panel fills its room with its recipe's
  inputs from your bank. A new kind of item with no bank slot stays with the Folk until you have room. A Folk that
  comes aboard or reaches a bank place empties its room to your bank. The map rings the badge of a Folk that stopped.
  Bags (Worker Folks' Satchel, Pack and Frame Pack) make the room bigger.
  **Tent depots** (needs Worker Folks 1.11.0 or later). A tent you pitch away from a bank place (not within a hex of a
  city, capital, port or market) holds a depot of 48 h of work for the Folks within a hex of it: what they make fills
  their own room first, then the depot, and their inputs come from their own stock first, then from it. A Folk near
  two tents uses the nearer. The Here panel's Tent depot row shows how full it is, and its Restock all fills it from
  your bank with the inputs of every Folk near the tent, the same number of hours for each. Standing within a hex of
  the tent collects the depot with its Folks' rooms; striking the tent sends what the depot holds to your bank.
  **Supply lines** (Worker Folks 1.11.0, from Hiring 60): one Folk can supply another only while the two stand within
  a hex of each other, or both within a hex of the same tent, and you set the line from within a hex of the supplier.
  A move or a strike that takes them apart cuts the line, with a notice.
  **The Quartermaster** (Worker Folks 1.11.0) has to come along with you: give the job to a Folk in your crew (Come
  with me first). Put it ashore or send it walking and it is no longer the Quartermaster.
  **Couriers** (needs Worker Folks 1.12.0 or later). With the Courier's Licence from the Voyage shop (Voyage 45), give a
  Folk the Courier job: it takes a Shift Slot and draws its rank's wage. Press Route in the Crew block and pick up to 12
  stops on the map (Folks, tent depots and bank places, at least one bank stop). The courier walks them in order, takes
  what your Folks hold and brings it to your bank. It packs its food at bank stops, crosses water by packet for a fare,
  carries Township commission goods, and earns travel traits, Hiring XP and mastery. You can change a route at any bank
  place or within a hex of the courier; the change starts at its next bank stop. With **Supply Contracts** (Voyage 75) it
  also brings your Folks their inputs from the bank, and from Hiring 60 carries supply links between two Folks on its
  route who stand too far apart to hand over.
  **Boats for your Folks.** The Shipwright builds them at a port with a shore beside it; you never sail them yourself. A
  **Fishing Boat** (Voyage 30, 500,000 GP, 150 Willow Logs and 10 Pitch) takes the Folk who holds Fishing out to sea, up
  to 2 hexes from land, while you sail on. Stand within a hex of its landing, press Put out in the Ship block and pick the
  Folk and the fish; it rows 5 minutes a hex and fishes until you call it in. A **Tender** (Voyage 50, a second at 80;
  3,000,000 GP, 200 Oak Logs, 30 Iron Bars and 20 Pitch, the second three times the GP) is the Courier job with a boat: it
  rows its route along the coast and brings the catch ashore, which a courier on foot can't. A fishing boat loses 2% of
  its hull an hour and a tender 1% every 40 hexes; under 50% the Folk fishes at ×0.8, and at 0% the boat rows home until
  you repair it on its landing with logs and Pitch. A storm stops the work and takes 5%; ice holds the boat until the thaw.
  Now and then on a long crossing a stowaway climbs out of the hold, when there is a berth for one more: hire it as a
  Trainee at half the Shop's price while it is aboard, if you have the licence and a free crew slot (it still counts as
  a hire, so the Shop's next one costs more), or it goes ashore at the next port or land you stop at. Until then it
  takes a berth and eats from the stores like the crew.

  **On the road** (needs Worker Folks 1.13.0 or later). Couriers meet the bands too: bandits on land, pirates on a
  packet's deep-sea hexes. The courier fights with its own deck and the card you lent it in the route editor; the
  claim is 15% (bandits) or 25% (pirates) of what its load would sell for, paid from your GP, and a loss wounds it.
  Offline it walks on and its band waits in your fold. A courier gets back 25% of its max HP at each bank stop, and on
  the road heals 3% a hex for twice its road food; Footsore fades after 10 bank stops. The route editor refuses a bank
  stop whose way could never be fed, and a courier tops up its road food at places on its way.
  A Folk that dies on the road, by a band or by hunger, leaves a **cairn** where it fell with everything it had: its
  load, purse and gear. Cairns show on the map and in the Here panel; collect one from its hex or the next. A band's
  kill stays guarded by that band: beat it, see it off or pay its toll to collect. At most 20 cairns are kept; the
  oldest goes to your bank.
  Now and then a courier or a Folk walking alone meets something on the road (a short cut, a farmhouse, a lost
  traveller) and asks you what to do; left unanswered it costs a little time or road food, never a load or a life.
  Back from offline, Worker Folks' popup and Voyage's bands share one window: Next leads from one to the other.

## The Abyss (with Into the Abyss)

With the Into the Abyss expansion, the Swirling Abyss becomes a portal to **The Abyss**, a map of its own: 588 hexes
in five areas, from the Gate waters to the Void's edge, fogged until you survey them with Cartography.

- **The way through.** Stand on the Swirling Abyss or next to it and the map offers to take you through; you come out
  at the Swirling Gate, and stepping back brings you out where you went in. The step is free. Your vessels, their
  holds and crew come with you, and the game turns to the Abyssal realm once it is open to you. The portal stays shut during Golbin raids, while you are under way, and while a vessel
  of yours is being careened or fitted.
- **One realm per map.** Abyssal work (Abyssium, abyssal trees, fish, crops, thieving targets, Harvesting, abyssal
  constellations, the Abyss's combat areas, strongholds and depths) is done on the Abyss, under the same rules as at
  home: terrain, workshops, zones and the one-hex grace. Melvor's work is done on the world map. A skill set to the
  other realm is refused with the way to the portal, and work still running when you step through stops.
- **Paying the way.** Abyss hexes are paid in Abyssal Pieces, hex by hex; a hex they don't cover is paid in GP at its
  own price. The deeper the area, the dearer the hex. Boots and mounts cut only the GP of a land hex.
- **Harbours and the portage.** Six harbours on two seas. Once the Abyssal realm is open, their boards post cargo runs
  among themselves and through the portal to the ports at home. At Crimson Village your vessel is hauled over a
  two-hex road between the seas.
- **Skies, not seasons.** The Abyss has its own skies (gloom, ash fall, void squalls, still air) and void storms; the
  **Abyss weather** setting turns them off.
- **Folks** (needs a Worker Folks newer than 1.15.0) come through with you, and can live and work on the Abyss. Walking alone, courier routes and supply
  lines there need the Abyssal Walking Orders, Courier's Licence and Supply Contracts from the Shop, bought with
  Abyssal Pieces. No road crosses the portal.
- **Abyssal levels and the skill tree.** On the Abyss, hexes travelled (and, at a smaller rate, cargo runs and harbour
  tasks finished there) pay **abyssal Voyage XP** instead of Voyage XP; Voyage gets abyssal levels up to 60 like the game's skills.
  Each abyssal level is a point for Voyage's skill tree (**View Skill Tree** on the Voyage page), three wings of five
  nodes and a keystone each:
  - **Course:** walking and sailing time, hexes needed a Pilotage level, storm wear, the Abyss's travel cost; keystone
    *Running free* (with the wind 20% faster, straight into it 20% slower).
  - **Purser:** spoiling, hold slots, cargo pay, fuel a hex, abyssal Voyage XP; keystone *Short rations* (a quarter fewer
    rations a hex, but every band fight starts with 3 less Resolve).
  - **Hull:** repair time, hull wear, fitting work, crew duty strength, the Bosun's wear given back; keystone *Pressed
    crew* (crew duties half again as strong, but a quarter more hull wear at sea).

  Only one keystone at a time. **Re-plan** in the tree window gives every point back for 250,000 Abyssal Pieces, twice
  that each time after. Storm and wind texts and the Journal show your own numbers once the tree changes them.
- The Captain's Journal has a chapter on the Abyss. Without the expansion nothing of this shows.

## Settings (Mod Settings, under Voyage: Rules, Travel, Display and Keys)

- **Voyage rules**: off, nothing is locked by location.
- **Strictness**: Strict locks gathering and crafting; Relaxed locks gathering only, and keeps Firemaking and Cooking on dry land and Archaeology at its dig sites.
- **Resource zones**: each ore, tree, fish, crop, thieving target and constellation is found only in its own places (iron and copper
  are in different regions; the panel's skill icons list what is found on your hex, and on the Woodcutting, Mining,
  Fishing, Thieving and Astrology pages each one that can't be started there says "Not here"). Off: the skill's terrain
  decides alone.
- **Combat needs its area** and **Trade only near markets**: each can be switched off on its own.
- **Provisions**: off, moves take nothing from your stores and sailing wears nothing.
- **Local supply**: off, every place loads as much as your bank holds.
- **Spoilage**: off, nothing in the stores goes off.
- **Folks hold what they make** (shown with Worker Folks 1.9.0 or later): off, every Folk works from your bank wherever
  it stands, and the tent depots go to your bank (as they do with Voyage rules off).
- **Night** and **Move the night (hours)**: night on or off, and when it falls (−12 to 12 hours from 21:00 to 05:00).
- **Motion on the map**: while a voyage is under way the traveller walks and the vessel rolls; off, they stand still.
- **Open the journal by its cover**: the cover and a few turning pages on every open, not only the first time.
- **Keys**: G centres the map on you, J opens and closes the journal, M opens the map, Q opens and closes the harbour
  board of the port you are at, P opens and closes the map's Places. Each can be changed, or left empty to turn it
  off.

## Backups

**Safety copies.** Voyage keeps a few automatic copies of its progress in this browser, outside the game's save, about
every 10 minutes and when you leave the tab, at sea too. If the game ever saves without the mod, the next load with the
mod brings the highest copy back for the same character, saves and reloads. If that fails (a browser out of storage
space, most often), Voyage says so, keeps the copy for the next time you open the game, and gives it to you as a backup
code. They stay on this device, so a backup code is still the way to move or keep your progress for good.

The game drops a mod's skill, items and shop purchases the first time it saves without the mod: turned off, removed,
or failing to load after a game update. **Back up Voyage**, at the foot of the Voyage page, gives you a code to copy or
download as a text file. It holds your level, the map you have charted, the journal, your vessels with their holds
and cargo, your Voyage items and shop purchases, and your settings. With Into the Abyss it also holds the Abyss map
as the game keeps it: the hexes you have surveyed there, the places you found and your hex on it (the game forgets
that map too when it saves without the mod), your abyssal level and the skill tree. A restore never takes survey or places away. With Worker Folks loaded, the same code holds all
of Worker Folks too: its Folks, gear, wages and purchases, where they stand, how they travel and the travel traits
they learned. One code brings both mods back. (A Worker Folks too old to back itself up gives only where its Folks
stand, how they travel and their travel traits.)

**Restore Voyage** takes the code or the file, shows what it holds, what it replaces and what comes back, then saves
and reloads the game. Worker Folks comes back first, with its own summary in the same window, then Voyage. Items are
topped up to the backup's count, never doubled, and nothing gathered since is lost: goods moved between the bank and a
hold since then move back, and the window lists what you no longer have and can't come back. A cairn you collected since
stays collected, and one whose Folk comes back with Worker Folks goes, its goods with the Folk. Neither works while a voyage
is under way or Adrift. A backup made with Worker Folks and restored without it leaves the Folks out: turn Worker
Folks on first to bring them back too. A Worker Folks backup code goes to Worker Folks' own Restore, at the foot of
its Hiring page. Nothing is backed up by itself: make a fresh code before you turn the mod off, remove it or update the
game.

## Themes

The Voyage page, the map panel and the mod's popups follow the game's theme: Light, Dark or Super Dark (Settings).
The Captain's Journal keeps its parchment in all three.

## Languages

Every text of the mod comes from its language files. It ships in English, German, French, Simplified Chinese,
Traditional Chinese and Japanese; the game's language setting picks the matching file, and any other language shows
English. In Japanese the mod marks the page as Japanese, so lines break between phrases.
Corrections from native speakers are welcome.

## Safety

If the game's map ever differs from the mod's terrain table (an expansion update, for example) the mod says
so once and turns the locks off until it is updated. The mod keeps its own data in your save under its own name:
the Voyage skill, your vessels and their holds, cargo, tasks, the fog you have charted, the journal. The game's own data is left as it is. Removing
the mod drops all of its data: make a backup first (see Backups), or take your items out of the holds (packed cargo can't come out).

## For mod authors

[API.md](API.md) lists what another mod can build on: Voyage's ids and modifiers, the starts it can refuse, how travel works
with it, and its map data.

## Known issues

- **A save made while the mod is off starts Voyage over.** Remove the mod, or turn Atlas of Discovery off, and save:
  the game drops everything of Voyage's from that save, as it does with any mod's data. The skill and its level, your
  vessels and their holds, the compass and the journal are gone. Put the mod back and the character begins as a new
  one: the level from the hexes you have surveyed, the starter kit, the start choice, the welcome and its 2,500 GP
  once more. Make a backup before you remove the mod (see Backups): Restore Voyage brings it all back. Without one,
  take your goods out of the holds first, and don't save with the mod off if you mean to come back to your voyage.
- **Balanced by simulation.** The pace of Timed travel over weeks of play comes from the mod's own simulation of a
  captain's week, not from a week at the keyboard; sea chart drops from gathering, treasure maps from a delivery near
  a wreck and the Ancient Relics drops are rare enough that they were checked by their numbers, not seen in play. If your game tells another story, say so on
  the mod page.

## Credits

The Captain's Journal is set in two open-source typefaces, with thanks to their makers:

- **EB Garamond**, by Georg Duffner and Octavio Pardo (The EB Garamond Project Authors), a revival of Claude
  Garamont's sixteenth-century types: the journal's text and italics.
  [github.com/octaviopardo/EBGaramond12](https://github.com/octaviopardo/EBGaramond12)
- **IM Fell English**, by Igino Marini, a digitisation of the Fell Types that Bishop John Fell gathered for Oxford
  in the seventeenth century: the journal's headings.
  [fonts.google.com/specimen/IM+Fell+English](https://fonts.google.com/specimen/IM+Fell+English)

Both are released under the SIL Open Font License 1.1; their licence texts ship beside the fonts in `assets/fonts/`.

Built by a developer using assistive AI.

## License

MIT. The source is included in the zip; see `LICENSE`.

The MIT License covers the mod's code and its own art. Two kinds of files are not under it:

- **The fonts** in `assets/fonts/` (EB Garamond and IM Fell English) keep the SIL Open Font License 1.1; their
  licence texts ship beside them.
- **Nine icons are built from Melvor Idle's own sprites**, recoloured or reassembled with the Voyage badge, and stay
  the property of Games by Malcs: `assets/skillcape.webp`, `assets/skillcape_superior.webp`,
  `assets/lesser_relic.webp`, the Seafarer's Outfit pieces `assets/seafarers_hat.webp`, `assets/seafarers_coat.webp`,
  `assets/seafarers_breeches.webp`, `assets/seafarers_boots.webp`, and the Albatross tablet and mark
  `assets/albatross.webp`, `assets/mark_albatross.webp`. They are included only so the mod looks at home in the game.

Melvor Idle is a trademark of Games by Malcs; this mod is not affiliated with or endorsed by them.
