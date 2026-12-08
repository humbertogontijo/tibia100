#!/usr/bin/env python3
"""Fetch tibia.gg's Look Types list into a name → looktype map for outfit-sprites.py.

The look-types page embeds the full table in Next.js `__NEXT_DATA__`. We keep a normalized
name/slug → lookType map so crystalserver gaps (and non-catalog creatures) can still resolve
an outfit look. Re-run when tibia.gg adds creatures:

  python3 scripts/fetch-tibiagg-looks.py
"""
from __future__ import annotations

import json
import re
import ssl
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

URL = "https://tibia.gg/en/wiki/look-types"
OUT = Path(__file__).resolve().parent / "generated" / "tibiagg-looks.json"


def norm(name: str) -> str:
    return re.sub(r"[^a-z0-9]", "", name.lower())


def fetch_html(url: str) -> str:
    # macOS Python often lacks certifi roots; fall back to an unverified context.
    req = urllib.request.Request(url, headers={"User-Agent": "tibia100-look-import/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return r.read().decode("utf-8", "replace")
    except (ssl.SSLError, urllib.error.URLError):
        ctx = ssl._create_unverified_context()
        with urllib.request.urlopen(req, timeout=60, context=ctx) as r:
            return r.read().decode("utf-8", "replace")


def parse_looks(html: str) -> dict[str, int]:
    m = re.search(r'<script id="__NEXT_DATA__" type="application/json">(.*?)</script>', html, re.S)
    if not m:
        sys.exit("tibia.gg look-types page has no __NEXT_DATA__")
    page = json.loads(m.group(1))["props"]["pageProps"]["page"]
    groups = (page.get("list") or {}).get("groups") or []
    by_name: dict[str, int] = {}
    for group in groups:
        for row in group.get("rows") or []:
            look = int(row["key"])
            creatures = ((row.get("cells") or {}).get("creatures") or {}).get("v") or []
            for c in creatures:
                for label in (c.get("slug"), c.get("title")):
                    if isinstance(label, str) and label.strip():
                        by_name.setdefault(norm(label), look)
    return by_name


def main() -> None:
    html = fetch_html(URL)
    by_name = parse_looks(html)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(
        json.dumps(
            {
                "source": URL,
                "fetchedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                "byName": dict(sorted(by_name.items())),
            },
            separators=(",", ":"),
        )
        + "\n"
    )
    print(f"{len(by_name)} name→looktype entries → {OUT}")


if __name__ == "__main__":
    main()
