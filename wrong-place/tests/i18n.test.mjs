import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PT, pickLanguage } from "../i18n.mjs";
import { PLACES } from "../places.mjs";
import { PLACES_PT } from "../places.pt.mjs";
import { MAX_PLAYERS, MIN_PLAYERS } from "../rules.mjs";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");
const slots = (text) => (text.match(/\{\w+\}/g) || []).sort();

test("every place and role has a Portuguese name", () => {
  assert.equal(PLACES_PT.length, PLACES.length);
  assert.equal(new Set(PLACES_PT.map((p) => p.name)).size, PLACES.length);
  for (const p of PLACES_PT) assert.equal(new Set(p.roles).size, 7, p.name);
});

test("every message on the page, in the shell and in the rules is translated", async () => {
  const found = new Set();
  for (const file of ["../app.js", "../../js/liveApp.js"]) {
    for (const [, text] of (await read(file)).matchAll(/\bt\("([^"]+)"/g)) found.add(text);
  }
  const html = await read("../index.html");
  for (const [, , text] of html.matchAll(/<(\w+)[^>]*\bdata-t\b(?!-)[^>]*>([^<]+)</g)) found.add(text.trim().replace(/\s+/g, " "));
  for (const [, text] of html.matchAll(/data-t-label="([^"]+)"/g)) found.add(text);
  for (const [, text] of (await read("../../js/liveRoom.js")).matchAll(/new Error\("([^"]+)"/g)) found.add(text);
  for (const [, text] of (await read("../../js/liveApp.js")).matchAll(/new Error\("([^"]+ [^"]+ [^"]+)"/g)) found.add(text);
  for (const [, , text] of (await read("../rules.mjs")).matchAll(/fail\((["`])(.+?)\1\)/g)) {
    found.add(text.replace("${MIN_PLAYERS}", MIN_PLAYERS).replace("${MAX_PLAYERS}", MAX_PLAYERS));
  }
  assert.ok(found.size > 90, `only found ${found.size}`);
  assert.deepEqual([...found].filter((text) => !PT[text]), []);
  for (const [en, pt] of Object.entries(PT)) assert.deepEqual(slots(pt), slots(en), en);
});

test("language: the saved choice wins, then the browser's first language", () => {
  assert.equal(pickLanguage("en", ["pt-BR"]), "en");
  assert.equal(pickLanguage(null, ["pt-BR", "en"]), "pt");
  assert.equal(pickLanguage(null, ["en-US", "pt-BR"]), "en");
  assert.equal(pickLanguage(null, []), "en");
});
