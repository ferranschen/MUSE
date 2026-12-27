from __future__ import annotations

import json
from typing import Any, AsyncIterator, Callable, Optional

from fastapi import WebSocket, WebSocketDisconnect


class WebSocketJsonSender:
    def __init__(
        self,
        websocket: WebSocket,
        logger: Any,
        session_context_fn: Optional[Callable[[], tuple[Optional[str], Optional[str]]]] = None,
        session_log_fn: Optional[Callable[[str, Optional[str], str, str], None]] = None,
    ):
        self.websocket = websocket
        self.logger = logger
        self.closed = False
        self._send_lock = __import__("asyncio").Lock()
        self._session_context_fn = session_context_fn
        self._session_log_fn = session_log_fn

    def _log_session_payload(self, payload: dict[str, Any], tag: str = "") -> None:
        if not self._session_log_fn:
            return
        session_id = str(payload.get("session_id") or "").strip() or None
        user_id = str(payload.get("user_id") or "").strip() or None
        if not session_id and self._session_context_fn:
            try:
                session_id, user_id = self._session_context_fn()
            except Exception:
                session_id, user_id = None, user_id
        if not session_id:
            return

        payload_type = str(payload.get("type") or "event")
        level = "ERROR" if payload_type == "error" else "INFO"
        detail = (
            str(payload.get("message") or "").strip()
            or str(payload.get("content") or "").strip()
            or str(payload.get("state") or "").strip()
            or str(payload.get("run_mode") or "").strip()
        )
        detail = detail.replace("\n", " ").strip()
        if len(detail) > 300:
            detail = detail[:300] + "..."
        if not detail:
            detail = json.dumps(payload, default=str)[:300]
        label = f"{payload_type}"
        if tag:
            label += f" [{tag}]"
        self._session_log_fn(session_id, user_id, f"WS send {label}: {detail}", level)

    async def send_json(self, payload: dict[str, Any], tag: str = "") -> bool:
        """Send websocket payload safely; return False once client is gone."""
        if self.closed:
            return False
        async with self._send_lock:
            if self.closed:
                return False
            try:
                await self.websocket.send_json(payload)
                self.logger.debug(f"WS  [{tag}] {json.dumps(payload, default=str)[:200]}")
                self._log_session_payload(payload, tag)
                return True
            except (WebSocketDisconnect, RuntimeError):
                self.closed = True
                if tag:
                    self.logger.info(f"WS  closed while sending {tag}")
                return False
            except Exception as exc:
                self.closed = True
                self.logger.warning(f"WS  send failed{f' ({tag})' if tag else ''}: {exc}")
                return False


async def safe_query(query_fn: Any, message: str, options: Any, message_parse_error_cls: type) -> AsyncIterator[Any]:
    gen = query_fn(prompt=message, options=options)
    while True:
        try:
            yield await gen.__anext__()
        except StopAsyncIteration:
            break
        except message_parse_error_cls:
            continue


def friendly_agent_error(err: Exception) -> str:
    msg = str(err)
    low = msg.lower()
    if "exit code 1" in low:
        return (
            "Claude CLI exited early (code 1). "
            "This is often caused by account usage limits. "
            "Run `claude -p \"ping\"` in backend/claude_working to verify."
        )
    return msg
