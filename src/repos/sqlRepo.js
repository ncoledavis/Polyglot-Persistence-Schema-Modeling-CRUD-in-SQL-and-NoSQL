import { query } from '../db/pg.js';

const FK_VIOLATION = '23503';

const toTask = (r) => ({
  id: r.task_id,
  title: r.title,
  status: r.status,
  createdAt: r.task_created_at,
  updatedAt: r.task_updated_at,
});

const toProject = (r) => ({
  id: r.id,
  name: r.name,
  description: r.description,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export const sqlRepo = {
  async createProject({ name, description = '' }) {
    const { rows } = await query(
      `INSERT INTO projects (name, description) VALUES ($1, $2) RETURNING *`,
      [name, description],
    );
    return { ...toProject(rows[0]), tasks: [] };
  },

  async listProjects() {
    const { rows } = await query(
      `SELECT p.*, count(t.id)::int AS task_count
         FROM projects p LEFT JOIN tasks t ON t.project_id = p.id
        GROUP BY p.id ORDER BY p.created_at DESC`,
    );
    return rows.map((r) => ({ ...toProject(r), taskCount: r.task_count }));
  },

  /** One JOIN query returns the project and all of its tasks. */
  async getProject(id) {
    const { rows } = await query(
      `SELECT p.*, t.id AS task_id, t.title, t.status,
              t.created_at AS task_created_at, t.updated_at AS task_updated_at
         FROM projects p LEFT JOIN tasks t ON t.project_id = p.id
        WHERE p.id = $1 ORDER BY t.created_at`,
      [id],
    );
    if (rows.length === 0) return null;
    return { ...toProject(rows[0]), tasks: rows.filter((r) => r.task_id).map(toTask) };
  },

  async updateProject(id, { name, description }) {
    const { rowCount } = await query(
      `UPDATE projects
          SET name = COALESCE($2, name),
              description = COALESCE($3, description),
              updated_at = now()
        WHERE id = $1`,
      [id, name ?? null, description ?? null],
    );
    return rowCount > 0;
  },

  async deleteProject(id) {
    const { rowCount } = await query(`DELETE FROM projects WHERE id = $1`, [id]);
    return rowCount > 0;
  },

  /**
   * No existence pre-check: the foreign key decides. An unknown project_id
   * makes Postgres raise 23503 and we translate that into "not found".
   */
  async addTask(projectId, { title, status = 'todo' }) {
    try {
      const { rows } = await query(
        `INSERT INTO tasks (project_id, title, status) VALUES ($1, $2, $3)
         RETURNING id AS task_id, title, status,
                   created_at AS task_created_at, updated_at AS task_updated_at`,
        [projectId, title, status],
      );
      return toTask(rows[0]);
    } catch (err) {
      if (err.code === FK_VIOLATION) return null;
      throw err;
    }
  },

  async updateTask(projectId, taskId, { title, status }) {
    const { rows } = await query(
      `UPDATE tasks
          SET title = COALESCE($3, title),
              status = COALESCE($4, status),
              updated_at = now()
        WHERE id = $1 AND project_id = $2
        RETURNING id AS task_id, title, status,
                  created_at AS task_created_at, updated_at AS task_updated_at`,
      [taskId, projectId, title ?? null, status ?? null],
    );
    return rows[0] ? toTask(rows[0]) : null;
  },

  async deleteTask(projectId, taskId) {
    const { rowCount } = await query(
      `DELETE FROM tasks WHERE id = $1 AND project_id = $2`,
      [taskId, projectId],
    );
    return rowCount > 0;
  },
};
