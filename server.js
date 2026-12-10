import express from "express";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import * as store from "./store.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;

const EXT_BY_TYPE = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/gif": ".gif",
  "image/webp": ".webp",
};

// Facebook-style gradient backgrounds (index 0 = plain white card)
export const BACKGROUNDS = [
  null,
  "linear-gradient(135deg,#ff9a9e,#fecfef)",
  "linear-gradient(135deg,#a18cd1,#fbc2eb)",
  "linear-gradient(135deg,#84fab0,#8fd3f4)",
  "linear-gradient(135deg,#fccb90,#d57eeb)",
  "linear-gradient(135deg,#43e97b,#38f9d7)",
  "linear-gradient(135deg,#fa709a,#fee140)",
  "linear-gradient(135deg,#30cfd0,#330867)",
  "linear-gradient(135deg,#f093fb,#f5576c)",
  "linear-gradient(135deg,#4facfe,#00f2fe)",
];

const app = express();
app.use(express.json());

// ---------- REST API ----------

app.get("/api/meta", (_req, res) => {
  res.json({
    categories: store.CATEGORIES,
    backgrounds: BACKGROUNDS,
  });
});

app.get("/api/notes/version", (_req, res) => {
  res.json({ v: store.version() });
});

app.post("/api/upload", express.raw({ type: "image/*", limit: "5mb" }), (req, res) => {
  const ext = EXT_BY_TYPE[req.headers["content-type"]];
  if (!ext || !Buffer.isBuffer(req.body) || req.body.length === 0)
    return res.status(400).json({ error: "send an image/png, image/jpeg, image/gif or image/webp body" });
  fs.mkdirSync(store.UPLOAD_DIR, { recursive: true });
  const name = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}${ext}`;
  fs.writeFileSync(path.join(store.UPLOAD_DIR, name), req.body);
  res.status(201).json({ url: `/uploads/${name}` });
});

app.use("/uploads", express.static(store.UPLOAD_DIR));

app.get("/api/notes", (req, res) => {
  res.json({ v: store.version(), notes: store.listNotes(req.query) });
});

app.post("/api/notes", (req, res) => {
  try {
    res.status(201).json(store.addNote(req.body ?? {}));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post("/api/notes/:id/like", (req, res) => {
  const note = store.likeNote(req.params.id, 1);
  if (!note) return res.status(404).json({ error: "note not found" });
  res.json({ id: note.id, likes: note.likes });
});

app.delete("/api/notes/:id", (req, res) => {
  if (!store.deleteNote(req.params.id))
    return res.status(404).json({ error: "note not found" });
  res.json({ ok: true });
});

// ---------- MCP endpoint (Streamable HTTP, stateless) ----------

function buildMcpServer() {
  const server = new McpServer({ name: "taskboard", version: "2.0.0" });

  server.registerTool(
    "post_note",
    {
      description:
        "Post a note to the social feed. Categories: general, cute-insult (playful teasing only), work.",
      inputSchema: {
        author: z.string().min(1).describe("Name of the person posting"),
        text: z.string().min(1).describe("Content of the note"),
        category: z
          .enum(["general", "cute-insult", "work"])
          .optional()
          .describe("Category of the note; defaults to general"),
        bg: z
          .number()
          .int()
          .min(0)
          .max(store.BACKGROUND_COUNT - 1)
          .optional()
          .describe(
            `Background style index 0-${store.BACKGROUND_COUNT - 1} (0 = plain card)`
          ),
        image_url: z
          .string()
          .optional()
          .describe(
            "Optional image to attach: a public http(s) URL or an /uploads/... path on this server"
          ),
      },
    },
    async ({ author, text, category, bg, image_url }) => {
      const note = store.addNote({ author, text, category, bg, image: image_url });
      return {
        content: [
          {
            type: "text",
            text: `Posted note ${note.id} by ${note.author} [${note.category}]${note.image ? " with image" : ""}`,
          },
        ],
      };
    }
  );

  server.registerTool(
    "list_notes",
    {
      description:
        "List notes from the feed, newest first. Filter by author and/or category.",
      inputSchema: {
        author: z.string().optional().describe("Only notes posted by this person"),
        category: z
          .enum(["general", "cute-insult", "work"])
          .optional()
          .describe("Only notes in this category"),
      },
    },
    async ({ author, category }) => {
      const notes = store.listNotes({ author, category });
      if (notes.length === 0)
        return { content: [{ type: "text", text: "No notes found." }] };
      const text = notes
        .map(
          (n) =>
            `[${n.id}] (${n.createdAt.slice(0, 10)}) ${n.author} [${n.category}]: ${n.text}`
        )
        .join("\n");
      return { content: [{ type: "text", text }] };
    }
  );

  server.registerTool(
    "search_notes",
    {
      description: "Search note text and authors for a keyword.",
      inputSchema: { query: z.string().min(1).describe("Keyword to search for") },
    },
    async ({ query }) => {
      const notes = store.searchNotes(query);
      if (notes.length === 0)
        return { content: [{ type: "text", text: `No matches for "${query}".` }] };
      const text = notes
        .map((n) => `[${n.id}] ${n.author} [${n.category}]: ${n.text}`)
        .join("\n");
      return { content: [{ type: "text", text }] };
    }
  );

  server.registerTool(
    "like_note",
    {
      description:
        "Like a note. Pass unlike=true to remove a like (count goes down).",
      inputSchema: {
        id: z.string().describe("Id of the note to like"),
        unlike: z
          .boolean()
          .optional()
          .describe("Set true to remove your like"),
      },
    },
    async ({ id, unlike }) => {
      const note = store.likeNote(id, unlike ? -1 : 1);
      if (!note)
        return { content: [{ type: "text", text: `Note ${id} not found` }], isError: true };
      return {
        content: [
          {
            type: "text",
            text: `Note ${id} now has ${note.likes} like${note.likes === 1 ? "" : "s"}`,
          },
        ],
      };
    }
  );

  server.registerTool(
    "delete_note",
    {
      description: "Delete a note by its id",
      inputSchema: { id: z.string().describe("Id of the note to delete") },
    },
    async ({ id }) => {
      const ok = store.deleteNote(id);
      return {
        content: [
          { type: "text", text: ok ? `Deleted note ${id}` : `Note ${id} not found` },
        ],
        isError: !ok,
      };
    }
  );

  return server;
}

app.all("/mcp", async (req, res) => {
  if (req.method === "GET" || req.method === "DELETE") {
    res.status(405).json({
      jsonrpc: "2.0",
      error: { code: -32000, message: "Method not allowed (stateless server)" },
      id: null,
    });
    return;
  }

  if (req.method !== "POST" || typeof req.body !== "object") {
    res.status(400).json({
      jsonrpc: "2.0",
      error: { code: -32600, message: "Bad Request" },
      id: null,
    });
    return;
  }

  try {
    const server = buildMcpServer();
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    res.on("close", () => {
      transport.close();
      server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error("Error handling MCP request:", err);
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: "2.0",
        error: { code: -32603, message: "Internal server error" },
        id: null,
      });
    }
  }
});

// ---------- Static web UI ----------

app.use(express.static(path.join(__dirname, "public")));

app.listen(PORT, () => {
  console.log(`mcp-feed running`);
  console.log(`  Web UI : http://localhost:${PORT}/`);
  console.log(`  MCP    : http://localhost:${PORT}/mcp`);
});
