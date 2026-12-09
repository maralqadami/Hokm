import { amountLabel, requestNames, requestStatuses, tokenName } from '../mini/requests.js?v=6';
import { catalogTypes, decks, tables } from '../mini/looks.js?v=6';
import { portrait, sigil, text } from '../mini/views.js?v=6';
import { suits, suitNames } from '../mini/cards.js?v=4';

const ui = Object.fromEntries(['auth','login-form','auth-status','console','admin-nav','view-title','sync-label',
  'toolbar','workspace','admin-dialog','dialog-title','dialog-body','notification'].map(id=>[id,document.getElementById(id)]));
const views = {
  dashboard:['نمای کلی','hall'],players:['بازیکنان','profile'],games:['میزهای زنده','table'],
  inbox:['تیکت‌ها و درخواست‌ها','ticket'],finances:['ورودی و خروجی','rank'],
  catalog:['فروشگاه و آفرها','store'],networks:['شبکه‌های برداشت','network'],
};
const defaults = {inbox:{kind:'ticket'},finances:{days:30},catalog:{type:'table'}};
const state = {view:'dashboard',query:{},data:null,game:null,active:false,busy:false,timestamp:0,version:0};
const mode = {ranked:'رقابتی',practice:'تمرینی',private:'دوستانه'};
const gameStatus = {active:'در حال بازی',waiting:'در انتظار بازیکن',ended:'تمام‌شده',cancelled:'لغوشده'};
const phase = {cut:'بُر زدن',choose:'انتخاب حکم',play:'بازی',bam:'تصمیم بام',ended:'پایان'};
const requested = {ticket:'تیکت‌ها',topup:'شارژ '+tokenName,withdrawal:'برداشت '+tokenName};
const activityName = {join:'ورود',leave:'خروج',timeout:'آفلاین‌شدن'};
const eventName = {opening:'شروع دور',deal:'پخش ورق',cut:'بُر زدن',trump:'انتخاب حکم',card:'بازی کارت',trick:'پایان دست',round:'پایان دور',ended:'پایان بازی'};
const esc = text;
const fa = amountLabel;
const button = (label,action,attrs='',style='') =>
  '<button class="button '+style+'" type="button" data-action="'+action+'" '+attrs+'>'+label+'</button>';
const chip = (value,style='') => '<span class="status-chip '+esc(style)+'">'+esc(value)+'</span>';
const empty = label => '<p class="console-empty">'+esc(label)+'</p>';
const attrId = id => 'data-id="'+esc(id)+'"';
const dirText = value => '<bdi>'+esc(value)+'</bdi>';
const rawAmount = value => String(value).replace(/[0-9]/g,d=>'۰۱۲۳۴۵۶۷۸۹'[d]);

function options(entries,selected) {
  return entries.map(([value,label])=>'<option value="'+esc(value)+'"'+(String(value)===String(selected) ? ' selected' : '')+
    '>'+esc(label)+'</option>').join('');
}

async function api(action,payload={}) {
  const res = await fetch('/api/admin',action ? {
    method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',
    body:JSON.stringify({action,...payload}),signal:AbortSignal.timeout(15000),
  } : {cache:'no-store',signal:AbortSignal.timeout(10000)});
  const data = await res.json().catch(()=>({}));
  if (!res.ok) {
    const error = new Error(data.error ?? 'ارتباط با پنل کامل نشد.');
    error.status = res.status;
    throw error;
  }
  return data;
}

function notice(message) {
  const node = ui['admin-dialog'].open ? ui['dialog-body'].querySelector('.dialog-message') : null;
  if (node) { node.textContent = message; return; }
  ui.notification.textContent = message;
  ui.notification.hidden = false;
  clearTimeout(notice.timer);
  notice.timer = setTimeout(()=>{ui.notification.hidden=true;},4500);
}

function dialog(title,content) {
  ui['dialog-title'].textContent = title;
  ui['dialog-body'].innerHTML = content+'<p class="bad dialog-message" role="status"></p>';
  if (!ui['admin-dialog'].open) ui['admin-dialog'].showModal();
}

function signIn() {
  state.active = false;
  state.version++;
  state.game = null;
  ui['admin-dialog'].close();
  ui.console.hidden = true;
  ui.auth.hidden = false;
  ui['login-form'].hidden = false;
  ui.workspace.replaceChildren();
  ui['login-form'].reset();
}

function signedIn() {
  state.active = true;
  ui.auth.hidden = true;
  ui.console.hidden = false;
  return selectView('dashboard');
}

function selectView(view) {
  if (!Object.hasOwn(views,view)) return;
  state.view = view;
  state.query = {...defaults[view]};
  state.data = null;
  ui['view-title'].textContent = views[view][0];
  ui['admin-nav'].innerHTML = Object.entries(views).map(([id,[label,icon]])=>
    button(sigil(icon)+label,'view','data-view="'+id+'" '+(view===id ? 'aria-current="page"' : ''))).join('');
  ui['admin-dialog'].close();
  setToolbar();
  ui.workspace.innerHTML = empty('در حال دریافت داده‌ها…');
  return load();
}

function chart(values,keys,description) {
  if (!values.length) return empty('داده‌ای برای این بازه ثبت نشده است.');
  const peak = Math.max(1,...values.flatMap(value=>keys.map(key=>Number(value[key])||0)));
  const points = key => values.map((value,i)=>{
    const x = 25+i*570/Math.max(1,values.length-1);
    const y = 175-(Number(value[key])||0)/peak*151;
    return x.toFixed(2)+','+y.toFixed(2);
  }).join(' ');
  const last = values.at(-1);
  return `<svg class="chart" viewBox="0 0 620 205" role="img" aria-label="${esc(description)}">
    <path d="M25 25H595M25 75H595M25 125H595M25 175H595" class="chart-grid"/>
    ${keys.map((key,i)=>'<polyline class="chart-'+(i===0 ? 'in' : 'out')+' chart-trace" points="'+points(key)+'"/>').join('')}
  </svg><div class="chart-labels" dir="ltr"><span>${esc(values[0].label)}</span><span>${esc(last.label)}</span></div>`;
}

const stat = (label,value,icon) => `<article class="console-kpi"><div><small>${esc(label)}</small><strong>${fa(value)}</strong></div>${sigil(icon)}</article>`;
const panel = (label,html,style='') => `<section class="console-panel ${style}"><h2>${esc(label)}</h2>${html}</section>`;
const table = (labels,rows) => rows.length ? '<div class="console-table"><table><thead><tr>'+
  labels.map(label=>'<th scope="col">'+esc(label)+'</th>').join('')+'</tr></thead><tbody>'+
  rows.map(row=>'<tr>'+row.map(value=>'<td>'+value+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'
  : empty('موردی پیدا نشد.');
const pager = data => data.hasMore || data.page>1 ? `<div class="console-footer">
  ${data.page>1 ? button('صفحهٔ قبل','page','data-page="'+(data.page-1)+'"') : ''}
  ${data.hasMore ? button('صفحهٔ بعد','page','data-page="'+(data.page+1)+'"') : ''}
  <span class="muted">صفحهٔ ${fa(data.page)}</span></div>` : '';
const online = yes => chip(yes ? 'آنلاین' : 'آفلاین',yes ? '' : 'offline');

function overview(data) {
  const c = data.counts;
  const activity = data.activity.map(row=>({label:row.day,in:row.rounds}));
  const events = data.events.map(row=>`<div class="log-row"><span>${chip(activityName[row.event],row.event==='join' ? '' : 'offline')}
    ${esc(row.player)}</span><small>${esc(row.date)}</small>${button('بازیکن','player',attrId(row.user_id))}</div>`);
  const leaders = table(['بازیکن','برد','نرخ برد'],data.winning.map(row=>[
    button(esc(row.name),'player',attrId(row.id)),fa(row.wins),fa(Math.round(row.wins/row.games*100))+'٪',
  ]));
  return `<div class="console-cards">${stat('همهٔ بازیکنان',c.total,'profile')}${stat('آنلاین',c.online,'club')}
    ${stat('آفلاین',c.offline,'loss')}${stat('میز فعال',c.games,'table')}${stat('در انتظار میز',c.queued,'hall')}
    ${stat('درخواست باز',c.requests,'ticket')}</div>
    <div class="console-grid">${panel('فعالیت بازی در ۱۴ روز',chart(activity,['in'],'نمودار تعداد نتایج ثبت‌شده'),'span-all')}
      ${panel('برترین‌های بازی رقابتی',leaders)}
      ${panel('آخرین ورود و خروج بازیکنان','<div class="log-list">'+(events.join('') || empty('ورود یا خروجی در ۲۴ ساعت اخیر ثبت نشده.'))+'</div>')}</div>`;
}

function playerList(data) {
  return table(['بازیکن','وضعیت','برد / باخت','نرخ برد','آخرین فعالیت'],data.players.map(row=>[
    button(esc(row.name),'player',attrId(row.id))+' <small>'+fa(row.id)+'</small>',online(row.online),
    fa(row.wins)+' / '+fa(row.losses),row.rate===null ? '—' : fa(row.rate)+'٪',esc(row.seen),
  ]))+pager(data);
}

function playerCard(data) {
  const p = data.player;
  const games = data.results.map(row=>[esc(row.mode),chip(row.win ? 'برد' : 'باخت',row.win ? '' : 'offline'),esc(row.date),
    button('جزئیات میز','game',attrId(row.gameId))]);
  const sessions = data.sessions.map(row=>[esc(row.joined),esc(row.left ?? 'در جریان'),row.inferred ? 'مهلت حضور تمام شد' : '—']);
  return `<div class="console-stack">
    <p>${online(p.online)} ${fa(p.id)} ${p.username ? ' · '+dirText('@'+p.username) : ''}</p>
    <p class="muted">عضویت ${esc(p.joined)} · آخرین فعالیت ${esc(p.seen)}</p>
    <div class="console-cards">${stat('برد',p.wins,'crown')}${stat('باخت',p.losses,'loss')}${p.rate!==null ? stat('نرخ برد ٪',p.rate,'rank') : ''}</div>
    ${panel('روند نتیجه‌های اخیر',chart([...data.results].reverse().map((row,i)=>({label:fa(i+1),in:Number(row.win)})),['in'],'روند برد در بازی‌های اخیر'))}
    ${panel('سوابق میزها',table(['نوع میز','نتیجه','تاریخ','میز'],games))}
    ${panel('ورود و خروج',table(['ورود','خروج','نوع خروج'],sessions))}
    ${panel('درخواست‌های بازیکن',table(['نوع','وضعیت','تعداد'],data.requests.map(row=>[
      esc(requested[row.kind]),esc(requestStatuses[row.status]),fa(row.n),
    ])))}</div>`;
}

const shortCard = id => {
  const number = id%13;
  const rank = ['۲','۳','۴','۵','۶','۷','۸','۹','۱۰','J','Q','K','A'][number];
  const suit = Math.floor(id/13);
  return '<bdi class="observer-card '+(suit%2 ? 'red' : '')+'">'+rank+suits[suit]+'</bdi>';
};

function gameList(data) {
  return `<div class="console-grid">${data.games.map(game=>`<article class="console-item">
    <div class="item-head"><h2>میز ${esc(mode[game.mode])} · ${fa(game.id)}</h2>${chip(gameStatus[game.status])}</div>
    <p>${game.players.map(person=>esc(person.name)).join(' · ') || 'صندلی‌ها هنوز خالی‌اند.'}</p>
    <p class="muted">${phase[game.phase] ?? '—'} · امتیاز ${game.score.map(fa).join(' — ')}</p>
    ${button('نمای میز','game',attrId(game.id),'primary')}</article>`).join('') || empty('میزی در این وضعیت نیست.')}</div>`
    +pager(data);
}

function board(game) {
  if (!game) return empty('میز پیدا نشد.');
  const positions = ['south','east','north','west'];
  return `<div class="console-stack"><p>${chip(gameStatus[game.status])} ${esc(mode[game.mode])} · ${esc(game.created)}</p>
    <div class="observer-board" aria-label="نمای عمومی میز و کارت‌های بازی‌شده">
      ${positions.map((side,seat)=>`<div class="observer-seat ${side}${game.turn===seat && game.status==='active' ? ' turn' : ''}">
        ${esc(game.players.find(p=>p.seat===seat)?.name ?? 'خالی')}${game.ruler===seat ? ' · حاکم' : ''}</div>`).join('')}
      <div class="observer-cards"><strong>${game.score.map(fa).join(' — ')}</strong>
        <small>${game.round ? 'دور '+fa(game.round)+' · ' : ''}${esc(phase[game.phase] ?? 'در انتظار')}</small>
        <small>${Number.isInteger(game.trump) ? 'حکم '+esc(suitNames[game.trump]) : ''}</small>
        <div>${game.trick.map(([,id])=>shortCard(id)).join('')}</div>
        <small>دست‌ها ${game.tricks.map(fa).join(' — ')}</small></div>
    </div>
    ${panel('رویدادهای آخر میز','<div class="log-list">'+
      ([...game.events].reverse().map(e=>`<div class="log-row"><span>${esc(eventName[e.type] ?? e.type)}</span>
        <small>${e.round ? 'دور '+fa(e.round) : ''} ${Number.isInteger(e.seat) ? esc(game.players.find(p=>p.seat===e.seat)?.name) : ''}</small>
        ${Number.isInteger(e.card) ? shortCard(e.card) : ''}</div>`).join('') || empty('رویدادی ثبت نشده.'))+'</div>')}</div>`;
}

function inbox(data) {
  const cards = data.items.map(item => {
    const active = ['pending','review'].includes(item.status);
    const order = item.kind!=='ticket';
    const details = order ? '<p>'+fa(item.manx)+' '+tokenName+(item.kind==='topup' ? ' · '+fa(item.toman)+' تومان' :
      ' · '+dirText(item.network)+'</p><p class="address-code">'+dirText(item.address))+'</p>' :
      '<p class="request-message">'+esc(item.message)+'</p>';
    return `<article class="console-item">
      <div class="item-head"><h2>${esc(item.subject ?? requested[item.kind])}</h2>${chip(requestStatuses[item.status],item.status)}</div>
      <small>${dirText(item.reference)} · ${esc(item.player)} · ${esc(item.date)}</small>
      ${details}${item.replies.map(reply=>`<div class="support-reply"><p class="request-message">${esc(reply.text)}</p><small>${esc(reply.date)}</small></div>`).join('')}
      <div class="actions">${button('نوشتن پاسخ','reply',attrId(item.id))}
        ${active && order ? button('ثبت پرداخت انجام‌شده','payment',attrId(item.id),'primary') : ''}
        ${active ? button('بستن درخواست','close-request',attrId(item.id)) : ''}</div></article>`;
  });
  return '<div class="console-stack">'+(cards.join('') || empty('درخواستی در این بخش نیست.'))+'</div>'+
    (data.cursor ? button('درخواست‌های قدیمی‌تر','next-inbox','data-cursor="'+data.cursor+'"') : '');
}

function money(data) {
  const chartArea = data.series.map(line=>panel(line.currency==='XTR' ? 'Stars تأییدشده' : line.currency,
    `<p>ورودی <strong class="gold">${rawAmount(line.in)}</strong> · خروجی <strong class="bad">${rawAmount(line.out)}</strong></p>`+
    chart(line.values,['in','out'],'ورودی و خروجی '+line.currency)));
  const entries = data.entries.map(row=>[dirText(row.reference),row.direction==='in' ? 'ورودی' : 'خروجی',
    rawAmount(row.amount)+' '+esc(row.currency),esc(row.date),row.transaction_id ? dirText(row.transaction_id) : '—']);
  return '<div class="console-grid">'+(chartArea.join('') || empty('در این بازه پرداخت تأییدشده‌ای ثبت نشده است.'))+
    panel('آخرین ثبت‌های دستی',table(['کد پیگیری','جهت','مبلغ','تاریخ','شناسهٔ تراکنش'],entries),'span-all')+'</div>';
}

function products(data) {
  const items = data.items.filter(item=>item.type===state.query.type);
  return (data.starsReady ? '' : '<p class="console-empty">نمایش قیمت‌ها آماده است. دریافت Stars پس از تنظیم پشتیبانی فروش فعال می‌شود.</p>')+
    table(['محصول','قیمت Stars','آفر','نمایش','عملیات'],items.map(item=>[
    '<div class="product-line">'+(item.type==='avatar' ? portrait(item.id,'',item.art) :
      '<img src="'+esc(item.art ?? (item.type==='table' ? '/mini/walnut-board.webp' : '/mini/mohr.webp'))+'" alt="">')+esc(item.name)+'</div>',
    item.basePrice ? fa(item.basePrice) : 'رایگان',item.offerPrice ? fa(item.offerPrice)+' ★' : '—',
    chip(item.active ? 'نمایش داده می‌شود' : 'پنهان',item.active ? '' : 'offline'),
    '<div class="actions">'+button('ویرایش','edit-item','data-sku="'+esc(item.sku)+'"')+
      button(item.active ? 'پنهان‌کردن' : 'نمایش','toggle-item','data-sku="'+esc(item.sku)+'" data-show="'+!item.active+'"')+'</div>',
  ]));
}

function rails(data) {
  return table(['شبکه','کد','راهنمای آدرس','نمایش','عملیات'],data.networks.map(item=>[
    esc(item.label),dirText(item.code),esc(item.hint || '—'),chip(item.active ? 'فعال' : 'پنهان',item.active ? '' : 'offline'),
    button('ویرایش','edit-rail','data-code="'+esc(item.code)+'"'),
  ]));
}

const renderers = {dashboard:overview,players:playerList,games:gameList,inbox,finances:money,catalog:products,networks:rails};

function setToolbar() {
  const q = state.query;
  const select = (name,label,values,selected) => '<label>'+label+'<select name="'+name+'">'+
    options(values,selected)+'</select></label>';
  const filter = fields => '<form data-form="filters">'+fields+'<button type="submit" class="button">نمایش</button></form>';
  let html = '';
  if (state.view==='players') html = filter(
    '<label>جست‌وجوی بازیکن<input name="search" maxlength="70" value="'+esc(q.search)+'" placeholder="نام یا شناسه"></label>'+
    select('status','وضعیت',[['','همه'],['online','آنلاین'],['offline','آفلاین']],q.status ?? '')+
    select('sort','ترتیب',[['seen','آخرین فعالیت'],['wins','بیشترین برد']],q.sort ?? 'seen'));
  if (state.view==='games') html = '<div class="actions">'+
    button('میزهای فعال','game-filter','data-finished="false"',q.finished ? '' : 'primary')+
    button('میزهای گذشته','game-filter','data-finished="true"',q.finished ? 'primary' : '')+'</div>'+
    '<small>نمای میزهای فعال هر چند ثانیه به‌روز می‌شود.</small>';
  if (state.view==='inbox') html = filter(select('kind','نوع',[...Object.entries(requested),['','همهٔ درخواست‌ها']],q.kind ?? '')+
    select('closed','وضعیت',[['false','در جریان'],['true','انجام‌شده و بسته']],Boolean(q.closed)));
  if (state.view==='finances') html = filter(select('days','بازه',[[7,'۷ روز'],[30,'۳۰ روز'],[90,'۹۰ روز']],q.days));
  if (state.view==='catalog') html = '<div class="actions">'+Object.entries(catalogTypes).map(([id,label])=>
    button(label,'product-filter','data-type="'+id+'"',id===q.type ? 'primary' : '')).join('')+'</div>'+
    button('+ افزودن محصول','add-item','','primary');
  if (state.view==='networks') html = button('+ افزودن شبکه','add-rail','','primary');
  ui.toolbar.innerHTML = html;
}

async function load(automatic=false) {
  if (!state.active || (automatic && (state.busy || state.loading))) return;
  const key = ++state.version;
  const action = state.view;
  const q = {...state.query};
  const viewGame = state.game;
  state.loading=true;
  state.timestamp=Date.now();
  if (!automatic) ui.workspace.setAttribute('aria-busy','true');
  try {
    const result = await api(action,q);
    if (key!==state.version || !state.active) return;
    state.data = result;
    ui.workspace.innerHTML = renderers[action](result);
    ui['sync-label'].textContent = 'به‌روز · '+new Intl.DateTimeFormat('fa-IR',{
      hour:'2-digit',minute:'2-digit',second:'2-digit',timeZone:'Asia/Tehran',hourCycle:'h23',
    }).format(new Date());
    if (viewGame && state.game===viewGame && ui['admin-dialog'].open) {
      const current = result.games?.find(game=>game.id===viewGame) ?? (await api('games',{id:viewGame})).games[0];
      if (state.game===viewGame && ui['admin-dialog'].open) ui['dialog-body'].innerHTML = board(current);
    }
  } catch (error) {
    if (key!==state.version) return;
    if (error.status===401) {
      signIn();
      ui['auth-status'].textContent = 'مهلت ورود تمام شد.';
    } else {
      ui['sync-label'].textContent = 'اتصال نیاز به تازه‌سازی دارد';
      if (!automatic) ui.workspace.innerHTML = empty(error.message);
    }
  } finally {
    if (key===state.version) {
      state.loading=false;
      ui.workspace.setAttribute('aria-busy','false');
    }
  }
}

async function showPlayer(id) {
  dialog('جزئیات بازیکن',empty('در حال دریافت…'));
  const data = await api('player',{id});
  if (ui['admin-dialog'].open) dialog(data.player.name,playerCard(data));
}

async function showGame(id) {
  const gameId = Number(id);
  state.game=gameId;
  dialog('نمای میز '+fa(gameId),empty('در حال دریافت…'));
  const data = await api('games',{id:gameId});
  if (state.game===gameId && ui['admin-dialog'].open) dialog('نمای میز '+fa(gameId),board(data.games[0]));
}

function formHTML(name,body,label,attrs='') {
  return `<form data-form="${name}" ${attrs}>${body}<button class="button primary" type="submit">${label}</button></form>`;
}

function replyBox(item,payment) {
  if (!item) return;
  const moneyFields = payment ? `<div class="minor-grid">
      <label>مبلغ واقعی<input name="amount" inputmode="decimal" dir="ltr" value="${item.kind==='topup' ? item.toman : ''}" required></label>
      <label>واحد پرداخت<input name="currency" dir="${item.kind==='topup' ? 'rtl' : 'ltr'}" maxlength="16"
        ${item.kind==='topup' ? 'value="تومان" readonly' : 'placeholder="مثلاً USDT" required'}></label></div>
      <label>شناسهٔ تراکنش <input name="transaction" dir="ltr" maxlength="100"></label>` : '';
  const form = formHTML(payment ? 'record-payment' : 'reply',`<p class="muted">${esc(item.player)} · ${dirText(item.reference)}</p>
    ${moneyFields}<label>پیام برای بازیکن<textarea name="message" rows="4" minlength="3" maxlength="1500" required></textarea></label>`,
    payment ? 'ثبت و ارسال پیام' : 'ارسال پاسخ در مینی‌اپ',attrId(item.id));
  dialog(payment ? 'ثبت پرداخت انجام‌شده' : 'پاسخ به بازیکن',form);
}

const skinOptions = (type,variant) => options((type==='table' ? tables : type==='deck' ? decks : [{sku:'portrait',name:'چهره'}])
  .map(item=>[item.sku,item.name]),variant);
const toTehranField = value => value ? new Date(value*1000+12600000).toISOString().slice(0,16) : '';

function productEditor(item) {
  const type = item?.type ?? state.query.type;
  dialog(item ? 'ویرایش محصول' : 'افزودن محصول',formHTML('save-item',`
    <div class="minor-grid">
      <label>نوع محصول<select name="type" ${item ? 'disabled' : ''}>${options(Object.entries(catalogTypes),type)}</select></label>
      <label>قالب پایه<select name="variant">${skinOptions(type,item?.variant)}</select></label>
    </div>
    <label>نام محصول<input name="name" maxlength="60" required value="${esc(item?.name)}"></label>
    <label>توضیح کوتاه<input name="detail" maxlength="160" value="${esc(item?.detail)}"></label>
    <div class="minor-grid">
      <label>قیمت Stars <input name="price" type="number" min="0" max="100000" required value="${item?.basePrice ?? 0}"></label>
      <label>قیمت آفر <input name="offerPrice" type="number" min="1" max="100000" value="${item?.offerPrice ?? ''}"></label>
    </div>
    <label>پایان آفر به وقت تهران<input name="offerUntil" type="datetime-local" value="${toTehranField(item?.offerUntil)}"></label>
    <label>تصویر محصول<input name="image" type="file" accept="image/png,image/jpeg,image/webp"></label>
    ${item?.art && (item.type!=='avatar' || /^avatar-[0-9]+$/.test(item.sku)) ?
      '<label class="checkline"><input type="checkbox" name="clearImage"> برگرداندن تصویر اصلی</label>' : ''}
    <label class="checkline"><input type="checkbox" name="active" ${item?.active===false ? '' : 'checked'}> نمایش در فروشگاه</label>
    <p class="muted">قیمت صفر برای محصول رایگان است.</p>`,'ذخیرهٔ محصول','data-sku="'+esc(item?.sku)+'"'));
}

function railEditor(item) {
  dialog(item ? 'ویرایش شبکه' : 'افزودن شبکه',formHTML('save-network',`
    <label>کد شبکه<input name="code" dir="ltr" maxlength="24" placeholder="مثلاً BEP20" required
      value="${esc(item?.code)}" ${item ? 'readonly' : ''}></label>
    <label>نام نمایشی<input name="label" maxlength="60" required value="${esc(item?.label)}"></label>
    <label>راهنمای آدرس<input name="hint" maxlength="110" value="${esc(item?.hint)}"></label>
    <label class="checkline"><input name="active" type="checkbox" ${item && !item.active ? '' : 'checked'}> نمایش در فرم برداشت</label>`,
    'ذخیرهٔ شبکه'));
}

async function photo(file) {
  if (!file?.size) return null;
  if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size>8*1024*1024) {
    throw new Error('عکس PNG، JPEG یا WebP تا ۸ مگابایت انتخاب کن.');
  }
  const image = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  const ratio = Math.min(1,768/Math.max(image.width,image.height));
  canvas.width = Math.max(1,Math.round(image.width*ratio));
  canvas.height = Math.max(1,Math.round(image.height*ratio));
  canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
  image.close();
  const result = canvas.toDataURL('image/webp',.82);
  if (result.length>430000) throw new Error('اندازهٔ تصویر را کوچک‌تر کن.');
  return result;
}

function arabicNumeric(value) {
  return value.replace(/[۰-۹٠-٩]/g,d=>String(Math.max('۰۱۲۳۴۵۶۷۸۹'.indexOf(d),'٠١٢٣٤٥٦٧٨٩'.indexOf(d))))
    .replace('٫','.').replace(/[٬,]/g,'');
}

async function formSubmit(form) {
  if (state.busy) return;
  const name = form.dataset.form;
  const data = Object.fromEntries(new FormData(form));
  const context = form.querySelector('button[type="submit"]');
  context.disabled = true;
  state.busy = true;
  try {
    if (name==='login') {
      await api('login',{key:data.key});
      form.reset();
      await signedIn();
      return;
    }
    if (name==='filters') {
      state.query = {...data,page:1,closed:data.closed==='true',days:Number(data.days)||undefined};
      return await load();
    }
    if (name==='save-item') {
      await api(name,{...data,sku:form.dataset.sku,price:Number(data.price),offerPrice:data.offerPrice ? Number(data.offerPrice) : null,
        offerUntil:data.offerUntil ? Math.floor(Date.parse(data.offerUntil+'+03:30')/1000) : null,
        image:await photo(data.image),active:data.active==='on',clearImage:data.clearImage==='on'});
      if (data.type) state.query.type=data.type;
      setToolbar();
    } else {
      await api(name,{...data,id:form.dataset.id,active:data.active==='on',
        ...(name==='record-payment' ? {amount:arabicNumeric(data.amount)} : {})});
    }
    ui['admin-dialog'].close();
    if (state.view==='inbox') delete state.query.before;
    await load();
    notice(name==='reply' || name==='record-payment' ? 'پیام برای بازیکن ثبت شد.' : 'تغییر ذخیره شد.');
  } catch (error) {
    if (name==='login') ui['auth-status'].textContent=error.message;
    else if (error.status===401) signIn();
    else notice(error.message);
  } finally {
    context.disabled = false;
    state.busy = false;
  }
}

async function dispatch(control) {
  const {action,view,id,sku,code,type,finished,cursor,page:current} = control.dataset;
  const request = () => state.data?.items?.find(item=>item.id===Number(id));
  switch (action) {
    case 'view': return selectView(view);
    case 'refresh': return load();
    case 'close': return ui['admin-dialog'].close();
    case 'logout': await api('logout'); return signIn();
    case 'player': return showPlayer(id);
    case 'game': return showGame(id);
    case 'game-filter': state.query={finished:finished==='true'}; setToolbar(); return load();
    case 'product-filter':
      state.query={type}; setToolbar();
      if (state.data) ui.workspace.innerHTML=products(state.data); else return load();
      return;
    case 'page': state.query.page=Number(current); return load();
    case 'next-inbox': state.query.before=Number(cursor); return load();
    case 'reply': return replyBox(request(),false);
    case 'payment': return replyBox(request(),true);
    case 'close-request': await api('review',{id,status:'closed'}); return load();
    case 'add-item': return productEditor();
    case 'edit-item': return productEditor(state.data.items.find(item=>item.sku===sku));
    case 'toggle-item': await api(action,{sku,active:control.dataset.show==='true'}); return load();
    case 'add-rail': return railEditor();
    case 'edit-rail': return railEditor(state.data.networks.find(item=>item.code===code));
    default: return;
  }
}

document.addEventListener('click',event=>{
  const control = event.target.closest('button[data-action]');
  if (control && !control.disabled) void dispatch(control).catch(error=>error.status===401 ? signIn() : notice(error.message));
});
document.addEventListener('submit',event=>{
  if (!event.target.dataset.form) return;
  event.preventDefault();
  void formSubmit(event.target);
});
document.addEventListener('change',event=>{
  if (event.target.matches('[data-form="save-item"] select[name="type"]')) {
    event.target.form.elements.variant.innerHTML=skinOptions(event.target.value);
  }
});
ui['admin-dialog'].addEventListener('close',()=>{ state.game=null; });
setInterval(()=>{
  if (document.hidden || !state.active) return;
  const interval = state.view==='games' || state.game ? 2400 : ['dashboard','players'].includes(state.view) ? 7500 : Infinity;
  if (Date.now()-state.timestamp>=interval) void load(true);
},1200);
try {
  const session = await api();
  if (session.authenticated) await signedIn();
  else { signIn(); ui['auth-status'].textContent=''; }
} catch (error) { ui['auth-status'].textContent = error.message; }
