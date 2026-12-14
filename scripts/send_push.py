from __future__ import annotations

import json
import os
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List

import firebase_admin
from firebase_admin import credentials, firestore, messaging

KST = timezone(timedelta(hours=9))
PUSH_COLLECTION = "teum_push_tokens"
SCHEDULES_COLLECTION = "teum_class_schedules"


def _summarize_titles(items: List[Dict[str, Any]], max_items: int = 3) -> str:
    titles = [str(it.get("title", "")).strip() for it in items if str(it.get("title", "")).strip()]
    if not titles:
        return ""
    head = ", ".join(titles[:max_items])
    if len(titles) > max_items:
        return f"{head} 외 {len(titles) - max_items}건"
    return head


def _build_class_message(class_key: str, items: List[Dict[str, Any]], today_str: str, tomorrow_str: str, slot: str) -> tuple[str, str] | None:
    today_items = [it for it in items if it.get("dueDate") == today_str]
    tomorrow_items = [it for it in items if it.get("dueDate") == tomorrow_str]

    parts: List[str] = []
    if slot == "morning":
        if today_items:
            parts.append(f"오늘 마감 {len(today_items)}건: {_summarize_titles(today_items)}")
        if tomorrow_items:
            parts.append(f"내일 마감 {len(tomorrow_items)}건: {_summarize_titles(tomorrow_items)}")
    else:
        if tomorrow_items:
            parts.append(f"내일 마감 {len(tomorrow_items)}건: {_summarize_titles(tomorrow_items)}")
        if today_items:
            parts.append(f"오늘 마감 {len(today_items)}건: {_summarize_titles(today_items)}")

    if not parts:
        return None

    title = f"틈 · {class_key} 일정 알림"
    body = " / ".join(parts)[:180]
    return title, body


def main() -> int:
    raw_sa = os.environ.get("FIREBASE_SERVICE_ACCOUNT", "").strip()
    if not raw_sa:
        print("[skip] FIREBASE_SERVICE_ACCOUNT secret is not configured yet.")
        return 0

    sa_info = json.loads(raw_sa)
    if not firebase_admin._apps:
        firebase_admin.initialize_app(credentials.Certificate(sa_info))

    db = firestore.client()
    now_kst = datetime.now(KST)
    today_str = now_kst.strftime("%Y-%m-%d")
    tomorrow_str = (now_kst + timedelta(days=1)).strftime("%Y-%m-%d")
    slot = os.environ.get("PUSH_SLOT", "").strip().lower()
    if slot not in ("morning", "evening"):
        slot = "morning" if now_kst.hour < 12 else "evening"
    dry_run = os.environ.get("PUSH_DRY_RUN", "").strip().lower() == "true"

    tokens_by_class: Dict[str, List[tuple[str, str]]] = defaultdict(list)
    token_docs = db.collection(PUSH_COLLECTION).where("enabled", "==", True).stream()
    for doc in token_docs:
        data = doc.to_dict() or {}
        tok = str(data.get("token", "")).strip()
        ck = str(data.get("classKey", "")).strip()
        if tok and ck:
            tokens_by_class[ck].append((doc.id, tok))

    if not tokens_by_class:
        print("[info] No active push tokens subscribed.")
        return 0

    messages: List[messaging.Message] = []
    meta_refs: List[tuple[str, str]] = []

    for class_key, token_entries in tokens_by_class.items():
        items_snap = (
            db.collection(SCHEDULES_COLLECTION)
            .document(class_key)
            .collection("items")
            .limit(100)
            .stream()
        )
        class_items = [d.to_dict() or {} for d in items_snap]
        built = _build_class_message(class_key, class_items, today_str, tomorrow_str, slot)
        if not built:
            continue
        notif_title, notif_body = built
        target_url = f"./?shared={class_key}"
        for doc_id, tok in token_entries:
            messages.append(
                messaging.Message(
                    token=tok,
                    notification=messaging.Notification(title=notif_title, body=notif_body),
                    data={"title": notif_title, "body": notif_body, "url": target_url, "tag": f"teum-{class_key}-{today_str}"},
                    webpush=messaging.WebpushConfig(
                        notification=messaging.WebpushNotification(
                            title=notif_title,
                            body=notif_body,
                            icon="./assets/icons/icon-192.png?v=2",
                        ),
                        fcm_options=messaging.WebpushFCMOptions(link=target_url),
                    ),
                )
            )
            meta_refs.append((doc_id, class_key))

    if not messages:
        print(f"[info] No D-Day/D-1 schedule reminders for {today_str} ({slot}).")
        return 0

    print(f"[info] Preparing {len(messages)} push notification(s) across {len(tokens_by_class)} class(es) (dry_run={dry_run}).")
    if dry_run:
        return 0

    sent = 0
    stale_doc_ids: List[str] = []
    for i in range(0, len(messages), 500):
        batch = messages[i : i + 500]
        batch_meta = meta_refs[i : i + 500]
        resp = messaging.send_each(batch)
        sent += resp.success_count
        for idx, r in enumerate(resp.responses):
            if not r.success and isinstance(r.exception, messaging.UnregisteredError):
                stale_doc_ids.append(batch_meta[idx][0])

    for doc_id in stale_doc_ids:
        try:
            db.collection(PUSH_COLLECTION).document(doc_id).delete()
        except Exception:
            pass

    print(f"[ok] Sent {sent}/{len(messages)} notifications; cleaned {len(stale_doc_ids)} unregistered tokens.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
