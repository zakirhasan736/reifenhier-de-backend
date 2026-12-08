#!/usr/bin/env bash
# Reifexa VPS helper — pull new code and/or pull all AWIN products right now.
#
#   bash scripts/vps-update.sh            # pull backend+frontend, rebuild, restart, sync AWIN, verify prices
#   bash scripts/vps-update.sh sync       # only: import AWIN feed now + verify every shop's prices
#   bash scripts/vps-update.sh check      # only: compare prices on reifexa with the AWIN feed (no import)
#   bash scripts/vps-update.sh status     # is an AWIN import running right now?
#   bash scripts/vps-update.sh schedule   # last / next AWIN import and price cycle
#   bash scripts/vps-update.sh prices     # update prices from the shop pages NOW (+ reifen.com)
#   bash scripts/vps-update.sh restart-cron  # restart awin-cron, but only when it is not importing
#   bash scripts/vps-update.sh backend    # pull + restart backend only
#   bash scripts/vps-update.sh frontend   # pull + build + restart frontend only
#
# Extra arguments go to the AWIN sync, e.g.:
#   bash scripts/vps-update.sh sync --vendor reifen.com
#
# Paths can be overridden: REIFEXA_ROOT=/var/www/agency-site/reifencheck
set -euo pipefail

ROOT="${REIFEXA_ROOT:-/var/www/agency-site/reifencheck}"
BACKEND="$ROOT/backend"
FRONTEND="$ROOT/frontend"
MODE="${1:-all}"
shift || true

say() { printf '\n\033[1;34m▶ %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m⚠ %s\033[0m\n' "$*"; }

pull_repo() {  # $1 = dir; prints "changed" if package-lock.json changed
  local dir="$1" before after
  before=$(git -C "$dir" rev-parse HEAD:package-lock.json 2>/dev/null || echo none)
  git -C "$dir" pull --ff-only >&2 || return 1
  after=$(git -C "$dir" rev-parse HEAD:package-lock.json 2>/dev/null || echo none)
  [ "$before" != "$after" ] && echo changed || true
}

frontend_pm2_name() {
  pm2 jlist 2>/dev/null | node -e '
    let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{
      try{const l=JSON.parse(s);const p=l.find(x=>String(x.pm2_env?.pm_cwd||"").startsWith(process.argv[1]));
      console.log(p?p.name:"")}catch{console.log("")}})' "$FRONTEND"
}

update_backend() {
  say "Backend: git pull"
  local lock_change
  lock_change=$(pull_repo "$BACKEND") || return 1
  if [ "$lock_change" = "changed" ]; then
    say "Backend: dependencies changed → npm ci"
    (cd "$BACKEND" && npm ci --omit=dev)
  fi
  say "Backend: restart API"
  pm2 restart reifexa-api --update-env || return 1
  say "Backend: verify review API"
  (cd "$BACKEND" && node scripts/check-review-api.mjs)
}

update_frontend() {
  say "Frontend: git pull"
  local lock_change
  lock_change=$(pull_repo "$FRONTEND") || return 1
  if [ "$lock_change" = "changed" ]; then
    say "Frontend: dependencies changed → npm ci"
    (cd "$FRONTEND" && npm ci)
  fi
  # Build next to the live site, not over it: `next build` into .next would
  # delete the JS files the running server and every open page still use
  # ("Failed to load chunk" in Sentry, broken pages for the whole build).
  if ! grep -q "NEXT_DIST_DIR" "$FRONTEND"/next.config.* 2>/dev/null; then
    # Older frontend without the build-folder switch: build in place as before.
    say "Frontend: build (in place — merge the frontend chunk-recovery PR for zero-downtime builds)"
    (cd "$FRONTEND" && npm run build) || return 1
  else
  say "Frontend: build into .next-build (live site keeps running)"
  (
    cd "$FRONTEND" || exit 1
    rm -rf .next-build
    # reuse the build cache so builds stay fast
    if [ -d .next/cache ]; then mkdir -p .next-build && cp -a .next/cache .next-build/cache; fi
    NEXT_DIST_DIR=.next-build npm run build
  ) || { warn "Frontend build failed — the live site was not touched."; return 1; }
  if [ ! -f "$FRONTEND/.next-build/BUILD_ID" ]; then
    warn "Frontend build produced no BUILD_ID (does next.config read NEXT_DIST_DIR?). Live site not touched."
    return 1
  fi
  say "Frontend: keep the previous JS/CSS files, swap in the new build"
  (
    cd "$FRONTEND" || exit 1
    # Old file names stay available, so pages opened before the deploy can
    # still load their chunks. Names are content hashes: nothing is overwritten.
    if [ -d .next/static ]; then
      cp -a --update=none .next/static/. .next-build/static/ 2>/dev/null || cp -an .next/static/. .next-build/static/ 2>/dev/null || true
    fi
    # drop carried-over files older than 14 days
    find .next-build/static -type f -mtime +14 -delete 2>/dev/null || true
    rm -rf .next-prev
    if [ -d .next ]; then mv .next .next-prev; fi
    mv .next-build .next
  ) || { warn "Swapping the build folders failed — check $FRONTEND/.next"; return 1; }
  fi
  local name; name="$(frontend_pm2_name)"
  if [ -n "$name" ]; then
    say "Frontend: restart pm2 '$name'"
    pm2 restart "$name" --update-env
  else
    warn "No pm2 process runs from $FRONTEND — restart the frontend manually."
  fi
}

import_running() {  # exit 0 if an AWIN import is running right now
  (cd "$BACKEND" && node scripts/awin-sync-now.mjs --status) >/dev/null 2>&1
  [ $? -eq 3 ]
}

restart_cron_when_idle() {
  # Never restart awin-cron while it imports — that kills the import.
  pm2 describe awin-cron >/dev/null 2>&1 || return 0
  if import_running; then
    warn "awin-cron is importing right now — not restarting it. It picks up the new code on its next restart:"
    warn "  run 'bash scripts/vps-update.sh restart-cron' later."
    return 0
  fi
  say "Restarting awin-cron (loads new code)"
  pm2 restart awin-cron --update-env >/dev/null
}

sync_awin() {
  # The cron keeps running: if it is importing, the sync waits for it and
  # then only verifies, so two imports never overlap.
  say "AWIN: import all products now and verify every shop's prices"
  set +e
  (cd "$BACKEND" && node scripts/awin-sync-now.mjs "$@")
  local code=$?
  set -e
  restart_cron_when_idle
  return $code
}

case "$MODE" in
  all)
    update_backend
    update_frontend
    sync_awin "$@"
    ;;
  backend)  update_backend ;;
  frontend) update_frontend ;;
  sync)     sync_awin "$@" ;;
  status)   (cd "$BACKEND" && node scripts/awin-sync-now.mjs --status) || true ;;
  restart-cron) restart_cron_when_idle ;;
  schedule) (cd "$BACKEND" && node scripts/price-sync-now.mjs --status) ;;
  prices)   (cd "$BACKEND" && node scripts/price-sync-now.mjs "$@") ;;
  check)    (cd "$BACKEND" && node scripts/awin-sync-now.mjs --check-only "$@") ;;
  *)
    echo "Usage: bash scripts/vps-update.sh [all|sync|prices|schedule|check|status|restart-cron|backend|frontend] [--vendor NAME]"
    exit 2
    ;;
esac
