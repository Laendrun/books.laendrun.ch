CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  recovery_hash TEXT NOT NULL,
  created TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
-- One row per book. `data` is the book as JSON; its fields are listed in cleanBook() in public/books.js.
-- `rev` goes up with each save, so an old copy on another device can't overwrite a newer one.
CREATE TABLE IF NOT EXISTS books (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  rev INTEGER NOT NULL,
  data TEXT NOT NULL,
  updated TEXT NOT NULL,
  PRIMARY KEY (user_id, id)
);
-- What is known about each ISBN, shared by all accounts. Never holds who has a book, nor notes, ratings or dates.
-- `checked` is when the nightly job last searched for it.
CREATE TABLE IF NOT EXISTS catalogue (
  isbn TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  authors TEXT NOT NULL,
  pages INTEGER,
  published TEXT NOT NULL,
  cover TEXT NOT NULL,
  checked TEXT,
  series TEXT NOT NULL DEFAULT '',
  volume REAL
);
-- What the communal library said about each ISBN in someone's books to read. Never holds whose book it is.
-- `status` is in the library's words, or empty if it doesn't have the book.
CREATE TABLE IF NOT EXISTS library (
  isbn TEXT PRIMARY KEY,
  status TEXT NOT NULL,
  checked TEXT NOT NULL
);
