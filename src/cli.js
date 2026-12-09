#!/usr/bin/env node
import fs from 'node:fs';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { VALID_STATUSES } from './Task.js';
import {
  DEFAULT_STORAGE_PATH,
  addTask,
  listTasks,
  removeTask,
  updateTask,
} from './taskManager.js';

function createPrompter(input, output) {
  const rl = readline.createInterface({ input, output });
  const lineQueue = [];
  let waitingResolve = null;
  let closed = false;

  rl.on('line', (line) => {
    if (waitingResolve) {
      const resolve = waitingResolve;
      waitingResolve = null;
      resolve(line);
    } else {
      lineQueue.push(line);
    }
  });

  rl.on('close', () => {
    closed = true;
    if (waitingResolve) {
      const resolve = waitingResolve;
      waitingResolve = null;
      resolve(null);
    }
  });

  return {
    async question(promptText) {
      if (closed && lineQueue.length === 0) {
        return null;
      }
      output.write(promptText);
      if (lineQueue.length > 0) {
        return lineQueue.shift();
      }
      if (closed) {
        return null;
      }
      return new Promise((resolve) => {
        waitingResolve = resolve;
      });
    },
    close() {
      closed = true;
      rl.close();
    },
  };
}

export function formatTasks(tasks) {
  if (tasks.length === 0) {
    return 'No tasks found.';
  }

  return tasks
    .map((task) => {
      const due = task.dueDate ? ` | Due: ${task.dueDate}` : '';
      const desc = task.description ? `\n   Description: ${task.description}` : '';
      return `[#${task.id}] ${task.title} (${task.status}${due})${desc}`;
    })
    .join('\n');
}

const MENU_TEXT = `
=== Task Manager ===
1. List tasks
2. Add task
3. Update task
4. Remove task
5. Exit
`;

export async function runCli({
  input = process.stdin,
  output = process.stdout,
  storagePath = DEFAULT_STORAGE_PATH,
} = {}) {
  const prompter = createPrompter(input, output);
  const println = (msg = '') => output.write(`${msg}\n`);

  try {
    while (true) {
      println(MENU_TEXT.trimEnd());
      const rawChoice = await prompter.question('Choose an option (1-5): ');
      if (rawChoice === null) {
        println('\nGoodbye!');
        break;
      }

      const choice = rawChoice.trim().toLowerCase();

      try {
        if (choice === '1' || choice === 'list') {
          const filterInput = await prompter.question(
            `Filter by status (${VALID_STATUSES.join(' / ')}, or Enter for all): `
          );
          if (filterInput === null) break;

          const tasks = await listTasks(filterInput.trim(), storagePath);
          println(`\n${formatTasks(tasks)}`);
        } else if (choice === '2' || choice === 'add') {
          const title = await prompter.question('Title: ');
          if (title === null) break;

          const description = await prompter.question('Description (optional): ');
          if (description === null) break;

          const statusInput = await prompter.question(
            `Status [${VALID_STATUSES.join(' | ')}] (default: pending): `
          );
          if (statusInput === null) break;

          const dueDateInput = await prompter.question('Due date [YYYY-MM-DD] (optional): ');
          if (dueDateInput === null) break;

          const created = await addTask(
            {
              title,
              description,
              status: statusInput.trim() || 'pending',
              dueDate: dueDateInput.trim() || null,
            },
            storagePath
          );
          println(`Added task #${created.id}: "${created.title}".`);
        } else if (choice === '3' || choice === 'update') {
          const idInput = await prompter.question('Task ID to update: ');
          if (idInput === null) break;

          const allTasks = await listTasks({}, storagePath);
          const existing = allTasks.find((t) => String(t.id) === idInput.trim());
          if (!existing) {
            println(`Error: Task with ID "${idInput.trim()}" not found.`);
            continue;
          }

          println('Press Enter to keep the current value, or "-" to clear optional fields.');

          const titleInput = await prompter.question(`Title [${existing.title}]: `);
          if (titleInput === null) break;

          const descInput = await prompter.question(
            `Description [${existing.description || 'none'}]: `
          );
          if (descInput === null) break;

          const statusInput = await prompter.question(
            `Status [${existing.status}] (${VALID_STATUSES.join(' | ')}): `
          );
          if (statusInput === null) break;

          const dueInput = await prompter.question(
            `Due date [${existing.dueDate || 'none'}] (YYYY-MM-DD): `
          );
          if (dueInput === null) break;

          const updates = {};
          if (titleInput.trim() !== '') {
            updates.title = titleInput;
          }
          if (descInput.trim() === '-') {
            updates.description = '';
          } else if (descInput.trim() !== '') {
            updates.description = descInput;
          }
          if (statusInput.trim() !== '') {
            updates.status = statusInput;
          }
          if (dueInput.trim() === '-') {
            updates.dueDate = null;
          } else if (dueInput.trim() !== '') {
            updates.dueDate = dueInput;
          }

          const updated = await updateTask(existing.id, updates, storagePath);
          println(`Updated task #${updated.id}: "${updated.title}".`);
        } else if (choice === '4' || choice === 'remove') {
          const idInput = await prompter.question('Task ID to remove: ');
          if (idInput === null) break;

          const removed = await removeTask(idInput.trim(), storagePath);
          println(`Removed task #${removed.id}: "${removed.title}".`);
        } else if (choice === '5' || choice === 'exit' || choice === 'quit') {
          println('Goodbye!');
          break;
        } else {
          println('Invalid option. Please enter a number between 1 and 5.');
        }
      } catch (err) {
        println(`Error: ${err.message}`);
      }
    }
  } finally {
    prompter.close();
  }
}

const isDirectRun =
  process.argv[1] &&
  fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));

if (isDirectRun) {
  const customPath = process.argv[2] || DEFAULT_STORAGE_PATH;
  runCli({ storagePath: customPath });
}
