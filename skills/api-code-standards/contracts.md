# Contracts: changing what callers already use

A contract is what a caller builds against: use case inputs and outputs, method names and error codes. The host generates the client-facing form (the OpenAPI document, the typed client) from the package's schemas and services. How a contract may change depends on **who compiles with you**.

## Rules

1. **A caller in the same build and the same deploy is migrated by the type checker, so its contract changes freely:** inputs, outputs and method names may change, and the compile is the migration.
2. **A caller that deploys separately or builds elsewhere (a mobile app, a third party, a public API) gets additive-only changes: new optional input fields, new output fields, new methods.**
   - Type-checking at build time does not order a deploy, so a co-compiling surface that ships separately is additive-only too.
   - A new value in an output enum or an error union is additive only if that caller handles unknown values; a client with an exhaustive `switch` on `status: "active" | "invited"` breaks on `"suspended"`. Otherwise it is a breaking change.
3. **A change that keeps the shape but changes a field's meaning is a new field, not an edit.** It compiles green, so the type checker cannot catch it:

   ```ts
   // ✗ amount silently changes from rupees to paise
   amount: Schema.Number,

   // ✓ a new field beside it; the old one keeps its meaning until retired (#4)
   amountPaise: Schema.Number,
   /** @deprecated use amountPaise */
   amount: Schema.Number,
   ```

4. **On an additive-only surface, something outgrown is retired, never deleted outright:** marked deprecated and kept working, its removal announced, and removed only after observed usage reaches zero.

Error codes never change once shipped, whoever compiles with you (`errors.md` #2).
