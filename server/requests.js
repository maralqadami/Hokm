import { nonce, shortText, stamp } from './core.js';
import { GameError } from './game.js';
import {
  maxManx, requestNames, topupAmount, wholeNumber, withdrawalNetwork,
} from '../public/mini/requests.js';

const base58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const submissionKey = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const pageSize = 20;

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

async function fields(input) {
  const type = kind(input.kind);
  const data = { manx:null,toman:null,network:null,wallet_address:null,subject:null,message:null };
  if (type === 'topup') {
    const amount = topupAmount(input.toman);
    if (!amount) throw new GameError('یک بسته یا مبلغ بالاتر از ۲٬۰۰۰٬۰۰۰ تومان، به مضرب ۱٬۰۰۰ تومان، انتخاب کن.');
    return { ...data,...amount };
  }
  if (type === 'withdrawal') {
    const manx = wholeNumber(input.manx);
    if (!manx || manx > maxManx) throw new GameError('تعداد منکس را به‌صورت عدد صحیح وارد کن.');
    const address = await tronAddress(input.address);
    if (!address) throw new GameError('آدرس معتبر کیف پول ترون را وارد کن.');
    return { ...data,manx,network:withdrawalNetwork,wallet_address:address };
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
  const data = await fields(input);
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

function page(rows,staff) {
  return {
    items:rows.slice(0,pageSize).map(row => staff ? { ...present(row), userId:row.user_id, player:row.player } : present(row)),
    cursor:rows.length > pageSize ? rows[pageSize-1].id : null,
  };
}

export async function playerRequests(db,id,input) {
  const before = wholeNumber(input.before) ?? Number.MAX_SAFE_INTEGER;
  const rows = await db.all('SELECT * FROM hokx_requests WHERE user_id=? AND kind=? AND id<? ORDER BY id DESC LIMIT ?',
    id,kind(input.kind),before,pageSize+1);
  return page(rows,false);
}

export async function inboxRequests(db,input) {
  const before = wholeNumber(input.before) ?? Number.MAX_SAFE_INTEGER;
  const openOnly = input.closed !== true;
  const rows = await db.all(`SELECT r.*,COALESCE(NULLIF(u.nickname,''),u.name) player FROM hokx_requests r
    JOIN users u ON u.id=r.user_id WHERE r.id<?
    AND ((?=1 AND r.status IN ('pending','review')) OR (?=0 AND r.status='closed'))
    ORDER BY r.id DESC LIMIT ?`,before,Number(openOnly),Number(openOnly),pageSize+1);
  return page(rows,true);
}

export async function reviewRequest(db,reviewer,input,now) {
  const id = wholeNumber(input.id);
  if (!id || !['review','closed'].includes(input.status)) throw new GameError('وضعیت درخواست معتبر نیست.');
  const changes = await db.run(`UPDATE hokx_requests SET status=?,reviewed_by=?,updated_at=?
    WHERE id=? AND status <> 'closed' AND status <> ?`,input.status,reviewer,now,id,input.status);
  const current = await db.one('SELECT status FROM hokx_requests WHERE id=?',id);
  if (!current) throw new GameError('درخواست پیدا نشد.');
  if (!changes && current.status !== input.status) throw new GameError('وضعیت درخواست تغییر کرده. صندوق را دوباره باز کن.');
  return { status:current.status };
}
