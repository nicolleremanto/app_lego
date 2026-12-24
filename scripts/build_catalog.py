#!/usr/bin/env python3
"""Build src/engine/catalog.json from the Rebrickable database dumps.

Usage: python3 scripts/build_catalog.py <folder with the Rebrickable *.csv.gz files and colours.json>

A part/colour pair is kept only if BOTH hold:
  * LEGO gave it an element ID (elements.csv);
  * it was in the inventory of at least one set released since MIN_YEAR.
So the engine cannot place a brick that was never moulded in that colour.
"""
import collections, csv, gzip, json, pathlib, sys

MIN_YEAR = 2015
D = pathlib.Path(sys.argv[1])
OUT = pathlib.Path(__file__).parent.parent / "src/engine/catalog.json"

# Rebrickable id: (kind, width, depth, BrickLink id when it differs, LDraw id when it differs)
PARTS = {
    "3811": ("baseplate", 32, 32), "4186": ("baseplate", 48, 48),
    "3005": ("brick", 1, 1), "3004": ("brick", 1, 2), "3622": ("brick", 1, 3), "3010": ("brick", 1, 4),
    "3009": ("brick", 1, 6), "3008": ("brick", 1, 8), "3003": ("brick", 2, 2), "3002": ("brick", 2, 3),
    "3001": ("brick", 2, 4), "2456": ("brick", 2, 6), "3007": ("brick", 2, 8), "3065": ("brick", 1, 2),
    "3024": ("plate", 1, 1), "3023": ("plate", 1, 2), "3623": ("plate", 1, 3), "3710": ("plate", 1, 4),
    "3666": ("plate", 1, 6), "3460": ("plate", 1, 8), "3022": ("plate", 2, 2), "3021": ("plate", 2, 3),
    "3020": ("plate", 2, 4), "3795": ("plate", 2, 6), "3034": ("plate", 2, 8), "3832": ("plate", 2, 10),
    "2445": ("plate", 2, 12), "11212": ("plate", 3, 3), "3031": ("plate", 4, 4), "3032": ("plate", 4, 6),
    "3035": ("plate", 4, 8), "3030": ("plate", 4, 10), "3029": ("plate", 4, 12), "3958": ("plate", 6, 6),
    "3036": ("plate", 6, 8), "3033": ("plate", 6, 10), "3028": ("plate", 6, 12), "41539": ("plate", 8, 8),
    "92438": ("plate", 8, 16),
    "3070b": ("tile", 1, 1), "3069b": ("tile", 1, 2), "63864": ("tile", 1, 3), "2431": ("tile", 1, 4),
    "6636": ("tile", 1, 6), "4162": ("tile", 1, 8), "3068b": ("tile", 2, 2), "26603": ("tile", 2, 3),
    "87079": ("tile", 2, 4), "69729": ("tile", 2, 6),
    "3062b": ("round", 1, 1), "3941": ("round", 2, 2),
    "59900": ("cone", 1, 1), "3942c": ("cone", 2, 2),
}

def rows(name):
    return csv.DictReader(gzip.open(D / f"{name}.csv.gz", "rt", encoding="utf8"))

names = {p["part_num"]: p["name"] for p in rows("parts")}
missing = [p for p in PARTS if p not in names]
assert not missing, missing
year = {s["set_num"]: int(s["year"]) for s in rows("sets")}
inv = {i["id"]: year.get(i["set_num"], 0) for i in rows("inventories")}
seen = collections.defaultdict(lambda: [0, 0])  # last year, quantity since MIN_YEAR
for x in rows("inventory_parts"):
    if x["part_num"] in PARTS and (y := inv.get(x["inventory_id"], 0)) >= MIN_YEAR:
        s = seen[x["part_num"], int(x["color_id"])]
        s[0] = max(s[0], y); s[1] += int(x["quantity"])
elements = collections.defaultdict(list)
for e in rows("elements"):
    if e["part_num"] in PARTS and e["element_id"].isdigit():
        elements[e["part_num"], int(e["color_id"])].append(int(e["element_id"]))

colors = {}
for c in json.load(open(D / "colours.json")):
    x = c["external_ids"]
    if c["id"] < 0 or c["id"] >= 9999 or "BrickLink" not in x or "LDraw" not in x: continue
    lego = x.get("LEGO", {"ext_ids": [None], "ext_descrs": [[None]]})
    colors[c["id"]] = dict(name=c["name"], rgb=c["rgb"], trans=c["is_trans"],
        bricklink=x["BrickLink"]["ext_ids"][0], bricklinkName=x["BrickLink"]["ext_descrs"][0][0],
        ldraw=x["LDraw"]["ext_ids"][0], lego=lego["ext_ids"][0], legoName=lego["ext_descrs"][0][0])

parts = []
for pid, (kind, w, d) in PARTS.items():
    av = {}
    for cid in colors:
        if (pid, cid) in seen and elements[pid, cid]:
            y, q = seen[pid, cid]
            # Highest element id = most recent one; that is the one to look up first.
            av[cid] = [max(elements[pid, cid]), y, q]
    parts.append(dict(id=pid, name=names[pid], kind=kind, w=w, d=d, colors=av))
used = {c for p in parts for c in p["colors"]}
OUT.write_text(json.dumps(dict(source="Rebrickable database dump, 2026-09", minYear=MIN_YEAR,
    colors={c: v for c, v in colors.items() if c in used}, parts=parts), separators=(",", ":")))
print(len(parts), "parts,", len(used), "colours,", sum(len(p["colors"]) for p in parts), "pairs,", OUT.stat().st_size, "bytes")
