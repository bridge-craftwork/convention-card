#!/bin/sh
# The form views' page images (docs/DESIGN.md, "Three views"): each ACBL
# template's card page, blank and without its form fields, as a lossless
# WebP. Run again when a template changes. Needs poppler (pdftoppm) and
# cwebp (Homebrew: poppler, webp).
set -e
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
for t in classic:acbl-classic-2023 new:acbl-new; do
  name=${t%%:*}; file=${t#*:}
  pdftoppm -r 216 -f 1 -l 1 -hide-annotations -png "assets/templates/$file.pdf" "$tmp/$name"
  cwebp -quiet -lossless -z 9 "$tmp/$name-1.png" -o "assets/forms/acbl-$name-1.webp"
done
rm -r "$tmp"
ls -l assets/forms
