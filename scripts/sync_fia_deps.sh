#!/usr/bin/env bash
set -euo pipefail

# Syncs prebuilt WebAssembly and JS streaming SDK artifacts from
# C-Library-FastImageAnalysis into app/vendor/fia/ so Chrome-Ext-LFACapture
# stays 100% self-contained and OS/CPU architecture-agnostic.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
UPSTREAM_DEFAULT="$(cd "${REPO_ROOT}/.." && pwd)/C-Library-FastImageAnalysis"
UPSTREAM="${1:-${FIA_UPSTREAM_DIR:-${UPSTREAM_DEFAULT}}}"
DEST="${REPO_ROOT}/app/vendor/fia"

if [[ ! -d "${UPSTREAM}/wasm/dist" || ! -d "${UPSTREAM}/wasm/js" ]]; then
  echo "ERROR: Could not find C-Library-FastImageAnalysis wasm artifacts at: ${UPSTREAM}" >&2
  echo "Usage: $0 [/path/to/C-Library-FastImageAnalysis]" >&2
  exit 1
fi

mkdir -p "${DEST}/dist" "${DEST}/js"

cp "${UPSTREAM}/wasm/dist/lfa_computer.js" "${DEST}/dist/lfa_computer.js"
cp "${UPSTREAM}/wasm/dist/lfa_computer.wasm" "${DEST}/dist/lfa_computer.wasm"

for f in \
  fia-camera-source.js \
  fia-viewport.js \
  fia-stream.js \
  fia-worker.js \
  fia-overlay.js \
  fia-plot.js
do
  cp "${UPSTREAM}/wasm/js/${f}" "${DEST}/js/${f}"
done

GIT_SHA="$(git -C "${UPSTREAM}" rev-parse --short HEAD 2>/dev/null || echo "unknown")"
SYNC_UTC="$(date -u +"%Y-%m-%dT%H:%M:%SZ")"
WASM_BYTES="$(wc -c < "${DEST}/dist/lfa_computer.wasm" | tr -d ' ')"

cat > "${DEST}/VERSION.json" <<EOF
{
  "source_repo": "C-Library-FastImageAnalysis",
  "source_commit": "${GIT_SHA}",
  "synced_utc": "${SYNC_UTC}",
  "wasm_bytes": ${WASM_BYTES}
}
EOF

echo "Synced fia WASM (${WASM_BYTES} bytes) + 5 JS SDK files from ${UPSTREAM} (${GIT_SHA}) -> ${DEST}"
