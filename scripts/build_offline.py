#!/usr/bin/env python3
"""Package TEPOD as an offline bundle: one self-contained HTML plus local audio.

The HTML inlines JS, CSS, favicon and the episode library, so it runs from file://
without a server. Keep the audio/ folder next to it with the same layout.
"""

from __future__ import annotations

import base64
import json
import re
import shutil
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"
OUT = ROOT / "dist-offline"
AUDIO_DIR = ROOT / "public" / "audio"


def data_uri(path: Path, mime: str) -> str:
    encoded = base64.b64encode(path.read_bytes()).decode("ascii")
    return f"data:{mime};base64,{encoded}"


def main() -> None:
    subprocess.run(["npm", "run", "build"], cwd=ROOT, check=True)

    html_file = next(DIST.glob("assets/index-*.html"), None) or DIST / "index.html"
    js_file = next(DIST.glob("assets/index-*.js"))
    css_file = next(DIST.glob("assets/index-*.css"))

    html = html_file.read_text(encoding="utf-8")
    script = js_file.read_text(encoding="utf-8")
    css = css_file.read_text(encoding="utf-8")
    if "</script" in script.lower():
        raise SystemExit("Bundled JS contains a </script> sequence; cannot inline safely.")

    library = json.loads((ROOT / "public/data/library.json").read_text(encoding="utf-8"))
    library_json = json.dumps(library, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")

    icon = data_uri(ROOT / "public/favicon.svg", "image/svg+xml")
    html = re.sub(
        r'<link rel="icon"[^>]*>',
        lambda _: f'<link rel="icon" href="{icon}">',
        html,
    )
    html = re.sub(r'<script type="module"[^>]*></script>', "", html, count=1)
    html = html.replace("</body>", f"<script>{script}</script></body>", 1)
    html = re.sub(
        r'<link rel="stylesheet"[^>]*>',
        lambda _: f"<style>{css}</style>",
        html,
        count=1,
    )
    injected = f'<script type="application/json" id="tepod-library">{library_json}</script>'
    html = html.replace("</head>", f"{injected}</head>", 1)

    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir(parents=True)
    (OUT / "index.html").write_text(html, encoding="utf-8")

    out_audio = OUT / "audio"
    out_audio.mkdir()
    copied: set[str] = set()
    for episode in library["episodes"]:
        name = Path(episode["meta"]["audioSrc"]).name
        if name in copied:
            continue
        source = AUDIO_DIR / name
        if not source.exists():
            raise SystemExit(f"Missing audio file: {source}")
        shutil.copy2(source, out_audio / name)
        copied.add(name)

    size = (OUT / "index.html").stat().st_size / 1024 / 1024
    audio_size = sum(path.stat().st_size for path in out_audio.iterdir()) / 1024 / 1024
    print(f"Offline bundle: {OUT} (index.html {size:.2f} MB, audio {audio_size:.2f} MB)")
    print("Open with a local server, or file:// with a browser that allows local audio.")


if __name__ == "__main__":
    main()
