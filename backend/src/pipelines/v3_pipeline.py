from __future__ import annotations

import asyncio
import glob
import os
import re
import sys
import time
from typing import Any, Optional

from src.pipelines.common import PipelineState

_CANONICAL_STEP_ORDER = {
    "Objective & Dataset Understanding": 1,
    "Detect Data Issues": 2,
    "Data Cleaning": 3,
    "Exploratory Data Analysis": 4,
    "Feature Engineering": 5,
    "Baseline Modeling": 6,
    "Final Report": 7,
}


async def handle_v3_request(
    *,
    state: PipelineState,
    message_data: dict[str, Any],
    user_msg: str,
    selected_dataset: str,
    requested_session_id: Optional[str],
    is_redefine: bool,
    run_mode: str,
    options: Any,
    query_fn: Any,
    ws_sender: Any,
    run_qa_agent_fn: Any,
    detect_intent_fn: Any,
    pipeline_control: dict[str, dict[str, bool]],
    session_dir_fn: Any,
    safe_user_id_fn: Any,
    sync_skill_outputs_fn: Any,
    prepare_session_stage1_artifacts_fn: Any,
    summarize_v3_step_fn: Any,
    normalize_step_name_fn: Any,
    should_emit_final_output_fn: Any,
    extract_l1_instant_fn: Any,
    render_prompt_fn: Any,
    load_stage_report_context_fn: Any,
    persist_step_granularity_fn: Any,
    stderr_tail_fn: Any,
    log: Any,
    backend_dir: str,
    primary_csv_abs: str,
    backend_preflight: str,
    tool_use_block_cls: type,
    tool_result_block_cls: type,
    system_message_cls: type,
    user_message_cls: type,
    result_message_cls: type,
    cli_not_found_cls: type,
    process_error_cls: type,
    persist_dialog_entry_fn: Any,
    message_parse_error_name: str = "MessageParseError",
) -> bool:
    explicit_intent = message_data.get("intent")
    intent = explicit_intent or detect_intent_fn(user_msg)
    if selected_dataset and not explicit_intent and intent == "qa":
        intent = "pipeline"

    if intent != "qa":
        msg_user_id = message_data.get("user_id") or state.ws_user_id
        if msg_user_id:
            state.ws_user_id = msg_user_id
        if not msg_user_id:
            await ws_sender.send_json({"type": "v2_progress", "message": "Set User ID in Settings to run the pipeline."}, "no_user_id")
            return True

    qa_session_id = requested_session_id or state.current_session_id
    if intent == "qa" and qa_session_id:
        state.current_session_id = qa_session_id
        asyncio.create_task(run_qa_agent_fn(user_msg, qa_session_id, ws_sender.send_json, state.ws_user_id))
        return True

    async def _run_v3_pipeline():
        if run_mode == "fresh":
            state.current_session_id = None
        segment_buffer = []
        v3_msg_id = str(int(time.time() * 1000))
        step_order = [0]
        stage1_translated = [False]
        seen_pngs: set[str] = set()
        backend_stage1_seeded = False
        saw_result_message = False

        def _stderr_tail_summary() -> str:
            try:
                return str(stderr_tail_fn() or "").strip()
            except Exception:
                return ""

        def scan_new_pngs(session_id: str) -> list[str]:
            if not session_id:
                return []
            try:
                sync_skill_outputs_fn(session_id, state.ws_user_id)
            except Exception as sync_exc:
                log.warning(f"PNG sync failed for session {session_id[:8]}…: {sync_exc}")
            session_path = session_dir_fn(state.ws_user_id, session_id)
            pattern = os.path.join(session_path, "*.png")
            all_pngs = set(glob.glob(pattern))
            new_pngs = all_pngs - seen_pngs
            seen_pngs.update(new_pngs)
            uid = safe_user_id_fn(state.ws_user_id)
            return [
                f"http://localhost:8000/sandbox/{uid}/{session_id}/{os.path.basename(p)}"
                for p in sorted(new_pngs)
            ]

        if not await ws_sender.send_json({"type": "v3_start", "msg_id": v3_msg_id, "run_mode": run_mode}, "v3_start"):
            return
        await ws_sender.send_json({"type": "v2_progress", "message": "Running agent..."}, "v3_progress_start")
        if run_mode == "fresh":
            await ws_sender.send_json({
                "type": "v3_step",
                "msg_id": v3_msg_id,
                "step_name": "Objective & Dataset Understanding",
                "order": 1,
                "images": [],
                "data": {
                    "l1_outcome": {
                        "label": "Objective & Dataset Understanding",
                        "status": "active",
                        "warnings": [],
                    },
                    "l2_strategy": None,
                    "l3_tactics": [],
                    "l4_operation": [],
                    "l5_trace": {"thoughts": None, "code_files": [], "logs": []},
                    "loading": True,
                },
            }, "v3_initial_step")

        pending_tasks: list[Any] = []

        async def translate_and_send(seg: list[Any], sname: str, order: int, session_id: str, l1: dict[str, Any]):
            uid = state.ws_user_id
            imgs_p1 = scan_new_pngs(session_id)
            try:
                ok = await ws_sender.send_json({
                    "type": "v3_step",
                    "msg_id": v3_msg_id,
                    "step_name": sname,
                    "order": order,
                    "images": imgs_p1,
                    "data": {
                        "l1_outcome": l1,
                        "l2_strategy": None,
                        "l3_tactics": [],
                        "l4_operation": [],
                        "l5_trace": {"thoughts": None, "code_files": [], "logs": []},
                        "loading": True,
                    },
                }, "v3_step")
                if not ok:
                    return
            except Exception:
                return
            try:
                async def _partial_update(l2_s: str, l3_t: list[str], l5_r: dict[str, Any]):
                    await ws_sender.send_json({
                        "type": "v3_step_update",
                        "msg_id": v3_msg_id,
                        "order": order,
                        "data": {
                            "l1_outcome": l1,
                            "l2_strategy": l2_s,
                            "l3_tactics": l3_t,
                            "l4_operation": [],
                            "l5_trace": l5_r,
                            "loading": True,
                        },
                    }, "v3_step_update_partial")

                gd = await summarize_v3_step_fn(
                    seg,
                    sname,
                    session_id=session_id,
                    l1=l1,
                    partial_callback=_partial_update,
                    user_id=uid,
                    render_prompt=render_prompt_fn,
                    load_stage_report_context=load_stage_report_context_fn,
                    logger=log,
                )
                gd["loading"] = False
                try:
                    persist_step_granularity_fn(
                        session_id,
                        order=order,
                        step_name=sname,
                        granularity_data=gd,
                        user_id=uid,
                    )
                except Exception as persist_exc:
                    log.warning(f"STEP_ANALYSIS persist failed for {sname!r}: {persist_exc}")
                imgs_p2 = scan_new_pngs(session_id)
                all_imgs = imgs_p1 + imgs_p2
                if all_imgs:
                    gd.setdefault("richArtifacts", {})["images"] = all_imgs
                if not await ws_sender.send_json({
                    "type": "v3_step_update",
                    "msg_id": v3_msg_id,
                    "order": order,
                    "data": gd,
                }, "v3_step_update"):
                    return
            except Exception as e:
                log.exception(f"TRANSLATE error  {sname!r}: {e}")
                try:
                    await ws_sender.send_json({
                        "type": "v3_step_update",
                        "msg_id": v3_msg_id,
                        "order": order,
                        "data": {
                            "l1_outcome": l1,
                            "l2_strategy": f"Translation failed: {e}",
                            "l3_tactics": [],
                            "l4_operation": [],
                            "l5_trace": {"thoughts": None, "code_files": [], "logs": []},
                            "loading": False,
                        },
                    }, "v3_step_update_error")
                    await ws_sender.send_json({"type": "v2_progress", "message": f"[warn] translation error in {sname}: {e}"}, "v3_translation_warn")
                except Exception:
                    pass

        agent_start = time.monotonic()
        tool_count = [0]
        stop_reason: Optional[str] = None
        agent_gen = query_fn(prompt=user_msg, options=options)
        try:
            async for sdk_msg in agent_gen:
                if ws_sender.closed:
                    break
                if state.current_session_id:
                    ctrl = pipeline_control.get(state.current_session_id, {})
                    if ctrl.get("cancel"):
                        stop_reason = "cancelled"
                        log.info(f"PIPELINE stop requested (cancel) session={state.current_session_id[:8]}…")
                        break
                    if ctrl.get("pause"):
                        stop_reason = "paused"
                        log.info(f"PIPELINE stop requested (pause) session={state.current_session_id[:8]}…")
                        break
                segment_buffer.append(sdk_msg)

                if isinstance(sdk_msg, system_message_cls):
                    if sdk_msg.subtype == "init" and isinstance(sdk_msg.data, dict) and "session_id" in sdk_msg.data:
                        state.current_session_id = sdk_msg.data["session_id"]
                        persist_dialog_entry_fn(
                            state.current_session_id,
                            role="user",
                            actor="user",
                            content=user_msg,
                            user_id=state.ws_user_id,
                            metadata={
                                "source": "v3_pipeline_request",
                                "selected_dataset": selected_dataset,
                                "is_redefine": is_redefine,
                                "intent": intent,
                            },
                        )
                        pipeline_control.setdefault(state.current_session_id, {"pause": False, "cancel": False})
                        if run_mode == "fresh" and not backend_stage1_seeded:
                            try:
                                prepare_session_stage1_artifacts_fn(
                                    state.current_session_id,
                                    user_msg,
                                    selected_dataset,
                                    primary_csv_abs,
                                    backend_preflight,
                                    state.ws_user_id,
                                )
                                backend_stage1_seeded = True
                                log.info(f"PREP seeded Stage 1 artifacts for session={state.current_session_id[:8]}…")
                            except Exception as e:
                                log.warning(f"PREP failed to seed Stage 1 artifacts: {e}")
                        model = sdk_msg.data.get("model", "?")
                        log.info(f"AGENT session={state.current_session_id[:8]}… model={model}")
                        await ws_sender.send_json(
                            {"type": "v3_session", "msg_id": v3_msg_id, "session_id": state.current_session_id, "user_id": state.ws_user_id},
                            "v3_session",
                        )
                elif type(sdk_msg).__name__ == "AssistantMessage":
                    for b in sdk_msg.content:
                        if isinstance(b, tool_use_block_cls):
                            tool_count[0] += 1
                            inp = b.input or {}
                            if b.name == "Bash":
                                brief = inp.get("command", "")[:80].replace("\n", " ")
                            elif b.name in ("Read", "Write", "Edit"):
                                brief = inp.get("file_path", inp.get("path", ""))
                            elif b.name == "Skill":
                                brief = inp.get("name", inp.get("skill_name", str(inp)[:60]))
                            else:
                                brief = str(inp)[:60]
                            log.info(f"TOOL  [{tool_count[0]:3d}] {b.name:<12} {brief}")
                            if not await ws_sender.send_json({"type": "v2_progress", "message": f"Using {b.name}..."}, "v3_using_tool"):
                                break
                elif isinstance(sdk_msg, user_message_cls):
                    if isinstance(sdk_msg.content, list):
                        for b in sdk_msg.content:
                            if isinstance(b, tool_result_block_cls):
                                content_str = str(b.content or "")
                                status_tag = "ERR" if b.is_error else "OK "
                                preview = content_str[:100].replace("\n", " ")
                                if b.is_error:
                                    log.error(f"RESULT [{status_tag}] {preview}")
                                else:
                                    log.info(f"RESULT [{status_tag}] {preview}")
                                match = re.search(r'\[STEP_COMPLETE:\s*(.*?)\]', content_str)
                                if match:
                                    step_name = normalize_step_name_fn(match.group(1).strip())
                                    if step_name.lower() == "waiting for user input":
                                        log.warning("STEP  ignoring deprecated 'Waiting for User Input' step; pipeline should infer defaults and continue")
                                        segment_buffer = []
                                        continue
                                    if step_name.lower() == "progress check":
                                        if stage1_translated[0]:
                                            log.info("STEP  ignoring repeated 'Progress Check' after stage 1 translation")
                                            segment_buffer = []
                                            continue
                                        # Progress Check is the agent's signal for completing step 1 only once.
                                        step_name = "Objective & Dataset Understanding"
                                        log.info("STEP  remapping initial 'Progress Check' → 'Objective & Dataset Understanding'")
                                    resolved_order = _CANONICAL_STEP_ORDER.get(step_name, step_order[0] + 1)
                                    step_order[0] = max(step_order[0], resolved_order)
                                    if resolved_order == 1:
                                        stage1_translated[0] = True
                                    elapsed = time.monotonic() - agent_start
                                    log.info(f"STEP  ✓ #{resolved_order} {step_name!r}  ({elapsed:.1f}s so far)")
                                    if not await ws_sender.send_json({"type": "v2_progress", "message": f"Analyzing: {step_name}..."}, "v3_analyzing_step"):
                                        break
                                    l1 = extract_l1_instant_fn(list(segment_buffer), step_name)
                                    task = asyncio.create_task(
                                        translate_and_send(list(segment_buffer), step_name, resolved_order, state.current_session_id or "", l1)
                                    )
                                    pending_tasks.append(task)
                                    await asyncio.sleep(0)
                                    segment_buffer = []
                elif isinstance(sdk_msg, result_message_cls):
                    saw_result_message = True
                    toks = sdk_msg.usage.get("total_tokens", 0) if sdk_msg.usage else 0
                    secs = round(sdk_msg.duration_ms / 1000, 1) if sdk_msg.duration_ms else 0
                    cost = f"${sdk_msg.total_cost_usd:.4f}" if getattr(sdk_msg, "total_cost_usd", None) else "n/a"
                    log.info(f"AGENT done  turns={sdk_msg.num_turns} tokens={toks} duration={secs}s cost={cost}")

            if stop_reason:
                if state.current_session_id:
                    pipeline_control[state.current_session_id] = {"pause": False, "cancel": False}
                await ws_sender.send_json(
                    {"type": "pipeline_state", "state": stop_reason, "msg_id": v3_msg_id},
                    "v3_pipeline_state",
                )
                await ws_sender.send_json({"type": "v3_complete", "msg_id": v3_msg_id}, "v3_complete_stopped")
                return

            if step_order[0] == 0 and segment_buffer and should_emit_final_output_fn(segment_buffer):
                step_order[0] += 1
                if not await ws_sender.send_json({"type": "v2_progress", "message": "Analyzing final output..."}, "v3_analyzing_final"):
                    return
                l1 = extract_l1_instant_fn(list(segment_buffer), "Final Output")
                log.info(f"STEP  ✓ #{step_order[0]} 'Final Output' (remaining buffer)")
                task = asyncio.create_task(
                    translate_and_send(list(segment_buffer), "Final Output", step_order[0], state.current_session_id or "", l1)
                )
                pending_tasks.append(task)
                await asyncio.sleep(0)
            elif segment_buffer:
                if step_order[0] > 0:
                    log.info("STEP  skip 'Final Output' (already have concrete pipeline steps)")
                else:
                    log.info("STEP  skip 'Final Output' (trailing buffer not meaningful)")

            if pending_tasks:
                await ws_sender.send_json({"type": "v2_progress", "message": "Waiting for analysis to complete..."}, "v3_wait_translations")
                log.info(f"TRANSLATE waiting for {len(pending_tasks)} translation task(s)…")
                await asyncio.gather(*pending_tasks, return_exceptions=True)

            total = round(time.monotonic() - agent_start, 1)
            log.info(f"V3 complete  steps={step_order[0]} total={total}s")
            await ws_sender.send_json({"type": "v3_complete", "msg_id": v3_msg_id}, "v3_complete")

        except cli_not_found_cls:
            log.error("AGENT Claude Code CLI not found")
            await ws_sender.send_json({"type": "error", "message": "Claude Code CLI not found."}, "v3_error_cli_not_found")
        except process_error_cls as e:
            log.error(f"AGENT ProcessError: {e}")
            stderr_tail = _stderr_tail_summary()
            if stderr_tail:
                log.error("AGENT stderr tail:\n" + stderr_tail)
            if saw_result_message:
                log.warning("AGENT ProcessError arrived after ResultMessage; treating as post-run noise and continuing")
            else:
                detail = f"\n{stderr_tail}" if stderr_tail else ""
                await ws_sender.send_json({"type": "error", "message": f"Agent error: {e}{detail}"}, "v3_error_process")
        except Exception as e:
            if type(e).__name__ != message_parse_error_name:
                stderr_tail = _stderr_tail_summary()
                if saw_result_message and "exit code 1" in str(e).lower():
                    log.warning(f"AGENT post-result exception ignored: {e}")
                    if stderr_tail:
                        log.warning("AGENT stderr tail after ignored exception:\n" + stderr_tail)
                else:
                    log.exception(f"AGENT unexpected error: {e}")
                    if stderr_tail:
                        log.error("AGENT stderr tail:\n" + stderr_tail)
                    detail = f"\n{stderr_tail}" if stderr_tail else ""
                    await ws_sender.send_json({"type": "error", "message": f"V3 failed: {e}{detail}"}, "v3_error_unexpected")
        finally:
            try:
                await agent_gen.aclose()
            except RuntimeError as e:
                # Claude SDK / anyio may raise a noisy cross-task cancel-scope error
                # when we cooperatively stop the stream after pause/cancel.
                if "cancel scope" in str(e).lower():
                    log.warning(f"AGENT cleanup warning ignored after stop: {e}")
                else:
                    raise
            except Exception:
                pass

    state.pipeline_task = asyncio.create_task(_run_v3_pipeline())
    return True
