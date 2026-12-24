// The web app on the computer at the rig: `make site-web` instead of `pnpm start`.
//
// It is Next.js with one addition: it tells the API which address each request came from, in a way
// that nobody can forge (site-vouch.mjs). Without it the API takes no approval. Nothing may stand in
// front of this server and hide the caller's address, such as a tunnel that ends on this computer.
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { parseEnv } from "node:util";

import { siteSecret, vouch } from "./site-vouch.mjs";

const envFile = new URL("../../.env", import.meta.url);
const dev = process.argv.includes("--dev");
const port = Number(process.env.PORT ?? 3000);

let secret;
try {
  const file = existsSync(envFile) ? parseEnv(readFileSync(envFile, "utf8")) : {};
  secret = siteSecret(process.env, file);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(2);
}

// Next.js reads this while it loads.
process.env.NODE_ENV ??= dev ? "development" : "production";
const { default: next } = await import("next");

const server = createServer((request, response) => {
  vouch(request, secret);
  void handle(request, response);
});
const app = next({ dev, dir: import.meta.dirname, port, httpServer: server });
const handle = app.getRequestHandler();
await app.prepare();
server.listen(port, () => console.log(`Zoralogic at the rig: http://localhost:${port}`));
