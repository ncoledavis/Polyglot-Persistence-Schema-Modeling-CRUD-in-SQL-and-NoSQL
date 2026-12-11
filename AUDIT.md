# Data Architecture Audit

Audit of the AI-generated schemas and code against the assignment checklist. Each finding names the file and the test that proves it.

## 1. SQL referential integrity

| Check | Result | Evidence |
|---|---|---|
| Real foreign key, not a loose column | Pass. `tasks.project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE` | `db/schema.sql` |
| FK column indexed | Pass. `idx_tasks_project_id`. Postgres does not create this index on its own, and without it joins and cascades scan the whole table. | `db/schema.sql` |
| Cascade rule matches intent | Pass. Tasks have no meaning without a project, so CASCADE rather than RESTRICT. | test "deleting the parent cascades" |
| Orphan insert rejected | Pass. SQLSTATE 23503, constraint `tasks_project_id_fkey`. | test "database rejects an orphan task" |
| Domain rules in the database | Pass. `CHECK` on `status` and on non-blank `name` and `title`. | test "CHECK constraint rejects a bad status" |

## 2. Third normal form

- `projects(id, name, description, created_at, updated_at)`: every non-key column depends only on `id`.
- `tasks(id, project_id, title, status, created_at, updated_at)`: every non-key column depends only on `id`. The project's attributes are not copied into tasks.
- No repeating groups (1NF), no partial dependencies since keys are single columns (2NF), no transitive dependencies (3NF).
- Limit of this model: there is no `users` or `assignees` entity, so no many-to-many relationship is exercised. `status` is a CHECK list rather than a lookup table. Use a lookup table if statuses need to change at runtime.

## 3. NoSQL model and anti-patterns

- Design: one `projects` collection. Each document embeds a `tasks` array. This matches the main read, "a project with all its tasks".
- Anti-pattern avoided: a separate `tasks` collection with a `projectId` reference would need two queries or `$lookup`. The test "read needs exactly one server command" records the commands sent during a GET and asserts the list is `['find']`.
- Writes are atomic per document: `$push` to add a task, `$set` on `tasks.$.status` to change one, `$pull` to remove one. Test "concurrent $push calls lose no sub-items" runs 20 parallel adds and finds all 20.
- Delete cleanup is automatic. Removing the document removes the tasks. No orphans are possible.
- Trade-offs:
  - Documents have a 16 MB limit, so an unbounded task array is a risk. Switch to a referenced `tasks` collection if a project can hold tens of thousands of tasks.
  - Queries across all projects by task attributes (for example "all tasks in progress") are harder than in SQL. Add a multikey index on `tasks.status`, or use a separate collection, if that query becomes common.
  - Mongo enforces no foreign keys. Integrity depends on the `$jsonSchema` validator, which covers shape and enum values (test "validator rejects a bad embedded status").
- Task `updatedAt` and `createdAt` are stored inside each embedded task. Task ids are unique inside their project only by convention (UUIDs), not by an index.

## 4. SQL injection and parameterization

- Every query in `src/repos/sqlRepo.js` uses `$1, $2...` placeholders. Values travel separately from the statement text through `query(text, values)` in `src/db/pg.js`. No string concatenation exists.
- Partial updates use `COALESCE($n, column)` rather than building `SET` clauses from user keys, so a client cannot pick column names.
- Test "SQL injection payload is stored as plain text" sends `x'); DROP TABLE tasks; --` and confirms the table still exists.
- Mongo equivalent: `validate.js` rejects any non-string field, so `{"name": {"$ne": null}}` returns 400 and never reaches a filter. Ids are checked against a UUID regex before use.

## 5. ID generation

- UUIDs are used in both engines, so a record keeps the same id in either store and ids can be created on any node without a coordinating sequence.
- Postgres: `gen_random_uuid()` (v4) in the column default. Mongo: `crypto.randomUUID()` in the app, stored as a string `_id`.
- Trade-offs: random v4 UUID primary keys scatter inserts across the B-tree, which is slower than a sequential `BIGINT` at large scale. UUIDv7 would fix this. Mongo strings use more space than `ObjectId`. Both costs are acceptable at this scale and the cross-engine id consistency is the reason for the choice.
- Auto-increment integers would leak record counts in URLs and collide if the two stores ever sync.

## 6. Issues found and fixed during review

- The Docker bind mount for the schema file failed because the project path contains a `:`. The app now applies `db/schema.sql` at startup (`initSchema`). Every statement is `IF NOT EXISTS`, so repeated runs are safe.
- Mongo task delete first used `modifiedCount`, which also counts the parent's `updatedAt` change even when the task did not exist. It now filters on `tasks._id` and checks `matchedCount`.
- The initial `mongodb@6` dependency had critical advisories in `npm audit`. It was upgraded to 7.10, and `npm audit` reports 0 vulnerabilities.

## 7. Known gaps

- The SQL create-project-plus-task path is two separate statements and not a multi-statement transaction. Each statement is atomic by itself. A transaction becomes necessary if an operation needs to write several rows together.
- No authentication or rate limiting. This is a classroom service and not meant to be exposed publicly.
- No pagination on `GET /projects`.
