from __future__ import annotations

import json
import os
import re
from typing import Any, Optional

_BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
_SANDBOX_DIR = os.path.join(_BACKEND_DIR, "claude_working", "sandbox")


def _safe_user_id(raw: Optional[str]) -> str:
    if not raw or not str(raw).strip():
        return "default"
    s = re.sub(r"[^\w\-]", "", str(raw).strip())[:64]
    return s or "default"


def _session_dir(user_id: Optional[str], session_id: str) -> str:
    if not user_id or not str(user_id).strip():
        return os.path.join(_SANDBOX_DIR, session_id)
    return os.path.join(_SANDBOX_DIR, _safe_user_id(user_id), session_id)


def session_dialog_path(session_id: str, user_id: Optional[str] = None) -> str:
    session_dir = _session_dir(user_id, session_id)
    os.makedirs(session_dir, exist_ok=True)
    return os.path.join(session_dir, "user_agent_dialog.jsonl")


def append_session_dialog_entry(
    session_id: str,
    *,
    role: str,
    content: str,
    actor: str,
    user_id: Optional[str] = None,
    metadata: Optional[dict[str, Any]] = None,
) -> str:
    path = session_dialog_path(session_id, user_id)
    row: dict[str, Any] = {
        "role": role,
        "actor": actor,
        "content": content,
    }
    if metadata:
        row["metadata"] = metadata
    with open(path, "a", encoding="utf-8") as f:
        f.write(json.dumps(row, ensure_ascii=False) + "\n")
    return path


def load_recent_session_dialog(
    session_id: str,
    *,
    user_id: Optional[str] = None,
    limit: int = 12,
    max_chars: int = 6000,
) -> str:
    path = session_dialog_path(session_id, user_id)
    if not os.path.exists(path):
        return "No saved user-agent dialog yet."

    rows: list[dict[str, Any]] = []
    with open(path, "r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            try:
                rows.append(json.loads(line))
            except json.JSONDecodeError:
                continue

    if limit > 0:
        rows = rows[-limit:]

    chunks: list[str] = []
    for row in rows:
        role = str(row.get("role", "unknown")).strip() or "unknown"
        actor = str(row.get("actor", role)).strip() or role
        content = str(row.get("content", "")).strip()
        if not content:
            continue
        chunks.append(f"{role} ({actor}): {content}")

    text = "\n".join(chunks).strip() or "No saved user-agent dialog yet."
    if len(text) > max_chars:
        text = text[-max_chars:]
    return text
