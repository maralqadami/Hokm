import { periodNames, periodStart, periodTitle, shortText, stamp } from './core.js';
import { canRulerRedeal, GameError, legalCards, voteOpen } from './game.js';
import { changePlayerField, findPlayer, registerPlayer, validUserId } from './player.js';
import { modes, playerName, Tables } from './tables.js';
import { builtInLook, lookArt, safeAvatar } from '../public/mini/looks.js';
import { chooseLook, readAppearance, storeLooks } from './appearance.js';
import { createSkinInvoice } from './stars.js';
import { inboxRequests, networks, playerRequests, requestReviewer, reviewRequest, submitRequest } from './requests.js';
import { leavePresence, touchPresence } from './presence.js';

const inviteCode = /^[a-f0-9]{12}$/;
const moveNames = new Set(['cut','trump','card','redeal','vote','bam','resign']);
const tableActions = new Set(['queue','unqueue','practice','room','join','leave','move','invite']);
const encoder = new TextEncoder();
const hmac = { name:'HMAC', hash:'SHA-256' };

export class MiniAppError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export async function verifyMiniUser(initData, token, now) {
  const invalid = () => new MiniAppError(401,'برای ادامه، میز حکم را دوباره از تلگرام باز کن.');
  if (typeof initData !== 'string' || !initData || initData.length > 12000) {
    throw invalid();
  }
  const data = new URLSearchParams(initData);
  const fields = [...data.keys()];
  if (new Set(fields).size !== fields.length || fields.some(key => !/^[a-z][a-z0-9_]*$/.test(key))) {
    throw invalid();
  }
  const hash = data.get('hash');
  if (!hash || !/^[a-f0-9]{64}$/.test(hash)) throw invalid();
  data.delete('hash');
  data.sort();
  const check = [...data].map(([key,value]) => key+'='+value).join('\n');
  const key = await crypto.subtle.importKey('raw',encoder.encode('WebAppData'),hmac,false,['sign']);
  const secret = await crypto.subtle.sign('HMAC',key,encoder.encode(token));
  const verifyKey = await crypto.subtle.importKey('raw',secret,hmac,false,['verify']);
  const signature = Uint8Array.from(hash.match(/../g),part => Number.parseInt(part,16));
  if (!await crypto.subtle.verify('HMAC',verifyKey,signature,encoder.encode(check))) throw invalid();
  const date = data.get('auth_date') ?? '';
  const age = now-Number(date);
  if (!/^\d{1,12}$/.test(date) || age < -90 || age > 86400) throw invalid();
  let user;
  try {
    user = JSON.parse(data.get('user'));
  } catch {
    throw invalid();
  }
  if (!validUserId(user?.id) || user.is_bot) throw invalid();
  return user;
}

async function playerSummary(db,user) {
  return { name:playerName(user),nickname:user.nickname,alias:user.alias,bio:user.bio,...await readAppearance(db,user) };
}

function playerFace(row) {
  const sku = row.avatar_sku ?? 'avatar-'+safeAvatar(row.avatar);
  return {avatar:row.has_image ? safeAvatar(sku) : safeAvatar(builtInLook(sku)?.id ?? row.avatar),
    avatarArt:row.has_image ? lookArt(sku,row.image_revision) : null};
}

async function tableState(tables, game, userId) {
  if (!game) return null;
  const members = await tables.members(game.id);
  const me = members.find(row => row.user_id === userId);
  if (!me) return null;
  const state = game.state ? JSON.parse(game.state) : null;
  const table = {
    id:game.id, mode:game.mode, status:game.status, dueAt:game.due_at,
    seat:me.seat, owner:game.owner_id === userId,
    players:members.map(row => ({
      seat:row.seat, name:row.user_id === null ? 'ربات '+(row.seat+1) : playerName(row),
      bot:row.user_id === null, ...(row.user_id === null ? {avatar:row.seat} : playerFace(row)),
    })),
  };
  if (game.status === 'waiting') table.code = game.code;
  if (!state) return table;
  const myTurn = game.status === 'active' && state.turn === me.seat;
  const cards = state.phase === 'ended' ? [] : state.hands[me.seat];
  const hand = [...cards].sort((a,b) => a-b);
  return {
    ...table, phase:state.phase, turn:state.turn, ruler:state.ruler, trump:state.trump,
    score:state.score, tricks:state.tricks, trick:state.trick, lastTrick:state.lastTrick ?? null,
    events:state.events ?? [], level:state.level ?? null,
    round:state.round, version:state.v, notice:state.notice, winner:state.winner, reason:state.reason,
    hand, firstHand:cards.slice(0,5).sort((a,b) => a-b),
    legal:myTurn && state.phase === 'play' ? legalCards(state,me.seat) : [],
    redeal:myTurn && canRulerRedeal(state),
    vote:game.status === 'active' && voteOpen(state) && !state.votes.includes(me.seat),
  };
}

async function snapshot(db, tables, userId, gameId) {
  let game = await tables.current(userId);
  if (!game && validUserId(gameId)) {
    game = await db.one('SELECT g.* FROM games g JOIN seats s ON s.game_id=g.id WHERE g.id=? AND s.user_id=?',
      gameId,userId);
  }
  return {
    table:await tableState(tables,game,userId),
    queue:game ? null : await tables.queued(userId),
    now:tables.now,
  };
}

async function profile(db, user, stars, reviewers, now) {
  const stats = await db.one('SELECT COALESCE(SUM(won),0) wins,COALESCE(SUM(1-won),0) losses FROM results WHERE user_id=?',user.id);
  const rows = await db.all('SELECT r.won,r.finished_at,g.mode FROM results r JOIN games g ON g.id=r.game_id '+
    'WHERE r.user_id=? ORDER BY r.finished_at DESC,r.game_id DESC LIMIT 10',user.id);
  const looks = await storeLooks(db,user,stars,now);
  return {
    user:{name:playerName(user),nickname:user.nickname,alias:user.alias,bio:user.bio,...looks.appearance},stats,looks,
    playerId:user.id, requestReviewer:requestReviewer(user.id,reviewers),
    styles:looks.items.filter(item => item.type==='table' && item.owned).map(({sku,name}) => ({sku,name})),
    history:rows.map(row => ({ won:Boolean(row.won),mode:modes[row.mode],date:stamp(row.finished_at) })),
  };
}

async function board(tables, input, userId) {
  const kind = typeof input.period === 'string' && Object.hasOwn(periodNames,input.period) ? input.period : 'day';
  let boundary = periodStart(kind,tables.now);
  if (input.previous === true) boundary = periodStart(kind,boundary-1);
  const rows = await tables.board(kind,boundary);
  const [mine] = await tables.board(kind,boundary,userId,1);
  return {
    date:periodTitle(kind,boundary), myRank:mine?.position ?? null,
    rows:rows.map(row => ({
      name:playerName(row),rank:row.position,wins:row.wins,losses:row.losses,mine:row.user_id === userId,...playerFace(row),
    })),
  };
}

async function friends(db, userId, now) {
  const rows = await db.all("SELECT g.code,u.name,u.nickname FROM invites i JOIN games g ON g.id=i.game_id "+
    "JOIN users u ON u.id=i.from_id WHERE i.user_id=? AND g.status='waiting' AND g.due_at>? ORDER BY i.created_at DESC LIMIT 5",
    userId,now);
  return { invites:rows.map(row => ({ name:playerName(row),code:row.code })) };
}

async function tableAction(tables, name, input, id) {
  await tables.expire(id);
  await tables.change(async write => {
    switch (name) {
      case 'queue': return tables.queue(write,id,input.level ?? 25);
      case 'unqueue': write('DELETE FROM queue WHERE user_id=?',id); return;
      case 'practice': return tables.practice(write,id);
      case 'room': return tables.openRoom(write,id);
      case 'join': {
        const code = typeof input.code === 'string' ? input.code.trim().toLowerCase() : '';
        if (!inviteCode.test(code)) throw new GameError('کد دعوت باید ۱۲ نویسه باشد.');
        return tables.joinRoom(write,id,code);
      }
      case 'leave': return tables.leaveWaiting(write,input.gameId,id);
      case 'move':
        if (!validUserId(input.gameId) || !validUserId(input.version) || !moveNames.has(input.move) ||
            !Number.isInteger(input.value) || input.value < 0 || input.value > 51) {
          throw new GameError('حرکت بازی معتبر نیست.');
        }
        return tables.act(write,id,input.gameId,input.version,input.move,input.value);
      case 'invite':
        if (!validUserId(input.playerId)) throw new GameError('بازیکن پیدا نشد.');
        return tables.invite(write,id,input.playerId);
    }
  });
  return snapshot(tables.db,tables,id,name === 'move' ? input.gameId : null);
}

export async function miniAction({ db, bot, now, identity, stars, reviewers }, input) {
  const name = input.action;
  const tables = new Tables(db,now);
  const id = identity.id;
  if (name === 'init') {
    const user = await registerPlayer(db,identity,now);
    await touchPresence(db,id,input.session,now);
    await tables.expire(id);
    return { user:await playerSummary(db,user),bot,...await snapshot(db,tables,id,null) };
  }
  if (name === 'state') {
    await tables.expire(id);
    return snapshot(db,tables,id,input.gameId);
  }
  if (name === 'rank') return board(tables,input,id);
  if (name === 'friends') return friends(db,id,now);
  if (name === 'search') {
    if (typeof input.query !== 'string') throw new MiniAppError(400,'نام کاربری یا شناسهٔ دوستت را وارد کن.');
    const person = await findPlayer(db,input.query);
    if (!person || person.id === id) throw new GameError('بازیکن پیدا نشد. دوستت یک بار میز حکم را باز کند.');
    return { friend:{ id:person.id,name:playerName(person),alias:person.alias } };
  }
  const user = await db.one('SELECT * FROM users WHERE id=?',id);
  if (!user) throw new MiniAppError(401,'میز حکم را دوباره از تلگرام باز کن.');
  if (tableActions.has(name)) return tableAction(tables,name,input,id);
  if (name === 'presence') {
    if (input.leave===true) return leavePresence(db,id,input.session,now);
    await touchPresence(db,id,input.session,now);
    return {ok:true};
  }
  if (name === 'profile') return profile(db,user,stars,reviewers,now);
  if (name === 'store') {
    const looks = await storeLooks(db,user,stars,now);
    return { user:{name:playerName(user),nickname:user.nickname,alias:user.alias,bio:user.bio,...looks.appearance},looks };
  }
  if (name === 'buy-look') return createSkinInvoice(db,id,input.sku,stars,now);
  if (name === 'request-submit') return submitRequest(db,id,input,now);
  if (name === 'request-list') return playerRequests(db,id,input);
  if (name === 'request-networks') return {networks:await networks(db)};
  if (name === 'request-inbox' || name === 'request-review') {
    if (!requestReviewer(id,reviewers)) throw new MiniAppError(403,'صندوق درخواست‌ها فقط برای پشتیبانی است.');
    return name === 'request-inbox' ? inboxRequests(db,input) : reviewRequest(db,id,input,now);
  }
  if (name === 'feedback') {
    if (typeof input.message !== 'string') throw new MiniAppError(400,'متن بازخورد را بنویس.');
    const content = shortText(input.message,700);
    if ([...content].length < 4) throw new GameError('چند کلمه بیشتر دربارهٔ موضوع بنویس.');
    await db.run("INSERT INTO feedback(kind,message,created_at) VALUES('feedback',?,?)",content,now);
    return { saved:true };
  }
  if (name === 'edit') {
    try {
      await changePlayerField(db,id,input.field,input.value);
    } catch (error) {
      if (String(error?.message).includes('users.alias')) throw new GameError('این نام کاربری گرفته شده.');
      throw error;
    }
  } else if (name === 'theme' || name === 'choose-look') {
    await chooseLook(db,id,{type:name==='theme' ? 'table' : input.type,sku:input.sku});
  } else throw new MiniAppError(400,'این درخواست در میز حکم شناخته نشد.');
  return profile(db,await db.one('SELECT * FROM users WHERE id=?',id),stars,reviewers,now);
}
