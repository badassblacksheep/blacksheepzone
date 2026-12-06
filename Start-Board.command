#!/bin/zsh
set -eu
cd -- "${0:A:h}"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null || ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 24 ? 0 : 1)'; then
  echo 'Install Node.js 24 or later from nodejs.org, then run Start-Board.command again.' >&2
  exit 1
fi
if [[ ${1:-} == --foreground ]]; then
  if [[ $# -gt 2 || ( $# -eq 2 && $2 != --public && $2 != --local ) ]]; then
    echo "Usage: ./Start-Board.command --foreground [--public|--local]" >&2
    exit 2
  fi
  umask 077
  camp_dir="$HOME/Library/Application Support/BlackSheepZone"
  export BOARD_DB="$camp_dir/board.sqlite" PORT=8787
  export BOARD_ORIGIN="http://127.0.0.1:8787"
  if [[ -s "$camp_dir/origin" ]]; then BOARD_ORIGIN="$(<"$camp_dir/origin")"; fi
  case ${2:-} in
    --public) BOARD_ORIGIN="https://badassblacksheep.org" ;;
    --local) BOARD_ORIGIN="http://127.0.0.1:8787" ;;
  esac
  if [[ ! -f "$BOARD_DB" ]]; then node board/manage.mjs owner; fi
  echo "Open $BOARD_ORIGIN/join using your owner code. Keep this Terminal tab open. Ctrl-C stops the board."
  exec /usr/bin/caffeinate -s "$(command -v node)" "$PWD/board/server.mjs"
fi
exec node scripts/install-mac.mjs "$@"
