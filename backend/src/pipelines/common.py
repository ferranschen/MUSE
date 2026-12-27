from __future__ import annotations

import asyncio
from dataclasses import dataclass
from typing import Any, Optional


@dataclass
class PipelineState:
    current_session_id: Optional[str] = None
    pipeline_task: Any = None
    muse_task: Any = None
    ws_user_id: Optional[str] = None


async def cancel_pipeline_task(state: PipelineState, logger: Any, reason: str = "") -> None:
    if not state.pipeline_task or state.pipeline_task.done():
        return
    if reason:
        logger.info(reason)
    state.pipeline_task.cancel()
    try:
        await asyncio.wait_for(asyncio.shield(state.pipeline_task), timeout=5.0)
    except (asyncio.CancelledError, asyncio.TimeoutError, Exception):
        pass


async def cancel_muse_task(state: PipelineState, logger: Any, reason: str = "") -> None:
    if not state.muse_task or state.muse_task.done():
        return
    if reason:
        logger.info(reason)
    state.muse_task.cancel()
    try:
        await asyncio.wait_for(asyncio.shield(state.muse_task), timeout=5.0)
    except (asyncio.CancelledError, asyncio.TimeoutError, Exception):
        pass
