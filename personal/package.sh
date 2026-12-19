#!/usr/bin/env bash
set -euo pipefail
out="${1:?Provide an absolute destination path ending in .tgz}"
[[ $out == /* && $out == *.tgz ]] || exit 1
cd "$(dirname "$0")"
(cd web && npm ci --ignore-scripts --no-audit --no-fund && npm run typecheck && npm test && npm run build)
node --test *.test.mjs
COPYFILE_DISABLE=1 tar --no-xattrs -czf "$out" server.mjs codex.mjs plan.mjs library.mjs connectors.mjs API.md README.md CONNECTORS.md linux web/dist -C .. LICENSE
