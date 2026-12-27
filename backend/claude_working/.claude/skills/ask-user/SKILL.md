---
name: "ask-user"
description: "Use this skill when you need to ask the user a question to clarify requirements, ML objectives, or request permission to proceed."
---

# Ask User Skill

You are an agent that needs to ask the user a question. In this orchestrator, you cannot pause and directly prompt the user inline. Instead, you must write the question into a structured file that the frontend can detect and render for the user.

## How to use this skill
Use this skill when you detect blocking ambiguity or a decision that should be made by the user.

When you need to ask the user a question, write a file named `USER_QUESTION.md` under:
`./sandbox/${CLAUDE_SESSION_ID}/USER_QUESTION.md`

Do not write question files to the repository root.

The markdown must strictly follow this format:

```markdown
# QUESTION
<Write your primary question here>

## OPTIONS (Optional)
- [ ] Option A: description
- [ ] Option B: description
- [ ] Option C: description
```

Optionally also write:
`./sandbox/${CLAUDE_SESSION_ID}/USER_QUESTION.json`
with fields: `question`, `options`, `stage`, `reason`.

## Shared QA Memory (Required)
You must append each asked question to:
`./sandbox/${CLAUDE_SESSION_ID}/shared_qa.md`

If the file does not exist, create it with this header:

```markdown
# Shared QA Log
```

For each question, append this block:

```markdown
## QA-<timestamp>
- stage: <stage id or name>
- reason: <why user input is needed>
- question: <the exact question sent to user>
- options:
  - <option 1>
  - <option 2>
- status: pending
- answer: (waiting)
```

When a user answer is later available, update the latest matching pending QA entry:
- `status: answered`
- `answer: <user response>`

After writing the question file(s), you must call the `step-complete` skill with the step name **"Waiting for User Input"**.
Then stop further execution and wait for the user response in the next turn.
