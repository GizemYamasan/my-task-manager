import crypto from 'node:crypto';

export const VALID_STATUSES = ['pending', 'in-progress', 'completed'];

function normalizeDueDate(dueDate) {
  if (dueDate === undefined || dueDate === null || String(dueDate).trim() === '') {
    return null;
  }

  const trimmed = String(dueDate).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    throw new Error('Invalid dueDate format. Expected YYYY-MM-DD.');
  }

  const [year, month, day] = trimmed.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() + 1 !== month ||
    parsed.getUTCDate() !== day
  ) {
    throw new Error(`Invalid calendar date for dueDate: "${trimmed}".`);
  }

  return trimmed;
}

export class Task {
  constructor({ id, title, description = '', status = 'pending', dueDate = null } = {}) {
    if (typeof title !== 'string' || title.trim() === '') {
      throw new Error('Task title is required and must be a non-empty string.');
    }

    const normalizedStatus = String(status).trim().toLowerCase();
    if (!VALID_STATUSES.includes(normalizedStatus)) {
      throw new Error(
        `Invalid status "${status}". Allowed values: ${VALID_STATUSES.join(', ')}.`
      );
    }

    this.id = id !== undefined && id !== null && String(id).trim() !== ''
      ? id
      : crypto.randomUUID();
    this.title = title.trim();
    this.description = description !== undefined && description !== null
      ? String(description).trim()
      : '';
    this.status = normalizedStatus;
    this.dueDate = normalizeDueDate(dueDate);
  }

  update(fields = {}) {
    const next = new Task({
      id: this.id,
      title: fields.title !== undefined ? fields.title : this.title,
      description: fields.description !== undefined ? fields.description : this.description,
      status: fields.status !== undefined ? fields.status : this.status,
      dueDate: fields.dueDate !== undefined ? fields.dueDate : this.dueDate,
    });

    this.title = next.title;
    this.description = next.description;
    this.status = next.status;
    this.dueDate = next.dueDate;
    return this;
  }

  toJSON() {
    return {
      id: this.id,
      title: this.title,
      description: this.description,
      status: this.status,
      dueDate: this.dueDate,
    };
  }

  static fromJSON(data) {
    return new Task(data);
  }
}
