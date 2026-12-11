# Polyglot Persistence: Projects and Tasks

One REST API and one web page that run the same CRUD operations against PostgreSQL (relational, 3NF) and MongoDB (document, embedded tasks). The `:engine` segment of each URL (`sql` or `mongo`) picks the database, and both return the same JSON shape.

Related files: [AUDIT.md](AUDIT.md) (schema audit), [PROMPTS.md](PROMPTS.md) (prompt log), [DEMO_SCRIPT.md](DEMO_SCRIPT.md) (video script).

## 1. Domain and schemas

**Domain:** a project tracker. A project has many tasks. A task belongs to exactly one project and has a status of `todo`, `in_progress` or `done`. The most common read is "one project with all its tasks".

### Relational model (PostgreSQL 16, 3NF)

```
projects                              tasks
+----------------------------+        +------------------------------------+
| id          UUID  PK       |1      *| id          UUID  PK               |
| name        VARCHAR(200)   |--------| project_id  UUID  FK -> projects.id|
| description TEXT           |        |             ON DELETE CASCADE      |
| created_at  TIMESTAMPTZ    |        | title       VARCHAR(200)           |
| updated_at  TIMESTAMPTZ    |        | status      VARCHAR(20) CHECK      |
+----------------------------+        | created_at, updated_at             |
                                      +------------------------------------+
                                      index: idx_tasks_project_id (project_id)
```

DDL (`db/schema.sql`):

```sql
CREATE TABLE IF NOT EXISTS projects (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name        VARCHAR(200) NOT NULL CHECK (length(btrim(name)) > 0),
    description TEXT NOT NULL DEFAULT '',
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS tasks (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id  UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    title       VARCHAR(200) NOT NULL CHECK (length(btrim(title)) > 0),
    status      VARCHAR(20) NOT NULL DEFAULT 'todo'
                CHECK (status IN ('todo', 'in_progress', 'done')),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_tasks_project_id ON tasks(project_id);
```

### Document model (MongoDB 7)

One `projects` collection. Tasks are embedded, so one `findOne` returns everything. The collection has a `$jsonSchema` validator (see `src/db/mongo.js`).

```json
{
  "_id": "d57f6d31-7e5b-409f-8fe1-ad57f31a9587",
  "name": "Website Redesign",
  "description": "Q1 launch",
  "tasks": [
    {
      "_id": "65cfd69a-884a-435e-aba5-3fc4623656df",
      "title": "Wireframes",
      "status": "done",
      "createdAt": "2026-01-05T15:02:11.000Z",
      "updatedAt": "2026-01-06T09:30:00.000Z"
    },
    {
      "_id": "80a7172f-65e6-48c3-a48a-96aa001c74c5",
      "title": "Build header",
      "status": "todo",
      "createdAt": "2026-01-05T15:03:40.000Z",
      "updatedAt": "2026-01-05T15:03:40.000Z"
    }
  ],
  "createdAt": "2026-01-05T15:00:00.000Z",
  "updatedAt": "2026-01-06T09:30:00.000Z"
}
```

Both engines use UUID ids so a record keeps one identity in either store. Reasoning and trade-offs are in [AUDIT.md](AUDIT.md).

### API

| Method | Path | Success |
|---|---|---|
| POST | `/api/:engine/projects` | 201 |
| GET | `/api/:engine/projects` | 200 |
| GET | `/api/:engine/projects/:id` (project plus tasks) | 200 |
| PATCH | `/api/:engine/projects/:id` | 200 |
| DELETE | `/api/:engine/projects/:id` | 204 |
| POST | `/api/:engine/projects/:id/tasks` | 201 |
| PATCH | `/api/:engine/projects/:id/tasks/:taskId` | 200 |
| DELETE | `/api/:engine/projects/:id/tasks/:taskId` | 204 |

Errors: 400 invalid input or id, 404 missing project, task, engine or route, 500 unexpected.

## 2. Prerequisites and setup

Prerequisites:

- Node.js 20 or newer
- Docker Desktop (running), with Docker Compose v2

Steps:

```bash
git clone <your-repo-url>
cd <repo-folder>
npm install
npm run db:up        # docker compose up -d --wait: Postgres on :5433, MongoDB on :27018
npm start            # http://localhost:3000
```

- **Migrations:** `npm start` (and the test suite) runs `db/schema.sql` automatically. Every statement is `IF NOT EXISTS`, so repeated runs are safe. The Mongo collection and its validator are created on first connection.
- **Seeds:** none. Create data from the UI or the API.
- **Tests:** `npm test` (needs the databases running).
- **Stop:** `npm run db:down`. `npm run db:reset` also deletes the data volumes.
- **Config:** override with `PG_URL`, `MONGO_URL`, `MONGO_DB`, `PORT`. Set `LOG_SQL=0` to silence the SQL log.

Inspect the databases directly:

```bash
docker compose exec postgres psql -U app polyglot
docker compose exec mongo mongosh polyglot
```

Project layout:

- `db/schema.sql`: PostgreSQL DDL.
- `src/db/pg.js`, `src/db/mongo.js`: connections.
- `src/repos/sqlRepo.js`, `src/repos/mongoRepo.js`: the same eight operations per engine.
- `src/app.js`, `src/validate.js`: routes and input validation.
- `public/index.html`: UI with an engine toggle.
- `test/qa.test.js`: automated QA suite (21 tests).

## 3. AI disclosure and prompt appendix

**Tool used:** Kiro (AI assistant in the Kiro IDE). The IDE selects the underlying model automatically, so the exact model name is not recorded. The AI generated the schemas, the API code, the UI, the test suite and the documentation. The prompts below were typed by the student. The full log is in [PROMPTS.md](PROMPTS.md).

**Prompt 1.** The full assignment text, including this template prompt:

```
Act as a senior database architect. I am designing a backend feature for a [Insert Domain, e.g., Task Management System with Projects and Tasks].

I need to implement polyglot persistence to compare relational (SQL) and non-relational (NoSQL) modeling:

Relational Schema (PostgreSQL/MySQL/SQLite):
   - Create normalized (3NF) tables with primary keys, foreign keys, timestamps, and indexes.
   - Ensure proper referential integrity (e.g., ON DELETE CASCADE).

NoSQL Schema (MongoDB/Document Store):
   - Design an idiomatic document model for the exact same domain.
   - Optimize for reading a complete project with its associated tasks in a single query (denormalized or embedded array).

Working Application / CRUD Service (Node.js, Python, or Go):
   - Implement basic CRUD endpoints/methods for both databases:
     * Create a record/document
     * Read by ID and list all records
     * Update an attribute
     * Delete a record

A minimal frontend or test script to execute and verify these operations against both databases.

Provide the SQL DDL statements, NoSQL schema/JSON structure, database connection logic, and CRUD controller code.
```

**Prompt 2.** Answers to the AI's scoping questions:

```
Postgres plus MongoDB in Docker fine
Projects and Tasks fine fine
leave the files uncommitted for you?
```

**Prompt 3.** The video outline (0:00 to 6:30, four sections) with the request:

```
Build me a simple script to read off and the commands i need to do
```

**Prompt 4.** The README requirements for this repository, which produced this file.

### What the AI got right

- Real foreign key with `ON DELETE CASCADE`, plus an index on `tasks.project_id` (Postgres does not create one automatically).
- `CHECK` constraints on `status` and on blank names and titles, so the database enforces them and not only the app.
- Parameterized queries only (`$1, $2`), and `COALESCE` for partial updates so clients can't choose column names.
- Document model with embedded tasks. A project read is one `findOne`, and task changes use atomic `$push`, positional `$set` and `$pull`.
- UUID ids in both engines, and input validation that rejects non-string fields before they reach a Mongo filter.

### What had to be patched

| Problem in the first draft | Fix |
|---|---|
| Mongo task delete checked `modifiedCount`, which also counts the parent's `updatedAt` change. Deleting a task that didn't exist returned success. | Filter on `tasks._id` and check `matchedCount`. |
| `mongodb@6` dependency had critical `npm audit` findings. | Upgraded to `mongodb@7.10`. `npm audit` reports 0 vulnerabilities. |
| Schema mounted into the Postgres container as a bind mount. This failed because the project path contains a `:`. | The app applies `db/schema.sql` at startup (`initSchema`). |
| Test script glob matched a directory and crashed. SQL log lines printed whole 5,000-character values. | Glob changed to `test/*.test.js`. Logged parameters are truncated to 80 characters. |

**Known gaps** (details in [AUDIT.md](AUDIT.md)): creating a project and its tasks is not one SQL transaction. There is no authentication and no pagination. An unbounded embedded task array would hit MongoDB's 16 MB document limit.

## 4. QA test summary

Run `npm test`. Result at last run: **21 passing, 0 failing**. Items marked "Manual" are done by hand during the video and are not yet ticked.

### 1. Relational (SQL) CRUD and integrity

- [x] Create parent and child, then read both back with one join. Test: "create parent + child, read back with one join".
- [x] Update a project and a task, and see the change in the next read. Test: "update is visible in the next read".
- [x] Delete the parent and the child rows cascade-delete. Test: "deleting the parent cascades to child rows".
- [x] Negative: orphan task insert rejected with SQLSTATE 23503 and constraint `tasks_project_id_fkey`. Test: "database rejects an orphan task".
- [x] Negative: the API turns the foreign key error into a 404 and stores nothing. Invalid status is rejected by the CHECK constraint (23514).
- [x] SQL injection string `x'); DROP TABLE tasks; --` is stored as text and the table survives.

### 2. NoSQL (MongoDB) CRUD and documents

- [x] Create a document and read it back with exactly one server command (`find`). Test: "read needs exactly one server command".
- [x] Atomic `$push` of an embedded task and a positional `$set` on an embedded field. Test: "atomic $push of a sub-item...".
- [x] 20 concurrent `$push` calls lose no tasks.
- [x] Delete the document and its embedded tasks go with it. Test: "delete removes the document...".
- [x] Negative: the `$jsonSchema` validator rejects a bad embedded status (error 121). A body like `{"name": {"$ne": null}}` returns 400.

### 3. UI and responsive design

- [ ] Manual: tables and forms render cleanly at desktop width and at about 375 px (DevTools device mode).
- [ ] Manual: an empty name shows the red error box, and a very long name and description wrap without clipping. The UI uses wrapped table cells and `maxlength`, and the API stores 5,000-character text intact (automated test "long text is stored intact").

### 4. Browser console and terminal health

- [x] Automated: on both engines the API returns 400 for empty, oversized or malformed input and bad ids, and 404 for unknown projects, tasks, engines and routes. 201, 200 and 204 are returned on success.
- [x] Automated: after 30 parallel reads, the pg pool has no waiting queries and no checked-out clients (no connection leak).
- [x] Terminal: the server logs every SQL statement with `$1, $2` placeholders and the values listed separately.
- [ ] Manual: DevTools Network tab shows the same 200, 201, 204, 400 and 404 codes while using the UI.
- [ ] Manual: browser console shows no errors.
