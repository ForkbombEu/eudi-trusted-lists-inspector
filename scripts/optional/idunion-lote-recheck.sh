#!/usr/bin/env bash
set -euo pipefail

usage() {
  echo "Usage: npm run ts119602-idunion-recheck -- [--timestamp YYYYMMDDTHHMMSSZ] [--timeout-ms N] [--max-bytes N]" >&2
  echo "Fetches the five IDunion LoTE endpoints, stores raw bytes, headers, hashes, and local-assessment reports." >&2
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
  echo "Cannot fetch live LoTE inputs: the 'curl' command is required." >&2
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

timeout_seconds=$(( (timeout_ms + 999) / 1000 ))

declare -a names=(PID Wallet WRPAC WRPRC PubEAA)
declare -a urls=(
  "https://tl-api.dev.idunion.info/api/v1/xPnOSuTc/etsi/tl.xml"
  "https://tl-api.dev.idunion.info/api/v1/8djrdSZa/etsi/tl.xml"
  "https://tl-api.dev.idunion.info/api/v1/JZbSJAnT/etsi/tl.xml"
  "https://tl-api.dev.idunion.info/api/v1/DblnEVuf/etsi/tl.xml"
  "https://tl-api.dev.idunion.info/api/v1/OsVKoh6j/etsi/tl.xml"
)

cd "$repository_dir"
npm run build
mkdir -p "$output_dir"

for index in "${!names[@]}"; do
  name="${names[$index]}"
  url="${urls[$index]}"
  list_dir="$output_dir/$name"
  mkdir -p "$list_dir"

  fetched_at="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  if curl -fsS --proto '=https' --tlsv1.2 --max-time "$timeout_seconds" --max-filesize "$max_bytes" \
    -D "$list_dir/response-headers.txt" -o "$list_dir/artifact.xml" "$url"; then
    sha256="$(sha256sum "$list_dir/artifact.xml" | awk '{print $1}')"
    bytes="$(wc -c < "$list_dir/artifact.xml" | tr -d ' ')"
    printf '%s  %s\n' "$sha256" "artifact.xml" > "$list_dir/artifact.xml.sha256"
    mkdir -p "$list_dir/assessment"
    if inspector_input="$list_dir/artifact.xml" inspector_output="$list_dir/assessment/result.json" \
      node --input-type=module - <<'NODE'
import { readFile, writeFile } from "node:fs/promises";
import { assessArtifactContent } from "./dist/audit.js";

const content = await readFile(process.env.inspector_input, "utf8");
const result = await assessArtifactContent({
  content,
  contentType: "application/xml",
  strict: true,
  includeJsonLoteChecks: true,
});
await writeFile(process.env.inspector_output, `${JSON.stringify({ result }, null, 2)}\n`);
NODE
    then
      status="assessed"
    else
      status="assessment_failed"
    fi
  else
    sha256="unavailable"
    bytes="0"
    status="fetch_failed"
  fi

  cat > "$list_dir/observation.json" <<EOF
{
  "name": "$name",
  "url": "$url",
  "requestedAt": "$timestamp",
  "fetchedAt": "$fetched_at",
  "timeoutMs": $timeout_ms,
  "maxBytes": $max_bytes,
  "sha256": "$sha256",
  "bytes": $bytes,
  "status": "$status"
}
EOF
  echo "$name: $status ($bytes bytes, sha256 $sha256)"
done

echo "IDunion observation: artifacts/reference-smoke/ts119602-idunion/$timestamp"
