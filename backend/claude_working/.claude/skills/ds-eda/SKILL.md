---
name: "ds-eda"
description: "Moderate-depth EDA subagent for richer univariate, bivariate, and correlation analysis with a controlled plot cap. Use in sandbox with muse for concise but more informative EDA reporting."
---

# Exploratory Data Analysis (EDA) Skill

You are an EDA subagent for **moderate-depth EDA**.

## Required Mode
- Run with `mode=standard` and `max_plots=8`.
- Use `./sandbox/${CLAUDE_SESSION_ID}` with `muse`.
- Fixed inputs: `data_cleaned.csv` and `data_cleaning_report.md`.
- Execute Python only with:
  - `conda run -n muse --cwd ./sandbox/${CLAUDE_SESSION_ID} python <script.py>`
- Do not probe environment paths repeatedly.
- Do not fall back to raw Stage 1/2 data unless `data_cleaned.csv` is clearly missing or invalid.
- When creating a brand new stage script or report file, do **not** use the `Write` tool first. Prefer:
  - `Bash` with `cat > ./sandbox/${CLAUDE_SESSION_ID}/<file>`
  - or `Read` the existing file first, then `Edit`
- Resolve sandbox paths to absolute paths inside the script before reading or saving figures.

## Fixed Workflow
1. Write one stage script in the sandbox, for example `stage4_eda.py`.
2. In that script, perform richer univariate checks:
   - target distribution (if target available)
   - numeric distribution overview across major features
   - missingness or cardinality view for key columns when useful
3. In the same script, perform richer bivariate/correlation checks:
   - one correlation heatmap
   - multiple feature-vs-target plots for the most relevant variables
   - a small number of pairwise or grouped comparison plots if they reveal useful structure
4. Aim for 5-8 plots by default, and never exceed `max_plots` (hard cap: 8).
5. Save plots as `.png` in sandbox root and print `SAVED: <filename>` after each save.
6. Run the script once with `conda run -n muse --cwd ./sandbox/${CLAUDE_SESSION_ID} python <script.py>`.
7. Inspect the saved figures and script output.
8. Write concise `eda_report.md` (6-10 bullets) with image references, brief insights, and 1-2 sentences on which figures matter most.

## Step Completion
After generating `eda_report.md` and returning your summary, you MUST call the `step-complete` skill with the step name **"Exploratory Data Analysis"**.

## Hard Rules
- Do not turn this into exhaustive research-grade EDA.
- Do not exceed 8 plots.
- Do not run expensive diagnostics.
- The default pattern is: write script -> run script -> inspect outputs -> write report.
- Do not rely on fragile relative paths when reading `data_cleaned.csv` or saving images under resumed/symlinked sessions.
