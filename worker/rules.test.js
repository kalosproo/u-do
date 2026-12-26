// The privacy tests written for firestore.rules, unchanged, against the database on Cloudflare.
// They exit with an error if one fails, which fails this file.
import { registerHooks } from "node:module";

const standIn = new URL("./testRules.js", import.meta.url).href;
registerHooks({ resolve: (name, context, next) =>
  ["@firebase/rules-unit-testing", "firebase/firestore"].includes(name) && !context.parentURL?.includes("node_modules")
    ? { url: standIn, shortCircuit: true } : next(name, context) });
await import("../firestore.rules.test.mjs");
