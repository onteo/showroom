#!/bin/sh
# Build the wash game and publish it to the gh-pages branch of the fork.
# Forks start with GitHub Actions switched off, so this does not depend on the Pages workflow.
set -eu
root=$(cd "$(dirname "$0")/../.." && pwd)
remote=$(git -C "$root" remote get-url origin)
cd "$root"
npm run build:pages
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cp -R dist/. "$work"
touch "$work/.nojekyll"
git -C "$work" init -q -b gh-pages
git -C "$work" add -A
git -C "$work" -c user.name="$(git config user.name)" -c user.email="$(git config user.email)" \
  commit -q -m "Publish $(git rev-parse --short HEAD)"
git -C "$work" push -q --force "$remote" gh-pages
echo "Published $(git rev-parse --short HEAD) to gh-pages"
