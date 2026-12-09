import { nonce, unixTime } from './core.js';
import { HttpError, escape, matchSecret, readBody } from './http.js';
import { migrate, readInstallation } from './storage.js';

class ExistingWebhook extends HttpError {
  constructor(host) {
    super(409,'این ربات به '+host+' وصل است. برای انتقال دکمهٔ بازی و پیام شروع به این پروژه، انتقال را تأیید کن.');
    this.transfer = true;
  }
}

function render(runtime, {status=200,config=null,message='',transfer=false,canonicalLink=false} = {}) {
  const ready = Object.values(runtime.ready).every(Boolean);
  const installed = Boolean(config?.connected_at);
  const name = escape(config?.username);
  const app = runtime.origin ? escape(new URL('/app',runtime.origin).href) : '';
  const bot = name ? 'https://t.me/'+name : '';
  const checks = [
    ['دیتابیس Turso','TURSO_DATABASE_URL · TURSO_AUTH_TOKEN',runtime.ready.database],
    ['توکن ربات تلگرام','TELEGRAM_BOT_TOKEN',runtime.ready.bot],
    ['کد نصب','HOKM_SETUP_KEY',runtime.ready.key],
    ['آدرس اصلی پروژه','HOKM_PUBLIC_URL',runtime.ready.origin],
  ];
  const list = checks.map(([label,keys,configured]) => '<li><div><strong>'+label+'</strong><span dir="ltr">'+keys+
    '</span></div><b class="status '+(configured?'ready':'missing')+'">'+(configured?'وارد شده':'تنظیم لازم')+'</b></li>').join('');
  const confirm = transfer ? '<label class="confirm"><input type="checkbox" name="transfer" value="1" required>انتقال ربات به این آدرس را تأیید می‌کنم</label>' : '';
  const form = `<form action="/install" method="post"><label for="setup-key">کد نصب</label>
    <input id="setup-key" name="setup" type="password" dir="ltr" autocomplete="one-time-code" maxlength="256" required${ready?'':' disabled'}>
    ${confirm}<button class="button primary" type="submit"${ready?'':' disabled'}>${transfer?'انتقال و راه‌اندازی':installed?'همگام‌سازی ربات':'نصب و اتصال ربات'}</button></form>`;
  const controls = installed
    ? `<div class="actions"><a class="button primary" href="${bot}">باز کردن ربات</a><a class="button" href="${app}">مشاهدهٔ مینی‌اپ</a><a class="button" href="/admin">پنل مدیریت</a></div>`
    : '';
  const instructions = ready ? 'کد نصب همان مقداری است که برای <bdi>HOKM_SETUP_KEY</bdi> در Vercel ثبت کرده‌ای.'
    : 'متغیرهای مشخص‌شده را در تنظیمات Production پروژهٔ Vercel ثبت کن و دوباره Deploy بزن.';
  const feedback = message ? `<p class="notice" role="alert">${escape(message)}</p>` : '';
  const action = canonicalLink
    ? `<a class="button primary" href="${escape(new URL('/install',runtime.origin).href)}">باز کردن نصب روی دامنهٔ اصلی</a>`
    : installed && !transfer && !message
      ? `<details><summary>همگام‌سازی دوبارهٔ ربات</summary>${form}</details>` : form;
  const subtitle = installed ? 'ربات '+name+' آمادهٔ شروع بازی است.' : 'آماده‌سازی دیتابیس و اتصال مینی‌اپ به تلگرام.';
  const body = `<!doctype html>
<html lang="fa" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#16110f"><title>نصب میز حکم</title><link rel="icon" href="/mini/hokx-mark.webp" type="image/webp">
<link rel="stylesheet" href="/install.css"></head><body><main class="shell">
<header class="mast"><img src="/mini/hokx-mark.webp" width="64" height="64" alt=""><div><h1>${installed?'میز حکم آماده است':'نصب میز حکم'}</h1><p>${subtitle}</p></div></header>
${feedback}<div class="grid"><section class="panel"><h2>${installed?'ورود به بازی':'راه‌اندازی'}</h2>
${installed ? '<p>در گفت‌وگوی ربات، «شروع» یا دکمهٔ «بازی حکم» را بزن.</p>' : '<p>'+instructions+'</p>'}${controls}${action}
</section><section class="panel"><h2>تنظیمات پروژه</h2><ul class="checks">${list}</ul></section></div></main></body></html>`;
  return new Response(body,{status,headers:{
    'Content-Type':'text/html; charset=utf-8','Cache-Control':'private,no-store',
    'X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex,nofollow',
    'Referrer-Policy':'same-origin',
    'Content-Security-Policy':"default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  }});
}

function webhookHost(url) {
  try { return new URL(url).hostname || 'میزبان فعلی'; }
  catch { return 'میزبان فعلی'; }
}

async function checkPublicWebhook(runtime, url, secret) {
  try {
    const response = await runtime.fetcher(url,{
      method:'POST',headers:{'Content-Type':'application/json','X-Telegram-Bot-Api-Secret-Token':secret},
      body:'{}',redirect:'error',signal:AbortSignal.timeout(6000),
    });
    if (response.ok && (await response.json()).ok === true) return;
  } catch {
    // The setup key allows retrying after domain or access settings are corrected.
  }
  throw new HttpError(502,'تلگرام باید بتواند به وبهوک دامنهٔ اصلی دسترسی پیدا کند. دامنهٔ Production و تنظیمات Deployment Protection را بررسی کن.');
}

async function connect(runtime, client, allowTransfer) {
  const me = await runtime.telegram('getMe');
  if (me?.is_bot !== true || me.id !== runtime.botId || !/^[A-Za-z0-9_]{5,32}$/.test(me.username ?? '')) {
    throw new HttpError(502,'اطلاعات ربات از تلگرام تأیید نشد.');
  }
  const endpoint = new URL('/api/telegram',runtime.origin).href;
  const play = new URL('/app',runtime.origin).href;
  const previous = await runtime.telegram('getWebhookInfo');
  if (previous?.url && previous.url !== endpoint && !allowTransfer) throw new ExistingWebhook(webhookHost(previous.url));

  await migrate(client);
  const { rows:[config] } = await client.execute({
    sql:`INSERT INTO hokm_browser_install(bot_id,origin,username,webhook_secret) VALUES(?,?,?,?)
      ON CONFLICT(bot_id,origin) DO UPDATE SET username=excluded.username RETURNING webhook_secret`,
    args:[runtime.botId,runtime.origin,me.username,nonce(32)],
  });
  await checkPublicWebhook(runtime,endpoint,config.webhook_secret);
  await runtime.telegram('setWebhook',{url:endpoint,secret_token:config.webhook_secret,allowed_updates:['message','pre_checkout_query']});
  await runtime.telegram('setChatMenuButton',{menu_button:{type:'web_app',text:'بازی حکم',web_app:{url:play}}});
  await Promise.all(['default','all_private_chats'].map(type => runtime.telegram('deleteMyCommands',{scope:{type}})));
  const [webhook,menu] = await Promise.all([runtime.telegram('getWebhookInfo'),runtime.telegram('getChatMenuButton')]);
  if (webhook?.url !== endpoint || menu?.type !== 'web_app' || menu.web_app?.url !== play) {
    throw new HttpError(502,'همگام‌سازی ربات هنوز کامل نشده است. دوباره تلاش کن.');
  }
  await client.execute({sql:'UPDATE hokm_browser_install SET connected_at=? WHERE bot_id=? AND origin=?',
    args:[unixTime(),runtime.botId,runtime.origin]});
}

export async function installPage(request, runtime) {
  const method = request.method;
  if (method !== 'GET' && method !== 'POST') return render(runtime,{status:405,message:'روش درخواست معتبر نیست.'});
  let config = null;
  try {
    const canonicalLink = Boolean(runtime.origin && new URL(request.url).origin !== runtime.origin);
    if (method === 'GET') {
      if (canonicalLink) return render(runtime,{canonicalLink});
      const client = runtime.database();
      if (client && runtime.ready.bot && runtime.origin) config = await readInstallation(client,runtime.botId,runtime.origin);
      return render(runtime,{config});
    }
    if (!Object.values(runtime.ready).every(Boolean)) throw new HttpError(503,'اول متغیرهای لازم را در Vercel تنظیم کن.');
    if (request.headers.get('origin') !== runtime.origin) {
      return render(runtime,{status:403,canonicalLink:true,message:'نصب را از دامنهٔ اصلی پروژه انجام بده.'});
    }
    const raw = await readBody(request,'application/x-www-form-urlencoded',4096);
    const fields = new URLSearchParams(raw);
    if (!matchSecret(fields.get('setup'),runtime.key)) throw new HttpError(403,'کد نصب درست نیست.');
    await connect(runtime,runtime.database(),fields.get('transfer') === '1');
    return new Response(null,{status:303,headers:{Location:'/install','Cache-Control':'no-store'}});
  } catch (error) {
    if (error instanceof HttpError) return render(runtime,{status:error.status,config,message:error.message,transfer:error.transfer});
    console.error('Hokm install:',error?.code ?? error?.name ?? 'Error');
    return render(runtime,{status:503,config,message:'اتصال یا آماده‌سازی Turso کامل نشد. نشانی دیتابیس و دسترسی توکن را بررسی کن و دوباره نصب را بزن.'});
  }
}
