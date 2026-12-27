from __future__ import annotations

import logging
import os
import re
from typing import Any, Awaitable, Callable

from src.qa_agent import _gather_sandbox_context, _session_dir
from src.session_dialog import load_recent_session_dialog, session_dialog_path, append_session_dialog_entry

log = logging.getLogger("agent")

_STAGE_CATALOG = """1. Objective & Dataset Understanding
2. Detect Data Issues
3. Data Cleaning
4. Exploratory Data Analysis
5. Feature Engineering
6. Baseline Modeling
7. Final Report"""

_STEP_FILE_HINTS = {
    "Objective & Dataset Understanding": ["objective_dataset_report.md", "backend_preflight_dataset_summary.md"],
    "Detect Data Issues": ["stage2_detect_issues.py", "data_issue_report.md", "progress_check.json", "progress_check_report.md"],
    "Data Cleaning": ["stage3_clean_data.py", "data_cleaning_report.md", "progress_check.json", "progress_check_report.md"],
    "Exploratory Data Analysis": ["stage4_eda.py", "eda_report.md", "progress_check.json", "progress_check_report.md"],
    "Feature Engineering": ["stage5_feature_engineering.py", "feature_engineering_report.md", "progress_check.json", "progress_check_report.md"],
    "Baseline Modeling": ["stage6_baseline_modeling.py", "baseline_model_report.md", "progress_check.json", "progress_check_report.md"],
    "Final Report": ["final_report.md", "progress_check.json", "progress_check_report.md"],
}


def _session_file_names(session_id: str, user_id: str | None = None) -> list[str]:
    if not session_id:
        return []
    session_dir = _session_dir(user_id, session_id)
    if not os.path.isdir(session_dir):
        return []

    names: list[str] = []
    for root, _, filenames in os.walk(session_dir):
        for name in filenames:
            rel = os.path.relpath(os.path.join(root, name), session_dir)
            names.append(rel)
    return sorted(names)


def _list_session_files(session_id: str, user_id: str | None = None) -> str:
    names = _session_file_names(session_id, user_id)
    if not session_id:
        return "No session files available."
    if not names:
        session_dir = _session_dir(user_id, session_id)
        if not os.path.isdir(session_dir):
            return f"Session sandbox not found: {session_id}"
    return "\n".join(f"- {name}" for name in names[:50]) or "No files found in session sandbox."


def _is_progress_question(user_msg: str) -> bool:
    t = (user_msg or "").strip().lower()
    if not t:
        return False
    patterns = (
        "what has been completed",
        "what has completed",
        "what step",
        "where are we",
        "status",
        "progress",
        "what is done",
        "what's done",
        "what is completed",
        "what's completed",
        "what happens next",
        "what is next",
        "what's next",
        "current stage",
    )
    return any(p in t for p in patterns)


def _extract_relevant_files(answer: str) -> tuple[str, list[str]]:
    if not answer:
        return "", []

    def _normalize_file_ref(value: str) -> str:
        raw = value.strip().strip("`\"'").replace("\\", "/")
        if not raw:
            return ""
        version_prefixed = re.match(r"^v\d+(?:\.\d+)?\s+(.+\.[A-Za-z0-9]+)$", raw, re.IGNORECASE)
        if version_prefixed:
            return version_prefixed.group(1).strip()
        trailing_file = re.search(r"([A-Za-z0-9_./ -]+\.[A-Za-z0-9]+)$", raw)
        if trailing_file:
            return trailing_file.group(1).strip()
        return raw

    lines = answer.splitlines()
    content_lines: list[str] = []
    relevant_files: list[str] = []
    for line in lines:
        if line.strip().lower().startswith("relevant files:"):
            files_part = line.split(":", 1)[1] if ":" in line else ""
            relevant_files.extend(
                normalized
                for file in files_part.split(",")
                for normalized in [_normalize_file_ref(file)]
                if normalized
            )
        else:
            content_lines.append(line)
    seen: set[str] = set()
    deduped: list[str] = []
    for file in relevant_files:
        if file not in seen:
            seen.add(file)
            deduped.append(file)
    content = "\n".join(content_lines).strip()
    return content, deduped

def _relevant_file_candidates(
    session_id: str,
    *,
    user_id: str | None,
    muse_mode: str,
    step_name: str | None,
) -> list[str]:
    available = _session_file_names(session_id, user_id)
    available_set = set(available)
    candidates: list[str] = []

    if step_name:
        for hinted in _STEP_FILE_HINTS.get(step_name, []):
            if hinted in available_set:
                candidates.append(hinted)

    if muse_mode == "verify":
        for name in available:
            if name.startswith("muse_verify_"):
                candidates.append(name)

    fallback = [
        "progress_check.json",
        "progress_check_report.md",
        "objective_dataset_report.md",
        "backend_preflight_dataset_summary.md",
    ]
    for name in fallback:
        if name in available_set:
            candidates.append(name)

    # Preserve order, drop duplicates.
    seen: set[str] = set()
    ordered: list[str] = []
    for name in candidates:
        if name not in seen:
            seen.add(name)
            ordered.append(name)
    return ordered[:8]


async def run_muse_agent(
    user_msg: str,
    session_id: str,
    send_json: Callable[[dict, str], Awaitable[bool]],
    *,
    user_id: str | None,
    muse_mode: str,
    step_name: str | None,
    warnings: list[str] | None,
    query_fn: Any,
    options_cls: type,
    assistant_message_cls: type,
    text_block_cls: type,
    cli_not_found_cls: type,
    process_error_cls: type,
    cwd: str,
    model: str,
    response_type: str = "muse_response",
) -> None:
    """
    Run a dedicated read-only Claude worker for session QA.
    This worker answers questions from the current session context without
    taking over pipeline execution or modifying files.
    """
    context = _gather_sandbox_context(session_id, user_id)
    session_dir = _session_dir(user_id, session_id)
    session_files = _list_session_files(session_id, user_id)
    dialog_path = session_dialog_path(session_id, user_id)
    recent_dialog = load_recent_session_dialog(session_id, user_id=user_id)
    relevant_files = _relevant_file_candidates(
        session_id,
        user_id=user_id,
        muse_mode=muse_mode,
        step_name=step_name,
    )
    relevant_files_text = (
        "\n".join(f"- {name}" for name in relevant_files)
        if relevant_files
        else "- No obvious relevant files identified yet."
    )
    progress_question = _is_progress_question(user_msg)
    warning_list = warnings or []
    response_rule = (
        "- Because this is a progress/status question, answer in exactly 3 short lines using this format:\n"
        "Completed: <exact completed stages or 'none yet'>\n"
        "Current: <exact current stage or 'not yet clear'>\n"
        "Next: <exact next stage or 'not yet clear'>"
        if progress_question
        else "- Answer in 2-5 sentences."
    )

    system_prompt = f"""You are Muse, a read-only QA assistant for a data science pipeline application.

A separate execution agent runs the pipeline and writes artifacts into a session workspace. Your role is different: answer the user's questions about the current pipeline session without modifying files or rerunning work.

Session workspace:
- Session ID: {session_id}
- Session sandbox path: {session_dir}
- Internal user-agent dialog path: {dialog_path}

The only valid pipeline stage names are:
{_STAGE_CATALOG}

Behavior rules:
- Answer based only on the current session context and any read-only inspection you perform.
- Be concise, direct, and helpful.
- Prefer progress/status answers in terms of completed stage, current stage if inferable, and next pending stage.
- Prefer progress artifacts and stage reports over backend preflight/setup summaries when they conflict.
- Never invent stage names, stage numbers, or unofficial sub-stages such as "Stage 0", "quick profile", or renamed pipeline phases.
- If stage numbering is needed, use only the exact numbering from the stage catalog above.
- Do not invent facts.
- Do not modify files.
- Do not rerun scripts or take over execution from the pipeline worker.
- Keep file reads bounded and focused on the session workspace.
- Prefer existing progress/session artifacts over exploratory tool use.

Available session files:
{session_files}

Candidate relevant files:
{relevant_files_text}
"""

    mode_instructions = "- Default QA mode: answer the user's question from the available session context."
    allowed_tools = ["Read", "Glob", "Grep"]
    if muse_mode == "warning_explain":
        mode_instructions = (
            "- Warning explanation mode: explain the warning using the exact warning text and the corresponding step context.\n"
            "- Answer naturally in 2-5 sentences.\n"
            "- End with exactly one final line in this form:\n"
            "Relevant files: <comma-separated real file names from the candidate relevant files list or other actually inspected session files>"
        )
    elif muse_mode == "verify":
        mode_instructions = (
            "- Verification mode: you may inspect session files and, if useful, create read-only verification artifacts in the session sandbox.\n"
            "- If you write files, only create files named `muse_verify_<topic>.py`, `muse_verify_<topic>.md`, or `muse_verify_<topic>.json` inside the current session sandbox.\n"
            "- Never modify official pipeline outputs or reports.\n"
            "- If you create verification scripts, briefly explain what each one checks and why before summarizing results.\n"
            "- Summarize the verification result naturally in 2-5 sentences, including whether the check passed, failed, or remains inconclusive.\n"
            "- End with a line in this exact form:\n"
            "Relevant files: <comma-separated real file names from the candidate relevant files list or other actually inspected session files>"
        )
        allowed_tools = ["Read", "Write", "Bash", "Glob", "Grep"]

    warning_context = ""
    if step_name or warning_list:
        warning_context = (
            "\nFocused warning context:\n"
            f"- Step: {step_name or 'unknown'}\n"
            f"- Warnings: {'; '.join(warning_list) if warning_list else 'none provided'}\n"
        )

    prompt = f"""User question:
{user_msg}

Session context:
{context}
{warning_context}

Recent internal user-agent dialog:
{recent_dialog}

Response rules:
- Use only the exact stage names from the stage catalog above.
- If the session context is incomplete, say what is missing instead of guessing.
- If progress artifacts conflict with older summaries, trust the progress artifacts.
- When you mention files, only mention real session file names.
{response_rule}
{mode_instructions}"""

    options = options_cls(
        model=model,
        system_prompt=system_prompt,
        allowed_tools=allowed_tools,
        permission_mode="acceptEdits",
        cwd=cwd,
        setting_sources=["user", "project"],
        thinking={"type": "adaptive"},
        extra_args={"debug-to-stderr": None} if os.environ.get("CLAUDE_DEBUG") else {},
    )

    answer_parts: list[str] = []
    agent_gen = query_fn(prompt=prompt, options=options)
    try:
        async for sdk_msg in agent_gen:
            if isinstance(sdk_msg, assistant_message_cls):
                for block in getattr(sdk_msg, "content", []) or []:
                    if isinstance(block, text_block_cls):
                        text = (getattr(block, "text", "") or "").strip()
                        if text:
                            answer_parts.append(text)
        answer = "\n".join(part for part in answer_parts if part).strip()
        if not answer:
            answer = "Muse could not find enough session context to answer yet."
        content, relevant_files_payload = _extract_relevant_files(answer)
        if not content:
            content = answer
        append_session_dialog_entry(
            session_id,
            role="assistant",
            actor="muse",
            content=content,
            user_id=user_id,
            metadata={"muse_mode": muse_mode, "relevant_files": relevant_files_payload},
        )
        await send_json(
            {"type": response_type, "content": content, "relevant_files": relevant_files_payload},
            response_type,
        )
    except cli_not_found_cls:
        await send_json(
            {"type": response_type, "content": "Muse could not start because the Claude Code CLI is unavailable."},
            f"{response_type}_cli_missing",
        )
    except process_error_cls as e:
        log.error(f"MUSE ProcessError: {e}")
        await send_json(
            {"type": response_type, "content": f"Muse encountered an execution error while answering: {e}"},
            f"{response_type}_process_error",
        )
    except Exception as e:
        log.exception(f"MUSE unexpected error: {e}")
        await send_json(
            {"type": response_type, "content": f"Muse encountered an unexpected error while answering: {e}"},
            f"{response_type}_unexpected_error",
        )
    finally:
        try:
            await agent_gen.aclose()
        except Exception:
            pass
