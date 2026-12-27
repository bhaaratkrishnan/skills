import { drizzle } from "drizzle-orm/bun-sqlite";
import { migrate } from "drizzle-orm/bun-sqlite/migrator";

export type SqliteClient = ReturnType<typeof createSqliteClient>;

export const createSqliteClient = (path: string) => drizzle(path);

export const migrateSqliteClient = (db: SqliteClient, migrationsFolder: string) =>
  migrate(db, { migrationsFolder });
