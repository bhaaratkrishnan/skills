// Opens `file:` URLs through the native `libsql` package. A TanStack Start app must also list
// `libsql` in its own dependencies: that lets Nitro keep it out of the bundle, so Bun can embed it.
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";

export type LibsqlClient = ReturnType<typeof createLibsqlClient>;

export const createLibsqlClient = (url: string, authToken?: string) => {
  const client = createClient({ url, authToken });
  return drizzle({ client });
};

export const migrateLibsqlClient = (db: LibsqlClient, migrationsFolder: string) =>
  migrate(db, { migrationsFolder });
