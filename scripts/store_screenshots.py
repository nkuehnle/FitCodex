#!/usr/bin/env python3
"""Takes the Google Play screenshots from a running emulator into fastlane/metadata/android/en-US.

Needs a debug build with the demo data (docs/DEVELOPMENT.md, "Demo data and screenshots"), and
`pip install pillow websockets`. Never run it on a phone with your own data: these are public.

  python3 scripts/store_screenshots.py [adb serial]    # default emulator-5580

To add or change a picture, edit SHOTS: (file name, page, script to run on the page first).
Play shows them in file-name order.
"""

import asyncio
import io
import json
import pathlib
import subprocess
import sys
import time
import urllib.request

import websockets
from PIL import Image, ImageDraw

APP = "io.github.njk639.fitledger"
OUT = pathlib.Path(__file__).parent.parent / "fastlane/metadata/android/en-US/images/phoneScreenshots"
ADB = ["adb", "-s", sys.argv[1] if len(sys.argv) > 1 else "emulator-5580"]

TAP = "[...document.querySelectorAll('button, a, summary')].find((b) => b.textContent.trim() === %r)?.click();"
TO = "[...document.querySelectorAll('h2, h3, .section-title')].find((h) => h.textContent.trim().startsWith(%r))?.closest('.card, section')?.scrollIntoView();"
INVOKE = "window.__TAURI_INTERNALS__.invoke"
SHOTS = [
    ("1_workouts", "#/today", ""),
    ("3_exercise_chart", "#/exercises/%(lift)s", TAP % "Charts"),
    ("4_body_map", "#/stats", TO % "Muscles trained"),
    ("5_bodyweight", "#/body", ""),
    ("6_body_composition", "#/body", TO % "Body composition"),
    ("7_strength_level", "#/exercises/%(lift)s", TAP % "Records"),
    ("8_year", "#/stats/year", ""),
    # Last: a workout in progress shows a banner on every other page.
    ("2_live_workout", "#/workout", "START"),
]
TICK_SETS = "[...document.querySelectorAll('button')].filter((b) => b.textContent.trim() === '✓').slice(0, 3).forEach((b, i) => setTimeout(() => b.click(), i * 700))"


def frame(shot: Image.Image) -> Image.Image:
    """The app without Android's bars, on the icon's background color: Play wants exactly 9:16."""
    shot = shot.convert("RGB").crop((0, 136, 1080, 2328))
    shot = shot.resize((1160, round(1160 * shot.height / shot.width)), Image.LANCZOS)
    mask = Image.new("L", shot.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, shot.width - 1, shot.height - 1), 48, fill=255)
    page = Image.new("RGB", (1440, 2560), (25, 45, 59))
    page.paste(shot, ((1440 - shot.width) // 2, (2560 - shot.height) // 2), mask)
    return page


async def js(expr: str):
    pid = subprocess.check_output([*ADB, "shell", "pidof", APP], text=True).split()[0]
    subprocess.check_call([*ADB, "forward", "tcp:9333", f"localabstract:webview_devtools_remote_{pid}"], stdout=subprocess.DEVNULL)
    page = json.load(urllib.request.urlopen("http://localhost:9333/json"))[0]
    async with websockets.connect(page["webSocketDebuggerUrl"], max_size=None) as ws:
        params = {"expression": expr, "awaitPromise": True, "returnByValue": True}
        await ws.send(json.dumps({"id": 1, "method": "Runtime.evaluate", "params": params}))
        while (m := json.loads(await ws.recv())).get("id") != 1:
            pass
        if "exceptionDetails" in m["result"]:
            sys.exit(f"page error: {m['result']['exceptionDetails']}")
        return m["result"]["result"].get("value")


def run(expr: str):
    return asyncio.run(js(expr))


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    # A clean status bar: 9:00, full battery and signal, no notifications.
    demo = ["shell", "am", "broadcast", "-a", "com.android.systemui.demo", "-e", "command"]
    subprocess.run([*ADB, "shell", "settings", "put", "global", "sysui_demo_allowed", "1"], check=True)
    for extra in (["enter"], ["clock", "-e", "hhmm", "0900"], ["battery", "-e", "level", "100", "-e", "plugged", "false"],
                  ["network", "-e", "wifi", "show", "-e", "level", "4", "-e", "fully", "true"], ["notifications", "-e", "visible", "false"]):
        subprocess.run([*ADB, *demo, *extra], check=True, stdout=subprocess.DEVNULL)
    lift = run(f"{INVOKE}('list_exercises', {{ onlyUsed: true }}).then((l) => (l.find((e) => /^(Barbell )?Bench Press( \\(Barbell\\))?$/.test(e.name)) ?? l[0]).id)")
    for key, value in {"sex": "male", "height_cm": "180", "birth_year": "1992"}.items():
        run(f"{INVOKE}('set_setting', {{ key: {key!r}, value: {value!r} }})")
    if active := run(f"{INVOKE}('active_workout')"):
        run(f"{INVOKE}('delete_workout', {{ id: {active} }})")
    run("location.reload()")
    time.sleep(5)
    for name, route, script in SHOTS:
        if script == "START":
            run(f"{INVOKE}('list_templates').then((t) => {INVOKE}('start_workout', {{ from: {{ kind: 'template', template_id: t[0].id }} }}))")
            script = TICK_SETS
        run(f"location.hash = {route % {'lift': lift}!r}; window.scrollTo(0, 0)")
        time.sleep(2.5)
        if script:
            run(script)
            time.sleep(3)
        png = subprocess.check_output([*ADB, "exec-out", "screencap", "-p"])
        frame(Image.open(io.BytesIO(png))).save(OUT / f"{name}.png", optimize=True)  # Play: no alpha
        print(OUT / f"{name}.png")
    subprocess.run([*ADB, *demo, "exit"], check=True, stdout=subprocess.DEVNULL)


main()
