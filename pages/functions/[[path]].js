// Preserve the public URL and headers for WebSockets, cookies, and OAuth redirects.
export function onRequest({ request, env }) {
  return env.SHOP_WORKER.fetch(request);
}
