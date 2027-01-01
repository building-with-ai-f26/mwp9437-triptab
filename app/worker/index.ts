// The triptab Worker. Pages and files are static: the "assets" in wrangler.jsonc answer every web
// request before this code runs, except a trip's group link (/join/...), whose page gets the trip's
// own preview for chat apps (linkPreview.ts; Mike's call, 12/23). The other thing it adds is email:
// Cloudflare Email Routing hands mail sent to trip+<code>@triptab.org here (Mike's call, 11/20,
// forwarding booking confirmations to a trip), and this passes the raw email on to the inbox-email
// Edge Function with a shared secret. The function does the rest; nothing is read or kept here.
// And every 3 hours it asks the live database one small question, so Supabase doesn't pause it
// (keepAwake.ts; Mike's call, 1/1).
//
// INBOX_SECRET is a Worker secret Mike sets in Cloudflare (and the same value in Supabase). It never
// appears in a file, a commit or the app.

interface Env {
  ASSETS: { fetch: (request: Request) => Promise<Response> };
  INBOX_URL: string;
  INBOX_SECRET?: string;
  SUPABASE_URL: string;
  SUPABASE_KEY: string;
}

/** Cloudflare's own HTML editor, the one part of it used here. It escapes what setAttribute is given. */
declare class HTMLRewriter {
  on(selector: string, handlers: { element(el: { setAttribute(name: string, value: string): void }): void }): this;
  transform(response: Response): Response;
}

interface IncomingEmail {
  readonly to: string;
  readonly from: string;
  readonly headers: Headers;
  readonly raw: ReadableStream<Uint8Array>;
  readonly rawSize: number;
  setReject(reason: string): void;
}

import { bounceFor, type InboxAnswer } from "./bounce";
import { keepAwake } from "./keepAwake";
import { previewTags, tokenIn, type PreviewTags, type TripForPreview } from "./linkPreview";

const MAX_EMAIL_BYTES = 8_000_000;

/** How long a group link's page waits for the trip before it goes out with TripTab's own preview. */
const PREVIEW_WAIT_MS = 1500;

/**
 * The tags for a group link, or null for TripTab's own: a link that's off, renewed or made up, or a
 * database that's slow or down. It asks what a signed-out visitor may ask (join_preview, with the
 * app's public key), so it can't show more than the invite does.
 */
async function tagsFor(token: string, env: Env): Promise<PreviewTags | null> {
  try {
    const res = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/join_preview`, {
      method: "POST",
      headers: { apikey: env.SUPABASE_KEY, "content-type": "application/json" },
      body: JSON.stringify({ p_token: token }),
      signal: AbortSignal.timeout(PREVIEW_WAIT_MS),
    });
    const trip = res.ok ? ((await res.json()) as TripForPreview | null) : null;
    return trip && previewTags(trip);
  } catch {
    return null; // The page matters more than its preview.
  }
}

/** The app's page for a group link, with the trip's preview. Never kept by a cache or a search engine. */
async function joinPage(request: Request, env: Env, token: string): Promise<Response> {
  // Asked for whole: a "not changed" answer would keep an old preview.
  const headers = new Headers(request.headers);
  for (const h of ["if-none-match", "if-modified-since", "range"]) headers.delete(h);
  const [page, tags] = await Promise.all([env.ASSETS.fetch(new Request(request.url, { headers })), tagsFor(token, env)]);
  const out = new Response(page.body, page);
  out.headers.delete("etag");
  out.headers.set("cache-control", "no-store");
  out.headers.set("x-robots-tag", "noindex");
  if (!tags) return out;
  const rewriter = new HTMLRewriter();
  for (const [property, content] of Object.entries(tags)) {
    rewriter.on(`meta[property="${property}"]`, { element: (el) => el.setAttribute("content", content) });
  }
  return rewriter.transform(out);
}

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    const token = request.method === "GET" ? tokenIn(new URL(request.url).pathname) : null;
    return token ? joinPage(request, env, token) : env.ASSETS.fetch(request);
  },

  scheduled(_event: unknown, env: Env): Promise<void> {
    return keepAwake(env);
  },

  async email(message: IncomingEmail, env: Env): Promise<void> {
    if (message.rawSize > MAX_EMAIL_BYTES) return message.setReject(bounceFor(413, null)!);
    if (!env.INBOX_SECRET || !env.INBOX_URL) return message.setReject("TripTab's email inbox isn't set up yet. Add the booking in the app for now.");
    const raw = await new Response(message.raw).arrayBuffer();
    const res = await fetch(env.INBOX_URL, {
      method: "POST",
      headers: {
        "x-inbox-secret": env.INBOX_SECRET,
        "x-envelope-to": message.to,
        // Cloudflare's own check of the sender (SPF, DKIM, DMARC), the first Authentication-Results
        // header it prepends. The function takes mail only when DMARC passed, so a forged From is
        // turned away (Cloudflare's email handler docs, "Authentication results").
        "x-auth-results": message.headers.get("authentication-results") ?? "",
        "content-type": "message/rfc822",
      },
      body: raw,
    });
    const answer = (await res.json().catch(() => null)) as InboxAnswer | null;
    // The one line kept per email: how it went, never who sent it or what it says.
    console.log({ email: res.status, code: String(answer?.code ?? "") });
    const bounce = bounceFor(res.status, answer);
    if (bounce) return message.setReject(bounce);
    // Anything else was taken: plans to review, or a note on the trip saying why there were none.
  },
};
