import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// The store reads DATA_DIR at import time, so point it at a temp dir first.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "taskboard-test-"));
process.env.DATA_DIR = tmp;
fs.mkdirSync(path.join(tmp, "uploads"), { recursive: true });

const dataFile = path.join(tmp, "tasks.json");
let n = 0;
// Fresh module instance per test: clears the JSON file, then re-imports with a
// cache-busting query so the in-memory note list starts empty.
const fresh = async () => {
  fs.rmSync(dataFile, { force: true });
  return import(`../store.js?i=${++n}`);
};

after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test("addNote fills defaults and persists", async () => {
  const store = await fresh();
  const note = store.addNote({ author: "  Prajwal ", text: "hello" });
  assert.equal(note.author, "Prajwal");
  assert.equal(note.text, "hello");
  assert.equal(note.category, "general");
  assert.equal(note.bg, 0);
  assert.equal(note.likes, 0);
  assert.equal(note.image, null);
  assert.match(note.id, /^[a-z0-9]+-[a-z0-9]+$/);
  const saved = JSON.parse(fs.readFileSync(dataFile, "utf8"));
  assert.equal(saved.length, 1);
  assert.equal(saved[0].id, note.id);
});

test("addNote requires text or image", async () => {
  const store = await fresh();
  assert.throws(() => store.addNote({ author: "x" }), /text or image is required/);
});

test("addNote clamps bg and rejects non-http image values", async () => {
  const store = await fresh();
  const bad = store.addNote({ text: "t", bg: 99, image: "javascript:alert(1)" });
  assert.equal(bad.bg, 0);
  assert.equal(bad.image, null);
  const ok = store.addNote({ text: "t2", bg: 7, image: "/uploads/x.png" });
  assert.equal(ok.bg, 7);
  assert.equal(ok.image, "/uploads/x.png");
});

test("listNotes is newest first and filters", async () => {
  const store = await fresh();
  const a = store.addNote({ author: "A", text: "first", category: "work" });
  const b = store.addNote({ author: "B", text: "second", category: "general" });
  assert.deepEqual(store.listNotes().map((x) => x.id), [b.id, a.id]);
  assert.deepEqual(store.listNotes({ author: "a" }).map((x) => x.id), [a.id]);
  assert.deepEqual(store.listNotes({ category: "work" }).map((x) => x.id), [a.id]);
  assert.equal(store.listNotes({ category: "nope" }).length, 0);
});

test("searchNotes matches text and author, case-insensitive", async () => {
  const store = await fresh();
  const a = store.addNote({ author: "Qtest", text: "Deploying the MCP server" });
  store.addNote({ author: "Claude", text: "unrelated" });
  assert.deepEqual(store.searchNotes("mcp").map((x) => x.id), [a.id]);
  assert.deepEqual(store.searchNotes("QTEST").map((x) => x.id), [a.id]);
  assert.equal(store.searchNotes("zzz").length, 0);
});

test("likeNote increments, decrements and never goes negative", async () => {
  const store = await fresh();
  const note = store.addNote({ text: "like me" });
  assert.equal(store.likeNote(note.id).likes, 1);
  assert.equal(store.likeNote(note.id, -1).likes, 0);
  assert.equal(store.likeNote(note.id, -1).likes, 0);
  assert.equal(store.likeNote("missing"), null);
});

test("deleteNote removes and reports", async () => {
  const store = await fresh();
  const note = store.addNote({ text: "bye" });
  assert.equal(store.deleteNote(note.id), true);
  assert.equal(store.deleteNote(note.id), false);
  assert.equal(store.listNotes().length, 0);
});

test("legacy task objects migrate to notes", async () => {
  fs.writeFileSync(
    dataFile,
    JSON.stringify([{ id: "old1", title: "legacy title", owner: "PJ", done: true, createdAt: "2024-01-01T00:00:00.000Z" }])
  );
  const store = await import(`../store.js?i=${++n}`);
  const notes = store.listNotes();
  assert.equal(notes.length, 1);
  assert.equal(notes[0].text, "legacy title");
  assert.equal(notes[0].author, "PJ");
  assert.equal(notes[0].category, "general");
});
