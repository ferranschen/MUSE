# V2 Agent Skills Protocol

## Goal

Give `v2` its own agent-like execution protocol so the frontend no longer has to infer agent behavior from generic tool traces.

`v2` should treat each skill as one visible agent. Skills emit structured markers during execution. The backend parses those markers and forwards agent events to the frontend over websocket.

This is not true multi-process agent orchestration. It is one Claude run with an explicit "agent event" contract layered on top.

## Why

Current `v2` has three structural problems:

1. The frontend infers agent identity after the fact from tool usage and step names.
2. The backend depends on `[STEP_COMPLETE: ...]` to discover progress, so `steps=0` leaves the UI blank.
3. There is no direct stream of "agent communication" for the dashboard to render.

The protocol below fixes all three.

## Scope

Applies only to `v2`.

Do not modify the behavior of `v3`.

Do not replace the existing shared skills in place. Add `v2`-specific wrappers or a parallel skill set.

## Proposed Directory Layout

Keep current shared skills:

- `backend/claude_working/.claude/skills/ask-user`
- `backend/claude_working/.claude/skills/ds-cleaning`
- `backend/claude_working/.claude/skills/ds-eda`
- `backend/claude_working/.claude/skills/ds-feature-engineering`
- `backend/claude_working/.claude/skills/ds-modeling`
- `backend/claude_working/.claude/skills/ds-pipeline`
- `backend/claude_working/.claude/skills/ds-progress-checker`
- `backend/claude_working/.claude/skills/step-complete`

Add v2-only wrappers:

- `backend/claude_working/.claude/skills-v2/v2-ask-user`
- `backend/claude_working/.claude/skills-v2/v2-ds-cleaning`
- `backend/claude_working/.claude/skills-v2/v2-ds-eda`
- `backend/claude_working/.claude/skills-v2/v2-ds-feature-engineering`
- `backend/claude_working/.claude/skills-v2/v2-ds-modeling`
- `backend/claude_working/.claude/skills-v2/v2-step-complete`

Each wrapper skill should:

1. Declare its agent identity.
2. Emit protocol markers at key moments.
3. Delegate its actual work to the underlying shared skill instructions.

## Marker Contract

All markers are single-line text emitted by Claude in normal output or tool result text.

Format:

```text
[V2_AGENT_EVENT: <json>]
```

JSON payload schema:

```json
{
  "event": "agent_start|agent_message|agent_handoff|agent_complete|step_complete|agent_error",
  "agent": "ds-cleaning",
  "target": "ds-eda",
  "step": "Data Cleaning",
  "message": "Cleaning missing values in train.csv",
  "status": "running|success|error",
  "files": ["train.csv", "cleaned_train.csv"]
}
```

Rules:

1. `event` and `agent` are always required.
2. `target` is required only for `agent_handoff`.
3. `step` is required for `step_complete`.
4. `message` should be short and UI-safe.
5. `files` is optional.
6. One event per line.
7. No multiline JSON.

## Minimal Event Set

### Agent Start

```text
[V2_AGENT_EVENT: {"event":"agent_start","agent":"ds-cleaning","step":"Data Cleaning","message":"Starting dataset cleaning"}]
```

### Agent Message

```text
[V2_AGENT_EVENT: {"event":"agent_message","agent":"ds-cleaning","step":"Data Cleaning","message":"Found null values in demand column"}]
```

### Agent Handoff

```text
[V2_AGENT_EVENT: {"event":"agent_handoff","agent":"ds-cleaning","target":"ds-eda","step":"Data Cleaning","message":"Cleaned dataset ready for analysis"}]
```

### Step Complete

```text
[V2_AGENT_EVENT: {"event":"step_complete","agent":"ds-cleaning","step":"Data Cleaning","status":"success","message":"Cleaning complete"}]
```

### Agent Error

```text
[V2_AGENT_EVENT: {"event":"agent_error","agent":"ds-modeling","step":"Baseline Modeling","status":"error","message":"Model training failed due to invalid target column"}]
```

## Backend Changes

File:

- `backend/src/pipelines/v2_dills_pipeline.py`

### 1. Parse the new marker

Add a helper:

```python
def _parse_v2_agent_event(text: str) -> dict | None:
    ...
```

Responsibilities:

1. Search for `[V2_AGENT_EVENT: ...]`.
2. Parse JSON payload.
3. Validate required fields.
4. Ignore malformed payloads safely.

### 2. Stream agent events immediately

When a `ToolResultBlock` or assistant text contains a marker, send websocket events right away:

- `v2_agent_start`
- `v2_agent_message`
- `v2_agent_handoff`
- `v2_agent_complete`
- `v2_agent_error`

These should be streamed independently of DiLLS summarization.

### 3. Keep DiLLS step summarization

Do not remove current DiLLS step translation yet.

Keep:

- `v2d_step`
- `v2d_step_update`
- `v2d_complete`

The new agent event stream should enhance `v2`, not replace the current dashboard in phase 1.

### 4. Prefer protocol events over inferred names

Once markers exist, backend agent identity should come from the event payload, not `_agent_name_for_step()`.

`_agent_name_for_step()` can remain as fallback only.

## Frontend Changes

Files:

- `frontend/src/types.ts`
- `frontend/src/App.tsx`
- `frontend/src/components/ChatBox.tsx`

### New frontend type

Add:

```ts
export interface V2AgentEvent {
  event: 'agent_start' | 'agent_message' | 'agent_handoff' | 'agent_complete' | 'agent_error'
  agent: string
  target?: string
  step?: string
  message: string
  status?: 'running' | 'success' | 'error'
  files?: string[]
  timestamp?: string
}
```

### New message field

Add to `ChatMessage`:

```ts
v2AgentEvents?: V2AgentEvent[]
```

### Websocket handlers

Add handlers for:

- `v2_agent_start`
- `v2_agent_message`
- `v2_agent_handoff`
- `v2_agent_complete`
- `v2_agent_error`

Append those into the current v2 message block instead of creating separate chat bubbles.

### Rendering

Render one v2 dashboard only.

Inside that dashboard:

1. Left column:
   show task description and latest result summary.
2. Middle:
   show current activity/step rows.
3. Right:
   show live agent transcript from `v2AgentEvents`.

If `v2dSteps.length === 0` but `v2AgentEvents.length > 0`, still keep the dashboard visible.

This prevents the "blank after steps=0" failure mode.

## Skill Wrapper Pattern

Each v2 skill should start with a short protocol block like:

```md
# V2 DS Cleaning

You are the `ds-cleaning` agent for the v2 dashboard.

Before meaningful work begins, emit:
[V2_AGENT_EVENT: {"event":"agent_start","agent":"ds-cleaning","step":"Data Cleaning","message":"Starting dataset cleaning"}]

Whenever you discover an important intermediate state, emit:
[V2_AGENT_EVENT: {"event":"agent_message","agent":"ds-cleaning","step":"Data Cleaning","message":"<short update>"}]

When handing work to another agent, emit:
[V2_AGENT_EVENT: {"event":"agent_handoff","agent":"ds-cleaning","target":"ds-eda","step":"Data Cleaning","message":"<handoff summary>"}]

When done, emit:
[V2_AGENT_EVENT: {"event":"step_complete","agent":"ds-cleaning","step":"Data Cleaning","status":"success","message":"Cleaning complete"}]
```

Then include or mirror the original skill instructions below that block.

## Rollout Plan

### Phase 1

1. Add marker parser to backend.
2. Add frontend event storage and basic transcript rendering.
3. Implement wrappers for:
   - `v2-ds-cleaning`
   - `v2-ds-eda`
   - `v2-ds-modeling`
   - `v2-ask-user`

### Phase 2

1. Move all v2 skill routing to wrapper skills.
2. Reduce reliance on `_agent_name_for_step()`.
3. Use agent events as the primary source for the right-side dashboard.

### Phase 3

1. Optionally replace `[STEP_COMPLETE: ...]` dependency with protocol-native `step_complete`.
2. Keep legacy parsing as fallback for robustness.

## Success Criteria

`v2` should be considered fixed when:

1. The frontend never goes blank after a run.
2. Each visible "agent" name comes from explicit protocol events or backend-provided skill names.
3. The right panel shows live agent communication before DiLLS summarization finishes.
4. `steps=0` still leaves a visible event transcript.

## Non-Goals

1. Do not redesign `v3`.
2. Do not build real concurrent multi-agent execution in this phase.
3. Do not duplicate business logic across many unrelated skill copies if wrappers can be used.
