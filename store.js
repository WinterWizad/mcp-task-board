import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "data");
const DATA_FILE = path.join(DATA_DIR, "tasks.json");

export const CATEGORIES = ["general", "cute-insult", "work"];
export const BACKGROUND_COUNT = 10;

let notes = load();

function newId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function load() {
  try {
    const raw = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
    // Migrate legacy {title, owner, done} task objects into notes
    return raw.map((t) => ({
      id: t.id ?? newId(),
      text: t.text ?? t.title ?? "",
      author: t.author ?? t.owner ?? "anonymous",
      category: CATEGORIES.includes(t.category) ? t.category : "general",
      bg: Number.isInteger(t.bg) ? t.bg : 0,
      image: typeof t.image === "string" ? t.image : null,
      likes: Number.isInteger(t.likes) ? t.likes : 0,
      createdAt: t.createdAt ?? new Date().toISOString(),
    }));
  } catch {
    return [];
  }
}

function persist() {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  fs.writeFileSync(DATA_FILE, JSON.stringify(notes, null, 2));
}

export function listNotes({ author, category } = {}) {
  let out = [...notes];
  if (author)
    out = out.filter(
      (n) => n.author.toLowerCase() === String(author).trim().toLowerCase()
    );
  if (category) out = out.filter((n) => n.category === category);
  // newest first; equal timestamps fall back to insertion order (later wins)
  return out
    .map((n, i) => ({ n, i }))
    .sort((x, y) => new Date(y.n.createdAt) - new Date(x.n.createdAt) || y.i - x.i)
    .map((x) => x.n);
}

export const UPLOAD_DIR = path.join(DATA_DIR, "uploads");

export function addNote({ author, text, category, bg, image }) {
  const img = String(image || "").trim();
  const note = {
    id: newId(),
    author: String(author || "").trim() || "anonymous",
    text: String(text || "").trim(),
    category: CATEGORIES.includes(category) ? category : "general",
    bg:
      Number.isInteger(bg) && bg >= 0 && bg < BACKGROUND_COUNT ? bg : 0,
    image:
      img.startsWith("http://") ||
      img.startsWith("https://") ||
      img.startsWith("/uploads/")
        ? img
        : null,
    likes: 0,
    createdAt: new Date().toISOString(),
  };
  if (!note.text && !note.image) throw new Error("text or image is required");
  notes.push(note);
  persist();
  return note;
}

export function deleteNote(id) {
  const before = notes.length;
  notes = notes.filter((n) => String(n.id) !== String(id));
  if (notes.length === before) return false;
  persist();
  return true;
}

export function searchNotes(query) {
  const q = String(query).toLowerCase();
  return notes.filter(
    (n) =>
      n.text.toLowerCase().includes(q) || n.author.toLowerCase().includes(q)
  );
}

export function likeNote(id, delta = 1) {
  const note = notes.find((n) => String(n.id) === String(id));
  if (!note) return null;
  note.likes = Math.max(0, (note.likes || 0) + delta);
  persist();
  return note;
}

export function version() {
  const last = notes[notes.length - 1];
  return `${notes.length}:${last ? last.id : "-"}:${last ? last.createdAt : "-"}`;
}
