// Generates src/openapi.d.ts from apps/api/openapi.json.
// With --check, fails instead of writing when the committed file is out of date (CI drift check).
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import openapiTS, { astToString } from "openapi-typescript";

const schemaUrl = new URL("../../../apps/api/openapi.json", import.meta.url);
const outputUrl = new URL("../src/openapi.d.ts", import.meta.url);

const header = `/**
 * Generated from apps/api/openapi.json by \`pnpm --filter @aiplc/ts-contracts generate\`.
 * Do not edit by hand: change the API, run \`make openapi\`, then regenerate.
 */

`;

const ast = await openapiTS(JSON.parse(await readFile(schemaUrl, "utf8")));
const generated = header + astToString(ast);

if (process.argv.includes("--check")) {
  const current = await readFile(outputUrl, "utf8").catch(() => "");
  if (current !== generated) {
    console.error(
      `${fileURLToPath(outputUrl)} is out of date. Run: pnpm --filter @aiplc/ts-contracts generate`,
    );
    process.exit(1);
  }
  console.log("TypeScript contracts are up to date.");
} else {
  await writeFile(outputUrl, generated);
  console.log(`Wrote ${fileURLToPath(outputUrl)}`);
}
