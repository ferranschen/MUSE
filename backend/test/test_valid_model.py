import os
import asyncio
import anthropic

async def test_model():
    api_key = os.environ.get("ANTHROPIC_API_KEY", "")
    client = anthropic.AsyncAnthropic(api_key=api_key)
    
    model_name = "claude-haiku-4-5-20251001"
    print(f"Testing model: {model_name}...")
    
    try:
        message = await client.messages.create(
            model=model_name,
            max_tokens=10,
            messages=[{"role": "user", "content": "Hello"}]
        )
        print("Success!")
        print(message.content[0].text)
    except Exception as e:
        print(f"Error: {e}")

if __name__ == "__main__":
    asyncio.run(test_model())
