import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sqlRepo } from './repos/sqlRepo.js';
import { mongoRepo } from './repos/mongoRepo.js';
import { HttpError, badRequest, notFound } from './errors.js';
import { assertUuid, projectInput, taskInput } from './validate.js';

const repos = { sql: sqlRepo, mongo: mongoRepo };
const publicDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');

export function createApp() {
  const app = express();
  app.use(express.json({ limit: '100kb' }));
  app.use(express.static(publicDir));

  const api = express.Router({ mergeParams: true });

  api.use('/:engine', (req, _res, next) => {
    const repo = repos[req.params.engine];
    if (!repo) return next(notFound(`Unknown engine "${req.params.engine}". Use "sql" or "mongo".`));
    req.repo = repo;
    next();
  });

  const e = '/:engine/projects';

  api.get(e, async (req, res) => res.json(await req.repo.listProjects()));

  api.post(e, async (req, res) => {
    const project = await req.repo.createProject(projectInput(req.body, { partial: false }));
    res.status(201).location(`/api/${req.params.engine}/projects/${project.id}`).json(project);
  });

  api.get(`${e}/:id`, async (req, res) => {
    const project = await req.repo.getProject(assertUuid(req.params.id));
    if (!project) throw notFound('Project not found');
    res.json(project);
  });

  api.patch(`${e}/:id`, async (req, res) => {
    const id = assertUuid(req.params.id);
    const ok = await req.repo.updateProject(id, projectInput(req.body, { partial: true }));
    if (!ok) throw notFound('Project not found');
    res.json(await req.repo.getProject(id));
  });

  api.delete(`${e}/:id`, async (req, res) => {
    const ok = await req.repo.deleteProject(assertUuid(req.params.id));
    if (!ok) throw notFound('Project not found');
    res.status(204).end();
  });

  api.post(`${e}/:id/tasks`, async (req, res) => {
    const task = await req.repo.addTask(assertUuid(req.params.id), taskInput(req.body, { partial: false }));
    if (!task) throw notFound('Project not found');
    res.status(201).json(task);
  });

  api.patch(`${e}/:id/tasks/:taskId`, async (req, res) => {
    const task = await req.repo.updateTask(
      assertUuid(req.params.id),
      assertUuid(req.params.taskId, 'taskId'),
      taskInput(req.body, { partial: true }),
    );
    if (!task) throw notFound('Task not found');
    res.json(task);
  });

  api.delete(`${e}/:id/tasks/:taskId`, async (req, res) => {
    const ok = await req.repo.deleteTask(assertUuid(req.params.id), assertUuid(req.params.taskId, 'taskId'));
    if (!ok) throw notFound('Task not found');
    res.status(204).end();
  });

  app.use('/api', api);
  app.use('/api', (_req, _res, next) => next(notFound('Route not found')));

  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err.type === 'entity.parse.failed') err = badRequest('Malformed JSON body');
    if (err.type === 'entity.too.large') err = badRequest('Request body too large');
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    console.error('[error]', err);
    res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}
