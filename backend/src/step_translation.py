from __future__ import annotations

import json
import os
import time
from typing import Any, Awaitable, Callable, Optional

from src.ws_message_helpers import extract_l5_instant


def _is_named_instance(obj: Any, type_name: str) -> bool:
    return type(obj).__name__ == type_name


def _iter_message_content(msg: Any) -> list[Any]:
    content = getattr(msg, "content", None)
    return content if isinstance(content, list) else []


def _build_trace_lines(collected: list[Any], *, include_result_message: bool) -> list[str]:
    lines: list[str] = []
    for msg in collected:
        if _is_named_instance(msg, "AssistantMessage"):
            for block in _iter_message_content(msg):
                if _is_named_instance(block, "ThinkingBlock"):
                    lines.append(f"[THINK] {(getattr(block, 'thinking', '') or '')[:300]}")
                elif _is_named_instance(block, "TextBlock"):
                    lines.append(f"[TEXT] {getattr(block, 'text', '')[:300]}")
                elif _is_named_instance(block, "ToolUseBlock"):
                    inp = getattr(block, "input", None) or {}
                    brief = json.dumps(inp)[:200]
                    lines.append(f"[TOOL_USE] {getattr(block, 'name', '')}: {brief}")
        elif _is_named_instance(msg, "UserMessage"):
            for block in _iter_message_content(msg):
                if _is_named_instance(block, "ToolResultBlock"):
                    content_str = str(getattr(block, "content", "") or "")[:200]
                    status = "error" if getattr(block, "is_error", False) else "ok"
                    lines.append(f"[TOOL_RESULT/{status}] {content_str}")
        elif include_result_message and _is_named_instance(msg, "ResultMessage"):
            usage = getattr(msg, "usage", None) or {}
            toks = usage.get("total_tokens", 0) if isinstance(usage, dict) else 0
            duration_ms = getattr(msg, "duration_ms", None)
            secs = round(duration_ms / 1000, 2) if duration_ms else 0
            lines.append(f"[RESULT] turns={getattr(msg, 'num_turns', 0)} tokens={toks} duration={secs}s")
    return lines


def _build_v3_log_text(segment: list[Any]) -> tuple[str, int]:
    lines: list[str] = []
    script_counter = 0
    for msg in segment:
        if _is_named_instance(msg, "AssistantMessage"):
            for block in _iter_message_content(msg):
                if _is_named_instance(block, "ThinkingBlock"):
                    lines.append(f"[THINK] {(getattr(block, 'thinking', '') or '')}")
                elif _is_named_instance(block, "TextBlock") and (getattr(block, "text", "") or "").strip():
                    lines.append(f"[TEXT] {block.text}")
                elif _is_named_instance(block, "ToolUseBlock"):
                    inp = getattr(block, "input", None) or {}
                    name = getattr(block, "name", "")
                    if name == "Bash":
                        cmd = inp.get("command", "")
                        script_counter += 1
                        lines.append(f"[BASH:{script_counter}] {cmd}")
                    elif name == "Write":
                        file_path = inp.get("file_path", inp.get("path", "file"))
                        content = inp.get("content", "")
                        lines.append(f"[WRITE:{file_path}] {content}")
                    else:
                        lines.append(f"[TOOL:{name}] {json.dumps(inp)}")
        elif _is_named_instance(msg, "UserMessage"):
            for block in _iter_message_content(msg):
                if _is_named_instance(block, "ToolResultBlock"):
                    content_str = str(getattr(block, "content", "") or "")
                    if "[STEP_COMPLETE:" in content_str:
                        continue
                    tag = "ERR" if getattr(block, "is_error", False) else "OK"
                    lines.append(f"[RESULT:{tag}] {content_str}")
    return ("\n".join(lines) if lines else "(empty)"), len(lines)


def _build_script_context(code_files: list[dict[str, str]]) -> str:
    if not code_files:
        return "(no script or command content captured for this step)"

    chunks: list[str] = []
    for item in code_files[:8]:
        name = str(item.get("name", "unknown"))
        content = str(item.get("content", "") or "").strip()
        if not content:
            continue
        chunks.append(f"[SCRIPT:{name}]\n{content[:4000]}")
    return "\n\n".join(chunks) if chunks else "(no script or command content captured for this step)"


def _canonical_report_files(step_name: str) -> list[str]:
    step_key = (step_name or "").strip().lower()
    if step_key == "objective & dataset understanding":
        return ["objective_dataset_report.md"]
    if step_key == "detect data issues":
        return ["data_issue_report.md"]
    if step_key == "data cleaning":
        return ["data_cleaning_report.md"]
    if step_key == "exploratory data analysis":
        return ["eda_report.md"]
    if step_key == "feature engineering":
        return ["feature_engineering_report.md"]
    if step_key == "baseline modeling":
        return ["baseline_model_report.md"]
    if step_key == "final report":
        return ["final_report.md"]
    return []


async def summarize_trace(
    collected: list[Any],
    result_msg: Any,
    *,
    query_fn: Callable[..., Any],
    options_cls: type,
    render_prompt: Callable[..., str],
) -> dict[str, Any]:
    lines = _build_trace_lines(collected, include_result_message=True)
    log_text = "\n".join(lines)
    usage = getattr(result_msg, "usage", None) or {}
    toks = usage.get("total_tokens", 0) if isinstance(usage, dict) else 0
    duration_ms = getattr(result_msg, "duration_ms", None) if result_msg else None
    secs = round(duration_ms / 1000, 2) if duration_ms else 0

    prompt = render_prompt(
        "trace_summary.txt",
        duration_s=secs,
        total_tokens=toks,
        log_text=log_text,
    )
    summary_options = options_cls(
        allowed_tools=[],
        max_turns=1,
        permission_mode="acceptEdits",
    )

    text_output = ""
    async for sdk_msg in query_fn(prompt=prompt, options=summary_options):
        if _is_named_instance(sdk_msg, "AssistantMessage"):
            for block in _iter_message_content(sdk_msg):
                if _is_named_instance(block, "TextBlock"):
                    text_output += getattr(block, "text", "")

    raw = text_output.strip()
    if raw.startswith("```"):
        parts = raw.split("```")
        raw = parts[1] if len(parts) > 1 else raw
        if raw.startswith("json"):
            raw = raw[4:]
    return json.loads(raw.strip())


async def summarize_segment(
    segment: list[Any],
    step_name: str,
    *,
    query_fn: Callable[..., Any],
    options_cls: type,
    render_prompt: Callable[..., str],
) -> dict[str, Any]:
    lines = _build_trace_lines(segment, include_result_message=False)
    log_text = "\n".join(lines) if lines else "(no log entries)"
    snake_id = step_name.lower().replace(" ", "_").replace("-", "_")

    prompt = render_prompt(
        "segment_summary.txt",
        step_name=step_name,
        snake_id=snake_id,
        log_text=log_text,
    )
    summary_options = options_cls(
        allowed_tools=[],
        max_turns=1,
        permission_mode="acceptEdits",
    )

    text_output = ""
    async for sdk_msg in query_fn(prompt=prompt, options=summary_options):
        if _is_named_instance(sdk_msg, "AssistantMessage"):
            for block in _iter_message_content(sdk_msg):
                if _is_named_instance(block, "TextBlock"):
                    text_output += getattr(block, "text", "")

    raw = text_output.strip().lstrip("```json").lstrip("```").rstrip("```").strip()
    return json.loads(raw)


async def summarize_v3_step(
    segment: list[Any],
    step_name: str,
    *,
    session_id: str = "",
    l1: dict[str, Any] | None = None,
    partial_callback: Optional[Callable[[Optional[str], list[str], dict[str, Any]], Awaitable[None]]] = None,
    user_id: Optional[str] = None,
    render_prompt: Callable[..., str],
    load_stage_report_context: Callable[[str, str, Optional[str]], str],
    logger: Any,
) -> dict[str, Any]:
    from google import genai as _genai
    from google.genai import types as _gtypes
    from pydantic import BaseModel

    log_text, line_count = _build_v3_log_text(segment)
    report_context = load_stage_report_context(session_id, step_name, user_id) or "(no report context available)"

    class _L4Op(BaseModel):
        tactic_index: int
        tactic_label: str
        action: str
        files: list[str]

    class _Combined(BaseModel):
        l2_strategy: str
        data_level_warnings: list[str] = []
        agent_level_warnings: list[str] = []
        revision_suggestions: list[str] = []
        l4_operation: list[_L4Op]

    gemini_client = _genai.Client(api_key=os.environ.get("GEMINI_API_KEY"))
    models = ["gemini-3.1-flash-lite-preview"]

    async def _call(prompt: str, schema: type, max_tokens: int = 8192) -> dict[str, Any]:
        for model in models:
            try:
                resp = await gemini_client.aio.models.generate_content(
                    model=model,
                    contents=prompt,
                    config=_gtypes.GenerateContentConfig(
                        response_mime_type="application/json",
                        response_json_schema=schema.model_json_schema(),
                        max_output_tokens=max_tokens,
                    ),
                )
                try:
                    return schema.model_validate_json(resp.text).model_dump()
                except Exception:
                    return {}
            except Exception as exc:
                if model == models[-1]:
                    logger.error(f"TRANSLATE all Gemini models failed ({type(exc).__name__}): {exc}")
                    return {}
                next_model = models[models.index(model) + 1]
                logger.warning(f"TRANSLATE {model} failed ({type(exc).__name__}), retrying with {next_model}")
        return {}

    l5_raw_trace = extract_l5_instant(segment)
    script_context = _build_script_context(l5_raw_trace.get("code_files", []))
    if partial_callback:
        await partial_callback(None, [], l5_raw_trace)

    logger.info(f"TRANSLATE start  {step_name!r}  log_lines={line_count}")
    started_at = time.monotonic()
    combined_out = await _call(
        render_prompt(
            "v3_analysis.txt",
            step_name=step_name,
            log_text=log_text,
            script_context=script_context,
            report_context=report_context,
        ),
        _Combined,
        2000,
    )
    logger.info(f"TRANSLATE done  {step_name!r}  ({time.monotonic()-started_at:.1f}s)")

    l2_strategy = combined_out.get("l2_strategy", "")
    l4_operation = combined_out.get("l4_operation", [])
    data_level_warnings = combined_out.get("data_level_warnings", [])
    agent_level_warnings = combined_out.get("agent_level_warnings", [])
    gemini_warnings = [*data_level_warnings, *agent_level_warnings]
    revision_suggestions = combined_out.get("revision_suggestions", [])

    if gemini_warnings:
        logger.warning(
            f"WARNINGS [{step_name!r}] data={len(data_level_warnings)} agent={len(agent_level_warnings)}: {gemini_warnings}"
        )
        logger.info(f"REVISE_SUGGESTIONS [{step_name!r}]: {revision_suggestions}")
    else:
        logger.info(f"WARNINGS [{step_name!r}] none")

    seen: dict[int, str] = {}
    for op in l4_operation:
        idx = op.get("tactic_index", 1)
        if idx not in seen:
            seen[idx] = op.get("tactic_label", "")
    l3_tactics = [seen[k] for k in sorted(seen)]
    report_files = _canonical_report_files(step_name)

    if report_files:
        existing_files = {
            str(name).strip()
            for op in l4_operation
            for name in (op.get("files", []) or [])
            if str(name).strip()
        }
        missing_report_files = [name for name in report_files if name not in existing_files]
        if missing_report_files:
            if l4_operation:
                first_files = list(l4_operation[0].get("files", []) or [])
                for name in missing_report_files:
                    if name not in first_files:
                        first_files.append(name)
                l4_operation[0]["files"] = first_files
            else:
                l4_operation = [{
                    "tactic_index": 1,
                    "tactic_label": "Document Findings",
                    "action": f"Generated {', '.join(missing_report_files)} for this stage.",
                    "files": missing_report_files,
                }]
                l3_tactics = ["Document Findings"]

    base_l1 = l1 or {"label": step_name, "status": "success", "warnings": []}
    if gemini_warnings:
        new_status = "warning" if base_l1.get("status") == "success" else base_l1.get("status")
        base_l1 = {
            **base_l1,
            "status": new_status,
            "warnings": gemini_warnings,
            "data_level_warnings": data_level_warnings,
            "agent_level_warnings": agent_level_warnings,
            "revision_suggestions": revision_suggestions,
        }

    return {
        "l1_outcome": base_l1,
        "l2_strategy": l2_strategy,
        "l3_tactics": l3_tactics,
        "l4_operation": l4_operation,
        "l5_trace": l5_raw_trace,
        "richArtifacts": {"files": report_files} if report_files else {},
    }
