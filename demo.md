```
SQL (PostgreSQL, 3NF)                       NoSQL (MongoDB, one collection)

projects                                    projects
  id           UUID  PK                     {
  name         VARCHAR(200)                   _id: "uuid",
  description  TEXT                           name: "...",
  created_at, updated_at                      description: "...",
      |                                       tasks: [
      | 1                                       { _id: "uuid", title: "...",
      |                                           status: "todo",
      | many  (ON DELETE CASCADE)                 createdAt, updatedAt }
      v                                       ],
tasks                                         createdAt, updatedAt
  id           UUID  PK                     }
  project_id   UUID  FK -> projects.id
  title, status (CHECK), timestamps
  index on project_id
```