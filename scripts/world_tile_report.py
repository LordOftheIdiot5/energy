"""Size report for the world map PMTiles: tiles, total bytes and the largest tile per zoom, plus features in a few
reference tiles. Fails when a tile is too heavy for a browser or when a reference tile is unexpectedly empty.

Usage: python scripts/world_tile_report.py grid.pmtiles plants.pmtiles
"""
from __future__ import annotations

import gzip
import sys
from collections import defaultdict

MAX_TILE = 6_000_000          # bytes, compressed; a phone on a slow link should still draw the map
# z, x, y around Germany / Benelux: a dense, well-mapped area where every tier must show something
PROBES = [(4, 8, 5), (6, 33, 21), (8, 134, 86)]


def report(path: str) -> list[str]:
    from pmtiles.reader import MmapSource, Reader, all_tiles
    problems = []
    with open(path, "rb") as f:
        r = Reader(MmapSource(f))
        per = defaultdict(lambda: [0, 0, 0, None])
        for (z, x, y), t in all_tiles(r.get_bytes):
            p = per[z]
            p[0] += 1
            p[1] += len(t)
            if len(t) > p[2]:
                p[2], p[3] = len(t), (x, y)
        print(f"== {path}")
        for z in sorted(per):
            n, total, big, at = per[z]
            print(f"z{z:<2} tiles {n:>8,}  total {total / 1e6:8.1f} MB  largest {big / 1e3:8.0f} kB at {at}")
            if big > MAX_TILE:
                problems.append(f"{path} z{z} tile {at} is {big:,} bytes")
        try:
            import mapbox_vector_tile as mvt
        except ImportError:
            return problems
        for z, x, y in PROBES:
            t = r.get(z, x, y)
            if not t:
                problems.append(f"{path} has no tile at {z}/{x}/{y}")
                continue
            try:
                t = gzip.decompress(t)
            except OSError:
                pass
            counts = {k: len(v["features"]) for k, v in mvt.decode(t).items()}
            print(f"probe {z}/{x}/{y}: {counts}")
            if sum(counts.values()) < 20:
                problems.append(f"{path} probe {z}/{x}/{y} has only {counts}")
    return problems


def main(argv: list[str]) -> int:
    problems = [p for path in argv for p in report(path)]
    for p in problems:
        print("PROBLEM:", p)
    return 1 if problems else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
