// crypto.randomUUID only exists on https:// and localhost, so it is missing when
// the game is opened through a LAN address. getRandomValues works everywhere.
export const createId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
