import { badRequest } from './errors.js';

export const TASK_STATUSES = ['todo', 'in_progress', 'done'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function assertUuid(value, label = 'id') {
  if (typeof value !== 'string' || !UUID_RE.test(value)) {
    throw badRequest(`${label} must be a valid UUID`);
  }
  return value.toLowerCase();
}

function str(body, key, { required, max, allowEmpty = false }) {
  const v = body[key];
  if (v === undefined) {
    if (required) throw badRequest(`${key} is required`);
    return undefined;
  }
  // Rejects objects such as {"$ne": null} so they never reach a Mongo filter.
  if (typeof v !== 'string') throw badRequest(`${key} must be a string`);
  const t = v.trim();
  if (!allowEmpty && t.length === 0) throw badRequest(`${key} must not be empty`);
  if (t.length > max) throw badRequest(`${key} must be at most ${max} characters`);
  return t;
}

function checkBody(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw badRequest('Request body must be a JSON object');
  }
}

export function projectInput(body, { partial }) {
  checkBody(body);
  const out = {
    name: str(body, 'name', { required: !partial, max: 200 }),
    description: str(body, 'description', { required: false, max: 5000, allowEmpty: true }),
  };
  if (partial && out.name === undefined && out.description === undefined) {
    throw badRequest('Provide at least one of: name, description');
  }
  return out;
}

export function taskInput(body, { partial }) {
  checkBody(body);
  const out = {
    title: str(body, 'title', { required: !partial, max: 200 }),
    status: str(body, 'status', { required: false, max: 20 }),
  };
  if (out.status !== undefined && !TASK_STATUSES.includes(out.status)) {
    throw badRequest(`status must be one of: ${TASK_STATUSES.join(', ')}`);
  }
  if (partial && out.title === undefined && out.status === undefined) {
    throw badRequest('Provide at least one of: title, status');
  }
  return out;
}
