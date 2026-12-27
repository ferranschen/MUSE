# V3 Muse Architecture

## Purpose
This document explains how the current V3 pipeline mode works, with emphasis on the split between:

- `muse`: the user-facing assistant for V3
- `dspipeline`: the execution worker that runs the data science pipeline

It is intended as a fast handoff for the next engineer or agent.

## High-Level Model
V3 uses a dual-worker design:

- `muse` handles user-facing read-mostly interactions
  - progress/status QA
  - warning explanation
  - verify/check requests
- `dspipeline` handles pipeline execution
  - stage orchestration
  - skill invocation
  - artifact generation
  - revise/rerun execution

`v1` and `v2` are intentionally unchanged. Only `v3` goes through `muse`.

## Main Files
- [backend/src/main.py](../../backend/src/main.py)
  - websocket entrypoint
  - V3 routing
  - dispatch to `muse` or `dspipeline`
- [backend/src/muse_agent.py](../../backend/src/muse_agent.py)
  - read-only/read-mostly Muse worker
  - modes: `qa`, `warning_explain`, `verify`
- [backend/src/pipelines/v3_pipeline.py](../../backend/src/pipelines/v3_pipeline.py)
  - main V3 execution flow
  - streams step cards and translation updates
- [backend/src/pipelines/common.py](../../backend/src/pipelines/common.py)
  - shared `PipelineState`
  - separate `pipeline_task` and `muse_task`
- [backend/src/step_translation.py](../../backend/src/step_translation.py)
  - step summarization and warnings for V3 cards
- [frontend/src/App.tsx](../../frontend/src/App.tsx)
  - websocket handling for `muse_response`
  - V3 user message send path
  - warning ask and verify entry wiring
- [backend/prompts/v3_route_intent.txt](../../backend/prompts/v3_route_intent.txt)
  - prompt-based route classifier for V3

## Worker Responsibilities

### Muse
Muse is the V3 user-facing assistant. It should not own pipeline execution.

Current Muse capabilities:
- answer progress and status questions
- explain warnings
- run verification-style checks

Muse constraints:
- should not take over pipeline execution
- should not mutate official pipeline outputs in normal QA mode
- should not rewrite canonical reports or progress files

Muse modes in `backend/src/muse_agent.py`:
- `qa`
- `warning_explain`
- `verify`

Tool policy:
- `qa` / `warning_explain`
  - `Read`, `Glob`, `Grep`
- `verify`
  - `Read`, `Write`, `Bash`, `Glob`, `Grep`
  - verification artifacts must stay advisory, not authoritative pipeline outputs

### Dspipeline
`dspipeline` remains the only execution worker for V3.

It owns:
- running pipeline stages
- calling skills such as `ds-pipeline`
- producing canonical stage artifacts
- handling revise/rerun flows

Important rule:
- explanation and verification may come from `muse`
- actual pipeline mutation and re-execution still belong to `dspipeline`

## Routing Model
V3 routing lives in [backend/src/main.py](../../backend/src/main.py).

It is hybrid, not purely hardcoded and not purely LLM-based.

### Step 1: Hard Guard
The backend first uses deterministic control checks for high-risk commands:
- pause/cancel
- rerun/restart/redo
- obvious pipeline execution requests with dataset context

These are not delegated to Muse.

### Step 2: Prompt-Based Semantic Routing
For non-control V3 messages, the backend runs a small classifier prompt from [backend/prompts/v3_route_intent.txt](../../backend/prompts/v3_route_intent.txt).

Allowed classifier outputs:
- `pipeline`
- `muse_qa`
- `muse_warning_explain`
- `muse_verify`

The prompt is constrained to return fixed JSON:

```json
{"label":"pipeline"}
```

Backend validates this output and falls back safely to `muse_qa` if parsing fails.

### Step 3: Explicit Muse Mode Wins
If the request already includes an explicit `muse_mode`, the backend honors it over prompt classification.

This is used by:
- warning ask actions
- future editor-driven verify flows

## Current V3 Request Flow

### Pipeline Request
1. User sends a V3 pipeline-style request.
2. Backend routes to `dspipeline`.
3. Frontend receives:
   - `muse_response`: handoff message
   - then normal V3 pipeline events (`v3_start`, `v3_step`, `v3_step_update`, etc.)

### Progress / QA Request
1. User sends a status/progress question.
2. Backend routes to `muse` in `qa` mode.
3. Frontend receives:
   - `muse_response`: intro
   - `muse_response`: answer

### Warning Explain Request
1. User clicks Ask on a warning badge in a V3 step card.
2. Frontend sends a V3 input request with:
   - `intent: "qa"`
   - `muse_mode: "warning_explain"`
   - `step_name`
   - `step_warnings`
3. Backend dispatches to `muse`.
4. Frontend receives explanation via `muse_response`.

### Verify Request
1. User sends a verify-style request.
2. Backend routes to `muse_verify` either:
   - explicitly through `muse_mode: "verify"`
   - or implicitly through prompt classification
3. Muse performs verification and returns an advisory result.

## Frontend Integration
Frontend behavior is centered in [frontend/src/App.tsx](../../frontend/src/App.tsx).

Important points:
- `muse_response` renders as a normal assistant chat bubble
- V3 step cards still come from the pipeline stream
- warning Ask now sends a real backend request, not just a local UI message
- verify intent is supported in chat and is intended to evolve into an editor-context action
- session-local internal dialog is persisted to `user_agent_dialog.jsonl` inside the session sandbox for Muse-only context reuse

## State Model
`PipelineState` in [backend/src/pipelines/common.py](../../backend/src/pipelines/common.py) currently tracks:

- `current_session_id`
- `pipeline_task`
- `muse_task`
- `ws_user_id`

Why this matters:
- `pipeline_task` and `muse_task` are intentionally separate
- a QA/verify request should not block the active pipeline run
- a new Muse request cancels the previous Muse task, but does not cancel the pipeline task
- internal user/agent exchanges are stored per session and can be reused by Muse without exposing them in the UI

## Revise Boundary
Revise remains pipeline-owned.

Meaning:
- `muse` may explain a warning
- `muse` may help verify whether a problem is real
- `muse` may later generate revise proposals
- but actual revise execution still belongs to `dspipeline`

The intended flow is:
1. `muse` explains or verifies
2. user chooses to revise
3. backend sends a revise request
4. `dspipeline` restarts from the specified step and overwrites downstream artifacts

Do not let Muse directly rewrite canonical stage outputs unless the architecture is intentionally changed.

## Known Product Direction
The current implementation supports chat-driven verify. The next natural evolution is:
- editor/context-menu driven verify with selection-aware payloads

That future flow should still preserve:
- explicit `muse_mode="verify"`
- backend orchestration
- `dspipeline` ownership of actual pipeline mutation

## How To Verify Behavior
Use these manual checks in V3:

### Progress QA
Ask:

```text
what is the progress right now?
```

Expected:
- `muse_response` intro
- fixed progress-style answer
- no new pipeline run

### Warning Explain
Click Ask on a warning badge.

Expected:
- `muse_response` intro mentioning warning explanation
- structured answer with:
  - `Meaning`
  - `Impact`
  - `What to watch next`
- no new pipeline run

### Verify
Ask:

```text
Help me verify whether the current data cleaning step removed too many rows.
```

Expected:
- `muse_response` intro mentioning verify
- verification-style answer
- no new pipeline run

### Pipeline Execution
Ask:

```text
Analyze the Demand-Forecasting dataset and build a forecasting pipeline.
```

Expected:
- `muse_response` handoff
- then normal V3 pipeline execution events

## Invariants To Preserve
- Only V3 uses Muse routing
- V1 and V2 must remain unaffected
- Muse is user-facing and read-mostly
- Dspipeline owns execution and revise
- Prompt classifier output must stay fixed and validated
- Explicit `muse_mode` should override classifier output
