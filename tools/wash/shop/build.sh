#!/bin/sh
# Render the shop pictures with Bob and store them as WebP beside the game's other assets.
set -e
cd "$(dirname "$0")"
BOB="${BOB:-$HOME/Projects/kartal-3d/arac/bob}"
OUT=../../../public/wash/shop
TMP=$(mktemp -d)
shot() {
  "$BOB" render --out "$TMP/$1.png" $3 "$2" >/dev/null
  cwebp -quiet -q 86 -resize 320 320 "$TMP/$1.png" -o "$OUT/$1.webp"
}
shot tank-water water.pipe
shot tank-foam foam.pipe
shot tank-dry air.pipe
shot up-water water.pipe "--set big=1"
shot up-foam foam.pipe "--set big=1"
shot up-dry air.pipe "--set big=1"
shot up-power nozzle.pipe
shot up-wide nozzle.pipe "--set wide=1"
shot tank-tyre tyre.pipe
shot tank-wax wax.pipe
shot tank-ceramic ceramic.pipe
rm -r "$TMP"
