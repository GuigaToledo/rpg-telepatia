#!/usr/bin/env bash
# Roda o teste no emulador (ver smoke.py).
set -euo pipefail
mkdir -p telas
pip install --quiet websocket-client==1.8.0
python3 android/smoke.py
