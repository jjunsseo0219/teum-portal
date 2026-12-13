from __future__ import annotations

import argparse
import html as html_lib
import json
import re
import time
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Dict, List, Optional, Tuple

KST = timezone(timedelta(hours=9))
BASE_URL = "https://school.cbe.go.kr/seojeon-h"
BOARDS = (
    ("M010501", "공지사항"),
    ("M010503", "가정통신문"),
)

_ROW_RE = re.compile(r"<tr[^>]*>([\s\S]*?)</tr>", re.IGNORECASE)
_LINK_RE = re.compile(r'href="([^"]*view/(\d+)[^"]*)"[^>]*>([\s\S]*?)</a>', re.IGNORECASE)
_DATE_RE = re.compile(r'<td[^>]*class="[^"]*tch-dte[^"]*"[^>]*>\s*(\d{2})\.(\d{2})\.(\d{2})\s*</td>', re.IGNORECASE)
_PAGE_IDX_RE = re.compile(r's_idx=(\d+)', re.IGNORECASE)


def _clean_text(raw: str) -> str:
    no_tags = re.sub(r"<[^>]+>", " ", raw)
    return re.sub(r"\s+", " ", html_lib.unescape(no_tags)).strip()


def _fetch_html(url: str) -> str:
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "Mozilla/5.0 (compatible; TeumPortalIndex/1.0)"},
    )
    for attempt in range(2):
        try:
            with urllib.request.urlopen(req, timeout=12.0) as resp:
                return resp.read().decode("utf-8", errors="ignore")
        except Exception:
            if attempt == 0:
                time.sleep(0.8)
    return ""


def _parse_rows(page_html: str, code: str) -> Tuple[List[List[str]], int]:
    rows_out: List[List[str]] = []
    for row in _ROW_RE.findall(page_html):
        link_m = _LINK_RE.search(row)
        if not link_m:
            continue
        post_id = link_m.group(2)
        title = _clean_text(link_m.group(3))
        if not title:
            continue
        date_m = _DATE_RE.search(row)
        date_str = f"20{date_m.group(1)}-{date_m.group(2)}-{date_m.group(3)}" if date_m else ""
        rows_out.append([code, post_id, date_str, title])

    page_nums = [int(n) for n in _PAGE_IDX_RE.findall(page_html) if n.isdigit()]
    max_page = min(250, max(page_nums)) if page_nums else 1
    return rows_out, max_page


def archive_school_board(root_dir: Path, pages: Optional[int] = None, full: bool = False, delay: float = 0.35) -> Path:
    out_path = root_dir / "data" / "school_board_index.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)

    existing_items: List[List[str]] = []
    if out_path.exists() and not full:
        try:
            loaded = json.loads(out_path.read_text(encoding="utf-8"))
            if isinstance(loaded, dict) and isinstance(loaded.get("items"), list):
                existing_items = [
                    it for it in loaded["items"]
                    if isinstance(it, list) and len(it) == 4
                ]
        except Exception:
            existing_items = []

    do_full = full or len(existing_items) == 0
    by_id: Dict[Tuple[str, str], List[str]] = {
        (str(it[0]), str(it[1])): [str(it[0]), str(it[1]), str(it[2]), str(it[3])]
        for it in existing_items
    }

    for code, label in BOARDS:
        first_url = f"{BASE_URL}/{code}/list.do?s_idx=1"
        first_html = _fetch_html(first_url)
        if not first_html:
            print(f"[warn] {label}({code}) 1페이지 수집 실패")
            continue
        first_rows, detected_max = _parse_rows(first_html, code)
        for item in first_rows:
            by_id[(item[0], item[1])] = item

        target_max = detected_max if do_full else min(detected_max, max(1, pages or 3))
        print(f"[info] {label}({code}): 1/{target_max}페이지 (전체 {detected_max}p) 수집 시작")
        for p in range(2, target_max + 1):
            if delay > 0:
                time.sleep(delay)
            page_html = _fetch_html(f"{BASE_URL}/{code}/list.do?s_idx={p}")
            if not page_html:
                continue
            p_rows, _ = _parse_rows(page_html, code)
            for item in p_rows:
                by_id[(item[0], item[1])] = item

    def sort_key(it: List[str]) -> Tuple[str, int]:
        pid = int(it[1]) if str(it[1]).isdigit() else 0
        return (str(it[2]), pid)

    sorted_items = sorted(by_id.values(), key=sort_key, reverse=True)
    seen_title_keys = set()
    deduped: List[List[str]] = []
    for it in sorted_items:
        tk = (it[0], it[2], it[3].strip())
        if tk in seen_title_keys:
            continue
        seen_title_keys.add(tk)
        deduped.append(it)

    payload = {
        "updatedAt": datetime.now(KST).strftime("%Y-%m-%d %H:%M:%S KST"),
        "total": len(deduped),
        "items": deduped,
    }
    tmp_path = out_path.with_suffix(".json.tmp")
    tmp_path.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    tmp_path.replace(out_path)
    print(f"[ok] {out_path} 저장 완료 (총 {len(deduped)}건)")
    return out_path


def main() -> None:
    parser = argparse.ArgumentParser(description="Index Seojeon High notice/newsletter links for Forest archive.")
    parser.add_argument("--pages", type=int, default=3, help="Pages per board on incremental runs (default: 3)")
    parser.add_argument("--full", action="store_true", help="Force full crawl across all pages")
    parser.add_argument("--delay", type=float, default=0.35, help="Delay seconds between page requests")
    args = parser.parse_args()

    root_dir = Path(__file__).resolve().parent.parent
    archive_school_board(root_dir, pages=args.pages, full=args.full, delay=args.delay)


if __name__ == "__main__":
    main()
