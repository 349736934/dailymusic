#!/bin/sh
# Writes docs/upstream-diff/public.patch: everything Daily Music changed in MineRadio's public/ folder.
#   scripts/make-upstream-diff.sh <folder with a MineRadio checkout at the commit named in MODIFICATIONS.md>
# Files that were taken out are listed by name only.
set -eu
here=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d)
mkdir "$work/mineradio" "$work/daily-music"
cp -R "$1/public" "$work/mineradio/public"
cp -R "$here/public" "$work/daily-music/public"
(cd "$work" && git diff --no-index --no-color --irreversible-delete mineradio daily-music > "$here/docs/upstream-diff/public.patch") || [ $? -eq 1 ]
rm -r "$work"
