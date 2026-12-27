# MUSE

**MUSE: An Interactive Meta-Agent for Understanding and Steering LLM-powered Data Science Systems** (UIST 2026)

Wei-Hao Chen, Weixi Tong, Yuan Tian, Chenglong Wang, Tianyi Zhang

[Paper (ACM DL)](https://dl.acm.org/doi/10.1145/3830398.3830529) · [arXiv](https://arxiv.org/abs/2608.16181)

MUSE sits alongside a data science agent and helps you follow and steer its work:

- **Move between levels of detail.** Each step can be read at five levels, from a stage title (L1) down to the raw code and tool output (L5).
- **Spot suspicious steps.** MUSE flags steps that may not match your intent, explains why, and suggests repairs.
- **Ask and revise in context.** Drag a step into the chat to ask about it, verify it, or change it.

## Repository structure

```
frontend/   React + TypeScript + Vite user interface
backend/    FastAPI server, Claude agent, prompts, skills, and sample datasets
```

## Getting started

### Prerequisites

- [Conda](https://docs.conda.io/en/latest/miniconda.html)
- Node.js 18+
- A [Gemini API key](https://aistudio.google.com/app/apikey)
- Claude access: an [Anthropic API key](https://console.anthropic.com/) or an existing Claude Code login

> **Note:** The agent writes and runs Python and shell commands on your machine. Run MUSE locally, with data you can afford to have modified, and do not expose the backend to the internet.

### 1. Start the backend

```bash
cd backend
conda create -n muse python=3.11 -y
conda activate muse
pip install -r requirements.txt

cp .env.example .env.dev   # then add your API keys, see below
./start.sh
```

#### API keys

MUSE reads its API keys from environment variables. Set them in `backend/.env.dev`, which `start.sh` loads for you:

```bash
GEMINI_API_KEY=your_gemini_api_key
ANTHROPIC_API_KEY=your_anthropic_api_key
CLAUDE_MODEL=claude-haiku-4-5
```

| Variable | Required | Used for |
| --- | --- | --- |
| `GEMINI_API_KEY` | Yes | Turning agent steps into the L2-L5 descriptions |
| `ANTHROPIC_API_KEY` | Only if you are not logged in to Claude Code | Running the Claude agent |
| `CLAUDE_MODEL` | No | Fallback model when the interface does not send one |

If you use your Claude Code login, delete the `ANTHROPIC_API_KEY` line instead of leaving the placeholder.

You can also skip the file and set the variables in your shell before running `./start.sh`:

```bash
export GEMINI_API_KEY=your_gemini_api_key
export ANTHROPIC_API_KEY=your_anthropic_api_key
```

Git ignores `.env.dev`. Do not put real keys in the code or in `.env.example`.

The conda environment must be named `muse`, because the agent runs its code there. The backend runs on http://localhost:8000. If another process is using that port, `start.sh` stops it. The frontend expects port 8000.

### 2. Start the frontend

In a second terminal:

```bash
cd frontend
npm install
npm run dev
```

### 3. Use MUSE

1. Open http://localhost:3000.
2. Pick a sample dataset, such as `titanic_5mb`.
3. Make sure **View Version** is set to **Version 3**, which is the MUSE interface. The other versions are the baselines.
4. Describe your analysis goal in the chat and send it.

To use your own data, put it in a new folder under `backend/dataset/` and reload the page. See [backend/dataset/README.md](backend/dataset/README.md) for the sample datasets. The `*_5mb` versions contain data errors that were added on purpose.

## Citation

If you use MUSE in your research, please cite [our paper](https://dl.acm.org/doi/10.1145/3830398.3830529):

```bibtex
@inproceedings{chen2026muse,
  author    = {Chen, Wei-Hao and Tong, Weixi and Tian, Yuan and Wang, Chenglong and Zhang, Tianyi},
  title     = {{MUSE}: An Interactive Meta-Agent for Understanding and Steering {LLM}-powered Data Science Systems},
  booktitle = {Proceedings of the 39th Annual ACM Symposium on User Interface Software and Technology (UIST '26)},
  year      = {2026},
  location  = {Detroit, MI, USA},
  publisher = {Association for Computing Machinery},
  address   = {New York, NY, USA},
  doi       = {10.1145/3830398.3830529},
  url       = {https://doi.org/10.1145/3830398.3830529}
}
```
