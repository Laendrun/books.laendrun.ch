#!/bin/sh
# Builds the in-browser demo into demo/dist. It runs the real backend on a throwaway database.
set -e
cd "$(dirname "$0")/.."
rm -rf demo/dist && mkdir -p demo/dist/src
cp -r public/fonts public/style.css public/ui.js public/theme.js public/books.js public/changelog.js public/decor.js public/review.js public/icon.svg demo/demo.js demo/vendor/sql-asm.js demo/dist/
cp schema.sql demo/dist/schema.sql.txt
cp src/wrap.js demo/dist/src/
for f in api catalog library lookup; do sed "s#'../public/#'../#" src/$f.js > demo/dist/src/$f.js; done
sed -e 's#<body>#<body><p class="demo">Démo avec des livres d’exemple et des dates inventées. Essaie l’ISBN 9782070612758. Tout se réinitialise au rechargement.</p>#' \
 -e 's#<!--demo-->#<script src="sql-asm.js"></script>#' -e 's#src="ui.js"#src="demo.js"#' \
 -e '/rel="manifest"/d' -e '/apple-touch-icon/d' public/index.html > demo/dist/index.html
