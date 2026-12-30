import { DatabaseEnv } from "@packages/database";
import { Effect, Schema, SchemaIssue } from "effect";

/** Every environment variable the app reads. Add new ones here and in `.env.example`. */
const Env = Schema.Struct({ ...DatabaseEnv.fields });

export class ConfigurationError extends Schema.TaggedError<ConfigurationError>()(
  "ConfigurationError",
  { message: Schema.String },
) {}

const formatIssue = SchemaIssue.makeFormatterStandardSchemaV1();

/** Names the variables but never their values, which may be secrets. */
const configurationError = ({ issue }: Schema.SchemaError) => {
  const names = new Set(formatIssue(issue).issues.map(({ path }) => String(path?.[0])));
  return new ConfigurationError({
    message: `Missing or invalid environment variables: ${[...names].join(", ")}. See .env.example.`,
  });
};

/** Checks all variables at once. An empty one counts as unset, as in a copied `.env.example`. */
export const readEnv = Effect.suspend(() => {
  const variables = Object.entries(process.env).filter(([, value]) => value?.trim());
  return Schema.decodeUnknownEffect(Env, { errors: "all" })(Object.fromEntries(variables));
}).pipe(Effect.mapError(configurationError));
