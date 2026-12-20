# Repository Agent Rules

## Source of Truth (Read Live, Never Assume)
- Always inspect `@package.json`, `@BACKEND_ARCHITECTURE_PLAN.md`, and existing files in `supabase/` and `backend/` before writing code.
- Never guess library versions, APIs, table names, column names, or environment variables—verify them directly from the codebase or installed `node_modules` types.

## Anti-Hallucination Protocol
1. **Verify Before Editing:** Read the target file and its direct imports before proposing or applying changes.
2. **No Invented APIs or Flags:** If you are unsure of a framework method, CLI flag, or SQL syntax for the installed version, check the local type definitions or run `--help` first.
3. **State Uncertainty Explicitly:** If a requirement is missing from the blueprint or ambiguous in the codebase, stop and ask instead of fabricating a workaround.
4. **Prove It With Commands:** Never claim a task, migration, or fix is complete until you run the real verification command (`typecheck`, `lint`, `test`, or `supabase db lint` / `supabase db reset`) and observe a passing exit code.
5. **Small, Auditable Batches:** Change only the files required for the current milestone. Do not refactor unrelated modules or invent extra abstractions.

## Security Boundaries
- Never commit `.env` files, secrets, or service-role keys.
- Never bypass Row Level Security (RLS) or authorization guards to make a test pass.
