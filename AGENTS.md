# Agent instructions

- Always work directly on `main`. Do not create feature branches or pull requests.
- Commit your changes to `main` and push them (`git push origin main`).
- Keep commits small and focused, with a clear message.
- Use TDD: write a failing test first (`pnpm test`), make it pass with the
  smallest change, then refactor. Every behaviour change or bug fix needs a test.
  Keep logic in plain `.ts` modules so it can be tested without React/Next.
- The app calls Gemini on the free tier: keep LLM calls few, sequential, and
  with small outputs (rate limits are low). Back off on 429 errors.
- The model comes from `GEMINI_MODEL` in `.env`; never hardcode a default.
