---
name: "step-complete"
description: "Call this skill to mark the end of a major work phase (e.g. Data Loading, Data Cleaning, EDA, Modeling). Do NOT call it after every single tool use - only after a meaningful, self-contained phase is finished."
---
# Step Complete

When you finish a major step, run this bash command:

```bash
echo "[STEP_COMPLETE: <Step Name>]"
```

Replace `<Step Name>` with a short description (e.g. "Data Cleaning", "Feature Engineering").

Hard rules:
- Use the plain step name only.
- Do not include prefixes like `Stage 1:`, `Step 2:`, numbering, or extra commentary.
- Correct: `Objective & Dataset Understanding`
- Incorrect: `Stage 1: Objective & Dataset Understanding`
