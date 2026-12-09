import { unixTime } from './core.js';
import { GameError } from './game.js';
import { MiniAppError, miniAction, verifyMiniUser } from './miniapp.js';
import { HttpError, json, matchSecret, readJson } from './http.js';
import { skinPaymentUpdate, starSettings } from './stars.js';
import { ensureControl, ensureLooks, ensureRequests, gameDb, readInstallation } from './storage.js';

export async function miniApp(request, runtime) {
  const method = request.method;
  if (method !== 'GET' && method !== 'POST') return json({error:'روش درخواست معتبر نیست.'},405);
  try {
    const client = runtime.database();
    const config = client && runtime.ready.bot && runtime.origin
      ? await readInstallation(client,runtime.botId,runtime.origin) : null;
    if (method === 'GET') return json({ bot:config?.username ?? null });
    if (!config) return json({error:'ابتدا میز حکم را از صفحهٔ نصب در مرورگر راه‌اندازی کن.'},503);
    const from = request.headers.get('origin');
    if (from && from !== runtime.origin) return json({error:'مینی‌اپ را از گفت‌وگوی اصلی میز حکم باز کن.'},403);
    const now = unixTime();
    const identity = await verifyMiniUser(request.headers.get('x-telegram-init-data'),runtime.token,now);
    const input = await readJson(request,8192);
    if (typeof input.action !== 'string') throw new HttpError(400,'درخواست معتبر نیست.');
    await ensureLooks(client);
    await ensureRequests(client);
    await ensureControl(client);
    const stars = starSettings(runtime.starPrices,runtime.starSupport,runtime.telegram,runtime.origin);
    return json(await miniAction({db:gameDb(client),bot:config.username,now,identity,stars,reviewers:runtime.requestReviewers},input));
  } catch (error) {
    if (error instanceof MiniAppError || error instanceof HttpError) return json({error:error.message},error.status);
    if (error instanceof GameError) return json({error:error.message},409);
    console.error('Hokm Mini App:',error?.code ?? error?.name ?? 'Error');
    return json({error:'ارتباط با میز حکم کامل نشد. دوباره تلاش کن.'},503);
  }
}

const startCommand = /^\/start(?:@([A-Za-z0-9_]{5,32}))?(?:\s+(j_[a-f0-9]{12}))?\s*$/i;

export async function telegramWebhook(request, runtime) {
  if (request.method !== 'POST') return json({},405);
  const secret = request.headers.get('x-telegram-bot-api-secret-token');
  if (!secret || !runtime.ready.bot || !runtime.origin) return json({},403);
  try {
    const client = runtime.database();
    const config = client ? await readInstallation(client,runtime.botId,runtime.origin) : null;
    if (!matchSecret(secret,config?.webhook_secret)) return json({},403);
    const update = await readJson(request,32768);
    const db = gameDb(client);
    const now = unixTime();
    const msg = update.message;
    if (update.pre_checkout_query || msg?.successful_payment || msg?.refunded_payment || (runtime.starSupport && msg?.text?.startsWith('/paysupport'))) {
      await ensureLooks(client);
      await ensureRequests(client);
      await ensureControl(client);
      const stars = starSettings(runtime.starPrices,runtime.starSupport,runtime.telegram,runtime.origin);
      const payment = await skinPaymentUpdate(db,update,stars,now);
      if (payment) return json(payment);
    }
    const start = typeof msg?.text === 'string' ? startCommand.exec(msg.text) : null;
    if (!start || (start[1] && start[1].toLowerCase() !== config.username.toLowerCase()) ||
        msg.chat?.type !== 'private' || msg.from?.is_bot || !Number.isSafeInteger(msg.chat?.id) ||
        !Number.isSafeInteger(update.update_id)) return json({ok:true});
    const app = new URL('/app',runtime.origin);
    if (start[2]) app.searchParams.set('join',start[2].slice(2).toLowerCase());
    const first = await db.run('INSERT OR IGNORE INTO welcome_updates(id,created_at) VALUES(?,?)',update.update_id,now);
    if (!first) return json({ok:true});
    if (update.update_id % 32 === 0) {
      await db.run('DELETE FROM welcome_updates WHERE created_at<?',now-86400*7).catch(() => {});
    }
    return json({
      method:'sendMessage',chat_id:msg.chat.id,
      text:'به میز حکم خوش اومدی! برای بازی، میزت رو داخل مینی‌اپ انتخاب کن. ♠',
      reply_markup:{inline_keyboard:[[{text:'بازی حکم',web_app:{url:app.href}}]]},
    });
  } catch (error) {
    if (error instanceof HttpError) return json({},error.status);
    console.error('Hokm webhook:',error?.code ?? error?.name ?? 'Error');
    return json({},503);
  }
}
