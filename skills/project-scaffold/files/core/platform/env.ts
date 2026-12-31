import { DatabaseEnv } from "@packages/database";
import { Context, Effect, Layer, Schema, SchemaIssue } from "effect";

export class ConfigurationError extends Schema.TaggedError<ConfigurationError>()(
  "ConfigurationError",
  { message: Schema.String },
) {}

/** Every environment variable the server needs. Add new ones here and in `.env.example`. */
const EnvSchema = Schema.Struct({ ...DatabaseEnv.fields });

const formatIssue = SchemaIssue.makeFormatterStandardSchemaV1();

/** Checks every variable in the schema and reports all the bad ones together, never their values. */
const parseVariables = <S extends Schema.ConstraintDecoder<unknown>>(schema: S) =>
  Effect.suspend(() => {
    // An empty variable counts as unset, as in a copied `.env.example`.
    const variables = Object.entries(process.env).filter(([, value]) => value?.trim());
    return Schema.decodeEffect(schema, { errors: "all" })(Object.fromEntries(variables));
  }).pipe(
    Effect.mapError(({ issue }) => {
      const names = new Set(
        formatIssue(issue).issues.map(({ path: [name] = [] }) =>
          String(typeof name === "object" ? name.key : name),
        ),
      );
      return new ConfigurationError({
        message: `Missing or invalid environment variables: ${[...names].join(", ")}. See .env.example.`,
      });
    }),
  );

/** What `migrate` needs, and no more. */
export const databaseEnv = parseVariables(DatabaseEnv);

/** The environment variables, checked once when the layer is built and only read after that. */
export class Env extends Context.Service<Env, typeof EnvSchema.Type>()("Env", {
  make: parseVariables(EnvSchema),
}) {
  static readonly layer = Layer.effect(Env, Env.make);
}

/** Why the server must not start, or undefined when every variable is fine. Hosts call it first. */
export const findEnvError = () =>
  Effect.runPromise(
    Env.make.pipe(
      Effect.match({ onSuccess: () => undefined, onFailure: ({ message }) => message }),
    ),
  );
