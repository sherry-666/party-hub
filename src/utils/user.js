import { getJsonCookie, setCookie } from './cookieUtils';
import { createId } from './createId';

// `secret` proves to the server that this browser owns the seat; other players
// only ever see `id`.
export const saveUser = ({ name, id, secret }) => {
  const user = { name, id: id || createId(), secret: secret || createId() };
  setCookie('user_info', user, 30);
  return user;
};

export const loadUser = () => {
  const stored = getJsonCookie('user_info');
  return stored?.name ? saveUser(stored) : null;
};
