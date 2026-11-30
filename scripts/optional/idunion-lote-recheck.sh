#!/usr/bin/env bash
set -euo pipefail

usage() {
  echo "Usage: npm run ts119602-idunion-recheck -- [--timestamp YYYYMMDDTHHMMSSZ] [--timeout-ms N] [--max-bytes N]" >&2
  echo "Fetches the five IDunion LoTE endpoints and the two ordinary Credimi publisher artifacts with bounded requests." >&2
  echo "Stores raw bytes, headers, hashes, per-artifact assessments, a provenance manifest, and regenerates the WP4 report." >&2
}

timestamp="$(date -u +%Y%m%dT%H%M%SZ)"
timeout_ms=15000
max_bytes=5242880

while [[ $# -gt 0 ]]; do
  case "$1" in
    --timestamp)
      [[ $# -ge 2 ]] || { usage; exit 2; }
      timestamp="$2"
      shift 2
      ;;
    --timeout-ms)
      [[ $# -ge 2 ]] || { usage; exit 2; }
      timeout_ms="$2"
      shift 2
      ;;
    --max-bytes)
      [[ $# -ge 2 ]] || { usage; exit 2; }
      max_bytes="$2"
      shift 2
      ;;
    --help|-h)
      usage
      exit 0
      ;;
    *)
      echo "Unknown argument: $1" >&2
      usage
      exit 2
      ;;
  esac
done

if [[ ! "$timestamp" =~ ^[0-9]{8}T[0-9]{6}Z$ ]]; then
  echo "Invalid timestamp: $timestamp. Expected UTC form YYYYMMDDTHHMMSSZ." >&2
  exit 2
fi
if [[ ! "$timeout_ms" =~ ^[0-9]+$ ]] || [[ "$timeout_ms" -eq 0 ]]; then
  echo "Invalid timeout: $timeout_ms. Expected a positive integer number of milliseconds." >&2
  exit 2
fi
if [[ ! "$max_bytes" =~ ^[0-9]+$ ]] || [[ "$max_bytes" -eq 0 ]]; then
  echo "Invalid maximum size: $max_bytes. Expected a positive integer number of bytes." >&2
  exit 2
fi
if ! command -v curl >/dev/null 2>&1; then
  echo "Cannot fetch live inputs: the 'curl' command is required." >&2
  exit 1
fi

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repository_dir="$(cd "$script_dir/../.." && pwd)"
output_root="$repository_dir/artifacts/reference-smoke/ts119602-idunion"
output_dir="$output_root/$timestamp"

if [[ -e "$output_dir" ]]; then
  echo "Observation directory already exists: artifacts/reference-smoke/ts119602-idunion/$timestamp. Refusing to overwrite." >&2
  exit 1
fi

collected_at="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
timeout_seconds=$(( (timeout_ms + 999) / 1000 ))

declare -a names=(PID Wallet WRPAC WRPRC PubEAA CredimiPID CredimiWallet)
declare -a kinds=(idunion_lote idunion_lote idunion_lote idunion_lote idunion_lote credimi_publisher credimi_publisher)
declare -a profiles=(pid_providers wallet_providers wrpac_providers wrprc_providers pub_eaa_providers pid_providers wallet_providers)
declare -a artifact_files=(artifact.xml artifact.xml artifact.xml artifact.xml artifact.xml artifact.jades artifact.jades)
declare -a content_types=(application/xml application/xml application/xml application/xml application/xml text/plain text/plain)
declare -a urls=(
  "https://tl-api.dev.idunion.info/api/v1/xPnOSuTc/etsi/tl.xml"
  "https://tl-api.dev.idunion.info/api/v1/8djrdSZa/etsi/tl.xml"
  "https://tl-api.dev.idunion.info/api/v1/JZbSJAnT/etsi/tl.xml"
  "https://tl-api.dev.idunion.info/api/v1/DblnEVuf/etsi/tl.xml"
  "https://tl-api.dev.idunion.info/api/v1/OsVKoh6j/etsi/tl.xml"
  "https://lote.credimi.io/lists/eu_credimi_pid_trust_registry_infrastructur/latest/lote.jades"
  "https://lote.credimi.io/lists/eu_credimi_wallet_trust_registry_infrastruc/latest/lote.jades"
)

cd "$repository_dir"
npm run build
mkdir -p "$output_dir"

for index in "${!names[@]}"; do
  name="${names[$index]}"
  kind="${kinds[$index]}"
  profile="${profiles[$index]}"
  artifact_file="${artifact_files[$index]}"
  content_type="${content_types[$index]}"
  url="${urls[$index]}"
  list_dir="$output_dir/$name"
  headers_file="$list_dir/response-headers.txt"
  artifact_path="$list_dir/$artifact_file"
  assessment_path="$list_dir/assessment/result.json"
  mkdir -p "$list_dir" "$list_dir/assessment"

  fetched_at="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  if curl -fsS --proto '=https' --tlsv1.2 --max-time "$timeout_seconds" --max-filesize "$max_bytes" \
    -D "$headers_file" -o "$artifact_path" "$url"; then
    sha256="$(sha256sum "$artifact_path" | awk '{print $1}')"
    bytes="$(wc -c < "$artifact_path" | tr -d ' ')"
    http_status="$(awk 'NR==1 {print $2}' "$headers_file")"
    http_status="${http_status:-null}"
    printf '%s  %s\n' "$sha256" "$artifact_file" > "$list_dir/$artifact_file.sha256"
    if inspector_input="$artifact_path" inspector_source="$url" inspector_content_type="$content_type" \
      inspector_output="$assessment_path" node --input-type=module - <<'NODE'
import { readFile, writeFile } from "node:fs/promises";
import { assessArtifactContent } from "./dist/audit.js";
import {
  createAuditProvenance,
  loadAppliedStandardsProvenance,
  loadBuildInfo,
} from "./dist/provenance.js";

const content = await readFile(process.env.inspector_input, "utf8");
const result = await assessArtifactContent({
  content,
  source: process.env.inspector_source,
  contentType: process.env.inspector_content_type,
  strict: true,
  includeJsonLoteChecks: true,
});
const provenance = createAuditProvenance({
  tool: loadBuildInfo(),
  assessmentTime: new Date().toISOString(),
  standards: await loadAppliedStandardsProvenance(),
});
await writeFile(process.env.inspector_output, `${JSON.stringify({ result, provenance }, null, 2)}\n`);
NODE
    then
      status="assessed"
      sha256_json="\"$sha256\""
    else
      status="assessment_failed"
      sha256_json="\"$sha256\""
    fi
  else
    sha256="unavailable"
    bytes="0"
    http_status="null"
    status="fetch_failed"
    sha256_json="null"
  fi

  cat > "$list_dir/observation.json" <<EOF
{
  "id": "$name",
  "name": "$name",
  "kind": "$kind",
  "profile": "$profile",
  "url": "$url",
  "requestedAt": "$timestamp",
  "fetchedAt": "$fetched_at",
  "httpStatus": $http_status,
  "contentType": "$content_type",
  "timeoutMs": $timeout_ms,
  "maxBytes": $max_bytes,
  "artifactFile": "$name/$artifact_file",
  "assessmentFile": "$name/assessment/result.json",
  "sha256": $sha256_json,
  "bytes": $bytes,
  "status": "$status"
}
EOF
  echo "$name: $status ($bytes bytes, sha256 $sha256)"
done

inspector_manifest_dir="$output_dir" \
inspector_names="${names[*]}" \
inspector_observation_id="$timestamp" \
inspector_collected_at="$collected_at" \
node --input-type=module - <<'NODE'
import { readFile, writeFile } from "node:fs/promises";
import { loadAppliedStandardsProvenance, loadBuildInfo } from "./dist/provenance.js";

const directory = process.env.inspector_manifest_dir;
const names = process.env.inspector_names.split(" ");
const artifacts = [];
let provenance;
for (const name of names) {
  const observation = JSON.parse(await readFile(`${directory}/${name}/observation.json`, "utf8"));
  artifacts.push(observation);
  if (!provenance && observation.assessmentFile) {
    try {
      const saved = JSON.parse(await readFile(`${directory}/${observation.assessmentFile}`, "utf8"));
      if (saved.provenance) provenance = saved.provenance;
    } catch {
      // A missing assessment leaves provenance missing; the generator marks it missing.
    }
  }
}
if (!provenance) {
  provenance = {
    tool: loadBuildInfo(),
    assessmentTime: new Date().toISOString(),
    standards: await loadAppliedStandardsProvenance(),
  };
}
const manifest = {
  schemaVersion: 1,
  observationId: process.env.inspector_observation_id,
  collectedAt: process.env.inspector_collected_at,
  provenance,
  artifacts,
};
await writeFile(`${directory}/manifest.json`, `${JSON.stringify(manifest, null, 2)}\n`);
NODE

npm run wp4-report -- --evidence "$output_dir"

echo "IDunion observation: artifacts/reference-smoke/ts119602-idunion/$timestamp"
echo "Report: docs/wp4-idunion-technical-report.md"
echo "Evidence index: docs/wp4-idunion-evidence-index.json"
