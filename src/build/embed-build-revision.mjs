#!/usr/bin/env node
// Writes the deployed build revision into dist/ so the runtime never needs git.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const revisionPattern = /^[0-9a-f]{7,64}$/i;
const revision = process.env.BUILD_REVISION?.trim() ?? "";

if (!revision) {
  console.log("BUILD_REVISION is not set; the build revision will be reported as unavailable.");
} else if (!revisionPattern.test(revision)) {
  console.error("BUILD_REVISION must be a Git commit SHA (7-64 hexadecimal characters).");
  process.exit(1);
} else {
  const target = resolve(dirname(fileURLToPath(import.meta.url)), "../../dist/build-revision.json");
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, `${JSON.stringify({ revision, source: "embedded_build" }, null, 2)}\n`);
  console.log(`Embedded build revision ${revision} in dist/build-revision.json.`);
}
