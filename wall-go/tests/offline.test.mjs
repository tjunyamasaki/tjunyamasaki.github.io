import test from "node:test";
import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import { createLocalRoom, loadLocal } from "../../js/localRoom.js";
import { createGame, reduce } from "../rules.mjs";

const base = new URL("../", import.meta.url);
const read = (url) => readFile(url, "utf8");

test("everything the offline game loads is in the offline cache", async () => {
  const cached = [...(await read(new URL("sw.js", base))).match(/const FILES = \[([^\]]*)/)[1].matchAll(/"([^"]+)"/g)].map((m) => new URL(m[1], base).href);
  const needed = new Set();
  const visit = async (url) => {
    if (needed.has(url)) return;
    needed.add(url);
    const source = await read(new URL(url));
    for (const [, path] of source.matchAll(/(?:from|new URL\()\s*"(\.[^"]+)"/g)) await visit(new URL(path, url).href);
  };
  for (const [, path] of (await read(new URL("index.html", base))).matchAll(/(?:src|href)="(\.\/[^"]+)"/g)) {
    if (/\.js$/.test(path)) await visit(new URL(path, base).href);
    else needed.add(new URL(path, base).href);
  }
  assert.deepEqual([...needed].filter((url) => !cached.includes(url)), []);
  assert.ok(needed.size > 8);
  // js/config.js is written by the deploy, so it is absent in development.
  for (const url of cached) if (!url.endsWith("/js/config.js")) await access(new URL(url));
});

test("one device can seat, rename and remove several people, and picks up where it left off", async () => {
  const saved = new Map();
  globalThis.localStorage = { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v) };
  const actor = (s) => (s.phase === "lobby" ? s.players[0].id : s.players[s.turn].id);
  let state;
  const room = createLocalRoom({ app: "t", reduce, actor, onState: (s) => (state = s) });
  const ctx = { now: 0, random: Math.random };
  room.open(reduce(createGame({ timer: 0 }), { type: "join", by: "local-1", name: "Ana" }, ctx));
  await room.act({ type: "join", as: "local-2", name: "Bia" });
  await room.act({ type: "join", as: "local-2", name: "Beatriz" });
  await room.act({ type: "join", as: "local-3", name: "Caio" });
  await room.act({ type: "kick", id: "local-3" });
  assert.deepEqual(state.players.map((p) => p.name), ["Ana", "Beatriz"]);
  await room.act({ type: "start" });
  for (let cell = 0; state.phase === "place"; cell++) {
    if (!state.pieces.some((p) => p.cell === cell)) await room.act({ type: "place", cell, piece: "round" });
  }
  assert.equal(state.phase, "play");
  assert.deepEqual(loadLocal("t"), JSON.parse(JSON.stringify(state)));
});
