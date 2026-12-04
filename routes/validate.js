// Small shared validation helpers used by the route files.

// Returns a positive integer, or null if the value isn't one.
function toPositiveInt(value) {
  const s = String(value ?? '').trim();
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return n > 0 && Number.isSafeInteger(n) ? n : null;
}

// Escapes % and _ so user search text is matched literally inside LIKE.
function likePattern(text) {
  return '%' + String(text).replace(/[\\%_]/g, (c) => '\\' + c) + '%';
}

// Sends a 500 JSON response for unexpected database errors.
function dbError(res, err) {
  console.error(err);
  // Connection failures (e.g. MySQL not running) have an empty message, so describe them by code.
  const connCodes = ['ECONNREFUSED', 'ETIMEDOUT', 'ENOTFOUND', 'ER_ACCESS_DENIED_ERROR', 'ER_BAD_DB_ERROR'];
  const detail = connCodes.includes(err.code)
    ? `cannot connect to MySQL (${err.code}). Check that the server is running and the .env settings are correct.`
    : err.sqlMessage || err.message || err.code || 'unknown error';
  res.status(500).json({ error: 'Database error: ' + detail });
}

module.exports = { toPositiveInt, likePattern, dbError };
