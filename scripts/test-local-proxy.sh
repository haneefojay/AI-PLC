#!/usr/bin/env bash
# Use a disposable, internal network and a header echo service.
set -euo pipefail
mkdir -p var
image="$(awk '/image: nginx@/ {print $2}' compose.operations.yaml)"
network="edge-test-$$"
tmp="$(mktemp -d "$PWD/var/proxy-XXXXXXXX")"
cleanup() {
  docker rm -f "$network-edge" "$network-web" >/dev/null 2>&1 || true
  docker network rm "$network" >/dev/null
  rm -f "$tmp/web.conf"
  rmdir "$tmp"
}
docker network create --internal "$network" >/dev/null
trap cleanup EXIT
cat > "$tmp/web.conf" <<'CONF'
server {
  listen 3000;
  location / { return 200 "$http_x_forwarded_for|$http_x_real_ip|$http_forwarded"; }
}
CONF
docker run -d --name "$network-web" --network "$network" --network-alias web \
  -v "$tmp/web.conf:/etc/nginx/conf.d/default.conf:ro" "$image" >/dev/null
docker run -d --name "$network-edge" --network "$network" \
  -v "$PWD/infra/ops/edge.conf:/etc/nginx/conf.d/default.conf:ro" "$image" >/dev/null
for attempt in {1..15}; do
  if result="$(docker exec "$network-edge" wget -Y off -qO- --header='X-Forwarded-For: 192.0.2.99' \
    --header='Forwarded: for=192.0.2.99' --header='X-Real-IP: 192.0.2.99' http://127.0.0.1:8080/api/)"
  then
    test "$result" = '127.0.0.1|127.0.0.1|'
    echo "Only the edge peer reached the upstream."
    exit 0
  fi
  sleep 1
done
exit 1
