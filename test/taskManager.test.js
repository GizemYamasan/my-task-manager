import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { fileURLToPath } from 'node:url';

import { Task, VALID_STATUSES } from '../src/Task.js';
import {
  add,
  addTask,
  list,
  listTasks,
  loadTasks,
  remove,
  removeTask,
  update,
  updateTask,
  saveTasks,
} from '../src/taskManager.js';
import { runCli, formatTasks } from '../src/cli.js';

async function withTempStorage(fn) {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'task-mgr-test-'));
  const filePath = path.join(tempDir, 'tasks.json');
  try {
    await fn(filePath);
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------
// Task Model Tests
// ---------------------------------------------------------------------------

test('Task class validates fields and serializes cleanly', () => {
  const task = new Task({
    id: 1,
    title: '  Write unit tests  ',
    description: '  Cover CRUD and CLI  ',
    status: 'in-progress',
    dueDate: '2026-12-15',
  });

  assert.equal(task.id, 1);
  assert.equal(task.title, 'Write unit tests');
  assert.equal(task.description, 'Cover CRUD and CLI');
  assert.equal(task.status, 'in-progress');
  assert.equal(task.dueDate, '2026-12-15');

  assert.throws(() => new Task({ title: '   ' }), /Task title is required/);
  assert.throws(() => new Task({ title: 123 }), /Task title is required/);
  assert.throws(() => new Task(), /Task title is required/);
  assert.throws(() => new Task({ title: 'Valid', status: 'invalid' }), /Invalid status/);
  assert.throws(
    () => new Task({ title: 'Valid', dueDate: '2026-02-30' }),
    /Invalid calendar date/
  );
});

test('Task class edge cases: date parsing, normalization, defaults, and immutability on failure', () => {
  // Auto-generate UUID when ID is omitted or blank
  const autoIdTask = new Task({ title: 'Auto ID' });
  assert.ok(typeof autoIdTask.id === 'string' && autoIdTask.id.length > 0);
  assert.equal(autoIdTask.status, 'pending');
  assert.equal(autoIdTask.description, '');
  assert.equal(autoIdTask.dueDate, null);

  // Status trimming and case normalization
  const statusTask = new Task({ title: 'Trim Status', status: '  COMPLETED  ' });
  assert.equal(statusTask.status, 'completed');

  // Due date empty strings and nulls normalize to null
  const nullDateTask1 = new Task({ title: 'Date 1', dueDate: '' });
  const nullDateTask2 = new Task({ title: 'Date 2', dueDate: '   ' });
  const nullDateTask3 = new Task({ title: 'Date 3', dueDate: null });
  assert.equal(nullDateTask1.dueDate, null);
  assert.equal(nullDateTask2.dueDate, null);
  assert.equal(nullDateTask3.dueDate, null);

  // Invalid date format checks
  assert.throws(() => new Task({ title: 'Bad date format', dueDate: '12/15/2026' }), /Invalid dueDate format/);
  assert.throws(() => new Task({ title: 'Bad date format', dueDate: '2026-1-5' }), /Invalid dueDate format/);
  assert.throws(() => new Task({ title: 'Bad date format', dueDate: 'not-a-date' }), /Invalid dueDate format/);

  // Leap year edge cases
  const leapValid = new Task({ title: 'Leap Valid', dueDate: '2024-02-29' });
  assert.equal(leapValid.dueDate, '2024-02-29');
  assert.throws(() => new Task({ title: 'Leap Invalid', dueDate: '2025-02-29' }), /Invalid calendar date/);

  // Task.update() leaves original intact when validation fails
  const t = new Task({ title: 'Original', status: 'pending' });
  assert.throws(() => t.update({ status: 'invalid-status' }), /Invalid status/);
  assert.equal(t.status, 'pending');
  assert.equal(t.title, 'Original');

  // Task.update() allows clearing dueDate
  t.update({ dueDate: '2026-12-31' });
  assert.equal(t.dueDate, '2026-12-31');
  t.update({ dueDate: null });
  assert.equal(t.dueDate, null);

  // Task.fromJSON and toJSON
  const json = t.toJSON();
  const reconstructed = Task.fromJSON(json);
  assert.deepEqual(reconstructed.toJSON(), json);
});

test('Task additional boundary cases: blank/null IDs, null description, calendar boundaries, and no-op update', () => {
  // Blank or null IDs fall back to generated UUIDs; numeric ID 0 is preserved
  const emptyIdTask = new Task({ id: '', title: 'Empty ID' });
  const whitespaceIdTask = new Task({ id: '   ', title: 'Whitespace ID' });
  const nullIdTask = new Task({ id: null, title: 'Null ID' });
  const zeroIdTask = new Task({ id: 0, title: 'Zero ID' });

  assert.match(emptyIdTask.id, /^[0-9a-f-]{36}$/i);
  assert.match(whitespaceIdTask.id, /^[0-9a-f-]{36}$/i);
  assert.match(nullIdTask.id, /^[0-9a-f-]{36}$/i);
  assert.equal(zeroIdTask.id, 0);

  // Null or non-string description normalizes cleanly
  const nullDescTask = new Task({ title: 'Null Desc', description: null });
  assert.equal(nullDescTask.description, '');
  const numericDescTask = new Task({ title: 'Num Desc', description: 42 });
  assert.equal(numericDescTask.description, '42');

  // Calendar boundaries: month 0/13, day 0, 30-day months, century leap years, and padded dates
  assert.throws(() => new Task({ title: 'M0', dueDate: '2026-00-10' }), /Invalid calendar date/);
  assert.throws(() => new Task({ title: 'M13', dueDate: '2026-13-01' }), /Invalid calendar date/);
  assert.throws(() => new Task({ title: 'D0', dueDate: '2026-05-00' }), /Invalid calendar date/);
  assert.throws(() => new Task({ title: 'Apr 31', dueDate: '2026-04-31' }), /Invalid calendar date/);
  assert.throws(() => new Task({ title: '1900 non-leap', dueDate: '1900-02-29' }), /Invalid calendar date/);

  const centuryLeap = new Task({ title: '2000 leap', dueDate: '  2000-02-29  ' });
  assert.equal(centuryLeap.dueDate, '2000-02-29');

  // Calling update() with no arguments preserves all fields
  centuryLeap.update();
  assert.equal(centuryLeap.title, '2000 leap');
  assert.equal(centuryLeap.dueDate, '2000-02-29');
});

// ---------------------------------------------------------------------------
// Task Manager CRUD & Storage Tests
// ---------------------------------------------------------------------------

test('CRUD functions persist tasks to JSON file', async () => {
  await withTempStorage(async (filePath) => {
    const t1 = await addTask(
      {
        title: 'Design schema',
        description: 'Define Task properties',
        dueDate: '2026-12-10',
      },
      filePath
    );
    const t2 = await addTask(
      {
        title: 'Build CLI',
        status: 'in-progress',
      },
      filePath
    );

    assert.equal(t1.id, 1);
    assert.equal(t1.status, 'pending');
    assert.equal(t2.id, 2);

    const all = await listTasks({}, filePath);
    assert.equal(all.length, 2);

    const inProgress = await listTasks('in-progress', filePath);
    assert.equal(inProgress.length, 1);
    assert.equal(inProgress[0].title, 'Build CLI');

    const updated = await updateTask(
      1,
      { status: 'completed', description: 'Done!' },
      filePath
    );
    assert.equal(updated.status, 'completed');
    assert.equal(updated.description, 'Done!');

    const reloaded = await loadTasks(filePath);
    assert.equal(reloaded[0].status, 'completed');

    const removed = await removeTask(2, filePath);
    assert.equal(removed.title, 'Build CLI');

    const remaining = await listTasks({}, filePath);
    assert.equal(remaining.length, 1);
    assert.equal(remaining[0].id, 1);
  });
});

test('taskManager error handling and edge cases', async () => {
  await withTempStorage(async (filePath) => {
    // 1. Storage edge case: Empty file returns empty array
    await fs.writeFile(filePath, '', 'utf8');
    const emptyTasks = await loadTasks(filePath);
    assert.deepEqual(emptyTasks, []);

    // 2. Storage edge case: Invalid JSON format throws
    await fs.writeFile(filePath, '{ invalid json', 'utf8');
    await assert.rejects(() => loadTasks(filePath), SyntaxError);

    // 3. Storage edge case: JSON is not an array throws
    await fs.writeFile(filePath, JSON.stringify({ not: 'an array' }), 'utf8');
    await assert.rejects(() => loadTasks(filePath), /Storage file must contain a JSON array/);

    // 4. Storage edge case: Non-existent file returns empty array
    const missingTasks = await loadTasks(path.join(path.dirname(filePath), 'missing.json'));
    assert.deepEqual(missingTasks, []);

    // Reset storage
    await saveTasks([], filePath);

    // 5. Duplicate ID detection
    await addTask({ id: 'custom-1', title: 'Task with custom ID' }, filePath);
    await assert.rejects(
      () => addTask({ id: 'custom-1', title: 'Task with duplicate ID' }, filePath),
      /A task with ID "custom-1" already exists\./
    );

    // 6. removeTask with non-existent ID throws
    await assert.rejects(
      () => removeTask('non-existent-id', filePath),
      /Task with ID "non-existent-id" not found\./
    );

    // 7. updateTask with non-existent ID throws
    await assert.rejects(
      () => updateTask('non-existent-id', { title: 'New Title' }, filePath),
      /Task with ID "non-existent-id" not found\./
    );

    // 8. listTasks filter validation
    await assert.rejects(
      () => listTasks('invalid-status', filePath),
      /Invalid status filter "invalid-status"\./
    );

    // listTasks with object filter syntax
    const filteredByObj = await listTasks({ status: 'pending' }, filePath);
    assert.equal(filteredByObj.length, 1);

    // 9. ID generation after custom or string IDs
    const taskAutoId = await addTask({ title: 'Task with next numeric ID' }, filePath);
    assert.equal(taskAutoId.id, 1);
  });
});

test('taskManager ID monotonicity, type coercion, corrupt entries, nested directories, and aliases', async () => {
  await withTempStorage(async (filePath) => {
    // 1. Whitespace-only file returns empty array
    await fs.writeFile(filePath, '   \n\t  ', 'utf8');
    assert.deepEqual(await loadTasks(filePath), []);

    // 2. Valid JSON array containing invalid task data rejects on load
    await fs.writeFile(filePath, JSON.stringify([{ id: 1, title: '   ' }]), 'utf8');
    await assert.rejects(() => loadTasks(filePath), /Task title is required/);

    // 3. Non-ENOENT filesystem error (reading a directory) is rethrown
    await assert.rejects(() => loadTasks(path.dirname(filePath)), { code: 'EISDIR' });

    // 4. saveTasks creates nested directories automatically
    const nestedPath = path.join(path.dirname(filePath), 'nested', 'deep', 'tasks.json');
    const t1 = await add({ title: 'First' }, nestedPath);
    const t2 = await add({ title: 'Second' }, nestedPath);
    const t3 = await add({ title: 'Third' }, nestedPath);
    assert.deepEqual([t1.id, t2.id, t3.id], [1, 2, 3]);

    // 5. Deleting a middle task does not reuse IDs; next auto-ID increments past max
    await remove('2', nestedPath); // string ID matches numeric ID 2
    const t4 = await add({ title: 'Fourth' }, nestedPath);
    assert.equal(t4.id, 4);

    // 6. Numeric string custom IDs advance auto-ID counter; <= 0 IDs do not break counter
    await add({ id: '10', title: 'String ten' }, nestedPath);
    await add({ id: -5, title: 'Negative ID' }, nestedPath);
    const t11 = await add({ title: 'Eleventh' }, nestedPath);
    assert.equal(t11.id, 11);

    // 7. Cross-type duplicate ID check (number 10 vs string "10")
    await assert.rejects(
      () => addTask({ id: 10, title: 'Numeric ten duplicate' }, nestedPath),
      /A task with ID "10" already exists\./
    );

    // 8. Failed updateTask does not corrupt or overwrite persisted file
    await assert.rejects(
      () => update('1', { title: '' }, nestedPath),
      /Task title is required/
    );
    const persistedFirst = (await list({}, nestedPath)).find((t) => t.id === 1);
    assert.equal(persistedFirst.title, 'First');

    // 9. listTasks handles case/whitespace normalization and empty filters
    await update(1, { status: 'IN-PROGRESS' }, nestedPath);
    const filteredString = await list('  IN-PROGRESS  ', nestedPath);
    const filteredObj = await listTasks({ status: '  in-progress ' }, nestedPath);
    const unfiltered = await listTasks(undefined, nestedPath);
    assert.equal(filteredString.length, 1);
    assert.equal(filteredObj.length, 1);
    assert.equal(unfiltered.length, 6);
  });
});

// ---------------------------------------------------------------------------
// CLI & Formatting Tests
// ---------------------------------------------------------------------------

test('formatTasks helper formats tasks and empty list correctly', () => {
  assert.equal(formatTasks([]), 'No tasks found.');

  const tasks = [
    new Task({ id: 1, title: 'Task 1', status: 'pending', description: 'Desc 1', dueDate: '2026-12-31' }),
    new Task({ id: 2, title: 'Task 2', status: 'completed' }),
  ];

  const formatted = formatTasks(tasks);
  assert.match(formatted, /\[#1\] Task 1 \(pending \| Due: 2026-12-31\)\n   Description: Desc 1/);
  assert.match(formatted, /\[#2\] Task 2 \(completed\)/);
});

test('Interactive readline CLI handles add, list, update, remove, and exit', async () => {
  await withTempStorage(async (filePath) => {
    const input = new PassThrough();
    const output = new PassThrough();
    let captured = '';
    output.on('data', (chunk) => {
      captured += chunk.toString();
    });

    const cliPromise = runCli({ input, output, storagePath: filePath });

    const scriptedLines = [
      '2',                  // Add task
      'Ship release',       // Title
      'Tag v1.0.0',         // Description
      'pending',            // Status
      '2026-12-20',         // Due date
      '3',                  // Update task
      '1',                  // Task ID
      '',                   // Keep title
      'Tag and push v1.0',  // Update description
      'completed',          // Update status
      '',                   // Keep due date
      '1',                  // List tasks
      '',                   // All statuses
      '4',                  // Remove task
      '1',                  // Task ID
      '5',                  // Exit
    ];

    input.end(scriptedLines.join('\n') + '\n');
    await cliPromise;

    assert.match(captured, /Added task #1: "Ship release"/);
    assert.match(captured, /Updated task #1: "Ship release"/);
    assert.match(captured, /\[#1\] Ship release \(completed \| Due: 2026-12-20\)/);
    assert.match(captured, /Description: Tag and push v1\.0/);
    assert.match(captured, /Removed task #1: "Ship release"/);
    assert.match(captured, /Goodbye!/);

    const finalTasks = await listTasks({}, filePath);
    assert.equal(finalTasks.length, 0);
  });
});

test('Interactive readline CLI handles invalid options, errors, updating with "-", and early EOF', async () => {
  await withTempStorage(async (filePath) => {
    // Seed one task
    await addTask({ title: 'Task to update', description: 'Initial desc', dueDate: '2026-12-01' }, filePath);

    const input = new PassThrough();
    const output = new PassThrough();
    let captured = '';
    output.on('data', (chunk) => {
      captured += chunk.toString();
    });

    const cliPromise = runCli({ input, output, storagePath: filePath });

    const scriptedLines = [
      '999',            // Invalid option
      'update',         // Update with text command instead of number
      '999',            // Non-existent task ID
      '3',              // Update task
      '1',              // Task ID
      'Updated Title',  // Change title
      '-',              // Clear description
      '',               // Keep status
      '-',              // Clear due date
      '1',              // List tasks
      'invalid-filter', // Invalid filter causes error catch
      'remove',         // Remove command text
      '999',            // Non-existent task ID removal
      'exit',           // Exit command text
    ];

    input.end(scriptedLines.join('\n') + '\n');
    await cliPromise;

    assert.match(captured, /Invalid option\. Please enter a number between 1 and 5\./);
    assert.match(captured, /Error: Task with ID "999" not found\./);
    assert.match(captured, /Updated task #1: "Updated Title"\./);
    assert.match(captured, /Error: Invalid status filter "invalid-filter"\./);
    assert.match(captured, /Goodbye!/);

    const updatedTask = (await listTasks({}, filePath))[0];
    assert.equal(updatedTask.title, 'Updated Title');
    assert.equal(updatedTask.description, '');
    assert.equal(updatedTask.dueDate, null);
  });
});

test('Interactive readline CLI handles unexpected EOF / stream termination gracefully', async () => {
  await withTempStorage(async (filePath) => {
    // 1. EOF at the main menu prompt
    const input1 = new PassThrough();
    const output1 = new PassThrough();
    let captured1 = '';
    output1.on('data', (chunk) => { captured1 += chunk.toString(); });

    const promise1 = runCli({ input: input1, output: output1, storagePath: filePath });
    input1.end(); // immediate EOF
    await promise1;
    assert.match(captured1, /Goodbye!/);

    // 2. EOF mid-action (e.g. while adding a task)
    const input2 = new PassThrough();
    const output2 = new PassThrough();
    let captured2 = '';
    output2.on('data', (chunk) => { captured2 += chunk.toString(); });

    const promise2 = runCli({ input: input2, output: output2, storagePath: filePath });
    input2.write('2\n'); // choose add
    input2.end();        // EOF before giving title
    await promise2;

    const tasks = await listTasks({}, filePath);
    assert.equal(tasks.length, 0);
  });
});

test('Interactive CLI supports async line-by-line input, word commands, defaults, and validation recovery', async () => {
  await withTempStorage(async (filePath) => {
    const input = new PassThrough();
    const output = new PassThrough();
    let captured = '';

    // Feed each line asynchronously only after the CLI writes a prompt (tests waitingResolve path)
    const steps = [
      { waitFor: 'Choose an option (1-5): ', send: 'add' },
      { waitFor: 'Title: ', send: '   ' }, // invalid blank title (validated when addTask runs)
      { waitFor: 'Description (optional): ', send: '' },
      { waitFor: 'default: pending): ', send: '' },
      { waitFor: 'Due date [YYYY-MM-DD] (optional): ', send: '' },
      { waitFor: 'Choose an option (1-5): ', send: 'add' },
      { waitFor: 'Title: ', send: 'Async Task' },
      { waitFor: 'Description (optional): ', send: '' },
      { waitFor: 'default: pending): ', send: '' }, // defaults to pending
      { waitFor: 'Due date [YYYY-MM-DD] (optional): ', send: '' }, // defaults to null
      { waitFor: 'Choose an option (1-5): ', send: '3' },
      { waitFor: 'Task ID to update: ', send: '1' },
      { waitFor: 'Title [Async Task]: ', send: '' },
      { waitFor: 'Description [none]: ', send: 'Added desc' },
      { waitFor: 'Status [pending]', send: 'in-progress' },
      { waitFor: 'Due date [none] (YYYY-MM-DD): ', send: '2026-12-31' }, // sets non-empty dueDate
      { waitFor: 'Choose an option (1-5): ', send: 'list' },
      { waitFor: 'or Enter for all): ', send: 'in-progress' },
      { waitFor: 'Choose an option (1-5): ', send: 'quit' },
    ];

    let stepIndex = 0;
    let searchOffset = 0;
    output.on('data', (chunk) => {
      captured += chunk.toString();
      if (stepIndex < steps.length) {
        const { waitFor, send } = steps[stepIndex];
        const matchIndex = captured.indexOf(waitFor, searchOffset);
        if (matchIndex !== -1) {
          searchOffset = matchIndex + waitFor.length;
          stepIndex += 1;
          setImmediate(() => {
            input.write(`${send}\n`);
          });
        }
      }
    });

    await runCli({ input, output, storagePath: filePath });

    assert.match(captured, /Error: Task title is required/);
    assert.match(captured, /Added task #1: "Async Task"\./);
    assert.match(captured, /Updated task #1: "Async Task"\./);
    assert.match(captured, /\[#1\] Async Task \(in-progress \| Due: 2026-12-31\)\n   Description: Added desc/);
    assert.match(captured, /Goodbye!/);

    const saved = await listTasks({}, filePath);
    assert.equal(saved.length, 1);
    assert.equal(saved[0].dueDate, '2026-12-31');
    assert.equal(saved[0].status, 'in-progress');
  });
});

test('Interactive CLI exits cleanly on mid-prompt EOF across list, add, update, and remove flows', async () => {
  const scenarios = [
    ['1'],                                   // EOF at list filter prompt
    ['2', 'Title'],                          // EOF at add description
    ['2', 'Title', 'Desc'],                  // EOF at add status
    ['2', 'Title', 'Desc', 'pending'],       // EOF at add due date
    ['3'],                                   // EOF at update ID
    ['3', '1'],                              // EOF at update title
    ['3', '1', ''],                          // EOF at update description
    ['3', '1', '', ''],                      // EOF at update status
    ['3', '1', '', '', ''],                  // EOF at update due date
    ['4'],                                   // EOF at remove ID
  ];

  for (const lines of scenarios) {
    await withTempStorage(async (filePath) => {
      await addTask({ title: 'Seed Task' }, filePath);
      const input = new PassThrough();
      const output = new PassThrough();
      const cliPromise = runCli({ input, output, storagePath: filePath });
      input.end(`${lines.join('\n')}\n`);
      await cliPromise;

      // Seed task remains intact when any flow aborts on EOF
      const tasks = await listTasks({}, filePath);
      assert.equal(tasks.length, 1);
      assert.equal(tasks[0].title, 'Seed Task');
    });
  }
});

test('Direct CLI entrypoint runs as an executable script with a custom storage path', async () => {
  await withTempStorage(async (filePath) => {
    const cliPath = fileURLToPath(new URL('../src/cli.js', import.meta.url));

    const { stdout, code } = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [cliPath, filePath], {
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      let out = '';
      let err = '';
      child.stdout.on('data', (chunk) => { out += chunk.toString(); });
      child.stderr.on('data', (chunk) => { err += chunk.toString(); });
      child.on('error', reject);
      child.on('close', (exitCode) => {
        if (err) {
          reject(new Error(`CLI stderr: ${err}`));
        } else {
          resolve({ stdout: out, code: exitCode });
        }
      });

      child.stdin.end('2\nCLI Spawn Task\n\n\n\n1\n\n5\n');
    });

    assert.equal(code, 0);
    assert.match(stdout, /Added task #1: "CLI Spawn Task"\./);
    assert.match(stdout, /\[#1\] CLI Spawn Task \(pending\)/);
    assert.match(stdout, /Goodbye!/);

    const persisted = await loadTasks(filePath);
    assert.equal(persisted.length, 1);
    assert.equal(persisted[0].title, 'CLI Spawn Task');
  });
});
