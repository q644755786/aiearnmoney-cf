// Cloudflare Worker entry point (Workers + Static Assets + D1)
// Serves:
//   aiearnmoney.vip      -> ./public/index.html + /api/*
//   pay.aiearnmoney.vip  -> ./public/pay.html (AI subscription & top-up storefront)

import { onRequest } from "./functions/api/[[path]].js";

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname.startsWith("/api/")) {
      const apiSubPath = url.pathname.slice("/api/".length);
      const segments = apiSubPath.split("/").filter(Boolean);
      return onRequest({ request, env, params: { path: segments } });
    }

    if (env.ASSETS) {
      // Subdomain routing for AI top-up site: pay.aiearnmoney.vip
      if (url.hostname === "pay.aiearnmoney.vip" && (url.pathname === "/" || url.pathname === "/index.html")) {
        return env.ASSETS.fetch(new Request(new URL("/pay.html", url.origin), request));
      }
      return env.ASSETS.fetch(request);
    }

    return new Response("Not Found", { status: 404 });
  },
};
