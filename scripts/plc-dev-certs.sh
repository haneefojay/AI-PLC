#!/bin/sh
# Creates the TLS certificate the local OpenPLC runtime serves (compose profile "plc"), so the
# runtime adapter can verify it instead of turning verification off. Local use only: the files
# go to var/plc-certs/, which Git ignores. Re-running keeps existing files.
#
#   ./scripts/plc-dev-certs.sh            -> var/plc-certs/runtime.crt, runtime.key
#   AIPLC_PLC_RUNTIME_CA_FILE=var/plc-certs/runtime.crt
set -eu
cd "$(git rev-parse --show-toplevel)"
dir=var/plc-certs
mkdir -p "$dir"
if [ -s "$dir/runtime.crt" ] && [ -s "$dir/runtime.key" ]; then
  echo "Certificate already present in $dir"
  exit 0
fi
openssl req -x509 -newkey rsa:2048 -nodes -days 825 \
  -keyout "$dir/runtime.key" -out "$dir/runtime.crt" \
  -subj "/CN=openplc-runtime" \
  -addext "subjectAltName=DNS:localhost,DNS:openplc-runtime,IP:127.0.0.1" \
  -addext "basicConstraints=critical,CA:TRUE" 2>/dev/null
chmod 600 "$dir/runtime.key"
chmod 644 "$dir/runtime.crt"
echo "Wrote $dir/runtime.crt and $dir/runtime.key"
