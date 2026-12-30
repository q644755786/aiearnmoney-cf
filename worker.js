// Cloudflare Worker entry point (Workers + Static Assets + D1)
// Reuses the exact same API handler from functions/api/[[path]].js.

import { onRequest } from "./functions/api/[[path]].js";

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname.startsWith("/api/")) {
      const apiSubPath = url.pathname.slice("/api/".length);
      const segments = apiSubPath.split("/").filter(Boolean);
      return onRequest({ request, env, params: { path: segments } });
    }

    // Everything else served from ./public via Workers Static Assets
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response("Not Found", { status: 404 });
  },
};
