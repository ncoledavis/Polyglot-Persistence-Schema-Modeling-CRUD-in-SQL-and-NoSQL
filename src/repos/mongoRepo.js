import { randomUUID } from 'node:crypto';
import { getProjectsCollection } from '../db/mongo.js';

const toTask = (t) => ({
  id: t._id,
  title: t.title,
  status: t.status,
  createdAt: t.createdAt,
  updatedAt: t.updatedAt,
});

const toProject = (d) => ({
  id: d._id,
  name: d.name,
  description: d.description ?? '',
  createdAt: d.createdAt,
  updatedAt: d.updatedAt,
  tasks: (d.tasks ?? []).map(toTask),
});

export const mongoRepo = {
  async createProject({ name, description = '' }) {
    const col = await getProjectsCollection();
    const now = new Date();
    const doc = { _id: randomUUID(), name, description, tasks: [], createdAt: now, updatedAt: now };
    await col.insertOne(doc);
    return toProject(doc);
  },

  async listProjects() {
    const col = await getProjectsCollection();
    const docs = await col
      .aggregate([
        { $sort: { createdAt: -1 } },
        { $project: { name: 1, description: 1, createdAt: 1, updatedAt: 1, taskCount: { $size: '$tasks' } } },
      ])
      .toArray();
    return docs.map((d) => {
      const { tasks, ...p } = toProject(d);
      return { ...p, taskCount: d.taskCount };
    });
  },

  /** One findOne returns the project with all tasks embedded. No join, no second query. */
  async getProject(id) {
    const col = await getProjectsCollection();
    const doc = await col.findOne({ _id: id });
    return doc ? toProject(doc) : null;
  },

  async updateProject(id, { name, description }) {
    const col = await getProjectsCollection();
    const $set = { updatedAt: new Date() };
    if (name !== undefined) $set.name = name;
    if (description !== undefined) $set.description = description;
    const res = await col.updateOne({ _id: id }, { $set });
    return res.matchedCount > 0;
  },

  async deleteProject(id) {
    const col = await getProjectsCollection();
    const res = await col.deleteOne({ _id: id });
    return res.deletedCount > 0;
  },

  /** Atomic $push into the embedded array. */
  async addTask(projectId, { title, status = 'todo' }) {
    const col = await getProjectsCollection();
    const now = new Date();
    const task = { _id: randomUUID(), title, status, createdAt: now, updatedAt: now };
    const res = await col.updateOne(
      { _id: projectId },
      { $push: { tasks: task }, $set: { updatedAt: now } },
    );
    return res.matchedCount > 0 ? toTask(task) : null;
  },

  /** Atomic positional update of one embedded task. */
  async updateTask(projectId, taskId, { title, status }) {
    const col = await getProjectsCollection();
    const now = new Date();
    const $set = { 'tasks.$.updatedAt': now, updatedAt: now };
    if (title !== undefined) $set['tasks.$.title'] = title;
    if (status !== undefined) $set['tasks.$.status'] = status;
    const res = await col.updateOne({ _id: projectId, 'tasks._id': taskId }, { $set });
    if (res.matchedCount === 0) return null;
    const doc = await col.findOne({ _id: projectId });
    return toTask(doc.tasks.find((t) => t._id === taskId));
  },

  async deleteTask(projectId, taskId) {
    const col = await getProjectsCollection();
    const res = await col.updateOne(
      { _id: projectId, 'tasks._id': taskId },
      { $pull: { tasks: { _id: taskId } }, $set: { updatedAt: new Date() } },
    );
    return res.matchedCount > 0;
  },
};
