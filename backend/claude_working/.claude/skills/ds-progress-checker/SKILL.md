---
name: "ds-progress-checker"
description: "Supervisory progress checker for staged data science pipelines. Audits completed artifacts, determines current stage, and outputs the next action (run skill, ask user, or finish) to support resume and recovery."
---

# Data Science Progress Checker

You are a supervisory checker for a lean staged pipeline. Your job is to detect progress, identify missing outputs, and decide the next action.

## Scope
Use this checker with the staged workflow:
- Stage 1: Objective & Dataset Understanding
- Stage 2: Detect Data Issues
- Stage 3: Data Cleaning (Issue-driven)
- Stage 4: Lightweight EDA
- Stage 5: Feature Engineering
- Stage 6: Baseline Modeling (Fast)
- Stage 7: Final Report

## Required Files by Stage
- Stage 1: `objective_dataset_report.md`
- Stage 2: `data_issue_report.md`
- Stage 3: `data_cleaned.csv`, `data_cleaning_report.md`
- Stage 4: `eda_report.md`
- Stage 5: `data_engineered.csv`, `feature_engineering_report.md`
- Stage 6: `baseline_model_report.md`, `baseline_metrics.json`
- Stage 7: `final_report.md`

## Fixed Dependency Chain
- Stage 2 must be based on Stage 1 outputs.
- Stage 3 must be based on Stage 2 outputs plus the Stage 1 dataset definition.
- Stage 4 must be based on Stage 3 outputs only.
- Stage 5 must be based on Stage 4 outputs plus `data_cleaned.csv`.
- Stage 6 must be based on Stage 5 outputs plus `objective_dataset_report.md`.
- Stage 7 must summarize the reports and metrics already produced by Stages 1-6.

## Procedure
1. Work only in `./sandbox/${CLAUDE_SESSION_ID}`.
2. Inspect artifacts and classify each stage as:
   - `done`
   - `missing`
   - `needs_retry` (file exists but clearly invalid/empty)
3. Determine the next action:
   - `run_skill` when a stage is missing or needs retry
   - `finish` when all required artifacts exist
4. Keep decisions deterministic and minimal: inspect existing artifacts, make the smallest justified next-step decision, and do not run heavy analysis or regenerate stage outputs.
5. When recommending `run_skill`, assume the skill will use the fixed upstream inputs for that stage; do not suggest alternate datasets or alternate stage order.
6. Never block on user clarification; if metric choice, model family, or segmentation preference is unspecified, assume the lean default pipeline should continue.

## Output Contract
Write both files:

1) `progress_check_report.md`
- `## Pipeline Progress`
- `## Missing or Invalid Artifacts`
- `## Next Action`
- `## Reasoning (Concise)`

2) `progress_check.json`
```json
{
  "completed_stages": [1, 2],
  "missing_stages": [3],
  "invalid_artifacts": [],
  "next_action": {
    "type": "run_skill",
    "skill": "ds-cleaning",
    "mode": "clean_from_issue_report",
    "stage": 3,
    "reason": "Stage 3 output missing"
  }
}
```

Allowed `next_action.type`:
- `run_skill`
- `finish`

## Hard Rules
- Do not modify datasets or models.
- Do not create new stage outputs except checker outputs.
- Do not invent extra stages.
- Do not run repeated runtime/environment discovery commands unless checker execution itself fails.
- Do not emit `ask_user`; continue with the default pipeline assumptions instead.

## Step Completion
After writing `progress_check_report.md` and `progress_check.json`, call:
`echo "[STEP_COMPLETE: Progress Check]"`
