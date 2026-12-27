import asyncio
from claude_agent_sdk import query, ClaudeAgentOptions
import sys

async def main():
    print("Testing query...")
    
    def on_stderr(line):
        print(f"STDERR: {line}", file=sys.stderr)

    options = ClaudeAgentOptions(
        stderr=on_stderr
    )

    try:
        async for msg in query(prompt="Just reply with OK.", options=options):
            print("Received a message type:", type(msg))
    except Exception as e:
        print(f"Exception: {type(e).__name__} - {e}")

if __name__ == "__main__":
    asyncio.run(main())
