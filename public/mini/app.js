import {
  access, activeTable, emptyTable, fa, friendRows, inviteLink, loading, lobby, previousTrick,
  portrait, profileView, rankings, requestHistory, requestReceipt, shopView, tableView, text,
  ticketForm, topupForm, withdrawalForm,
} from './views.js?v=6';
import { cardOrigin, frameTime, runMotion } from './motion.js?v=4';
import { suitNames } from './cards.js?v=4';
import { safeDeck, safeTheme } from './looks.js?v=6';
import { manxPackages, requestNames, tokenName, topupAmount } from './requests.js?v=6';

const tg = window.Telegram?.WebApp;
const params = new URLSearchParams(location.search);
const launch = tg?.initDataUnsafe?.start_param ?? params.get('tgWebAppStartParam') ?? '';
const rawCode = params.get('join') ?? /^j_([a-f0-9]{12})$/.exec(launch)?.[1];
const state = {
  boot:'loading', screen:'lobby', user:null, bot:null, table:null, queue:null,
  board:null, profile:null, shop:null, category:'table', period:'day', previous:false, clockOffset:0,
  error:'', canRetry:false, viewError:'', joinCode:/^[a-f0-9]{12}$/.test(rawCode) ? rawCode : '',
  busy:false, level:25,
};
const main = document.querySelector('#screen');
const avatar = document.querySelector('#avatar');
const sheet = document.querySelector('#sheet');
const sheetTitle = document.querySelector('#sheet-title');
const sheetContent = document.querySelector('#sheet-content');
const toast = document.querySelector('#toast');
let toastTimer;
let pollTimer;
let pollInFlight = false;
let revision = 0;
let viewRequest = 0;
let replay = null;
let replayTimer;
let playWidth = 0;
let playHeight = 0;
let viewportTimer;
let presenceTimer;
let presenceSession = '';
const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false;

function showToast(message) {
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; },4000);
}

function showSheet(title, markup) {
  sheetTitle.textContent = title;
  sheetContent.innerHTML = markup;
  if (!sheet.open) sheet.showModal();
  if (tg?.BackButton) tg.BackButton.show();
}

function closeSheet() {
  if (sheet.open) sheet.close();
}
sheet.addEventListener('close', () => tg?.BackButton?.hide());

const sheetButton = (label, action, attrs = '') =>
  '<button class="button primary" type="button" data-action="'+action+'" '+attrs+'>'+label+'</button>';

function updateClocks() {
  const now = Math.floor((Date.now()+state.clockOffset)/1000);
  for (const element of main.querySelectorAll('[data-deadline]')) {
    const left = Math.max(0,Number(element.dataset.deadline)-now);
    element.textContent = fa(Math.floor(left/60)+':'+String(left%60).padStart(2,'0'));
  }
  for (const element of main.querySelectorAll('[data-timer-bar]')) {
    const left = Math.max(0,Math.min(1,(Number(element.dataset.timerBar)-now)/300));
    element.style.setProperty('--time-left',left);
  }
}

function syncGameViewport(active) {
  const body = document.body;
  if (!active) {
    playWidth = 0;
    playHeight = 0;
    body.style.removeProperty('--play-height');
    body.removeAttribute('data-compact');
    return;
  }
  const width = document.documentElement.clientWidth;
  if (playHeight && Math.abs(playWidth-width) < 3) return;
  playWidth = width;
  playHeight = Math.round(tg?.viewportStableHeight || window.innerHeight);
  body.style.setProperty('--play-height',playHeight+'px');
  body.toggleAttribute('data-compact',playHeight<650);
}

function render() {
  const visible = replay?.table ?? state.table;
  const cue = replay?.cue ?? null;
  if (cue && replay.rendered === cue) {
    updateClocks();
    return;
  }
  const from = cardOrigin(main,cue);
  let markup;
  if (state.screen === 'lobby') markup = lobby(state);
  else if (state.screen === 'store' && !state.user) markup = shopView(null,state.category);
  else if (!state.user) markup = state.boot === 'loading' ? loading() : access(state);
  else if (state.viewError) {
    markup = '<section class="panel empty"><p>'+text(state.viewError)+'</p>'+sheetButton('تلاش دوباره','retry-view')+'</section>';
  } else if (state.screen === 'table') markup = visible ? tableView(visible,{
    bot:state.bot,playback:Boolean(replay),cue,boardArt:state.user?.tableArt,
  }) : emptyTable(state);
  else if (state.screen === 'rank') markup = rankings(state.board,state.period,state.previous);
  else if (state.screen === 'store') markup = shopView(state.shop,state.category,true);
  else markup = profileView(state.profile);

  main.innerHTML = markup;
  const hand = main.querySelector('.fan');
  if (hand) {
    const count = hand.childElementCount;
    hand.style.setProperty('--fan-count',count);
    for (const [index,card] of [...hand.children].entries()) {
      const arc = index-(count-1)/2;
      card.style.setProperty('--fan-arc',arc);
      card.style.setProperty('--fan-rise',arc*arc);
    }
  }
  main.setAttribute('aria-busy',String(state.busy || state.boot === 'loading'));
  avatar.innerHTML = portrait(state.user?.avatar,'',state.user?.avatarArt);
  document.body.dataset.theme = safeTheme(state.user?.tableStyle ?? state.user?.theme);
  document.body.dataset.deck = safeDeck(state.user?.deckStyle ?? state.user?.deck);
  const deckArt = state.user?.deckArt;
  document.body.style.setProperty('--custom-deck-art',deckArt ? 'url("'+deckArt+'")' : 'none');
  const playing = state.screen === 'table' && visible?.status === 'active';
  document.body.toggleAttribute('data-playing',playing);
  syncGameViewport(playing);
  for (const nav of document.querySelectorAll('.dock [data-screen]')) {
    if (nav.dataset.screen === state.screen) nav.setAttribute('aria-current','page');
    else nav.removeAttribute('aria-current');
  }
  updateClocks();
  if (cue) {
    replay.rendered = cue;
    runMotion(main,cue,visible,from);
  }
}

async function request(action, payload = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(),12000);
  try {
    const getInfo = action === 'public';
    const response = await fetch('/api/miniapp',{
      method:getInfo ? 'GET' : 'POST',
      headers:getInfo ? {} : { 'Content-Type':'application/json', 'X-Telegram-Init-Data':tg.initData },
      body:getInfo ? undefined : JSON.stringify({ action,...payload }),
      cache:'no-store', credentials:'omit', mode:'same-origin', signal:controller.signal,
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data) {
      const problem = new Error(data?.error ?? 'ارتباط با میز حکم کامل نشد. دوباره امتحان کن.');
      problem.status = response.status;
      throw problem;
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

function startPresence() {
  if (!state.user || document.hidden || tg?.isActive===false || presenceTimer) return;
  presenceSession ||= crypto.randomUUID();
  const ping = () => {
    if (!document.hidden && state.user) void request('presence',{session:presenceSession}).catch(()=>{});
  };
  ping();
  presenceTimer = setInterval(ping,21000);
}

function stopPresence() {
  clearInterval(presenceTimer);
  presenceTimer = undefined;
  const active = presenceSession;
  presenceSession = '';
  if (!active || !state.user) return;
  void fetch('/api/miniapp',{method:'POST',mode:'same-origin',credentials:'omit',keepalive:true,
    headers:{'Content-Type':'application/json','X-Telegram-Init-Data':tg.initData},
    body:JSON.stringify({action:'presence',session:active,leave:true})}).catch(()=>{});
}

function message(error) {
  return error.status ? error.message : 'ارتباط برقرار نشد. دوباره امتحان کن.';
}

function clearReplay() {
  clearTimeout(replayTimer);
  replay = null;
}

function nextCardFrame() {
  if (!replay) return;
  const event = replay.pending.shift();
  if (!event || state.screen !== 'table') {
    clearReplay();
    render();
    return;
  }
  const table = replay.table;
  const live = state.table;
  const currentRound = live?.round === event.round;
  if (event.round !== table.round) {
    Object.assign(table,{ round:event.round,trick:[],tricks:[0,0],phase:'cut',trump:null,hand:[],firstHand:[] });
  }
  const cue = { ...event };
  let hold = frameTime[event.type] ?? 130;
  switch (event.type) {
    case 'opening':
      Object.assign(table,{phase:'cut',ruler:event.ruler,turn:event.turn,hand:[],firstHand:[],trump:null,trick:[],tricks:[0,0]});
      if (event.draw?.length) cue.label = 'حاکم مشخص شد';
      else hold = 540;
      break;
    case 'deal':
      table.ruler = event.ruler;
      if (event.count === 5) {
        table.phase = 'choose';
        table.turn = event.ruler;
        table.firstHand = currentRound ? (live.firstHand ?? live.hand.slice(0,5)) : [];
        table.hand = table.firstHand;
        hold = 730;
      } else {
        table.phase = 'play';
        table.hand = currentRound ? live.hand : [];
      }
      break;
    case 'trump':
      table.trump = event.suit;
      cue.label = 'حکم '+suitNames[event.suit];
      break;
    case 'card':
      table.phase = 'play';
      if (table.trick.length === 4) table.trick = [];
      table.trick = [...table.trick,[event.seat,event.card]];
      table.turn = (event.seat+1)%4;
      if (event.seat === table.seat) table.hand = table.hand.filter(id => id !== event.card);
      break;
    case 'trick':
      table.trick = event.cards;
      table.tricks = event.tricks;
      table.turn = event.winner;
      cue.won = event.winner%2 === table.seat%2;
      cue.label = cue.won ? 'این دست برای ما' : 'این دست برای حریف';
      break;
    case 'round':
      table.trick = [];
      table.score = event.score;
      cue.won = event.team === table.seat%2;
      cue.label = event.bam ? (cue.won ? 'بام برای ما' : 'بام برای حریف') : (cue.won ? 'دور را بردید' : 'این دور برای حریف');
      break;
  }
  replay.cue = cue;
  render();
  replayTimer = setTimeout(nextCardFrame,hold);
}

function queueCardFrames(previous, current) {
  if (reducedMotion || state.screen !== 'table' || !current?.events?.length) return;
  const continuing = previous?.status === 'active' && previous.id === current.id;
  const opening = !continuing && current.status === 'active' && current.round === 1 && current.events[0].type === 'opening';
  if (!continuing && !opening) return;
  const last = continuing ? previous.events?.at(-1)?.seq ?? 0 : 0;
  const fresh = current.events.filter(event => event.seq > last);
  if (!fresh.length) return;
  // Snap to the current move after a long pause instead of replaying many old turns.
  if (fresh[0].seq > last + 1 || fresh.length + (replay?.pending.length ?? 0) > 16) {
    clearReplay();
    return;
  }
  if (replay) {
    replay.pending.push(...fresh);
    return;
  }
  const table = continuing
    ? { ...previous,trick:[...previous.trick],legal:[] }
    : { ...current,phase:'cut',score:[0,0],tricks:[0,0],trick:[],hand:[],firstHand:[],legal:[],trump:null };
  replay = { table,pending:fresh,cue:null,rendered:null };
  nextCardFrame();
}

function acceptSnapshot(data) {
  const old = JSON.stringify([state.table,state.queue]);
  const previous = state.table;
  const matched = state.queue && data.table?.status === 'active' && !activeTable(state.table);
  state.table = data.table;
  state.queue = data.queue;
  state.clockOffset = data.now*1000 - Date.now();
  if (matched) {
    state.screen = 'table';
    state.viewError = '';
    closeSheet();
    showToast('میز رقابتی آماده است.');
  }
  queueCardFrames(previous,data.table);
  return old !== JSON.stringify([state.table,state.queue]);
}

function invalidate(error) {
  clearReplay();
  state.user = null;
  stopPresence();
  state.table = null;
  state.queue = null;
  state.boot = 'error';
  state.error = message(error);
  state.canRetry = false;
  closeSheet();
  render();
}

async function refreshState(announce = false) {
  if (pollInFlight || !state.user) return;
  pollInFlight = true;
  const current = revision;
  try {
    const data = await request('state',{ gameId:state.table?.id ?? null });
    if (revision !== current) return;
    if (acceptSnapshot(data) && ['lobby','table'].includes(state.screen)) render();
  } catch (error) {
    if (revision !== current) return;
    if (error.status === 401) invalidate(error);
    else if (announce) showToast(message(error));
  } finally {
    pollInFlight = false;
  }
}

function schedulePoll(delay) {
  clearTimeout(pollTimer);
  const playing = activeTable(state.table);
  if (!state.user || state.busy || document.hidden || tg?.isActive === false || (!playing && !state.queue)) return;
  const interval = state.table?.mode === 'practice' ? 10000 : state.table?.status === 'active' ? 2600 : 4200;
  pollTimer = setTimeout(async () => {
    await refreshState();
    schedulePoll();
  },delay ?? interval);
}

async function loadView() {
  if (!state.user || !['rank','profile','store'].includes(state.screen)) return;
  const target = state.screen;
  const requestId = ++viewRequest;
  try {
    const data = target === 'profile' || target === 'store' ? await request(target) :
      await request('rank',{ period:state.period,previous:state.previous });
    if (requestId !== viewRequest || target !== state.screen) return;
    if (target === 'profile') {
      state.profile = data;
      state.user = data.user;
    } else if (target === 'store') {
      state.shop = data;
      state.user = data.user;
    } else state.board = data;
    state.viewError = '';
    render();
  } catch (error) {
    if (requestId !== viewRequest || target !== state.screen) return;
    if (error.status === 401) return invalidate(error);
    state.viewError = message(error);
    render();
  }
}

function openScreen(name) {
  closeSheet();
  if (name !== 'table') clearReplay();
  viewRequest++;
  state.screen = name;
  state.viewError = '';
  render();
  window.scrollTo(0,0);
  if (name === 'rank' || name === 'profile' || name === 'store') void loadView();
  if (name === 'table' && state.user) void refreshState(true);
}

async function boot() {
  state.boot = 'loading';
  state.error = '';
  render();
  try {
    if (!tg?.initData) {
      state.bot = (await request('public')).bot;
      state.boot = 'guest';
      return;
    }
    presenceSession ||= crypto.randomUUID();
    const data = await request('init',{session:presenceSession});
    state.user = data.user;
    state.bot = data.bot;
    state.boot = 'ready';
    startPresence();
    acceptSnapshot(data);
    const destination = params.get('view');
    if (['table','rank','profile','store'].includes(destination)) openScreen(destination);
    if (state.joinCode) {
      showSheet('دعوت به میز خصوصی',
        '<p>برای پیوستن به میز دوستت، دعوت را قبول کن.</p>'+
        sheetButton('پیوستن به میز','join','data-code="'+state.joinCode+'"'));
    } else if (['friends','rules','feedback','open-ticket'].includes(destination)) {
      void dispatch(destination,{});
    }
  } catch (error) {
    state.boot = 'error';
    state.error = message(error);
    state.canRetry = error.status !== 401;
  } finally {
    render();
    schedulePoll(500);
  }
}

function needPlayer() {
  if (state.user) return true;
  showSheet('ورود به میز حکم',access(state));
  return false;
}

async function run(action, payload, onDone) {
  if (!needPlayer() || state.busy) return;
  state.busy = true;
  revision++;
  main.setAttribute('aria-busy','true');
  try {
    const data = await request(action,payload);
    await onDone(data);
  } catch (error) {
    if (error.status === 401) invalidate(error);
    else {
      if (sheet.open) {
        let prompt = sheetContent.querySelector('[data-sheet-error]');
        if (!prompt) {
          prompt = document.createElement('p');
          prompt.className = 'inline-message bad';
          prompt.setAttribute('role','alert');
          prompt.dataset.sheetError = '';
          sheetContent.append(prompt);
        }
        prompt.textContent = message(error);
      } else showToast(message(error));
      if (error.status === 409 && ['move','queue','practice','room','leave','join'].includes(action)) {
        await refreshState();
      }
    }
  } finally {
    state.busy = false;
    main.setAttribute('aria-busy','false');
    schedulePoll();
  }
}

const playActions = new Set(['queue','unqueue','practice','room','join','leave','move','invite']);
function play(action, payload = {}) {
  if (['queue','practice','room'].includes(action) && activeTable(state.table)) {
    openScreen('table');
    return;
  }
  return run(action,payload,data => {
    const before = state.table;
    if (action !== 'move' && !['leave','unqueue'].includes(action)) state.screen = 'table';
    acceptSnapshot(data);
    if (action === 'invite') showToast('دعوت در بخش میز دوستانهٔ بازیکن ثبت شد.');
    if (action === 'join') state.joinCode = '';
    if (data.table?.status === 'ended' && before?.status === 'active' && tg?.isVersionAtLeast?.('6.1')) {
      const won = data.table.winner === data.table.seat%2;
      tg.HapticFeedback?.notificationOccurred(won ? 'success' : 'warning');
    }
    if (action === 'move') {
      closeSheet();
      render();
    } else openScreen(['leave','unqueue'].includes(action) ? 'lobby' : 'table');
  });
}

function moveset(move, value) {
  const table = state.table;
  if (replay || !table || table.status !== 'active') return;
  return play('move',{ gameId:table.id,version:move === 'vote' ? table.round : table.version,move,value:Number(value) });
}

async function showFriends() {
  if (!needPlayer()) return;
  showSheet('میز دوستانه',`
    <div class="actions">${sheetButton('ساخت میز خصوصی','room')}</div>
    <form data-form="join"><label>کد یا لینک دعوت<input name="code" maxlength="180" required dir="ltr" autocomplete="off"
      autocapitalize="off" spellcheck="false" placeholder="کد ۱۲ نویسه‌ای یا لینک تلگرام"></label>
      <button class="button" type="submit">پیوستن به میز</button></form>
    <form data-form="search"><label>دعوت بازیکن<input name="query" maxlength="32" required dir="ltr"
      autocomplete="off" placeholder="نام کاربری یا شناسهٔ تلگرام"></label>
      <button class="button" type="submit">پیدا کردن بازیکن</button></form>
    <div class="rows" id="friend-result"></div><div class="rows" id="friend-invites"></div>`);
  const container = sheetContent.querySelector('#friend-invites');
  try {
    const data = await request('friends');
    if (container.isConnected) container.innerHTML = friendRows(data);
  } catch (error) {
    if (error.status === 401) return invalidate(error);
    if (container.isConnected) container.textContent = message(error);
  }
}

function parseInvite(value) {
  const raw = String(value ?? '').trim();
  if (/^[a-f0-9]{12}$/i.test(raw)) return raw.toLowerCase();
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.hostname !== 't.me') return '';
    return /^j_([a-f0-9]{12})$/.exec(url.searchParams.get('startapp') ?? url.searchParams.get('start') ?? '')?.[1] ?? '';
  } catch {
    return '';
  }
}

function chooseLevel() {
  if (!needPlayer()) return;
  if (activeTable(state.table)) return openScreen('table');
  if (state.queue) state.level = state.queue.level;
  showSheet('حریف‌یابی',`<form class="level-form" data-form="queue">
    <label>ردهٔ میز</label><div class="segment">${[25,50,100].map(level =>
      '<button type="button" class="button" data-action="match-level" data-level="'+level+'" aria-pressed="'+
      (level === state.level)+'">'+fa(level)+'</button>').join('')}</div>
    <label><span>ردهٔ انتخابی <output id="level-readout">${fa(state.level)}</output></span>
      <input data-level-range type="range" min="125" max="1000" step="25" value="${Math.max(125,state.level)}" aria-label="ردهٔ بالاتر"></label>
    <p class="muted">چهار بازیکن از یک رده کنار هم می‌نشینند.</p>
    <button class="button primary" type="submit">ورود به صف</button></form>`);
}

function selectLevel(level) {
  state.level = level;
  const readout = sheetContent.querySelector('#level-readout');
  if (readout) readout.textContent = fa(level);
  for (const button of sheetContent.querySelectorAll('[data-level]')) {
    button.setAttribute('aria-pressed',String(Number(button.dataset.level) === level));
  }
}

function showRules() {
  showSheet('راهنمای حکم',`<ul>
    <li>بازی با چهار نفر انجام می‌شود و یار تو روبه‌روی تو می‌نشیند. آس اول حاکم را مشخص می‌کند.</li>
    <li>بعد از کوپ، حاکم با دیدن پنج برگ اول، خال حکم را انتخاب می‌کند.</li>
    <li>اگر خال برگ اول را داری، باید همان خال را بازی کنی. برگ حکم از خال‌های دیگر بالاتر است.</li>
    <li>برندهٔ هر دست، دست بعد را شروع می‌کند. هفت دست یک دور و هفت امتیاز یک مسابقه را می‌برد.</li>
    <li>برد ۷ به ۰ «کت» است. تیم برنده می‌تواند برای برد ۱۳ به ۰ «بام» ادامه دهد.</li>
    <li>هر نوبت پنج دقیقه مهلت دارد. انصراف، برد را برای تیم مقابل ثبت می‌کند.</li>
  </ul>`);
}

function showStory() {
  showSheet('داستان تالار',`<img class="story-art" src="/mini/salon.webp" alt="">
    <p>در انتهای یک گذر قدیمی، هر شب یکی چراغ تالار را روشن می‌کند. چهار صندلی دور میز هست و کسی نمی‌داند آس اول به کدام دست می‌رسد.</p>
    <p>وقتی برگ‌ها پخش می‌شوند، داستان را حاکم و یارش می‌نویسند.</p>`);
}

function editProfile() {
  if (!state.profile) return;
  const fields = [['nickname','نام نمایشی',32],['alias','نام کاربری میز حکم',24],['bio','دربارهٔ من',110]];
  showSheet('ویرایش پروفایل',fields.map(([name,label,max]) => `<form data-form="edit" data-field="${name}">
    <label>${label}<input name="value" maxlength="${max}" value="${text(state.profile.user[name])}" ${name==='alias' ? 'dir="ltr"' : ''}></label>
    <button class="button" type="submit">ذخیرهٔ ${label}</button></form>`).join(''));
}

function setProfile(data) {
  viewRequest++;
  state.profile = data;
  state.shop = {looks:data.looks,user:data.user};
  state.user = data.user;
  closeSheet();
  render();
}

async function share() {
  const invite = inviteLink(state.bot,state.table?.code);
  if (!invite) return;
  const link = 'https://t.me/share/url?'+new URLSearchParams({ url:invite,text:'بیا سر میز حکم.' });
  if (tg?.openTelegramLink) tg.openTelegramLink(link);
  else window.location.assign(link);
}

async function copyInvite(link) {
  const code = state.table?.code;
  const value = link ? inviteLink(state.bot,code) : code;
  if (!value) return;
  try {
    await navigator.clipboard.writeText(value);
    showToast(link ? 'لینک بازی کپی شد.' : 'کد دعوت کپی شد.');
  } catch {
    const field = main.querySelector(link ? '.invite-copy' : '.join-code');
    if (field) field.hidden = false;
    field?.focus();
    field?.select();
    showToast('کد انتخاب شد. از منوی گوشی کپی کن.');
  }
}

function payForLook(sku) {
  if (!tg?.openInvoice) return showToast('خرید ظاهر را از داخل تلگرام باز کن.');
  return run('buy-look',{sku},data => {
    if (typeof data.invoice !== 'string' || !/^https:\/\/t\.me\/[\w$-]+$/.test(data.invoice)) return showToast('لینک پرداخت معتبر نبود.');
    tg.openInvoice(data.invoice,status => {
      if (status === 'paid' || status === 'pending') {
        showToast('فروشگاه پس از تأیید تلگرام به‌روز می‌شود.');
        setTimeout(() => { if (state.screen === 'store') void loadView(); },1000);
      } else if (status === 'failed') showToast('پرداخت کامل نشد.');
    });
  });
}

function confirmTopup(value,custom = false) {
  const amount = topupAmount(value);
  if (!amount || (custom && amount.toman <= manxPackages.at(-1))) {
    showToast('مبلغ دلخواه باید بیشتر از ۲٬۰۰۰٬۰۰۰ تومان و به مضرب ۱٬۰۰۰ تومان باشد.');
    return;
  }
  if (needPlayer()) showSheet('درخواست شارژ '+tokenName,topupForm(amount));
}

function openRequestList(attrs,staff = false) {
  if (state.busy || !needPlayer()) return;
  const type = attrs.type;
  if (!staff && !Object.hasOwn(requestNames,type)) return;
  const closed = attrs.closed === 'true';
  const action = staff ? 'request-inbox' : 'request-list';
  const title = staff ? 'صندوق درخواست‌ها' : ({
    topup:'درخواست‌های شارژ من',withdrawal:'درخواست‌های برداشت من',ticket:'تیکت‌های من',
  })[type];
  showSheet(title,loading());
  const placeholder = sheetContent.firstElementChild;
  return run(action,{ kind:type,closed,before:attrs.before },data => {
    if (sheet.open && sheetContent.firstElementChild === placeholder) {
      showSheet(title,requestHistory(data,{ type,staff,closed }));
    }
  });
}

async function submitRequestForm(form,fields) {
  if (state.busy) return;
  const submit = form.querySelector('button[type="submit"]');
  submit.disabled = true;
  form.dataset.key ||= crypto.randomUUID();
  try {
    await run('request-submit',{
      kind:form.dataset.type,key:form.dataset.key,...Object.fromEntries(fields),
    },data => {
      if (sheet.open && form.isConnected) showSheet('درخواست ثبت شد',requestReceipt(data.request));
      else showToast('درخواست ثبت شد.');
    });
  } finally {
    submit.disabled = false;
  }
}

function dispatch(action, attrs) {
  switch (action) {
    case 'close': return closeSheet();
    case 'story': return showStory();
    case 'rules': return showRules();
    case 'retry': closeSheet(); return boot();
    case 'retry-view': state.viewError = ''; render(); return loadView();
    case 'show-table': return openScreen('table');
    case 'show-lobby': return openScreen('lobby');
    case 'open-shop': return openScreen('store');
    case 'open-manx': state.category = 'manx'; return openScreen('store');
    case 'open-avatar-shop': state.category = 'avatar'; return openScreen('store');
    case 'shop-tab':
      if (['manx','table','deck','avatar'].includes(attrs.type)) { state.category = attrs.type; render(); }
      return;
    case 'choose-look':
      return run('choose-look',{type:attrs.type,sku:attrs.sku},setProfile);
    case 'buy-look': return payForLook(attrs.sku);
    case 'manx-package': return confirmTopup(attrs.toman);
    case 'wallet-history': {
      if (!needPlayer() || state.busy) return;
      showSheet('برداشت‌ها',loading());
      const marker = sheetContent.firstElementChild;
      return run('request-networks',{},data => {
        if (sheet.open && sheetContent.firstElementChild===marker) showSheet('برداشت‌ها',withdrawalForm(data.networks));
      });
    }
    case 'open-ticket':
      if (needPlayer()) showSheet('تیکت پشتیبانی',ticketForm());
      return;
    case 'request-history': return openRequestList(attrs);
    case 'request-inbox': return openRequestList(attrs,true);
    case 'review-request':
      return run('request-review',{ id:attrs.id,status:attrs.status },async () => {
        const data = await request('request-inbox');
        if (sheet.open) showSheet('صندوق درخواست‌ها',requestHistory(data,{staff:true}));
      });
    case 'game-menu': {
      const table = state.table;
      const last = table?.lastTrick ? sheetButton('دست قبلی','last-trick') : '';
      const vote = table?.vote && !replay ? sheetButton('رأی به پخش دوباره','move','data-move="vote" data-value="0"') : '';
      const resign = !replay && table?.status === 'active' ? sheetButton('انصراف از میز','resign-check') : '';
      return showSheet('منوی میز',`<div class="actions">${sheetButton('بازگشت به تالار','show-lobby')}${last}${vote}${resign}</div>`);
    }
    case 'friends': return showFriends();
    case 'queue': return chooseLevel();
    case 'match-level': return selectLevel(Number(attrs.level));
    case 'join': return play('join',{ code:attrs.code });
    case 'invite': return play('invite',{ playerId:Number(attrs.playerId) });
    case 'move': return moveset(attrs.move,attrs.value);
    case 'leave': return play('leave',{ gameId:state.table?.id });
    case 'copy': return copyInvite(false);
    case 'copy-link': return copyInvite(true);
    case 'share': return share();
    case 'last-trick':
      if (state.table?.lastTrick) showSheet('دست قبلی',previousTrick(state.table));
      return;
    case 'leave-check':
      return showSheet('خروج از میز خصوصی','<p>با خروج میزبان، میز خصوصی بسته می‌شود.</p>'+sheetButton('تأیید خروج','leave'));
    case 'resign-check':
      return showSheet('انصراف از بازی','<p>با انصراف، برد برای تیم مقابل ثبت می‌شود.</p>'+
        sheetButton('تأیید انصراف','move','data-move="resign" data-value="0"'));
    case 'period':
    case 'previous':
      if (action === 'period') state.period = attrs.period;
      if (action === 'previous') state.previous = !state.previous;
      state.board = null;
      render();
      return loadView();
    case 'edit-check': return editProfile();
    case 'theme': return run('theme',{ sku:attrs.sku },setProfile);
    case 'feedback':
      if (!needPlayer()) return;
      return showSheet('بازخورد ناشناس',`<form data-form="feedback">
        <label>پیشنهاد یا گزارش خطا<textarea name="message" minlength="4" maxlength="700" required></textarea></label>
        <button class="button primary" type="submit">ارسال بازخورد</button></form>`);
    default:
      if (playActions.has(action)) return play(action);
  }
}

document.addEventListener('click',event => {
  const control = event.target.closest('button[data-screen],button[data-action]');
  if (!control || control.disabled) return;
  if (control.dataset.screen) openScreen(control.dataset.screen);
  else void dispatch(control.dataset.action,control.dataset);
});

document.addEventListener('input',event => {
  if (event.target.matches('[data-level-range]')) selectLevel(Number(event.target.value));
});
document.addEventListener('change',event=>{
  if (event.target.matches('[data-withdrawal-network]')) {
    const hint = event.target.form.querySelector('#network-hint');
    hint.textContent = event.target.selectedOptions[0]?.dataset.hint ?? '';
  }
});

document.addEventListener('submit',event => {
  const form = event.target;
  const action = form.dataset.form;
  if (!action) return;
  event.preventDefault();
  const fields = new FormData(form);
  if (action === 'manx-custom') confirmTopup(fields.get('toman'),true);
  if (action === 'request-submit') void submitRequestForm(form,fields);
  if (action === 'join') void play('join',{ code:parseInvite(fields.get('code')) });
  if (action === 'queue') void play('queue',{ level:state.level });
  if (action === 'edit') void run('edit',{ field:form.dataset.field,value:fields.get('value') },setProfile);
  if (action === 'feedback') void run('feedback',{ message:fields.get('message') },() => {
    closeSheet();
    showToast('بازخورد ثبت شد.');
  });
  if (action === 'search') void run('search',{ query:fields.get('query') },data => {
    const result = sheetContent.querySelector('#friend-result');
    if (!result) return;
    for (const error of sheetContent.querySelectorAll('[data-sheet-error]')) error.remove();
    result.innerHTML = '<div class="row"><strong class="title">'+text(data.friend.name)+'</strong>'+
      sheetButton('ارسال دعوت','invite','data-player-id="'+data.friend.id+'"')+'</div>';
  });
});

tg?.ready();
tg?.expand();
tg?.BackButton?.onClick(() => {
  if (sheet.open) closeSheet();
  else if (state.screen !== 'lobby') openScreen('lobby');
});
if (tg?.isVersionAtLeast?.('6.9')) {
  tg.setHeaderColor('#17110f');
  tg.setBackgroundColor('#100d0b');
}
document.addEventListener('visibilitychange',() => {
  if (document.hidden) stopPresence(); else startPresence();
  schedulePoll(100);
});
window.addEventListener('pagehide',stopPresence);
window.addEventListener('pageshow',startPresence);
if (tg?.isVersionAtLeast?.('8.0')) {
  tg.onEvent('activated',() => { startPresence(); schedulePoll(100); });
  tg.onEvent('deactivated',() => { stopPresence(); clearTimeout(pollTimer); });
}
window.addEventListener('resize',() => {
  clearTimeout(viewportTimer);
  viewportTimer = setTimeout(() => {
    if (document.body.hasAttribute('data-playing')) syncGameViewport(true);
  },170);
});
setInterval(updateClocks,1000);
void boot();
