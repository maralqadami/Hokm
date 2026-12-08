import { timingSafeEqual } from 'node:crypto';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function matchSecret(supplied, expected) {
  if (!supplied || !expected) return false;
  const a = Buffer.from(supplied);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a,b);
}

export const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;',
})[char]);

export async function readBody(request, type, limit) {
  const mime = (request.headers.get('content-type') ?? '').split(';',1)[0].trim().toLowerCase();
  if (mime !== type) throw new HttpError(415,'فرمت درخواست پشتیبانی نمی‌شود.');
  if (!request.body || Number(request.headers.get('content-length')) > limit) {
    throw new HttpError(413,'اندازهٔ درخواست معتبر نیست.');
  }
  const reader = request.body.getReader();
  const chunks = new Uint8Array(limit);
  let offset = 0;
  try {
    for (;;) {
      const { done,value } = await reader.read();
      if (done) break;
      if (offset+value.length > limit) throw new HttpError(413,'اندازهٔ درخواست بیش از حد مجاز است.');
      chunks.set(value,offset);
      offset += value.length;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return new TextDecoder().decode(chunks.subarray(0,offset));
}

export async function readJson(request, limit) {
  const body = await readBody(request,'application/json',limit);
  let value;
  try { value = JSON.parse(body); }
  catch { throw new HttpError(400,'اطلاعات درخواست قابل خواندن نیست.'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new HttpError(400,'درخواست معتبر نیست.');
  return value;
}

export const json = (body,status=200) => Response.json(body,{status,headers:{
  'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
}});
