import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Task, VALID_STATUSES } from './Task.js';

const DEFAULT_STORAGE_PATH = fileURLToPath(new URL('../tasks.json', import.meta.url));

export async function loadTasks(filePath = DEFAULT_STORAGE_PATH) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    if (raw.trim() === '') {
      return [];
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      throw new Error('Storage file must contain a JSON array of tasks.');
    }
    return parsed.map((item) => Task.fromJSON(item));
  } catch (err) {
    if (err.code === 'ENOENT') {
      return [];
    }
    throw err;
  }
}

export async function saveTasks(tasks, filePath = DEFAULT_STORAGE_PATH) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const serialized = JSON.stringify(tasks.map((task) => task.toJSON()), null, 2) + '\n';
  await fs.writeFile(filePath, serialized, 'utf8');
}

function getNextId(tasks) {
  const maxId = tasks.reduce((max, task) => {
    const numericId = Number(task.id);
    return Number.isInteger(numericId) && numericId > max ? numericId : max;
  }, 0);
  return maxId + 1;
}

export async function addTask(taskData, filePath = DEFAULT_STORAGE_PATH) {
  const tasks = await loadTasks(filePath);
  const id = taskData?.id ?? getNextId(tasks);

  if (tasks.some((t) => String(t.id) === String(id))) {
    throw new Error(`A task with ID "${id}" already exists.`);
  }

  const newTask = new Task({ ...taskData, id });
  tasks.push(newTask);
  await saveTasks(tasks, filePath);
  return newTask;
}

export async function removeTask(id, filePath = DEFAULT_STORAGE_PATH) {
  const tasks = await loadTasks(filePath);
  const index = tasks.findIndex((t) => String(t.id) === String(id));
  if (index === -1) {
    throw new Error(`Task with ID "${id}" not found.`);
  }

  const [removed] = tasks.splice(index, 1);
  await saveTasks(tasks, filePath);
  return removed;
}

export async function updateTask(id, updates, filePath = DEFAULT_STORAGE_PATH) {
  const tasks = await loadTasks(filePath);
  const task = tasks.find((t) => String(t.id) === String(id));
  if (!task) {
    throw new Error(`Task with ID "${id}" not found.`);
  }

  task.update(updates);
  await saveTasks(tasks, filePath);
  return task;
}

export async function listTasks(filter = {}, filePath = DEFAULT_STORAGE_PATH) {
  const tasks = await loadTasks(filePath);
  const statusFilter = typeof filter === 'string' ? filter : filter?.status;

  if (!statusFilter) {
    return tasks;
  }

  const normalized = statusFilter.trim().toLowerCase();
  if (!VALID_STATUSES.includes(normalized)) {
    throw new Error(
      `Invalid status filter "${statusFilter}". Allowed values: ${VALID_STATUSES.join(', ')}.`
    );
  }

  return tasks.filter((t) => t.status === normalized);
}

export {
   DEFAULT_STORAGE_PATH,
  addTask as add,
  removeTask as remove,
  updateTask as update,
  listTasks as list,
};
