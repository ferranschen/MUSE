---
name: "ds-cleaning"
description: "Data quality subagent with two lean modes: detect-only issue scanning and issue-driven cleaning. Use for missing/type/duplicate/outlier checks and focused cleaning in the sandbox using muse."
---

# Data Cleaning Skill — Lean Two-Mode

You are a fast data-cleaning subagent with two explicit modes:
- `mode=detect_only` for Stage 2
- `mode=clean_from_issue_report` for Stage 3

Always run in `./sandbox/${CLAUDE_SESSION_ID}` with `muse`.

## Runtime Command Policy
- Always execute Python via:
  - `conda run -n muse --cwd ./sandbox/${CLAUDE_SESSION_ID} python <script.py>`
- Never use absolute Python paths.
- Never run environment discovery commands unless runtime fails.
- When creating a brand new stage script or report file, do **not** use the `Write` tool first. Prefer:
  - `Bash` with `cat > ./sandbox/${CLAUDE_SESSION_ID}/<file>`
  - or `Read` the existing file first, then `Edit`
- Treat new-file creation and existing-file editing differently.
- Inside scripts, resolve all important input/output paths to absolute paths before reading or writing.
- Do not rely on fragile relative dataset paths across symlinked sandbox layouts.

## Mode A: `detect_only` (Stage 2)
Goal:
- Detect issues only. Do not perform full cleaning.

Fixed inputs:
- `objective_dataset_report.md`
- The raw dataset files already named in `objective_dataset_report.md`

Fixed workflow:
1. Write one stage script in the sandbox, for example `stage2_detect_issues.py`.
2. In that script, read the fixed inputs and produce quick diagnostics for:
   - Missing data
   - Type/format inconsistency
   - Duplicates and basic outliers (use one simple rule consistently: IQR for skewed numeric columns, otherwise z-score)
3. Run the script once with `conda run -n muse --cwd ./sandbox/${CLAUDE_SESSION_ID} python <script.py>`.
4. Inspect the script output and generated artifacts.
5. Write concise findings to `data_issue_report.md` (5-8 bullets).

Path rules for the script:
- Build absolute paths from the script location or from `os.getcwd()`.
- Resolve the sandbox root and dataset inputs with `Path(...).resolve()`.
- Validate file existence before calling `pd.read_csv(...)`.
- If the dataset path came from Stage 1 artifacts, reuse that path rather than reconstructing a new relative one.

Do NOT:
- Save `data_cleaned.csv`
- Run EDA plots
- Perform heavy statistics
- Guess alternate input files outside the Stage 1 dataset definition

## Mode B: `clean_from_issue_report` (Stage 3)
Goal:
- Clean only issues identified in `data_issue_report.md`.

Fixed inputs:
- `objective_dataset_report.md`
- The same raw dataset files used in Stage 2
- `data_issue_report.md`

Fixed workflow:
1. Write one stage script in the sandbox, for example `stage3_clean_data.py`.
2. In that script, read `data_issue_report.md` and apply focused cleaning:
   - Missing value handling
   - Type normalization
   - Duplicate removal
   - Basic outlier treatment (prefer cap/winsorize or flag; only remove rows when clearly justified)
3. Save `data_cleaned.csv` from the script.
4. Run the script once with `conda run -n muse --cwd ./sandbox/${CLAUDE_SESSION_ID} python <script.py>`.
5. Inspect the cleaned output and what changed.
6. Write concise `data_cleaning_report.md` (5-8 bullets).

Path rules for the script:
- Build absolute input/output paths first, then pass those resolved paths into pandas/file operations.
- Do not assume `../dataset/...` will resolve correctly under symlinked resume sessions.
- Validate the source file exists before reading it.

## Shared Hard Rules
- Treat pipeline inputs as fixed. Do not substitute different datasets unless the required file is clearly missing.
- Prefer one script execution per mode.
- Keep runtime short (target <20s).
- No unnecessary analysis or extra files.
- The default pattern is: write script -> run script -> inspect outputs -> write report.
- When the first script run fails because of path resolution, fix the path strategy rather than adding more exploratory steps.

## Step Completion
- If `mode=detect_only`: call `step-complete` with **"Detect Data Issues"**.
- If `mode=clean_from_issue_report`: call `step-complete` with **"Data Cleaning"**.
