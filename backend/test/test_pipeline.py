from pathlib import Path
import asyncio
from claude_agent_sdk import query, ClaudeAgentOptions
from claude_agent_sdk import AssistantMessage, TextBlock, ToolUseBlock, ToolResultBlock, UserMessage, SystemMessage, ResultMessage

async def main():
    options = ClaudeAgentOptions(
        system_prompt="You are an analytical multi-agent system orchestrator. Always output your detailed thinking process (Chain of Thought), the tools you are considering, your step-by-step execution plan, and any related files you are referencing BEFORE giving the final answer.\nCurrently selected dataset: ../dataset/titanic/Titanic-Dataset.csv",
        allowed_tools=["Read", "Write", "Edit", "Bash", "Glob", "Grep", "Skill"],
        permission_mode="acceptEdits",
        cwd=str(Path(__file__).resolve().parents[1] / "claude_working"),
        setting_sources=["user", "project"],
        extra_args={"verbose": None},
        thinking={"type": "adaptive"}
    )
    prompt = "Use the ds-pipeline skill to process the titanic dataset."
    print("Starting pipeline...")
    
    is_finished = False
    loop_count = 0
    
    while not is_finished and loop_count < 10:
        loop_count += 1
        agent_responded = False
        
        async for sdk_msg in query(prompt=prompt, options=options):
            if isinstance(sdk_msg, AssistantMessage):
                for b in sdk_msg.content:
                    if isinstance(b, TextBlock):
                        text = b.text.strip()
                        if text:
                            print(f"\n[Agent]: {text}")
                            agent_responded = True
                            if "Final Report" in text or "pipeline complete" in text.lower() or "modeling & evaluation" in text.lower() and "complete" in text.lower():
                                # We might be finished, but let's just let it naturally end. We'll check at the end of the loop.
                                pass
                    elif isinstance(b, ToolUseBlock):
                        print(f"\n[Tool Use]: {b.name} args={b.input}")
            elif isinstance(sdk_msg, UserMessage):
                for b in sdk_msg.content:
                    if isinstance(b, ToolResultBlock):
                        res = str(b.content)
                        if len(res) > 200:
                            res = res[:200] + "..."
                        clean_res = res.replace('\n', ' ')
                        print(f"[Tool Result]: {clean_res}")
            elif isinstance(sdk_msg, ResultMessage):
                print(f"\n[FINISHED] Turns: {sdk_msg.num_turns}, Tokens: {sdk_msg.usage.get('total_tokens', 'N/A')}")
            elif isinstance(sdk_msg, SystemMessage):
                print(f"System: {sdk_msg.subtype}")
                
        # After the query loop exits, we check if we should continue
        prompt = "Please proceed immediately to the next step in the ds-pipeline. Do not stop until 'Present Final Report' is completed."
        print(f"\n--- Auto-continuing (Loop {loop_count}) ---\n")
        
        # We can set is_finished = True if we detect the end somehow, but for now let's just observe.

if __name__ == "__main__":
    asyncio.run(main())
