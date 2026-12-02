import { config } from "zod/v4/core";

// Our document policy disallows runtime code generation. Use Zod's interpreter
// from startup so the browser never needs to probe for an eval-based compiler.
config({ jitless: true });
