#!/usr/bin/env python3
"""Checks the Google Play listing in fastlane/metadata/android/en-US against Play's limits."""

import pathlib
import sys

from PIL import Image

ROOT = pathlib.Path(__file__).parent.parent / "fastlane/metadata/android/en-US"
problems = []


def check(ok, what):
    print("ok  " if ok else "BAD ", what)
    if not ok:
        problems.append(what)


texts = {"title.txt": 30, "short_description.txt": 80, "full_description.txt": 4000}
texts |= {f"changelogs/{p.name}": 500 for p in (ROOT / "changelogs").glob("*.txt")}
for name, limit in texts.items():
    n = len((ROOT / name).read_text().strip())
    check(0 < n <= limit, f"{name}: {n} of {limit} characters")

for name, size, mode in (("icon.png", (512, 512), "RGBA"), ("featureGraphic.png", (1024, 500), "RGB")):
    im = Image.open(ROOT / "images" / name)
    check(im.size == size and im.mode == mode, f"{name}: {im.size[0]}x{im.size[1]} {im.mode}")

shots = sorted(p for p in (ROOT / "images/phoneScreenshots").iterdir() if p.suffix.lower() in (".png", ".jpg", ".jpeg"))
check(2 <= len(shots) <= 8, f"{len(shots)} phone screenshots (2 to 8)")
for p in shots:
    im = Image.open(p)
    w, h = im.size
    ok = im.mode != "RGBA" and min(w, h) >= 320 and max(w, h) <= 3840 and max(w, h) * 9 == min(w, h) * 16 and p.stat().st_size <= 8 << 20
    check(ok, f"{p.name}: {w}x{h} {im.mode}")

sys.exit(bool(problems))
