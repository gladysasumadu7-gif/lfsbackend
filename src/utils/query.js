export function escapeForQuery(value) {
  return String(value).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}
