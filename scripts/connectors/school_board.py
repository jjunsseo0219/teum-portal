from __future__ import annotations

import html as html_lib
import re
import time
import urllib.parse
import urllib.request
from typing import Any, Dict, List, Tuple

_DEFAULT_BASE_URL = "https://school.cbe.go.kr/seojeon-h"
_DEFAULT_BOARDS = [
    {"code": "M010501", "tag": "#학교공지", "label": "공지사항"},
    {"code": "M010503", "tag": "#가정통신문", "label": "가정통신문"},
]

_ROW_RE = re.compile(r"<tr[^>]*>([\s\S]*?)</tr>", re.IGNORECASE)
_LINK_RE = re.compile(r'href="([^"]*view/(\d+)[^"]*)"[^>]*>([\s\S]*?)</a>', re.IGNORECASE)
_DATE_RE = re.compile(r'<td[^>]*class="[^"]*tch-dte[^"]*"[^>]*>\s*(\d{2})\.(\d{2})\.(\d{2})\s*</td>', re.IGNORECASE)
_CTNT_TD_RE = re.compile(r'<td[^>]*class="[^"]*tch-ctnt[^"]*"[^>]*>([\s\S]*?)</td>', re.IGNORECASE)
_FILE_TD_RE = re.compile(r'<td[^>]*class="[^"]*tch-fil[^"]*"[^>]*>([\s\S]*?)</td>', re.IGNORECASE)
_FILE_CON_RE = re.compile(r'<div[^>]*class="[^"]*file-con[^"]*"[^>]*>([\s\S]*?)</div>\s*</div>', re.IGNORECASE)
_IMG_TAG_RE = re.compile(r'<img[^>]*\bsrc="([^"]+)"([^>]*)>', re.IGNORECASE)
_ALT_ATTR_RE = re.compile(r'\balt="([^"]*)"', re.IGNORECASE)
_A_HREF_RE = re.compile(r'<a[^>]*\bhref="([^"]+)"[^>]*>([\s\S]*?)</a>', re.IGNORECASE)
_FILE_VOL_RE = re.compile(r'<span[^>]*class="[^"]*file-vol[^"]*"[^>]*>\s*\(?([^)<]+)\)?\s*</span>', re.IGNORECASE)


def _clean_text(raw: str) -> str:
    no_tags = re.sub(r"<[^>]+>", " ", raw)
    return re.sub(r"\s+", " ", html_lib.unescape(no_tags)).strip()


def _resolve_abs_url(raw_url: str, origin: str) -> str:
    val = html_lib.unescape(str(raw_url or "").strip())
    if not val:
        return ""
    if val.startswith("http://") or val.startswith("https://"):
        return val
    return urllib.parse.urljoin(origin.rstrip("/") + "/", val)


def _html_to_paragraphs(raw_html: str) -> str:
    cleaned = re.sub(r"<!--[\s\S]*?-->", " ", raw_html)
    cleaned = re.sub(r"<(script|style)[^>]*>[\s\S]*?</\1>", " ", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"<br\s*/?>", "\n", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"</(p|div|li|tr|h[1-6])>", "\n", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"<[^>]+>", " ", cleaned)
    text = html_lib.unescape(cleaned).replace("\xa0", " ")
    lines = [re.sub(r"[ \t]+", " ", ln).strip() for ln in text.splitlines()]
    out: List[str] = []
    for ln in lines:
        if ln:
            out.append(ln)
        elif out and out[-1] != "":
            out.append("")
    return "\n".join(out).strip()


def _fetch_post_detail(view_url: str, origin: str) -> Dict[str, Any]:
    req = urllib.request.Request(
        view_url,
        headers={"User-Agent": "Mozilla/5.0 (compatible; TeumPortal/3.0)"},
    )
    raw_html = ""
    for attempt in range(2):
        try:
            with urllib.request.urlopen(req, timeout=8.0) as resp:
                raw_html = resp.read().decode("utf-8", errors="ignore")
            break
        except Exception:
            if attempt == 0:
                time.sleep(0.5)
    if not raw_html:
        return {"body": "", "images": [], "files": []}

    body_text = ""
    images: List[Dict[str, str]] = []
    ctnt_m = _CTNT_TD_RE.search(raw_html)
    if ctnt_m:
        ctnt_html = ctnt_m.group(1)
        body_text = _html_to_paragraphs(ctnt_html)
        for img_m in _IMG_TAG_RE.finditer(ctnt_html):
            src = _resolve_abs_url(img_m.group(1), origin)
            if not src or src.startswith("data:"):
                continue
            alt_m = _ALT_ATTR_RE.search(img_m.group(2) or "")
            caption = html_lib.unescape(alt_m.group(1)).strip() if alt_m else ""
            images.append({"url": src, "caption": caption})

    files: List[Dict[str, str]] = []
    fil_m = _FILE_TD_RE.search(raw_html)
    if fil_m:
        fil_html = fil_m.group(1)
        blocks = _FILE_CON_RE.findall(fil_html) or ([fil_html] if "fileDownload" in fil_html else [])
        for blk in blocks:
            dl_url = ""
            viewer_url = ""
            file_name = ""
            for a_m in _A_HREF_RE.finditer(blk):
                href = _resolve_abs_url(a_m.group(1), origin)
                label = _clean_text(a_m.group(2))
                if "/fileDownload/" in href:
                    if not dl_url:
                        dl_url = href
                    if label and label not in ("다운로드", "문서보기"):
                        file_name = label
                elif "/viewer/" in href and not viewer_url:
                    viewer_url = href
            vol_m = _FILE_VOL_RE.search(blk)
            size_text = vol_m.group(1).strip() if vol_m else ""
            if dl_url or viewer_url:
                files.append(
                    {
                        "name": file_name or "첨부파일",
                        "size": size_text,
                        "downloadUrl": dl_url,
                        "viewerUrl": viewer_url,
                    }
                )

    return {"body": body_text, "images": images, "files": files}


def _parse_board_rows(page_html: str, base_url: str, board: Dict[str, Any], limit: int) -> List[Dict[str, Any]]:
    code = str(board.get("code", "")).strip()
    label = str(board.get("label", "공지사항")).strip()
    tag = str(board.get("tag", "#학교공지")).strip()
    if not code:
        return []

    parsed_base = urllib.parse.urlparse(base_url)
    origin = f"{parsed_base.scheme}://{parsed_base.netloc}" if parsed_base.scheme and parsed_base.netloc else _DEFAULT_BASE_URL

    items: List[Dict[str, Any]] = []
    seen_ids = set()
    for row in _ROW_RE.findall(page_html):
        link_m = _LINK_RE.search(row)
        if not link_m:
            continue
        post_id = link_m.group(2)
        if post_id in seen_ids:
            continue
        seen_ids.add(post_id)

        title = _clean_text(link_m.group(3))
        if not title:
            continue

        date_m = _DATE_RE.search(row)
        if date_m:
            date_str = f"20{date_m.group(1)}-{date_m.group(2)}-{date_m.group(3)}"
        else:
            date_str = ""

        has_attach = "첨부파일" in row or "link_icon" in row
        view_url = f"{base_url.rstrip('/')}/{code}/view/{post_id}"
        detail = _fetch_post_detail(view_url, origin)
        body_text = str(detail.get("body") or "").strip()
        images = detail.get("images") or []
        ext_files = detail.get("files") or []

        blocks: List[Dict[str, Any]] = []
        meaningful_body = body_text and body_text.strip() != title.strip()
        if meaningful_body:
            blocks.append({"type": "paragraph", "heading": "본문", "body": body_text[:3000]})

        for img in images[:6]:
            blocks.append(
                {
                    "type": "image",
                    "url": img["url"],
                    "caption": img.get("caption", ""),
                }
            )

        if not blocks:
            fallback_msg = (
                "상세 내용은 아래 첨부문서(문서보기·다운로드) 또는 서전고 홈페이지 원문에서 확인할 수 있습니다."
                if ext_files
                else f"서전고등학교 공식 홈페이지 [{label}] 게시물입니다. 아래 원문 버튼에서 내용을 확인할 수 있습니다."
            )
            blocks.append({"type": "paragraph", "heading": "안내", "body": fallback_msg})

        if meaningful_body:
            excerpt = body_text.replace("\n", " ")[:90]
        elif ext_files:
            excerpt = f"첨부: {ext_files[0]['name']}"
        elif images:
            excerpt = f"안내 이미지 {len(images)}장 포함"
        else:
            excerpt = f"서전고 {label} 게시물입니다."

        attach_fact = (
            ", ".join(f["name"] for f in ext_files[:2]) + (f" 외 {len(ext_files) - 2}건" if len(ext_files) > 2 else "")
            if ext_files
            else ("있음 (원문 확인)" if has_attach else "없음")
        )

        items.append(
            {
                "id": f"school-{code}-{post_id}",
                "date": date_str,
                "dept": f"서전고 {label}",
                "title": title,
                "excerpt": excerpt,
                "pinned": False,
                "thumbUrl": "",
                "thumbTheme": "ocean" if code == "M010501" else "forest",
                "thumbIcon": label[:2] if label else "공지",
                "tags": [tag] if tag else ["#학교공지"],
                "likes": 0,
                "ctaUrl": view_url,
                "ctaLabel": "서전고 홈페이지 원문 보기 ↗",
                "article": {
                    "blocks": blocks,
                    "sections": [],
                    "facts": [
                        {"label": "게시판", "value": f"서전고 {label}"},
                        {"label": "등록일", "value": date_str or "날짜 미상"},
                        {"label": "첨부파일", "value": attach_fact},
                    ],
                    "externalFiles": ext_files,
                    "attachment": "",
                },
            }
        )
        if len(items) >= limit:
            break
    return items


def fetch_school_board(cfg: Dict[str, Any], env: Dict[str, str]) -> Tuple[Any, str, str]:
    """Fetch public notices and home correspondence from Seojeon High School official website."""
    fallback = cfg.get("fallback", [])
    base_url = str(cfg.get("baseUrl", _DEFAULT_BASE_URL)).strip().rstrip("/")
    boards = cfg.get("boards") if isinstance(cfg.get("boards"), list) else _DEFAULT_BOARDS
    limit = max(1, min(15, int(cfg.get("limitPerBoard", 5) or 5)))

    collected: List[Dict[str, Any]] = []
    errors: List[str] = []

    for board in boards:
        if not isinstance(board, dict):
            continue
        code = str(board.get("code", "")).strip()
        if not code:
            continue
        list_url = f"{base_url}/{code}/list"
        req = urllib.request.Request(
            list_url,
            headers={"User-Agent": "Mozilla/5.0 (compatible; TeumPortal/3.0)"},
        )
        last_exc: Exception | None = None
        for attempt in range(2):
            try:
                with urllib.request.urlopen(req, timeout=12.0) as resp:
                    raw_html = resp.read().decode("utf-8", errors="ignore")
                collected.extend(_parse_board_rows(raw_html, base_url, board, limit))
                last_exc = None
                break
            except Exception as exc:
                last_exc = exc
                if attempt == 0:
                    time.sleep(1.0)
        if last_exc is not None:
            errors.append(f"{code}:{last_exc}")

    if not collected:
        reason = f"홈페이지 수집 실패 ({', '.join(errors)})" if errors else "수집된 게시물 없음"
        return fallback, "fallback", reason

    seen_keys = set()
    deduped: List[Dict[str, Any]] = []
    for item in collected:
        k = (str(item.get("date", "")), str(item.get("title", "")).strip())
        if k in seen_keys:
            continue
        seen_keys.add(k)
        deduped.append(item)

    deduped.sort(key=lambda x: str(x.get("date", "")), reverse=True)
    return deduped, "live", f"서전고 홈페이지 {len(deduped)}건 본문·첨부 연동"
