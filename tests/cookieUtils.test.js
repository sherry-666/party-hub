import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { deleteCookie, getCookie, getJsonCookie, setCookie } from '../src/utils/cookieUtils.js';

// Just enough of document.cookie: values end at the first ";", like in a browser.
beforeEach(() => {
  const jar = new Map();
  globalThis.document = {
    get cookie() { return [...jar].map(([k, v]) => `${k}=${v}`).join('; '); },
    set cookie(line) {
      const [pair, ...attributes] = line.split(';');
      const [name, ...value] = pair.split('=');
      const expires = attributes.find(a => a.trim().startsWith('expires='))?.split('=')[1];
      if (expires && new Date(expires) < new Date()) jar.delete(name);
      else jar.set(name, value.join('='));
    }
  };
});

test('nicknames with special characters survive', () => {
  const user = { name: 'A;B=C, 100% 小明 🎉"', id: '1' };
  setCookie('user_info', user);
  assert.deepEqual(getJsonCookie('user_info'), user);
});

test('room codes that look like numbers stay text', () => {
  ['2E34', '2345', '9E99'].forEach(code => {
    setCookie('active_room_code', code);
    assert.equal(getCookie('active_room_code'), code);
  });
});

test('cookies written before encoding was added still load', () => {
  document.cookie = 'user_info={"name":"100%","id":"1"}';
  assert.deepEqual(getJsonCookie('user_info'), { name: '100%', id: '1' });
  document.cookie = 'user_info={"name":"A'; // Cut off by a ";" in the nickname
  assert.equal(getJsonCookie('user_info'), null);
});

test('missing and deleted cookies are null', () => {
  assert.equal(getCookie('nope'), null);
  assert.equal(getJsonCookie('nope'), null);
  setCookie('x', '1');
  deleteCookie('x');
  assert.equal(getCookie('x'), null);
});
