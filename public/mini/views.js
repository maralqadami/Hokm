import { card, suitNames, suits } from './cards.js';

const escapeMap = { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' };
export const text = value => String(value ?? '').replace(/[&<>"']/g,char => escapeMap[char]);
export const fa = value => String(value).replace(/[0-9]/g,digit => '۰۱۲۳۴۵۶۷۸۹'[digit]);

const modeNames = { ranked:'رقابتی',practice:'تمرینی',private:'خصوصی' };
const periods = { day:'روزانه',week:'هفتگی',month:'ماهانه' };
const seatPlaces = ['south','east','north','west'];
const title = (heading, extra = '') => '<div class="page-title"><h1>'+heading+'</h1>'+extra+'</div>';
export const activeTable = table => table && ['waiting','active'].includes(table.status);
export const inviteLink = (bot,code) => /^[A-Za-z0-9_]{5,32}$/.test(bot ?? '') && /^[a-f0-9]{12}$/.test(code ?? '')
  ? 'https://t.me/'+bot+'?start=j_'+code : '';
const button = (label, action, style = '', extra = '') =>
  '<button class="button '+style+'" type="button" data-action="'+action+'" '+extra+'>'+label+'</button>';
const quiet = (label, action) => '<button class="text-button" type="button" data-action="'+action+'">'+label+'</button>';

export function loading(label = 'در حال دریافت…') {
  return '<div class="loading"><span aria-hidden="true">♠</span><p>'+text(label)+'</p></div>';
}

function mode(icon, label, description, action) {
  return `<button class="mode" type="button" data-action="${action}">
    <span class="mode-icon" aria-hidden="true">${icon}</span><span><strong>${label}</strong>
    <small>${description}</small></span><span class="mode-arrow" aria-hidden="true">‹</span>
  </button>`;
}

export function access(state) {
  const validBot = /^[A-Za-z0-9_]{5,32}$/.test(state.bot ?? '');
  const entry = state.joinCode ? '?start=j_'+state.joinCode : '';
  const link = validBot
    ? '<a class="button primary" href="https://t.me/'+state.bot+entry+'">باز کردن در تلگرام</a>'
    : '<p class="muted">از گفت‌وگوی میز حکم در تلگرام، دکمهٔ «بازی حکم» را بزن.</p>';
  const message = state.error || 'برای بازی، میز حکم را از داخل تلگرام باز کن.';
  const retry = state.canRetry ? button('تلاش دوباره','retry','primary') : link;
  return '<section class="inline-message"><p>'+text(message)+'</p>'+retry+'</section>';
}

export function lobby(state) {
  const primary = activeTable(state.table) ? button('ادامهٔ میز','show-table','primary')
    : button('تمرین با ربات‌ها','practice','primary');
  const queue = state.queue ? `<section class="panel queue">
      <div class="turnbar"><h2>در صف حریف‌یابی</h2><span class="timer" data-deadline="${state.queue.expiresAt}"></span></div>
      <p class="muted">ردهٔ ${fa(state.queue.level)} · ${fa(state.queue.count)} نفر از ۴ نفر آماده‌اند.</p>
      ${button('خروج از صف','unqueue')}
    </section>` : '';
  return `<section class="hero">
      <h1>حکم را تو تعیین کن.</h1>
      <p>چراغ‌های تالار روشن است و چهار صندلی منتظر بازیکن‌اند.</p>
      <div class="hero-actions">${primary}${quiet('داستان تالار','story')}</div>
    </section>
    ${state.user ? queue : state.boot === 'loading' ? loading('در حال اتصال به تلگرام…') : access(state)}
    <section>
      <div class="section-title"><h2>انتخاب میز</h2>${quiet('راهنمای بازی','rules')}</div>
      <div class="modes">
        ${mode('♛','بازی رقابتی','حریف‌یابی و ثبت نتیجه','queue')}
        ${mode('♣','میز دوستانه','ساخت یا ورود با کد دعوت','friends')}
        ${mode('♦','تمرین آزاد','بازی با سه ربات','practice')}
      </div>
    </section>`;
}

export function emptyTable(state) {
  if (!state.user) return title('میز من')+access(state);
  if (state.queue) return title('میز من')+`<section class="panel empty">
    <strong>در صف حریف‌یابی هستی</strong><p class="muted">ردهٔ ${fa(state.queue.level)} · ${fa(state.queue.count)} بازیکن از ۴ نفر</p>
    <span class="timer" data-deadline="${state.queue.expiresAt}"></span>
    ${button('خروج از صف','unqueue')}
  </section>`;
  return title('میز من')+'<section class="panel empty"><p>میز فعالی نداری.</p>'+button('انتخاب میز','show-lobby','primary')+'</section>';
}

function waiting(table,bot) {
  const seats = Array.from({length:4},(_,seat) => {
    const player = table.players.find(item => item.seat === seat);
    const name = player ? (seat === table.seat ? 'شما' : text(player.name)) : 'صندلی خالی';
    return '<div class="waiting-seat"><span aria-hidden="true">'+(player ? suits[seat] : '◇')+'</span><strong>'+name+'</strong></div>';
  }).join('');
  const invite = inviteLink(bot,table.code);
  return `${title('میز دوستانه',quiet('خروج از میز','leave-check'))}
    <section class="panel">
      <div class="section-title"><h2>${fa(table.players.length)} نفر از ۴ نفر</h2><span class="timer" data-deadline="${table.dueAt}"></span></div>
      <div class="waiting-seats">${seats}</div>
      <p class="muted">بازی با نشستن نفر چهارم شروع می‌شود.</p>
      ${invite ? `<div class="invite-block"><strong>لینک مستقیم بازی</strong>
        <a class="invite-link" href="${invite}" dir="ltr">${invite}</a>
        <input class="invite-copy" value="${invite}" readonly hidden aria-label="لینک مستقیم بازی" dir="ltr"></div>` : ''}
      <label class="subhead">کد دعوت<input class="join-code" value="${text(table.code)}" readonly></label>
      <div class="actions">
        ${invite ? button('ارسال لینک','share','primary')+button('کپی لینک','copy-link') : ''}
        ${button('کپی کد','copy')}${button('دعوت بازیکن','friends')}
      </div>
    </section>`;
}

function score(table) {
  const team = table.seat%2;
  const trump = table.trump === null ? '◇' : suits[table.trump];
  return `<section class="scoreboard" aria-label="امتیاز مسابقه و خال حکم">
    <div class="score-team"><small>تیم شما</small><strong>${fa(table.score[team])}</strong></div>
    <div class="score-round"><b>دور ${fa(table.round)}</b><span class="trump-mark ${table.trump%2 ? 'red' : ''}"
      title="${table.trump === null ? 'حکم تعیین نشده' : 'حکم '+suitNames[table.trump]}">${trump}</span></div>
    <div class="score-team"><small>تیم حریف</small><strong>${fa(table.score[1-team])}</strong></div>
  </section>`;
}

function trickProgress(table) {
  const team = table.seat%2;
  const markers = count => Array.from({length:7},(_,i) => '<i'+(i<count ? ' class="lit"' : '')+'></i>').join('');
  const mine = fa(table.tricks[team]);
  const other = fa(table.tricks[1-team]);
  return `<div class="trick-progress" role="img" aria-label="دست‌های این دور، تیم شما ${mine}، تیم حریف ${other}">
    <b aria-hidden="true">${mine}</b><span class="ticks ours" aria-hidden="true">${markers(table.tricks[team])}</span>
    <span class="ticks-center" aria-hidden="true"></span>
    <span class="ticks theirs" aria-hidden="true">${markers(table.tricks[1-team])}</span><b aria-hidden="true">${other}</b>
  </div>`;
}

const place = (seat, me) => seatPlaces[(seat-me+4)%4];
function arena(table,{cue,arrival,collect}) {
  const players = table.players.map(player => {
    const position = place(player.seat,table.seat);
    const name = player.seat === table.seat ? 'شما' : text(player.name);
    const role = player.seat === table.ruler ? 'حاکم' : player.seat%2 === table.seat%2 ? 'تیم شما' : 'حریف';
    const turn = table.turn === player.seat;
    return `<div class="seat ${position}${turn ? ' now' : ''}">
      <span class="seat-face portrait-${player.seat}" aria-hidden="true">
        ${player.seat === table.ruler ? '<b>♛</b>' : ''}</span>
      <strong title="${name}">${name}</strong><small>${role}${turn ? ' · نوبت' : ''}</small>
    </div>`;
  }).join('');
  const played = table.trick.map(([seat,id]) => card(id,{
    classes:place(seat,table.seat)+(arrival === seat ? ' arrived' : ''),trump:table.trump,
  })).join('');
  const notice = cue ? `<div class="trick-notice ${cue.won ? 'won' : 'lost'}" role="status">
    <span aria-hidden="true">${cue.won ? (cue.round ? '♛' : '✓') : '×'}</span>${text(cue.label)}</div>` : '';
  const prompt = !played && table.phase === 'choose'
    ? '<div class="table-prompt"><b aria-hidden="true">♠ ♥ ♣ ♦</b><span>'+
      (table.seat === table.ruler ? 'خال حکم را انتخاب کن' : 'حاکم در حال انتخاب حکم است')+'</span></div>' : '';
  const gathering = collect === null ? '' : ' gathering to-'+place(collect,table.seat);
  return '<section class="arena" aria-label="میز بازی">'+players+
    '<div class="pile'+gathering+'" aria-label="برگ‌های روی زمین">'+played+'</div>'+prompt+notice+'</section>';
}

export function previousTrick(table) {
  const winner = table.players.find(player => player.seat === table.lastTrick.winner);
  return '<p>برندهٔ دست '+text(winner?.name)+' بود.</p><div class="hand-cards">'+
    table.lastTrick.cards.map(([,id]) => card(id)).join('')+'</div>';
}

const move = (label, name, value, style = '') => button(label,'move',style,'data-move="'+name+'" data-value="'+value+'"');
function turnControls(table) {
  if (table.turn !== table.seat) return '';
  switch (table.phase) {
    case 'cut':
      return '<div class="actions">'+move('ربع','cut',13)+move('وسط','cut',26,'primary')+
        move('سه‌چهارم','cut',39)+move('بدون کوپ','cut',0)+'</div>';
    case 'choose':
      return '<div class="trump-picker">'+suits.map((mark,index) =>
        move('<b>'+mark+'</b> '+suitNames[index],'trump',index,index%2 ? 'danger' : 'primary')).join('')+
        '</div>'+(table.redeal ? move('پخش دوباره','redeal',0) : '');
    case 'bam':
      return '<div class="actions">'+move('ثبت کت','bam',0,'primary')+move('ادامه برای بام','bam',1)+'</div>';
    default: return '';
  }
}

function finish(table) {
  if (table.status === 'cancelled') return title('میز بسته شد')+
    '<section class="panel empty"><p>این میز خصوصی پایان یافت.</p>'+button('انتخاب میز تازه','show-lobby','primary')+'</section>';
  const won = table.winner === table.seat%2;
  const reasons = { bam:'بام · ۱۳ دست پیاپی',timeout:'پایان مهلت نوبت',resign:'انصراف بازیکن',score:'پایان امتیازهای مسابقه' };
  const again = table.mode === 'practice' ? button('تمرین دوباره','practice','primary') : button('انتخاب میز تازه','show-lobby','primary');
  return `${title('نتیجهٔ بازی')}${score(table)}
    <section class="panel finish">
      <span class="medallion result-medal ${won ? 'won' : 'lost'}" aria-hidden="true">${won ? '♛' : '×'}</span>
      <h2>${won ? 'تیم شما برد!' : 'تیم حریف برد.'}</h2><p class="muted">${reasons[table.reason] ?? ''}</p>
      ${again}
    </section>`;
}

export function tableView(table,{ bot,playback=false,cue=null,arrival=null,collect=null } = {}) {
  if (table.status === 'waiting') return waiting(table,bot);
  if (table.status !== 'active') return finish(table);
  const myTurn = !playback && table.turn === table.seat;
  const player = table.players.find(player => player.seat === table.turn);
  const phases = { cut:'کوپ ورق',choose:'انتخاب خال حکم',play:'انداختن برگ',bam:'ثبت کت یا بام' };
  const instruction = playback ? 'نمایش دست' : myTurn ? 'نوبت توست' : 'نوبت '+text(player?.name);
  const playable = new Set(playback ? [] : table.legal);
  const cards = table.hand;
  const hand = table.hand.length ? `<section class="panel hand">
    <div class="hand-heading"><h2>برگ‌های تو · ${fa(table.hand.length)}</h2>
    ${myTurn && table.phase === 'play' ? '<small class="good">یک برگ روشن را بزن</small>' : ''}</div>
    <div class="hand-cards fan">${cards.map(id => card(id,{ pick:playable.has(id),trump:table.trump })).join('')}</div>
  </section>` : '';
  const controls = `<section class="panel">
      <div class="turnbar"><h2 class="${myTurn ? 'good' : ''}">${instruction}</h2>
      <span class="timer" data-deadline="${table.dueAt}" aria-label="زمان باقی‌مانده"></span></div>
      <p class="muted">${phases[table.phase]}</p>
      ${table.notice ? '<p class="inline-message">'+text(table.notice)+'</p>' : ''}
      ${playback ? '' : turnControls(table)}
      ${!playback && table.vote ? move('رأی به پخش دوباره','vote',0) : ''}
      ${!playback && table.lastTrick ? quiet('دیدن دست قبلی','last-trick') : ''}
    </section>`;
  const heading = 'میز '+modeNames[table.mode]+(table.level ? ' · '+fa(table.level) : '');
  return title(heading,playback ? '' : quiet('انصراف','resign-check'))+score(table)+trickProgress(table)+arena(table,{cue,arrival,collect})+
    (table.phase === 'play' ? hand+controls : controls+hand);
}

export function rankings(board, period, previous) {
  const periodsMarkup = Object.entries(periods).map(([key,label]) =>
    button(label,'period','','data-period="'+key+'" aria-pressed="'+(period===key)+'"')).join('');
  const controls = '<div class="segment">'+periodsMarkup+'</div>';
  if (!board) return title('رتبه‌بندی')+controls+loading();
  const entries = board.rows.map(row => `<div class="row${row.mine ? ' mine' : ''}">
    <span class="position">${fa(row.rank)}</span><div class="title"><strong>${text(row.name)}</strong></div>
    <small>${fa(row.wins)} برد · ${fa(row.losses)} باخت</small></div>`).join('');
  return `${title('رتبه‌بندی')}${controls}
    <section class="panel"><div class="section-title"><h2>${text(board.date)}</h2>
    ${quiet(previous ? 'بازهٔ جاری' : 'بازهٔ قبلی','previous')}</div>
    <p class="muted">رتبهٔ شما ${board.myRank ? fa(board.myRank) : '—'}</p>
    <div class="rows">${entries || '<p class="muted">در این بازه هنوز نتیجهٔ رقابتی ثبت نشده.</p>'}</div>
    </section>`;
}

export function profileView(profile) {
  if (!profile) return title('پروفایل')+loading();
  const { user,stats,styles,history } = profile;
  const total = Number(stats.wins)+Number(stats.losses);
  const rate = total ? fa(Math.round(100*stats.wins/total))+'٪' : '—';
  const recent = history.map(match => `<div class="row"><strong class="${match.won ? 'good' : 'bad'}">${match.won ? 'برد' : 'باخت'}</strong>
    <div class="title">${text(match.mode)}<small>${text(match.date)}</small></div></div>`).join('');
  const themes = styles.map(theme => {
    const current = user.theme === theme.sku;
    const attr = 'data-sku="'+text(theme.sku)+'"';
    const action = current ? '<small class="good">فعال</small>' : button('انتخاب','theme','',attr);
    return '<div class="row"><strong>'+text(theme.name)+'</strong>'+action+'</div>';
  }).join('');
  return `${title('پروفایل',quiet('ویرایش','edit-check'))}
    <section class="panel">
      <div class="profile-intro"><span class="medallion" aria-hidden="true">♠</span><div>
        <h2>${text(user.name)}</h2>${user.alias ? '<p class="alias"><bdi>@'+text(user.alias)+'</bdi></p>' : ''}
      </div></div>
      ${user.bio ? '<p class="pitch">'+text(user.bio)+'</p>' : ''}
      <div class="metrics">
        <div class="metric"><strong>${fa(stats.wins)}</strong><span>برد</span></div>
        <div class="metric"><strong>${fa(stats.losses)}</strong><span>باخت</span></div>
        <div class="metric"><strong>${rate}</strong><span>نرخ برد</span></div>
      </div>
    </section>
    <section class="panel"><h2>آخرین بازی‌ها</h2><div class="rows">${recent || '<p class="muted">هنوز نتیجه‌ای ثبت نشده.</p>'}</div></section>
    <section class="panel"><h2>ظاهر میز</h2><div class="rows">${themes}</div></section>
    <div class="actions">${quiet('بازخورد ناشناس','feedback')}${quiet('راهنمای بازی','rules')}</div>`;
}

export function friendRows(data) {
  return data.invites.map(invite => `<div class="row"><span class="title">دعوت ${text(invite.name)}</span>
    ${button('پیوستن','join','','data-code="'+text(invite.code)+'"')}</div>`).join('');
}
