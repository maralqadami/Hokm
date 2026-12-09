import { allLooks, builtInLook, catalogTypes, lookArt, lookSku, safeDeck, safeTheme } from '../public/mini/looks.js';
import { nonce, shortText } from './core.js';
import { GameError } from './game.js';

const columns = 'sku,type,name,detail,variant,price,active,offer_price,offer_until,updated_at,image IS NOT NULL has_image';

function typedItem(row) {
  const builtin = builtInLook(row.sku);
  return {sku:row.sku,type:row.type,name:row.name,detail:row.detail,variant:row.variant,basePrice:row.price,
    free:row.price===0,active:Boolean(row.active),managed:true,offerPrice:row.offer_price,offerUntil:row.offer_until,
    ...(row.type==='avatar' ? {id:row.has_image || !builtin ? row.sku : builtin.id} : {}),
    art:row.has_image ? lookArt(row.sku,row.updated_at) : null,
  };
}

export async function catalog(db) {
  const rows = await db.all('SELECT '+columns+' FROM hokm_catalog ORDER BY updated_at,sku');
  const items = new Map(allLooks.map(item=>[item.sku,item]));
  for (const row of rows) items.set(row.sku,typedItem(row));
  return [...items.values()];
}

export async function catalogItem(db,sku) {
  if (typeof sku!=='string' || !lookSku.test(sku)) return null;
  const record = await db.one('SELECT '+columns+' FROM hokm_catalog WHERE sku=?',sku);
  return record ? typedItem(record) : builtInLook(sku) ?? null;
}

export function effectivePrice(item,config,now) {
  if (!item || item.free || !item.active) return null;
  return item.offerUntil>now ? item.offerPrice : basePrice(item,config);
}

export const basePrice = (item,config) => (!item.managed ? config?.prices[item.sku] : null) ?? item.basePrice;

export function saleInfo(item,config,now) {
  const listedPrice = effectivePrice(item,config,now);
  return { listedPrice, price:config?.contact ? listedPrice : null,
    offer:Boolean(item.offerUntil>now && item.offerPrice), originalPrice:basePrice(item,config) };
}

function imageData(raw) {
  if (typeof raw!=='string' || raw.length>430000) throw new GameError('تصویر باید حداکثر ۳۲۰ کیلوبایت باشد.');
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(raw);
  if (!match) throw new GameError('تصویر PNG، JPEG یا WebP بارگذاری کن.');
  let head;
  try { head = atob(match[2].slice(0,20)); } catch { throw new GameError('تصویر قابل خواندن نیست.'); }
  const signatures = {
    'image/png':head.startsWith('\x89PNG\r\n\x1a\n'),
    'image/jpeg':head.startsWith('\xff\xd8\xff'),
    'image/webp':head.startsWith('RIFF') && head.slice(8,12)==='WEBP',
  };
  if (!signatures[match[1]] || match[2].length%4!==0) throw new GameError('فرمت فایل تصویر معتبر نیست.');
  return raw;
}

export async function saveCatalogItem(db,input,now) {
  const existing = input.sku ? await catalogItem(db,input.sku) : null;
  if (input.sku && !existing) throw new GameError('این محصول پیدا نشد.');
  const type = existing?.type ?? input.type;
  if (!Object.hasOwn(catalogTypes,type)) throw new GameError('نوع محصول را انتخاب کن.');
  const sku = existing?.sku ?? type+'-'+nonce(6);
  const name = shortText(input.name,60);
  const detail = shortText(input.detail,160);
  const variant = type==='table' ? safeTheme(input.variant) : type==='deck' ? safeDeck(input.variant) : 'portrait';
  const price = input.price;
  const offer = input.offerPrice ?? null;
  const until = input.offerUntil ?? null;
  if (!name || !Number.isSafeInteger(price) || price<0 || price>100000 || typeof input.active!=='boolean') {
    throw new GameError('نام و قیمت معتبر محصول را وارد کن.');
  }
  if ((offer===null)!==(until===null) || (offer!==null &&
      (!Number.isSafeInteger(offer) || offer<1 || offer>=price || !Number.isSafeInteger(until) || until<1))) {
    throw new GameError('قیمت آفر باید کمتر از قیمت اصلی باشد و زمان پایان داشته باشد.');
  }
  const image = input.image ? imageData(input.image) : null;
  if (type==='avatar' && !builtInLook(sku) && !image && (!existing?.art || input.clearImage)) {
    throw new GameError('برای این آواتار تصویر بارگذاری کن.');
  }
  await db.run(`INSERT INTO hokm_catalog(sku,type,name,detail,variant,price,active,offer_price,offer_until,image,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(sku) DO UPDATE SET name=excluded.name,detail=excluded.detail,variant=excluded.variant,
      price=excluded.price,active=excluded.active,offer_price=excluded.offer_price,offer_until=excluded.offer_until,
      image=CASE WHEN ?=1 THEN NULL ELSE COALESCE(excluded.image,hokm_catalog.image) END,updated_at=excluded.updated_at`,
    sku,type,name,detail,variant,price,Number(input.active),offer,until,image,now,Number(input.clearImage===true && !image));
  return { item:await catalogItem(db,sku) };
}

export async function toggleCatalogItem(db,input,now,config) {
  const item = await catalogItem(db,input.sku);
  if (!item || typeof input.active!=='boolean') throw new GameError('محصول معتبر را انتخاب کن.');
  await db.run(`INSERT INTO hokm_catalog(sku,type,name,detail,variant,price,active,updated_at)
    VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(sku) DO UPDATE SET active=excluded.active,updated_at=excluded.updated_at`,
    item.sku,item.type,item.name,item.detail,item.variant,basePrice(item,config),Number(input.active),now);
  return { item:await catalogItem(db,item.sku) };
}

export async function catalogImage(db,request) {
  const sku = new URL(request.url).searchParams.get('sku');
  if (!sku || !lookSku.test(sku)) return new Response(null,{status:404});
  const source = await db.scalar('SELECT image FROM hokm_catalog WHERE sku=?',sku);
  if (!source) return new Response(null,{status:404});
  const [header,data] = source.split(',',2);
  const body = request.method==='HEAD' ? null : Uint8Array.from(atob(data),char=>char.charCodeAt(0));
  return new Response(body,{headers:{'Content-Type':header.slice(5,-7),
    'Cache-Control':'public,max-age=60','X-Content-Type-Options':'nosniff'}});
}
