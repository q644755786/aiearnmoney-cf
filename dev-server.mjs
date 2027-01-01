// Zero-dependency local preview server for AiEarnMoney (Cloudflare Pages + D1)
// Uses Node 24 built-in http + node:sqlite to emulate Cloudflare D1 + Pages Functions locally.
// Does NOT modify production files or require wrangler/npm install.

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { onRequest } from "./functions/api/[[path]].js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, "public");
const DB_FILE = path.join(__dirname, ".local-db.sqlite");
const PORT = Number(process.env.PORT || 8788);
const HOST = "127.0.0.1";

// Initialize local SQLite with exact same schema.sql as Cloudflare D1
// Only apply schema_seed.sql on an empty database so real imported courses aren't mixed with demo rows
const sqlite = new DatabaseSync(DB_FILE);
sqlite.exec("PRAGMA foreign_keys = ON;");
sqlite.exec(fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8"));

// Safe idempotent column migrations for existing local DBs
function ensureColumn(table, column, defSql) {
  const cols = sqlite.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  if (!cols.includes(column)) {
    sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${defSql}`);
  }
}
ensureColumn("courses", "detail_content", "TEXT DEFAULT ''");
ensureColumn("courses", "unlock_count", "INTEGER NOT NULL DEFAULT 0");
ensureColumn("redeem_codes", "amount", "REAL NOT NULL DEFAULT 99");

const courseCount = sqlite.prepare("SELECT COUNT(*) AS cnt FROM courses").get()?.cnt || 0;
if (courseCount === 0) {
  sqlite.exec(fs.readFileSync(path.join(__dirname, "schema_seed.sql"), "utf8"));
}

// D1-compatible adapter around node:sqlite DatabaseSync
function createD1Adapter(db) {
  function makeStatement(sql, boundArgs = []) {
    return {
      bind(...args) {
        return makeStatement(sql, args);
      },
      async first(colName) {
        const stmt = db.prepare(sql);
        const row = stmt.get(...boundArgs);
        if (!row) return null;
        const plain = { ...row };
        return colName ? plain[colName] : plain;
      },
      async all() {
        const stmt = db.prepare(sql);
        const rows = stmt.all(...boundArgs).map((r) => ({ ...r }));
        return { results: rows, success: true, meta: { changes: 0 } };
      },
      async run() {
        const stmt = db.prepare(sql);
        const info = stmt.run(...boundArgs);
        return {
          success: true,
          meta: {
            changes: Number(info.changes || 0),
            last_row_id: Number(info.lastInsertRowid || 0),
          },
        };
      },
    };
  }
  return {
    prepare(sql) {
      return makeStatement(sql);
    },
    async exec(sql) {
      db.exec(sql);
      return { success: true };
    },
  };
}

const env = {
  DB: createD1Adapter(sqlite),
  JWT_SECRET: process.env.JWT_SECRET || crypto.randomBytes(32).toString("hex"),
  ADMIN_SETUP_KEY: "local-dev-setup",
};

// Bootstrap a local-only demo admin account if none exists
async function ensureLocalAdmin() {
  const existing = await env.DB.prepare("SELECT id FROM users WHERE role = 'ADMIN' LIMIT 1").first();
  if (existing) return;
  const setupReq = new Request(`http://${HOST}:${PORT}/api/auth/setup-admin`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      setupKey: env.ADMIN_SETUP_KEY,
      email: "admin@local.test",
      username: "admin",
      password: "admin123456",
    }),
  });
  await onRequest({ request: setupReq, env, params: { path: ["auth", "setup-admin"] } });
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".json": "application/json; charset=utf-8",
};

await ensureLocalAdmin();

const server = http.createServer(async (req, res) => {
  try {
    const reqUrl = new URL(req.url || "/", `http://${HOST}:${PORT}`);

    // Proxy /api/* to exact Cloudflare Pages Functions handler
    if (reqUrl.pathname.startsWith("/api/")) {
      const apiSubPath = reqUrl.pathname.slice("/api/".length);
      const segments = apiSubPath.split("/").filter(Boolean);

      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const rawBody = Buffer.concat(chunks);

      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (Array.isArray(v)) headers.set(k, v.join(", "));
        else if (typeof v === "string") headers.set(k, v);
      }

      const method = (req.method || "GET").toUpperCase();
      const request = new Request(reqUrl.toString(), {
        method,
        headers,
        body: method === "GET" || method === "HEAD" ? undefined : rawBody,
      });

      const response = await onRequest({ request, env, params: { path: segments } });
      res.writeHead(response.status, Object.fromEntries(response.headers.entries()));
      const respBuf = Buffer.from(await response.arrayBuffer());
      res.end(respBuf);
      return;
    }

    // Static files from public/
    const relPath = reqUrl.pathname === "/" ? "index.html" : decodeURIComponent(reqUrl.pathname.slice(1));
    const safePath = path.normalize(path.join(PUBLIC_DIR, relPath));
    if (!safePath.startsWith(PUBLIC_DIR)) {
      res.writeHead(403);
      res.end("Forbidden");
      return;
    }
    if (!fs.existsSync(safePath) || fs.statSync(safePath).isDirectory()) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not Found");
      return;
    }
    const ext = path.extname(safePath).toLowerCase();
    res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
    fs.createReadStream(safePath).pipe(res);
  } catch (err) {
    console.error(err);
    res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ code: 500, message: err?.message || "Internal Error" }));
  }
});

server.listen(PORT, HOST, () => {
  console.log(`AiEarnMoney local preview ready: http://${HOST}:${PORT}`);
  console.log(`Local SQLite DB: ${DB_FILE}`);
  console.log(`Demo admin login: admin / admin123456`);
  console.log(`Demo VIP codes: AIEM-VIP-DEMO-30D, AIEM-VIP-DEMO-PERM`);
});
