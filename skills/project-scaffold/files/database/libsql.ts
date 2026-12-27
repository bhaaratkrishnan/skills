// `/web` is plain JavaScript. The default entry needs a native module that breaks compiled apps.
import { drizzle } from "drizzle-orm/libsql/web";
import { migrate } from "drizzle-orm/libsql/migrator";

export type LibsqlClient = ReturnType<typeof createLibsqlClient>;

export const createLibsqlClient = (url: string, authToken?: string) =>
  drizzle({ connection: { url, authToken } });

export const migrateLibsqlClient = (db: LibsqlClient, migrationsFolder: string) =>
  migrate(db, { migrationsFolder });
