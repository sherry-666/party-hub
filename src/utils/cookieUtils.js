export const setCookie = (name, value, days = 30) => {
  const date = new Date();
  date.setTime(date.getTime() + (days * 24 * 60 * 60 * 1000));
  const expires = "expires=" + date.toUTCString();
  const stringifiedValue = typeof value === 'string' ? value : JSON.stringify(value);
  // Encoded, because a raw ";" (e.g. in a nickname) would cut the cookie short.
  document.cookie = name + "=" + encodeURIComponent(stringifiedValue) + ";" + expires + ";path=/;SameSite=Strict";
};

export const getCookie = (name) => {
  const nameEQ = name + "=";
  const entry = document.cookie.split(';').map(c => c.trim()).find(c => c.startsWith(nameEQ));
  if (!entry) return null;
  const raw = entry.substring(nameEQ.length);
  try {
    return decodeURIComponent(raw);
  } catch (e) {
    return raw; // Written before values were encoded
  }
};

// Kept apart from getCookie: a room code like "2E34" is also valid JSON (2e+34).
export const getJsonCookie = (name) => {
  try {
    return JSON.parse(getCookie(name));
  } catch (e) {
    return null;
  }
};

export const deleteCookie = (name) => {
  document.cookie = name + "=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/;";
};
