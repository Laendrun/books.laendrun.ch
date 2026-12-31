# Bookshelf

A personal reading tracker with three categories: to read, reading and read. Finished books stand on a shelf for each year. The books being read lie open on book stands on this year's shelf, with a bookmark. Books can belong to a series, and the list of books to read is grouped by series. The site is in French.

A read book can be read again, alone or with its whole series. Each reading keeps its own dates and progress, stands on the shelf of its own year, and counts in that year's statistics. The rating and the comments belong to the book, not to one reading.

A book borrowed from the library can have the date when it has to be back (`due`). "En cours" lists all borrowed books, whatever their category, the most urgent first, until "Rendu" clears the date. It belongs to the account and never goes into the shared `catalogue` table.

The statistics page shows the books and pages read per month or per year, the most-read authors, the average time to finish a book, and the current and longest streak of days with reading. It uses only the dates, page counts and authors already stored. A book counts on the day it was finished. A day counts for the streak if progress was saved or a book was finished on it.

The reading calendar on the same page has one square a day, darker with more pages (`LEVELS` in `public/books.js`). Pages count on the day they were saved, and the rest of a book on the day it was finished. A book finished without any saved progress leaves a day with unknown pages.

"Bilan en PDF" makes one A4 page about a year, to share or download: its shelf, totals, first and last book, longest, shortest, fastest and best rated, and the calendar. `public/review.js` draws it in the browser and writes the PDF itself, so nothing is sent anywhere. The page is a picture, so its text can't be selected. Comments are left out.

Three cats live around the shelves, each in one place on one of the first four bookcases, and change places every day. Each year can also earn 12 decorations for its shelf, from the books and pages read that year, the most books finished in one month, and the longest streak. They are worked out from the books, so nothing extra is stored. The list is `REWARDS` in `public/decor.js`, where the thresholds can be changed.

Tap a cat to stroke it: it purrs, rolls over or changes places with another cat. The shelves and the cats' hats follow the seasons, whose dates are `SEASONS` in `public/decor.js`. From 21:00 to 7:00, or the hours chosen under Compte (`public/theme.js`), or when the theme chosen under Compte is dark, it is night (`setTheme` in `public/ui.js`, which also notices some browsers that darken pages themselves, but not Samsung Internet, whose settings have to change instead): the lamp and candle that were earned light up, and the cats sleep together. Some books lie in small piles, but a series is never split between a pile and the shelf. The names that screen readers say for the cats are `called` in `COATS`.

Each person has an account. Books are stored in the database under that account, not in the browser.

## Put it on Cloudflare (Workers and D1)

Run these in this folder:

    npx wrangler@4 login
    npx wrangler@4 d1 create bookshelf

Copy the `database_id` it prints into `wrangler.toml`. If it offers to edit the file for you, answer no. Then:

    npx wrangler@4 d1 execute bookshelf --remote --file schema.sql
    npx wrangler@4 deploy
    npx wrangler@4 secret put INVITE_CODE

The last command asks for the invite code that people need to create an account. Use a long random one. Until it is set, nobody can sign up. To close sign-up again, run `npx wrangler@4 secret delete INVITE_CODE`. Existing accounts keep working.

`wrangler.toml` connects `books.laendrun.ch`. Change it there if you want another address. The domain can't already have a CNAME record for that name.

To deploy on every push, connect the GitHub repository in Cloudflare with no build command and `npx wrangler deploy` as the deploy command.

## Book lookup

ISBNs are looked up in Open Library, which is free and needs no key. Google Books can fill the gaps, but it only answers with an API key. To use it, create a key in Google Cloud with the Books API enabled, then:

    npx wrangler@4 secret put GOOGLE_BOOKS_KEY

On a phone whose browser can read barcodes, such as Chrome on Android, the "Scanner" button reads the ISBN with the camera. The picture never leaves the phone. Scanning needs HTTPS.

The site can be installed as an app, from "Compte" or from the browser's menu. It also opens without a connection.

## Sharing to the app

Once the site is installed on Android with Chrome, "Biblio" is in the share menu of other apps (`share_target` in `public/manifest.json`). Shared text with an ISBN opens the search on that book. Other text is searched as a title. A link alone has neither, and a message says so.

## Versions

`public/changelog.js` lists what changed in each version, in French. "Compte" shows the version of the open page, says if the server has a newer one, and opens the list under "Nouveautés". Add an entry at the top with every change that people can notice.

## Offline

`public/sw.js` keeps a copy of the site's files, and the page keeps the last version of the signed-in person's books. Offline, someone can look at their books, save the page they are at, and start, finish or read a book again. Adding books and every other change need a connection. Cover images aren't kept, so the drawn covers show instead.

Progress saved offline waits in `localStorage`, apart for each account, as small steps with the day they were made (`replay` in `public/books.js`). Back online, the page loads the latest books, does the steps on them, and saves. So a change made on another device stays, and the day counts for the streak. If two devices saved a page for the same day, the one further in the book is kept.

Signing out deletes the books kept on the device. Progress not sent yet stays for that account only, and is sent the next time it signs in there.

While someone types a title or an author, the site shows matching books from the `catalogue` table that all accounts share. Pressing Enter also asks Open Library and, with a key, Google Books. Only editions with an ISBN are listed. The language filter uses what the catalogues say about each edition, or else the start of its ISBN.

## Nightly job

Every 10 minutes between 1:00 and 3:50 UTC, `src/catalog.js` takes 10 ISBNs of books with missing information, searches for them in Open Library, Google Books and the catalogue of the French national library (BnF), and fills the gaps. A book that is still incomplete is searched for again after 7 days. The times are under `[triggers]` in `wrangler.toml`.

It never changes a field that has a value, or one that its owner typed or emptied by hand (`manual` in the book's data).

What is known about each ISBN is in the `catalogue` table, which all accounts share: title, author, pages, year, cover address, series and volume. Catalogues only fill its gaps, and never give a series. A shared series is filled in when someone adds the book, not in books they already have. What a person types replaces what is there. It doesn't hold who added it. Dates, ratings and notes are never shared.

A database made before this table existed needs it once, before the new code is deployed:

    npx wrangler@4 d1 execute bookshelf --remote --file migrations/2026-12-29-catalogue.sql

One made before series were shared needs this once, also before the new code is deployed:

    npx wrangler@4 d1 execute bookshelf --remote --file migrations/2026-12-31-series.sql

## The communal library

Between 1:05 and 3:55 UTC, `src/library.js` searches for the ISBNs of books in "À lire" in the catalogue of the library of La Tour-de-Peilz (ABCDé), and "À lire" shows if they are available. It searches for 4 books every 10 minutes, 3 seconds apart, so up to 72 a night. With more than that, those that waited longest go first. At the first problem it stops until the next run.

It finds only the exact edition with that ISBN. The catalogue's pages ask robots not to follow their links, so only the answer to a search is read. The return date and the shelf are on the book's own page, which a link opens.

The `library` table keeps the answer for each ISBN, but not who wants to read it. A database made before this needs it once, before the new code is deployed:

    npx wrangler@4 d1 execute bookshelf --remote --file migrations/2026-12-31-library.sql

## Accounts

- The browser turns the password into a slow hash (PBKDF2, 600,000 rounds) and sends that. The server stores a hash of it. It never sees the password.
- The recovery code sets a new password if the old one is forgotten. Each code works once, and then a new one is shown.
- If someone loses both, only you can help. Ask them to create a new account, then move their books to it:

      npx wrangler@4 d1 execute bookshelf --remote --command "UPDATE books SET user_id = (SELECT id FROM users WHERE name = 'newname') WHERE user_id = (SELECT id FROM users WHERE name = 'oldname')"

  Be sure it is really them first.
- You can read everyone's books and notes in the database, so tell the people you invite.

## Backups

D1 can go back to any minute of the last 7 days on the free plan:

    npx wrangler@4 d1 time-travel restore bookshelf --timestamp=2026-12-29T12:00:00Z

This rewinds everyone's data. Each person can also download their books under Account, and load that file again.

## Run it locally

Needs Node 22.13 or newer. There is nothing to install.

    INVITE_CODE=test npm start

Open http://localhost:8788. The data is in `bookshelf.sqlite`.

    npm test

`sh demo/build.sh` builds the in-browser demo into `demo/dist` (serve it over HTTP). It uses the bundled sql.js 1.10.3 (MIT licence). The fonts are under the SIL Open Font License (`public/fonts/OFL.txt`).
