# my-task-manager

[![CI](https://github.com/GizemYamasan/my-task-manager/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/GizemYamasan/my-task-manager/actions/workflows/ci.yml)

A lightweight, zero-dependency CLI task manager and Node.js library with JSON file persistence. Built with native ES modules, `node:readline`, and the built-in `node:test` runner.

## Features

- **Interactive CLI** — Menu-driven terminal interface supporting both numbered options (`1`–`5`) and text commands (`list`, `add`, `update`, `remove`, `exit` / `quit`).
- **JSON Persistence** — Automatically reads and writes tasks to `tasks.json` (or any custom file path), creating parent directories as needed and gracefully handling missing or empty storage files.
- **Strict Validation** — Validates non-empty titles, allowed statuses (`pending`, `in-progress`, `completed`), and real calendar dates in `YYYY-MM-DD` format (including leap-year checks).
- **Atomic Updates** — Task updates validate all incoming fields before mutating state or writing to disk, leaving existing data untouched if validation fails.
- **Flexible IDs** — Automatically assigns sequential numeric IDs via `addTask()`, while supporting custom IDs, duplicate-ID detection, and UUID fallback on standalone `Task` instances.
- **Zero Dependencies** — Runs entirely on standard Node.js built-ins (`>=18.0.0`).

---

## Installation

### Prerequisites

- **Node.js** `>=18.0.0`

### Setup

```bash
git clone <repository-url>
cd my-task-manager
```

No `npm install` step is required since there are no external dependencies.

To expose the `task-manager` command globally on your machine (optional):

```bash
npm link
```

### Running Tests

```bash
# Run the unit and CLI integration test suite
npm test

# Run tests with coverage metrics
node --test --experimental-test-coverage
```

---

## CLI Usage

Start the interactive CLI using the default `./tasks.json` storage file:

```bash
npm start
# or directly:
node src/cli.js
```

Pass a custom JSON file path as the first argument to use a separate task list:

```bash
node src/cli.js ./work-tasks.json
# or, if linked via npm link:
task-manager ./work-tasks.json
```

### Interactive Commands

At the main prompt (`Choose an option (1-5):`), you can enter either the menu number or command alias:

| Option | Command Aliases | Description |
| :--- | :--- | :--- |
| `1` | `list` | List all tasks or filter by status (`pending`, `in-progress`, `completed`) |
| `2` | `add` | Create a new task with optional description, status, and `YYYY-MM-DD` due date |
| `3` | `update` | Update an existing task by ID (`Enter` keeps current value, `-` clears optional fields) |
| `4` | `remove` | Delete a task by ID |
| `5` | `exit`, `quit` | Close the CLI (`Ctrl+D` / EOF also exits cleanly) |

### Sample CLI Session

```text
=== Task Manager ===
1. List tasks
2. Add task
3. Update task
4. Remove task
5. Exit
Choose an option (1-5): 2
Title: Ship v1.0 release
Description (optional): Tag release and publish changelog
Status [pending | in-progress | completed] (default: pending): in-progress
Due date [YYYY-MM-DD] (optional): 2026-12-20
Added task #1: "Ship v1.0 release".

=== Task Manager ===
1. List tasks
2. Add task
3. Update task
4. Remove task
5. Exit
Choose an option (1-5): 1
Filter by status (pending / in-progress / completed, or Enter for all): 

[#1] Ship v1.0 release (in-progress | Due: 2026-12-20)
   Description: Tag release and publish changelog

=== Task Manager ===
1. List tasks
2. Add task
3. Update task
4. Remove task
5. Exit
Choose an option (1-5): 3
Task ID to update: 1
Press Enter to keep the current value, or "-" to clear optional fields.
Title [Ship v1.0 release]: 
Description [Tag release and publish changelog]: -
Status [in-progress] (pending | in-progress | completed): completed
Due date [2026-12-20] (YYYY-MM-DD): 
Updated task #1: "Ship v1.0 release".

=== Task Manager ===
1. List tasks
2. Add task
3. Update task
4. Remove task
5. Exit
Choose an option (1-5): 5
Goodbye!
```

### Persisted JSON Format (`tasks.json`)

```json
[
  {
    "id": 1,
    "title": "Ship v1.0 release",
    "description": "",
    "status": "completed",
    "dueDate": "2026-12-20"
  }
]
```

---

## API Documentation

You can import the task manager functions, `Task` model, and CLI helpers directly in ES module scripts.

### Quick Programmatic Example

```js
import { addTask, listTasks, updateTask, removeTask } from './src/taskManager.js';
import { formatTasks } from './src/cli.js';

const storagePath = './my-tasks.json';

// Create tasks
await addTask(
  { title: 'Write API docs', description: 'Document all exports', dueDate: '2026-12-15' },
  storagePath
);
await addTask({ title: 'Run test suite', status: 'in-progress' }, storagePath);

// Update a task
await updateTask(1, { status: 'completed' }, storagePath);

// List tasks (all or filtered by status)
const completed = await listTasks('completed', storagePath);
console.log(formatTasks(completed));
// Output:
// [#1] Write API docs (completed | Due: 2026-12-15)
//    Description: Document all exports

// Remove a task
await removeTask(2, storagePath);
```

---

### `src/taskManager.js` (Package Entrypoint)

All storage and CRUD functions are asynchronous and default `filePath` to `DEFAULT_STORAGE_PATH` (`<project-root>/tasks.json`).

#### `DEFAULT_STORAGE_PATH`
- **Type:** `string`
- Absolute path to the default `tasks.json` file in the project root.

#### `addTask(taskData, filePath?)` *(alias: `add`)*
Creates, validates, and persists a new `Task`.
- **`taskData`** `object`
  - `title` `string` *(required)* — Non-empty task title (trimmed).
  - `description` `string` *(optional, default `""`)* — Task details (trimmed).
  - `status` `'pending' | 'in-progress' | 'completed'` *(optional, default `'pending'`)* — Case-insensitive status.
  - `dueDate` `string | null` *(optional, default `null`)* — Valid calendar date in `YYYY-MM-DD` format, or `null`/`""`.
  - `id` `number | string` *(optional)* — Custom ID. Defaults to `maxNumericId + 1`.
- **`filePath`** `string` *(optional)* — Path to JSON storage file.
- **Returns:** `Promise<Task>`
- **Throws:** `Error` if `id` already exists or task validation fails.

#### `listTasks(filter?, filePath?)` *(alias: `list`)*
Loads tasks from storage with optional status filtering.
- **`filter`** `string | { status?: string }` *(optional, default `{}`)* — Pass a status string (e.g., `'in-progress'`) or filter object (`{ status: 'completed' }`). Omit or pass `""`/`{}` to return all tasks.
- **`filePath`** `string` *(optional)* — Path to JSON storage file.
- **Returns:** `Promise<Task[]>`
- **Throws:** `Error` if a provided status filter is not one of `VALID_STATUSES`.

#### `updateTask(id, updates, filePath?)` *(alias: `update`)*
Updates fields on an existing task by ID (matched via string comparison, e.g., `1` matches `"1"`) and saves to disk.
- **`id`** `number | string` — ID of the task to update.
- **`updates`** `{ title?: string, description?: string, status?: string, dueDate?: string | null }` — Fields to modify.
- **`filePath`** `string` *(optional)* — Path to JSON storage file.
- **Returns:** `Promise<Task>` — The updated `Task` instance.
- **Throws:** `Error` if no task matches `id` or if any updated field is invalid.

#### `removeTask(id, filePath?)` *(alias: `remove`)*
Removes a task by ID and saves the remaining list to disk.
- **`id`** `number | string` — ID of the task to remove.
- **`filePath`** `string` *(optional)* — Path to JSON storage file.
- **Returns:** `Promise<Task>` — The removed `Task` instance.
- **Throws:** `Error` if no task matches `id`.

#### `loadTasks(filePath?)`
Reads and deserializes tasks from a JSON file.
- **Returns:** `Promise<Task[]>` — Returns `[]` if the file does not exist (`ENOENT`) or is empty/whitespace-only.
- **Throws:** `SyntaxError` on malformed JSON, `Error` if root JSON is not an array or contains invalid task records, or filesystem errors (e.g., `EISDIR`).

#### `saveTasks(tasks, filePath?)`
Serializes an array of `Task` instances to pretty-printed JSON (`2`-space indentation) and creates parent directories recursively if needed.
- **`tasks`** `Task[]`
- **`filePath`** `string` *(optional)*
- **Returns:** `Promise<void>`

---

### `src/Task.js`

#### `VALID_STATUSES`
- **Type:** `string[]`
- Value: `['pending', 'in-progress', 'completed']`

#### `class Task`
- **`new Task({ id, title, description = '', status = 'pending', dueDate = null })`**
  - Validates and normalizes all fields. Generates a `crypto.randomUUID()` when `id` is omitted, `null`, or blank.
- **`task.update(fields = {})`**
  - Atomically validates and applies partial updates (`title`, `description`, `status`, `dueDate`). Returns `this`. If validation fails, throws an `Error` without mutating the instance.
- **`task.toJSON()`**
  - Returns a plain serializable object `{ id, title, description, status, dueDate }`.
- **`Task.fromJSON(data)`**
  - Static factory that constructs and validates a `Task` instance from plain object data.

---

### `src/cli.js`

#### `runCli({ input = process.stdin, output = process.stdout, storagePath = DEFAULT_STORAGE_PATH }?)`
Starts the interactive menu loop using custom readable/writable streams (useful for programmatic embedding or testing).
- **Returns:** `Promise<void>` — Resolves when the user selects Exit (`5` / `exit` / `quit`) or when `input` closes.

#### `formatTasks(tasks)`
Formats an array of `Task` instances into a human-readable multi-line string.
- **`tasks`** `Task[]`
- **Returns:** `string` — Formatted task lines, or `'No tasks found.'` when `tasks` is empty.
