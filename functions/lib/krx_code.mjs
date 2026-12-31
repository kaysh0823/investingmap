/**
 * KRX short codes (ISU_SRT_CD): preserve alphanumeric 6-char keys.
 * Never strip letters (0015G0 must not become 000150).
 */

/**
 * @param {unknown} raw
 * @returns {string|null} uppercase 6-char code, or null if unusable
 */
export function normalizeKrxCode(raw) {
  const s = String(raw ?? '').trim().replace(/^"([^"]+)"$/, '$1').trim().toUpperCase();
  if (!s) return null;
  if (/^[0-9A-Z]{6}$/.test(s)) return s; // keep 0015G0, 00088K, …
  if (/^[0-9]{1,6}$/.test(s)) return s.padStart(6, '0'); // pure digits only
  if (/^A[0-9A-Z]{6}$/.test(s)) return s.slice(1);
  return null;
}
