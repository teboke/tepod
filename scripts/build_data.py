#!/usr/bin/env python3
"""Build TEPOD episode data: parse a timestamped transcript into sentence-level
aligned JSON, and extract a waveform envelope from the matching audio."""

from __future__ import annotations

import json
import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TRANSCRIPT = ROOT / "source" / "episode.txt"
AUDIO = ROOT / "source" / "episode.mp3"
TRANSLATION_FILES = sorted((ROOT / "scripts").glob("translations_part*.json"))

AUDIO_OUT = ROOT / "public" / "audio" / "drum-tower-social-security.mp3"
DATA_DIR = ROOT / "public" / "data"

LINE_RE = re.compile(
    r"^-\s+\*\*(.+?)\s*\*\*\s*\[(\d{2}):(\d{2}):(\d{2})\]\s*(.*)$"
)

SPEAKER_ALIASES = {
    "Speaker 3": "Liu Jie (delivery driver)",
    "Speaker 4": "Pan Kexing (barista)",
    "Speaker 5": "Voice in clip",
    "Speaker 6": "A friend of Sarah's",
}

SPEAKER_COLORS = {
    "Sarah Wu": "#fed370",
    "Don Weinland": "#7fb2d9",
    "Liu Jie (delivery driver)": "#b9a7d8",
    "Pan Kexing (barista)": "#d99a8f",
    "Voice in clip": "#8fbfa8",
    "A friend of Sarah's": "#c4b8a4",
}

# Minimal corrections for obvious ASR slip-ups in the supplied transcript.
TEXT_FIXES = {
    "Changsia": "Changsha",
    "Ben Luo Bo": "Benluobo",
    "San Hadashin": "Sanhe Dashen",
    "Sanha labour market": "Sanhe labour market",
    "Cass": "CASS",
    "social 30": "social security",
    "He doesn’ really": "He doesn't really",
    "Leo J": "Liu Jie",
    "the old thinks": "Liu Jie thinks",
    "you tuition": "tuition",
    "shrieky at": "shrieking at",
    "Joe Joe": "Jiaojiao",
    "Jiao Jiao": "Jiaojiao",
}

# 时间轴日期：项目无真实发布数据，这些仅为展示用的示例日期
LIBRARY_DATES = ["2026-12-12", "2026-12-05", "2026-11-28", "2026-11-21", "2026-11-14"]

# 演示剧集：复用真实音频与字幕，仅元数据不同；UI 会标记为示例，避免误认真内容
DEMO_EPISODES = [
    ("demo-slow-travel", "The Art of Slow Travel", "The Listening Room"),
    ("demo-memory", "Why We Remember", "Mind Matters"),
    ("demo-cities", "Cities After Dark", "Urban Notes"),
    ("demo-sleep", "The Science of Sleep", "Night School"),
]

CHAPTERS = [
    (0, 88, "A driver's choice"),
    (88, 140, "The conversation begins"),
    (140, 528, "How the system works"),
    (528, 1001, "On the ground in Wuhan"),
    (1001, 1283, "Workarounds and the gap"),
    (1283, 1551, "Two scenarios"),
    (1551, None, "Credits"),
]

MAX_WORDS = 22
BREAK_BEFORE = {
    "and", "but", "so", "because", "who", "which", "that", "when",
    "while", "if", "with", "into", "for", "to", "as", "then",
}


def split_words(words: list[str], max_words: int) -> list[str]:
    result: list[str] = []
    remaining = list(words)
    while len(remaining) > max_words:
        cut = max_words
        for index in range(max_words, max(0, max_words - 8), -1):
            token = remaining[index].strip('.,;:!?"“”').lower()
            if token in BREAK_BEFORE:
                cut = index
                break
        result.append(" ".join(remaining[:cut]))
        remaining = remaining[cut:]
    if remaining:
        result.append(" ".join(remaining))
    return result


def to_seconds(h: str, m: str, s: str) -> float:
    return int(h) * 3600 + int(m) * 60 + int(s)


def clean_text(text: str) -> str:
    text = re.sub(r"\s+", " ", text).strip()
    for bad, good in TEXT_FIXES.items():
        text = text.replace(bad, good)
    return text


def split_captions(text: str, max_words: int = MAX_WORDS) -> list[str]:
    sentences = re.split(r"(?<=[.!?。！？])\s+(?=[A-Z\"“])", text)
    chunks: list[str] = []
    for sentence in sentences:
        words = sentence.split()
        if len(words) <= max_words:
            chunks.append(sentence)
            continue
        subparts = re.split(r"(?<=[,;:，；：])\s+", sentence)
        current: list[str] = []
        for subpart in subparts:
            part_words = subpart.split()
            if not part_words:
                continue
            if len(part_words) > max_words:
                if current:
                    chunks.append(" ".join(current))
                    current = []
                chunks.extend(split_words(part_words, max_words))
                continue
            if current and len(current) + len(part_words) > max_words:
                chunks.append(" ".join(current))
                current = list(part_words)
            else:
                current.extend(part_words)
        if current:
            chunks.append(" ".join(current))
    merged: list[str] = []
    for chunk in chunks:
        if (
            merged
            and len(chunk.split()) < 4
            and len(merged[-1].split()) + len(chunk.split()) <= max_words + 3
        ):
            merged[-1] = f"{merged[-1]} {chunk}"
        else:
            merged.append(chunk)
    return [c for c in merged if c]


def audio_duration(path: Path) -> float:
    result = subprocess.run(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            str(path),
        ],
        check=True,
        capture_output=True,
        text=True,
    )
    return float(result.stdout.strip())


def main() -> None:
    if not TRANSCRIPT.exists() or not AUDIO.exists():
        raise SystemExit(f"Missing source files: {TRANSCRIPT} / {AUDIO}")

    DATA_DIR.mkdir(parents=True, exist_ok=True)
    AUDIO_OUT.parent.mkdir(parents=True, exist_ok=True)
    if not AUDIO_OUT.exists() or AUDIO.stat().st_mtime > AUDIO_OUT.stat().st_mtime:
        subprocess.run(
            [
                "ffmpeg", "-y", "-v", "error",
                "-i", str(AUDIO),
                "-ac", "1", "-b:a", "64k",
                str(AUDIO_OUT),
            ],
            check=True,
        )

    duration = audio_duration(AUDIO)
    raw_segments: list[tuple[str, float, str]] = []
    for line in TRANSCRIPT.read_text(encoding="utf-8").splitlines():
        match = LINE_RE.match(line.strip())
        if not match:
            continue
        raw_name, h, m, s, text = match.groups()
        speaker = SPEAKER_ALIASES.get(raw_name.strip(), raw_name.strip())
        raw_segments.append((speaker, to_seconds(h, m, s), clean_text(text)))

    segments = []
    captions = []
    for index, (speaker, start, text) in enumerate(raw_segments):
        end = raw_segments[index + 1][1] if index + 1 < len(raw_segments) else duration
        segment_id = f"s{index + 1:03d}"
        segments.append(
            {
                "id": segment_id,
                "speaker": speaker,
                "start": round(start, 3),
                "end": round(end, 3),
                "text": text,
            }
        )

        parts = split_captions(text)
        if not parts:
            continue
        weights = [max(1, len(part.split())) for part in parts]
        total = sum(weights)
        cursor = start
        for part_index, (part, weight) in enumerate(zip(parts, weights)):
            cap_end = end if part_index == len(parts) - 1 else cursor + (end - start) * weight / total
            captions.append(
                {
                    "id": f"{segment_id}c{part_index + 1:02d}",
                    "segmentId": segment_id,
                    "speaker": speaker,
                    "start": round(cursor, 3),
                    "end": round(cap_end, 3),
                    "text": part,
                }
            )
            cursor = cap_end

    translations: dict[str, str] = {}
    for path in TRANSLATION_FILES:
        translations.update(json.loads(path.read_text(encoding="utf-8")))
    for caption in captions:
        translation = translations.get(caption["id"])
        if translation:
            caption["translation"] = translation

    speakers = [
        {"name": name, "color": color}
        for name, color in SPEAKER_COLORS.items()
        if any(seg["speaker"] == name for seg in segments)
    ]
    chapters = [
        {
            "id": f"ch{index + 1:02d}",
            "title": title,
            "start": start,
            "end": round(end if end is not None else duration, 3),
        }
        for index, (start, end, title) in enumerate(CHAPTERS)
    ]

    episode = {
        "meta": {
            "id": "drum-tower-social-security",
            "title": "Why young Chinese are shunning social security",
            "show": "Drum Tower · The Economist",
            "audioSrc": f"./audio/{AUDIO_OUT.name}",
            "duration": round(duration, 3),
            "speakers": speakers,
            "date": LIBRARY_DATES[0],
        },
        "chapters": chapters,
        "segments": segments,
        "captions": captions,
    }

    def demo_of(index: int, identifier: str, title: str, show: str) -> dict:
        clone = json.loads(json.dumps(episode))
        clone["meta"].update(
            {
                "id": identifier,
                "title": title,
                "show": show,
                "date": LIBRARY_DATES[index],
                "demo": True,
            }
        )
        return clone

    library = {
        "episodes": [episode]
        + [demo_of(index + 1, *spec) for index, spec in enumerate(DEMO_EPISODES)]
    }

    (DATA_DIR / "library.json").write_text(
        json.dumps(library, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(
        f"Wrote {len(segments)} segments, {len(captions)} captions, "
        f"{len(chapters)} chapters, duration {duration:.1f}s"
    )


if __name__ == "__main__":
    main()
