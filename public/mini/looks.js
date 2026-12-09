export const avatars = ['آرش','آوا','بهمن','رها','نوید','سایه','شب‌رو','داروغه','ارغوان','زاگرس',
  'مهتاب','سردار','کلاغ‌پوش','نقاب‌دار','فالگیر'];

const tableRows = [
  ['classic','گردوی کهنه','چوب تیره با قاب برنجی',0],
  ['emerald','کهربا','چوب روشن در نور فانوس',0],
  ['royal','چوب سرخ','جلای شرابی با قاب مسی',0],
  ['obsidian','آبنوس','چوب سیاه با لبهٔ نقره‌ای',35],
  ['forge','کوره','چوب سوخته با خط کهربایی',45],
  ['bloodwood','سرخ‌چوب','رگه‌های سرخ و قاب مسی کهنه',55],
  ['iron-vault','گاوصندوق','فلز دودی با لبهٔ سرد',60],
  ['cinder','خاکسترِ سرد','زغال مات با رگه‌های خاکی',70],
  ['fossil','سنگِ عهد','سطح معدنی و خاکستر روشن',75],
  ['moonstone','سنگ ماه','تختهٔ نیمه‌شب با حاشیهٔ نقره‌ای',90],
];
const deckRows = [
  ['ivory','عاجی','خال درشت روی زمینهٔ روشن',0],
  ['etched','حکاکی','خال حک‌شده با قاب باریک',0],
  ['parchment','کاغذ کهنه','ورق کرم با خط زغالی',0],
  ['ash-deck','خاکستر','ورق تیره با خال نقره‌ای',30],
  ['ember-deck','اخگر','قاب مسی و خال عنابی',40],
  ['garnet','یاقوتِ تیره','جوهر شرابی روی ورق سرخ',45],
  ['mourning','شَب‌نامه','ورق زغالی و مرکب طلایی',55],
  ['bone','استخوان','بافت گچی با جوهر قهوه‌ای سوخته',55],
  ['smoke','دودآینه','نقرهٔ مات با خال آبی تیره',65],
  ['rust','زنگار','کاغذ مسی با لبه‌های خورده',75],
];

const products = (rows,type) => rows.map(([sku,name,detail,basePrice]) =>
  ({ sku,type,name,detail,variant:sku,basePrice,free:basePrice===0,active:true }));
export const tables = products(tableRows,'table');
export const decks = products(deckRows,'deck');
export const avatarLooks = avatars.map((name,id) => {
  const basePrice = id < 10 ? 0 : [50,65,75,90,100][id-10];
  return { sku:'avatar-'+id,type:'avatar',id,name,detail:'چهرهٔ بازیکن',
    variant:'portrait',basePrice,free:basePrice===0,active:true };
});
export const allLooks = [...tables,...decks,...avatarLooks];
export const defaultLook = { theme:'classic', deck:'ivory', avatar:0 };
export const catalogTypes = { table:'میز',deck:'کارت',avatar:'آواتار' };
export const lookSku = /^[a-z][a-z0-9-]{1,39}$/;
export const builtInLook = sku => allLooks.find(item => item.sku===sku);

export function safeAvatar(value) {
  if (Number.isInteger(value) && value>=0 && value<avatars.length) return value;
  return typeof value==='string' && value.startsWith('avatar-') && lookSku.test(value) ? value : defaultLook.avatar;
}

export const safeTheme = value => tables.some(item => item.sku===value) ? value : defaultLook.theme;
export const safeDeck = value => decks.some(item => item.sku===value) ? value : defaultLook.deck;
export const lookArt = (sku,revision = '') => '/api/look-art?sku='+sku+(revision ? '&v='+revision : '');
