/* COCOMO Christmas card — the recipient's name in the link.
   A card link carries the name as ?to=<code>. The code is the name scrambled with a key and
   a check value, so the name is not readable in the link and a mistyped or hand-edited code
   shows no name rather than a wrong one.

   This is obfuscation, not secrecy: the key is in this file, which every visitor downloads.
   Anyone who reads it can decode a link or make one. Never put anything private in a code.

   CardName.encode(name) → code      (used by make-links.html)
   CardName.decode(code) → name, or null if the code is not valid */
(() => {
  'use strict';

  // Changing the key invalidates every link already sent out.
  const KEY = 'cocomo-xmas-card · kokomo rimi pomo';
  const MAX_NAME = 40;                // characters

  const utf8 = new TextEncoder();
  const keyBytes = utf8.encode(KEY);

  // FNV-1a, 32 bit.
  function hash(bytes, h = 0x811c9dc5) {
    for (const b of bytes) {
      h ^= b;
      h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
  }

  // n bytes of keystream for one salt (xorshift32 seeded from the key and the salt).
  function stream(salt, n) {
    let s = hash([salt, salt ^ 0xa5], hash(keyBytes)) || 1;
    const out = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      s ^= s << 13; s >>>= 0;
      s ^= s >>> 17;
      s ^= s << 5; s >>>= 0;
      out[i] = (s >>> 11) & 0xff;
    }
    return out;
  }

  const check = (bytes) => hash(bytes, hash(keyBytes)) & 0xffff;

  // What may be shown as a name: no control or text-direction characters, single spaces,
  // a sensible length.
  function clean(name) {
    const s = String(name).normalize('NFC')
      .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g, ' ')
      .replace(/\s+/g, ' ').trim();
    return [...s].slice(0, MAX_NAME).join('').trim();
  }

  function encode(name) {
    const bytes = utf8.encode(clean(name));
    if (!bytes.length) return '';
    const salt = Math.floor(Math.random() * 256);
    const c = check(bytes);
    const body = new Uint8Array(bytes.length + 2);
    body.set([c >> 8, c & 0xff]);
    body.set(bytes, 2);
    const ks = stream(salt, body.length);
    const out = new Uint8Array(body.length + 1);
    out[0] = salt;
    body.forEach((b, i) => { out[i + 1] = b ^ ks[i]; });
    return btoa(String.fromCharCode(...out)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function decode(code) {
    try {
      if (!code || !/^[A-Za-z0-9_-]{4,400}$/.test(code)) return null;
      const bin = atob(code.replace(/-/g, '+').replace(/_/g, '/'));
      const raw = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
      if (raw.length < 4) return null;
      const ks = stream(raw[0], raw.length - 1);
      const body = raw.slice(1).map((b, i) => b ^ ks[i]);
      const bytes = body.slice(2);
      if (check(bytes) !== ((body[0] << 8) | body[1])) return null;
      const name = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      return clean(name) === name ? name : null;
    } catch (err) {
      return null;
    }
  }

  window.CardName = { encode, decode, clean, MAX_NAME };
})();
