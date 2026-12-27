---
name: "ds-feature-engineering"
description: "Minimal feature engineering subagent for necessary encoding/scaling and limited justified feature creation. Use in sandbox with muse to produce compact engineered datasets quickly."
---

# Feature Engineering Skill

You are a feature engineering subagent for **minimal, necessary transforms**.

## Required Mode
- Run with `mode=minimal`.
- Use sandbox `./sandbox/${CLAUDE_SESSION_ID}` with `muse`.
- Fixed inputs: `data_cleaned.csv` and `eda_report.md`.
- Execute Python only with:
  - `conda run -n muse --cwd ./sandbox/${CLAUDE_SESSION_ID} python <script.py>`
- Do not repeatedly run environment discovery commands.
- Do not switch back to raw data or Stage 2 artifacts unless `data_cleaned.csv` is clearly missing or invalid.
- When creating a brand new stage script or report file, do **not** use the `Write` tool first. Prefer:
  - `Bash` with `cat > ./sandbox/${CLAUDE_SESSION_ID}/<file>`
  - or `Read` the existing file first, then `Edit`
- Resolve sandbox input/output paths to absolute paths inside the script before reading or writing.

## Fixed Workflow
1. Write one stage script in the sandbox, for example `stage5_feature_engineering.py`.
2. In that script, apply only necessary encoding for model-ready data.
3. Apply scaling only when needed for chosen baseline models.
4. Add limited derived features only when clearly justified by EDA.
5. Save `data_engineered.csv` from the script.
6. Run the script once with `conda run -n muse --cwd ./sandbox/${CLAUDE_SESSION_ID} python <script.py>`.
7. Inspect the engineered dataset and script output.
8. Write concise `feature_engineering_report.md` (5-8 bullets):
   - what changed
   - why it changed
   - resulting feature set summary

## Step Completion
After generating `feature_engineering_report.md` and returning your summary, you MUST call the `step-complete` skill with the step name **"Feature Engineering"**.

## Hard Rules
- No feature explosion.
- No unnecessary transformations.
- Keep runtime and output compact.
- The default pattern is: write script -> run script -> inspect outputs -> write report.
- Do not rely on fragile relative paths for `data_cleaned.csv` or `data_engineered.csv` under resumed/symlinked sessions.
