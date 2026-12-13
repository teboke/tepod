#!/usr/bin/env python3
"""批量重建 TEPOD 全部节目数据。

扫描 source/ 下每个剧集目录（含 episode.mp3 / episode.txt / config.json /
translations.json），调用 podcast-transcript-pipeline skill 的脚本重建
骨架、转码音频、校验并写出数据，最后合并成按日期倒序的 library.json。

skill 脚本路径可用环境变量 TEPOD_PIPELINE 覆盖，默认在用户级 skills 目录。
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE_DIR = ROOT / "source"
DATA_DIR = ROOT / "public" / "data"
AUDIO_DIR = ROOT / "public" / "audio"
PIPELINE = Path(
    os.environ.get(
        "TEPOD_PIPELINE",
        Path.home() / ".codebuddy" / "skills" / "podcast-transcript-pipeline" / "scripts",
    )
)

REQUIRED = ("episode.mp3", "episode.txt", "config.json", "translations.json")


def run(script: str, *args: str) -> None:
    subprocess.run([sys.executable, str(PIPELINE / script), *args], check=True)


def main() -> None:
    if not PIPELINE.is_dir():
        raise SystemExit(
            f"未找到 pipeline 脚本目录: {PIPELINE}\n"
            "请安装 podcast-transcript-pipeline skill，或用 TEPOD_PIPELINE 指定路径。"
        )

    DATA_DIR.mkdir(parents=True, exist_ok=True)
    (DATA_DIR / "episodes").mkdir(parents=True, exist_ok=True)
    AUDIO_DIR.mkdir(parents=True, exist_ok=True)

    summaries: list[dict] = []
    for ep_dir in sorted(p for p in SOURCE_DIR.iterdir() if p.is_dir()):
        missing = [name for name in REQUIRED if not (ep_dir / name).exists()]
        if missing:
            print(f"跳过 {ep_dir.name}：缺少 {', '.join(missing)}")
            continue

        config = json.loads((ep_dir / "config.json").read_text(encoding="utf-8"))
        episode_id = config["meta"]["id"]
        skeleton = DATA_DIR / "episodes" / f"_skeleton-{episode_id}.json"

        print(f"\n[{episode_id}] 生成骨架与转码音频")
        run(
            "build_skeleton.py",
            "--config", str(ep_dir / "config.json"),
            "--transcript", str(ep_dir / "episode.txt"),
            "--audio", str(ep_dir / "episode.mp3"),
            "--audio-out", str(AUDIO_DIR / f"{episode_id}.mp3"),
            "--out", str(skeleton),
        )

        # 若该期有 Whisper 词级时间戳，用它替换线性插值时间（对齐更准）
        whisper_file = ep_dir / "whisper-words.json"
        report = ep_dir / "alignment-report.json"
        if whisper_file.exists():
            print(f"[{episode_id}] 用 Whisper 时间戳对齐")
            aligned = DATA_DIR / "episodes" / f"_aligned-{episode_id}.json"
            matched = DATA_DIR / "episodes" / f"_matched-{episode_id}.json"
            run(
                "match_timestamps.py",
                "--skeleton", str(skeleton),
                "--whisper", str(whisper_file),
                "--out", str(matched),
                "--report", str(report),
            )
            run(
                "apply_timestamps.py",
                "--skeleton", str(skeleton),
                "--matched", str(matched),
                "--out", str(aligned),
            )
            skeleton.unlink()
            skeleton = aligned
            matched.unlink()

        print(f"[{episode_id}] 校验译文")
        validate_args = [
            "--skeleton", str(skeleton),
            "--translations", str(ep_dir / "translations.json"),
        ]
        if report.exists():
            validate_args += ["--alignment-report", str(report)]
        run("validate.py", *validate_args)

        print(f"[{episode_id}] 写出数据")
        run(
            "finalize.py",
            "--skeleton", str(skeleton),
            "--translations", str(ep_dir / "translations.json"),
            "--data-dir", str(DATA_DIR),
        )

        # meta 用骨架里的完整版本（含脚本读取的 duration 与 speakers）
        built = json.loads(skeleton.read_text(encoding="utf-8"))
        skeleton.unlink()
        summaries.append({
            "id": episode_id,
            "meta": built["meta"],
            "chapters": built["chapters"],
        })

    summaries.sort(key=lambda item: item["meta"].get("date", ""), reverse=True)
    (DATA_DIR / "library.json").write_text(
        json.dumps({"episodes": summaries}, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(f"\n完成：{len(summaries)} 期节目")


if __name__ == "__main__":
    main()
