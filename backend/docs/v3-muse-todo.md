# V3 Muse TODO

## Goal
Capture the next implementation steps for the V3 `muse` + `dspipeline` architecture so the next engineer or agent can continue without rediscovering the design intent.

## Todo Items

### 1. Persist user-agent dialog locally
- Save the internal user/agent dialog history to a local file per session.
- This stored dialog is for system use only and should not be surfaced in the product UI as a user-visible artifact.
- `muse` must know where this file lives so it can use it as context when answering QA, warning, or verify requests.

Implementation notes:
- Keep the file inside the session sandbox or another session-scoped local path.
- Treat it as internal context storage, not a canonical pipeline artifact.
- The UI should not advertise or expose this file by default.

### 2. Let verify write a script when needed
- `muse` verify mode should be allowed to create a verification script when simple read-only inspection is not enough.
- This script should remain advisory and should not mutate canonical pipeline outputs.

Implementation notes:
- Write verification scripts only inside the session-local sandbox.
- Use a predictable naming pattern such as:
  - `muse_verify_<topic>.py`
  - `muse_verify_<topic>.md`
  - `muse_verify_<topic>.json`
- Keep verification outputs separate from official stage outputs and reports.

### 3. Verify responses should cite relevant files
- `muse` verify responses should explicitly list which files were used as evidence.
- The response should make it easy to trace each verification claim back to concrete files.

Implementation notes:
- Include a `Relevant files` section or equivalent structured footer in verify responses.
- Prefer session artifacts and reports first.
- If a verification script is created, include that script path too.

### 4. Warning explanations should cite relevant files
- `muse` warning explanation responses should explicitly identify the files that support the explanation.
- This should help the user and future agents quickly inspect the same evidence.

Implementation notes:
- Include a `Relevant files` section in warning explanations.
- At minimum, cite the step report and any directly referenced artifact or sandbox file.
- Keep file references specific and session-grounded.

### 5. Unify Muse answering state into the shared UI
- Users should not have to understand whether a response is coming from `muse` or `dspipeline`.
- When `muse` is answering, the frontend should reuse the shared answering/thinking UI instead of exposing Muse as a separate visible role concept.
- The intended UX is a single shared assistant experience, where the UI shows an answering state such as `Answering...` while Muse is working.

Implementation notes:
- Reuse the same status/thinking surface already used for pipeline-side progress updates where possible.
- Avoid requiring users to reason about multiple assistant identities.
- Keep `muse` as an internal architectural concept, not a user-facing distinction.

## Constraints To Preserve
- `v1` and `v2` must remain unaffected.
- `muse` may explain and verify, but `dspipeline` still owns canonical execution and revise.
- Verification artifacts remain advisory, not authoritative pipeline outputs.
- Internal dialog persistence is for backend/agent context, not for user-facing disclosure.
