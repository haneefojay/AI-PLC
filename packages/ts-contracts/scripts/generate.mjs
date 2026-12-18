// Generates src/openapi.d.ts from apps/api/openapi.json, and src/run-events.d.ts from
// schemas/run-event.schema.json (run-events.v1 travels over WebSocket, outside OpenAPI).
// With --check, fails instead of writing when a committed file is out of date (CI drift check).
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { compile } from "json-schema-to-typescript";
import openapiTS, { astToString } from "openapi-typescript";

const outputs = [
  {
    url: new URL("../src/openapi.d.ts", import.meta.url),
    async generate() {
      const schemaUrl = new URL("../../../apps/api/openapi.json", import.meta.url);
      const header = `/**
 * Generated from apps/api/openapi.json by \`pnpm --filter @aiplc/ts-contracts generate\`.
 * Do not edit by hand: change the API, run \`make openapi\`, then regenerate.
 */

`;
      const ast = await openapiTS(JSON.parse(await readFile(schemaUrl, "utf8")));
      return header + astToString(ast);
    },
  },
  {
    url: new URL("../src/run-events.d.ts", import.meta.url),
    async generate() {
      const schemaUrl = new URL("../../../schemas/run-event.schema.json", import.meta.url);
      const schema = JSON.parse(await readFile(schemaUrl, "utf8"));
      return compile(schema, "RunEvent", {
        bannerComment: `/**
 * Generated from schemas/run-event.schema.json by \`pnpm --filter @aiplc/ts-contracts generate\`.
 * Do not edit by hand: change the schema (docs/specs/run-events.md), then regenerate.
 */`,
        additionalProperties: false,
        format: true,
        style: { printWidth: 100 },
        unreachableDefinitions: false,
      });
    },
  },
];

let stale = false;
for (const output of outputs) {
  const generated = await output.generate();
  const path = fileURLToPath(output.url);
  if (process.argv.includes("--check")) {
    const current = await readFile(output.url, "utf8").catch(() => "");
    if (current !== generated) {
      console.error(`${path} is out of date. Run: pnpm --filter @aiplc/ts-contracts generate`);
      stale = true;
    }
  } else {
    await writeFile(output.url, generated);
    console.log(`Wrote ${path}`);
  }
}
if (stale) process.exit(1);
if (process.argv.includes("--check")) console.log("TypeScript contracts are up to date.");
