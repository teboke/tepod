#!/usr/bin/env python3
"""Build a truly single-file TEPOD: every episode's audio inlined as data URIs."""

from __future__ import annotations

import base64
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OFFLINE_HTML = ROOT / "dist-offline" / "index.html"
AUDIO_DIR = ROOT / "public" / "audio"
OUT_DIR = ROOT / "dist-single"
OUT_NAME = "TEPOD.html"


def main() -> None:
    if not OFFLINE_HTML.exists():
        raise SystemExit("Run `npm run build:offline` first.")

    html = OFFLINE_HTML.read_text(encoding="utf-8")
    pattern = r'(<script type="application/json" id="tepod-library">)(.*?)(</script>)'
    match = re.search(pattern, html, flags=re.S)
    if match is None:
        raise SystemExit("Could not locate the inlined library data script.")

    library = json.loads(match.group(2))
    # 音频按原始 audioSrc 建索引放顶层，共享音频在 HTML 中只出现一次
    audio_data: dict[str, str] = {}
    for episode in library["episodes"]:
        src = episode["meta"]["audioSrc"]
        if src in audio_data:
            continue
        audio = AUDIO_DIR / Path(src).name
        if not audio.exists():
            raise SystemExit(f"Missing audio file: {audio}")
        encoded = base64.b64encode(audio.read_bytes()).decode("ascii")
        audio_data[src] = f"data:audio/mpeg;base64,{encoded}"
    library["audioData"] = audio_data

    library_json = json.dumps(library, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
    updated, count = re.subn(
        pattern,
        lambda found: f"{found.group(1)}{library_json}{found.group(3)}",
        html,
        count=1,
        flags=re.S,
    )
    if count != 1:
        raise SystemExit("Could not replace the inlined library data script.")

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    target = OUT_DIR / OUT_NAME
    target.write_text(updated, encoding="utf-8")
    print(f"Single-file build: {target} ({target.stat().st_size / 1024 / 1024:.2f} MB)")


if __name__ == "__main__":
    main()
