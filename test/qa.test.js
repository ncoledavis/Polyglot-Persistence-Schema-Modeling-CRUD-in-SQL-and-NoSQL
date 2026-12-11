import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { pool, closePg, initSchema } from '../src/db/pg.js';
import { client, closeMongo, getProjectsCollection } from '../src/db/mongo.js';

let server;
let base;

before(async () => {
  await initSchema();
  await getProjectsCollection();
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  server.close();
  await closePg();
  await closeMongo();
});

async function call(method, path, body, raw) {
  const res = await fetch(base + path, {
    method,
    headers: body !== undefined || raw ? { 'Content-Type': 'application/json' } : {},
    body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

describe('1. Relational (PostgreSQL) CRUD and integrity', () => {
  test('create parent + child, read back with one join', async () => {
    const p = await call('POST', '/api/sql/projects', { name: 'SQL project', description: 'd' });
    assert.equal(p.status, 201);
    const t = await call('POST', `/api/sql/projects/${p.body.id}/tasks`, { title: 'T1' });
    assert.equal(t.status, 201);
    assert.equal(t.body.status, 'todo');
    const got = await call('GET', `/api/sql/projects/${p.body.id}`);
    assert.equal(got.status, 200);
    assert.equal(got.body.tasks.length, 1);
    assert.equal(got.body.tasks[0].title, 'T1');
    await call('DELETE', `/api/sql/projects/${p.body.id}`);
  });

  test('update is visible in the next read', async () => {
    const p = await call('POST', '/api/sql/projects', { name: 'Before' });
    const t = await call('POST', `/api/sql/projects/${p.body.id}/tasks`, { title: 'T' });
    assert.equal((await call('PATCH', `/api/sql/projects/${p.body.id}`, { name: 'After' })).status, 200);
    assert.equal((await call('PATCH', `/api/sql/projects/${p.body.id}/tasks/${t.body.id}`, { status: 'done' })).status, 200);
    const got = await call('GET', `/api/sql/projects/${p.body.id}`);
    assert.equal(got.body.name, 'After');
    assert.equal(got.body.tasks[0].status, 'done');
    await call('DELETE', `/api/sql/projects/${p.body.id}`);
  });

  test('deleting the parent cascades to child rows', async () => {
    const p = await call('POST', '/api/sql/projects', { name: 'Cascade' });
    await call('POST', `/api/sql/projects/${p.body.id}/tasks`, { title: 'a' });
    await call('POST', `/api/sql/projects/${p.body.id}/tasks`, { title: 'b' });
    const before = await pool.query('SELECT count(*)::int AS n FROM tasks WHERE project_id = $1', [p.body.id]);
    assert.equal(before.rows[0].n, 2);
    assert.equal((await call('DELETE', `/api/sql/projects/${p.body.id}`)).status, 204);
    const after = await pool.query('SELECT count(*)::int AS n FROM tasks WHERE project_id = $1', [p.body.id]);
    assert.equal(after.rows[0].n, 0);
    assert.equal((await call('GET', `/api/sql/projects/${p.body.id}`)).status, 404);
  });

  test('NEGATIVE: database rejects an orphan task (FK violation 23503)', async () => {
    await assert.rejects(
      pool.query('INSERT INTO tasks (project_id, title) VALUES ($1, $2)', [randomUUID(), 'orphan']),
      (err) => {
        assert.equal(err.code, '23503');
        assert.match(err.constraint, /tasks_project_id_fkey/);
        return true;
      },
    );
  });

  test('NEGATIVE: API maps the FK violation to 404 and stores nothing', async () => {
    const id = randomUUID();
    assert.equal((await call('POST', `/api/sql/projects/${id}/tasks`, { title: 'orphan' })).status, 404);
    const n = await pool.query('SELECT count(*)::int AS n FROM tasks WHERE project_id = $1', [id]);
    assert.equal(n.rows[0].n, 0);
  });

  test('NEGATIVE: CHECK constraint rejects a bad status at the database', async () => {
    const p = await call('POST', '/api/sql/projects', { name: 'Check' });
    await assert.rejects(
      pool.query('INSERT INTO tasks (project_id, title, status) VALUES ($1, $2, $3)', [p.body.id, 'x', 'bogus']),
      (err) => err.code === '23514',
    );
    await call('DELETE', `/api/sql/projects/${p.body.id}`);
  });

  test('SQL injection payload is stored as plain text and the table survives', async () => {
    const evil = "x'); DROP TABLE tasks; --";
    const p = await call('POST', '/api/sql/projects', { name: evil });
    assert.equal(p.status, 201);
    assert.equal((await call('GET', `/api/sql/projects/${p.body.id}`)).body.name, evil);
    await pool.query('SELECT 1 FROM tasks LIMIT 1');
    await call('DELETE', `/api/sql/projects/${p.body.id}`);
  });
});

describe('2. NoSQL (MongoDB) CRUD and document model', () => {
  test('create document; read needs exactly one server command', async () => {
    const p = await call('POST', '/api/mongo/projects', { name: 'Mongo project' });
    assert.equal(p.status, 201);
    await call('POST', `/api/mongo/projects/${p.body.id}/tasks`, { title: 'T1' });
    await call('POST', `/api/mongo/projects/${p.body.id}/tasks`, { title: 'T2' });

    const commands = [];
    const onStart = (e) => commands.push(e.commandName);
    client.on('commandStarted', onStart);
    const got = await call('GET', `/api/mongo/projects/${p.body.id}`);
    client.off('commandStarted', onStart);

    assert.equal(got.body.tasks.length, 2);
    assert.deepEqual(commands, ['find']);
    await call('DELETE', `/api/mongo/projects/${p.body.id}`);
  });

  test('atomic $push of a sub-item and positional $set on an embedded field', async () => {
    const p = await call('POST', '/api/mongo/projects', { name: 'Atomic' });
    const t = await call('POST', `/api/mongo/projects/${p.body.id}/tasks`, { title: 'Embedded' });
    const upd = await call('PATCH', `/api/mongo/projects/${p.body.id}/tasks/${t.body.id}`, { status: 'in_progress' });
    assert.equal(upd.body.status, 'in_progress');
    const got = await call('GET', `/api/mongo/projects/${p.body.id}`);
    assert.equal(got.body.tasks[0].status, 'in_progress');
    assert.equal((await call('DELETE', `/api/mongo/projects/${p.body.id}/tasks/${t.body.id}`)).status, 204);
    assert.equal((await call('GET', `/api/mongo/projects/${p.body.id}`)).body.tasks.length, 0);
    await call('DELETE', `/api/mongo/projects/${p.body.id}`);
  });

  test('concurrent $push calls lose no sub-items', async () => {
    const p = await call('POST', '/api/mongo/projects', { name: 'Concurrent' });
    await Promise.all(
      Array.from({ length: 20 }, (_, i) => call('POST', `/api/mongo/projects/${p.body.id}/tasks`, { title: `t${i}` })),
    );
    assert.equal((await call('GET', `/api/mongo/projects/${p.body.id}`)).body.tasks.length, 20);
    await call('DELETE', `/api/mongo/projects/${p.body.id}`);
  });

  test('delete removes the document and its embedded tasks with it', async () => {
    const p = await call('POST', '/api/mongo/projects', { name: 'Gone' });
    await call('POST', `/api/mongo/projects/${p.body.id}/tasks`, { title: 'x' });
    assert.equal((await call('DELETE', `/api/mongo/projects/${p.body.id}`)).status, 204);
    assert.equal((await call('GET', `/api/mongo/projects/${p.body.id}`)).status, 404);
    const col = await getProjectsCollection();
    assert.equal(await col.countDocuments({ _id: p.body.id }), 0);
  });

  test('NEGATIVE: Mongo $jsonSchema validator rejects a bad embedded status', async () => {
    const col = await getProjectsCollection();
    const now = new Date();
    await assert.rejects(
      col.insertOne({ _id: randomUUID(), name: 'bad', tasks: [{ _id: randomUUID(), title: 't', status: 'bogus' }], createdAt: now, updatedAt: now }),
      (err) => err.code === 121,
    );
  });

  test('NoSQL operator injection in a body field is rejected with 400', async () => {
    assert.equal((await call('POST', '/api/mongo/projects', { name: { $ne: null } })).status, 400);
  });
});

describe('3. HTTP status codes and error handling (both engines)', () => {
  for (const engine of ['sql', 'mongo']) {
    test(`${engine}: 400 empty/invalid input, malformed JSON, bad id`, async () => {
      assert.equal((await call('POST', `/api/${engine}/projects`, { name: '   ' })).status, 400);
      assert.equal((await call('POST', `/api/${engine}/projects`, {})).status, 400);
      assert.equal((await call('POST', `/api/${engine}/projects`, { name: 'x'.repeat(201) })).status, 400);
      assert.equal((await call('POST', `/api/${engine}/projects`, undefined, '{bad json')).status, 400);
      assert.equal((await call('GET', `/api/${engine}/projects/not-a-uuid`)).status, 400);
      const p = await call('POST', `/api/${engine}/projects`, { name: 'ok' });
      assert.equal((await call('POST', `/api/${engine}/projects/${p.body.id}/tasks`, { title: 't', status: 'bogus' })).status, 400);
      assert.equal((await call('PATCH', `/api/${engine}/projects/${p.body.id}`, {})).status, 400);
      await call('DELETE', `/api/${engine}/projects/${p.body.id}`);
    });

    test(`${engine}: 404 for unknown project and task`, async () => {
      const ghost = randomUUID();
      assert.equal((await call('GET', `/api/${engine}/projects/${ghost}`)).status, 404);
      assert.equal((await call('PATCH', `/api/${engine}/projects/${ghost}`, { name: 'x' })).status, 404);
      assert.equal((await call('DELETE', `/api/${engine}/projects/${ghost}`)).status, 404);
      const p = await call('POST', `/api/${engine}/projects`, { name: 'ok' });
      assert.equal((await call('PATCH', `/api/${engine}/projects/${p.body.id}/tasks/${ghost}`, { status: 'done' })).status, 404);
      assert.equal((await call('DELETE', `/api/${engine}/projects/${p.body.id}/tasks/${ghost}`)).status, 404);
      await call('DELETE', `/api/${engine}/projects/${p.body.id}`);
    });

    test(`${engine}: long text is stored intact`, async () => {
      const long = 'w'.repeat(5000);
      const p = await call('POST', `/api/${engine}/projects`, { name: 'long', description: long });
      assert.equal((await call('GET', `/api/${engine}/projects/${p.body.id}`)).body.description.length, 5000);
      await call('DELETE', `/api/${engine}/projects/${p.body.id}`);
    });
  }

  test('404 for unknown engine and unknown route', async () => {
    assert.equal((await call('GET', '/api/oracle/projects')).status, 404);
    assert.equal((await call('GET', '/api/sql/nothing')).status, 404);
  });
});

describe('4. Connection health', () => {
  test('pg pool has no waiting queries and no leaked checked-out clients', async () => {
    await Promise.all(Array.from({ length: 30 }, () => call('GET', '/api/sql/projects')));
    assert.equal(pool.waitingCount, 0);
    assert.equal(pool.totalCount, pool.idleCount);
  });
});
