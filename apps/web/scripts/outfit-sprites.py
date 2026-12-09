#!/usr/bin/env python3
"""Pack outfit and mount frames into one atlas per looktype for the outfit editor.

Reads the rendered frames tibiajs's qtclient extracts from the game assets
(`tools/extract/outfits.py`: `<looktype>/<phase>_<mount>_<addon>_<direction>[_template].png`, south
direction only) and writes, for every looktype the site catalog lists (outfits for both sexes, and
mounts):

  public/outfits/<looktype>.png   columns: walk phases, then idle phases (the standing frame, or
                                  the standing animation, e.g. Battle Mage); rows (outfits): for mount state
                                  1, 2 and addon layer 1, 2, 3, the frame then its colour template
                                  (12 rows); rows (mounts): the frame, then its template (2 rows)
                                  rows (creatures): addon layer 1, 2, 3, frame then template (6 rows)
  public/outfits/index.json       {"<looktype>": [walk frames, size, "o" | "m" | "c", idle frames, idle ms]}
  public/outfits/creatures.json   {
                                    "bestiary" | "bosstiary": {"<key>": [looktype, head, body, legs, feet, addons]},
                                    "race": {"<raceId>": [looktype, head, body, legs, feet, addons]}
                                  }

Creatures (bestiary and bosstiary) get their looks first from the game client's own static data
(`scrapers/game-ids/generated/qtclient.json`, refreshed by `bun run --cwd scrapers/game-ids
qtclient`): the look the Cyclopedia draws for each race id, colours and addons included. A creature
the client shows as an item (`lookEx`) gets no look. What the client doesn't list falls back to
crystalserver's monster files
(`monster.outfit = { lookType = … }`, matched to the catalog by `monster.raceId` /
`bosstiary.bossRaceId` / catalog `race`, then by name) when the crystalserver folder is given;
creatures shown as an item (`lookTypeEx`) have no outfit frames. Gaps crystalserver doesn't
cover are filled from `scripts/generated/tibiagg-looks.json` (tibia.gg Look Types list; refresh
with `python3 scripts/fetch-tibiagg-looks.py`), plus a few `EXTRA_LOOKS` for non-catalog
creatures the UI still draws (e.g. Mystic Jaguar), and Boss chances' world spawns that neither
cyclopedia lists (from `public/data/spawn-chances.json`, by name). The `race` map lets the UI resolve looks when
several wiki rows share a display name.

The extracted frames are the walk animation only, and the first walk phase is mid-stride, not
standing. The idle group (the standing frame, or the standing animation) is read straight from the
CIP assets next to them (`<qtclient>/data/assets`, via `<qtclient>/tools/extract/cip_sprites.py`);
without those, looktypes get no idle frames and stand on their first walk phase.

Usage (from apps/web, after `bun run site:data` so the catalog exists; crystalserver is optional):
  python3 scripts/fetch-tibiagg-looks.py
  python3 scripts/outfit-sprites.py ../../../tibiajs/apps/qtclient/data/aac/outfits \
    [../../../tibiajs/apps/crystalserver]
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

from PIL import Image

WEB = Path(__file__).resolve().parent.parent
CATALOG = WEB / "public/data/catalog.json"
DEST = WEB / "public/outfits"


SOUTH = 2  # pattern_x index (N, E, S, W)


class IdleSource:
    """The idle (standing) frame group of each outfit appearance, from the CIP assets."""

    def __init__(self, src_root: Path):
        qtclient = src_root.parents[2]
        tools = qtclient / "tools/extract"
        assets = qtclient / "data/assets"
        self.ok = (tools / "cip_sprites.py").exists() and (assets / "catalog-content.json").exists()
        if not self.ok:
            print(f"no CIP assets under {assets}: packing without idle animations")
            return
        sys.path.insert(0, str(tools))
        import cip_sprites as cip  # type: ignore[import-not-found]

        self.store = cip.SpriteStore(assets)
        apps = cip.load_appearances(self.store.appearances, cip.APPEARANCES_OUTFIT)
        self.groups = {
            look: app.groups[cip.FRAME_GROUP_IDLE]
            for look, app in apps.items()
            if cip.FRAME_GROUP_IDLE in app.groups and cip.FRAME_GROUP_MOVING in app.groups
        }

    def frames(self, look: int, layers: list[tuple[int, int]]):
        """{(phase, mount, addon, template): image} and the phase duration in ms, or None."""
        info = self.groups.get(look) if self.ok else None
        if info is None:
            return None
        x = SOUTH if info.pattern_x > SOUTH else 0
        out: dict[tuple[int, int, int, int], Image.Image] = {}
        for phase in range(info.phases):
            for mount, addon in layers:
                z, y = mount - 1, addon - 1
                if z >= info.pattern_z or y >= info.pattern_y:
                    continue
                for t in range(min(info.layers, 2)):
                    sprite = self.store.sprite(info.sprite_id(phase, x, y, z, t))
                    if sprite is not None:
                        w, h, rgba = sprite
                        out[(phase, mount, addon, t)] = Image.frombytes("RGBA", (w, h), rgba)
        if not out:
            return None
        ms = round(sum(info.durations) / len(info.durations)) or 100
        return info.phases, out, ms


def fit(img: Image.Image, size: int) -> Image.Image:
    # Frames are bottom-right anchored (the creature stands on the bottom-right tile).
    if img.size == (size, size):
        return img
    canvas = Image.new("RGBA", (size, size))
    canvas.paste(img, (size - img.width, size - img.height))
    return canvas


def frame(src: Path, size: int) -> Image.Image | None:
    if not src.exists():
        return None
    return fit(Image.open(src).convert("RGBA"), size)


def pack(src_root: Path, idle_src: IdleSource, look: int, kind: str) -> tuple[int, int, int, int] | None:
    folder = src_root / str(look)
    meta_path = folder / "outfit.data.json"
    if not meta_path.exists():
        return None
    frames = int(json.loads(meta_path.read_text())["framesNumber"]) or 1
    layers = {
        "o": [(m, a) for m in (1, 2) for a in (1, 2, 3)],
        "c": [(1, a) for a in (1, 2, 3)],
        "m": [(1, 1)],
    }[kind]
    idle = idle_src.frames(look, layers)
    sizes = [Image.open(p).size for p in folder.glob("*.png")]
    if idle:
        sizes += [img.size for img in idle[1].values()]
    size = max(max(w, h) for w, h in sizes) if sizes else 64
    idle_n = idle[0] if idle else 0
    atlas = Image.new("RGBA", ((frames + idle_n) * size, len(layers) * 2 * size))
    for row, (mount, addon) in enumerate(layers):
        for phase in range(1, frames + 1):
            for t, suffix in enumerate(("", "_template")):
                img = frame(folder / f"{phase}_{mount}_{addon}_3{suffix}.png", size)
                if img is not None:
                    atlas.paste(img, ((phase - 1) * size, (row * 2 + t) * size))
        if idle:
            for phase in range(idle_n):
                for t in (0, 1):
                    img = idle[1].get((phase, mount, addon, t))
                    if img is not None:
                        atlas.paste(fit(img, size), ((frames + phase) * size, (row * 2 + t) * size))
    atlas.save(DEST / f"{look}.png", optimize=True)
    return frames, size, idle_n, idle[2] if idle else 0


LOOK_FIELDS = ("lookType", "lookHead", "lookBody", "lookLegs", "lookFeet", "lookAddons")
TIBIAGG_LOOKS = Path(__file__).resolve().parent / "generated" / "tibiagg-looks.json"
CLIENT_IDS = WEB.parent.parent / "data/tibia-client/qtclient.json"
SPAWN_CHANCES = WEB / "public/data/spawn-chances.json"

# A race id the client lists with an item look (`lookEx`): drawn as an item, so no outfit frames.
ITEM_LOOK: list[int] = []


def client_names() -> dict[str, list[int]]:
    """Normalized monster / boss name → look, from the client's static data (outfit looks only)."""
    if not CLIENT_IDS.exists():
        return {}
    raw = json.loads(CLIENT_IDS.read_text())
    out: dict[str, list[int]] = {}
    for table in ("boss", "monster"):
        for r in raw.get(table) or []:
            if r.get("look"):
                out.setdefault(norm(r["name"]), [int(v) for v in r["look"]])
    return out


def boss_chance_looks(
    catalog_keys: set[str],
    by_name: dict[str, list[int]],
    tibiagg: dict[str, list[int]],
) -> dict[str, list[int]]:
    """Looks for Boss chances' world spawns that neither cyclopedia lists (Fahim the Wise, Necropharus,
    "Cracklers"…), by name: the client's own look first, then crystalserver, then tibia.gg. Groups
    named in the plural fall back to one of them ("Tremor Worms" → Tremor Worm)."""
    if not SPAWN_CHANCES.exists():
        return {}
    names: dict[str, str] = json.loads(SPAWN_CHANCES.read_text()).get("names") or {}
    client = client_names()
    out: dict[str, list[int]] = {}
    for key, name in names.items():
        if key in catalog_keys:
            continue
        n = norm(name)
        for label in (n, n[:-1]) if n.endswith("s") else (n,):
            look = client.get(label) or by_name.get(label) or tibiagg.get(label)
            if look:
                out[key] = look
                break
    return out


def client_looks() -> dict[str, dict[int, list[int]]]:
    """`monster` / `boss` race id → look (or `ITEM_LOOK`), from the client's static data."""
    if not CLIENT_IDS.exists():
        print(f"no {CLIENT_IDS}: creature looks come from crystalserver and tibia.gg only")
        return {"monster": {}, "boss": {}}
    raw = json.loads(CLIENT_IDS.read_text())
    out: dict[str, dict[int, list[int]]] = {}
    for table in ("monster", "boss"):
        out[table] = {}
        for r in raw.get(table) or []:
            if r.get("look"):
                out[table][int(r["id"])] = [int(v) for v in r["look"]]
            elif r.get("lookEx"):
                out[table][int(r["id"])] = ITEM_LOOK
    return out

# Non-catalog creatures the UI still draws (creature checker), keyed like catalog entries.
EXTRA_LOOKS: dict[str, list[int]] = {
    "mysticjaguar": [1720, 0, 0, 0, 0, 0],
}


def norm(name: str) -> str:
    return re.sub(r"[^a-z0-9]", "", name.lower())


def load_tibiagg_looks() -> dict[str, list[int]]:
    """Normalized name/slug → [lookType, 0, 0, 0, 0, 0] from `fetch-tibiagg-looks.py`."""
    if not TIBIAGG_LOOKS.exists():
        print(f"no {TIBIAGG_LOOKS.name}: run scripts/fetch-tibiagg-looks.py to fill crystalserver gaps")
        return {}
    raw = json.loads(TIBIAGG_LOOKS.read_text()).get("byName") or {}
    return {k: [int(v), 0, 0, 0, 0, 0] for k, v in raw.items() if str(v).isdigit() and int(v) > 0}


def monster_looks(server: Path) -> tuple[dict[int, list[int]], dict[str, list[int]]]:
    """raceId / bossRaceId → look, and normalized monster name → look (outfit looks only).

    Prefer `data-global` (retail race ids); other `data-*` packs only fill gaps — crystalserver's
    crystal pack disagrees with global on a few race ids (horses, butterflies). Bosstiary bosses
    often set `bossRaceId` without `raceId`; both are indexed.
    """
    by_race: dict[int, list[int]] = {}
    by_name: dict[str, list[int]] = {}
    roots = sorted(server.glob("data-*"), key=lambda p: (0 if p.name == "data-global" else 1, p.name))
    for root in roots:
        for f in sorted(root.glob("monster/**/*.lua")):
            text = f.read_text(errors="replace")
            name = re.search(r'Game\.createMonsterType\("([^"]+)"\)', text)
            block = re.search(r"monster\.outfit\s*=\s*\{(.*?)\}", text, re.S)
            if not name or not block:
                continue
            fields = dict(re.findall(r"(\w+)\s*=\s*(\d+)", block.group(1)))
            look = int(fields.get("lookType", 0))
            if not look:
                continue
            vec = [int(fields.get(k, 0)) for k in LOOK_FIELDS]
            by_name.setdefault(norm(name.group(1)), vec)
            race = re.search(r"monster\.raceId\s*=\s*(\d+)", text)
            if race:
                by_race.setdefault(int(race.group(1)), vec)
            boss = re.search(r"bossRaceId\s*=\s*(\d+)", text)
            if boss:
                by_race.setdefault(int(boss.group(1)), vec)
    return by_race, by_name


def catalog_look(
    entry: dict,
    metric: str,
    client: dict[str, dict[int, list[int]]],
    by_race: dict[int, list[int]],
    by_name: dict[str, list[int]],
    tibiagg: dict[str, list[int]],
) -> list[int] | None:
    race = entry.get("race")
    if isinstance(race, int):
        tables = ("boss", "monster") if metric == "bosstiary" else ("monster", "boss")
        for table in tables:
            if race in client[table]:
                return client[table][race] or None
    if isinstance(race, int) and race in by_race:
        return by_race[race]
    for label in (entry.get("wiki"), entry.get("name"), entry.get("key")):
        if isinstance(label, str) and norm(label) in by_name:
            return by_name[norm(label)]
    key = entry.get("key")
    if isinstance(key, str) and key in EXTRA_LOOKS:
        return EXTRA_LOOKS[key]
    for label in (entry.get("key"), entry.get("name"), entry.get("wiki")):
        if isinstance(label, str) and norm(label) in tibiagg:
            return tibiagg[norm(label)]
    return None


def main() -> None:
    if len(sys.argv) not in (2, 3):
        sys.exit(__doc__)
    src_root = Path(sys.argv[1]).resolve()
    catalog = json.loads(CATALOG.read_text())
    creatures: dict[str, dict[str, list[int]]] = {}
    race_looks: dict[str, list[int]] = {}
    client = client_looks()
    if len(sys.argv) == 3 or client["monster"]:
        by_race, by_name = monster_looks(Path(sys.argv[2]).resolve()) if len(sys.argv) == 3 else ({}, {})
        tibiagg = load_tibiagg_looks()
        print(f"client: {len(client['monster'])} monster and {len(client['boss'])} boss looks")
        for metric in ("bestiary", "bosstiary"):
            found: dict[str, list[int]] = {}
            for e in catalog[metric]:
                look = catalog_look(e, metric, client, by_race, by_name, tibiagg)
                if not look:
                    continue
                found[e["key"]] = look
                race = e.get("race")
                if isinstance(race, int):
                    race_looks.setdefault(str(race), look)
            creatures[metric] = found
            print(f"{metric}: {len(found)} of {len(catalog[metric])} matched to a monster outfit")
        # Non-catalog keys the UI still draws (creature checker).
        catalog_keys = {e["key"] for m in ("bestiary", "bosstiary") for e in catalog[m]}
        extra = creatures.setdefault("bestiary", {})
        for key, look in EXTRA_LOOKS.items():
            if key not in catalog_keys:
                extra.setdefault(key, look)
        spawns = boss_chance_looks(catalog_keys, by_name, tibiagg)
        creatures.setdefault("bosstiary", {}).update(spawns)
        print(f"boss chances: {len(spawns)} non-cyclopedia world spawns given a look")
        print(f"race: {len(race_looks)} race ids with an outfit look")
        if tibiagg:
            print(f"tibia.gg: {len(tibiagg)} name→look overrides loaded")
    looks: dict[int, str] = {}
    for o in catalog["outfit"]:
        for sex in ("male", "female"):
            if o.get(sex):
                looks[int(o[sex])] = "o"
    for m in catalog["mount"]:
        for i in m.get("ids") or [m["key"]]:
            if str(i).isdigit():
                looks[int(i)] = "m"
    for found in creatures.values():
        for look in found.values():
            looks.setdefault(look[0], "c")
    DEST.mkdir(parents=True, exist_ok=True)
    idle_src = IdleSource(src_root)
    index: dict[str, list] = {}
    missing = []
    for look, kind in sorted(looks.items()):
        packed = pack(src_root, idle_src, look, kind)
        if packed is None:
            missing.append(look)
            continue
        index[str(look)] = [packed[0], packed[1], kind] + ([packed[2], packed[3]] if packed[2] else [])
    (DEST / "index.json").write_text(json.dumps(index, separators=(",", ":")) + "\n")
    if creatures:
        packed_creatures: dict[str, dict[str, list[int]]] = {
            metric: {k: v for k, v in sorted(found.items()) if str(v[0]) in index} for metric, found in creatures.items()
        }
        packed_creatures["race"] = {k: v for k, v in sorted(race_looks.items(), key=lambda kv: int(kv[0])) if str(v[0]) in index}
        (DEST / "creatures.json").write_text(json.dumps(packed_creatures, separators=(",", ":")) + "\n")
    print(f"{len(index)} looktypes packed into {DEST}")
    if missing:
        print(f"missing frames for: {missing}")


if __name__ == "__main__":
    main()
