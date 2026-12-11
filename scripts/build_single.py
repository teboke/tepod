#!/usr/bin/env python3
"""Build a truly single-file TEPOD: audio inlined as a data URI in the HTML."""

from __future__ import annotations

import base64
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OFFLINE_HTML = ROOT / "dist-offline" / "index.html"
AUDIO = ROOT / "public" / "audio" / "drum-tower-social-security.mp3"
OUT_DIR = ROOT / "dist-single"
OUT_NAME = "Why young Chinese are shunning social security.html"


def main() -> None:
    if not OFFLINE_HTML.exists():
        raise SystemExit("Run `npm run build:offline` first.")

    html = OFFLINE_HTML.read_text(encoding="utf-8")
    encoded = base64.b64encode(AUDIO.read_bytes()).decode("ascii")
    audio_uri = f"data:audio/mpeg;base64,{encoded}"

    episode = json.loads((ROOT / "public/data/episode.json").read_text(encoding="utf-8"))
    episode["meta"]["audioSrc"] = audio_uri
    episode_json = json.dumps(episode, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")

    pattern = r'(<script type="application/json" id="tepod-episode">).*?(</script>)'
    updated, count = re.subn(
        pattern,
        lambda match: f"{match.group(1)}{episode_json}{match.group(2)}",
        html,
        count=1,
        flags=re.S,
    )
    if count != 1:
        raise SystemExit("Could not locate the inlined episode data script.")

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    target = OUT_DIR / OUT_NAME
    target.write_text(updated, encoding="utf-8")
    print(f"Single-file build: {target} ({target.stat().st_size / 1024 / 1024:.2f} MB)")


if __name__ == "__main__":
    main()
