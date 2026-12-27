#!/usr/bin/env bash
# Use a read-only image archive. The scanner never sees the daemon socket.
set -euo pipefail
scanner=aquasec/trivy:0.69.3
mkdir -p var
dir="$(mktemp -d "$PWD/var/scan-XXXXXXXX")"
trap 'rm -f "$dir/image.tar"; rmdir "$dir"' EXIT
scan() {
  docker run --rm -v b12-trivy:/root/.cache/ -v "$PWD:/src:ro" \
    -v /etc/ssl/certs/ca-certificates.crt:/etc/ssl/certs/ca-certificates.crt:ro \
    "$scanner" "$@" --scanners vuln --no-progress --severity CRITICAL --exit-code 1 --skip-version-check
}
result=0
scan fs --skip-dirs .venv --skip-dirs node_modules --skip-dirs .next --skip-dirs .git --skip-dirs var /src || result=1
for image in "$@"; do
  echo "Scanning $image"
  docker save "$image" > "$dir/image.tar"
  scan image --input "/src/var/${dir##*/}/image.tar" || result=1
done
exit "$result"
