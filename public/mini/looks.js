export const avatars = ['آرش','آوا','بهمن','رها','نوید','سایه'];
export const tables = [
  { sku:'classic', name:'گردوی کهنه', detail:'چوب تیره با قاب برنجی', free:true },
  { sku:'emerald', name:'کهربا', detail:'گردوی روشن در نور فانوس', free:true },
  { sku:'royal', name:'چوب سرخ', detail:'جلای شرابی با قاب مسی', free:true },
  { sku:'obsidian', name:'آبنوس', detail:'چوب سیاه با لبهٔ نقره‌ای', free:false },
  { sku:'forge', name:'کوره', detail:'چوب سوخته با خط کهربایی', free:false },
];
export const decks = [
  { sku:'ivory', name:'عاجی', detail:'خال درشت روی زمینهٔ روشن', free:true },
  { sku:'etched', name:'حکاکی', detail:'خال حک‌شده با قاب باریک', free:true },
  { sku:'parchment', name:'کاغذ کهنه', detail:'ورق کرم با خط زغالی', free:true },
  { sku:'ash-deck', name:'خاکستر', detail:'ورق تیره با خال نقره‌ای', free:false },
  { sku:'ember-deck', name:'اخگر', detail:'قاب مسی و خال عنابی', free:false },
];
export const allLooks = [...tables.map(item => ({...item,type:'table'})),...decks.map(item => ({...item,type:'deck'}))];
export const defaultLook = { theme:'classic', deck:'ivory', avatar:0 };

export const safeAvatar = value => Number.isInteger(value) && value >= 0 && value < avatars.length ? value : defaultLook.avatar;
export const safeTheme = value => tables.some(item => item.sku === value) ? value : defaultLook.theme;
export const safeDeck = value => decks.some(item => item.sku === value) ? value : defaultLook.deck;
