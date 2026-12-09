import { card, suitNames, suits } from './cards.js?v=3';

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
    <small>${description}</small></span>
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
  const primary = activeTable(state.table) ? button('ادامهٔ میز','show-table','primary') : '';
  const queue = state.queue ? `<section class="panel queue">
      <div class="turnbar"><h2>در صف حریف‌یابی</h2><span class="timer" data-deadline="${state.queue.expiresAt}"></span></div>
      <p class="muted">ردهٔ ${fa(state.queue.level)} · ${fa(state.queue.count)} نفر از ۴ نفر آماده‌اند.</p>
      ${button('خروج از صف','unqueue')}
    </section>` : '';
  return `<section class="hero">
      <h1>تالار حکم</h1>
      <p>میز خصوصی بساز، آنلاین بازی کن یا با سه هم‌بازی تمرین کن.</p>
      <div class="hero-actions">${primary}${quiet('داستان تالار','story')}</div>
    </section>
    ${state.user ? queue : state.boot === 'loading' ? loading('در حال اتصال به تلگرام…') : access(state)}
    <section>
      <div class="section-title"><h2>انتخاب میز</h2>${quiet('راهنمای بازی','rules')}</div>
      <div class="modes">
        ${mode('♛','بازی آنلاین','حریف‌یابی هم‌رده','queue')}
        ${mode('♣','میز دوستانه','ساخت یا ورود با کد دعوت','friends')}
        ${mode('♦','بازی تک‌نفره','تمرین با سه هم‌بازی','practice')}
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
    const face = player ? '<span class="seat-face portrait-'+seat+'" aria-hidden="true"></span>' : '<span aria-hidden="true">◇</span>';
    return '<div class="waiting-seat">'+face+'<strong>'+name+'</strong></div>';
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
  const hasTrump = Number.isInteger(table.trump);
  return `<section class="scoreboard" aria-label="امتیاز مسابقه و خال حکم">
    <div class="score-team"><small>تیم ما</small><strong>${fa(table.score[team])}</strong></div>
    <span class="trump-mark${hasTrump ? ' declared' : ''}${table.trump%2 ? ' red' : ''}"
      aria-label="${hasTrump ? 'حکم '+suitNames[table.trump] : 'حکم تعیین نشده'}">${hasTrump ? suits[table.trump] : '◇'}</span>
    <div class="score-team"><strong>${fa(table.score[1-team])}</strong><small>حریف</small></div>
  </section>`;
}

const place = (seat, me) => seatPlaces[(seat-me+4)%4];

function seatAt(player, table, playback) {
  const position = place(player.seat,table.seat);
  const name = text(player.name);
  const ruler = player.seat === table.ruler;
  const turn = !playback && table.turn === player.seat;
  const role = ruler ? 'حاکم' : player.seat === table.seat ? 'شما' : player.seat%2 === table.seat%2 ? 'یار' : 'حریف';
  return `<div class="seat ${position}${turn ? ' now' : ''}" data-seat="${player.seat}" aria-label="${name}، ${role}${turn ? '، نوبت بازی' : ''}">
    <span class="seat-face portrait-${player.seat}" aria-hidden="true">${ruler ? '<b class="seat-crown">♛</b>' : ''}</span>
    <strong title="${name}">${name}</strong>
    ${turn ? `<span class="seat-meter" data-timer-bar="${table.dueAt}" aria-hidden="true"></span>` : ''}</div>`;
}

function scorePiles(table) {
  return `<div class="trick-counts" aria-label="دست‌های برده‌شده در این دور">
    <span class="trick-count mine" title="دست‌های تیم ما"><i aria-hidden="true">▤</i>${fa(table.tricks[table.seat%2])}</span>
    <span class="trick-count theirs" title="دست‌های حریف"><i aria-hidden="true">▤</i>${fa(table.tricks[1-table.seat%2])}</span></div>`;
}

function arena(table,{cue,playback}) {
  const sideSeats = table.players.filter(player => player.seat !== table.seat).map(player => seatAt(player,table,playback)).join('');
  const cards = table.trick.map(([seat,id]) => `<div class="trick-card ${place(seat,table.seat)}" data-played="${seat}">${card(id,{trump:table.trump})}</div>`).join('');
  const deck = table.phase === 'cut' || table.phase === 'choose' || ['opening','deal','trump'].includes(cue?.type);
  const player = table.players.find(player => player.seat === table.turn);
  const myTurn = table.turn === table.seat;
  const prompts = {
    cut:myTurn ? 'دستهٔ ورق را کوپ کن' : 'کوپ با '+text(player?.name),
    choose:myTurn ? 'خال حکم را انتخاب کن' : text(player?.name)+' دارد حکم را انتخاب می‌کند',
    bam:myTurn ? 'کت را ثبت کن یا برای بام ادامه بده' : 'در انتظار انتخاب کت یا بام',
  };
  const controls = !playback && prompts[table.phase]
    ? `<section class="table-callout" aria-label="تصمیم این نوبت"><h2>${prompts[table.phase]}</h2>${turnControls(table)}</section>` : '';
  const result = cue?.label ? `<div class="action-ribbon ${cue.won === false ? 'lost' : ''}" role="status">
      ${cue.type === 'trump' ? `<span class="announced-suit${cue.suit%2 ? ' red' : ''}" aria-hidden="true">${suits[cue.suit]}</span>` : ''}
      <strong>${text(cue.label)}</strong></div>` : '';
  return `<section class="arena" aria-label="میز بازی"><img class="board-art" src="/mini/walnut-board.webp" alt="" decoding="async" fetchpriority="high">
      ${sideSeats}${deck ? '<div class="deck-stack card-back" aria-hidden="true"><span>✦</span></div>' : ''}
      <div class="pile" aria-label="ورق‌های روی میز">${cards}</div>${scorePiles(table)}${controls}${result}</section>`;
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

export function tableView(table,{bot,playback=false,cue=null} = {}) {
  if (table.status === 'waiting') return waiting(table,bot);
  if (table.status !== 'active') return finish(table);
  const player = table.players.find(player => player.seat === table.turn);
  const ownSeat = table.players.find(player => player.seat === table.seat);
  const myTurn = !playback && table.turn === table.seat;
  const playable = new Set(myTurn ? table.legal : []);
  const hand = table.hand.length
    ? `<div class="hand-cards fan" aria-label="ورق‌های دست تو">${table.hand.map(id => card(id,{pick:playable.has(id),trump:table.trump})).join('')}</div>` : '';
  const status = playback ? '' : myTurn ? 'نوبت توست' : 'نوبت '+text(player?.name);
  const title = 'میز '+modeNames[table.mode]+(table.level ? ' · '+fa(table.level) : '');
  return `<section class="play-stage" data-phase="${table.phase}" data-motion="${cue?.type ?? ''}" aria-label="${title}">
    <header class="table-head"><div class="game-caption"><h1>${title}</h1><span>دور ${fa(table.round)}</span></div>${score(table)}</header>
    ${arena(table,{cue,playback})}
    <footer class="table-foot${hand ? ' has-hand' : ''}">
      ${table.notice && !playback ? `<p class="hand-note">${text(table.notice)}</p>` : ''}
      ${hand}
      <div class="game-bar">
        <button type="button" class="table-menu" data-action="game-menu" aria-label="منوی میز">≡</button>
        ${ownSeat ? seatAt(ownSeat,table,playback) : ''}
        <span class="game-status${myTurn ? ' active' : ''}">${status}${!playback && table.dueAt ? ` <span class="timer" data-deadline="${table.dueAt}" aria-label="زمان باقی‌مانده"></span>` : ''}</span>
      </div>
    </footer><div class="flight-layer" aria-hidden="true"></div></section>`;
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
    return '<div class="row theme-row"><i class="theme-chip '+text(theme.sku)+'" aria-hidden="true"></i><strong>'+text(theme.name)+'</strong>'+action+'</div>';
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
