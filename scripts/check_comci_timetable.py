from __future__ import annotations

import argparse
import copy
import json
import os
import re
import sys
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

try:
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass

KST = timezone(timedelta(hours=9))
DAYS = ["월", "화", "수", "목", "금"]
COMCI_URL = "http://comci.net:4082/st"

# Common Seojeon High School Comci short code -> full NEIS subject name
COMCI_TO_FULL: Dict[str, str] = {
    "국어2": "공통국어2",
    "수학2": "공통수학2",
    "영어2": "공통영어2",
    "통사2": "통합사회2",
    "통과2": "통합과학2",
    "과탐2": "과학탐구실험2",
    "한국2": "한국사2",
    "진직": "진로와 직업",
    "생환1": "생태와 환경",
    "체육2": "체육2",
    "미적": "미적분Ⅰ",
    "영2": "영어Ⅱ",
    "화언": "화법과 언어",
    "스과": "스포츠 과학",
    "지가": "지속 가능 발전 탐구",
    "창체": "창체",
    "화작": "화법과작문",
    "영독": "영어독해",
    "생과2": "생명과학Ⅱ",
    "지과2": "지구과학Ⅱ",
    "물2": "물리학Ⅱ",
}

CHANGCHE_EQUIV = {
    "창체",
    "자율·자치활동",
    "자율활동",
    "동아리활동",
    "진로활동",
    "진로와 직업",
    "봉사활동",
}


def _atomic_write_text(target: Path, content: str) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_path = tempfile.mkstemp(prefix=f".{target.name}.", dir=str(target.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as f:
            f.write(content)
        os.replace(tmp_path, target)
    except Exception:
        try:
            os.unlink(tmp_path)
        except OSError:
            pass
        raise


def _norm_token(s: str) -> str:
    txt = str(s or "").strip()
    txt = txt.replace("Ⅰ", "1").replace("Ⅱ", "2").replace("Ⅲ", "3")
    txt = re.sub(r"[\s·•\-\(\)]+", "", txt)
    return txt.lower()


def _trailing_num(s: str) -> str:
    m = re.search(r"([1-3])$", _norm_token(s))
    return m.group(1) if m else ""


def _is_elective_band(comci_raw: str) -> bool:
    return bool(re.match(r"^[A-Z]_", str(comci_raw or "").strip()))


def _is_ordered_subseq(short: str, full: str) -> bool:
    if len(short) < 2 or len(short) > len(full):
        return False
    it = iter(full)
    return all(ch in it for ch in short)


def is_equivalent_subject(neis_subj: str, comci_raw: str, is_changed: bool = False) -> bool:
    """Return True if NEIS and Comci refer to the same class period."""
    c_raw = str(comci_raw or "").strip()
    n_raw = str(neis_subj or "").strip() or "-"

    # Empty vs '-'
    if not c_raw and n_raw == "-":
        return True
    if not c_raw:
        return True  # Comci empty period (e.g. Wed 7th after normal 6th)

    # 2nd/3rd year elective band markers (e.g. A_세시A, B_세사B) stay customizable '-' in NEIS
    if _is_elective_band(c_raw):
        return True

    # If Comci explicitly flagged this period as changed/substituted (class '변경'), always verify match cleanly
    if c_raw == "창체" and n_raw in CHANGCHE_EQUIV:
        return True

    mapped = COMCI_TO_FULL.get(c_raw, c_raw)
    if _norm_token(mapped) == _norm_token(n_raw):
        return True
    if _norm_token(c_raw) == _norm_token(n_raw):
        return True

    # Check multi-subject slash string in NEIS (e.g. '물리학Ⅱ/화학Ⅱ')
    if "/" in n_raw:
        parts = [p.strip() for p in n_raw.split("/") if p.strip()]
        if any(is_equivalent_subject(p, c_raw, is_changed) for p in parts):
            return True

    # Syllable-order abbreviation match when trailing grade/part number agrees
    if not is_changed:
        nc = _norm_token(c_raw)
        nn = _norm_token(n_raw)
        tc = _trailing_num(c_raw)
        tn = _trailing_num(n_raw)
        if (not tc or not tn or tc == tn) and _is_ordered_subseq(nc, nn):
            return True

    return False


def resolve_comci_label(comci_raw: str) -> str:
    raw = str(comci_raw or "").strip()
    if not raw:
        return "-"
    if raw in COMCI_TO_FULL:
        return COMCI_TO_FULL[raw]
    return raw


def scrape_comci_with_playwright(school_query: str = "서전고", full_school_name: str = "서전고등학교") -> Dict[str, Any]:
    from playwright.sync_api import sync_playwright

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(viewport={"width": 1280, "height": 900})
        page = context.new_page()
        page.set_default_timeout(15000)

        page.goto(COMCI_URL, wait_until="domcontentloaded", timeout=25000)
        page.wait_for_selector('input#sc[name="sc2"]', timeout=15000)
        page.fill('input#sc[name="sc2"]', school_query)
        page.click('#학교찾기 input[type="button"][value="검색"]')

        school_link_sel = f'#학교명단검색 a:has-text("{full_school_name}")'
        page.wait_for_selector(school_link_sel, timeout=15000)
        page.click(school_link_sel)

        page.wait_for_selector('select#ba option[value*="-"]', state="attached", timeout=15000)
        page.wait_for_selector('#hour table td.내용', state="attached", timeout=15000)

        week_label = page.evaluate(
            """() => {
              const sel = document.querySelector('select#nal');
              if (!sel) return '';
              const opt = sel.options[sel.selectedIndex];
              return opt ? opt.textContent.trim() : '';
            }"""
        )
        updated_at = page.evaluate(
            """() => {
              const boxes = Array.from(document.querySelectorAll('#시간표열람 .박스2, .박스2'));
              for (const b of boxes) {
                const t = (b.innerText || '').trim();
                if (t.includes('수정일')) return t.replace(/\\s+/g, ' ');
              }
              return '';
            }"""
        )
        class_values: List[str] = page.evaluate(
            """() => {
              const sel = document.querySelector('select#ba');
              if (!sel) return [];
              return Array.from(sel.options)
                .map((o) => String(o.value || '').trim())
                .filter((v) => /^\\d+-\\d+$/.test(v));
            }"""
        )

        classes_data: Dict[str, Dict[str, List[Dict[str, Any]]]] = {}
        for cls_key in class_values:
            g, c = cls_key.split("-")
            page.select_option("select#ba", cls_key)
            # Wait briefly for header title to reflect selected grade & class
            try:
                page.wait_for_function(
                    """([gr, cl]) => {
                      const td = document.querySelector('#hour table td.내용2');
                      if (!td) return true;
                      const t = td.textContent || '';
                      return t.includes(gr + ' 학년 ' + cl + ' 반') || t.includes(gr + '학년 ' + cl + '반');
                    }""",
                    arg=[g, c],
                    timeout=3000,
                )
            except Exception:
                page.wait_for_timeout(120)

            day_grid = page.evaluate(
                """() => {
                  const rows = Array.from(document.querySelectorAll('#hour table tr'));
                  const result = [[], [], [], [], []];
                  // Rows starting at index 2 are periods 1..8
                  for (let rIdx = 2; rIdx < rows.length && rIdx < 10; rIdx++) {
                    const cells = Array.from(rows[rIdx].querySelectorAll('td'));
                    // cells[0] is period label, cells[1..5] are Mon..Fri
                    if (cells.length < 6) continue;
                    for (let d = 0; d < 5; d++) {
                      const td = cells[d + 1];
                      const lines = String(td.innerText || '').trim().split(/\\n+/).map((x) => x.trim()).filter(Boolean);
                      const subj = lines.length ? lines[0] : '';
                      const teacher = lines.length > 1 ? lines[1] : '';
                      const changed = td.classList.contains('변경');
                      result[d].push({ subj, teacher, changed });
                    }
                  }
                  return result;
                }"""
            )
            cls_map: Dict[str, List[Dict[str, Any]]] = {}
            for d_idx, day_name in enumerate(DAYS):
                cls_map[day_name] = day_grid[d_idx]
            classes_data[cls_key] = cls_map

        browser.close()
        return {
            "school": full_school_name,
            "week": week_label,
            "comciUpdatedAt": updated_at,
            "classes": classes_data,
        }


def compare_and_apply(
    root: Path,
    comci_payload: Dict[str, Any],
    apply_fixes: bool = False,
) -> Dict[str, Any]:
    data_json_path = root / "data.json"
    data_js_path = root / "data.js"
    data_obj = json.loads(data_json_path.read_text(encoding="utf-8"))
    sources = data_obj.setdefault("sources", {})
    tt_map: Dict[str, Any] = sources.setdefault("timetable", {})

    comci_classes: Dict[str, Dict[str, List[Dict[str, Any]]]] = comci_payload.get("classes", {})
    mismatches: List[Dict[str, Any]] = []
    applied_count = 0
    checked_classes = 0

    for cls_key in sorted(tt_map.keys()):
        if cls_key == "default" or not re.match(r"^\d+-\d+$", cls_key):
            continue
        if cls_key not in comci_classes:
            continue
        checked_classes += 1
        neis_week = tt_map[cls_key]
        comci_week = comci_classes[cls_key]
        if not isinstance(neis_week, dict):
            continue

        for day in DAYS:
            neis_periods = neis_week.get(day, [])
            comci_periods = comci_week.get(day, [])
            if not isinstance(neis_periods, list):
                neis_periods = []
            max_p = max(len(neis_periods), min(7, len(comci_periods)))
            # Trim trailing empty comci periods
            while max_p > len(neis_periods) and max_p > 0:
                cell = comci_periods[max_p - 1] if max_p - 1 < len(comci_periods) else {}
                if cell.get("subj"):
                    break
                max_p -= 1

            for idx in range(max_p):
                n_val = str(neis_periods[idx]).strip() if idx < len(neis_periods) else "-"
                cell = comci_periods[idx] if idx < len(comci_periods) else {}
                c_raw = str(cell.get("subj", "")).strip()
                c_changed = bool(cell.get("changed"))

                if is_equivalent_subject(n_val, c_raw, c_changed):
                    continue

                resolved = resolve_comci_label(c_raw)
                # Double-check after resolving (in case changed flag was only teacher change on same subject)
                if _norm_token(resolved) == _norm_token(n_val):
                    continue

                entry = {
                    "classKey": cls_key,
                    "day": day,
                    "period": idx + 1,
                    "neis": n_val,
                    "comciRaw": c_raw,
                    "resolved": resolved,
                    "changedFlag": c_changed,
                }
                mismatches.append(entry)

                if apply_fixes and not _is_elective_band(c_raw) and resolved and resolved != "-":
                    while len(neis_periods) <= idx:
                        neis_periods.append("-")
                    neis_periods[idx] = resolved
                    neis_week[day] = neis_periods
                    applied_count += 1

    if apply_fixes and applied_count > 0 and isinstance(tt_map.get("1-1"), dict):
        tt_map["default"] = copy.deepcopy(tt_map["1-1"])

    now_kst = datetime.now(KST).strftime("%Y-%m-%d %H:%M:%S KST")
    report = {
        "checkedAt": now_kst,
        "school": comci_payload.get("school", "서전고등학교"),
        "week": comci_payload.get("week", ""),
        "comciUpdatedAt": comci_payload.get("comciUpdatedAt", ""),
        "classesChecked": checked_classes,
        "mismatchCount": len(mismatches),
        "appliedCount": applied_count,
        "mismatches": mismatches[:100],
    }

    report_path = root / "data" / "comci_check_report.json"
    _atomic_write_text(report_path, json.dumps(report, ensure_ascii=False, indent=2) + "\n")

    if apply_fixes:
        meta_tt = data_obj.setdefault("_meta", {}).setdefault("sources", {}).setdefault("timetable", {})
        base_reason = str(meta_tt.get("reason", "")).split(" · 컴시간")[0].strip()
        if applied_count > 0:
            meta_tt["reason"] = f"{base_reason} · 컴시간 대조 {applied_count}건 보정"
        else:
            meta_tt["reason"] = f"{base_reason} · 컴시간 일치 확인"

        _atomic_write_text(data_json_path, json.dumps(data_obj, ensure_ascii=False, indent=2) + "\n")
        js_text = (
            "// Auto-generated by scripts/bake_data.py — do not edit manually.\n"
            "window.TEUM_DATA = " + json.dumps(data_obj, ensure_ascii=False) + ";\n"
        )
        _atomic_write_text(data_js_path, js_text)

    return report


def _write_step_summary(report: Dict[str, Any]) -> None:
    summary_file = os.environ.get("GITHUB_STEP_SUMMARY", "").strip()
    if not summary_file:
        return
    lines = [
        "### 컴시간알리미 시간표 자동 검증 결과",
        f"- **확인 시각**: {report.get('checkedAt')}",
        f"- **대상 주간**: {report.get('week') or '-'} ({report.get('comciUpdatedAt') or '-'})",
        f"- **검사 학급 수**: {report.get('classesChecked')}개 반",
        f"- **차이/보정**: 불일치 {report.get('mismatchCount')}건 / 반영 {report.get('appliedCount')}건",
    ]
    mismatches = report.get("mismatches") or []
    if mismatches:
        lines.extend(["", "| 반 | 요일/교시 | 기존(NEIS) | 컴시간 | 비고 |", "|---|---|---|---|---|"])
        for m in mismatches[:30]:
            note = "교체(변경)" if m.get("changedFlag") else "차이"
            lines.append(
                f"| {m['classKey']} | {m['day']} {m['period']}교시 | {m['neis']} | {m['resolved']} ({m['comciRaw']}) | {note} |"
            )
    try:
        with open(summary_file, "a", encoding="utf-8") as f:
            f.write("\n".join(lines) + "\n")
    except Exception:
        pass


def main() -> int:
    parser = argparse.ArgumentParser(description="Verify & optionally patch Teum timetable using Comci via Playwright.")
    parser.add_argument("--apply", action="store_true", help="Patch non-elective differences from Comci into data.json/data.js")
    parser.add_argument("--school", default="서전고", help="School search query on Comci")
    parser.add_argument("--full-name", default="서전고등학교", help="Exact school link text on Comci")
    args = parser.parse_args()

    root = Path(__file__).resolve().parent.parent
    try:
        comci_payload = scrape_comci_with_playwright(args.school, args.full_name)
    except Exception as exc:
        print(f"[Comci Check] WARN: 컴시간 조회 실패 ({exc}) — 기존 NEIS 시간표 유지")
        return 0

    report = compare_and_apply(root, comci_payload, apply_fixes=args.apply)
    _write_step_summary(report)

    print(
        f"[Comci Check] {report['school']} ({report['week']}, {report['comciUpdatedAt']}) — "
        f"{report['classesChecked']}개 반 대조, 차이 {report['mismatchCount']}건, 반영 {report['appliedCount']}건"
    )
    for m in report["mismatches"][:20]:
        flag = " [변경]" if m["changedFlag"] else ""
        print(f"  - {m['classKey']} {m['day']} {m['period']}교시: {m['neis']} -> {m['resolved']} ({m['comciRaw']}){flag}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
