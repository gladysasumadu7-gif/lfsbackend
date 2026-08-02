export function notFoundHandler(req, res) {
  res.status(404).json({ error: `No route for ${req.method} ${req.originalUrl}` });
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  console.error(err);

  if (err.code === "LIMIT_FILE_SIZE") {
    return res.status(413).json({ error: "File too large." });
  }

  const status = err.response?.status || err.status || 500;
  const message =
    err.response?.data?.error?.message || err.message || "Something went wrong.";

  res.status(status).json({ error: message });
}
