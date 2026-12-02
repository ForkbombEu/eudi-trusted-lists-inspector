#!/usr/bin/env node
// Writes the deployed build revision into dist/ so the runtime never needs git.
//
// The revision comes from BUILD_REVISION (explicit `docker build --build-arg`)
// or SOURCE_COMMIT (Coolify's selected Git commit when "Source commit
// availability" is "Available during build"). Without either value, any
// dist/build-revision.json left by an earlier build is removed, so an ad-hoc
// build reports its revision as unavailable instead of inheriting a stale one.
//
// Usage: node src/build/embed-build-revision.mjs [output-file]
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const revisionPattern = /^[0-9a-f]{7,64}$/i;
const target = resolve(
  process.argv[2] ?? resolve(dirname(fileURLToPath(import.meta.url)), "../../dist/build-revision.json"),
);
const explicit = process.env.BUILD_REVISION?.trim() ?? "";
const sourceCommit = process.env.SOURCE_COMMIT?.trim() ?? "";

if (explicit && sourceCommit && explicit.toLowerCase() !== sourceCommit.toLowerCase()) {
  console.error("BUILD_REVISION and SOURCE_COMMIT name different commits; refusing to choose one.");
  process.exit(1);
}

const revision = explicit || sourceCommit;
const variable = explicit ? "BUILD_REVISION" : "SOURCE_COMMIT";

if (!revision) {
  rmSync(target, { force: true });
  console.log("Neither BUILD_REVISION nor SOURCE_COMMIT is set; the build revision will be reported as unavailable.");
} else if (!revisionPattern.test(revision)) {
  console.error(`${variable} must be a Git commit SHA (7-64 hexadecimal characters).`);
  process.exit(1);
} else {
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, `${JSON.stringify({ revision, source: "embedded_build" }, null, 2)}\n`);
  console.log(`Embedded build revision ${revision} from ${variable} in ${target}.`);
}
