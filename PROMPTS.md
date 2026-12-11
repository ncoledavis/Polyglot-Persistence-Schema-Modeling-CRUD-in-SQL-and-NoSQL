# AI Prompt Log

Tool: Kiro (model chosen automatically by the IDE).

## Prompt 1: scope (user)

The full assignment text, as pasted into the chat (Step 1 sample prompt, QA checklist and audit checklist).

## Response 1: plan

Proposed Projects and Tasks, Node and Express, PostgreSQL and MongoDB in Docker, one unified API with an `:engine` path segment, one HTML page, an automated QA test file, and audit and prompt-log docs. Asked three questions: database choice, domain, and whether to commit.

## Prompt 2: decisions (user)

"Postgres plus MongoDB in Docker fine. Projects and Tasks fine. Leave the files uncommitted for you."

## Response 2: generated

`db/schema.sql`, `docker-compose.yml`, `src/` (routes, validation, both repositories, both connections), `public/index.html`, `test/qa.test.js`, `README.md`, `AUDIT.md`.

## Human review and corrections

Fill in your own review notes here before submitting. Issues the review found in the first AI draft are listed in `AUDIT.md` section 6:

1. Schema file bind mount failed on a path containing `:`. Fixed by applying the schema from the app.
2. Mongo task-delete result check was wrong. Fixed to use `matchedCount`.
3. `mongodb@6` dependency had critical audit findings. Upgraded to 7.10.
4. Test script glob and SQL log noise (long values) fixed.
