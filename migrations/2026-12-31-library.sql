-- What the communal library said about each ISBN in someone's books to read. Never holds whose book it is.
-- `status` is in the library's words, or empty if it doesn't have the book.
CREATE TABLE IF NOT EXISTS library (
  isbn TEXT PRIMARY KEY,
  status TEXT NOT NULL,
  checked TEXT NOT NULL
);
