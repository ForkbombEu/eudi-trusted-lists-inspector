#!/usr/bin/env node
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { generateWp4Report } from "./wp4EvidenceReport.js";

const USAGE =
  "Usage: npm run wp4-report -- --evidence <directory> [--out-dir <directory>] [--basename <name>]";

interface CliArgs {
  evidenceDir?: string;
  outDir: string;
  basename: string;
}

function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = { outDir: "docs", basename: "wp4-idunion" };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--help" || arg === "-h") {
      console.log(USAGE);
      process.exit(0);
    }
    if (arg === "--evidence" || arg === "--out-dir" || arg === "--basename") {
      const value = argv[index + 1];
      if (!value) throw new Error(`${arg} requires a value.`);
      if (arg === "--evidence") args.evidenceDir = value;
      if (arg === "--out-dir") args.outDir = value;
      if (arg === "--basename") args.basename = value;
      index += 1;
      continue;
    }
    throw new Error(`Unknown argument: ${arg}`);
  }
  if (!args.evidenceDir) throw new Error("--evidence is required.");
  return args;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const result = await generateWp4Report({ evidenceDir: args.evidenceDir! });
  await mkdir(args.outDir, { recursive: true });
  const markdownPath = join(args.outDir, `${args.basename}-technical-report.md`);
  const indexPath = join(args.outDir, `${args.basename}-evidence-index.json`);
  await writeFile(markdownPath, result.markdown);
  await writeFile(indexPath, `${JSON.stringify(result.index, null, 2)}\n`);
  console.log(`Wrote ${markdownPath}`);
  console.log(`Wrote ${indexPath}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  console.error(USAGE);
  process.exit(1);
});
