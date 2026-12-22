#!/bin/sh
# Runs from nginx's /docker-entrypoint.d before nginx starts: writes the runtime config
# the app reads (see src/lib/runtimeConfig.ts). Values are JSON-escaped minimally; these
# are URLs, not arbitrary text. Everything in config.js is public - every visitor can read
# it - so nothing secret may ever go in here.
set -e
cfg=/usr/share/nginx/html/config.js
api=$(printf '%s' "${STRAFE_API_URL:-}" | sed 's/["\\]/\\&/g')
gw=$(printf '%s' "${STRAFE_STARGATE_URL:-}" | sed 's/["\\]/\\&/g')
cdn=$(printf '%s' "${STRAFE_CDN_URL:-}" | sed 's/["\\]/\\&/g')
home=$(printf '%s' "${STRAFE_APP_HOME_PATH:-}" | sed 's/["\\]/\\&/g')
cat > "$cfg" <<EOF
// Generated at container start from STRAFE_API_URL / STRAFE_STARGATE_URL / STRAFE_CDN_URL.
window.__STRAFE_CONFIG__ = { apiUrl: "$api", stargateUrl: "$gw", cdnUrl: "$cdn", appHomePath: "$home" };
EOF
echo "strafe web: config.js -> api=${STRAFE_API_URL:-<default>} gateway=${STRAFE_STARGATE_URL:-<default>} cdn=${STRAFE_CDN_URL:-<default>}"
# Where nginx itself reaches the API for invite link previews (nginx.conf). The default is the
# service name in the deploy repository's compose file; if it does not resolve, invite links
# only lose their card. Looked up at request time, so the API may start later or move.
resolver=$(awk '$1 == "nameserver" { print ($2 ~ /:/) ? "[" $2 "]" : $2; exit }' /etc/resolv.conf 2>/dev/null || true)
cat > /etc/nginx/conf.d/00-strafe-api.conf <<EOF
resolver ${resolver:-127.0.0.11} valid=10s ipv6=off;
resolver_timeout 1s;
map "" \$strafe_api { default "${STRAFE_API_UPSTREAM:-equinox-api:4000}"; }
EOF
# GIF keys used to be written into config.js, where anyone could copy them. The API now
# holds them and proxies GIF search, so a key left on this container is ignored - say so
# once, without echoing it, so an operator knows to move it (and to rotate one that was
# served by an older version).
if [ -n "${STRAFE_GIPHY_API_KEY:-}" ] || [ -n "${STRAFE_HEYPSTER_API_KEY:-}" ]; then
  echo "strafe web: STRAFE_GIPHY_API_KEY / STRAFE_HEYPSTER_API_KEY are ignored here; GIF keys now belong to the API service (GIPHY_API_KEY / HEYPSTER_API_KEY) and are never sent to browsers"
fi
