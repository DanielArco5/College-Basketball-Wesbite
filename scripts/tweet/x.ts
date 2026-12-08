/**
 * Posting to X (Twitter): one post, up to four images.
 *
 * Signs requests with OAuth 1.0a, the scheme for a bot that posts as its
 * own account. Needs four values from the X developer portal, in
 * .env.local and as GitHub repository secrets:
 *
 *   X_API_KEY, X_API_SECRET              the app ("Consumer Keys")
 *   X_ACCESS_TOKEN, X_ACCESS_TOKEN_SECRET  the account, with Read and
 *                                          Write permission
 *
 * X bills per post (about 1.5 cents) and charges far more for a post
 * with a link in it (20 cents as of 2026). The posts carry one link, to
 * the site, on their last line.
 */

import { createHmac, randomBytes } from "node:crypto";

const API = "https://api.x.com/2";

/** The last line of every post. */
export const SITE_URL = "https://collegebasketballtalk.com";

/**
 * A post never carries the site link: it goes in a reply underneath.
 * Takes a caption apart into the words to post and the link to reply
 * with (the site's front page when the caption names no page).
 */
export function splitLink(text: string): { text: string; link: string } {
  const lines = text.split("\n");
  const at = lines.findIndex((l) => l.trim().startsWith(SITE_URL));
  if (at < 0) return { text: text.trim(), link: SITE_URL };
  const link = lines[at].trim();
  const rest = lines.filter((l) => !l.trim().startsWith(SITE_URL)).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return { text: rest, link };
}

export const X_KEYS = ["X_API_KEY", "X_API_SECRET", "X_ACCESS_TOKEN", "X_ACCESS_TOKEN_SECRET"] as const;

export type XCredentials = {
  apiKey: string;
  apiSecret: string;
  accessToken: string;
  accessTokenSecret: string;
};

/** The four credentials, or the names of the ones that aren't set. */
export function xCredentials(): XCredentials | { missing: string[] } {
  const missing = X_KEYS.filter((k) => !process.env[k]);
  if (missing.length) return { missing };
  return {
    apiKey: process.env.X_API_KEY!,
    apiSecret: process.env.X_API_SECRET!,
    accessToken: process.env.X_ACCESS_TOKEN!,
    accessTokenSecret: process.env.X_ACCESS_TOKEN_SECRET!,
  };
}

/** Upload the PNGs (up to four) and post them with `text`. Returns the new post's id. */
export async function postWithImages(
  creds: XCredentials,
  text: string,
  pngs: Buffer[],
  /** One description per image, for screen readers. A failure to set one doesn't stop the post. */
  alts: string[] = [],
  /** Post it as a reply under this post id. */
  replyTo?: string,
) {
  const mediaIds: string[] = [];
  for (const png of pngs) {
    const upload = await call<{ data?: { id?: string } }>(creds, `${API}/media/upload`, {
      media: png.toString("base64"),
      media_category: "tweet_image",
    });
    const mediaId = upload.data?.id;
    if (!mediaId) throw new Error(`X accepted the image but returned no media id: ${JSON.stringify(upload)}`);
    mediaIds.push(mediaId);
    const alt = alts[mediaIds.length - 1];
    if (alt) {
      await call(creds, `${API}/media/metadata`, { id: mediaId, metadata: { alt_text: { text: alt.slice(0, 1000) } } }).catch(
        (err) => console.error(`Alt text not set: ${err instanceof Error ? err.message : err}`),
      );
    }
  }

  const post = await call<{ data?: { id?: string } }>(creds, `${API}/tweets`, {
    text,
    media: { media_ids: mediaIds },
    ...(replyTo ? { reply: { in_reply_to_tweet_id: replyTo } } : {}),
  });
  if (!post.data?.id) throw new Error(`X returned no post id: ${JSON.stringify(post)}`);
  return post.data.id;
}

/** A text reply under one of our own posts: where the link goes, so the post itself carries none. */
export async function reply(creds: XCredentials, to: string, text: string) {
  const post = await call<{ data?: { id?: string } }>(creds, `${API}/tweets`, {
    text,
    reply: { in_reply_to_tweet_id: to },
  });
  if (!post.data?.id) throw new Error(`X returned no post id for the reply: ${JSON.stringify(post)}`);
  return post.data.id;
}

async function call<T>(creds: XCredentials, url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: isOAuth2(creds.accessToken) ? `Bearer ${creds.accessToken}` : authHeader(creds, "POST", url),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) {
    const hint =
      res.status === 401
        ? " Check the four X_ values; the access token must be generated after the app was set to Read and Write."
        : res.status === 403
          ? " The app or its access token may be read-only, or the post duplicates the last one."
          : res.status === 402 || res.status === 429
            ? " The X account may be out of API credits, or over its rate limit."
            : "";
    throw new Error(`X ${new URL(url).pathname} ${res.status}: ${text.slice(0, 400)}${hint}`);
  }
  return JSON.parse(text) as T;
}

/**
 * An OAuth 2.0 user token (it decodes to "...:at:1") is sent as a bearer
 * token instead of signing. It works for a post by hand but expires two
 * hours after X issues it, so the scheduled job needs the OAuth 1.0a
 * pair, which doesn't expire.
 */
function isOAuth2(token: string) {
  return /:at:\d+$/.test(Buffer.from(token, "base64").toString("utf8"));
}

/**
 * The OAuth 1.0a Authorization header. A JSON body isn't part of the
 * signature; query and form parameters are, so they're passed in `params`
 * (unused by the two calls above, which have neither).
 */
export function authHeader(
  creds: XCredentials,
  method: string,
  url: string,
  params: Record<string, string> = {},
  // Fixed only by the self-test; real calls take the defaults.
  nonce = randomBytes(16).toString("hex"),
  timestamp = Math.floor(Date.now() / 1000).toString(),
) {
  const oauth: Record<string, string> = {
    oauth_consumer_key: creds.apiKey,
    oauth_nonce: nonce,
    oauth_signature_method: "HMAC-SHA1",
    oauth_timestamp: timestamp,
    oauth_token: creds.accessToken,
    oauth_version: "1.0",
  };
  const signed = Object.entries({ ...params, ...oauth })
    .map(([k, v]) => [enc(k), enc(v)])
    .sort(([a, x], [b, y]) => (a === b ? (x < y ? -1 : 1) : a < b ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
  const base = [method.toUpperCase(), enc(url), enc(signed)].join("&");
  const key = `${enc(creds.apiSecret)}&${enc(creds.accessTokenSecret)}`;
  oauth.oauth_signature = createHmac("sha1", key).update(base).digest("base64");
  return (
    "OAuth " +
    Object.entries(oauth)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, v]) => `${enc(k)}="${enc(v)}"`)
      .join(", ")
  );
}

/** RFC 3986 percent-encoding, which is stricter than encodeURIComponent. */
function enc(s: string) {
  return encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

const LINK = /https?:\/\/[^\s]+/g;

/**
 * How long X will count `text` as: most characters are 1, but emoji and
 * CJK count 2, and a link is 23 whatever its length. The limit is 280.
 */
export function xLength(text: string) {
  let n = 0;
  const links = text.match(LINK) ?? [];
  n += links.length * 23;
  for (const ch of text.replace(LINK, "").normalize("NFC")) {
    const c = ch.codePointAt(0)!;
    const single =
      c <= 0x10ff || (c >= 0x2000 && c <= 0x200d) || (c >= 0x2010 && c <= 0x201f) || (c >= 0x2032 && c <= 0x2037);
    n += single ? 1 : 2;
  }
  return n;
}

/** Take down one of our own posts. It cannot be brought back. */
export async function deletePost(creds: XCredentials, id: string) {
  const url = `${API}/tweets/${id}`;
  const res = await fetch(url, {
    method: "DELETE",
    headers: {
      Authorization: isOAuth2(creds.accessToken) ? `Bearer ${creds.accessToken}` : authHeader(creds, "DELETE", url),
    },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`X delete ${id} ${res.status}: ${text.slice(0, 300)}`);
  return (JSON.parse(text) as { data?: { deleted?: boolean } }).data?.deleted === true;
}
