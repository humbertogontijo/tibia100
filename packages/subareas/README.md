# @tibia100/subareas

Where each Cyclopedia subarea lies on every floor, as an estimate we can measure.

CipSoft's client ships a shape (mask) only for the 212 subareas it draws on floor 7. The
other 233, and every floor off the surface, have no shape anywhere in the client. Its static
data and minimap (floors 0–7) have nothing more on subareas either. This workspace grows the
rest from what we do know, and scores the method against what CipSoft does publish.

## Method

1. **Walkable world**: TibiaMaps' floor images (built from real client minimaps), merged with
   the local Tibia client's own minimap folder when there is one.
   - Grey path pixels are walkable.
   - Small yellow patches (≤ 12 tiles) on the map are floor changes (stairs, ladders, holes,
     rope spots). Larger yellow patches are terrain.
   - A floor change links to the floor changes facing it (within 2 tiles) one floor up and
     down.
   - Crystal Server's teleports (`@tibia100/crystal-server`) are one-way links, and its door
     tiles are walkable.
2. **Starts**:
   - CipSoft's floor-7 masks, as they are.
   - map.dat's subarea labels, and its NPCs, each tagged with a subarea.
   - 150 steps behind those, so official starts win wherever they compete:
     - TibiaWiki pins: `{{Mapper Coords}}` in the infobox `location` of the page named like
       the subarea. A pin on floor 7 inside another subarea's mask is dropped, because it marks
       an entrance.
     - **Creature fingerprints**: for each maskless subarea, the pockets in its area whose
       Crystal Server spawns are mostly the creatures TibiaWiki lists there (the page's
       `{{CreatureList}}`, plus every creature whose wiki `location` links to the page).
       Creatures found in many places (rats, bugs) count less.
3. **Growth**: every walkable tile goes to the start it is the shortest walk from: a step costs
   2, a diagonal 3, and a floor change or teleport 40.
4. **Islands**: tiles no walk reaches (levers, scripted doors, boats) go to the nearest grown
   tile on their floor.
5. **Pocket vote**: off the surface, each walkable patch between floor changes goes wholly to
   the subarea holding most of it, unless two subareas' official starts stand in it.

Each subarea records what its shape rests on (`basis`): `mask`, `official` (map.dat points)
or `wiki` (pins or creature matches only). 382 of the 445 subareas get a shape.

## Measured accuracy

`bun run evaluate:recipe` scores the production recipe; `bun run evaluate` takes the flags
one by one.

**Off the surface**: map.dat tags each of its ~1,300 NPCs with a subarea, and 400 of them
stand underground. The NPCs are split into 5 groups by (subarea, floor), and each group is
hidden in turn and predicted from everything else. This is harsher than production, which
keeps every NPC:

| NPCs                          | Right (this method) | Right (surface mask above, the old rule) |
| ----------------------------- | ------------------: | ---------------------------------------: |
| Above floor 7, masked         |                 93% |                                      80% |
| Below floor 7, masked         |                 70% |                                      40% |
| Below floor 7, maskless       |                 56% |                                       0% |
| All                           |                 85% |                                        — |

How each step moved the "all" figure:

| Step                                   | All |
| -------------------------------------- | --: |
| Walk from labels, NPCs and masks       | 64% |
| + islands                              | 79% |
| + wiki pins behind a head start        | 80% |
| + pocket vote                          | 81% |
| + creature fingerprints                | 83% |
| + teleports                            | 85% |
| + doors                                 | 85.2% |

**Surface** (`--experiment surface`): all 212 masks are hidden and each subarea is grown from
its label and NPCs only. On floor 7, 72% of tiles land in the right subarea, and the median
match per subarea is 76%. This is the hardest case (open ground with arbitrary borders), and
it is not used in production, where the masks are known.

What didn't help, so it's not used:

- **More of Crystal Server's links.** Each Crystal Server link kind was added on top of the recipe:
  stairs and holes 83.8%, ladders and rope spots 85.0% (no change), scripted moves 82.8%,
  NPC travel 84.2%. Retuning costs didn't recover it.
- **Floors by subarea kind.** Cutting floors apart helps maskless caves (72% vs 67%) and hurts
  masked subareas (59% vs 72%). Charging masked subareas more to change floors only trades
  one for the other (85.0%, 82.0%, 80.7% overall).

  CipSoft seems to draw underground subareas by what lies under what more than by which
  stairs connect them, and a better-connected map lets surface subareas spill into caves
  that aren't theirs.

- Laying the masks on the floors above.
- Looser floor links (to any walkable tile).
- Other step costs.
- Wiki pins without a head start.
- Fingerprint thresholds (the results barely move).

**Remaining error**:

- 39 of the hidden underground NPCs belong to subareas nothing else places.
- Sibling subareas inside one cave system get split at the wrong place (Lower / Middle Spike,
  Glooth Factory floors).
- Places reached only by scripted teleports or levers go to the wrong neighbour.

## Commands

```sh
bun run fetch            # TibiaMaps floors, TibiaWiki pins and creatures into .cache/ (links: scrapers/crystal-map)
bun run evaluate:recipe  # score the production recipe
bun run build            # generated/subareas.json
```

The local client minimap is read from `TIBIA_MINIMAP`, or from the macOS client's default
folder. `TIBIA_MINIMAP=none` leaves it out. Without it, areas newer than TibiaMaps' images
(south of y 32768) have no walkable tiles.
