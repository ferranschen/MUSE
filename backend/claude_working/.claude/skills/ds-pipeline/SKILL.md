---
name: "ds-pipeline"
description: "Lean orchestrator for a fast staged data science pipeline. Runs objective profiling, data issue detection, cleaning, EDA, feature engineering, baseline modeling, and final report."
---

# Data Science Pipeline Orchestrator

This skill defines how to run a **lean, fast** data science pipeline. Run only the required stages; avoid extra work.

---

## 1. Basic Setup

### Which stages to run?
There are exactly **7 stages** in order:
1. **Objective & Dataset Understanding**
2. **Detect Data Issues**
3. **Data Cleaning**
4. **Exploratory Data Analysis**
5. **Feature Engineering**
6. **Baseline Modeling**
7. **Final Report**

### Working directories
- All outputs go to: `./sandbox/${CLAUDE_SESSION_ID}/`
- In multi-user backend runs, this may be a symlink to `./sandbox/<user_id>/<session_id>/`; treat `./sandbox/${CLAUDE_SESSION_ID}/` as the canonical write path inside the skill.
- Raw data is read from: `../dataset/<dataset_name>/`
- Use conda environment: `muse`

### Session ID
`CLAUDE_SESSION_ID` identifies your sandbox. The sandbox may already contain helper files such as `runtime_env.md`, `backend_preflight_dataset_summary.md`, and `objective_dataset_report.md`. Treat those seeded files as the starting point for the run and reuse them unless they are clearly missing or invalid.

### Principles
- Keep each stage lightweight and fast
- If target/metric is unclear, infer a sensible default and continue
- At most one retry per failed stage; if still failing, continue and note it in the final report
- Do not ask the user follow-up questions during the pipeline; infer sensible defaults and continue
- Default assumptions are preferred over blocking clarifications:
  - classification/churn tasks: optimize for balanced F1 unless the user explicitly requests another metric
  - regression/forecasting tasks: use a standard baseline metric set and continue
  - model complexity: start with the lean baseline flow defined here
  - segmentation: use one unified model unless the user explicitly requests segmentation

---

## 2. Step Naming (for UI)

For `STEP_COMPLETE` labels, use **plain step names only**. Do NOT prefix with "Stage N:" or numbering.

Correct examples:
- `Objective & Dataset Understanding`
- `Detect Data Issues`
- `Data Cleaning`
- `Exploratory Data Analysis`
- `Feature Engineering`
- `Baseline Modeling`
- `Final Report`

---

## 3. Execution Environment

### Fixed Python command
```
conda run -n muse --cwd ./sandbox/${CLAUDE_SESSION_ID} python <script.py>
```

**Do NOT**:
- Use absolute interpreter paths (e.g. `/opt/anaconda3/.../python`)
- Run environment discovery commands (`which python`, `conda info --envs`) in every stage

### Bootstrap
The sandbox is **already set up** when you start. Do **not** run `mkdir`, `conda run python -c "import sys..."` or any environment discovery.

### Large File Safety
- Do NOT use `Read` on full CSV, JSONL, large README, or log files that may exceed tool limits.
- For large files, inspect bounded slices only:
  - `head -n 5 <file>`
  - `sed -n '1,80p' <file>`
  - `rg <pattern> <file>`
  - pandas with `nrows`
- Use `Read` only for small markdown/json/text artifacts or for explicit partial slices that are already known to be safe.

---

## 4. Flow Control (ds-progress-checker)

### When to use checker
- **Fresh run**: start with Stage 1 directly; do NOT run ds-progress-checker first
- **Resume**: run ds-progress-checker first, then act on `progress_check.json`

Fresh-run heuristic:
- The backend may seed helper files such as `runtime_env.md`, `backend_preflight_dataset_summary.md`, and `objective_dataset_report.md` before the first real stage begins.
- Those seeded helper files alone do **not** mean the run is a resume.
- If the sandbox only contains seeded helper files and does not yet contain real downstream stage artifacts such as `data_issue_report.md`, `data_cleaning_report.md`, `eda_report.md`, `feature_engineering_report.md`, `baseline_model_report.md`, `baseline_metrics.json`, `final_report.md`, or a valid `progress_check.json`, treat the run as **fresh** and execute Stage 1 directly.
- Only treat the run as a resume when there is real evidence of prior pipeline progress beyond the seeded helper files, or when the user explicitly asked to rerun/revise.

### Loop
1. Decide fresh run vs resume using the heuristic above
2. If resume: run ds-progress-checker → read `progress_check.json`
3. Act on `next_action.type`:
   - `run_skill` → run that skill → back to step 2
   - `finish` → write `final_report.md`, **end**
4. If fresh run: execute Stage 1 directly, then run ds-progress-checker
5. After Stage 1 and each subsequent stage, run ds-progress-checker again
6. Do not call `step-complete` for "Progress Check" (internal only)
7. Never assume completion without checker confirmation

### Flow diagram
```
Fresh run? → Yes → Run Stage 1 → ds-progress-checker → Read progress_check.json
  ↓ No
Run ds-progress-checker → Read progress_check.json
  ↓
next_action.type?
  ├─ run_skill  → Run skill → ds-progress-checker → (loop)
  └─ finish     → final_report.md → End
```

---

## 5. Stage Details

### Stage 1: Objective & Dataset Understanding
- Done directly in orchestrator
- Keep lightweight
- On fresh runs, the sandbox already has `backend_preflight_dataset_summary.md` and `objective_dataset_report.md`; read those first, do NOT re-run `stage1_profile.py`
- Treat the backend-provided dataset paths in the prompt as the source of truth; do NOT guess alternate dataset directory names or reconstruct sibling paths manually
- If you need to validate dataset presence, prefer a lightweight `ls` on the exact absolute dataset path already provided by the backend
- Do NOT load full train/test files in Stage 1; at most inspect schema or a tiny sample (`head`, `nrows<=5`) only when the seeded reports are genuinely insufficient
- Do NOT perform cleaning, feature engineering, or modeling work in Stage 1
- Only fall back to a short pandas profiling script if those files are missing or invalid
- Output: `objective_dataset_report.md`
- After writing it, **must** call `step-complete` with `"Objective & Dataset Understanding"`

### Stage 2: Detect Data Issues
- Call `ds-cleaning` with `mode=detect_only`
- Fixed inputs: `objective_dataset_report.md` plus the raw dataset files already identified by Stage 1
- Detect: missing data, type/format inconsistency, duplicates, basic outliers
- Output: `data_issue_report.md`

### Stage 3: Data Cleaning
- Call `ds-cleaning` with `mode=clean_from_issue_report`
- Fixed inputs: `objective_dataset_report.md`, the same raw dataset files from Stage 1, and `data_issue_report.md`
- Clean only issues found in Stage 2
- Output: `data_cleaned.csv`, `data_cleaning_report.md`

### Stage 4: Exploratory Data Analysis
- Call `ds-eda` with `mode=standard`, `max_plots=8`
- Fixed inputs: `data_cleaned.csv` and `data_cleaning_report.md`
- Medium-depth EDA, ~5–8 plots when dataset supports it
- Cover: univariate, bivariate/target views, correlation structure
- Output: `eda_report.md`, `eda_*.png`

### Stage 5: Feature Engineering
- Call `ds-feature-engineering` with `mode=minimal`
- Fixed inputs: `data_cleaned.csv` and `eda_report.md`
- Necessary encoding, scaling, and limited feature creation
- Output: `data_engineered.csv`, `feature_engineering_report.md`

### Stage 6: Baseline Modeling
- Call `ds-modeling` with `mode=baseline_fast`, `max_models=2`, `tuning=off`
- Fixed inputs: `data_engineered.csv`, `feature_engineering_report.md`, and `objective_dataset_report.md`
- Train 1–2 baseline models only
- Output: `baseline_model_report.md`, `baseline_metrics.json`

### Stage 7: Final Report
- Done directly in orchestrator
- Fixed inputs:
  - `objective_dataset_report.md`
  - `data_issue_report.md`
  - `data_cleaning_report.md`
  - `eda_report.md`
  - `feature_engineering_report.md`
  - `baseline_model_report.md`
  - `baseline_metrics.json`
- Final report must explicitly summarize these `.md` files:
  - `objective_dataset_report.md`
  - `data_issue_report.md`
  - `data_cleaning_report.md`
  - `eda_report.md`
  - `feature_engineering_report.md`
  - `baseline_model_report.md`
- Use `baseline_metrics.json` only to pull exact metric values that support the `baseline_model_report.md` summary
- If plots exist, include filenames and what each figure shows
- Output: `final_report.md`

---

## 6. Pre-Finish Checklist

All of these must exist and be valid:
- `objective_dataset_report.md`
- `data_issue_report.md`
- `data_cleaned.csv`
- `data_cleaning_report.md`
- `eda_report.md`
- `feature_engineering_report.md`
- `data_engineered.csv`
- `baseline_model_report.md`
- `baseline_metrics.json`
- `final_report.md`

---

## 7. Performance Tips

- Prefer one script per stage
- Keep reports concise (5–8 bullets)
- Do not run heavy tuning
- Do not exceed the EDA plot cap
- Minimize setup chatter; focus on stage outputs
