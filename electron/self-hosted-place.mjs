// One self-hosted place the desktop can list as the single "cloud" the places-together machinery already understands:
// the person's own always-on machine (a Mac serving OpenMausBot on the LAN). Its address and name come from the
// environment, never from source, so the checkout holds no one's machine; the field name is `places`, so more than one
// remote can join later without renaming.
//
//   OMB_PLACES_MAC='{"origin":"http://192.168.8.13:8899","name":"Mac mini"}'
//
// Paring is a one-time, interactive exchange, never an environment secret: the person starts a pairing on the self-hosted
// machine, pastes that one-time code in the window, and the session token it redeems is kept in this computer's own
// isolated data folder (0o600, bound to that origin, no log line). The code itself is read once and never held beyond the
// exchange; a restart pairs again only because the past token was refused or gone, never by re-using an old code.
import fs from "node:fs";

const record = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

function originOk(value) {
  if (typeof value !== "string" || value.length > 300) return null;
  try {
    const url = new URL(value);
    if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password || value !== url.origin) return null;
    return url.origin;
  } catch {
    return null;
  }
}

/** The person's configuration for the self-hosted place, or null when none is set. */
export function selfHostedPlace(env = process.env) {
  const raw = env?.OMB_PLACES_MAC;
  if (typeof raw !== "string" || !raw.trim()) return null;
  let parsed = null;
  try { parsed = JSON.parse(raw); } catch { return null; }
  if (!record(parsed)) return null;
  const origin = originOk(parsed.origin);
  if (!origin) return null;
  const name = typeof parsed.name === "string" ? parsed.name.trim().slice(0, 60) : "";
  return { origin, name };
}

const SESSION_TOKEN = /^omb_sess_[\w-]{8,256}$/;

/** The one redeemable token kept for a self-hosted place: its origin, and the already-redeemed session token only. The
 *  token's own format is checked on write (plaintext); at rest it may be ciphertext, so read only requires a non-empty
 *  string and the consumer re-validates after decrypting. */
function parseToken(raw) {
  if (!record(raw)) return null;
  const origin = typeof raw.origin === "string" ? originOk(raw.origin) : null;
  if (!origin) return null;
  return typeof raw.token === "string" && raw.token.length > 0 ? { origin, token: raw.token } : null;
}

function jsonFile(file) {
  return {
    read: () => JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "")),
    write: value => {
      const temporary = `${file}.${process.pid}.tmp`;
      try {
        fs.writeFileSync(temporary, JSON.stringify(value), { mode: 0o600 });
        fs.renameSync(temporary, file);
      } catch (error) {
        try { fs.rmSync(temporary, { force: true }); } catch {}
        throw error;
      }
    },
  };
}

/**
 * A session token for the self-hosted place, bound to that place's origin, kept on this computer's isolated data folder
 * with 0o600 and never logged. `file`: an absolute path under the desktop's own userData (never the checkout). It holds
 * nothing of the pairing code: only the already-redeemed token. A token written for one origin is never read back for
 * another, so a moved or swapped store cannot be replayed against a different machine.
 *
 * `encrypt`/`decrypt` (both optional, and given or absent together) hold the token with the operating system's own
 * protection: the token is never written in the clear, only its ciphertext. When a caller passes them it must pass
 * functions that reject when the OS store is unavailable or unreadable, so a token that cannot be protected is not
 * written in plaintext underneath the caller's guard. Without them the store writes the token as plain text (tests and
 * the non-packaged developer's build), because there the token is a throwaway in a 0o600 scratch folder.
 */
export function selfHostedTokenStore({ file, json = jsonFile(file), encrypt = null, decrypt = null }) {
  return {
    read(origin) {
      try {
        const held = parseToken(json.read());
        if (!held || held.origin !== origin) return null;
        const plain = decrypt ? decrypt(held.token) : held.token;
        if (typeof plain !== "string" || !SESSION_TOKEN.test(plain)) return null;
        return plain;
      } catch { return null; }
    },
    write(origin, token) {
      const checked = originOk(origin);
      if (!checked || typeof token !== "string" || !SESSION_TOKEN.test(token)) return false;
      let stored = token;
      if (encrypt) {
        try {
          stored = encrypt(token);
          if (typeof stored !== "string" || stored.length === 0) return false;
        } catch { return false; }
      }
      json.write({ origin: checked, token: stored });
      return true;
    },
    clear() {
      try { json.write({}); } catch {}
    },
  };
}

/** Fetch a configured self-hosted origin with its saved token; other origins retain their own session. */
export function selfHostedFetch({ place, token, fetch: request }) {
  return (url, init = {}) => {
    const target = place();
    if (!target || new URL(url).origin !== target.origin) return request(url, init);
    const held = token()?.read(target.origin);
    const headers = new Headers(init.headers);
    if (held) headers.set("authorization", `Bearer ${held}`);
    return request(url, { ...init, headers, credentials: "omit", redirect: "error" });
  };
}
