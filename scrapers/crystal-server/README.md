# @tibia100/crystal-server

What Crystal Server's world says about the Tibia map (upstream `zimbadev/crystalserver`, at the
commit pinned in `scripts/crystal.ts`), as static data in `data/crystal-server/`: spawns, NPCs,
bosses, and how to get around the map, `links.json` (`LinksFile`), described below.

| Kind       | From                                                                        | Count |
| ---------- | --------------------------------------------------------------------------- | ----: |
| `floor`    | stairs, ramps and holes (items.xml `floorchange`), with the engine's own destinations (`Tile::queryDestination`) | 26,903 |
| `ladder`   | ladders and rope spots: up one floor, one tile south (`Position:moveUpstairs`) | 3,699 |
| `teleport` | map items with a teleport destination                                        | 2,450 |
| `script`   | levers, magic walls and scripted teleports: the startup tables' ids by position (`data-global/startup/tables`), joined with the destinations quest scripts give those ids | 1,110 |
| `travel`   | NPC travel (boats, carpets): from the NPC's spot to each destination         |   270 |

Also included: `doors`, the 10,524 tiles holding a door, which a minimap may draw as wall.

Crystal is a community rebuild of the real map, so the links are evidence, not truth.
`script` and `travel` come from reading Lua with patterns. `packages/subareas` measures each
kind before using it.

```sh
bun run build   # sparse checkout in .cache/crystalserver (~60 MB), then generated/links.json
```
