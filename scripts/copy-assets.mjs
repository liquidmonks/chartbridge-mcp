// Copies non-TypeScript runtime assets (schema.sql) into dist/ after tsc.
import { copyFileSync, mkdirSync, chmodSync } from "node:fs";
import { dirname } from "node:path";

const assets = [["src/storage/schema.sql", "dist/storage/schema.sql"]];

for (const [from, to] of assets) {
  mkdirSync(dirname(to), { recursive: true });
  copyFileSync(from, to);
}

// Make the CLI entrypoint executable for `npx` / `bin` usage.
try {
  chmodSync("dist/index.js", 0o755);
} catch {
  // ignore on platforms without POSIX permissions
}
