import { createClient } from '@libsql/client/web';
import { HttpError } from './http.js';

function productionOrigin(env) {
  const input = env.HOKM_PUBLIC_URL?.trim() || (env.VERCEL_PROJECT_PRODUCTION_URL ? 'https://'+env.VERCEL_PROJECT_PRODUCTION_URL : '');
  if (!input) return null;
  try {
    const url = new URL(input);
    if (url.protocol === 'https:' && url.pathname === '/' && !url.search && !url.hash && !url.username && !url.password) {
      return url.origin;
    }
  } catch {
    // The setup screen displays which setting needs attention.
  }
  return null;
}

export function createRuntime(env, { openClient=createClient, fetcher=globalThis.fetch } = {}) {
  const token = env.TELEGRAM_BOT_TOKEN?.trim() ?? '';
  const botId = /^\d{6,16}:[A-Za-z0-9_-]{20,128}$/.test(token) ? Number(token.split(':',1)[0]) : null;
  const key = env.HOKM_SETUP_KEY ?? '';
  const origin = productionOrigin(env);
  const url = env.TURSO_DATABASE_URL?.trim();
  const authToken = env.TURSO_AUTH_TOKEN?.trim();
  const ready = {
    database:Boolean(url && /^(libsql|https):\/\//i.test(url) && authToken),
    bot:Number.isSafeInteger(botId) && botId > 0,
    key:Buffer.byteLength(key) >= 16 && Buffer.byteLength(key) <= 256,
    origin:Boolean(origin),
  };
  let client;
  return {
    token,botId,key,adminKey:env.HOKM_ADMIN_KEY || key,origin,ready,fetcher,
    starPrices:env.HOKX_STARS_PRICES,starSupport:env.HOKX_SUPPORT_USERNAME,
    requestReviewers:env.HOKX_REQUEST_REVIEWERS,
    database() {
      if (!ready.database) return null;
      return client ??= openClient({url,authToken,intMode:'number',concurrency:12});
    },
    async telegram(method, body={}) {
      let reply;
      try {
        const response = await fetcher(`https://api.telegram.org/bot${token}/${method}`,{
          method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),
          redirect:'error',signal:AbortSignal.timeout(6000),
        });
        reply = await response.json();
      } catch {
        throw new HttpError(502,'ارتباط با تلگرام کامل نشد. دوباره تلاش کن.');
      }
      if (reply?.ok !== true) {
        if (method === 'getMe') throw new HttpError(502,'تلگرام توکن ربات را تأیید نکرد. مقدار TELEGRAM_BOT_TOKEN را بررسی کن.');
        throw new HttpError(502,'تلگرام تنظیم «'+method+'» را تأیید نکرد. دوباره تلاش کن.');
      }
      return reply.result;
    },
  };
}

export const runtime = createRuntime(process.env);
