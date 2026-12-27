from __future__ import annotations

import json
import re
from typing import Any


_TOOL_ICONS = {"Bash": "🔧", "Read": "📖", "Write": "✏️", "Edit": "📝", "TodoWrite": "📋"}


def _is_named_instance(obj: Any, type_name: str) -> bool:
    return type(obj).__name__ == type_name


def format_tool(block: Any) -> str:
    inp = getattr(block, "input", None) or {}
    icon = _TOOL_ICONS.get(getattr(block, "name", ""), "⚙️")
    if block.name == "Bash":
        cmd = inp.get("command", "")
        desc = inp.get("description", "")
        label = desc if desc else (cmd[:100] + ("…" if len(cmd) > 100 else ""))
        body = f'<pre style="margin:6px 0;padding:6px;background:#f8f8f8;border-radius:4px;overflow-x:auto;font-size:0.85em">{cmd}</pre>'
        return f'<details open><summary>{icon} <b>Bash</b> — {label}</summary>{body}</details>'
    if block.name in ("Read", "Write", "Edit"):
        path = inp.get("file_path", inp.get("path", ""))
        if block.name in ("Write", "Edit") and "content" in inp:
            text_content = str(inp["content"])
            escaped_content = text_content.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
            ext = path.split('.')[-1] if '.' in path else ''
            return (
                f'<details open><summary>{icon} <b>{block.name}</b> — <code>{path}</code></summary>'
                f'<pre style="font-size:0.85em;white-space:pre-wrap;max-height:400px;overflow-y:auto;'
                f'margin:6px 0;padding:8px;background:#f8f8f8;border-radius:4px" data-lang="{ext}">{escaped_content}</pre></details>'
            )
        summary = json.dumps(inp, indent=2)[:600] if inp else ""
        return f'<details open><summary>{icon} <b>{block.name}</b> — <code>{path}</code></summary><pre style="font-size:0.85em;white-space:pre-wrap">{summary}</pre></details>'
    if block.name == "TodoWrite":
        todos = inp.get("todos", [])
        items = []
        for todo in todos:
            status = todo.get("status", "")
            mark = "⏳" if status == "in_progress" else "✅" if status == "completed" else "⬜"
            color = "#2563eb" if status == "in_progress" else "#16a34a" if status == "completed" else "#6b7280"
            items.append(
                f'<div style="margin:4px 0;font-size:0.9em"><span style="margin-right:6px">{mark}</span> '
                f'<span style="color:{color}">{todo.get("content", "")}</span></div>'
            )
        body = f'<div style="padding:8px;background:#f8fafc;border-top:1px solid #e2e8f0;">{"".join(items)}</div>'
        return f'<details open><summary>{icon} <b>Task Plan Update</b></summary>{body}</details>'

    summary = json.dumps(inp, indent=2)[:400] if inp else ""
    return f'<details open><summary>{icon} <b>{block.name}</b></summary><pre style="font-size:0.85em">{summary}</pre></details>'


def format_thinking(block: Any) -> str:
    text = (getattr(block, "thinking", "") or "").replace("<", "&lt;").replace(">", "&gt;")
    return f'<details open><summary>🧠 <b>Thinking</b></summary><pre style="font-size:0.84em;color:#555;white-space:pre-wrap">{text}</pre></details>'


def format_tool_result(block: Any) -> str:
    content = getattr(block, "content", "") or ""
    if isinstance(content, list):
        parts = []
        for item in content:
            if isinstance(item, dict) and item.get("type") == "text":
                parts.append(str(item.get("text", "")))
            else:
                parts.append(json.dumps(item))
        content = "\n\n".join(parts)

    content_str = str(content)
    status = "❌" if getattr(block, "is_error", False) else "✅"
    short = content_str[:80].replace("\n", " ") + ("…" if len(content_str) > 80 else "")
    short = short.replace("<", "&lt;").replace(">", "&gt;")
    escaped = content_str.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    return (
        f'<details open><summary>{status} <b>Tool result</b> — <code>{short}</code></summary>'
        f'<pre style="font-size:0.84em;white-space:pre-wrap;max-height:400px;overflow-y:auto;'
        f'margin:6px 0;padding:8px;background:#f8f8f8;border-radius:4px">{escaped}</pre></details>'
    )


def format_system(msg: Any) -> str:
    subtype = getattr(msg, "subtype", "")
    details = []
    data = getattr(msg, "data", None)
    if isinstance(data, dict):
        if "task_type" in data:
            details.append(f"Type: {data['task_type']}")
        if "description" in data:
            details.append(f"Desc: {data['description'][:60]}")
        if "session_id" in data:
            details.append(f"Session: {data['session_id']}")

    header = f"⚙️ <b>System</b> [{subtype}]"
    if details:
        header += f" — <span style='color:#666'>{' | '.join(details)}</span>"

    data_str = json.dumps(data, indent=2)[:600].replace("<", "&lt;").replace(">", "&gt;")
    return f'<details open><summary>{header}</summary><pre style="font-size:0.8em;color:#999">{data_str}</pre></details>'


def extract_l1_instant(segment: list[Any], step_name: str) -> dict[str, Any]:
    saw_tool_error = False
    recovered_after_error = False
    for msg in segment:
        if _is_named_instance(msg, "UserMessage") and isinstance(getattr(msg, "content", None), list):
            for block in msg.content:
                if _is_named_instance(block, "ToolResultBlock"):
                    if getattr(block, "is_error", False):
                        saw_tool_error = True
                    elif saw_tool_error:
                        recovered_after_error = True

    status = "error" if saw_tool_error and not recovered_after_error else "success"
    return {
        "label": step_name,
        "status": status,
        "warnings": [],
    }


def extract_l5_instant(segment: list[Any]) -> dict[str, Any]:
    thoughts_parts: list[str] = []
    code_files: list[dict[str, str]] = []
    logs: list[str] = []
    script_counter = 0

    for msg in segment:
        if _is_named_instance(msg, "AssistantMessage"):
            for block in getattr(msg, "content", []):
                if _is_named_instance(block, "ThinkingBlock") and getattr(block, "thinking", ""):
                    thoughts_parts.append(block.thinking.strip())
                elif _is_named_instance(block, "ToolUseBlock"):
                    inp = getattr(block, "input", None) or {}
                    if block.name == "Write":
                        file_path = inp.get("file_path", inp.get("path", "file"))
                        content = inp.get("content", "")
                        code_files.append({"name": file_path, "content": content})
                    elif block.name == "Edit":
                        file_path = inp.get("file_path", inp.get("path", "file"))
                        old_string = str(inp.get("old_string", "") or "")
                        new_string = str(inp.get("new_string", "") or "")
                        replace_all = bool(inp.get("replace_all", False))
                        edit_summary = (
                            f"[EDIT TARGET] {file_path}\n"
                            f"[REPLACE_ALL] {replace_all}\n"
                            f"[OLD STRING]\n{old_string}\n\n"
                            f"[NEW STRING]\n{new_string}"
                        )
                        code_files.append({"name": f"{file_path} (edit)", "content": edit_summary})
                    elif block.name == "Bash":
                        script_counter += 1
                        cmd = inp.get("command", "")
                        code_files.append({"name": f"Command {script_counter}", "content": cmd[:4000]})
        elif _is_named_instance(msg, "UserMessage") and isinstance(getattr(msg, "content", None), list):
            for block in msg.content:
                if _is_named_instance(block, "ToolResultBlock"):
                    content_str = str(getattr(block, "content", "") or "").strip()
                    if not content_str or "[STEP_COMPLETE:" in content_str:
                        continue
                    logs.append(content_str[:150])

    thoughts = " ".join(thoughts_parts)[:600] if thoughts_parts else ""
    return {"thoughts": thoughts, "code_files": code_files, "logs": logs}


def normalize_step_name(step_name: str) -> str:
    name = (step_name or "").strip()
    name = re.sub(r"^stage\s+\d+\s*:\s*", "", name, flags=re.IGNORECASE)
    return name.strip() or step_name


def should_emit_final_output(segment: list[Any]) -> bool:
    for msg in segment:
        if _is_named_instance(msg, "AssistantMessage"):
            for block in getattr(msg, "content", []):
                if _is_named_instance(block, "TextBlock") or _is_named_instance(block, "ThinkingBlock") or _is_named_instance(block, "ToolUseBlock"):
                    return True
        elif _is_named_instance(msg, "UserMessage") and isinstance(getattr(msg, "content", None), list):
            for block in msg.content:
                if _is_named_instance(block, "ToolResultBlock"):
                    content_str = str(getattr(block, "content", "") or "").strip()
                    if content_str and "[STEP_COMPLETE:" not in content_str:
                        return True
    return False
