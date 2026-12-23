import type { CalendarEvent, Category, Layout, Meta, MissedSession, Project, Reminder, Session, Slot, Tag, Task, TaskType } from "./model";

/** Every database table and the record it holds. */
export interface Tables {
  tasks: Task;
  sessions: Session;
  slots: Slot;
  events: CalendarEvent;
  projects: Project;
  reminders: Reminder;
  missed: MissedSession;
  categories: Category;
  tags: Tag;
  taskTypes: TaskType;
  layouts: Layout;
  meta: Meta;
}
export type TableName = keyof Tables;
export const TABLES: TableName[] = ["tasks", "sessions", "slots", "events", "projects", "reminders", "missed", "categories", "tags", "taskTypes", "layouts", "meta"];

/**
 * Everything one action changes: records to save and ids to delete, per table.
 * A changeset is written in ONE database transaction, so either all of it is saved or none of it is.
 */
export interface Changeset {
  put: { [K in TableName]?: Tables[K][] };
  del: { [K in TableName]?: string[] };
}

/** Collects changes. Saving a record twice keeps the last version; saving after deleting cancels the delete. */
export class ChangeBuilder {
  private puts = new Map<TableName, Map<string, Tables[TableName]>>();
  private dels = new Map<TableName, Set<string>>();

  put<K extends TableName>(table: K, record: Tables[K]): this {
    this.dels.get(table)?.delete(record.id);
    if (!this.puts.has(table)) this.puts.set(table, new Map());
    this.puts.get(table)!.set(record.id, record);
    return this;
  }

  del<K extends TableName>(table: K, id: string): this {
    this.puts.get(table)?.delete(id);
    if (!this.dels.has(table)) this.dels.set(table, new Set());
    this.dels.get(table)!.add(id);
    return this;
  }

  build(): Changeset {
    const out: Changeset = { put: {}, del: {} };
    const put = out.put as Record<TableName, unknown[]>;
    const del = out.del as Record<TableName, string[]>;
    for (const [table, records] of this.puts) if (records.size) put[table] = [...records.values()];
    for (const [table, ids] of this.dels) if (ids.size) del[table] = [...ids];
    return out;
  }
}

export const isEmpty = (c: Changeset): boolean => Object.keys(c.put).length === 0 && Object.keys(c.del).length === 0;
