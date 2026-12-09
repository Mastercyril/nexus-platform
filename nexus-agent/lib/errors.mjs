/** @param {number} status @param {string} message */
export function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}
