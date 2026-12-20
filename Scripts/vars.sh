# Single source of truth for names and signing. Sourced by every script.

APP_NAME="Bouncer"

TEAM_ID="EE3526PL64"
SIGNING_IDENTITY="E20ADF15A9A4E3839E3E0D9BC60B5DBE81BD2F8D"   # Developer ID Application: Jacky Luong, expires 2031-09-05
NOTARY_PROFILE="bouncer"

GITHUB_REPO="jacksluong/bouncer"

# BASH_SOURCE is bash-only; $0 covers zsh
VARS_SELF="${BASH_SOURCE[0]:-$0}"
REPO_ROOT="$(cd "$(dirname "$VARS_SELF")/.." && pwd)"
BUILD_DIR="${REPO_ROOT}/build"

# Safari lists every copy that Launch Services knows as its own extension
unregister_copies() {
  local lsregister="/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister"
  local copy
  for copy in "$@"; do
    "$lsregister" -u "$copy" >/dev/null 2>&1 || true
  done
}
