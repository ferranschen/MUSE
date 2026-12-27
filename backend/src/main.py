"""
FastAPI backend with LangChain and LangGraph integration
"""
import asyncio
from fastapi import FastAPI, WebSocket, WebSocketDisconnect, HTTPException
from fastapi.responses import FileResponse
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from typing import Optional, List, Any, Literal
import uvicorn
import json
import re
import markdown as md_lib
import os
import glob
import shutil
import logging
import logging.handlers
import time
import sys
from datetime import datetime
from dotenv import load_dotenv

_BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
_PROJECT_DIR = os.path.abspath(os.path.join(_BACKEND_DIR, ".."))
load_dotenv(os.path.join(_BACKEND_DIR, ".env.dev"))
load_dotenv(os.path.join(_PROJECT_DIR, ".env.dev"))

from src.muse_agent import run_muse_agent
from src.pipelines.common import PipelineState, cancel_muse_task, cancel_pipeline_task
from src.pipelines.v1_pipeline import run_v1_pipeline
from src.pipelines.v3_pipeline import handle_v3_request
from src.session_dialog import append_session_dialog_entry
from src.step_translation import summarize_segment, summarize_trace, summarize_v3_step
from src.ws_message_helpers import (
    extract_l1_instant,
    extract_l5_instant,
    format_system,
    format_thinking,
    format_tool,
    format_tool_result,
    normalize_step_name,
    should_emit_final_output,
)
from src.ws_runtime import WebSocketJsonSender, friendly_agent_error, safe_query

# ── Logging setup ──────────────────────────────────────────────────────────────
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s │ %(levelname)-7s │ %(message)s",
    datefmt="%H:%M:%S",
)
log = logging.getLogger("agent")
# Silence noisy uvicorn access logs for WebSocket frames
logging.getLogger("uvicorn.access").setLevel(logging.WARNING)
# File handler: all logs also written to backend/logs/backend.log
_LOG_DIR = os.path.join(_BACKEND_DIR, "logs")
os.makedirs(_LOG_DIR, exist_ok=True)
_file_handler = logging.handlers.RotatingFileHandler(
    os.path.join(_LOG_DIR, "backend.log"), maxBytes=10_000_000, backupCount=3, encoding="utf-8"
)
_file_handler.setFormatter(logging.Formatter("%(asctime)s │ %(levelname)-7s │ %(message)s", "%H:%M:%S"))
logging.getLogger().addHandler(_file_handler)
# ───────────────────────────────────────────────────────────────────────────────

app = FastAPI(
    title="Multi-Agent Data Backend",
    description="Backend API with LangChain and LangGraph",
    version="0.1.0"
)


@app.on_event("startup")
async def _install_asyncio_exception_filter() -> None:
    loop = asyncio.get_running_loop()
    previous_handler = loop.get_exception_handler()

    def _handler(loop: asyncio.AbstractEventLoop, context: dict[str, Any]) -> None:
        exc = context.get("exception")
        msg = str(exc or context.get("message", "") or "")
        if isinstance(exc, RuntimeError) and "attempted to exit cancel scope in a different task" in msg.lower():
            log.warning(f"IGNORED SDK cleanup warning: {msg}")
            return
        if previous_handler:
            previous_handler(loop, context)
        else:
            loop.default_exception_handler(context)

    loop.set_exception_handler(_handler)

# CORS middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Serve sandbox images: http://localhost:8000/sandbox/{user_id}/{session_id}/{file.png}
_SANDBOX_DIR = os.path.join(_BACKEND_DIR, "claude_working", "sandbox")
os.makedirs(_SANDBOX_DIR, exist_ok=True)
app.mount("/sandbox", StaticFiles(directory=_SANDBOX_DIR), name="sandbox")

_PROMPTS_DIR = os.path.join(_BACKEND_DIR, "prompts")


def _load_prompt_template(filename: str) -> str:
    with open(os.path.join(_PROMPTS_DIR, filename), "r", encoding="utf-8") as f:
        return f.read()


def _render_prompt(filename: str, **kwargs: Any) -> str:
    return _load_prompt_template(filename).format(**kwargs)


def _bulletize_lines(text: str, empty_fallback: str) -> str:
    raw = text or empty_fallback
    return "\n".join(
        f"- {line}" if line.strip() else "-"
        for line in raw.splitlines()
    )


def _safe_user_id(raw: Optional[str]) -> str:
    """Sanitize user_id for filesystem (alphanumeric, hyphen, underscore only)."""
    if not raw or not str(raw).strip():
        return "default"
    s = re.sub(r"[^\w\-]", "", str(raw).strip())[:64]
    return s or "default"


_ALLOWED_CLAUDE_MODELS = {
    "claude-opus-4-6",
    "claude-haiku-4-5",
}


def _resolve_claude_model(raw: Optional[str]) -> str:
    model = (raw or "").strip()
    if model in _ALLOWED_CLAUDE_MODELS:
        return model
    return os.environ.get("CLAUDE_MODEL", "claude-opus-4-6")


def _session_dir(user_id: Optional[str], session_id: str) -> str:
    """Return sandbox path: sandbox/{user_id}/{session_id}/ or sandbox/{session_id}/ if no user_id."""
    if not user_id or not str(user_id).strip():
        return os.path.join(_SANDBOX_DIR, session_id)
    uid = _safe_user_id(user_id)
    return os.path.join(_SANDBOX_DIR, uid, session_id)


def _ensure_session_symlink(user_id: Optional[str], session_id: str, session_dir: str) -> None:
    """Create symlink sandbox/{session_id} -> sandbox/{user_id}/{session_id} so agent's CLAUDE_SESSION_ID resolves."""
    if not user_id:
        return
    link_path = os.path.join(_SANDBOX_DIR, session_id)
    if os.path.exists(link_path) and not os.path.islink(link_path):
        return  # already a real dir (legacy)
    try:
        if os.path.islink(link_path):
            os.unlink(link_path)
        os.symlink(os.path.relpath(session_dir, _SANDBOX_DIR), link_path)
    except OSError as e:
        log.warning(f"symlink {session_id} -> {session_dir} failed: {e}")


def _build_backend_dataset_preflight(primary_csv_abs: str) -> str:
    """
    Build a compact backend-side dataset summary before the agent starts.
    This gives Stage 1 enough structure to summarize quickly without redoing
    a full profile unless extra detail is truly needed.
    """
    if not primary_csv_abs or primary_csv_abs == "(no data file found)" or not os.path.exists(primary_csv_abs):
        return "No tabular data file was found for backend preflight."

    try:
        import pandas as pd  # type: ignore

        _, ext = os.path.splitext(primary_csv_abs.lower())
        read_kwargs: dict[str, Any] = {"nrows": 2000}
        if ext == ".csv":
            read_kwargs["sep"] = ","
        else:
            # Let pandas sniff common delimiters for TSV/.data/.txt-like files.
            read_kwargs["sep"] = None
            read_kwargs["engine"] = "python"
            read_kwargs["header"] = None

        df = pd.read_csv(primary_csv_abs, **read_kwargs)
        lines: list[str] = []
        lines.append(f"Primary data file: {primary_csv_abs}")
        lines.append(f"Sampled rows: {len(df)}")
        lines.append(f"Columns ({len(df.columns)}): {', '.join(map(str, df.columns.tolist()))}")

        dtype_lines = [f"- {col}: {dtype}" for col, dtype in df.dtypes.astype(str).items()]
        if dtype_lines:
            lines.append("Dtypes:")
            lines.extend(dtype_lines[:30])

        missing = df.isna().sum()
        missing = missing[missing > 0].sort_values(ascending=False)
        if not missing.empty:
            lines.append("Missing values:")
            lines.extend([f"- {idx}: {int(val)}" for idx, val in missing.head(15).items()])
        else:
            lines.append("Missing values: none detected in sampled rows.")

        numeric_cols = df.select_dtypes(include=["number"]).columns.tolist()
        if numeric_cols:
            lines.append("Numeric summary:")
            desc = df[numeric_cols].describe().round(3).transpose().head(12)
            for col, row in desc.iterrows():
                lines.append(
                    f"- {col}: mean={row.get('mean', 'n/a')}, std={row.get('std', 'n/a')}, "
                    f"min={row.get('min', 'n/a')}, max={row.get('max', 'n/a')}"
                )

        cat_cols = df.select_dtypes(exclude=["number"]).columns.tolist()
        if cat_cols:
            lines.append("Categorical preview:")
            for col in cat_cols[:5]:
                top_vals = df[col].astype(str).value_counts(dropna=False).head(3)
                top_str = ", ".join([f"{idx} ({int(val)})" for idx, val in top_vals.items()])
                lines.append(f"- {col}: {top_str}")

        target_guess = None
        for candidate in ["target", "label", "class", "y", "survived"]:
            match = next((c for c in df.columns if str(c).strip().lower() == candidate), None)
            if match:
                target_guess = match
                break
        if target_guess:
            lines.append(f"Likely target column: {target_guess}")

        return "\n".join(lines)
    except Exception as e:
        return f"Backend preflight failed: {e}"


def _tabular_file_score(path: str) -> tuple[int, int, int, str]:
    name = os.path.basename(path).lower()
    _, ext = os.path.splitext(name)

    ext_score = {
        ".csv": 60,
        ".tsv": 55,
        ".data": 50,
        ".txt": 45,
        ".dat": 40,
    }.get(ext, 0)

    name_score = 0
    preferred_tokens = ("train", "data", "dataset", "raw", "full")
    discouraged_tokens = ("test", "sample", "submission", "readme", "info", "schema", "occupation")
    if any(token in name for token in preferred_tokens):
        name_score += 20
    if any(token in name for token in discouraged_tokens):
        name_score -= 20
    if name == "u.data":
        name_score += 30

    try:
        size_score = os.path.getsize(path)
    except OSError:
        size_score = 0

    return (ext_score + name_score, size_score, -len(name), name)


def _find_primary_tabular_file(dataset_dir_abs: str) -> str:
    if not dataset_dir_abs or not os.path.isdir(dataset_dir_abs):
        return "(no data file found)"

    candidates: list[str] = []
    for root, _, filenames in os.walk(dataset_dir_abs):
        for filename in filenames:
            lower = filename.lower()
            if lower.startswith("."):
                continue
            if os.path.splitext(lower)[1] not in {".csv", ".tsv", ".data", ".txt", ".dat"}:
                continue
            candidates.append(os.path.join(root, filename))

    if not candidates:
        return "(no data file found)"

    candidates.sort(key=_tabular_file_score, reverse=True)
    return candidates[0]


def _build_backend_objective_report(
    user_msg: str,
    selected_dataset: str,
    primary_csv_abs: str,
    backend_preflight: str,
) -> str:
    dataset_label = selected_dataset or "(none selected)"
    csv_label = primary_csv_abs or "(no data file found)"
    return _render_prompt(
        "backend_objective_report.md",
        user_msg=user_msg or "(no objective provided)",
        dataset_label=dataset_label,
        csv_label=csv_label,
        backend_preflight_bullets=_bulletize_lines(
            backend_preflight,
            "No backend preflight summary available.",
        ),
    ).rstrip() + "\n"


def _ensure_runtime_env(session_dir: str) -> None:
    """Pre-bootstrap: create runtime_env.md so agent skips slow conda discovery."""
    runtime_path = os.path.join(session_dir, "runtime_env.md")
    if os.path.exists(runtime_path) and os.path.getsize(runtime_path) > 0:
        return
    try:
        import subprocess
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


def _prepare_session_stage1_artifacts(
    session_id: str,
    user_msg: str,
    selected_dataset: str,
    primary_csv_abs: str,
    backend_preflight: str,
    user_id: Optional[str] = None,
) -> None:
    session_dir = _session_dir(user_id, session_id)
    os.makedirs(session_dir, exist_ok=True)
    _ensure_session_symlink(user_id, session_id, session_dir)
    _ensure_runtime_env(session_dir)

    summary_path = os.path.join(session_dir, "backend_preflight_dataset_summary.md")
    report_path = os.path.join(session_dir, "objective_dataset_report.md")

    summary_md = _render_prompt(
        "backend_preflight_summary.md",
        selected_dataset=selected_dataset or "(none selected)",
        primary_csv_abs=primary_csv_abs or "(no data file found)",
        backend_preflight_bullets=_bulletize_lines(
            backend_preflight,
            "No backend preflight summary available.",
        ),
    ).rstrip() + "\n"
    objective_md = _build_backend_objective_report(user_msg, selected_dataset, primary_csv_abs, backend_preflight)

    if not os.path.exists(summary_path) or os.path.getsize(summary_path) == 0:
        with open(summary_path, "w", encoding="utf-8") as f:
            f.write(summary_md)

    if not os.path.exists(report_path) or os.path.getsize(report_path) == 0:
        with open(report_path, "w", encoding="utf-8") as f:
            f.write(objective_md)


def _load_stage_report_context(session_id: str, step_name: str, user_id: Optional[str] = None) -> str:
    """
    Load report content that should dominate step translation, especially when
    raw tool traces contain a lot of setup noise.
    """
    if not session_id:
        return ""

    session_dir = _session_dir(user_id, session_id)
    report_files: list[str] = []
    step_key = (step_name or "").strip().lower()

    if step_key == "objective & dataset understanding":
        report_files = [
            os.path.join(session_dir, "objective_dataset_report.md"),
            os.path.join(session_dir, "backend_preflight_dataset_summary.md"),
        ]
    elif step_key == "detect data issues":
        report_files = [os.path.join(session_dir, "data_issue_report.md")]
    elif step_key == "data cleaning":
        report_files = [os.path.join(session_dir, "data_cleaning_report.md")]
    elif step_key == "exploratory data analysis":
        report_files = [os.path.join(session_dir, "eda_report.md")]
    elif step_key == "feature engineering":
        report_files = [os.path.join(session_dir, "feature_engineering_report.md")]
    elif step_key == "baseline modeling":
        report_files = [os.path.join(session_dir, "baseline_model_report.md")]
    elif step_key == "final report":
        report_files = [os.path.join(session_dir, "final_report.md")]

    chunks: list[str] = []
    for path in report_files:
        if not os.path.exists(path):
            continue
        try:
            with open(path, "r", encoding="utf-8") as f:
                text = f.read(4000).strip()
            if text:
                chunks.append(f"[REPORT:{os.path.basename(path)}]\n{text}")
        except Exception:
            continue
    return "\n\n".join(chunks)


def _step_analysis_dir(session_id: str, user_id: Optional[str] = None) -> str:
    session_dir = _session_dir(user_id, session_id)
    target = os.path.join(session_dir, "step_analysis")
    os.makedirs(target, exist_ok=True)
    return target


def _step_slug(step_name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "_", (step_name or "").strip().lower())
    slug = slug.strip("_")
    return slug or "step"


def _persist_step_granularity(
    session_id: str,
    *,
    order: int,
    step_name: str,
    granularity_data: dict[str, Any],
    user_id: Optional[str] = None,
) -> None:
    if not session_id:
        return
    target_dir = _step_analysis_dir(session_id, user_id)
    payload = {
        "order": order,
        "step_name": step_name,
        "l1": granularity_data.get("l1_outcome"),
        "l2": granularity_data.get("l2_strategy"),
        "l3": granularity_data.get("l3_tactics"),
        "l4": granularity_data.get("l4_operation"),
        "l5": granularity_data.get("l5_trace"),
    }

    per_step_path = os.path.join(target_dir, f"{order:02d}_{_step_slug(step_name)}.json")
    index_path = os.path.join(target_dir, "steps.json")

    with open(per_step_path, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)
        f.write("\n")

    all_steps: list[dict[str, Any]] = []
    if os.path.exists(index_path):
        try:
            with open(index_path, "r", encoding="utf-8") as f:
                loaded = json.load(f)
            if isinstance(loaded, list):
                all_steps = [item for item in loaded if isinstance(item, dict)]
        except Exception:
            all_steps = []

    replaced = False
    for idx, item in enumerate(all_steps):
        if int(item.get("order", -1)) == order:
            all_steps[idx] = payload
            replaced = True
            break
    if not replaced:
        all_steps.append(payload)

    all_steps.sort(key=lambda item: int(item.get("order", 0)))
    with open(index_path, "w", encoding="utf-8") as f:
        json.dump(all_steps, f, ensure_ascii=False, indent=2)
        f.write("\n")


def _detect_intent(msg: str) -> str:
    """Classify user message: qa (question), pause, rerun, or pipeline (default)."""
    t = (msg or "").strip().lower()
    if not t:
        return "pipeline"
    # Pause/cancel
    if any(x in t for x in ("pause", "stop", "cancel", "halt")):
        return "pause"
    # Rerun/restart
    if any(x in t for x in ("rerun", "restart", "redo", "run again", "start over", "resume", "continue")):
        return "rerun"
    # QA: questions about what was done
    qa_patterns = (
        "what did you", "what have you", "what did we", "explain", "why did",
        "how did", "summarize", "summary", "what happened", "what's the",
        "what is the", "what is this", "show me", "tell me about", "describe", "what does",
        "what do", "can you explain", "could you explain", "help me verify"
    )
    if any(x in t for x in qa_patterns) or t.endswith("?") or t.startswith("?"):
        return "qa"
    return "pipeline"


def _detect_v3_muse_route(msg: str, selected_dataset: str, active_session_id: Optional[str]) -> str:
    """
    V3-only lightweight router for the Muse entrypoint.
    Muse either answers QA directly or hands the task off to the pipeline.
    """
    intent = _detect_intent(msg)
    if intent == "qa" and active_session_id:
        return "qa"
    if selected_dataset:
        return "pipeline"
    if intent in {"pause", "rerun"}:
        return "pipeline"
    if intent == "qa":
        return "qa"
    return "pipeline"


def _detect_v3_muse_mode(msg: str, explicit_mode: Optional[str] = None) -> str:
    if explicit_mode in {"qa", "warning_explain", "verify"}:
        return explicit_mode
    t = (msg or "").strip().lower()
    verify_patterns = (
        "help me verify",
        "verify whether",
        "verify if",
        "check whether",
        "check if",
        "validate whether",
        "validate if",
    )
    if any(p in t for p in verify_patterns):
        return "verify"
    return "qa"


async def _classify_v3_route_with_prompt(
    user_msg: str,
    *,
    query_fn: Any,
    options_cls: type,
) -> str:
    prompt = _render_prompt("v3_route_intent.txt", user_msg=user_msg)
    options = options_cls(
        allowed_tools=[],
        max_turns=1,
        permission_mode="acceptEdits",
    )
    text_output = ""
    async for sdk_msg in query_fn(prompt=prompt, options=options):
        if type(sdk_msg).__name__ == "AssistantMessage":
            for block in getattr(sdk_msg, "content", []) or []:
                if type(block).__name__ == "TextBlock":
                    text_output += getattr(block, "text", "")
    raw = (text_output or "").strip()
    if raw.startswith("```"):
        parts = raw.split("```")
        raw = parts[1] if len(parts) > 1 else raw
        if raw.startswith("json"):
            raw = raw[4:]
    try:
        data = json.loads(raw.strip())
        label = str(data.get("label", "")).strip().lower()
        if label in {"pipeline", "muse_qa", "muse_warning_explain", "muse_verify"}:
            return label
    except Exception:
        pass
    return "muse_qa"


async def _generate_verify_suggestions(
    session_id: str,
    file_path: str,
    selection: str,
    send_json,
    user_id: str | None = None,
) -> None:
    """Generate 3-5 LLM-suggested verification questions for a file selection."""
    from src.qa_agent import _gather_sandbox_context
    _sync_skill_outputs_to_session(session_id, user_id)
    context = _gather_sandbox_context(session_id, user_id)

    # Truncate selection for prompt
    selection_preview = selection[:2000] if len(selection) > 2000 else selection

    prompt = f"""You are Muse, a data science assistant. The user wants to verify a file or section of output from their data pipeline.

File: {file_path}
Selected content:
{selection_preview}

Pipeline context (from sandbox reports):
{context}

Generate exactly 3-5 specific, actionable verification questions the user might want to ask about this file or content. Focus on data quality, correctness, and pipeline integrity.

Respond ONLY with a JSON array of strings, no explanation, no markdown fences. Example:
["Are the values in this column within expected ranges?", "Were any duplicate rows introduced during this step?"]"""

    suggestions: list[str] = []
    try:
        from google import genai
        from google.genai import types

        client = genai.Client(api_key=os.environ.get("GEMINI_API_KEY"))
        models = ["gemini-3.1-flash-lite-preview"]
        for model in models:
            try:
                resp = await client.aio.models.generate_content(
                    model=model,
                    contents=prompt,
                    config=types.GenerateContentConfig(
                        max_output_tokens=512,
                        response_mime_type="application/json",
                    ),
                )
                raw = (resp.text or "").strip()
                parsed = json.loads(raw)
                if isinstance(parsed, list):
                    suggestions = [str(s).strip() for s in parsed if str(s).strip()]
                break
            except Exception as e:
                log.warning(f"verify_suggestions {model} failed: {e}")
                continue
    except Exception as e:
        log.exception(f"verify_suggestions error: {e}")

    await send_json(
        {"type": "verify_suggestions", "suggestions": suggestions, "file_path": file_path, "selection": selection},
        "verify_suggestions",
    )


class UserActionEventIn(BaseModel):
    action: str
    payload: dict[str, Any] = {}
    ts: str
    session_id: Optional[str] = None
    user_id: Optional[str] = None


class PipelineControlIn(BaseModel):
    session_id: str
    action: Literal["pause", "cancel", "resume"]


class SessionFileWriteIn(BaseModel):
    path: str
    content: str
    user_id: Optional[str] = None

def _safe_session_id(raw_session: Optional[str]) -> str:
    raw = (raw_session or "unknown").strip()
    return re.sub(r"[^a-zA-Z0-9._-]", "_", raw) or "unknown"


_TEXT_EDITABLE_EXTENSIONS = {
    ".md", ".markdown", ".py", ".txt", ".json", ".yaml", ".yml",
    ".csv", ".tsv", ".log", ".sql", ".toml", ".js", ".ts", ".tsx",
    ".jsx", ".html", ".css", ".xml", ".sh", ".ipynb",
}
_TEXT_PREVIEW_BYTES = 200_000


def _resolve_session_file_path(session_id: str, rel_path: str, user_id: Optional[str] = None) -> str:
    session_dir = os.path.abspath(_session_dir(user_id, session_id))
    candidate = os.path.abspath(os.path.join(session_dir, rel_path))
    if candidate != session_dir and not candidate.startswith(session_dir + os.sep):
        raise HTTPException(status_code=400, detail="Invalid file path")
    return candidate


def _legacy_session_dir(session_id: str) -> str:
    return os.path.join(_SANDBOX_DIR, _safe_session_id(session_id))


def _sync_legacy_session_outputs_to_session(session_id: str, user_id: Optional[str] = None) -> None:
    safe_session = _safe_session_id(session_id)
    if not user_id:
        return

    session_dir = os.path.abspath(_session_dir(user_id, safe_session))
    legacy_dir = os.path.abspath(_legacy_session_dir(safe_session))
    if legacy_dir == session_dir or not os.path.isdir(legacy_dir):
        return

    os.makedirs(session_dir, exist_ok=True)
    for root, _, filenames in os.walk(legacy_dir):
        for filename in filenames:
            src_path = os.path.join(root, filename)
            rel_path = os.path.relpath(src_path, legacy_dir)
            dst_path = os.path.abspath(os.path.join(session_dir, rel_path))
            if dst_path != session_dir and not dst_path.startswith(session_dir + os.sep):
                continue
            os.makedirs(os.path.dirname(dst_path), exist_ok=True)
            try:
                should_copy = (
                    not os.path.exists(dst_path) or
                    os.path.getmtime(src_path) > os.path.getmtime(dst_path) or
                    os.path.getsize(src_path) != os.path.getsize(dst_path)
                )
                if should_copy:
                    shutil.copy2(src_path, dst_path)
            except Exception as exc:
                log.warning(f"sync legacy session output failed {src_path} -> {dst_path}: {exc}")


def _skill_session_roots(session_id: str) -> list[str]:
    safe_session = _safe_session_id(session_id)
    roots: list[str] = []
    seen_realpaths: set[str] = set()
    skill_globs = [
        os.path.join(_BACKEND_DIR, "claude_working", ".claude", "skills", "*", "sandbox", safe_session),
        os.path.join(_BACKEND_DIR, "claude_working", ".claude", "skills-v2", "*", "sandbox", safe_session),
    ]

    for pattern in skill_globs:
        for skill_session_dir in sorted(glob.glob(pattern)):
            if not os.path.isdir(skill_session_dir):
                continue
            real_path = os.path.realpath(skill_session_dir)
            if real_path in seen_realpaths:
                continue
            roots.append(os.path.abspath(skill_session_dir))
            seen_realpaths.add(real_path)
    return roots


def _sync_skill_outputs_to_session(session_id: str, user_id: Optional[str] = None) -> None:
    safe_session = _safe_session_id(session_id)
    session_dir = os.path.abspath(_session_dir(user_id, safe_session))
    os.makedirs(session_dir, exist_ok=True)
    _sync_legacy_session_outputs_to_session(safe_session, user_id)

    for skill_root in _skill_session_roots(safe_session):
        for root, _, filenames in os.walk(skill_root):
            for filename in filenames:
                src_path = os.path.join(root, filename)
                rel_path = os.path.relpath(src_path, skill_root)
                dst_path = os.path.abspath(os.path.join(session_dir, rel_path))
                if dst_path != session_dir and not dst_path.startswith(session_dir + os.sep):
                    continue
                os.makedirs(os.path.dirname(dst_path), exist_ok=True)
                try:
                    should_copy = (
                        not os.path.exists(dst_path) or
                        os.path.getmtime(src_path) > os.path.getmtime(dst_path) or
                        os.path.getsize(src_path) != os.path.getsize(dst_path)
                    )
                    if should_copy:
                        shutil.copy2(src_path, dst_path)
                except Exception as exc:
                    log.warning(f"sync skill output failed {src_path} -> {dst_path}: {exc}")


def _list_session_file_entries(session_id: str, user_id: Optional[str] = None) -> list[dict[str, Any]]:
    files: list[dict[str, Any]] = []
    safe_session = _safe_session_id(session_id)
    _sync_skill_outputs_to_session(safe_session, user_id)

    root_dir = os.path.abspath(_session_dir(user_id, safe_session))
    if not os.path.isdir(root_dir):
        return []
    for root, _, filenames in os.walk(root_dir):
        for filename in sorted(filenames):
            abs_path = os.path.join(root, filename)
            rel_path = os.path.relpath(abs_path, root_dir).replace(os.sep, "/")
            editable = _is_text_editable_file(abs_path)
            files.append({
                "path": rel_path,
                "name": filename,
                "editable": editable,
                "size": os.path.getsize(abs_path),
            })

    files.sort(key=lambda item: item["path"])
    return files


def _resolve_session_visible_file_path(session_id: str, rel_path: str, user_id: Optional[str] = None) -> str:
    safe_session = _safe_session_id(session_id)
    requested = (rel_path or "").strip().replace("\\", "/").strip("/")
    if not requested:
        raise HTTPException(status_code=400, detail="Missing file path")

    candidates = _list_session_file_entries(safe_session, user_id)
    for item in candidates:
        candidate_path = str(item.get("path", "") or "")
        candidate_name = str(item.get("name", "") or "")
        if requested == candidate_path or requested == candidate_name or candidate_path.endswith(f"/{requested}"):
            abs_path = _resolve_session_file_path(safe_session, candidate_path, user_id)
            if os.path.isfile(abs_path):
                return abs_path
    raise HTTPException(status_code=404, detail="File not found")


def _is_text_editable_file(path: str) -> bool:
    return os.path.splitext(path)[1].lower() in _TEXT_EDITABLE_EXTENSIONS


def _read_text_preview(path: str, max_bytes: int = _TEXT_PREVIEW_BYTES) -> tuple[str, bool, int]:
    file_size = os.path.getsize(path)
    to_read = min(file_size, max_bytes)
    try:
        with open(path, "r", encoding="utf-8") as f:
            content = f.read(to_read)
    except UnicodeDecodeError as exc:
        raise HTTPException(status_code=400, detail="File is not UTF-8 text") from exc
    truncated = file_size > max_bytes
    if truncated:
        content += "\n\n[Preview truncated: open a smaller slice or download the file externally for the full contents.]\n"
    return content, truncated, file_size


def _dataset_dir(dataset_name: str) -> str:
    safe_name = os.path.basename((dataset_name or "").strip())
    return os.path.join(_BACKEND_DIR, "dataset", safe_name)


def _resolve_dataset_file_path(dataset_name: str, rel_path: str) -> str:
    dataset_dir = os.path.abspath(_dataset_dir(dataset_name))
    candidate = os.path.abspath(os.path.join(dataset_dir, rel_path))
    if candidate != dataset_dir and not candidate.startswith(dataset_dir + os.sep):
        raise HTTPException(status_code=400, detail="Invalid dataset file path")
    return candidate

def _session_actions_file(session_id: str, user_id: Optional[str] = None) -> str:
    target_dir = _session_dir(user_id, session_id)
    os.makedirs(target_dir, exist_ok=True)
    return os.path.join(target_dir, "user_actions.jsonl")


def _session_system_log_file(session_id: str, user_id: Optional[str] = None) -> str:
    target_dir = _session_dir(user_id, session_id)
    os.makedirs(target_dir, exist_ok=True)
    _ensure_session_symlink(user_id, session_id, target_dir)
    return os.path.join(target_dir, "system.log")


def _append_session_system_log(session_id: str, user_id: Optional[str], message: str, level: str = "INFO") -> str:
    safe_session = _safe_session_id(session_id)
    if not safe_session or not str(message or "").strip():
        return ""
    out_file = _session_system_log_file(safe_session, user_id)
    ts = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    line = f"{ts} | {level.upper():<7} | {str(message).strip()}\n"
    with open(out_file, "a", encoding="utf-8") as f:
        f.write(line)
    return out_file


def _list_session_dirs(user_id: Optional[str] = None) -> list[dict[str, Any]]:
    base_dir = _session_dir(user_id, "") if user_id else _SANDBOX_DIR
    base_dir = base_dir.rstrip(os.sep)
    if not os.path.isdir(base_dir):
        return []

    sessions: list[dict[str, Any]] = []
    for name in os.listdir(base_dir):
        abs_path = os.path.join(base_dir, name)
        if not os.path.isdir(abs_path):
            continue
        sessions.append({
            "session_id": name,
            "updated_at": int(os.path.getmtime(abs_path)),
        })

    sessions.sort(key=lambda item: item["updated_at"], reverse=True)
    return sessions


def _load_session_dialog_entries(session_id: str, user_id: Optional[str] = None) -> list[dict[str, Any]]:
    _sync_legacy_session_outputs_to_session(session_id, user_id)
    dialog_path = os.path.join(_session_dir(user_id, session_id), "user_agent_dialog.jsonl")
    if not os.path.exists(dialog_path):
        return []

    entries: list[dict[str, Any]] = []
    with open(dialog_path, "r", encoding="utf-8") as f:
        for idx, line in enumerate(f):
            line = line.strip()
            if not line:
                continue
            try:
                row = json.loads(line)
            except json.JSONDecodeError:
                continue
            if not isinstance(row, dict):
                continue
            entries.append({
                "id": f"dialog-{idx}",
                "role": str(row.get("role", "assistant") or "assistant"),
                "actor": str(row.get("actor", "") or ""),
                "content": str(row.get("content", "") or ""),
                "metadata": row.get("metadata") if isinstance(row.get("metadata"), dict) else {},
            })
    return entries


def _load_session_step_snapshot(session_id: str, user_id: Optional[str] = None) -> list[dict[str, Any]]:
    _sync_legacy_session_outputs_to_session(session_id, user_id)
    steps_path = os.path.join(_step_analysis_dir(session_id, user_id), "steps.json")
    if not os.path.exists(steps_path):
        return []
    try:
        with open(steps_path, "r", encoding="utf-8") as f:
            loaded = json.load(f)
        if isinstance(loaded, list):
            return [item for item in loaded if isinstance(item, dict)]
    except Exception:
        return []
    return []


def _persist_dialog_entry(
    session_id: Optional[str],
    *,
    role: str,
    actor: str,
    content: str,
    user_id: Optional[str],
    metadata: Optional[dict[str, Any]] = None,
) -> None:
    if not session_id or not content.strip():
        return
    try:
        append_session_dialog_entry(
            session_id,
            role=role,
            actor=actor,
            content=content,
            user_id=user_id,
            metadata=metadata,
        )
    except Exception as e:
        log.warning(f"DIALOG persist failed session={session_id[:8]}…: {e}")


_PIPELINE_CONTROL: dict[str, dict[str, bool]] = {}


# Health check endpoint
@app.get("/")
async def root():
    return {
        "message": "Multi-Agent Data Backend API",
        "status": "running",
        "version": "0.1.0"
    }


@app.get("/health")
async def health_check():
    return {"status": "healthy"}


import os

@app.get("/api/datasets")
async def list_datasets():
    datasets_dir = os.path.join(_BACKEND_DIR, "dataset")
    if not os.path.exists(datasets_dir):
        return {"datasets": []}
    
    datasets = []
    for item in os.listdir(datasets_dir):
        if os.path.isdir(os.path.join(datasets_dir, item)):
            datasets.append(item)
    return {"datasets": datasets}


@app.post("/api/user-actions")
async def collect_user_actions(event: UserActionEventIn):
    """
    Persist frontend interaction events per backend Claude session.
    Stored as JSONL under sandbox/<user_id>/<session_id>/user_actions.jsonl.
    """
    safe_session = _safe_session_id(event.session_id)

    row = {
        "action": event.action,
        "payload": event.payload,
        "ts": event.ts,
        "session_id": safe_session,
    }
    out_file = _session_actions_file(safe_session, event.user_id)
    with open(out_file, "a", encoding="utf-8") as f:
        f.write(json.dumps(row, ensure_ascii=False) + "\n")

    return {"status": "ok", "saved_to": out_file}


@app.get("/api/user-actions/{session_id}")
async def get_user_actions(session_id: str, limit: int = 200, user_id: Optional[str] = None):
    safe_session = _safe_session_id(session_id)
    src_file = _session_actions_file(safe_session, user_id)
    if not os.path.exists(src_file):
        return {"session_id": safe_session, "events": []}

    events: list[dict[str, Any]] = []
    with open(src_file, "r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            try:
                events.append(json.loads(line))
            except json.JSONDecodeError:
                continue
    if limit > 0:
        events = events[-limit:]
    return {"session_id": safe_session, "events": events}


@app.delete("/api/user-actions/{session_id}")
async def reset_user_actions(session_id: str, user_id: Optional[str] = None):
    safe_session = _safe_session_id(session_id)
    src_file = _session_actions_file(safe_session, user_id)
    if os.path.exists(src_file):
        os.remove(src_file)
    return {"status": "ok", "session_id": safe_session}


@app.get("/api/sessions")
async def list_sessions(user_id: Optional[str] = None):
    return {"sessions": _list_session_dirs(user_id)}


@app.get("/api/sessions/{session_id}/snapshot")
async def get_session_snapshot(session_id: str, user_id: Optional[str] = None):
    safe_session = _safe_session_id(session_id)
    session_dir = _session_dir(user_id, safe_session)
    if not os.path.isdir(session_dir):
        raise HTTPException(status_code=404, detail="Session not found")

    return {
        "session_id": safe_session,
        "dialog": _load_session_dialog_entries(safe_session, user_id),
        "steps": _load_session_step_snapshot(safe_session, user_id),
    }


@app.get("/api/session-files/{session_id}")
async def list_session_files(session_id: str, user_id: Optional[str] = None):
    safe_session = _safe_session_id(session_id)
    session_dir = _session_dir(user_id, safe_session)
    if not os.path.isdir(session_dir):
        return {"session_id": safe_session, "files": []}
    return {"session_id": safe_session, "files": _list_session_file_entries(safe_session, user_id)}


@app.get("/api/session-files/{session_id}/content")
async def read_session_file(session_id: str, path: str, user_id: Optional[str] = None):
    safe_session = _safe_session_id(session_id)
    abs_path = _resolve_session_visible_file_path(safe_session, path, user_id)
    if not os.path.exists(abs_path) or not os.path.isfile(abs_path):
        raise HTTPException(status_code=404, detail="File not found")
    if not _is_text_editable_file(abs_path):
        raise HTTPException(status_code=400, detail="File is not editable text")
    content, truncated, file_size = _read_text_preview(abs_path)
    return {"session_id": safe_session, "path": path, "content": content, "truncated": truncated, "size": file_size}


@app.get("/api/session-files/{session_id}/raw")
async def read_session_file_raw(session_id: str, path: str, user_id: Optional[str] = None):
    safe_session = _safe_session_id(session_id)
    abs_path = _resolve_session_visible_file_path(safe_session, path, user_id)
    if not os.path.exists(abs_path) or not os.path.isfile(abs_path):
        raise HTTPException(status_code=404, detail="File not found")
    return FileResponse(abs_path)


@app.post("/api/session-files/{session_id}/content")
async def write_session_file(session_id: str, payload: SessionFileWriteIn):
    safe_session = _safe_session_id(session_id)
    abs_path = _resolve_session_file_path(safe_session, payload.path, payload.user_id)
    if not _is_text_editable_file(abs_path):
        raise HTTPException(status_code=400, detail="File is not editable text")
    os.makedirs(os.path.dirname(abs_path), exist_ok=True)
    with open(abs_path, "w", encoding="utf-8") as f:
        f.write(payload.content)
    return {"status": "ok", "session_id": safe_session, "path": payload.path}


@app.get("/api/dataset-files/{dataset_name}")
async def list_dataset_files(dataset_name: str):
    dataset_dir = _dataset_dir(dataset_name)
    if not os.path.isdir(dataset_dir):
        return {"dataset": dataset_name, "files": []}

    files: list[dict[str, Any]] = []
    for root, _, filenames in os.walk(dataset_dir):
        for filename in sorted(filenames):
            abs_path = os.path.join(root, filename)
            rel_path = os.path.relpath(abs_path, dataset_dir)
            readable = _is_text_editable_file(abs_path)
            files.append({
                "path": rel_path,
                "name": filename,
                "editable": False,
                "readable": readable,
                "size": os.path.getsize(abs_path),
            })
    files.sort(key=lambda item: item["path"])
    return {"dataset": dataset_name, "files": files}


@app.get("/api/dataset-files/{dataset_name}/content")
async def read_dataset_file(dataset_name: str, path: str):
    abs_path = _resolve_dataset_file_path(dataset_name, path)
    if not os.path.exists(abs_path) or not os.path.isfile(abs_path):
        raise HTTPException(status_code=404, detail="File not found")
    if not _is_text_editable_file(abs_path):
        raise HTTPException(status_code=400, detail="File is not readable text")
    content, truncated, file_size = _read_text_preview(abs_path)
    return {"dataset": dataset_name, "path": path, "content": content, "truncated": truncated, "size": file_size}


@app.get("/api/dataset-files/{dataset_name}/raw")
async def read_dataset_file_raw(dataset_name: str, path: str):
    abs_path = _resolve_dataset_file_path(dataset_name, path)
    if not os.path.exists(abs_path) or not os.path.isfile(abs_path):
        raise HTTPException(status_code=404, detail="File not found")
    return FileResponse(abs_path)


@app.post("/api/pipeline-control")
async def pipeline_control(cmd: PipelineControlIn):
    safe_session = _safe_session_id(cmd.session_id)
    state = _PIPELINE_CONTROL.setdefault(safe_session, {"pause": False, "cancel": False})
    if cmd.action == "pause":
        state["pause"] = True
    elif cmd.action == "cancel":
        state["cancel"] = True
    elif cmd.action == "resume":
        state["pause"] = False
        state["cancel"] = False
    _PIPELINE_CONTROL[safe_session] = state
    return {"status": "ok", "session_id": safe_session, "control": state}


# WebSocket endpoint for Claude CLI (Version 4)
@app.websocket("/ws/claude")
async def websocket_claude_endpoint(websocket: WebSocket):
    """
    WebSocket endpoint using claude_agent_sdk to stream structured blocks.
    """
    await websocket.accept()
    import json
    import os
    import asyncio
    client_addr = websocket.client.host if websocket.client else "unknown"
    log.info(f"WS  connect    {client_addr}")
    ws_sender = WebSocketJsonSender(
        websocket,
        log,
        session_context_fn=lambda: (state.current_session_id, state.ws_user_id),
        session_log_fn=_append_session_system_log,
    )
    
    try:
        from claude_agent_sdk import (
            query, ClaudeAgentOptions,
            AssistantMessage, TextBlock, ToolUseBlock, ThinkingBlock, ToolResultBlock,
            UserMessage, SystemMessage, ResultMessage,
        )
        from claude_agent_sdk._errors import MessageParseError, CLINotFoundError, ProcessError
    except ImportError:
        await ws_sender.send_json({"type": "claude_output", "content": "\n[Error]: claude_agent_sdk is not installed.\n"}, "import-error")
        await websocket.close()
        return

    state = PipelineState()

    try:
        while True:
            data = await websocket.receive_text()
            try:
                message_data = json.loads(data)
            except json.JSONDecodeError:
                message_data = {"type": "input", "message": data}

            if message_data.get("type") == "init":
                state.ws_user_id = message_data.get("user_id") or None
                log.info(f"WS  init  user_id={state.ws_user_id or '—'}")
                continue

            if message_data.get("type") == "verify_suggestions_request":
                req_session_id = _safe_session_id(message_data.get("session_id")) if message_data.get("session_id") else state.current_session_id
                asyncio.create_task(
                    _generate_verify_suggestions(
                        session_id=req_session_id or "",
                        file_path=message_data.get("file_path", ""),
                        selection=message_data.get("selection", ""),
                        send_json=ws_sender.send_json,
                        user_id=state.ws_user_id,
                    )
                )
                continue

            if message_data.get("type") == "input":
                user_msg = message_data.get("message", "").strip()
                selected_dataset = message_data.get("dataset", "")
                version = message_data.get("version", "v1")
                is_redefine = bool(message_data.get("redefine"))
                is_revise = bool(message_data.get("revise"))
                requested_session_id = _safe_session_id(message_data.get("session_id")) if message_data.get("session_id") else None
                selected_claude_model = _resolve_claude_model(message_data.get("model"))
                revise_from_step = message_data.get("revise_from_step", "")
                revise_from_order = int(message_data.get("revise_from_order", 0))
                revise_warnings = message_data.get("revise_warnings", "")
                if not user_msg:
                    continue
                log.info(f"MSG version={version} dataset={selected_dataset or '—'} redefine={is_redefine} revise={is_revise} query={user_msg[:80]!r}")

                if is_revise:
                    # Revise: stop pipeline, rerun from the revised step with the user's fix plan.
                    target_session_id = requested_session_id or state.current_session_id
                    if target_session_id:
                        state.current_session_id = target_session_id
                        _PIPELINE_CONTROL[target_session_id] = {"pause": False, "cancel": True}
                    user_msg = (
                        f"REVISE FROM STEP REQUEST:\n"
                        f"Step to revise: \"{revise_from_step}\" (step #{revise_from_order})\n"
                        f"Issues detected: {revise_warnings}\n"
                        f"User's revision plan: {user_msg}\n\n"
                        f"Instructions:\n"
                        f"- Re-execute \"{revise_from_step}\" applying the revision plan above\n"
                        f"- Continue all subsequent steps from there\n"
                        f"- Overwrite any artifacts from the revised step onwards"
                    )
                elif is_redefine:
                    # Soft rerun: keep artifacts, clear control flags, and provide explicit rerun intent.
                    target_session_id = requested_session_id or state.current_session_id
                    if target_session_id:
                        state.current_session_id = target_session_id
                        _PIPELINE_CONTROL[target_session_id] = {"pause": False, "cancel": False}
                    user_msg = _render_prompt("soft_rerun_request.txt", user_msg=user_msg)
                elif state.current_session_id:
                    _PIPELINE_CONTROL[state.current_session_id] = {"pause": False, "cancel": False}

                run_mode = "fresh"
                if is_revise:
                    run_mode = "revise"
                elif is_redefine:
                    run_mode = "resume"

                system_prompt_str = _load_prompt_template("claude_system_base.txt").strip()
                primary_csv_abs = "(no data file found)"
                backend_preflight = "No backend preflight summary available."
                if selected_dataset:
                    dataset_dir_rel = f"../dataset/{selected_dataset}"
                    dataset_dir_abs = os.path.abspath(os.path.join(_BACKEND_DIR, "dataset", selected_dataset))
                    primary_csv_abs = _find_primary_tabular_file(dataset_dir_abs)
                    backend_preflight = _build_backend_dataset_preflight(primary_csv_abs)
                    system_prompt_str += "\n" + _render_prompt(
                        "claude_system_dataset_context.txt",
                        selected_dataset=selected_dataset,
                        dataset_dir_rel=dataset_dir_rel,
                        dataset_dir_abs=dataset_dir_abs,
                        primary_csv_abs=primary_csv_abs,
                        backend_preflight=backend_preflight,
                    ).strip()

                # Preflight: surface skill loading context before Claude CLI starts
                skills_root = os.path.join(_BACKEND_DIR, "claude_working", ".claude", "skills")
                try:
                    installed_skills = []
                    for name in sorted(os.listdir(skills_root)):
                        skill_md = os.path.join(skills_root, name, "SKILL.md")
                        if os.path.isfile(skill_md):
                            installed_skills.append(name)
                    log.info(f"SKILLS root={skills_root} count={len(installed_skills)} names={', '.join(installed_skills[:8])}{'…' if len(installed_skills) > 8 else ''}")
                except Exception as e:
                    log.warning(f"SKILLS preflight failed: {e}")

                _stderr_buffer: list[str] = []

                def _stderr_logger(line: str) -> None:
                    line = (line or "").strip()
                    if line:
                        log.warning(f"CLAUDE STDERR  {line}")
                        _stderr_buffer.append(line)
                        if len(_stderr_buffer) > 50:
                            _stderr_buffer.pop(0)

                def _stderr_tail_summary() -> str:
                    if not _stderr_buffer:
                        return ""
                    tail: list[str] = []
                    for line in _stderr_buffer[-5:]:
                        clean = (line or "").strip()
                        if clean:
                            tail.append(clean)
                    return "\n".join(tail)

                # Use session_id sent by frontend (tracks per-dataset mapping); None = fresh run
                resume_id = requested_session_id
                options = ClaudeAgentOptions(
                    model=selected_claude_model,
                    system_prompt=system_prompt_str,
                    allowed_tools=["Read", "Write", "Edit", "Bash", "Glob", "Grep", "Skill"],
                    permission_mode="acceptEdits",
                    cwd=os.path.join(_BACKEND_DIR, "claude_working"),
                    setting_sources=["user", "project"],
                    thinking={"type": "adaptive"},
                    stderr=_stderr_logger,
                    resume=resume_id,
                    extra_args={"debug-to-stderr": None} if os.environ.get("CLAUDE_DEBUG") else {},
                )

                if version == "v3":
                    active_session_id = requested_session_id or state.current_session_id
                    base_intent = _detect_intent(user_msg)
                    if base_intent in {"pause", "rerun"}:
                        muse_route = "pipeline"
                        muse_mode = "qa"
                    elif selected_dataset and base_intent != "qa":
                        muse_route = "pipeline"
                        muse_mode = "qa"
                    else:
                        route_label = await _classify_v3_route_with_prompt(
                            user_msg,
                            query_fn=query,
                            options_cls=ClaudeAgentOptions,
                        )
                        if route_label == "pipeline":
                            if active_session_id:
                                user_msg = _render_prompt("soft_rerun_request.txt", user_msg=user_msg)
                                run_mode = "resume"
                                message_data = {**message_data, "intent": "pipeline"}
                                options = ClaudeAgentOptions(
                                    model=selected_claude_model,
                                    system_prompt=system_prompt_str,
                                    allowed_tools=["Read", "Write", "Edit", "Bash", "Glob", "Grep", "Skill"],
                                    permission_mode="acceptEdits",
                                    cwd=os.path.join(_BACKEND_DIR, "claude_working"),
                                    setting_sources=["user", "project"],
                                    thinking={"type": "adaptive"},
                                    stderr=_stderr_logger,
                                    resume=active_session_id,
                                    extra_args={"debug-to-stderr": None} if os.environ.get("CLAUDE_DEBUG") else {},
                                )
                                _PIPELINE_CONTROL[active_session_id] = {"pause": False, "cancel": False}
                            muse_route = "pipeline"
                            muse_mode = "qa"
                        elif route_label == "muse_warning_explain":
                            muse_route = "qa"
                            muse_mode = "warning_explain"
                        elif route_label == "muse_verify":
                            muse_route = "qa"
                            muse_mode = "verify"
                        else:
                            muse_route = "qa"
                            muse_mode = "qa"

                    explicit_muse_mode = message_data.get("muse_mode")
                    if explicit_muse_mode in {"qa", "warning_explain", "verify"} and muse_route != "pipeline":
                        muse_route = "qa"
                        muse_mode = _detect_v3_muse_mode(user_msg, explicit_muse_mode)

                    if muse_route == "qa":
                        step_name = message_data.get("step_name")
                        step_warnings = message_data.get("step_warnings") or []
                        if active_session_id:
                            _persist_dialog_entry(
                                active_session_id,
                                role="user",
                                actor="user",
                                content=user_msg,
                                user_id=state.ws_user_id,
                                metadata={
                                    "muse_mode": muse_mode,
                                    "source": "v3_chat",
                                    "step_name": step_name,
                                    "step_warnings": step_warnings,
                                },
                            )
                            intro = "Muse is answering from the current V3 session context."
                            if muse_mode == "warning_explain":
                                intro = "Muse is explaining the current warning from the V3 session context."
                            elif muse_mode == "verify":
                                intro = "Muse is verifying the current V3 session context."
                            _persist_dialog_entry(
                                active_session_id,
                                role="assistant",
                                actor="muse",
                                content=intro,
                                user_id=state.ws_user_id,
                                metadata={"muse_mode": muse_mode, "kind": "intro"},
                            )
                            await ws_sender.send_json(
                                {"type": "muse_response", "content": intro},
                                "muse_response_intro",
                            )
                            _sync_skill_outputs_to_session(active_session_id, state.ws_user_id)
                            await cancel_muse_task(state, log, "MUSE cancelling previous QA task before new question")
                            state.muse_task = asyncio.create_task(
                                run_muse_agent(
                                    user_msg,
                                    active_session_id,
                                    ws_sender.send_json,
                                    user_id=state.ws_user_id,
                                    muse_mode=muse_mode,
                                    step_name=step_name,
                                    warnings=step_warnings,
                                    query_fn=query,
                                    options_cls=ClaudeAgentOptions,
                                    assistant_message_cls=AssistantMessage,
                                    text_block_cls=TextBlock,
                                    cli_not_found_cls=CLINotFoundError,
                                    process_error_cls=ProcessError,
                                    cwd=os.path.join(_BACKEND_DIR, "claude_working"),
                                    model=selected_claude_model,
                                    response_type="muse_response",
                                )
                            )
                        else:
                            await ws_sender.send_json(
                                {
                                    "type": "muse_response",
                                    "content": "Muse does not have a V3 session to answer from yet. Start a V3 pipeline run first, then ask about its progress or warnings.",
                                },
                                "muse_response_no_session",
                            )
                        continue

                    await ws_sender.send_json(
                        {"type": "muse_response", "content": "Muse is handing this off to the V3 data pipeline."},
                        "muse_response_handoff",
                    )
                    _persist_dialog_entry(
                        state.current_session_id or requested_session_id,
                        role="assistant",
                        actor="muse",
                        content="Muse is handing this off to the V3 data pipeline.",
                        user_id=state.ws_user_id,
                        metadata={"kind": "handoff"},
                    )
                    await cancel_pipeline_task(state, log, f"PIPELINE cancelling previous task before new run (revise={is_revise} redefine={is_redefine})")
                    if state.current_session_id:
                        _PIPELINE_CONTROL[state.current_session_id] = {"pause": False, "cancel": False}
                    await handle_v3_request(
                        state=state,
                        message_data=message_data,
                        user_msg=user_msg,
                        selected_dataset=selected_dataset,
                        requested_session_id=requested_session_id,
                        is_redefine=is_redefine,
                        run_mode=run_mode,
                        options=options,
                        query_fn=query,
                        ws_sender=ws_sender,
                        run_qa_agent_fn=lambda q, sid, send_fn, uid=None: run_muse_agent(
                            q,
                            sid,
                            send_fn,
                            user_id=uid,
                            muse_mode="qa",
                            step_name=None,
                            warnings=None,
                            query_fn=query,
                            options_cls=ClaudeAgentOptions,
                            assistant_message_cls=AssistantMessage,
                            text_block_cls=TextBlock,
                            cli_not_found_cls=CLINotFoundError,
                            process_error_cls=ProcessError,
                            cwd=os.path.join(_BACKEND_DIR, "claude_working"),
                            model=selected_claude_model,
                            response_type="muse_response",
                        ),
                        detect_intent_fn=_detect_intent,
                        pipeline_control=_PIPELINE_CONTROL,
                        session_dir_fn=_session_dir,
                        safe_user_id_fn=_safe_user_id,
                        sync_skill_outputs_fn=_sync_skill_outputs_to_session,
                        prepare_session_stage1_artifacts_fn=_prepare_session_stage1_artifacts,
                        summarize_v3_step_fn=summarize_v3_step,
                        normalize_step_name_fn=normalize_step_name,
                        should_emit_final_output_fn=should_emit_final_output,
                        extract_l1_instant_fn=extract_l1_instant,
                        render_prompt_fn=_render_prompt,
                        load_stage_report_context_fn=_load_stage_report_context,
                        persist_step_granularity_fn=_persist_step_granularity,
                        stderr_tail_fn=_stderr_tail_summary,
                        log=log,
                        backend_dir=_BACKEND_DIR,
                        primary_csv_abs=primary_csv_abs,
                        backend_preflight=backend_preflight,
                        tool_use_block_cls=ToolUseBlock,
                        tool_result_block_cls=ToolResultBlock,
                        system_message_cls=SystemMessage,
                        user_message_cls=UserMessage,
                        result_message_cls=ResultMessage,
                        cli_not_found_cls=CLINotFoundError,
                        process_error_cls=ProcessError,
                        persist_dialog_entry_fn=_persist_dialog_entry,
                    )
                    continue

                if version == "v2":
                    from src.pipelines.v2_dills_pipeline import run_dills_pipeline
                    await cancel_pipeline_task(state, log)
                    dataset_info = {
                        "name": selected_dataset,
                        "csv_path": primary_csv_abs,
                        "preflight": backend_preflight,
                    }
                    state.pipeline_task = asyncio.create_task(
                        run_dills_pipeline(user_msg, dataset_info, state.current_session_id, ws_sender.send_json, state.ws_user_id)
                    )
                    continue

                state.current_session_id = await run_v1_pipeline(
                    user_msg=user_msg,
                    selected_dataset=selected_dataset,
                    primary_csv_abs=primary_csv_abs,
                    backend_preflight=backend_preflight,
                    options=options,
                    websocket=websocket,
                    query_fn=query,
                    safe_query_fn=safe_query,
                    message_parse_error_cls=MessageParseError,
                    assistant_message_cls=AssistantMessage,
                    text_block_cls=TextBlock,
                    tool_use_block_cls=ToolUseBlock,
                    thinking_block_cls=ThinkingBlock,
                    tool_result_block_cls=ToolResultBlock,
                    user_message_cls=UserMessage,
                    system_message_cls=SystemMessage,
                    result_message_cls=ResultMessage,
                    cli_not_found_cls=CLINotFoundError,
                    process_error_cls=ProcessError,
                    format_thinking_fn=format_thinking,
                    format_tool_fn=format_tool,
                    format_tool_result_fn=format_tool_result,
                    format_system_fn=format_system,
                    markdown_lib=md_lib,
                    current_session_id=state.current_session_id,
                    user_id=state.ws_user_id,
                    prepare_session_stage1_artifacts_fn=_prepare_session_stage1_artifacts,
                    persist_dialog_entry_fn=_persist_dialog_entry,
                    sync_skill_outputs_to_session_fn=_sync_skill_outputs_to_session,
                    append_session_system_log_fn=_append_session_system_log,
                    stderr_tail_fn=_stderr_tail_summary,
                )

    except WebSocketDisconnect:
        log.info(f"WS  disconnect  {client_addr}")
        await cancel_muse_task(state, log, "MUSE cancelling task on websocket disconnect")
    except Exception as e:
        log.exception(f"WS  error  {client_addr}: {e}")
        await cancel_muse_task(state, log, "MUSE cancelling task after websocket error")
        try:
            await websocket.close()
        except Exception:
            pass

if __name__ == "__main__":
    port = int(os.environ.get("PORT", "8000"))
    uvicorn.run(app, host="0.0.0.0", port=port)
