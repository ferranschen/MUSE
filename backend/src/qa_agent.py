"""
Parallel QA agent: answers user questions about pipeline steps without touching the main pipeline.
Uses Gemini for fast, read-only answers based on sandbox reports.
"""
import os
import json
import logging
from typing import Callable, Awaitable

log = logging.getLogger("agent")
_BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
_SANDBOX_DIR = os.path.join(_BACKEND_DIR, "claude_working", "sandbox")


def _session_dir(user_id: str | None, session_id: str) -> str:
    """Return sandbox path: sandbox/{user_id}/{session_id}/"""
    import re
    if not user_id or not str(user_id).strip():
        return os.path.join(_SANDBOX_DIR, session_id)
    uid = re.sub(r"[^\w\-]", "", str(user_id).strip())[:64] or "default"
    return os.path.join(_SANDBOX_DIR, uid, session_id)


def _gather_sandbox_context(session_id: str, user_id: str | None = None) -> str:
    """Read all report files from session sandbox for QA context."""
    if not session_id:
        return "No session context available."
    session_dir = _session_dir(user_id, session_id)
    if not os.path.isdir(session_dir):
        return f"Session sandbox not found: {session_id}"
    reports = [
        "progress_check.json",
        "progress_check_report.md",
        "objective_dataset_report.md",
        "data_issue_report.md",
        "data_cleaning_report.md",
        "eda_report.md",
        "feature_engineering_report.md",
        "baseline_model_report.md",
        "final_report.md",
        "backend_preflight_dataset_summary.md",
        "shared_qa.md",
    ]
    chunks = []
    for name in reports:
        path = os.path.join(session_dir, name)
        if not os.path.isfile(path):
            continue
        try:
            with open(path, "r", encoding="utf-8") as f:
                text = f.read(3000).strip()
            if text:
                chunks.append(f"--- {name} ---\n{text}")
        except Exception as e:
            chunks.append(f"--- {name} (read error: {e}) ---")
    if not chunks:
        return "No report files found in sandbox yet."
    return "\n\n".join(chunks)


async def run_qa_agent(
    user_msg: str,
    session_id: str,
    send_json: Callable[[dict, str], Awaitable[bool]],
    user_id: str | None = None,
    response_type: str = "qa_response",
) -> None:
    """
    Answer user question using sandbox reports. Sends response via send_json.
    Does not touch the main pipeline.
    """
    context = _gather_sandbox_context(session_id, user_id)
    prompt = f"""You are Muse, a QA assistant for a data science pipeline. The user asked a question about what the pipeline did or why something happened.

Answer concisely based ONLY on the pipeline reports below. Do not invent information. If the answer is not in the reports, say so.

Priority rules:
- Prefer progress artifacts (`progress_check.json`, `progress_check_report.md`) when answering what has been completed, what is in progress, or what happens next.
- Prefer stage reports (`objective_dataset_report.md`, `data_issue_report.md`, etc.) over backend preflight when they conflict.
- Use `backend_preflight_dataset_summary.md` only as fallback context, not as the main source for progress answers.
- If only Stage 1 artifacts exist, say that Objective & Dataset Understanding is complete and later stages are not yet complete.
- When possible, answer in terms of completed stage, current stage, and next pending stage.
- Only mention detailed dataset profiling or preflight statistics if the user explicitly asks for those details.

User question: {user_msg}

Pipeline reports (from sandbox):
{context}

Provide a direct, helpful answer in 2-5 sentences."""

    try:
        from google import genai
        from google.genai import types

        client = genai.Client(api_key=os.environ.get("GEMINI_API_KEY"))
        models = ["gemini-3.1-flash-lite-preview"]
        answer = ""
        for model in models:
            try:
                resp = await client.aio.models.generate_content(
                    model=model,
                    contents=prompt,
                    config=types.GenerateContentConfig(max_output_tokens=1024),
                )
                answer = (resp.text or "").strip()
                break
            except Exception as e:
                log.warning(f"QA agent {model} failed: {e}")
                continue
        if not answer:
            answer = "I couldn't generate an answer from the available reports. The pipeline may still be running."
        await send_json({"type": response_type, "content": answer}, response_type)
    except Exception as e:
        log.exception(f"QA agent error: {e}")
        await send_json(
            {"type": response_type, "content": f"Sorry, I encountered an error answering: {e}"},
            f"{response_type}_error",
        )
