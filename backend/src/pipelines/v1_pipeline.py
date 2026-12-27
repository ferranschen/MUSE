from __future__ import annotations

import re
from typing import Any, Optional


async def run_v1_pipeline(
    *,
    user_msg: str,
    selected_dataset: str,
    primary_csv_abs: str,
    backend_preflight: str,
    options: Any,
    websocket: Any,
    query_fn: Any,
    safe_query_fn: Any,
    message_parse_error_cls: type,
    assistant_message_cls: type,
    text_block_cls: type,
    tool_use_block_cls: type,
    thinking_block_cls: type,
    tool_result_block_cls: type,
    user_message_cls: type,
    system_message_cls: type,
    result_message_cls: type,
    cli_not_found_cls: type,
    process_error_cls: type,
    format_thinking_fn: Any,
    format_tool_fn: Any,
    format_tool_result_fn: Any,
    format_system_fn: Any,
    markdown_lib: Any,
    current_session_id: Optional[str],
    user_id: Optional[str],
    prepare_session_stage1_artifacts_fn: Any,
    persist_dialog_entry_fn: Any,
    sync_skill_outputs_to_session_fn: Any,
    append_session_system_log_fn: Any,
    stderr_tail_fn: Any,
) -> Optional[str]:
    saw_result_message = False
    v1_started = False
    assistant_text_parts: list[str] = []

    def _stderr_tail_summary() -> str:
        try:
            return str(stderr_tail_fn() or "").strip()
        except Exception:
            return ""

    try:
        async for sdk_msg in safe_query_fn(query_fn, user_msg, options, message_parse_error_cls):
            response_chunk = ""

            if isinstance(sdk_msg, assistant_message_cls):
                for block in sdk_msg.content:
                    if isinstance(block, text_block_cls) and block.text.strip():
                        clean_txt = re.sub(r'\n{3,}', '\n\n', block.text.strip())
                        assistant_text_parts.append(clean_txt)
                        html_content = markdown_lib.markdown(clean_txt, extensions=['tables', 'fenced_code'])
                        response_chunk += (
                            f'<details open><summary>📝 <b>Agent Response</b></summary>'
                            f'<div style="padding:8px 12px;font-size:0.9em;line-height:1.6">{html_content}</div></details>'
                        )
                    elif isinstance(block, thinking_block_cls):
                        response_chunk += format_thinking_fn(block)
                    elif isinstance(block, tool_use_block_cls):
                        response_chunk += format_tool_fn(block)

            elif isinstance(sdk_msg, user_message_cls):
                if isinstance(sdk_msg.content, list):
                    for block in sdk_msg.content:
                        if isinstance(block, tool_result_block_cls):
                            response_chunk += format_tool_result_fn(block)
                        elif getattr(block, 'type', '') == 'text' or hasattr(block, 'text'):
                            text_str = getattr(block, 'text', str(block))
                            short_t = text_str[:80].replace("\n", " ") + ("…" if len(text_str) > 80 else "")
                            short_t = short_t.replace("<", "&lt;").replace(">", "&gt;")
                            escaped_t = text_str.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
                            response_chunk += (
                                f'<details open><summary>📄 <b>Context</b> — <code>{short_t}</code></summary>'
                                f'<pre style="font-size:0.84em;white-space:pre-wrap;max-height:300px;overflow-y:auto;'
                                f'margin:6px 0;padding:8px;background:#f8f8f8;border-radius:4px">{escaped_t}</pre></details>'
                            )
            elif isinstance(sdk_msg, system_message_cls):
                response_chunk += format_system_fn(sdk_msg)
                if sdk_msg.subtype == "init" and "session_id" in sdk_msg.data:
                    current_session_id = sdk_msg.data["session_id"]
                    prepare_session_stage1_artifacts_fn(
                        current_session_id,
                        user_msg,
                        selected_dataset,
                        primary_csv_abs,
                        backend_preflight,
                        user_id,
                    )
                    if not v1_started:
                        persist_dialog_entry_fn(
                            current_session_id,
                            role="user",
                            actor="user",
                            content=user_msg,
                            user_id=user_id,
                            metadata={"source": "v1_chat"},
                        )
                        v1_started = True
                    append_session_system_log_fn(current_session_id, user_id, "V1 session initialized.", "INFO")
                    append_session_system_log_fn(current_session_id, user_id, f"User request: {user_msg[:300]}", "INFO")
                    await websocket.send_json({
                        "type": "v1_session",
                        "session_id": current_session_id,
                    })
            elif isinstance(sdk_msg, result_message_cls):
                saw_result_message = True
                cost = f"${sdk_msg.total_cost_usd:.4f}" if getattr(sdk_msg, 'total_cost_usd', None) else "n/a"
                secs = f"{sdk_msg.duration_ms / 1000:.1f}s" if getattr(sdk_msg, 'duration_ms', None) else "n/a"
                toks = sdk_msg.usage.get('total_tokens', 'n/a') if getattr(sdk_msg, 'usage', None) else "n/a"
                response_chunk += (
                    f'\n\n<p style="font-size:0.82em;color:#888;margin-top:8px">'
                    f'⏱ {secs} &nbsp;·&nbsp; 💰 {cost} &nbsp;·&nbsp; ⚡ {toks} tokens &nbsp;·&nbsp; 🔄 {sdk_msg.num_turns} turns'
                    f'</p>'
                )

            if response_chunk:
                if current_session_id:
                    append_session_system_log_fn(
                        current_session_id,
                        user_id,
                        f"Sent v1 response chunk ({len(response_chunk)} chars).",
                        "INFO",
                    )
                await websocket.send_json({
                    "type": "claude_output",
                    "content": response_chunk
                })

    except cli_not_found_cls:
        if current_session_id:
            append_session_system_log_fn(current_session_id, user_id, "Claude Code CLI not found.", "ERROR")
        await websocket.send_json({"type": "claude_output", "content": "\n\n**Error:** Claude Code CLI not found.\n"})
    except process_error_cls as e:
        stderr_tail = _stderr_tail_summary()
        if not saw_result_message:
            detail = f"\n{stderr_tail}" if stderr_tail else ""
            if current_session_id:
                append_session_system_log_fn(current_session_id, user_id, f"Agent error: {e}{detail}", "ERROR")
            await websocket.send_json({"type": "claude_output", "content": f"\n\n**Error:** {e}{detail}\n"})
    except Exception as e:
        if type(e).__name__ != 'MessageParseError':
            stderr_tail = _stderr_tail_summary()
            if not (saw_result_message and "exit code 1" in str(e).lower()):
                detail = f"\n{stderr_tail}" if stderr_tail else ""
                if current_session_id:
                    append_session_system_log_fn(current_session_id, user_id, f"Unhandled v1 error: {str(e)}{detail}", "ERROR")
                await websocket.send_json({"type": "claude_output", "content": f"\n\n**Error [query]:** {str(e)}{detail}\n"})

    if current_session_id:
        assistant_content = "\n\n".join(part for part in assistant_text_parts if part.strip()).strip()
        if assistant_content:
            persist_dialog_entry_fn(
                current_session_id,
                role="assistant",
                actor="claude",
                content=assistant_content,
                user_id=user_id,
                metadata={"source": "v1_chat"},
            )
        sync_skill_outputs_to_session_fn(current_session_id, user_id)
        append_session_system_log_fn(current_session_id, user_id, "V1 pipeline completed.", "INFO")

    await websocket.send_json({"type": "claude_output", "content": ""})
    return current_session_id
