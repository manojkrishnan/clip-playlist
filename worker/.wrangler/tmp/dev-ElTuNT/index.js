var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// src/index.js
var MAX_CLIPS = 300;
var MAX_TITLE = 200;
var MAX_SECONDS = 86400 * 2;
var ID_ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz";
function rid(n) {
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  let s = "";
  for (const x of b) s += ID_ALPHABET[x % ID_ALPHABET.length];
  return s;
}
__name(rid, "rid");
var CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-Owner-Key",
  "Access-Control-Max-Age": "86400"
};
var json = /* @__PURE__ */ __name((body, status = 200, extra = {}) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...CORS, ...extra }
}), "json");
var fail = /* @__PURE__ */ __name((status, msg) => json({ error: msg }, status), "fail");
function cleanClip(raw) {
  if (!raw || typeof raw !== "object") return "not an object";
  const video = String(raw.video || raw.id || "");
  if (!/^[A-Za-z0-9_-]{11}$/.test(video)) return "bad video id";
  let start = Number(raw.start);
  if (!isFinite(start) || start < 0 || start > MAX_SECONDS) start = 0;
  let end = raw.end == null || raw.end === "" ? null : Number(raw.end);
  if (end != null && (!isFinite(end) || end <= start || end > MAX_SECONDS)) end = null;
  let title = raw.title == null ? null : String(raw.title).trim().slice(0, MAX_TITLE);
  if (title === "") title = null;
  return { video, start, end, title };
}
__name(cleanClip, "cleanClip");
var rowToClip = /* @__PURE__ */ __name((r) => ({ cid: r.cid, id: r.video, start: r.start_s, end: r.end_s, title: r.title }), "rowToClip");
async function listClips(env, room) {
  const { results } = await env.DB.prepare("SELECT cid, video, start_s, end_s, title FROM clips WHERE room = ? ORDER BY pos, cid").bind(room).all();
  return (results || []).map(rowToClip);
}
__name(listClips, "listClips");
var getRoom = /* @__PURE__ */ __name((env, id) => env.DB.prepare("SELECT id, version, name FROM rooms WHERE id = ?").bind(id).first(), "getRoom");
async function ownerOk(env, id, key) {
  if (!key) return false;
  const r = await env.DB.prepare("SELECT owner_key FROM rooms WHERE id = ?").bind(id).first();
  return !!r && r.owner_key === key;
}
__name(ownerOk, "ownerOk");
var src_default = {
  async fetch(request, env) {
    const url = new URL(request.url);
    const parts = url.pathname.split("/").filter(Boolean);
    const method = request.method;
    if (method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    if (parts.length === 0) return json({ ok: true, service: "clip-playlist-rooms" });
    if (parts[0] !== "room") return fail(404, "not found");
    if (parts.length === 1 && method === "POST") {
      let body = {};
      try {
        body = await request.json();
      } catch (e) {
      }
      const id2 = rid(10), ownerKey = rid(32);
      const name = body.name ? String(body.name).trim().slice(0, 80) : null;
      await env.DB.prepare("INSERT INTO rooms (id, owner_key, name, version, created) VALUES (?, ?, ?, 0, ?)").bind(id2, ownerKey, name, Date.now()).run();
      const seed = Array.isArray(body.clips) ? body.clips.slice(0, MAX_CLIPS) : [];
      if (seed.length) {
        const stmts = [];
        seed.forEach((raw, i) => {
          const c = cleanClip(raw);
          if (typeof c === "string") return;
          stmts.push(env.DB.prepare(
            "INSERT INTO clips (room, video, start_s, end_s, title, pos, created) VALUES (?, ?, ?, ?, ?, ?, ?)"
          ).bind(id2, c.video, c.start, c.end, c.title, i + 1, Date.now()));
        });
        if (stmts.length) {
          stmts.push(env.DB.prepare("UPDATE rooms SET version = version + 1 WHERE id = ?").bind(id2));
          await env.DB.batch(stmts);
        }
      }
      const room = await getRoom(env, id2);
      return json({ room: id2, ownerKey, version: room.version, clips: await listClips(env, id2) }, 201);
    }
    const id = parts[1];
    if (!id || !/^[a-z2-9]{6,32}$/.test(id)) return fail(400, "bad room id");
    if (parts.length === 2 && method === "GET") {
      const room = await getRoom(env, id);
      if (!room) return fail(404, "no such room");
      const since = url.searchParams.get("v");
      if (since !== null && String(room.version) === since)
        return new Response(null, { status: 204, headers: { ...CORS, "Cache-Control": "no-store" } });
      return json({ room: id, name: room.name, version: room.version, clips: await listClips(env, id) });
    }
    if (parts.length === 3 && parts[2] === "clips" && method === "POST") {
      const room = await getRoom(env, id);
      if (!room) return fail(404, "no such room");
      let body;
      try {
        body = await request.json();
      } catch (e) {
        return fail(400, "body must be JSON");
      }
      const c = cleanClip(body);
      if (typeof c === "string") return fail(400, c);
      const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM clips WHERE room = ?").bind(id).first();
      if (n && n.n >= MAX_CLIPS) return fail(409, "this playlist is full (" + MAX_CLIPS + " clips)");
      await env.DB.batch([
        env.DB.prepare(
          "INSERT INTO clips (room, video, start_s, end_s, title, pos, created) SELECT ?, ?, ?, ?, ?, COALESCE(MAX(pos), 0) + 1, ? FROM clips WHERE room = ?"
        ).bind(id, c.video, c.start, c.end, c.title, Date.now(), id),
        env.DB.prepare("UPDATE rooms SET version = version + 1 WHERE id = ?").bind(id)
      ]);
      const room2 = await getRoom(env, id);
      return json({ version: room2.version, clips: await listClips(env, id) }, 201);
    }
    if (parts.length === 4 && parts[2] === "clips" && method === "DELETE") {
      if (!await ownerOk(env, id, request.headers.get("X-Owner-Key")))
        return fail(403, "only whoever created this playlist can remove clips");
      const cid = parseInt(parts[3], 10);
      if (!isFinite(cid)) return fail(400, "bad clip id");
      await env.DB.batch([
        env.DB.prepare("DELETE FROM clips WHERE room = ? AND cid = ?").bind(id, cid),
        env.DB.prepare("UPDATE rooms SET version = version + 1 WHERE id = ?").bind(id)
      ]);
      const room = await getRoom(env, id);
      return json({ version: room.version, clips: await listClips(env, id) });
    }
    if (parts.length === 3 && parts[2] === "order" && method === "POST") {
      if (!await ownerOk(env, id, request.headers.get("X-Owner-Key")))
        return fail(403, "only whoever created this playlist can reorder it");
      let body;
      try {
        body = await request.json();
      } catch (e) {
        return fail(400, "body must be JSON");
      }
      if (!Array.isArray(body.cids)) return fail(400, "cids must be an array");
      const stmts = body.cids.slice(0, MAX_CLIPS).map((cid, i) => env.DB.prepare("UPDATE clips SET pos = ? WHERE room = ? AND cid = ?").bind(i + 1, id, parseInt(cid, 10)));
      stmts.push(env.DB.prepare("UPDATE rooms SET version = version + 1 WHERE id = ?").bind(id));
      await env.DB.batch(stmts);
      const room = await getRoom(env, id);
      return json({ version: room.version, clips: await listClips(env, id) });
    }
    return fail(404, "not found");
  }
};

// ../../wtest/node_modules/wrangler/templates/middleware/middleware-ensure-req-body-drained.ts
var drainBody = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } finally {
    try {
      if (request.body !== null && !request.bodyUsed) {
        const reader = request.body.getReader();
        while (!(await reader.read()).done) {
        }
      }
    } catch (e) {
      console.error("Failed to drain the unused request body.", e);
    }
  }
}, "drainBody");
var middleware_ensure_req_body_drained_default = drainBody;

// ../../wtest/node_modules/wrangler/templates/middleware/middleware-miniflare3-json-error.ts
function reduceError(e) {
  return {
    name: e?.name,
    message: e?.message ?? String(e),
    stack: e?.stack,
    cause: e?.cause === void 0 ? void 0 : reduceError(e.cause)
  };
}
__name(reduceError, "reduceError");
var jsonError = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } catch (e) {
    const error = reduceError(e);
    const body = JSON.stringify(error);
    const headers = {
      "Content-Type": "application/json",
      "MF-Experimental-Error-Stack": "true"
    };
    const encoded = encodeURIComponent(body);
    if (encoded.length <= 8192) {
      headers["MF-Experimental-Error-Stack-Payload"] = encoded;
    }
    return new Response(body, { status: 500, headers });
  }
}, "jsonError");
var middleware_miniflare3_json_error_default = jsonError;

// .wrangler/tmp/bundle-P0VTyA/middleware-insertion-facade.js
var __INTERNAL_WRANGLER_MIDDLEWARE__ = [
  middleware_ensure_req_body_drained_default,
  middleware_miniflare3_json_error_default
];
var middleware_insertion_facade_default = src_default;

// ../../wtest/node_modules/wrangler/templates/middleware/common.ts
var __facade_middleware__ = [];
function __facade_register__(...args) {
  __facade_middleware__.push(...args.flat());
}
__name(__facade_register__, "__facade_register__");
function __facade_invokeChain__(request, env, ctx, dispatch, middlewareChain) {
  const [head, ...tail] = middlewareChain;
  const middlewareCtx = {
    dispatch,
    next(newRequest, newEnv) {
      return __facade_invokeChain__(newRequest, newEnv, ctx, dispatch, tail);
    }
  };
  return head(request, env, ctx, middlewareCtx);
}
__name(__facade_invokeChain__, "__facade_invokeChain__");
function __facade_invoke__(request, env, ctx, dispatch, finalMiddleware) {
  return __facade_invokeChain__(request, env, ctx, dispatch, [
    ...__facade_middleware__,
    finalMiddleware
  ]);
}
__name(__facade_invoke__, "__facade_invoke__");

// .wrangler/tmp/bundle-P0VTyA/middleware-loader.entry.ts
var __Facade_ScheduledController__ = class ___Facade_ScheduledController__ {
  constructor(scheduledTime, cron, noRetry) {
    this.scheduledTime = scheduledTime;
    this.cron = cron;
    this.#noRetry = noRetry;
  }
  scheduledTime;
  cron;
  static {
    __name(this, "__Facade_ScheduledController__");
  }
  #noRetry;
  noRetry() {
    if (!(this instanceof ___Facade_ScheduledController__)) {
      throw new TypeError("Illegal invocation");
    }
    this.#noRetry();
  }
};
function wrapExportedHandler(worker) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return worker;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  const fetchDispatcher = /* @__PURE__ */ __name(function(request, env, ctx) {
    if (worker.fetch === void 0) {
      throw new Error("Handler does not export a fetch() function.");
    }
    return worker.fetch(request, env, ctx);
  }, "fetchDispatcher");
  return {
    ...worker,
    fetch(request, env, ctx) {
      const dispatcher = /* @__PURE__ */ __name(function(type, init) {
        if (type === "scheduled" && worker.scheduled !== void 0) {
          const controller = new __Facade_ScheduledController__(
            Date.now(),
            init.cron ?? "",
            () => {
            }
          );
          return worker.scheduled(controller, env, ctx);
        }
      }, "dispatcher");
      return __facade_invoke__(request, env, ctx, dispatcher, fetchDispatcher);
    }
  };
}
__name(wrapExportedHandler, "wrapExportedHandler");
function wrapWorkerEntrypoint(klass) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return klass;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  return class extends klass {
    #fetchDispatcher = /* @__PURE__ */ __name((request, env, ctx) => {
      this.env = env;
      this.ctx = ctx;
      if (super.fetch === void 0) {
        throw new Error("Entrypoint class does not define a fetch() function.");
      }
      return super.fetch(request);
    }, "#fetchDispatcher");
    #dispatcher = /* @__PURE__ */ __name((type, init) => {
      if (type === "scheduled" && super.scheduled !== void 0) {
        const controller = new __Facade_ScheduledController__(
          Date.now(),
          init.cron ?? "",
          () => {
          }
        );
        return super.scheduled(controller);
      }
    }, "#dispatcher");
    fetch(request) {
      return __facade_invoke__(
        request,
        this.env,
        this.ctx,
        this.#dispatcher,
        this.#fetchDispatcher
      );
    }
  };
}
__name(wrapWorkerEntrypoint, "wrapWorkerEntrypoint");
var WRAPPED_ENTRY;
if (typeof middleware_insertion_facade_default === "object") {
  WRAPPED_ENTRY = wrapExportedHandler(middleware_insertion_facade_default);
} else if (typeof middleware_insertion_facade_default === "function") {
  WRAPPED_ENTRY = wrapWorkerEntrypoint(middleware_insertion_facade_default);
}
var middleware_loader_entry_default = WRAPPED_ENTRY;
export {
  __INTERNAL_WRANGLER_MIDDLEWARE__,
  middleware_loader_entry_default as default
};
//# sourceMappingURL=index.js.map
