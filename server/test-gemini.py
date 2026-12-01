import os
from dotenv import load_dotenv
from google import genai

load_dotenv()
client = genai.Client(api_key=os.getenv("GOOGLE_API_KEY"))
model = os.getenv("GEMINI_MODEL", "gemini-3.5-flash")
r = client.models.generate_content(model=model, contents="Say hello in Hindi in one short line.")
print(model, "->", r.text)