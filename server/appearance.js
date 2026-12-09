import { defaultLook, safeAvatar } from '../public/mini/looks.js';
import { catalog, catalogItem, saleInfo } from './catalog.js';
import { GameError } from './game.js';

export async function readAppearance(db,user,products) {
  const [row,items] = await Promise.all([db.one(`SELECT a.avatar,a.deck,s.sku
    FROM users u LEFT JOIN hokx_appearance a ON a.user_id=u.id LEFT JOIN hokm_avatar_selection s ON s.user_id=u.id WHERE u.id=?`,user.id),
    products ?? catalog(db)]);
  const selected = (type,sku) => items.find(i=>i.type===type && i.sku===sku) ??
    items.find(i=>i.type===type && i.free && i.active);
  const table = selected('table',user.theme);
  const deck = selected('deck',row?.deck ?? defaultLook.deck);
  const face = selected('avatar',row?.sku ?? 'avatar-'+safeAvatar(row?.avatar));
  return {theme:table?.sku ?? defaultLook.theme, tableStyle:table?.variant ?? defaultLook.theme, tableArt:table?.art ?? null,
    deck:deck?.sku ?? defaultLook.deck, deckStyle:deck?.variant ?? defaultLook.deck, deckArt:deck?.art ?? null,
    avatar:face?.id ?? defaultLook.avatar, avatarSku:face?.sku ?? 'avatar-0', avatarArt:face?.art ?? null };
}

export async function ownsLook(db,userId,sku) {
  return Boolean(await db.scalar(`SELECT 1 FROM hokx_skin_receipts r JOIN hokx_skin_orders o ON o.id=r.order_id
    WHERE o.user_id=? AND o.sku=? AND r.refunded_at IS NULL LIMIT 1`,userId,sku));
}

export async function storeLooks(db,user,options,now) {
  const [owned,products] = await Promise.all([db.all(`SELECT DISTINCT o.sku FROM hokx_skin_receipts r JOIN hokx_skin_orders o ON o.id=r.order_id
    WHERE o.user_id=? AND r.refunded_at IS NULL`,user.id),catalog(db)]);
  const unlocked = new Set(owned.map(row => row.sku));
  const appearance = await readAppearance(db,user,products);
  const items = products.filter(item=>item.active || unlocked.has(item.sku)).map(item => ({
    ...item, owned:item.free || unlocked.has(item.sku),
    selected:item.sku === ({table:appearance.theme,deck:appearance.deck,avatar:appearance.avatarSku})[item.type],
    ...saleInfo(item,options,now),
  }));
  return {items,appearance,avatars:items.filter(i=>i.type==='avatar')};
}

export async function chooseLook(db,userId,selection) {
  const {type} = selection;
  const sku = type==='avatar' && Number.isInteger(selection.sku) ? 'avatar-'+selection.sku : selection.sku;
  const item = await catalogItem(db,sku);
  if (!item || item.type!==type) throw new GameError('این ظاهر در فروشگاه وجود ندارد.');
  const canUse = `(? = 1 OR EXISTS (SELECT 1 FROM hokx_skin_receipts r JOIN hokx_skin_orders o ON o.id=r.order_id
    WHERE o.user_id=? AND o.sku=? AND r.refunded_at IS NULL))`;
  const access = [Number(item.free && item.active),userId,sku];
  const changed = type === 'table'
    ? await db.run(`UPDATE users SET theme=? WHERE id=? AND ${canUse}`,sku,userId,...access)
    : type === 'avatar'
      ? await db.run(`INSERT INTO hokm_avatar_selection(user_id,sku) SELECT ?,? WHERE ${canUse}
        ON CONFLICT(user_id) DO UPDATE SET sku=excluded.sku`,userId,sku,...access)
      : await db.run(`INSERT INTO hokx_appearance(user_id,deck) SELECT ?,? WHERE ${canUse}
        ON CONFLICT(user_id) DO UPDATE SET deck=excluded.deck`,userId,sku,...access);
  if (!changed) throw new GameError('برای انتخاب این ظاهر، ابتدا آن را بخر.');
}
