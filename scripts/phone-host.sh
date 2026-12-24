#!/bin/sh
set -eu
[ "$(uname -s)" = Darwin ] || exit 1
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
mkdir -p "$HOME/.relaydeck"
file="$HOME/.relaydeck/phone-host"
if [ -e "$file" ]; then
  echo "Existing phone host left in place: $file"
  exit 1
fi
umask 077
node -e 'const fs=require("node:fs"),q=s=>"\x27"+s.replaceAll("\x27","\x27\\\x27\x27")+"\x27";fs.writeFileSync(process.argv[1],"#!/bin/sh\nexec "+q(process.execPath)+" "+q(process.argv[2])+" phone-host\n",{flag:"wx",mode:0o700})' "$file" "$root/src/ai.mjs"
echo "Installed $file"
