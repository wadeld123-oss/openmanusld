import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { selfHostedPlace, selfHostedTokenStore } from "./self-hosted-place.mjs";

test("selfHostedPlace reads a plain LAN origin and name, and nothing when unset", () => {
  assert.equal(selfHostedPlace({}), null);
  assert.equal(selfHostedPlace({ OMB_PLACES_MAC: "" }), null);
  assert.equal(selfHostedPlace({ OMB_PLACES_MAC: "not json" }), null);
  assert.deepEqual(selfHostedPlace({ OMB_PLACES_MAC: JSON.stringify({ origin: "http://192.168.8.13:8899", name: "Mac mini" }) }),
    { origin: "http://192.168.8.13:8899", name: "Mac mini" });
});

test("a self-hosted origin must be a whole http origin with no credentials, never with a path or userinfo", () => {
  const place = (origin) => selfHostedPlace({ OMB_PLACES_MAC: JSON.stringify({ origin }) });
  assert.equal(place("http://192.168.8.13:8899/path"), null);
  assert.equal(place("http://user:pass@192.168.8.13:8899"), null);
  assert.equal(place("ftp://192.168.8.13:8899"), null);
  assert.deepEqual(place("https://mac.example.com"), { origin: "https://mac.example.com", name: "" });
});

const tmp = () => {
  const dir = mkdtempSync(path.join(tmpdir(), "self-hosted-place-"));
  const file = path.join(dir, "token.json");
  return { dir, file };
};
const TOKEN = "omb_sess_" + "a".repeat(48);

test("the token store writes only a redeemable token for one origin, and reads it back for that origin alone", () => {
  const { dir, file } = tmp();
  try {
    const store = selfHostedTokenStore({ file });
    assert.equal(store.read("http://192.168.8.13:8899"), null);
    assert.equal(store.write("http://192.168.8.13:8899", TOKEN), true);
    assert.equal(store.read("http://192.168.8.13:8899"), TOKEN);
    // Never replayed against a different machine: a swapped or moved store answers nothing for another origin.
    assert.equal(store.read("http://another.example:8899"), null);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("the store refuses a token that is not the server's session-token shape, and a credential never lands in the file", () => {
  const { dir, file } = tmp();
  try {
    const store = selfHostedTokenStore({ file });
    assert.equal(store.write("http://192.168.8.13:8899", "AAAA-BBBB-CCCC"), false);
    assert.equal(store.write("http://192.168.8.13:8899", ""), false);
    assert.equal(store.read("http://192.168.8.13:8899"), null);
    // Nothing is written on a refused token, so a pairing code can never be kept.
    assert.throws(() => readFileSync(file, "utf8"));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("clear drops the held token, after which a fresh pairing is the only way back", () => {
  const { dir, file } = tmp();
  try {
    const store = selfHostedTokenStore({ file });
    assert.equal(store.write("http://192.168.8.13:8899", TOKEN), true);
    assert.equal(store.read("http://192.168.8.13:8899"), TOKEN);
    store.clear();
    assert.equal(store.read("http://192.168.8.13:8899"), null);
    // A corrupted or foreign file reads as nothing held, never a thrown token.
    writeFileSync(file, JSON.stringify({ origin: "http://192.168.8.13:8899", token: "junk" }));
    assert.equal(store.read("http://192.168.8.13:8899"), null);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("an encrypted store never writes the token in the clear, and reads it back only through the OS protection", () => {
  const { dir, file } = tmp();
  const encrypt = (value) => Buffer.from(value, "utf8").toString("base64");
  const decrypt = (value) => Buffer.from(value, "base64").toString("utf8");
  try {
    const store = selfHostedTokenStore({ file, encrypt, decrypt });
    assert.equal(store.write("http://192.168.8.13:8899", TOKEN), true);
    // At rest the token is ciphertext, never the plaintext token itself.
    const onDisk = JSON.parse(readFileSync(file, "utf8"));
    assert.notEqual(onDisk.token, TOKEN);
    assert.equal(store.read("http://192.168.8.13:8899"), TOKEN);
    store.clear();
    assert.equal(store.read("http://192.168.8.13:8899"), null);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a write that cannot be protected (encrypt throws) refuses to store the token in the clear", () => {
  const { dir, file } = tmp();
  const encrypt = () => { throw new Error("OS store unavailable"); };
  const decrypt = (value) => value;
  try {
    const store = selfHostedTokenStore({ file, encrypt, decrypt });
    assert.equal(store.write("http://192.168.8.13:8899", TOKEN), false);
    assert.throws(() => readFileSync(file, "utf8"));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a token it cannot decrypt reads as nothing held, never a garbled token", () => {
  const { dir, file } = tmp();
  const encrypt = (value) => Buffer.from(value, "utf8").toString("base64");
  const decrypt = () => { throw new Error("unreadable"); };
  try {
    const store = selfHostedTokenStore({ file, encrypt, decrypt });
    assert.equal(store.write("http://192.168.8.13:8899", TOKEN), true);
    assert.equal(store.read("http://192.168.8.13:8899"), null);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
