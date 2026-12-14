#!/usr/bin/env bash
set -e
DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$DIR"
if [ ! -d "dist" ]; then
  npm run build
fi
echo "Starting ChromaWeave 3D Studio at http://127.0.0.1:8765 ..."
python3 backend/server.py
