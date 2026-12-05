/**
 * Optional low-tech PIN gate configuration for standalone public web hosting.
 * Automatically ignored when running inside the local Chrome Side Panel extension.
 *
 * To enable on a public web server (e.g., GitHub Pages):
 *   1. Generate a SHA-256 hash of your lab PIN:
 *        node -e "console.log(require('crypto').createHash('sha256').update('2468').digest('hex'))"
 *   2. Set `enabled: true` and paste the hex string into `pinSha256`.
 */
window.FIA_PIN_CONFIG = {
  enabled: false,
  pinSha256: ''
};
