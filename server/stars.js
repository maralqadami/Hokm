import { allLooks } from '../public/mini/looks.js';
import { ownsLook } from './appearance.js';
import { catalogItem, effectivePrice } from './catalog.js';
import { nonce } from './core.js';
import { GameError } from './game.js';

const isPayload = value => typeof value === 'string' && /^hx_[a-f0-9]{32}$/.test(value);

export function starSettings(raw,support,telegram,origin) {
  const prices = Object.create(null);
  const contact = typeof support === 'string' && /^@?[A-Za-z0-9_]{5,32}$/.test(support) ? support.replace(/^@/,'') : null;
  if (contact && raw) {
    let input;
    try { input = JSON.parse(raw); } catch { input = null; }
    for (const item of allLooks) {
      const price = input?.[item.sku];
      if (!item.free && Number.isSafeInteger(price) && price > 0) prices[item.sku] = price;
    }
  }
  return {prices,contact,telegram,webhook:origin ? new URL('/api/telegram',origin).href : null};
}

export function telegramApi(token) {
  return async (method,params={}) => {
    let data;
    try {
      const response = await fetch(`https://api.telegram.org/bot${token}/${method}`,{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(params),
        redirect:'error',signal:AbortSignal.timeout(6000),
      });
      data = await response.json();
    } catch { throw new GameError('ارتباط با تلگرام کامل نشد. دوباره تلاش کن.'); }
    if (data?.ok !== true) throw new GameError('تلگرام درخواست خرید را تأیید نکرد.');
    return data.result;
  };
}

export async function createSkinInvoice(db,userId,sku,config,now) {
  const item = await catalogItem(db,sku);
  const price = config?.contact ? effectivePrice(item,config,now) : null;
  if (!price) throw new GameError('فروش این ظاهر هنوز فعال نشده است.');
  if (await ownsLook(db,userId,sku)) throw new GameError('این ظاهر را قبلاً خریدی.');
  const hook = await config.telegram('getWebhookInfo');
  const allowed = hook?.allowed_updates;
  if (!config.webhook || hook?.url !== config.webhook || (allowed?.length && (!allowed.includes('pre_checkout_query') || !allowed.includes('message')))) {
    throw new GameError('اتصال پرداخت تلگرام هنوز کامل نشده است.');
  }
  await db.run('INSERT OR IGNORE INTO hokx_skin_orders(id,user_id,sku,stars,created_at) VALUES(?,?,?,?,?)',
    'hx_'+nonce(16),userId,sku,price,now);
  const order = await db.one('SELECT id,invoice FROM hokx_skin_orders WHERE user_id=? AND sku=? AND stars=?',userId,sku,price);
  if (order.invoice) return {invoice:order.invoice};
  const link = await config.telegram('createInvoiceLink',{
    title:item.name,description:({table:'ظاهر میز',deck:'ظاهر کارت',avatar:'آواتار'})[item.type]+' در میز حکم',
    payload:order.id,provider_token:'',currency:'XTR',prices:[{label:item.name,amount:price}],
  });
  if (typeof link !== 'string' || !/^https:\/\/t\.me\/[\w$-]+$/.test(link)) {
    throw new GameError('لینک پرداخت تلگرام معتبر نبود.');
  }
  await db.run('UPDATE hokx_skin_orders SET invoice=COALESCE(invoice,?) WHERE id=?',link,order.id);
  const saved = await db.scalar('SELECT invoice FROM hokx_skin_orders WHERE id=?',order.id);
  return {invoice:saved};
}

async function preCheckout(db,query,config,now) {
  const answer = {method:'answerPreCheckoutQuery',pre_checkout_query_id:query.id,ok:false,
    error_message:'این خرید در دسترس نیست. از فروشگاه دوباره امتحان کن.'};
  if (query.currency !== 'XTR' || !isPayload(query.invoice_payload) || !Number.isSafeInteger(query.from?.id)) return answer;
  const order = await db.one('SELECT user_id,sku,stars FROM hokx_skin_orders WHERE id=?',query.invoice_payload);
  if (!order || order.user_id !== query.from.id || order.stars !== query.total_amount || !config?.contact ||
      effectivePrice(await catalogItem(db,order.sku),config,now)!==order.stars) return answer;
  const count = await db.run(`UPDATE hokx_skin_orders AS o SET approval=?,approved_at=? WHERE id=?
    AND NOT EXISTS (SELECT 1 FROM hokx_skin_receipts r JOIN hokx_skin_orders paid ON paid.id=r.order_id
      WHERE paid.user_id=o.user_id AND paid.sku=o.sku AND r.refunded_at IS NULL)
    AND NOT EXISTS (SELECT 1 FROM hokx_skin_orders other
      WHERE other.user_id=o.user_id AND other.sku=o.sku AND other.approval<>? AND other.approved_at>?)`,
    query.id,now,query.invoice_payload,query.id,now-900);
  return count ? {method:answer.method,pre_checkout_query_id:query.id,ok:true} : answer;
}

async function settle(db,message,now) {
  const paid = message.successful_payment;
  if (paid.currency !== 'XTR' || !isPayload(paid.invoice_payload) || !Number.isSafeInteger(message.from?.id) ||
      typeof paid.telegram_payment_charge_id !== 'string' || !paid.telegram_payment_charge_id ||
      !Number.isSafeInteger(paid.total_amount)) return;
  await db.run(`INSERT OR IGNORE INTO hokx_skin_receipts(charge_id,order_id,received_at)
    SELECT ?,id,? FROM hokx_skin_orders WHERE id=? AND user_id=? AND stars=? AND approval IS NOT NULL`,
    paid.telegram_payment_charge_id,now,paid.invoice_payload,message.from.id,paid.total_amount);
}

async function revoke(db,refund,now) {
  if (refund.currency!=='XTR' || !isPayload(refund.invoice_payload) || typeof refund.telegram_payment_charge_id!=='string') return;
  const row = await db.one(`SELECT o.user_id,o.sku FROM hokx_skin_receipts r JOIN hokx_skin_orders o ON o.id=r.order_id
    WHERE r.charge_id=? AND o.id=? AND o.stars=?`,refund.telegram_payment_charge_id,refund.invoice_payload,refund.total_amount);
  if (!row) return;
  const remaining = `NOT EXISTS (SELECT 1 FROM hokx_skin_receipts r JOIN hokx_skin_orders o ON o.id=r.order_id
    WHERE o.user_id=? AND o.sku=? AND r.refunded_at IS NULL)`;
  await db.binding.batch([
    db.prepare('UPDATE hokx_skin_receipts SET refunded_at=COALESCE(refunded_at,?) WHERE charge_id=?',now,refund.telegram_payment_charge_id),
    db.prepare('UPDATE hokx_skin_orders SET approval=NULL,approved_at=NULL WHERE id=?',refund.invoice_payload),
    db.prepare(`UPDATE users SET theme='classic' WHERE id=? AND theme=? AND ${remaining}`,row.user_id,row.sku,row.user_id,row.sku),
    db.prepare(`UPDATE hokx_appearance SET deck='ivory' WHERE user_id=? AND deck=? AND ${remaining}`,row.user_id,row.sku,row.user_id,row.sku),
    db.prepare(`DELETE FROM hokm_avatar_selection WHERE user_id=? AND sku=? AND ${remaining}`,row.user_id,row.sku,row.user_id,row.sku),
  ]);
}

export async function skinPaymentUpdate(db,update,config,now) {
  const query = update.pre_checkout_query;
  if (typeof query?.id === 'string') return preCheckout(db,query,config,now);
  const msg = update.message;
  if (msg?.successful_payment) { await settle(db,msg,now); return {ok:true}; }
  if (msg?.refunded_payment) { await revoke(db,msg.refunded_payment,now); return {ok:true}; }
  if (config?.contact && msg?.chat?.type==='private' && /^\/paysupport(?:@[A-Za-z0-9_]+)?\s*$/.test(msg.text ?? '')) {
    return {method:'sendMessage',chat_id:msg.chat.id,text:'برای پیگیری خرید ظاهر به @'+config.contact+' پیام بده و شناسهٔ پرداخت تلگرام را بفرست.'};
  }
  return null;
}
