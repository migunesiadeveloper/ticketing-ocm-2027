#!/usr/bin/env python3
"""Convert the committee's rundown Excel into js/programme-data.js.

Usage (openpyxl needed, e.g. in a venv):
    python3 tools/excel_to_programme.py "_materi/Scientific-Workshop OCM 2027.xlsx"

The output is generated: re-run this script when the committee sends a revised
Excel instead of editing js/programme-data.js by hand.

The workbook mixes the public rundown with internal planning (speaker fees,
transport, budget, minutes per talk). Only the columns listed in TRACKS and
GENERAL are read, so fee/budget columns can never reach the page.

Dates: the General timeline sheet and the IOMBS sheet say Friday 13 and
Saturday 14 August; the IOSSA, IOTS and IOPIS sheets say "Friday 14th" and
"Saturday 15th", which do not match the 2027 calendar. Days are therefore taken
from the WEEKDAY word only and mapped to the dates in DAYS below.
"""
import datetime
import json
import re
import sys
from pathlib import Path

import openpyxl

OUT = Path(__file__).resolve().parent.parent / "js" / "programme-data.js"

DAYS = [
    {"key": "wed", "date": "2027-08-11"},
    {"key": "thu", "date": "2027-08-12"},
    {"key": "fri", "date": "2027-08-13"},
    {"key": "sat", "date": "2027-08-14"},
]
WEEKDAYS = {"wednesday": "wed", "thursday": "thu", "friday": "fri", "saturday": "sat"}
SCIENTIFIC_DAYS = ("fri", "sat")

# Columns read per sheet. Everything else (City, Transport Fee, Speaker Fee,
# Total Fee, RAB, planning notes in column G) is ignored on purpose.
TRACKS = [
    {
        "key": "iossa", "name": "IOSSA",
        "full": "Indonesian Orthopaedic Spine Surgeon Association",
        "sheet": "Scientific IOSSA", "start": 3,  # row 1 = day, row 2 = room names
        "day": "A", "time": "A", "title": "B", "speaker": None,
        "theme": None, "location": "B2",
        "parallel": {"D": "D2", "E": "E2"},  # column -> cell holding the room name
    },
    {
        "key": "iots", "name": "IOTS",
        "full": "Indonesian Orthopaedic Trauma Society",
        "sheet": "Scientific IOTS", "start": 8,
        "day": "A", "time": "A", "title": "B", "speaker": "C",
        "theme": "B1", "location": "B5",
    },
    {
        "key": "iopis", "name": "IOPIS",
        "full": "Indonesian Orthopaedic Pain Intervention Society",
        "sheet": "Scientific IOPIS", "start": 8,
        "day": "A", "time": "A", "title": "B", "speaker": "C",
        "theme": "B1", "location": "B5",
    },
    {
        "key": "iombs", "name": "IOMBS",
        "full": "Indonesian Orthopaedic Mechano Biology Society",
        "sheet": "Scientific IOMBS", "start": 8,
        "day": "A", "time": "B", "title": "C", "speaker": "D",
        "theme": None, "location": None,
    },
]
GENERAL = {"sheet": "General timeline", "start": 6, "day": "B", "time": "C",
           "title": "D", "participant": "E", "note": "F"}

# column captions that sit in data rows of some sheets
COLUMN_LABELS = {"speaker", "city", "transport fee", "speaker fee", "total fee", "location"}

HEADER_RE = re.compile(r"^(plen+ary\b|special session\b|opening session\b|debate\s*:|i love spine\b)", re.I)
NUMBERED_RE = re.compile(r"^\d+\.\s")
BREAK_RE = re.compile(r"coffee break|lunch|ishoma|prayer|mobili[sz]ation|clear area", re.I)
EVENT_RE = re.compile(r"opening ceremony|closing|gala dinner|faculty dinner|bromo", re.I)
DISCUSSION_RE = re.compile(r"^(discussion|q\s*&?\s*n?a)\b", re.I)
CLOCK_RE = re.compile(r"(\d{1,2})\s*[.:]\s*(\d{2})")


def text(value):
    if value is None:
        return ""
    if isinstance(value, (datetime.time, datetime.datetime, float, int)):
        return fmt_time(value)
    return re.sub(r"\s+", " ", str(value)).strip()


def fmt_time(value):
    """07.30 / 7:30 / 9.3 (a number: 09.30) / time(7, 30) -> '07.30'; ranges -> '07.30 – 07.40'."""
    if value is None:
        return ""
    if isinstance(value, datetime.datetime):
        value = value.time()
    if isinstance(value, datetime.time):
        return f"{value.hour:02d}.{value.minute:02d}"
    if isinstance(value, (float, int)):
        hours = int(value)
        minutes = round((value - hours) * 100)
        return f"{hours:02d}.{minutes:02d}"
    s = re.sub(r"\s+", " ", str(value)).strip()
    s = CLOCK_RE.sub(lambda m: f"{int(m[1]):02d}.{m[2]}", s)
    return re.sub(r"\s*-\s*", " – ", s)


def clocks(time_text):
    return [f"{int(h):02d}.{m}" for h, m in CLOCK_RE.findall(time_text or "")]


def weekday(value):
    low = text(value).lower()
    for word, key in WEEKDAYS.items():
        if word in low:
            return key
    return None


def title_case(s):
    """MAIN BALLROOM -> Main Ballroom; codes like 3A stay as they are."""
    return " ".join(w.capitalize() if w.isalpha() and w.isupper() else w for w in s.split())


def kind_of(title):
    if BREAK_RE.search(title):
        return "break"
    if EVENT_RE.search(title):
        return "event"
    if DISCUSSION_RE.match(title):
        return "discussion"
    return "talk"


def parse_track(ws, cfg, warnings):
    cell = lambda col, row: ws[f"{col}{row}"].value if col else None
    entries = []          # (sort_row, entry)
    block_at_row = {}     # sheet row -> block (for "Combined session" notes)
    day = "fri"           # IOPIS has no "Day 1" header
    block = None
    last = None

    for row in range(cfg["start"], ws.max_row + 1):
        found_day = weekday(cell(cfg["day"], row))
        if found_day:
            day, block, last = found_day, None, None
        time = "" if (found_day and cfg["day"] == cfg["time"]) else fmt_time(cell(cfg["time"], row))
        title = text(cell(cfg["title"], row))
        speaker = text(cell(cfg["speaker"], row))
        if speaker.lower() in COLUMN_LABELS:
            speaker = ""

        if day not in SCIENTIFIC_DAYS:
            if title:
                warnings.append(f"{cfg['sheet']} row {row}: '{title}' on {day} skipped (in General timeline)")
            continue

        if not time and not title and not speaker:
            if block is not None and block["items"]:
                block = None
            last = None
            continue
        if not title:
            continue

        if HEADER_RE.match(title):
            label, sep, rest = title.partition(":")
            block = {"type": "block", "label": label.strip() if sep else title,
                     "title": rest.strip() if sep else "", "time": time,
                     "person": speaker, "note": "", "items": [], "day": day}
            entries.append((row, 0, block))
            block_at_row[row] = block
            last = None
            continue

        if block is not None and not time and not block["items"] and not block["title"] \
                and not NUMBERED_RE.match(title):
            block["title"] = title
            block_at_row[row] = block
            continue

        item = {"time": time, "title": title, "speaker": speaker, "kind": kind_of(title)}

        if item["kind"] in ("break", "event"):
            block = None
            entry = dict(item, type="item", day=day)
            entries.append((row, 0, entry))
            last = entry
            continue

        if block is not None:
            block["items"].append(item)
            block_at_row[row] = block
            continue

        if not time and last is not None:
            last.setdefault("details", []).append(title)
            continue

        entry = dict(item, type="item", day=day)
        entries.append((row, 0, entry))
        last = entry

    # parallel rooms (IOSSA satellite rooms): consecutive filled cells = one session
    for col, room_cell in cfg.get("parallel", {}).items():
        room = title_case(text(ws[room_cell].value))
        values, span_end = {}, {}
        for rng in ws.merged_cells.ranges:
            first = ws.cell(rng.min_row, rng.min_col)
            if rng.min_row < cfg["start"] or first.value is None:
                continue
            cols = [openpyxl.utils.get_column_letter(c) for c in range(rng.min_col, rng.max_col + 1)]
            if col in cols:
                values[rng.min_row] = text(first.value)
                span_end[rng.min_row] = rng.max_row
        for row in range(cfg["start"], ws.max_row + 1):
            v = text(ws[f"{col}{row}"].value)
            if v:
                values.setdefault(row, v)

        groups, current = [], None
        for row in sorted(values):
            if current and row == current["last"] + 1:
                current["rows"].append(row)
            else:
                current = {"rows": [row]}
                groups.append(current)
            current["last"] = span_end.get(row, row)
        for g in groups:
            first_row, last_row = g["rows"][0], g["last"]
            lines = [values[r] for r in g["rows"]]
            day = None
            for r in range(cfg["start"], first_row + 1):
                day = weekday(ws[f"{cfg['day']}{r}"].value) or day
            day = day or "fri"
            if len(lines) == 1 and lines[0].lower() == "combined session":
                target = next((block_at_row[r] for r in range(first_row, last_row + 1) if r in block_at_row), None)
                if target is not None:
                    target["note"] = "Combined session"
                    continue
            times = []
            for r in range(first_row, last_row + 1):
                times += clocks(fmt_time(ws[f"{cfg['time']}{r}"].value))
            time = f"{min(times)} – {max(times)}" if len(set(times)) > 1 else (times[0] if times else "")
            entries.append((first_row, 1, {"type": "parallel", "room": room, "time": time,
                                           "lines": lines, "day": day}))

    entries.sort(key=lambda e: (e[0], e[1]))
    days = {d: [] for d in SCIENTIFIC_DAYS}
    for _, _, entry in entries:
        if entry["type"] == "block" and not entry["items"]:
            warnings.append(f"{cfg['sheet']}: header '{entry['label']}' has no sessions, dropped")
            continue
        days[entry.pop("day")].append(entry)

    meta = lambda ref: re.sub(r"^:\s*", "", text(ws[ref].value)) if ref else ""
    return {
        "key": cfg["key"], "name": cfg["name"], "full": cfg["full"],
        "theme": meta(cfg["theme"]),
        "location": title_case(meta(cfg["location"])),
        "days": days,
    }


def merged_value(ws, ref):
    c = ws[ref]
    for rng in ws.merged_cells.ranges:
        if c.coordinate in rng:
            return ws.cell(rng.min_row, rng.min_col).value
    return c.value


def parse_general(ws):
    g = GENERAL
    out = []
    for row in range(g["start"], ws.max_row + 1):
        title = text(ws[f"{g['title']}{row}"].value)
        if not title:
            continue
        out.append({
            "day": weekday(merged_value(ws, f"{g['day']}{row}")),
            "time": fmt_time(merged_value(ws, f"{g['time']}{row}")),
            "title": title,
            "participant": text(merged_value(ws, f"{g['participant']}{row}")),
            "note": text(ws[f"{g['note']}{row}"].value),
            "kind": kind_of(title),
        })
    return {"title": text(ws["B2"].value), "theme": text(ws["B3"].value), "items": out}


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    src = Path(sys.argv[1])
    wb = openpyxl.load_workbook(src, data_only=True)
    warnings = []
    data = {
        "source": src.name,
        "generated": datetime.date.today().isoformat(),
        "days": DAYS,
        "general": parse_general(wb[GENERAL["sheet"]]),
        "tracks": [parse_track(wb[t["sheet"]], t, warnings) for t in TRACKS],
    }
    body = json.dumps(data, ensure_ascii=False, indent=1)
    OUT.write_text(
        "/*\n"
        " * OCM 2027 programme (rundown) data.\n"
        f" * GENERATED by tools/excel_to_programme.py from \"{src.name}\" on {data['generated']}.\n"
        " * Do not edit by hand: re-run the script with the revised Excel.\n"
        " */\n"
        f"window.OCM_PROGRAMME = {body};\n",
        encoding="utf-8",
    )
    for t in data["tracks"]:
        counts = {d: len(v) for d, v in t["days"].items()}
        print(f"{t['name']:6} {counts}")
    for w in warnings:
        print("note:", w)
    print("wrote", OUT)


if __name__ == "__main__":
    main()
