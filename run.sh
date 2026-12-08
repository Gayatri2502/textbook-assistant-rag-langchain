#!/usr/bin/env bash
# Start the local Textbook Assistant: builds the React app once, then serves API + UI on one port.
set -euo pipefail
cd "$(dirname "$0")"
PYTHON_BIN="${PYTHON_BIN:-python3}"
"$PYTHON_BIN" -c 'import sys; sys.exit("Python 3.10+ required.") if sys.version_info < (3,10) else None'
[ -d .venv ] || "$PYTHON_BIN" -m venv .venv
.venv/bin/python -m pip install -q -r requirements.txt
if [ ! -f frontend/dist/index.html ] || [ "${REBUILD:-0}" = "1" ]; then
  command -v npm >/dev/null || { echo "Node.js 20+ is needed once to build the interface."; exit 1; }
  (cd frontend && npm ci --silent && npm run build --silent)
fi
echo "Open http://127.0.0.1:${PORT:-8001}"
exec .venv/bin/python -m uvicorn textbook_assistant.app:app --host 127.0.0.1 --port "${PORT:-8001}"
