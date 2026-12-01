#!/usr/bin/env bash
# chaoxing-assistant installer (macOS / Linux / WSL)
#
# ASCII-ONLY ON PURPOSE.
# Same reason as install.cmd and install.ps1: this file must survive being read by
# shells and editors with unknown encodings. All Chinese docs live in README.md,
# QUICKSTART.md and docs/AI-安装引导.md.
#
# What it does:
#   1. verify Node >= 22
#   2. verify the project files are intact
#   3. register the `cxa` command (npm link, falls back to a shim in ~/.local/bin)
#   4. smoke test: `node src/cli.mjs --version`
#
# Exit codes: 0 ok / 2 node missing or too old / 3 files missing / 4 link failed
#
# Usage:
#   bash install.sh              install
#   bash install.sh --dry-run    print the plan, change nothing
#   bash install.sh --bin DIR    put the shim in DIR instead of ~/.local/bin

set -eu

ROOT=$(cd -- "$(dirname -- "$0")" && pwd)
DRY=0
BIN_DIR="${HOME}/.local/bin"

while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) DRY=1 ;;
    --bin) shift; BIN_DIR="${1:-}" ;;
    -h|--help)
      sed -n '3,22p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *) echo "unknown argument: $1 (try --help)" >&2; exit 64 ;;
  esac
  shift
done

say() { printf '  [..] %s\n' "$1"; }
ok()  { printf '  [OK] %s\n' "$1"; }
bad() { printf '  [X]  %s\n' "$1" >&2; }

say "project root: $ROOT"
[ "$DRY" = "1" ] && say "dry-run: nothing will be written"

# ---------------------------------------------------------------- 1. Node
if ! command -v node >/dev/null 2>&1; then
  bad "Node.js not found. Install Node 22+ from https://nodejs.org"
  exit 2
fi
NODE_MAJOR=$(node -p "process.versions.node.split('.')[0]")
if [ "$NODE_MAJOR" -lt 22 ]; then
  bad "Node $(node -v) is too old; need >= 22"
  exit 2
fi
ok "node $(node -v)"

# ---------------------------------------------------------------- 2. files
for f in src/cli.mjs mcp/server.mjs manifest.json package.json; do
  if [ ! -f "$ROOT/$f" ]; then
    bad "missing $f - this is not a complete package (extract the zip again)"
    exit 3
  fi
done
ok "project files intact"

if [ "$DRY" = "1" ]; then
  say "plan: npm link (if available) else shim at $BIN_DIR/cxa"
  say "plan: node src/cli.mjs --version"
  exit 0
fi

# ---------------------------------------------------------------- 3. register cxa
register() {
  # Prefer npm link: it keeps `cxa` pointing at the checkout, so `git pull` updates it.
  if command -v npm >/dev/null 2>&1; then
    if ( cd "$ROOT" && npm link --silent >/dev/null 2>&1 ); then
      ok "registered via npm link"
      return 0
    fi
    say "npm link failed, falling back to a shim"
  fi

  mkdir -p "$BIN_DIR"
  cat > "$BIN_DIR/cxa" <<EOF
#!/bin/sh
exec node "$ROOT/src/cli.mjs" "\$@"
EOF
  chmod +x "$BIN_DIR/cxa"
  cp "$BIN_DIR/cxa" "$BIN_DIR/cxstudy"
  chmod +x "$BIN_DIR/cxstudy"
  ok "shim written to $BIN_DIR/cxa"

  case ":$PATH:" in
    *":$BIN_DIR:"*) : ;;
    *) say "add this to your shell profile so 'cxa' is on PATH:"
       printf '        export PATH="%s:$PATH"\n' "$BIN_DIR" ;;
  esac
  return 0
}

register || { bad "could not register the cxa command"; exit 4; }

# ---------------------------------------------------------------- 4. smoke
VER=$( cd "$ROOT" && node src/cli.mjs --version 2>/dev/null || true )
if [ -z "$VER" ]; then
  bad "smoke test failed: 'node src/cli.mjs --version' printed nothing"
  exit 4
fi
ok "smoke test: cxa $VER"

cat <<'NEXT'

Next:
  cxa setup          environment -> login -> verify  (the only required step)
  cxa auth status    run this first whenever something looks empty
  cxa check          5 gates, each red item carries evidence

Docs: QUICKSTART.md (3 min) / docs/AI-安装引导.md (for your AI) / AGENT-CONTRACT.md
NEXT
