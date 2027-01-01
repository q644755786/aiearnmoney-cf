// AiEarnMoney (aiearnmoney.vip) — Cloudflare Pages Functions API
// Zero runtime dependencies. Uses Cloudflare D1 (env.DB) + Web Crypto API.
//
// Required bindings / env vars:
//   DB               -> Cloudflare D1 database
//   JWT_SECRET       -> Secret string for HMAC-SHA256 JWT signing
//   ADMIN_SETUP_KEY  -> Optional one-time key to bootstrap the first ADMIN account

const encoder = new TextEncoder();

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function ok(data) {
  return json({ code: 0, message: "ok", data }, 200);
}

function fail(message, status = 400, code = 1) {
  return json({ code, message, data: null }, status);
}

function toHex(bytes) {
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function fromHex(hex) {
  const arr = new Uint8Array(hex.length / 2);
  for (let i = 0; i < arr.length; i++) {
    arr[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return arr;
}

function base64UrlEncode(input) {
  const bytes = typeof input === "string" ? encoder.encode(input) : input;
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlDecode(str) {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((str.length + 3) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: 100000 },
    key,
    256
  );
  return `pbkdf2$${toHex(salt)}$${toHex(new Uint8Array(bits))}`;
}

async function verifyPassword(password, stored) {
  if (!stored || !stored.startsWith("pbkdf2$")) return false;
  const [, saltHex, hashHex] = stored.split("$");
  if (!saltHex || !hashHex) return false;
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: fromHex(saltHex), iterations: 100000 },
    key,
    256
  );
  return timingSafeEqual(new Uint8Array(bits), fromHex(hashHex));
}

async function getHmacKey(secret) {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

async function signJwt(payload, secret) {
  const header = base64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = base64UrlEncode(JSON.stringify(payload));
  const data = `${header}.${body}`;
  const key = await getHmacKey(secret);
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(data));
  return `${data}.${base64UrlEncode(new Uint8Array(sig))}`;
}

async function verifyJwt(token, secret) {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const key = await getHmacKey(secret);
  const valid = await crypto.subtle.verify(
    "HMAC",
    key,
    base64UrlDecode(sig),
    encoder.encode(`${header}.${body}`)
  );
  if (!valid) return null;
  const payload = JSON.parse(new TextDecoder().decode(base64UrlDecode(body)));
  if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) return null;
  return payload;
}

function isVipActive(user) {
  if (!user) return false;
  if (user.role === "ADMIN") return true;
  if (user.vip_level !== "VIP") return false;
  if (!user.vip_expire_at) return false;
  return new Date(user.vip_expire_at).getTime() > Date.now();
}

function sanitizeUser(user) {
  return {
    id: user.id,
    email: user.email,
    username: user.username,
    vipLevel: isVipActive(user) ? "VIP" : "NORMAL",
    vipExpireAt: user.vip_expire_at,
    isPermanent: Boolean(user.vip_expire_at && user.vip_expire_at.startsWith("9999-")),
    role: user.role,
    createdAt: user.created_at,
  };
}

async function getCurrentUser(request, env) {
  const auth = request.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return null;
  const token = auth.slice(7).trim();
  if (!token) return null;
  const payload = await verifyJwt(token, env.JWT_SECRET);
  if (!payload || !payload.sub) return null;
  const user = await env.DB.prepare(
    "SELECT id, email, username, vip_level, vip_expire_at, role, created_at FROM users WHERE id = ?"
  )
    .bind(payload.sub)
    .first();
  return user || null;
}

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

function randomCode(prefix = "AIEM") {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const buf = crypto.getRandomValues(new Uint8Array(12));
  const raw = [...buf].map((b) => chars[b % chars.length]).join("");
  return `${prefix}-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
}

// Format date in UTC+8 (Asia/Shanghai) as YYYY-MM-DD
function getCnDay(date = new Date()) {
  const ms = date.getTime() + 8 * 3600 * 1000;
  return new Date(ms).toISOString().slice(0, 10);
}

function getRecentCnDays(count = 14) {
  const days = [];
  const base = Date.now() + 8 * 3600 * 1000;
  for (let i = count - 1; i >= 0; i--) {
    days.push(new Date(base - i * 86400 * 1000).toISOString().slice(0, 10));
  }
  return days;
}

// Convert SQLite UTC datetime ('YYYY-MM-DD HH:MM:SS' or ISO) to UTC+8 YYYY-MM-DD
function toCnDaySql(col) {
  return `date(${col}, '+8 hours')`;
}

async function sha256Hex(str) {
  const buf = await crypto.subtle.digest("SHA-256", encoder.encode(str));
  return toHex(new Uint8Array(buf));
}

export async function onRequest(context) {
  const { request, env, params } = context;
  const method = request.method.toUpperCase();
  const segments = Array.isArray(params.path) ? params.path : params.path ? [params.path] : [];
  const path = "/" + segments.join("/");
  const url = new URL(request.url);

  if (!env.DB) return fail("数据库未绑定：请在 Cloudflare 设置 D1 绑定名称为 DB", 500);
  if (!env.JWT_SECRET && path !== "/health") {
    return fail("服务端未配置 JWT_SECRET 环境变量", 500);
  }

  try {
    // ── Health ────────────────────────────────────────────────────────────────
    if (method === "GET" && path === "/health") {
      return ok({ status: "healthy", runtime: "cloudflare-pages-functions" });
    }

    // ── Categories ────────────────────────────────────────────────────────────
    if (method === "GET" && path === "/categories") {
      const { results } = await env.DB.prepare(
        "SELECT id, name, slug, sort FROM categories ORDER BY sort ASC, id ASC"
      ).all();
      return ok(results || []);
    }

    // ── Featured Courses (1 big + 4 small) ───────────────────────────────────
    if (method === "GET" && path === "/courses/featured") {
      const { results } = await env.DB.prepare(
        `SELECT
          c.id, c.category_id AS categoryId, cat.name AS categoryName, c.title, c.description,
          c.cover_gradient_idx AS coverGradientIdx, c.price, c.is_vip_free AS isVipFree,
          c.is_featured AS isFeatured, c.featured_type AS featuredType,
          c.pan_type AS panType, (CASE WHEN c.pan_url IS NOT NULL AND TRIM(c.pan_url) != '' THEN 1 ELSE 0 END) AS hasResource,
          c.author, c.view_count AS viewCount, COALESCE(c.unlock_count, 0) AS unlockCount, c.created_at AS createdAt
        FROM courses c
        LEFT JOIN categories cat ON cat.id = c.category_id
        WHERE c.is_featured = 1
        ORDER BY CASE WHEN c.featured_type = 'BIG' THEN 0 ELSE 1 END, c.id DESC
        LIMIT 5`
      ).all();
      const rows = (results || []).map((r) => ({
        ...r,
        likeCount: 0,
        favCount: 0,
        createdTimeText: r.createdAt ? String(r.createdAt).slice(5, 10) : "",
      }));
      const big = rows[0] || null;
      const small = rows.slice(1, 5);
      return ok({ big, small });
    }

    // ── Lightweight Daily Visit Tracking (PV/UV) ──────────────────────────────
    if (method === "POST" && path === "/track/visit") {
      const body = await readJson(request);
      const rawVid = String(body?.visitorId || "").trim().slice(0, 80);
      const ip = request.headers.get("CF-Connecting-IP") || request.headers.get("x-forwarded-for") || "local";
      const ua = request.headers.get("User-Agent") || "";
      const visitorId = rawVid || (await sha256Hex(`${ip}|${ua}`)).slice(0, 24);
      const day = getCnDay();

      const insertRes = await env.DB.prepare(
        "INSERT OR IGNORE INTO site_visits (day, visitor_id) VALUES (?, ?)"
      )
        .bind(day, visitorId)
        .run();
      const isNewUv = insertRes.meta?.changes === 1 ? 1 : 0;

      await env.DB.prepare(
        `INSERT INTO daily_stats (day, pv, uv) VALUES (?, 1, ?)
         ON CONFLICT(day) DO UPDATE SET pv = pv + 1, uv = uv + ?`
      )
        .bind(day, isNewUv, isNewUv)
        .run();

      return ok({ day, isNewUv: Boolean(isNewUv) });
    }

    // ── VIP Plans & Upgrade Feed ──────────────────────────────────────────────
    if (method === "GET" && path === "/vip/plans") {
      return ok([
        {
          id: 1,
          name: "终身VIP",
          price: 99,
          originalPrice: 199,
          durationText: "一次开通 · 永久有效",
          perks: ["终身会员群", "1v1 一次免费咨询", "网站所有资源可以下载，终身有效"],
        },
      ]);
    }

    if (method === "GET" && path === "/vip/feed") {
      const { results } = await env.DB.prepare(
        `SELECT r.plan_name AS planName, u.username
         FROM redeem_codes r
         INNER JOIN users u ON u.id = r.used_by
         WHERE r.used_by IS NOT NULL
         ORDER BY r.used_at DESC
         LIMIT 20`
      ).all();
      const dynamicFeed = (results || []).map((r) => {
        const masked = r.username ? r.username.slice(0, 1) + "**" : "用**";
        return { text: `${masked} 刚刚开通了 ${r.planName}` };
      });
      const fallback = [
        { text: "Z** 刚刚开通了 终身VIP" },
        { text: "L** 刚刚开通了 月度VIP" },
        { text: "W** 刚刚开通了 终身VIP" },
        { text: "C** 刚刚开通了 年度VIP" },
      ];
      return ok(dynamicFeed.length >= 3 ? dynamicFeed : [...dynamicFeed, ...fallback]);
    }

    // ── Courses (Public: NEVER exposes pan_url / pan_code) ────────────────────
    if (method === "GET" && path === "/courses") {
      const categoryId = url.searchParams.get("categoryId");
      const keyword = (url.searchParams.get("keyword") || "").trim();
      const featured = url.searchParams.get("featured");
      const access = url.searchParams.get("access"); // free | vip
      const size = Math.min(Math.max(Number(url.searchParams.get("size") || 24), 1), 100);
      const offset = Math.max(Number(url.searchParams.get("offset") || 0), 0);

      const where = [];
      const binds = [];

      if (categoryId && /^\d+$/.test(categoryId)) {
        where.push("c.category_id = ?");
        binds.push(Number(categoryId));
      }
      if (keyword) {
        where.push("(c.title LIKE ? OR c.description LIKE ?)");
        binds.push(`%${keyword}%`, `%${keyword}%`);
      }
      if (featured === "1") {
        where.push("c.is_featured = 1");
      }
      if (access === "free") {
        where.push("c.is_vip_free = 0");
      } else if (access === "vip") {
        where.push("c.is_vip_free = 1");
      }

      const whereSql = where.length ? "WHERE " + where.join(" AND ") : "";
      const countRow = await env.DB.prepare(`SELECT COUNT(*) AS total FROM courses c ${whereSql}`)
        .bind(...binds)
        .first();
      const total = Number(countRow?.total || 0);

      const sql = `
        SELECT
          c.id, c.category_id AS categoryId, cat.name AS categoryName, c.title, c.description,
          c.cover_gradient_idx AS coverGradientIdx, c.price, c.is_vip_free AS isVipFree,
          c.is_featured AS isFeatured, c.featured_type AS featuredType,
          c.pan_type AS panType, (CASE WHEN c.pan_url IS NOT NULL AND TRIM(c.pan_url) != '' THEN 1 ELSE 0 END) AS hasResource,
          c.author, c.view_count AS viewCount, COALESCE(c.unlock_count, 0) AS unlockCount,
          c.created_at AS createdAt, c.updated_at AS updatedAt
        FROM courses c
        LEFT JOIN categories cat ON cat.id = c.category_id
        ${whereSql}
        ORDER BY c.is_featured DESC, c.id DESC
        LIMIT ? OFFSET ?
      `;

      const { results } = await env.DB.prepare(sql).bind(...binds, size, offset).all();
      const list = (results || []).map((r) => ({
        ...r,
        likeCount: 0,
        favCount: 0,
        createdTimeText: r.createdAt ? String(r.createdAt).slice(5, 10) : "",
      }));
      return ok({ list, total, offset, size, hasMore: offset + list.length < total });
    }

    // ── Single Course Detail (Public: NEVER exposes pan_url / pan_code) ───────
    const courseMatch = path.match(/^\/courses\/(\d+)$/);
    if (method === "GET" && courseMatch) {
      const id = Number(courseMatch[1]);
      await env.DB.prepare("UPDATE courses SET view_count = view_count + 1 WHERE id = ?").bind(id).run();
      const row = await env.DB.prepare(
        `SELECT
          c.id, c.category_id AS categoryId, cat.name AS categoryName, c.title, c.description,
          COALESCE(c.detail_content, '') AS detailContent,
          c.cover_gradient_idx AS coverGradientIdx, c.price, c.is_vip_free AS isVipFree,
          c.is_featured AS isFeatured, c.featured_type AS featuredType,
          c.pan_type AS panType, (CASE WHEN c.pan_url IS NOT NULL AND TRIM(c.pan_url) != '' THEN 1 ELSE 0 END) AS hasResource,
          c.author, c.view_count AS viewCount, COALESCE(c.unlock_count, 0) AS unlockCount,
          c.created_at AS createdAt, c.updated_at AS updatedAt
        FROM courses c
        LEFT JOIN categories cat ON cat.id = c.category_id
        WHERE c.id = ?`
      )
        .bind(id)
        .first();
      if (!row) return fail("课程不存在", 404);

      const { results: related } = await env.DB.prepare(
        `SELECT
          c.id, c.category_id AS categoryId, cat.name AS categoryName, c.title, c.description,
          c.cover_gradient_idx AS coverGradientIdx, c.is_vip_free AS isVipFree,
          c.pan_type AS panType, c.view_count AS viewCount, COALESCE(c.unlock_count, 0) AS unlockCount,
          c.created_at AS createdAt
        FROM courses c
        LEFT JOIN categories cat ON cat.id = c.category_id
        WHERE c.category_id = ? AND c.id != ?
        ORDER BY c.view_count DESC, c.id DESC
        LIMIT 4`
      )
        .bind(row.categoryId, id)
        .all();

      return ok({
        ...row,
        createdTimeText: row.createdAt ? String(row.createdAt).slice(0, 10) : "",
        updatedTimeText: row.updatedAt ? String(row.updatedAt).slice(0, 10) : "",
        related: related || [],
      });
    }

    // ── Course Netdisk Resource (VIP-Gated + Logs Demand Stats!) ─────────────
    const resourceMatch = path.match(/^\/courses\/(\d+)\/resource$/);
    if (method === "GET" && resourceMatch) {
      const id = Number(resourceMatch[1]);
      const course = await env.DB.prepare(
        "SELECT id, title, is_vip_free, pan_type, pan_url, pan_code FROM courses WHERE id = ?"
      )
        .bind(id)
        .first();
      if (!course) return fail("课程不存在", 404);

      const user = await getCurrentUser(request, env);
      if (course.is_vip_free === 1) {
        if (!user) return fail("请先登录后获取网盘资料", 401, 401);
        if (!isVipActive(user)) return fail("该资料为 VIP 专享，请先开通终身 VIP（¥99）", 403, 403);
      }

      if (!course.pan_url || !course.pan_url.trim()) {
        return fail("该教程暂无网盘附件，请直接阅读介绍或联系站长", 404, 404);
      }

      await env.DB.prepare("UPDATE courses SET unlock_count = COALESCE(unlock_count, 0) + 1 WHERE id = ?")
        .bind(id)
        .run();
      await env.DB.prepare("INSERT INTO resource_unlocks (course_id, user_id, action) VALUES (?, ?, 'UNLOCK')")
        .bind(id, user ? user.id : null)
        .run();

      return ok({
        id: course.id,
        panType: course.pan_type || "网盘",
        panUrl: course.pan_url,
        panCode: course.pan_code || "",
      });
    }

    // ── Auth: Register ────────────────────────────────────────────────────────
    if (method === "POST" && path === "/auth/register") {
      const body = await readJson(request);
      if (!body) return fail("请求格式错误");
      const email = String(body.email || "").trim().toLowerCase();
      const username = String(body.username || "").trim();
      const password = String(body.password || "");

      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail("请输入有效邮箱");
      if (username.length < 2 || username.length > 32) return fail("用户名长度需在 2-32 个字符之间");
      if (password.length < 6 || password.length > 64) return fail("密码长度需在 6-64 位之间");

      const exists = await env.DB.prepare("SELECT id FROM users WHERE email = ? OR username = ?")
        .bind(email, username)
        .first();
      if (exists) return fail("邮箱或用户名已被注册", 409);

      const passwordHash = await hashPassword(password);
      const res = await env.DB.prepare(
        "INSERT INTO users (email, username, password_hash, vip_level, role) VALUES (?, ?, ?, 'NORMAL', 'USER')"
      )
        .bind(email, username, passwordHash)
        .run();

      const userId = res.meta.last_row_id;
      const user = await env.DB.prepare(
        "SELECT id, email, username, vip_level, vip_expire_at, role, created_at FROM users WHERE id = ?"
      )
        .bind(userId)
        .first();

      const token = await signJwt(
        { sub: user.id, exp: Math.floor(Date.now() / 1000) + 7 * 86400 },
        env.JWT_SECRET
      );
      return ok({ token, user: sanitizeUser(user) });
    }

    // ── Auth: One-time Admin Bootstrap ────────────────────────────────────────
    if (method === "POST" && path === "/auth/setup-admin") {
      if (!env.ADMIN_SETUP_KEY) return fail("未配置 ADMIN_SETUP_KEY", 403);
      const body = await readJson(request);
      if (!body || body.setupKey !== env.ADMIN_SETUP_KEY) return fail("初始化密钥不正确", 403);

      const existingAdmin = await env.DB.prepare("SELECT id FROM users WHERE role = 'ADMIN' LIMIT 1").first();
      if (existingAdmin) return fail("管理员账号已存在，此接口已锁定", 409);

      const email = String(body.email || "").trim().toLowerCase();
      const username = String(body.username || "admin").trim();
      const password = String(body.password || "");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail("请输入有效邮箱");
      if (password.length < 8) return fail("管理员密码至少 8 位");

      const passwordHash = await hashPassword(password);
      const res = await env.DB.prepare(
        "INSERT INTO users (email, username, password_hash, vip_level, vip_expire_at, role) VALUES (?, ?, ?, 'VIP', '9999-12-31T23:59:59.000Z', 'ADMIN')"
      )
        .bind(email, username, passwordHash)
        .run();

      return ok({ id: res.meta.last_row_id, email, username, role: "ADMIN" });
    }

    // ── Auth: Login ───────────────────────────────────────────────────────────
    if (method === "POST" && path === "/auth/login") {
      const body = await readJson(request);
      if (!body) return fail("请求格式错误");
      const account = String(body.account || body.username || body.email || "").trim();
      const password = String(body.password || "");
      if (!account || !password) return fail("请输入账号和密码");

      const user = await env.DB.prepare(
        "SELECT * FROM users WHERE LOWER(email) = LOWER(?) OR username = ? LIMIT 1"
      )
        .bind(account, account)
        .first();
      if (!user) return fail("账号或密码错误", 401);

      const valid = await verifyPassword(password, user.password_hash);
      if (!valid) return fail("账号或密码错误", 401);

      const token = await signJwt(
        { sub: user.id, exp: Math.floor(Date.now() / 1000) + 7 * 86400 },
        env.JWT_SECRET
      );
      return ok({ token, user: sanitizeUser(user) });
    }

    // ── Auth: Current User ────────────────────────────────────────────────────
    if (method === "GET" && path === "/auth/me") {
      const user = await getCurrentUser(request, env);
      if (!user) return fail("未登录", 401, 401);
      return ok(sanitizeUser(user));
    }

    // ── VIP: Redeem Code (Atomic) ─────────────────────────────────────────────
    if (method === "POST" && path === "/vip/redeem") {
      const user = await getCurrentUser(request, env);
      if (!user) return fail("请先登录后再兑换卡密", 401, 401);

      const body = await readJson(request);
      const code = String(body?.code || "").trim().toUpperCase();
      if (!code) return fail("请输入卡密 / 兑换码");

      const row = await env.DB.prepare(
        "SELECT id, code, plan_name, duration_days, used_by FROM redeem_codes WHERE UPPER(code) = ?"
      )
        .bind(code)
        .first();
      if (!row) return fail("卡密不存在，请检查是否输入有误", 404);
      if (row.used_by !== null) return fail("该卡密已被使用", 409);

      const nowIso = new Date().toISOString();
      const claim = await env.DB.prepare(
        "UPDATE redeem_codes SET used_by = ?, used_at = ? WHERE id = ? AND used_by IS NULL"
      )
        .bind(user.id, nowIso, row.id)
        .run();
      if (!claim.meta || claim.meta.changes !== 1) {
        return fail("该卡密刚刚已被使用", 409);
      }

      let newExpire;
      if (row.duration_days === 0 || (user.vip_expire_at && user.vip_expire_at.startsWith("9999-"))) {
        newExpire = "9999-12-31T23:59:59.000Z";
      } else {
        const currentMs =
          user.vip_expire_at && new Date(user.vip_expire_at).getTime() > Date.now()
            ? new Date(user.vip_expire_at).getTime()
            : Date.now();
        newExpire = new Date(currentMs + row.duration_days * 86400 * 1000).toISOString();
      }

      await env.DB.prepare("UPDATE users SET vip_level = 'VIP', vip_expire_at = ? WHERE id = ?")
        .bind(newExpire, user.id)
        .run();

      const updated = await env.DB.prepare(
        "SELECT id, email, username, vip_level, vip_expire_at, role, created_at FROM users WHERE id = ?"
      )
        .bind(user.id)
        .first();

      return ok({ planName: row.plan_name, user: sanitizeUser(updated) });
    }

    // ── Automated Ingestion Webhook (Bearer WEBHOOK_TOKEN) ────────────────────
    if (method === "POST" && path === "/webhook/courses") {
      if (!env.WEBHOOK_TOKEN) return fail("未配置 WEBHOOK_TOKEN 环境变量", 403);
      const auth = request.headers.get("Authorization") || "";
      const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
      if (!token || token !== env.WEBHOOK_TOKEN) return fail("Webhook 密钥无效", 401, 401);

      const body = await readJson(request);
      const items = Array.isArray(body) ? body : Array.isArray(body?.items) ? body.items : body?.title ? [body] : [];
      if (!items.length) return fail("请提供课程数组 items 或单条课程对象");

      const { results: catRows } = await env.DB.prepare("SELECT id, name FROM categories").all();
      const catByName = new Map((catRows || []).map((c) => [c.name.toLowerCase(), c.id]));

      let inserted = 0;
      let updated = 0;
      let skipped = 0;

      for (const raw of items.slice(0, 100)) {
        const title = String(raw.title || "").trim();
        const panUrl = String(raw.pan_url || raw.panUrl || "").trim();
        if (!title) { skipped++; continue; }

        let categoryId = Number(raw.category_id || raw.categoryId || 0);
        if (!categoryId && (raw.category_name || raw.categoryName)) {
          categoryId = catByName.get(String(raw.category_name || raw.categoryName).trim().toLowerCase()) || 1;
        }
        if (!categoryId) categoryId = 1;

        const panType = String(raw.pan_type || raw.panType || (panUrl.includes("pan.quark.cn") ? "夸克网盘" : panUrl.includes("pan.baidu.com") ? "百度网盘" : "网盘")).trim();
        const panCode = String(raw.pan_code || raw.panCode || "").trim();
        const description = String(raw.description || `${title}。${panType}资源，会员可直接提取下载。`).trim();
        const price = Number(raw.price ?? 19.9);
        const isVipFree = raw.is_vip_free === 0 || raw.isVipFree === false ? 0 : 1;

        const existing = await env.DB.prepare("SELECT id FROM courses WHERE title = ? LIMIT 1").bind(title).first();
        if (existing) {
          if (panUrl) {
            await env.DB.prepare(
              "UPDATE courses SET pan_type = ?, pan_url = ?, pan_code = ?, category_id = ?, updated_at = datetime('now') WHERE id = ?"
            ).bind(panType, panUrl, panCode, categoryId, existing.id).run();
            updated++;
          } else {
            skipped++;
          }
          continue;
        }

        await env.DB.prepare(
          `INSERT INTO courses
            (category_id, title, description, cover_gradient_idx, price, is_vip_free, is_featured, featured_type, pan_type, pan_url, pan_code, author)
           VALUES (?, ?, ?, ?, ?, ?, 0, 'NONE', ?, ?, ?, 'AiEarnMoney')`
        )
          .bind(categoryId, title, description, Math.floor(Math.random() * 8), price, isVipFree, panType, panUrl, panCode)
          .run();
        inserted++;
      }

      return ok({ total: items.length, inserted, updated, skipped });
    }

    // ── Admin Routes ──────────────────────────────────────────────────────────
    if (path.startsWith("/admin/")) {
      const user = await getCurrentUser(request, env);
      if (!user) return fail("请先登录", 401, 401);
      if (user.role !== "ADMIN") return fail("无管理员权限", 403, 403);

      // ── Admin Statistics Dashboard ──────────────────────────────────────────
      if (method === "GET" && path === "/admin/stats") {
        const today = getCnDay();
        const recentDays = getRecentCnDays(14);
        const startDay7 = recentDays[recentDays.length - 7];
        const startDay14 = recentDays[0];

        const [
          usersTotalRow,
          vipUsersRow,
          coursesTotalRow,
          unlockTotalRow,
          rechargeTotalRow,
          visitDailyRows,
          newUserDailyRows,
          rechargeDailyRows,
          unlockDailyRows,
          rechargeLogsRes,
          topCoursesRes,
        ] = await Promise.all([
          env.DB.prepare("SELECT COUNT(*) AS cnt FROM users WHERE role != 'ADMIN'").first(),
          env.DB.prepare(
            "SELECT COUNT(*) AS cnt FROM users WHERE role != 'ADMIN' AND vip_level = 'VIP' AND vip_expire_at > ?"
          )
            .bind(new Date().toISOString())
            .first(),
          env.DB.prepare(
            "SELECT COUNT(*) AS cnt, COALESCE(SUM(view_count), 0) AS views, COALESCE(SUM(unlock_count), 0) AS unlocks FROM courses"
          ).first(),
          env.DB.prepare("SELECT COUNT(*) AS cnt FROM resource_unlocks").first(),
          env.DB.prepare(
            "SELECT COUNT(*) AS cnt, COALESCE(SUM(COALESCE(amount, 99)), 0) AS revenue FROM redeem_codes WHERE used_by IS NOT NULL"
          ).first(),
          env.DB.prepare("SELECT day, pv, uv FROM daily_stats WHERE day >= ? ORDER BY day ASC")
            .bind(startDay14)
            .all(),
          env.DB.prepare(
            `SELECT ${toCnDaySql("created_at")} AS day, COUNT(*) AS cnt
             FROM users WHERE role != 'ADMIN' AND ${toCnDaySql("created_at")} >= ?
             GROUP BY day`
          )
            .bind(startDay14)
            .all(),
          env.DB.prepare(
            `SELECT ${toCnDaySql("used_at")} AS day, COUNT(*) AS cnt, COALESCE(SUM(COALESCE(amount, 99)), 0) AS revenue
             FROM redeem_codes WHERE used_by IS NOT NULL AND used_at IS NOT NULL AND ${toCnDaySql("used_at")} >= ?
             GROUP BY day`
          )
            .bind(startDay14)
            .all(),
          env.DB.prepare(
            `SELECT ${toCnDaySql("created_at")} AS day, COUNT(*) AS cnt
             FROM resource_unlocks WHERE ${toCnDaySql("created_at")} >= ?
             GROUP BY day`
          )
            .bind(startDay14)
            .all(),
          env.DB.prepare(
            `SELECT r.id, r.code, r.plan_name AS planName, r.duration_days AS durationDays,
                    COALESCE(r.amount, 99) AS amount, r.used_at AS usedAt,
                    u.username, u.email
             FROM redeem_codes r
             LEFT JOIN users u ON u.id = r.used_by
             WHERE r.used_by IS NOT NULL
             ORDER BY r.used_at DESC
             LIMIT 100`
          ).all(),
          env.DB.prepare(
            `SELECT c.id, c.title, cat.name AS categoryName, c.is_vip_free AS isVipFree,
                    c.pan_type AS panType, c.view_count AS viewCount,
                    COALESCE(c.unlock_count, 0) AS unlockCount,
                    (SELECT COUNT(*) FROM resource_unlocks ru
                     WHERE ru.course_id = c.id AND ${toCnDaySql("ru.created_at")} >= ?) AS unlocks7d
             FROM courses c
             LEFT JOIN categories cat ON cat.id = c.category_id
             ORDER BY COALESCE(c.unlock_count, 0) DESC, c.view_count DESC, c.id DESC
             LIMIT 20`
          )
            .bind(startDay7)
            .all(),
        ]);

        const visitMap = new Map((visitDailyRows.results || []).map((r) => [r.day, r]));
        const newUserMap = new Map((newUserDailyRows.results || []).map((r) => [r.day, Number(r.cnt || 0)]));
        const rechargeMap = new Map((rechargeDailyRows.results || []).map((r) => [r.day, r]));
        const unlockMap = new Map((unlockDailyRows.results || []).map((r) => [r.day, Number(r.cnt || 0)]));

        const daily = recentDays.map((day) => {
          const v = visitMap.get(day);
          const rc = rechargeMap.get(day);
          return {
            day,
            uv: Number(v?.uv || 0),
            pv: Number(v?.pv || 0),
            newUsers: newUserMap.get(day) || 0,
            recharges: Number(rc?.cnt || 0),
            revenue: Number(rc?.revenue || 0),
            unlocks: unlockMap.get(day) || 0,
          };
        });

        const todayStat = daily[daily.length - 1] || { uv: 0, pv: 0, newUsers: 0, recharges: 0, revenue: 0, unlocks: 0 };
        const last7 = daily.slice(-7);
        const sum7 = (k) => last7.reduce((acc, d) => acc + Number(d[k] || 0), 0);

        return ok({
          overview: {
            totalUsers: Number(usersTotalRow?.cnt || 0),
            totalVipUsers: Number(vipUsersRow?.cnt || 0),
            totalCourses: Number(coursesTotalRow?.cnt || 0),
            totalViews: Number(coursesTotalRow?.views || 0),
            totalUnlocks: Math.max(Number(coursesTotalRow?.unlocks || 0), Number(unlockTotalRow?.cnt || 0)),
            totalRecharges: Number(rechargeTotalRow?.cnt || 0),
            totalRevenue: Number(rechargeTotalRow?.revenue || 0),
            todayUv: todayStat.uv,
            todayPv: todayStat.pv,
            todayNewUsers: todayStat.newUsers,
            todayRecharges: todayStat.recharges,
            todayRevenue: todayStat.revenue,
            todayUnlocks: todayStat.unlocks,
            last7dUv: sum7("uv"),
            last7dNewUsers: sum7("newUsers"),
            last7dRecharges: sum7("recharges"),
            last7dRevenue: sum7("revenue"),
            last7dUnlocks: sum7("unlocks"),
          },
          daily: [...daily].reverse(), // newest day first in table
          recharges: rechargeLogsRes.results || [],
          topCourses: topCoursesRes.results || [],
        });
      }

      // List all courses with pan_url / pan_code / unlock stats
      if (method === "GET" && path === "/admin/courses") {
        const { results } = await env.DB.prepare(
          `SELECT c.*, cat.name AS category_name
           FROM courses c
           LEFT JOIN categories cat ON cat.id = c.category_id
           ORDER BY c.id DESC`
        ).all();
        return ok(results || []);
      }

      // Create course
      if (method === "POST" && path === "/admin/courses") {
        const b = await readJson(request);
        if (!b || !b.title || !b.category_id) return fail("请填写标题和分类");
        const res = await env.DB.prepare(
          `INSERT INTO courses
            (category_id, title, description, detail_content, cover_gradient_idx, price, is_vip_free, is_featured, featured_type, pan_type, pan_url, pan_code, author)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
          .bind(
            Number(b.category_id),
            String(b.title).trim(),
            String(b.description || "").trim(),
            String(b.detail_content || "").trim(),
            Number(b.cover_gradient_idx || 0) % 8,
            Number(b.price ?? 0),
            b.is_vip_free === 0 || b.is_vip_free === false ? 0 : 1,
            b.is_featured ? 1 : 0,
            b.featured_type || "NONE",
            String(b.pan_type || "夸克网盘").trim(),
            String(b.pan_url || "").trim(),
            String(b.pan_code || "").trim(),
            String(b.author || "AiEarnMoney").trim()
          )
          .run();
        return ok({ id: res.meta.last_row_id });
      }

      // Update course
      const adminCourseMatch = path.match(/^\/admin\/courses\/(\d+)$/);
      if (method === "PUT" && adminCourseMatch) {
        const id = Number(adminCourseMatch[1]);
        const b = await readJson(request);
        if (!b || !b.title || !b.category_id) return fail("请填写标题和分类");
        await env.DB.prepare(
          `UPDATE courses SET
            category_id = ?, title = ?, description = ?, detail_content = ?, cover_gradient_idx = ?,
            price = ?, is_vip_free = ?, is_featured = ?, featured_type = ?,
            pan_type = ?, pan_url = ?, pan_code = ?, updated_at = datetime('now')
           WHERE id = ?`
        )
          .bind(
            Number(b.category_id),
            String(b.title).trim(),
            String(b.description || "").trim(),
            String(b.detail_content || "").trim(),
            Number(b.cover_gradient_idx || 0) % 8,
            Number(b.price ?? 0),
            b.is_vip_free === 0 || b.is_vip_free === false ? 0 : 1,
            b.is_featured ? 1 : 0,
            b.featured_type || "NONE",
            String(b.pan_type || "夸克网盘").trim(),
            String(b.pan_url || "").trim(),
            String(b.pan_code || "").trim(),
            id
          )
          .run();
        return ok({ id });
      }

      // Delete course
      if (method === "DELETE" && adminCourseMatch) {
        const id = Number(adminCourseMatch[1]);
        await env.DB.prepare("DELETE FROM courses WHERE id = ?").bind(id).run();
        return ok({ deleted: id });
      }

      // ── Admin Users & Manual VIP Activation ─────────────────────────────────
      if (method === "GET" && path === "/admin/users") {
        const q = (url.searchParams.get("q") || "").trim();
        const where = ["u.role != 'ADMIN'"];
        const binds = [];
        if (q) {
          where.push("(LOWER(u.email) LIKE LOWER(?) OR LOWER(u.username) LIKE LOWER(?))");
          binds.push(`%${q}%`, `%${q}%`);
        }
        const { results } = await env.DB.prepare(
          `SELECT u.id, u.username, u.email, u.vip_level, u.vip_expire_at, u.created_at,
                  (SELECT COUNT(*) FROM redeem_codes r WHERE r.used_by = u.id) AS recharge_count,
                  (SELECT COALESCE(SUM(COALESCE(r.amount, 99)), 0) FROM redeem_codes r WHERE r.used_by = u.id) AS total_paid
           FROM users u
           WHERE ${where.join(" AND ")}
           ORDER BY u.id DESC
           LIMIT 200`
        )
          .bind(...binds)
          .all();
        const list = (results || []).map((u) => ({
          id: u.id,
          username: u.username,
          email: u.email,
          vipLevel: isVipActive(u) ? "VIP" : "NORMAL",
          vipExpireAt: u.vip_expire_at,
          isPermanent: Boolean(u.vip_expire_at && u.vip_expire_at.startsWith("9999-")),
          createdAt: u.created_at,
          rechargeCount: Number(u.recharge_count || 0),
          totalPaid: Number(u.total_paid || 0),
        }));
        return ok(list);
      }

      if (method === "POST" && path === "/admin/users/grant-vip") {
        const b = await readJson(request);
        const account = String(b?.account || "").trim();
        if (!account) return fail("请输入客户用户名或邮箱");

        const target = await env.DB.prepare(
          "SELECT id, email, username, vip_level, vip_expire_at, role, created_at FROM users WHERE LOWER(email) = LOWER(?) OR username = ? LIMIT 1"
        )
          .bind(account, account)
          .first();
        if (!target) return fail("未找到该客户账号，请确认对方已完成注册", 404);

        const durationDays = Number(b?.duration_days ?? 0);
        const amount = Number(b?.amount ?? (durationDays === 0 ? 99 : durationDays === 30 ? 29 : 59));
        const planName =
          String(b?.plan_name || "").trim() ||
          (durationDays === 0 ? "终身VIP" : durationDays === 30 ? "月度VIP" : `${durationDays}天VIP`);

        let newExpire;
        if (durationDays === 0 || (target.vip_expire_at && target.vip_expire_at.startsWith("9999-"))) {
          newExpire = "9999-12-31T23:59:59.000Z";
        } else {
          const currentMs =
            target.vip_expire_at && new Date(target.vip_expire_at).getTime() > Date.now()
              ? new Date(target.vip_expire_at).getTime()
              : Date.now();
          newExpire = new Date(currentMs + durationDays * 86400 * 1000).toISOString();
        }

        const nowIso = new Date().toISOString();
        const manualCode = randomCode("MANUAL");
        await env.DB.prepare("UPDATE users SET vip_level = 'VIP', vip_expire_at = ? WHERE id = ?")
          .bind(newExpire, target.id)
          .run();
        await env.DB.prepare(
          "INSERT INTO redeem_codes (code, plan_name, duration_days, amount, used_by, used_at) VALUES (?, ?, ?, ?, ?, ?)"
        )
          .bind(manualCode, planName, durationDays, amount, target.id, nowIso)
          .run();

        const updated = await env.DB.prepare(
          "SELECT id, email, username, vip_level, vip_expire_at, role, created_at FROM users WHERE id = ?"
        )
          .bind(target.id)
          .first();
        return ok({ planName, amount, recordCode: manualCode, user: sanitizeUser(updated) });
      }

      const revokeMatch = path.match(/^\/admin\/users\/(\d+)\/revoke-vip$/);
      if (method === "POST" && revokeMatch) {
        const id = Number(revokeMatch[1]);
        const target = await env.DB.prepare("SELECT id, role FROM users WHERE id = ?").bind(id).first();
        if (!target) return fail("客户不存在", 404);
        if (target.role === "ADMIN") return fail("不能取消管理员权限", 400);
        await env.DB.prepare("UPDATE users SET vip_level = 'NORMAL', vip_expire_at = NULL WHERE id = ?")
          .bind(id)
          .run();
        return ok({ id, vipLevel: "NORMAL" });
      }

      // List redeem codes
      if (method === "GET" && path === "/admin/codes") {
        const { results } = await env.DB.prepare(
          `SELECT r.id, r.code, r.plan_name, r.duration_days, COALESCE(r.amount, 99) AS amount,
                  r.used_by, r.used_at, r.created_at, u.username AS used_username
           FROM redeem_codes r
           LEFT JOIN users u ON u.id = r.used_by
           ORDER BY r.id DESC
           LIMIT 200`
        ).all();
        return ok(results || []);
      }

      // Batch generate redeem codes
      if (method === "POST" && path === "/admin/codes") {
        const b = await readJson(request);
        const count = Math.min(Math.max(Number(b?.count || 1), 1), 50);
        const durationDays = Number(b?.duration_days ?? 0);
        const amount = Number(b?.amount ?? (durationDays === 0 ? 99 : durationDays === 30 ? 29 : 59));
        const planName =
          String(b?.plan_name || "").trim() ||
          (durationDays === 0 ? "终身VIP" : durationDays === 30 ? "月度VIP" : `${durationDays}天VIP`);

        const generated = [];
        for (let i = 0; i < count; i++) {
          const code = randomCode(durationDays === 0 ? "PERM" : "VIP");
          await env.DB.prepare(
            "INSERT INTO redeem_codes (code, plan_name, duration_days, amount) VALUES (?, ?, ?, ?)"
          )
            .bind(code, planName, durationDays, amount)
            .run();
          generated.push(code);
        }
        return ok({ planName, durationDays, amount, codes: generated });
      }

      // Delete unused redeem code
      const adminCodeMatch = path.match(/^\/admin\/codes\/(\d+)$/);
      if (method === "DELETE" && adminCodeMatch) {
        const id = Number(adminCodeMatch[1]);
        const row = await env.DB.prepare("SELECT used_by FROM redeem_codes WHERE id = ?").bind(id).first();
        if (!row) return fail("卡密不存在", 404);
        if (row.used_by !== null) return fail("已使用的卡密不可删除（需保留充值记录）", 400);
        await env.DB.prepare("DELETE FROM redeem_codes WHERE id = ?").bind(id).run();
        return ok({ deleted: id });
      }
    }

    return fail(`未找到接口: ${method} /api${path}`, 404);
  } catch (err) {
    console.error("API error:", err);
    return fail("服务器内部错误: " + (err?.message || "unknown"), 500);
  }
}
