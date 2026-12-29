## Obsidian Vault

Context notes live at `/mnt/c/Users/laura/Documents/Obsidian/Threadfire`.

The vault has two directories:
- `human/` — long-form docs for humans and full context reads
- `llm/` — small focused files for efficient context retrieval

Before starting any non-trivial task:
1. Read `llm/INDEX.md` to find the relevant context files
2. Read `llm/tasks-status.md` for current task state
3. Read `llm/gaps.md` to check for known unknowns relevant to this task

## Using context files
- Use `llm/` context files freely when resolving prompts — read the specific
  file(s) relevant to the task rather than re-deriving information from code.
- `llm/INDEX.md` is the entry point; use it to find what to read.
- Prioritize reading Obsidian files over re-deriving information from code. Read code only when necessary to fill gaps or verify assumptions.

## Keeping context files up to date
After every user prompt, update any vault files — `llm/` or `human/` — that are
affected by what was discussed or decided. Keep them current so future prompts
start from accurate context.

## When completing a task
- Update `llm/tasks-status.md` status
- Update `llm/decisions-open.md` if a decision was resolved or a new one surfaced
- Update any other `llm/` or `human/` files whose content changed
- Update `llm/gaps.md` if new unknowns were discovered or existing ones resolved

## Periodic requirements check
After completing any implementation task, re-read `llm/gaps.md` and
`human/requirements.md` and verify:
- Nothing was implemented in a way that contradicts a requirement
- Any requirement just fulfilled is ticked off in `human/requirements.md`
- Any new gaps discovered are added to `llm/gaps.md`

## Wikilinks
Use `[[filename]]` syntax when referencing other vault notes. For files in
subdirectories, use path-qualified links: `[[components/pipeline]]`,
`[[decisions/storage]]`. Do not include the `.md` extension.
