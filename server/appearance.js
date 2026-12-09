import { allLooks, avatars, safeAvatar, safeDeck, safeTheme } from '../public/mini/looks.js';
import { GameError } from './game.js';

export async function readAppearance(db,user) {
  const row = await db.one('SELECT avatar,deck FROM hokx_appearance WHERE user_id=?',user.id);
  return { theme:safeTheme(user.theme),deck:safeDeck(row?.deck),avatar:safeAvatar(row?.avatar) };
}

export async function ownsLook(db,userId,sku) {
  return Boolean(await db.scalar(`SELECT 1 FROM hokx_skin_receipts r JOIN hokx_skin_orders o ON o.id=r.order_id
    WHERE o.user_id=? AND o.sku=? AND r.refunded_at IS NULL LIMIT 1`,userId,sku));
}

export async function storeLooks(db,user,options) {
  const owned = await db.all(`SELECT DISTINCT o.sku FROM hokx_skin_receipts r JOIN hokx_skin_orders o ON o.id=r.order_id
    WHERE o.user_id=? AND r.refunded_at IS NULL`,user.id);
  const unlocked = new Set(owned.map(row => row.sku));
  const appearance = await readAppearance(db,user);
  const items = allLooks.map(item => ({
    ...item, owned:item.free || unlocked.has(item.sku),
    selected:item.sku === (item.type === 'table' ? appearance.theme : appearance.deck),
    price:options?.prices[item.sku] ?? null,
  }));
  return {items,appearance,avatars:avatars.map((name,id) => ({id,name,selected:appearance.avatar===id}))};
}

export async function chooseLook(db,userId,selection) {
  const {type,sku} = selection;
  if (type === 'avatar') {
    if (!Number.isInteger(sku) || safeAvatar(sku) !== sku) throw new GameError('آواتار معتبر را انتخاب کن.');
    await db.run(`INSERT INTO hokx_appearance(user_id,avatar) VALUES(?,?)
      ON CONFLICT(user_id) DO UPDATE SET avatar=excluded.avatar`,userId,sku);
    return;
  }
  const item = allLooks.find(item => item.sku === sku && item.type === type);
  if (!item) throw new GameError('این ظاهر در فروشگاه وجود ندارد.');
  const canUse = `(? = 1 OR EXISTS (SELECT 1 FROM hokx_skin_receipts r JOIN hokx_skin_orders o ON o.id=r.order_id
    WHERE o.user_id=? AND o.sku=? AND r.refunded_at IS NULL))`;
  const access = [Number(item.free),userId,sku];
  const changed = type === 'table'
    ? await db.run(`UPDATE users SET theme=? WHERE id=? AND ${canUse}`,sku,userId,...access)
    : await db.run(`INSERT INTO hokx_appearance(user_id,deck) SELECT ?,? WHERE ${canUse}
      ON CONFLICT(user_id) DO UPDATE SET deck=excluded.deck`,userId,sku,...access);
  if (!changed) throw new GameError('برای انتخاب این ظاهر، ابتدا آن را بخر.');
}
