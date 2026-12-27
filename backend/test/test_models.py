import asyncio
import os
from anthropic import AsyncAnthropic

async def check_models():
    client = AsyncAnthropic(api_key=os.environ.get("ANTHROPIC_API_KEY", ""))
    
    # Let's test a few plausible model names for Haiku/Sonnet based on the 4.5/4.6 docs
    candidates = [
        "claude-4-5-haiku-latest",
        "claude-4-5-haiku-20250220",
        "claude-haiku-4-5",
        "claude-3-5-sonnet-20241022",
        "claude-4-6-sonnet-latest"
    ]
    
    for model_name in candidates:
        try:
            print(f"Testing {model_name}...")
            res = await client.messages.create(
                model=model_name,
                max_tokens=10,
                messages=[{"role": "user", "content": "Hi"}]
            )
            print(f"SUCCESS: {model_name} works!")
            return
        except Exception as e:
            print(f"FAILED {model_name}: {e}")

if __name__ == "__main__":
    asyncio.run(check_models())
