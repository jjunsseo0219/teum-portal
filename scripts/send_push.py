from __future__ import annotations

import json
import os
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List

import firebase_admin
from firebase_admin import credentials, firestore, messaging

KST = timezone(timedelta(hours=9))
PUSH_COLLECTION = "teum_push_tokens"


def _summarize_titles(items: List[Dict[str, Any]], max_items: int = 3) -> str:
    titles = [str(it.get("title", "")).strip() for it in items if str(it.get("title", "")).strip()]
    if not titles:
        return ""
    head = ", ".join(titles[:max_items])
    if len(titles) > max_items:
        return f"{head} 외 {len(titles) - max_items}건"
    return head


def _build_personal_message(items: List[Dict[str, Any]], today_str: str, tomorrow_str: str, slot: str) -> tuple[str, str] | None:
    today_items = [it for it in items if isinstance(it, dict) and it.get("dueDate") == today_str]
    tomorrow_items = [it for it in items if isinstance(it, dict) and it.get("dueDate") == tomorrow_str]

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

    title = "틈 · 내 일정 알림"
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

    messages: List[messaging.Message] = []
    meta_refs: List[str] = []

    token_docs = db.collection(PUSH_COLLECTION).where("enabled", "==", True).stream()
    for doc in token_docs:
        data = doc.to_dict() or {}
        tok = str(data.get("token", "")).strip()
        reminders = data.get("reminders")
        if not tok or not isinstance(reminders, list) or not reminders:
            continue
        built = _build_personal_message(reminders, today_str, tomorrow_str, slot)
        if not built:
            continue
        notif_title, notif_body = built
        target_url = "./index.html"
        messages.append(
            messaging.Message(
                token=tok,
                notification=messaging.Notification(title=notif_title, body=notif_body),
                data={"title": notif_title, "body": notif_body, "url": target_url, "tag": f"teum-personal-{today_str}"},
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
        meta_refs.append(doc.id)

    if not messages:
        print(f"[info] No personal D-Day/D-1 schedule reminders for {today_str} ({slot}).")
        return 0

    print(f"[info] Preparing {len(messages)} personal push notification(s) (dry_run={dry_run}).")
    if dry_run:
        return 0

    sent = 0
    stale_doc_ids: List[str] = []
    for i in range(0, len(messages), 500):
        batch = messages[i : i + 500]
        batch_ids = meta_refs[i : i + 500]
        resp = messaging.send_each(batch)
        sent += resp.success_count
        for idx, r in enumerate(resp.responses):
            if not r.success and isinstance(r.exception, messaging.UnregisteredError):
                stale_doc_ids.append(batch_ids[idx])

    for doc_id in stale_doc_ids:
        try:
            db.collection(PUSH_COLLECTION).document(doc_id).delete()
        except Exception:
            pass

    print(f"[ok] Sent {sent}/{len(messages)} personal notifications; cleaned {len(stale_doc_ids)} unregistered tokens.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
