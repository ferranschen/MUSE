import asyncio
import os
from anthropic import AsyncAnthropic

async def test_translations():
    prompt = """
Please translate the following text into 3 levels: Strategy, Tactics, and Operations.
Output roughly 50 words each. Do not output JSON.
Here is the text: "The agent loaded the titanic dataset using pandas and performed dropping of NA rows, then outputted the info."
"""
    try:
        print("Testing basic translation API call...", flush=True)
        # Assuming ANTHROPIC_API_KEY is in the environment
        client = AsyncAnthropic(api_key=os.environ.get("ANTHROPIC_API_KEY", "YOUR_API_KEY_HERE"))
        res = await client.messages.create(
            model="claude-3-5-haiku-latest",
            max_tokens=1024,
            messages=[{"role": "user", "content": prompt}]
        )
        output = res.content[0].text.strip()
        print("Translation successful. Length:", len(output))
        print("Output snippet:", output[:100], "...")
        print("API integration is stable.")
    except Exception as e:
        print("Translation test failed:", type(e).__name__, "-", e)

if __name__ == "__main__":
    asyncio.run(test_translations())
