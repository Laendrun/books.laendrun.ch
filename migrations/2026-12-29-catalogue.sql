-- What is known about each ISBN, shared by all accounts. Never holds who has a book, nor notes, ratings or dates.
-- `checked` is when the nightly job last searched for it.
CREATE TABLE
  IF NOT EXISTS catalogue (
    isbn TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    authors TEXT NOT NULL,
    pages INTEGER,
    published TEXT NOT NULL,
    cover TEXT NOT NULL,
    checked TEXT
  );

-- Starts it with the books that are already in the accounts.
INSERT
OR IGNORE INTO catalogue (isbn, title, authors, pages, published, cover)
SELECT
  json_extract (data, '$.isbn'),
  json_extract (data, '$.title'),
  json_extract (data, '$.authors'),
  json_extract (data, '$.pages'),
  json_extract (data, '$.published'),
  json_extract (data, '$.cover')
FROM
  books
WHERE
  json_extract (data, '$.isbn') <> '';