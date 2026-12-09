import { nonce } from './core.js';
import { GameError } from './game.js';
import { basePrice, catalog, saveCatalogItem, toggleCatalogItem } from './catalog.js';
import { dashboard, finances, liveGames, playerDetail, players } from './console-data.js';
import { inboxRequests, networks, recordManualPayment, replyRequest, reviewRequest, saveNetwork } from './requests.js';

const cookie = '__Host-hokm_admin';
const sessionLife = 8*3600;
const encoder = new TextEncoder();
const cookieFlags = 'Path=/; Secure; HttpOnly; SameSite=Strict';
const json = (body,status=200,headers={}) => Response.json(body,{status,headers:{
  'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers,
}});
const hex = bytes => Array.from(new Uint8Array(bytes),byte=>byte.toString(16).padStart(2,'0')).join('');

async function sign(secret,message) {
  const key = await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  return hex(await crypto.subtle.sign('HMAC',key,encoder.encode(message)));
}

function equal(left,right) {
  if (typeof left!=='string' || typeof right!=='string' || left.length!==right.length) return false;
  let different=0;
  for (let i=0;i<left.length;i++) different |= left.charCodeAt(i)^right.charCodeAt(i);
  return different===0;
}

async function authenticated(request,db,key,now) {
  const raw = request.headers.get('cookie')?.split(';').map(value=>value.trim())
    .find(value=>value.startsWith(cookie+'='))?.slice(cookie.length+1);
  const parts = /^([a-f0-9]{48})\.([a-f0-9]{64})$/.exec(raw ?? '');
  if (!parts || !equal(parts[2],await sign(key,'session:'+parts[1]))) return null;
  return await db.scalar('SELECT id FROM hokm_admin_sessions WHERE id=? AND expires_at>?',parts[1],now);
}

async function login(request,db,key,input,now) {
  const source = request.headers.get('cf-connecting-ip') ?? request.headers.get('x-vercel-forwarded-for') ?? 'unknown';
  const fingerprint = await sign(key,'rate:'+source.slice(0,128));
  const allowed = await db.run(`INSERT INTO hokm_admin_attempts(fingerprint,window_start,count) VALUES(?,?,1)
    ON CONFLICT(fingerprint) DO UPDATE SET count=CASE WHEN window_start<=? THEN 1 ELSE count+1 END,
      window_start=CASE WHEN window_start<=? THEN excluded.window_start ELSE window_start END
    WHERE window_start<=? OR count<12`,fingerprint,now,now-900,now-900,now-900);
  if (!allowed) return json({error:'تلاش‌های ورود زیاد است. کمی بعد دوباره امتحان کن.'},429);
  if (typeof input.key!=='string' || input.key.length>256 ||
      !equal(await sign(key,'verify:'+input.key),await sign(key,'verify:'+key))) {
    return json({error:'رمز پنل مدیریت درست نیست.'},401);
  }
  const id = nonce(24);
  await db.binding.batch([
    db.prepare('DELETE FROM hokm_admin_attempts WHERE fingerprint=? OR window_start<?',fingerprint,now-900),
    db.prepare('DELETE FROM hokm_admin_sessions WHERE expires_at<=?',now),
    db.prepare('INSERT INTO hokm_admin_sessions(id,expires_at) VALUES(?,?)',id,now+sessionLife),
  ]);
  const value = id+'.'+await sign(key,'session:'+id);
  return json({authenticated:true},200,{'Set-Cookie':cookie+'='+value+'; Max-Age='+sessionLife+'; '+cookieFlags});
}

export async function consoleHttp(request,{db,key,origin,readJson,now,stars}) {
  if (!db || typeof key!=='string' || encoder.encode(key).length<16 || key.length>256 || !origin) {
    return json({error:'برای ورود به پنل، رمز مدیریت و دیتابیس را در تنظیمات پروژه آماده کن.'},503);
  }
  const session = await authenticated(request,db,key,now);
  if (request.method==='GET') return json({authenticated:Boolean(session)});
  if (request.method!=='POST') return json({error:'روش درخواست معتبر نیست.'},405);
  if (request.headers.get('origin')!==origin) return json({error:'پنل را از دامنهٔ اصلی پروژه باز کن.'},403);
  try {
    const input = await readJson(request,session ? 445000 : 2048);
    if (!session) return input.action==='login' ? await login(request,db,key,input,now)
      : json({error:'برای دسترسی به پنل وارد شو.'},401);
    const action = input.action;
    if (action==='logout') {
      await db.run('DELETE FROM hokm_admin_sessions WHERE id=?',session);
      return json({authenticated:false},200,{'Set-Cookie':cookie+'=; Max-Age=0; '+cookieFlags});
    }
    let data;
    switch (action) {
      case 'dashboard': data = await dashboard(db,now); break;
      case 'players': data = await players(db,input,now); break;
      case 'player': data = await playerDetail(db,input,now); break;
      case 'games': data = await liveGames(db,input); break;
      case 'inbox': data = await inboxRequests(db,input); break;
      case 'reply': data = await replyRequest(db,input,now); break;
      case 'review': data = await reviewRequest(db,null,input,now); break;
      case 'record-payment': data = await recordManualPayment(db,input,now); break;
      case 'finances': data = await finances(db,input,now); break;
      case 'catalog': data = {items:(await catalog(db)).map(item=>({...item,basePrice:basePrice(item,stars)})),
        starsReady:Boolean(stars?.contact)}; break;
      case 'save-item': data = await saveCatalogItem(db,input,now); break;
      case 'toggle-item': data = await toggleCatalogItem(db,input,now,stars); break;
      case 'networks': data = {networks:await networks(db,true)}; break;
      case 'save-network': data = await saveNetwork(db,input); break;
      default: return json({error:'عملیات مدیریت پیدا نشد.'},400);
    }
    return json(data);
  } catch (error) {
    if (error instanceof GameError) return json({error:error.message},409);
    if (Number.isInteger(error?.status) && error.status>=400 && error.status<=499) return json({error:error.message},error.status);
    console.error('Hokm console',error?.name ?? 'Error');
    return json({error:'اتصال پنل با دیتابیس کامل نشد.'},503);
  }
}
