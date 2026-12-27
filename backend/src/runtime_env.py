from __future__ import annotations

import os
import stat
import subprocess
import sys

_BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
_RUNTIME_ROOT = os.path.join(_BACKEND_DIR, "claude_working", ".muse_runtime")
_WRAPPER_DIR = os.path.join(_RUNTIME_ROOT, "bin")
_MUSE_ENV_NAME = os.environ.get("MUSE_CONDA_ENV", "muse")
_RESOLVED_MUSE_PYTHON: str | None = None


def _resolve_muse_python() -> str:
    global _RESOLVED_MUSE_PYTHON
    if _RESOLVED_MUSE_PYTHON:
        return _RESOLVED_MUSE_PYTHON
    override = os.environ.get("MUSE_PYTHON", "").strip()
    if override:
        _RESOLVED_MUSE_PYTHON = override
        return override
    try:
        result = subprocess.run(
            ["conda", "run", "-n", _MUSE_ENV_NAME, "python", "-c", "import sys; print(sys.executable)"],
            capture_output=True,
            text=True,
            timeout=20,
            check=False,
        )
        resolved = (result.stdout or "").strip()
        if result.returncode == 0 and resolved:
            _RESOLVED_MUSE_PYTHON = resolved
            return resolved
    except Exception:
        pass
    _RESOLVED_MUSE_PYTHON = sys.executable
    return _RESOLVED_MUSE_PYTHON


def _write_wrapper(path: str, target: str) -> None:
    python_target = _resolve_muse_python()
    if python_target.startswith("conda run "):
        if target == "python":
            content = "#!/bin/sh\n" f"exec {python_target} \"$@\"\n"
        else:
            content = "#!/bin/sh\n" f"exec {python_target} -m pip \"$@\"\n"
    else:
        if target == "python":
            exec_target = f'"{python_target}"'
        else:
            exec_target = f'"{python_target}" -m pip'
        content = "#!/bin/sh\n" f"exec {exec_target} \"$@\"\n"
    os.makedirs(os.path.dirname(path), exist_ok=True)
    if os.path.exists(path):
        with open(path, "r", encoding="utf-8") as handle:
            if handle.read() == content:
                return
    with open(path, "w", encoding="utf-8") as handle:
        handle.write(content)
    os.chmod(
        path,
        stat.S_IRUSR | stat.S_IWUSR | stat.S_IXUSR | stat.S_IRGRP | stat.S_IXGRP | stat.S_IROTH | stat.S_IXOTH,
    )


def _write_text_file(path: str, content: str) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    if os.path.exists(path):
        with open(path, "r", encoding="utf-8") as handle:
            if handle.read() == content:
                return
    with open(path, "w", encoding="utf-8") as handle:
        handle.write(content)


def _shell_init_script() -> str:
    python_target = _resolve_muse_python()
    if python_target.startswith("conda run "):
        python_call = python_target
        pip_call = f"{python_target} -m pip"
    else:
        python_call = f'"{python_target}"'
        pip_call = f'"{python_target}" -m pip'
    return (
        f'export PATH="{_WRAPPER_DIR}:$PATH"\n'
        f'python() {{ {python_call} "$@"; }}\n'
        f'python3() {{ {python_call} "$@"; }}\n'
        f'pip() {{ {pip_call} "$@"; }}\n'
        f'pip3() {{ {pip_call} "$@"; }}\n'
    )


def ensure_muse_runtime_wrappers() -> str:
    _write_wrapper(os.path.join(_WRAPPER_DIR, "python"), "python")
    _write_wrapper(os.path.join(_WRAPPER_DIR, "python3"), "python")
    _write_wrapper(os.path.join(_WRAPPER_DIR, "pip"), "python -m pip")
    _write_wrapper(os.path.join(_WRAPPER_DIR, "pip3"), "python -m pip")
    shell_init = _shell_init_script()
    _write_text_file(os.path.join(_RUNTIME_ROOT, ".zshenv"), shell_init)
    _write_text_file(os.path.join(_RUNTIME_ROOT, "bash_env.sh"), shell_init)
    return _WRAPPER_DIR


def build_muse_agent_env() -> dict[str, str]:
    wrapper_dir = ensure_muse_runtime_wrappers()
    env = os.environ.copy()
    current_path = env.get("PATH", "")
    env["PATH"] = f"{wrapper_dir}:{current_path}" if current_path else wrapper_dir
    env["ZDOTDIR"] = _RUNTIME_ROOT
    env["BASH_ENV"] = os.path.join(_RUNTIME_ROOT, "bash_env.sh")
    return env
