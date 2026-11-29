# Agent instructions

- Always work directly on `main`. Do not create feature branches or pull requests.
- Commit your changes to `main` and push them (`git push origin main`).
- Keep commits small and focused, with a clear message.
- The app calls Gemini on the free tier: keep LLM calls few, sequential, and
  with small outputs (rate limits are low). Back off on 429 errors.
