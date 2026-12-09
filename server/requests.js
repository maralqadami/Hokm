import { nonce, shortText, stamp } from './core.js';
import { GameError } from './game.js';
import {
  maxManx, requestNames, topupAmount, wholeNumber, withdrawalNetwork,
} from '../public/mini/requests.js';

const base58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const submissionKey = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const pageSize = 20;
const networkCode = /^[A-Z0-9][A-Z0-9-]{1,23}$/;

export const requestReviewer = (id, allowlist) =>
  typeof allowlist === 'string' && allowlist.split(/[\s,]+/).includes(String(id));

async function tronAddress(value) {
  const address = typeof value === 'string' ? value.trim() : '';
  if (!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(address)) return null;
  let encoded = 0n;
  for (const char of address) encoded = 58n * encoded + BigInt(base58.indexOf(char));
  const hex = encoded.toString(16);
  if (hex.length !== 50 || !hex.startsWith('41')) return null;
  const bytes = Uint8Array.from(hex.match(/../g), part => Number.parseInt(part,16));
  const first = await crypto.subtle.digest('SHA-256',bytes.subarray(0,21));
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256',first));
  return bytes.subarray(21).every((byte,index) => byte === hash[index]) ? address : null;
}

function kind(value) {
  if (typeof value !== 'string' || !Object.hasOwn(requestNames,value)) throw new GameError('نوع درخواست معتبر نیست.');
  return value;
}

async function fields(db,input,previous) {
  const type = kind(input.kind);
  const data = { manx:null,toman:null,network:null,wallet_address:null,subject:null,message:null };
  if (type === 'topup') {
    const amount = topupAmount(input.toman);
    if (!amount) throw new GameError('یک بسته یا مبلغ بالاتر از ۲٬۰۰۰٬۰۰۰ تومان، به مضرب ۱٬۰۰۰ تومان، انتخاب کن.');
    return { ...data,...amount };
  }
  if (type === 'withdrawal') {
    const manx = wholeNumber(input.manx);
    if (!manx || manx > maxManx) throw new GameError('تعداد مُهر را به‌صورت عدد صحیح وارد کن.');
    const code = input.network ?? withdrawalNetwork;
    const network = typeof code==='string' && networkCode.test(code)
      ? await db.one('SELECT * FROM hokm_networks WHERE code=?',code) : null;
    if (!network || (!network.active && previous?.network!==code)) throw new GameError('شبکهٔ دریافت را از گزینه‌های فعال انتخاب کن.');
    const address = network.validator==='tron' ? await tronAddress(input.address)
      : typeof input.address==='string' && /^[A-Za-z0-9_:.+=\/-]{8,180}$/.test(input.address.trim()) ? input.address.trim() : null;
    if (!address || address.includes('://')) throw new GameError('آدرس معتبر کیف پول شبکهٔ انتخابی را وارد کن.');
    return { ...data,manx,network:code,wallet_address:address };
  }
  const subject = typeof input.subject === 'string' ? shortText(input.subject,101) : '';
  const message = typeof input.message === 'string' ? input.message.replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu,
    char => char === '\n' ? char : ' ').trim() : '';
  if (subject.length < 3 || subject.length > 100) throw new GameError('عنوان تیکت باید بین ۳ تا ۱۰۰ نویسه باشد.');
  if (message.length < 8 || message.length > 1500) throw new GameError('متن تیکت باید بین ۸ تا ۱۵۰۰ نویسه باشد.');
  return { ...data,subject,message };
}

function present(row) {
  return {
    id:row.id, reference:row.reference, kind:row.kind, status:row.status,
    manx:row.manx, toman:row.toman, network:row.network, address:row.wallet_address,
    subject:row.subject, message:row.message, date:stamp(row.created_at),
  };
}

export async function submitRequest(db,id,input,now) {
  if (typeof input.key !== 'string' || !submissionKey.test(input.key)) throw new GameError('درخواست را دوباره از فرم ثبت کن.');
  const previous = await db.one('SELECT network FROM hokx_requests WHERE user_id=? AND submission_key=?',id,input.key);
  const data = await fields(db,input,previous);
  await db.run(
    `INSERT INTO hokx_requests(user_id,submission_key,reference,kind,manx,toman,network,wallet_address,subject,message,created_at,updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(user_id,submission_key) DO NOTHING`,
    id,input.key,nonce(6).toUpperCase(),input.kind,data.manx,data.toman,data.network,data.wallet_address,data.subject,data.message,now,now,
  );
  const row = await db.one('SELECT * FROM hokx_requests WHERE user_id=? AND submission_key=?',id,input.key);
  if (!row) throw new GameError('درخواست ذخیره نشد. دوباره تلاش کن.');
  if (row.kind !== input.kind || Object.entries(data).some(([field,value]) => row[field] !== value)) {
    throw new GameError('این فرم قبلاً ثبت شده. برای درخواست جدید، فرم را دوباره باز کن.');
  }
  return { request:present(row) };
}

async function page(db,rows,staff) {
  const visible = rows.slice(0,pageSize);
  const replies = visible.length ? await db.all(`SELECT request_id,body,created_at FROM hokm_replies
    WHERE request_id IN (${visible.map(()=>'?').join(',')}) ORDER BY id`,...visible.map(row=>row.id)) : [];
  return {
    items:visible.map(row => ({
      ...present(row), replies:replies.filter(reply=>reply.request_id===row.id).map(reply=>({text:reply.body,date:stamp(reply.created_at)})),
      ...(staff ? {userId:row.user_id,player:row.player} : {}),
    })),
    cursor:rows.length > pageSize ? rows[pageSize-1].id : null,
  };
}

export async function playerRequests(db,id,input) {
  const before = wholeNumber(input.before) ?? Number.MAX_SAFE_INTEGER;
  const rows = await db.all('SELECT * FROM hokx_requests WHERE user_id=? AND kind=? AND id<? ORDER BY id DESC LIMIT ?',
    id,kind(input.kind),before,pageSize+1);
  return page(db,rows,false);
}

export async function inboxRequests(db,input) {
  const before = wholeNumber(input.before) ?? Number.MAX_SAFE_INTEGER;
  const openOnly = input.closed !== true;
  const filter = input.kind ? kind(input.kind) : '';
  const rows = await db.all(`SELECT r.*,COALESCE(NULLIF(u.nickname,''),u.name) player FROM hokx_requests r
    JOIN users u ON u.id=r.user_id WHERE r.id<?
    AND (?='' OR r.kind=?)
    AND ((?=1 AND r.status IN ('pending','review')) OR (?=0 AND r.status IN ('closed','completed')))
    ORDER BY r.id DESC LIMIT ?`,before,filter,filter,Number(openOnly),Number(openOnly),pageSize+1);
  return page(db,rows,true);
}

export async function reviewRequest(db,reviewer,input,now) {
  const id = wholeNumber(input.id);
  if (!id || !['review','closed'].includes(input.status)) throw new GameError('وضعیت درخواست معتبر نیست.');
  const changes = await db.run(`UPDATE hokx_requests SET status=?,reviewed_by=?,updated_at=?
    WHERE id=? AND status IN ('pending','review') AND status <> ?`,input.status,reviewer,now,id,input.status);
  const current = await db.one('SELECT status FROM hokx_requests WHERE id=?',id);
  if (!current) throw new GameError('درخواست پیدا نشد.');
  if (!changes && current.status !== input.status) throw new GameError('وضعیت درخواست تغییر کرده. صندوق را دوباره باز کن.');
  return { status:current.status };
}

export async function networks(db,staff = false) {
  return db.all('SELECT code,label,hint,validator,active FROM hokm_networks WHERE (?=1 OR active=1) ORDER BY code<>?,label',
    Number(staff),withdrawalNetwork);
}

export async function saveNetwork(db,input) {
  const code = typeof input.code==='string' ? input.code.trim().toUpperCase() : '';
  const label = shortText(input.label,60);
  const hint = shortText(input.hint,110);
  if (!networkCode.test(code) || !label || typeof input.active!=='boolean') throw new GameError('نام و کد شبکه را وارد کن.');
  await db.run(`INSERT INTO hokm_networks(code,label,hint,validator,active) VALUES(?,?,?,?,?)
    ON CONFLICT(code) DO UPDATE SET label=excluded.label,hint=excluded.hint,active=excluded.active`,
    code,label,hint,code===withdrawalNetwork ? 'tron' : 'text',Number(input.active));
  return { networks:await networks(db,true) };
}

function replyText(value) {
  const reply = typeof value==='string' ? value.replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu,
    char => char==='\n' ? char : ' ').trim() : '';
  if (reply.length<3 || reply.length>1500) throw new GameError('متن پیام باید بین ۳ تا ۱۵۰۰ نویسه باشد.');
  return reply;
}

export async function replyRequest(db,input,now) {
  const id = wholeNumber(input.id);
  if (!id) throw new GameError('درخواست معتبر را انتخاب کن.');
  const chars = replyText(input.message);
  const changed = await db.run(`INSERT INTO hokm_replies(request_id,body,created_at)
    SELECT id,?,? FROM hokx_requests WHERE id=?`,chars,now,id);
  if (!changed) throw new GameError('درخواست پیدا نشد.');
  await db.run("UPDATE hokx_requests SET status='review',updated_at=? WHERE id=? AND status='pending'",now,id);
  return { saved:true };
}

export function exactAmount(raw) {
  const source = typeof raw==='string' ? raw.trim() : '';
  if (!/^[0-9]{1,15}(?:\.[0-9]{1,18})?$/.test(source)) return null;
  const [whole,fraction=''] = source.split('.');
  const decimal = fraction.replace(/0+$/,'');
  const value = BigInt(whole).toString()+(decimal ? '.'+decimal : '');
  return value==='0' ? null : value;
}

export async function recordManualPayment(db,input,now) {
  const id = wholeNumber(input.id);
  const row = id ? await db.one('SELECT kind,status FROM hokx_requests WHERE id=?',id) : null;
  if (!row || row.kind==='ticket' || !['pending','review'].includes(row.status)) {
    throw new GameError('فقط برای درخواست مالی در جریان می‌توان پرداخت ثبت کرد.');
  }
  const direction = row.kind==='topup' ? 'in' : 'out';
  const currency = direction==='in' ? 'تومان' : shortText(input.currency,16).toUpperCase();
  const amount = direction==='in' ? String(wholeNumber(input.amount) ?? '') : exactAmount(input.amount);
  if (!amount || (direction==='out' && !/^[A-Z][A-Z0-9-]{1,15}$/.test(currency))) {
    throw new GameError('مبلغ واقعی و واحد پرداخت را وارد کن.');
  }
  const body = replyText(input.message);
  const transaction = shortText(input.transaction,100) || null;
  const results = await db.binding.batch([
    db.prepare(`INSERT INTO hokm_cash_entries(request_id,direction,currency,amount,transaction_id,recorded_at)
      SELECT id,?,?,?,?,? FROM hokx_requests WHERE id=? AND status IN ('pending','review')
      ON CONFLICT(request_id) DO NOTHING`,direction,currency,amount,transaction,now,id),
    db.prepare(`UPDATE hokx_requests SET status='completed',updated_at=? WHERE id=? AND changes()=1`,now,id),
    db.prepare('INSERT INTO hokm_replies(request_id,body,created_at) SELECT ?,?,? WHERE changes()=1',id,body,now),
  ]);
  const changed = results[0]?.meta?.changes ?? results[0]?.rowsAffected;
  if (!changed) throw new GameError('درخواست هم‌زمان بررسی شده. وضعیت تازه را ببین.');
  return { saved:true };
}
