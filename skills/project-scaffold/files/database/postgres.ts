import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";

export type PostgresClient = ReturnType<typeof createPostgresClient>;

export const createPostgresClient = (connectionString: string) => drizzle(connectionString);

export const migratePostgresClient = (db: PostgresClient, migrationsFolder: string) =>
  migrate(db, { migrationsFolder });
