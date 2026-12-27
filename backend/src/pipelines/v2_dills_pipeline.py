"""
DiLLS Pipeline V2 — Agent-Oriented Summary Stream
=================================================

Claude Code still executes the fixed pipeline, but V2 presents each completed
segment as an agent run rather than a generic step card.

  Activity   → {label, status, warnings[]}   # agent-level summary
  Actions    → [{description, type, result_summary, files}]  ← Gemini
  Operations → [{type, name, input_brief, output_brief}]      ← instant, no LLM
"""

import asyncio
import json
import logging
import os
import re
import time
from typing import Awaitable, Callable

log = logging.getLogger("agent")

_BACKEND_DIR    = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
_SANDBOX_DIR    = os.path.join(_BACKEND_DIR, "claude_working", "sandbox")
_CLAUDE_WORKING = os.path.join(_BACKEND_DIR, "claude_working")
_PROMPTS_DIR    = os.path.join(_BACKEND_DIR, "prompts")

# Gemini model priority list (primary first, fallback last)
_GEMINI_MODELS = ["gemini-3.1-flash-lite-preview"]
_V2_AGENT_EVENT_RE = re.compile(r"\[V2_AGENT_EVENT:\s*(\{.*?\})\]")


# ---------------------------------------------------------------------------
# Instant operations extraction (no LLM)
# ---------------------------------------------------------------------------

def extract_operations_instant(segment: list) -> list[dict]:
    """
    Scan SDK messages for tool calls + results, returning raw operation entries.
    No LLM required — purely rule-based extraction.
    """
    from claude_agent_sdk import (
        AssistantMessage, UserMessage, ToolUseBlock, ToolResultBlock,
    )

    ops: list[dict] = []
    pending: dict[str, dict] = {}   # tool_use_id → partial op

    for msg in segment:
        if isinstance(msg, AssistantMessage):
            for b in msg.content:
                if isinstance(b, ToolUseBlock):
                    inp = b.input or {}
                    if b.name == "Bash":
                        input_brief = inp.get("command", "")[:200].replace("\n", " ")
                        op_type = "bash"
                    elif b.name in ("Write", "Edit"):
                        input_brief = inp.get("file_path", inp.get("path", ""))
                        op_type = "file_write"
                    elif b.name == "Read":
                        input_brief = inp.get("file_path", inp.get("path", ""))
                        op_type = "file_read"
                    elif b.name in ("Glob", "Grep"):
                        input_brief = inp.get("pattern", inp.get("query", json.dumps(inp)[:80]))
                        op_type = "search"
                    else:
                        input_brief = json.dumps(inp)[:100]
                        op_type = b.name.lower()

                    entry = {
                        "type":        op_type,
                        "name":        b.name,
                        "input_brief": input_brief,
                        "output_brief": "",  # filled in from result
                    }
                    if b.id:
                        pending[b.id] = entry
                    else:
                        ops.append(entry)

        elif isinstance(msg, UserMessage):
            if isinstance(msg.content, list):
                for b in msg.content:
                    if isinstance(b, ToolResultBlock):
                        content_str = str(b.content or "").strip()
                        if "[STEP_COMPLETE:" in content_str:
                            continue
                        output_brief = content_str[:200].replace("\n", " ")
                        if b.is_error:
                            output_brief = f"[ERROR] {output_brief}"
                        tool_use_id = getattr(b, "tool_use_id", None)
                        if tool_use_id and tool_use_id in pending:
                            pending[tool_use_id]["output_brief"] = output_brief
                            ops.append(pending.pop(tool_use_id))

    # Any unmatched pending (result not seen) still emit
    for entry in pending.values():
        ops.append(entry)

    return ops


# ---------------------------------------------------------------------------
# Compact log builder (mirrors V3's summarize_v3_step log builder)
# ---------------------------------------------------------------------------

def _build_log_text(segment: list) -> str:
    from claude_agent_sdk import (
        AssistantMessage, UserMessage,
        ThinkingBlock, TextBlock, ToolUseBlock, ToolResultBlock,
    )

    lines: list[str] = []
    script_counter = [0]

    for msg in segment:
        if isinstance(msg, AssistantMessage):
            for b in msg.content:
                if isinstance(b, ThinkingBlock):
                    lines.append(f"[THINK] {(b.thinking or '')}")
                elif isinstance(b, TextBlock) and b.text.strip():
                    lines.append(f"[TEXT] {b.text}")
                elif isinstance(b, ToolUseBlock):
                    inp = b.input or {}
                    if b.name == "Bash":
                        cmd = inp.get("command", "")
                        script_counter[0] += 1
                        lines.append(f"[BASH:{script_counter[0]}] {cmd}")
                    elif b.name == "Write":
                        fpath = inp.get("file_path", inp.get("path", "file"))
                        content = inp.get("content", "")
                        lines.append(f"[WRITE:{fpath}] {content}")
                    else:
                        lines.append(f"[TOOL:{b.name}] {json.dumps(inp)}")
        elif isinstance(msg, UserMessage):
            if isinstance(msg.content, list):
                for b in msg.content:
                    if isinstance(b, ToolResultBlock):
                        cs = str(b.content or "")
                        if "[STEP_COMPLETE:" in cs:
                            continue
                        tag = "ERR" if b.is_error else "OK"
                        lines.append(f"[RESULT:{tag}] {cs}")

    return "\n".join(lines) if lines else "(empty)"


def _parse_v2_agent_events(text: str) -> list[dict]:
    events: list[dict] = []
    if not text:
        return events
    for match in _V2_AGENT_EVENT_RE.findall(text):
        try:
            payload = json.loads(match)
        except Exception:
            continue
        if not isinstance(payload, dict):
            continue
        event_name = str(payload.get("event", "")).strip()
        agent = str(payload.get("agent", "")).strip()
        if not event_name or not agent:
            continue
        payload["event"] = event_name
        payload["agent"] = agent
        events.append(payload)
    return events


async def _emit_v2_agent_event(send_fn: Callable[[dict], Awaitable[bool]], msg_id: str, payload: dict) -> None:
    event_name = str(payload.get("event", "")).strip()
    type_map = {
        "agent_start": "v2_agent_start",
        "agent_message": "v2_agent_message",
        "agent_handoff": "v2_agent_handoff",
        "agent_complete": "v2_agent_complete",
        "agent_error": "v2_agent_error",
        "step_complete": "v2_agent_complete",
    }
    ws_type = type_map.get(event_name)
    if not ws_type:
        return
    await send_fn({
        "type": ws_type,
        "msg_id": msg_id,
        "agent": payload.get("agent"),
        "target": payload.get("target"),
        "step": payload.get("step"),
        "message": payload.get("message", ""),
        "status": payload.get("status"),
        "files": payload.get("files") or [],
        "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    })


def _skill_agent_name(raw_name: str | None) -> str:
    name = str(raw_name or "").strip()
    if not name:
        return "unknown-skill"
    return name


def _summarize_error_text(raw: str, limit: int = 220) -> str:
    text = re.sub(r"\s+", " ", str(raw or "")).strip()
    if not text:
        return "Unknown error."
    if len(text) <= limit:
        return text
    return text[:limit].rsplit(" ", 1)[0].rstrip(",.:;") + "..."


# ---------------------------------------------------------------------------
# Stage 1 artifact seeding (mirrors _prepare_session_stage1_artifacts in main.py)
# ---------------------------------------------------------------------------

def _ensure_runtime_env(session_dir: str) -> None:
    """Pre-bootstrap: create runtime_env.md so agent skips slow conda discovery."""
    import subprocess
    runtime_path = os.path.join(session_dir, "runtime_env.md")
    if os.path.exists(runtime_path) and os.path.getsize(runtime_path) > 0:
        return
    try:
        r = subprocess.run(
            ["conda", "run", "-n", "muse", "python", "-c", "import sys; print(sys.executable)"],
            cwd=session_dir, capture_output=True, text=True, timeout=15
        )
        path = r.stdout.strip() if r.returncode == 0 and r.stdout else ""
        with open(runtime_path, "w", encoding="utf-8") as f:
            f.write(path or "# conda run failed\n")
    except Exception as e:
        log.warning(f"runtime_env bootstrap failed: {e}")
        with open(runtime_path, "w", encoding="utf-8") as f:
            f.write(f"# bootstrap error: {e}\n")


def _session_dir(user_id: str | None, session_id: str) -> str:
    """Return sandbox path: sandbox/{user_id}/{session_id}/ or sandbox/{session_id}/ if no user_id."""
    if not user_id or not str(user_id).strip():
        return os.path.join(_SANDBOX_DIR, session_id)
    uid = re.sub(r"[^\w\-]", "", str(user_id).strip())[:64] or "default"
    return os.path.join(_SANDBOX_DIR, uid, session_id)


def _ensure_session_symlink(user_id: str | None, session_id: str, session_dir: str) -> None:
    """Create symlink sandbox/{session_id} -> sandbox/{user_id}/{session_id} so agent's CLAUDE_SESSION_ID resolves."""
    if not user_id:
        return
    link_path = os.path.join(_SANDBOX_DIR, session_id)
    if os.path.exists(link_path) and not os.path.islink(link_path):
        return
    try:
        if os.path.islink(link_path):
            os.unlink(link_path)
        os.symlink(os.path.relpath(session_dir, _SANDBOX_DIR), link_path)
    except OSError as e:
        log.warning(f"symlink {session_id} -> {session_dir} failed: {e}")


def _seed_stage1_artifacts(
    session_id: str,
    user_msg: str,
    selected_dataset: str,
    primary_csv_abs: str,
    backend_preflight: str,
    user_id: str | None = None,
) -> None:
    session_dir = _session_dir(user_id, session_id)
    os.makedirs(session_dir, exist_ok=True)
    _ensure_session_symlink(user_id, session_id, session_dir)
    _ensure_runtime_env(session_dir)

    summary_path = os.path.join(session_dir, "backend_preflight_dataset_summary.md")
    report_path  = os.path.join(session_dir, "objective_dataset_report.md")

    summary_md = (
        "# Backend Preflight Dataset Summary\n\n"
        f"- Dataset: {selected_dataset or '(none selected)'}\n"
        f"- Primary data file: {primary_csv_abs or '(no data file found)'}\n\n"
        "## Summary\n"
        + "\n".join(
            f"- {line}" if line.strip() else "-"
            for line in (backend_preflight or "No backend preflight summary available.").splitlines()
        )
        + "\n"
    )

    dataset_label = selected_dataset or "(none selected)"
    csv_label     = primary_csv_abs or "(no data file found)"
    objective_lines = [
        "# Objective & Dataset Understanding",
        "",
        "## User Objective",
        f"- {user_msg or '(no objective provided)'}",
        "",
        "## Dataset Context",
        f"- Dataset: {dataset_label}",
        f"- Primary data file: {csv_label}",
        "",
        "## Backend Preflight Summary",
    ]
    for line in (backend_preflight or "No backend preflight summary available.").splitlines():
        objective_lines.append(f"- {line}" if line.strip() else "-")
    objective_lines.extend([
        "",
        "## Initial Recommendation",
        "- Use this backend-generated summary as the Stage 1 baseline.",
        "- Proceed to issue detection and only rerun dataset profiling if this summary is missing or clearly insufficient.",
    ])
    objective_md = "\n".join(objective_lines) + "\n"

    if not os.path.exists(summary_path) or os.path.getsize(summary_path) == 0:
        with open(summary_path, "w", encoding="utf-8") as f:
            f.write(summary_md)

    if not os.path.exists(report_path) or os.path.getsize(report_path) == 0:
        with open(report_path, "w", encoding="utf-8") as f:
            f.write(objective_md)


# ---------------------------------------------------------------------------
# Gemini summarization
# ---------------------------------------------------------------------------

def _agent_name_for_step(step_name: str) -> str:
    step_key = (step_name or "").strip().lower()
    mapping = {
        "objective & dataset understanding": "orchestrator",
        "detect data issues": "ds-cleaning",
        "data cleaning": "ds-cleaning",
        "exploratory data analysis": "ds-eda",
        "feature engineering": "ds-feature-engineering",
        "baseline modeling": "ds-modeling",
        "final report": "orchestrator",
    }
    return mapping.get(step_key, "orchestrator")


async def summarize_dills_agent_run(segment: list, agent_name: str, purpose: str) -> dict:
    """
    Produce DiLLS three-layer summary for one agent run.
    Returns {activity, actions, operations}.
    """
    from google import genai as _genai
    from google.genai import types as _gtypes
    from pydantic import BaseModel

    operations = extract_operations_instant(segment)
    log_text   = _build_log_text(segment)

    # Load and fill Gemini prompt template
    prompt_path = os.path.join(_PROMPTS_DIR, "v2d_analysis.txt")
    with open(prompt_path, encoding="utf-8") as f:
        tmpl = f.read()
    prompt = (
        tmpl.replace("{agent_name}", agent_name)
        .replace("{purpose}", purpose)
        .replace("{log_text}", log_text)
    )

    # Pydantic schemas for structured output
    class _Action(BaseModel):
        description:    str
        type:           str
        result_summary: str
        files:          list[str]

    class _DiLLSAnalysis(BaseModel):
        status: str
        actions: list[_Action]

    class _CardCopy(BaseModel):
        title: str
        summary: str

    class _ErrorBadge(BaseModel):
        show_badge: bool
        summary: str = ""

    _gemini = _genai.Client(api_key=os.environ.get("GEMINI_API_KEY"))

    async def _call_analysis() -> dict:
        for model in _GEMINI_MODELS:
            try:
                resp = await _gemini.aio.models.generate_content(
                    model=model,
                    contents=prompt,
                    config=_gtypes.GenerateContentConfig(
                        response_mime_type="application/json",
                        response_json_schema=_DiLLSAnalysis.model_json_schema(),
                        max_output_tokens=2000,
                    ),
                )
                try:
                    return _DiLLSAnalysis.model_validate_json(resp.text).model_dump()
                except Exception:
                    return {}
            except Exception as e:
                if model == _GEMINI_MODELS[-1]:
                    log.error(f"DILLS Gemini all models failed ({type(e).__name__}): {e}")
                    return {}
                next_model = _GEMINI_MODELS[_GEMINI_MODELS.index(model) + 1]
                log.warning(f"DILLS Gemini {model} failed, retrying with {next_model}")
        return {}

    async def _call_card_copy(actions: list[dict]) -> dict:
        card_prompt_path = os.path.join(_PROMPTS_DIR, "v2d_card_copy.txt")
        with open(card_prompt_path, encoding="utf-8") as f:
            card_tmpl = f.read()
        actions_json = json.dumps(actions, ensure_ascii=False, indent=2)
        card_prompt = (
            card_tmpl.replace("{agent_name}", agent_name)
            .replace("{actions_json}", actions_json)
        )
        for model in _GEMINI_MODELS:
            try:
                resp = await _gemini.aio.models.generate_content(
                    model=model,
                    contents=card_prompt,
                    config=_gtypes.GenerateContentConfig(
                        response_mime_type="application/json",
                        response_json_schema=_CardCopy.model_json_schema(),
                        max_output_tokens=300,
                    ),
                )
                try:
                    return _CardCopy.model_validate_json(resp.text).model_dump()
                except Exception:
                    return {}
            except Exception as e:
                if model == _GEMINI_MODELS[-1]:
                    log.error(f"DILLS card copy models failed ({type(e).__name__}): {e}")
                    return {}
                next_model = _GEMINI_MODELS[_GEMINI_MODELS.index(model) + 1]
                log.warning(f"DILLS card copy {model} failed, retrying with {next_model}")
        return {}

    async def _call_error_badge(actions: list[dict]) -> dict:
        error_prompt_path = os.path.join(_PROMPTS_DIR, "v2d_error_badge.txt")
        with open(error_prompt_path, encoding="utf-8") as f:
            error_tmpl = f.read()
        actions_json = json.dumps(actions, ensure_ascii=False, indent=2)
        error_prompt = (
            error_tmpl.replace("{agent_name}", agent_name)
            .replace("{actions_json}", actions_json)
            .replace("{log_text}", log_text)
        )
        for model in _GEMINI_MODELS:
            try:
                resp = await _gemini.aio.models.generate_content(
                    model=model,
                    contents=error_prompt,
                    config=_gtypes.GenerateContentConfig(
                        response_mime_type="application/json",
                        response_json_schema=_ErrorBadge.model_json_schema(),
                        max_output_tokens=200,
                    ),
                )
                try:
                    return _ErrorBadge.model_validate_json(resp.text).model_dump()
                except Exception:
                    return {}
            except Exception as e:
                if model == _GEMINI_MODELS[-1]:
                    log.error(f"DILLS error badge models failed ({type(e).__name__}): {e}")
                    return {}
                next_model = _GEMINI_MODELS[_GEMINI_MODELS.index(model) + 1]
                log.warning(f"DILLS error badge {model} failed, retrying with {next_model}")
        return {}

    log.info(f"DILLS TRANSLATE start  agent={agent_name!r} purpose={purpose!r} ops={len(operations)}")
    _t0 = time.monotonic()
    result = await _call_analysis()
    log.info(f"DILLS TRANSLATE done   agent={agent_name!r} purpose={purpose!r} ({time.monotonic() - _t0:.1f}s)")

    if not result:
        result = {
            "status": "success",
            "actions":  [],
        }

    actions = result.get("actions", [])
    card_copy = await _call_card_copy(actions) if actions else {}
    error_badge = await _call_error_badge(actions)
    fallback_title = (
        actions[0].get("description", "").strip() if actions else ""
    )
    if fallback_title:
        fallback_title = fallback_title.rstrip(".")
        if len(fallback_title) > 72:
            fallback_title = fallback_title[:72].rsplit(" ", 1)[0].rstrip(",.") + "..."
    fallback_summary = (
        actions[0].get("result_summary", "").strip() if actions else ""
    ) or f"The {agent_name} agent completed its assigned work and produced the expected outputs."

    return {
        "activity": {
            "label": card_copy.get("title") or fallback_title or agent_name,
            "description": card_copy.get("summary") or fallback_summary,
            "status": result.get("status", "success"),
            "warnings": [],
            "error_summary": error_badge.get("summary", "").strip() if error_badge.get("show_badge") else "",
        },
        "actions":    actions,
        "operations": operations,
    }


# ---------------------------------------------------------------------------
# Per-step send helper
# ---------------------------------------------------------------------------

async def translate_dills_and_send(
    seg:       list,
    step_name: str,
    agent_name: str,
    order:     int,
    session_id: str,
    send_fn:   Callable[[dict], Awaitable[bool]],
    msg_id:    str,
) -> None:
    """
    Phase 1: send v2d_step instantly (loading=True, operations populated).
    Phase 2: await Gemini → send v2d_step_update (loading=False, all three layers).
    """
    purpose = step_name

    # Instant operations extraction for Phase 1
    operations = extract_operations_instant(seg)

    # Phase 1: send immediately
    await send_fn({
        "type":       "v2d_step",
        "step_name":  step_name,
        "agent_name": agent_name,
        "purpose":    purpose,
        "order":      order,
        "operations": operations,
        "loading":    True,
        "msg_id":     msg_id,
    })

    # Phase 2: Gemini summarization
    try:
        summary = await summarize_dills_agent_run(seg, agent_name, purpose)
        await send_fn({
            "type":       "v2d_step_update",
            "order":      order,
            "agent_name": agent_name,
            "purpose":    purpose,
            "activity":   summary["activity"],
            "actions":    summary["actions"],
            "operations": summary["operations"],
            "loading":    False,
            "msg_id":     msg_id,
        })
    except Exception as e:
        log.exception(f"DILLS translate_dills_and_send error  agent={agent_name!r} purpose={purpose!r}: {e}")
        # Fallback: exit loading state without crashing the card
        await send_fn({
            "type":       "v2d_step_update",
            "order":      order,
            "agent_name": agent_name,
            "purpose":    purpose,
            "activity":   {"label": agent_name, "description": f"Failed while handling {purpose.lower()}.", "status": "error", "warnings": [str(e)]},
            "actions":    [],
            "operations": operations,
            "loading":    False,
            "msg_id":     msg_id,
        })


# ---------------------------------------------------------------------------
# Utilities
# ---------------------------------------------------------------------------

def _safe_session_id(raw: str | None) -> str:
    if raw:
        return raw
    return f"v2d_{int(time.time() * 1000)}"


def _normalize_step_name(step_name: str) -> str:
    name = (step_name or "").strip()
    name = re.sub(r"^stage\s+\d+\s*:\s*", "", name, flags=re.IGNORECASE)
    return name.strip() or step_name


def _list_installed_skills(skills_root: str) -> list[str]:
    skills: list[str] = []
    try:
        for name in sorted(os.listdir(skills_root)):
            skill_md = os.path.join(skills_root, name, "SKILL.md")
            if os.path.isfile(skill_md):
                skills.append(name)
    except Exception:
        return []
    return skills


# ---------------------------------------------------------------------------
# Main pipeline entry point
# ---------------------------------------------------------------------------

async def run_dills_pipeline(
    user_msg:     str,
    dataset_info: dict,
    session_id:   str | None,
    send_fn:      Callable[[dict], Awaitable[bool]],
    user_id:      str | None = None,
) -> None:
    """
    DiLLS V2 single-agent pipeline.
    Mirrors V3 exactly — same agent, same [STEP_COMPLETE] trigger.
    Gemini post-processes each step into the DiLLS three-layer model.
    """
    from claude_agent_sdk import (
        query, ClaudeAgentOptions,
        AssistantMessage, ToolUseBlock,
        UserMessage, ToolResultBlock, SystemMessage, ResultMessage,
    )
    from claude_agent_sdk._errors import CLINotFoundError, ProcessError

    selected_dataset  = dataset_info.get("name", "")
    primary_csv_abs   = dataset_info.get("csv_path", "(no data file found)")
    backend_preflight = dataset_info.get("preflight", "No backend preflight summary available.")

    session_id = _safe_session_id(session_id)
    msg_id     = str(int(time.time() * 1000))
    t_start    = time.monotonic()

    log.info(f"DILLS V2 start  session={session_id}  query={user_msg[:80]!r}")

    skills_root = os.path.join(_CLAUDE_WORKING, ".claude", "skills")
    installed_skills = _list_installed_skills(skills_root)
    log.info(
        f"DILLS skills root={skills_root} count={len(installed_skills)} "
        f"names={', '.join(installed_skills[:8])}{'…' if len(installed_skills) > 8 else ''}"
    )

    stderr_buffer: list[str] = []
    ignored_stderr_patterns = (
        "Fast mode unavailable",
    )
    saw_result_message = False

    def _stderr_tail_summary() -> str:
        if not stderr_buffer:
            return ""
        tail = []
        for line in stderr_buffer[-5:]:
            clean = line.strip()
            if clean:
                tail.append(clean)
        return "\n".join(tail)

    def _stderr_logger(line: str) -> None:
        line = (line or "").strip()
        if line and not any(pattern in line for pattern in ignored_stderr_patterns):
            log.warning(f"DILLS STDERR  {line}")
            stderr_buffer.append(line)
            if len(stderr_buffer) > 50:
                stderr_buffer.pop(0)

    # ── Build system prompt (same as V3) ──────────────────────────────────
    system_prompt = (
        "You are an analytical multi-agent system orchestrator. Always output your detailed "
        "thinking process (Chain of Thought), the tools you are considering, your step-by-step "
        "execution plan, and any related files you are referencing BEFORE giving the final answer. "
        "Never use the Read tool on large dataset files such as full CSV, JSONL, README, or logs when they may exceed tool limits. "
        "For large files, use Bash sampling commands (`head`, `tail`, `sed -n`, `awk`), `rg`, or other bounded reads first. "
        "Only use Read for small files or for explicit partial slices."
    )
    system_prompt += (
        "\nFor V2 dashboard runs, keep using the original skill set.\n"
        "Treat each skill invocation as the active agent for the UI.\n"
        "Do not rename skills into invented agent labels.\n"
    )
    if selected_dataset:
        dataset_dir_abs = os.path.abspath(os.path.join(_BACKEND_DIR, "dataset", selected_dataset))
        dataset_dir_rel = f"../dataset/{selected_dataset}"
        system_prompt += (
            f"\nCurrently selected dataset: {selected_dataset}\n"
            f"Dataset directory (relative to cwd=backend/claude_working): {dataset_dir_rel}\n"
            f"Dataset directory (absolute): {dataset_dir_abs}\n"
            f"Primary data file path: {primary_csv_abs}\n"
            "When checking files, use Bash commands (`ls`, `realpath`) for parent-directory paths "
            "instead of relying on Glob with ../ paths.\n"
            "Do not call Read on full dataset files or large README files. Prefer `head -n 5`, `sed -n '1,80p'`, "
            "`python/pandas nrows`, or grep-like sampling when inspecting large files.\n"
            "Backend preflight dataset summary is provided below. The backend will also seed "
            "`backend_preflight_dataset_summary.md` and `objective_dataset_report.md` into the session sandbox. "
            "Reuse those files in Stage 1 and avoid rerunning a full profile unless they are missing or invalid.\n"
            f"\n=== BACKEND PREFLIGHT DATASET SUMMARY ===\n{backend_preflight}\n=== END BACKEND PREFLIGHT DATASET SUMMARY ===\n"
        )

    options = ClaudeAgentOptions(
        model=os.environ.get("CLAUDE_MODEL", "claude-opus-4-6"),
        system_prompt=system_prompt,
        allowed_tools=["Read", "Write", "Edit", "Bash", "Glob", "Grep", "Skill"],
        permission_mode="acceptEdits",
        cwd=_CLAUDE_WORKING,
        setting_sources=["user", "project"],
        thinking={"type": "adaptive"},
        stderr=_stderr_logger,
        extra_args={"debug-to-stderr": None} if os.environ.get("CLAUDE_DEBUG") else {},
    )

    # ── Send start ────────────────────────────────────────────────────────
    if not await send_fn({"type": "v2d_start", "msg_id": msg_id}):
        return
    await send_fn({"type": "v2_progress", "message": "Starting DiLLS pipeline…"})

    step_order = [0]
    pending_tasks: list = []
    backend_stage1_seeded = False
    active_skill_name: str | None = None
    active_skill_args: str = ""
    active_skill_step_name: str | None = None
    active_skill_segment: list = []
    used_tools: list[str] = []
    used_skills: list[str] = []
    result_preview = ""

    async def _flush_active_skill(*, force_reason: str | None = None) -> None:
        nonlocal active_skill_name, active_skill_args, active_skill_step_name, active_skill_segment
        if not active_skill_name or not active_skill_segment:
            active_skill_name = None
            active_skill_args = ""
            active_skill_step_name = None
            active_skill_segment = []
            return

        step_order[0] += 1
        elapsed = time.monotonic() - t_start
        purpose = (
            (active_skill_step_name or "").strip()
            or (force_reason or "").strip()
            or active_skill_args.strip()
            or active_skill_name
        )
        agent_name = active_skill_name
        log.info(f"DILLS AGENT ✓ #{step_order[0]} agent={agent_name!r} purpose={purpose!r} ({elapsed:.1f}s)")
        await send_fn({"type": "v2_progress", "message": f"Summarizing agent {agent_name}: {purpose}..."})
        task = asyncio.create_task(
            translate_dills_and_send(
                list(active_skill_segment), purpose, agent_name, step_order[0],
                session_id, send_fn, msg_id,
            )
        )
        pending_tasks.append(task)
        await asyncio.sleep(0)
        active_skill_name = None
        active_skill_args = ""
        active_skill_step_name = None
        active_skill_segment = []

    _agent_gen = query(prompt=user_msg, options=options)
    try:
        async for sdk_msg in _agent_gen:
            if isinstance(sdk_msg, SystemMessage):
                if (
                    sdk_msg.subtype == "init"
                    and isinstance(sdk_msg.data, dict)
                    and "session_id" in sdk_msg.data
                ):
                    session_id = sdk_msg.data["session_id"]
                    log.info(f"DILLS session={session_id[:8]}…")
                    await send_fn({
                        "type": "v2_session",
                        "msg_id": msg_id,
                        "session_id": session_id,
                        "user_id": user_id,
                    })
                    if not backend_stage1_seeded:
                        try:
                            _seed_stage1_artifacts(
                                session_id,
                                user_msg,
                                selected_dataset,
                                primary_csv_abs,
                                backend_preflight,
                                user_id,
                            )
                            backend_stage1_seeded = True
                            log.info(f"DILLS seeded Stage 1 artifacts session={session_id[:8]}…")
                        except Exception as e:
                            log.warning(f"DILLS failed to seed Stage 1 artifacts: {e}")

            elif isinstance(sdk_msg, AssistantMessage):
                for b in sdk_msg.content:
                    if isinstance(b, ToolUseBlock):
                        inp = b.input or {}
                        used_tools.append(b.name)
                        if b.name == "Bash":
                            brief = inp.get("command", "")[:80].replace("\n", " ")
                        elif b.name in ("Read", "Write", "Edit"):
                            brief = inp.get("file_path", inp.get("path", ""))
                        elif b.name == "Skill":
                            brief = str(inp.get("skill", inp.get("name", "")))[:80]
                        else:
                            brief = str(inp)[:60]
                        log.info(f"DILLS TOOL  {b.name:<12} {brief}")
                        await send_fn({"type": "v2_progress", "message": f"Using {b.name}..."})
                        if b.name == "Skill":
                            skill_name = _skill_agent_name(inp.get("skill", inp.get("name", "")))
                            skill_args = str(inp.get("args", "")).strip()
                            if skill_name:
                                used_skills.append(skill_name)
                            if skill_name and skill_name != "step-complete":
                                previous_skill_name = active_skill_name
                                if active_skill_name:
                                    await _flush_active_skill()
                                if previous_skill_name and previous_skill_name != skill_name:
                                    await _emit_v2_agent_event(send_fn, msg_id, {
                                        "event": "agent_handoff",
                                        "agent": previous_skill_name,
                                        "target": skill_name,
                                        "step": skill_args or skill_name,
                                        "message": f"Handoff to {skill_name}",
                                    })
                                active_skill_name = skill_name
                                active_skill_args = skill_args
                                active_skill_step_name = None
                                active_skill_segment = []
                                await _emit_v2_agent_event(send_fn, msg_id, {
                                    "event": "agent_start",
                                    "agent": skill_name,
                                    "step": skill_args or skill_name,
                                    "message": skill_args or f"Running {skill_name}",
                                    "status": "running",
                                })
                    elif hasattr(b, "text"):
                        for payload in _parse_v2_agent_events(getattr(b, "text", "") or ""):
                            await _emit_v2_agent_event(send_fn, msg_id, payload)
                if active_skill_name:
                    active_skill_segment.append(sdk_msg)

            elif isinstance(sdk_msg, UserMessage):
                should_flush_after_message = False
                if isinstance(sdk_msg.content, list):
                    for b in sdk_msg.content:
                        if isinstance(b, ToolResultBlock):
                            content_str = str(b.content or "")
                            if b.is_error:
                                err_summary = _summarize_error_text(content_str)
                                active_agent = active_skill_name or "system"
                                log.warning(f"DILLS TOOL ERROR  agent={active_agent!r} detail={err_summary}")
                                await _emit_v2_agent_event(send_fn, msg_id, {
                                    "event": "agent_error",
                                    "agent": active_agent,
                                    "step": active_skill_step_name or active_skill_args or active_agent,
                                    "message": err_summary,
                                    "status": "error",
                                })
                            for payload in _parse_v2_agent_events(content_str):
                                await _emit_v2_agent_event(send_fn, msg_id, payload)
                            match = re.search(r'\[STEP_COMPLETE:\s*(.*?)\]', content_str)
                            if match:
                                step_name = _normalize_step_name(match.group(1).strip())
                                if active_skill_name:
                                    active_skill_step_name = step_name
                                    await _emit_v2_agent_event(send_fn, msg_id, {
                                        "event": "agent_complete",
                                        "agent": active_skill_name,
                                        "step": step_name,
                                        "message": f"Completed {step_name}",
                                        "status": "success",
                                    })
                                    should_flush_after_message = True
                if active_skill_name:
                    active_skill_segment.append(sdk_msg)
                if should_flush_after_message:
                    await _flush_active_skill()

            elif isinstance(sdk_msg, ResultMessage):
                saw_result_message = True
                toks = sdk_msg.usage.get("total_tokens", 0) if sdk_msg.usage else 0
                secs = round(sdk_msg.duration_ms / 1000, 1) if sdk_msg.duration_ms else 0
                log.info(f"DILLS AGENT done  tokens={toks} duration={secs}s")
                result_text = ""
                if hasattr(sdk_msg, "result") and sdk_msg.result is not None:
                    result_text = str(sdk_msg.result)
                elif hasattr(sdk_msg, "content") and sdk_msg.content is not None:
                    result_text = str(sdk_msg.content)
                result_preview = result_text.strip().replace("\n", " ")[:500]
                if result_preview:
                    log.info(f"DILLS RESULT preview={result_preview!r}")
                if active_skill_name:
                    await _emit_v2_agent_event(send_fn, msg_id, {
                        "event": "agent_complete",
                        "agent": active_skill_name,
                        "step": active_skill_step_name or active_skill_args or active_skill_name,
                        "message": f"Run ended while {active_skill_name} was active",
                        "status": "success",
                    })
                    active_skill_segment.append(sdk_msg)
                    await _flush_active_skill(force_reason="Result complete")

    except CLINotFoundError:
        log.error("DILLS Claude Code CLI not found")
        await _emit_v2_agent_event(send_fn, msg_id, {
            "event": "agent_error",
            "agent": active_skill_name or "system",
            "step": active_skill_step_name or active_skill_args or active_skill_name or "pipeline",
            "message": "Claude Code CLI not found.",
            "status": "error",
        })
        await send_fn({"type": "error", "message": "Claude Code CLI not found."})
        return
    except ProcessError as e:
        log.error(f"DILLS ProcessError: {e}")
        stderr_tail = _stderr_tail_summary()
        err_summary = _summarize_error_text(f"{e}\n{stderr_tail}" if stderr_tail else str(e))
        await _emit_v2_agent_event(send_fn, msg_id, {
            "event": "agent_error",
            "agent": active_skill_name or "system",
            "step": active_skill_step_name or active_skill_args or active_skill_name or "pipeline",
            "message": err_summary,
            "status": "error",
        })
        if stderr_tail:
            log.error("DILLS stderr tail:\n" + stderr_tail)
        if saw_result_message:
            log.warning("DILLS ProcessError arrived after ResultMessage; treating as post-run noise and continuing")
        else:
            detail = f"\n{stderr_tail}" if stderr_tail else ""
            await send_fn({"type": "error", "message": f"Agent error: {e}{detail}"})
            return
    except Exception as e:
        if type(e).__name__ != "MessageParseError":
            stderr_tail = _stderr_tail_summary()
            if saw_result_message and "exit code 1" in str(e).lower():
                log.warning(f"DILLS post-result exception ignored: {e}")
                if stderr_tail:
                    log.warning("DILLS stderr tail after ignored exception:\n" + stderr_tail)
            else:
                log.exception(f"DILLS unexpected error: {e}")
                err_summary = _summarize_error_text(f"{e}\n{stderr_tail}" if stderr_tail else str(e))
                await _emit_v2_agent_event(send_fn, msg_id, {
                    "event": "agent_error",
                    "agent": active_skill_name or "system",
                    "step": active_skill_step_name or active_skill_args or active_skill_name or "pipeline",
                    "message": err_summary,
                    "status": "error",
                })
                if stderr_tail:
                    log.error("DILLS stderr tail:\n" + stderr_tail)
                detail = f"\n{stderr_tail}" if stderr_tail else ""
                await send_fn({"type": "error", "message": f"V2 DiLLS failed: {e}{detail}"})
                return
    finally:
        try:
            await _agent_gen.aclose()
        except Exception:
            pass

    # Wait for all pending translations before sending v2d_complete
    if active_skill_name and active_skill_segment:
        await _flush_active_skill(force_reason="Stream ended")

    if pending_tasks:
        await send_fn({"type": "v2_progress", "message": "Waiting for analysis to complete..."})
        log.info(f"DILLS TRANSLATE waiting for {len(pending_tasks)} task(s)…")
        await asyncio.gather(*pending_tasks, return_exceptions=True)

    total = round(time.monotonic() - t_start, 1)
    if step_order[0] == 0:
        tool_summary = ", ".join(used_tools[:12]) if used_tools else "(none)"
        skill_summary = ", ".join(used_skills[:12]) if used_skills else "(none)"
        log.warning(
            "DILLS steps=0 diagnostic  tools=%s  skills=%s  result_preview=%r",
            tool_summary,
            skill_summary,
            result_preview[:300],
        )
    log.info(f"DILLS complete  steps={step_order[0]}  total={total}s")

    await send_fn({
        "type":   "v2d_complete",
        "msg_id": msg_id,
        "stats": {
            "total_s":        total,
            "steps_completed": step_order[0],
        },
    })
