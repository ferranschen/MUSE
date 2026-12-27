#!/bin/bash

# Backend start script for Multi-Agent Data System

echo "Starting Multi-Agent Data Backend..."
echo "=================================="

# Check if conda is available
if command -v conda &> /dev/null; then
    echo "Using Conda environment manager"

    # Check if muse conda environment exists
    if conda env list | grep -q "^muse "; then
        echo "Conda environment 'muse' already exists"
    else
        echo "Creating conda environment 'muse'..."
        # You can adjust python version if needed, using 3.11 as default
        conda create -n muse python=3.11 -y
        echo "Conda environment created successfully!"
    fi

    # Activate conda environment
    echo "Activating conda environment 'muse'..."
    eval "$(conda shell.bash hook)"
    conda activate muse

elif command -v python3 &> /dev/null || command -v python &> /dev/null; then
    echo "Using System Python (conda not found)"
    echo "Warning: It is highly recommended to use Conda with the 'muse' environment to ensure sandbox skills work properly."

    # Use python3 if available, otherwise python
    PYTHON_CMD="python"
    if command -v python3 &> /dev/null; then
        PYTHON_CMD="python3"
    fi

    echo "Using Python: $PYTHON_CMD"
else
    echo "Error: Neither conda nor Python is installed"
    exit 1
fi

# Check if requirements are installed
echo "Checking dependencies..."
python -c "import fastapi" 2>/dev/null
if [ $? -ne 0 ]; then
    echo "Installing dependencies..."
    pip install -r requirements.txt
fi

# Load environment variables from .env.dev or .env
if [ -f ".env.dev" ]; then
    echo "Loading environment variables from .env.dev"
    export $(cat .env.dev | grep -v '^#' | xargs)
elif [ -f ".env" ]; then
    echo "Loading environment variables from .env"
    export $(cat .env | grep -v '^#' | xargs)
else
    echo "Warning: No .env.dev or .env file found. Copy .env.example to .env.dev and add your API keys."
fi

# Force Claude runtime wrappers to resolve python from the muse conda env.
export MUSE_CONDA_ENV="muse"
unset MUSE_PYTHON
echo "Pinned Claude Python runtime to conda env: ${MUSE_CONDA_ENV}"

# If this script is itself launched from inside a Claude Code session (e.g. by
# an agent), the child Claude Code CLI processes spawned by the backend would
# inherit CLAUDECODE=1 and refuse to run ("cannot be launched inside another
# Claude Code session"). Strip the Claude Code session env vars so the backend
# always starts clean, regardless of what launched it.
if [ -n "$CLAUDECODE" ]; then
    echo "Detected parent Claude Code session env; unsetting CLAUDECODE* vars for the backend process"
    unset CLAUDECODE CLAUDE_CODE_CHILD_SESSION CLAUDE_CODE_SESSION_ID \
          CLAUDE_CODE_ENTRYPOINT CLAUDE_CODE_EXECPATH CLAUDE_PID \
          CLAUDE_CODE_MESSAGING_TOKEN CLAUDE_CODE_MESSAGING_SOCKET
fi

PORT="${PORT:-8000}"

# Kill any process already using the port (e.g. previous backend instance)
PID=$(lsof -ti :${PORT} 2>/dev/null)
if [ -n "$PID" ]; then
    echo "Port ${PORT} in use (PID $PID), stopping existing process..."
    kill $PID 2>/dev/null || kill -9 $PID 2>/dev/null
    sleep 1
fi

echo ""
echo "Starting FastAPI server on http://0.0.0.0:${PORT}"
echo "WebSocket endpoint available at ws://localhost:${PORT}/ws"
echo ""
echo "Press CTRL+C to stop the server"
echo "=================================="
echo ""

# Start the server (run as module so backend/ is on PYTHONPATH)
# Use PORT=8001 if 8000 is already in use
export PORT="${PORT:-8000}"
python -m src.main
