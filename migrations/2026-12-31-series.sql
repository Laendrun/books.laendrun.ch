-- Shares the series and volume of each ISBN too.
ALTER TABLE catalogue ADD COLUMN series TEXT NOT NULL DEFAULT '';
ALTER TABLE catalogue ADD COLUMN volume REAL;

-- Starts with the series that are already in the accounts, the last saved one for each ISBN.
UPDATE catalogue SET series = json_extract(b.data, '$.series'), volume = json_extract(b.data, '$.volume')
FROM (
  SELECT data, row_number() OVER (PARTITION BY json_extract(data, '$.isbn') ORDER BY updated DESC) AS n
  FROM books WHERE json_extract(data, '$.isbn') <> '' AND json_extract(data, '$.series') <> ''
) b
WHERE b.n = 1 AND catalogue.isbn = json_extract(b.data, '$.isbn');
