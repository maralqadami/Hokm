import { periodStart, periodTitle, stamp, shortText } from './core.js';
import { onlineWhere, presenceWindow } from './presence.js';
import { wholeNumber } from '../public/mini/requests.js';
import { modes, playerName } from './tables.js';
import { GameError } from './game.js';

const pageSize = 30;
const page = input => Math.max(0,Math.min(10000,(wholeNumber(input.page) ?? 1)-1));
const ago = (now,joined) => stamp(joined || now);

function player(row,now) {
  const games = row.wins+row.losses;
  return {id:row.id,name:playerName(row),alias:row.alias,username:row.telegram_username,online:Boolean(row.online),
    wins:row.wins,losses:row.losses,rate:games ? Math.round(row.wins/games*100) : null,
    seen:ago(now,row.last_seen ?? row.active_at),joined:stamp(row.created_at)};
}

const playerStats = `(SELECT COUNT(*) FROM results r WHERE r.user_id=u.id AND r.won=1) wins,
  (SELECT COUNT(*) FROM results r WHERE r.user_id=u.id AND r.won=0) losses,
  (SELECT MAX(p.seen_at) FROM hokm_presence p WHERE p.user_id=u.id) last_seen`;

export async function players(db,input,now) {
  const find = shortText(input.search,70).replace(/^@/,'').toLowerCase();
  const search = '%'+find.replace(/[\\%_]/g,'\\$&')+'%';
  const status = input.status==='online' ? 1 : input.status==='offline' ? 0 : -1;
  const sort = input.sort==='wins' ? 'wins DESC,losses ASC,active_at DESC' : 'online DESC,COALESCE(last_seen,active_at) DESC';
  const current = page(input);
  const rows = await db.all(`SELECT * FROM (SELECT u.*, ${playerStats},
    ${onlineWhere('u','?')} online FROM users u WHERE NOT ? OR LOWER(u.name) LIKE ? ESCAPE '\\'
    OR LOWER(u.nickname) LIKE ? ESCAPE '\\' OR LOWER(u.alias) LIKE ? ESCAPE '\\'
    OR LOWER(u.telegram_username) LIKE ? ESCAPE '\\' OR CAST(u.id AS TEXT)=?)
    WHERE (?=-1 OR online=?) ORDER BY ${sort},id DESC LIMIT ? OFFSET ?`,
    now-presenceWindow,Boolean(find) ? 1 : 0,search,search,search,search,find,status,status,pageSize+1,pageSize*current);
  return {players:rows.slice(0,pageSize).map(row=>player(row,now)),hasMore:rows.length>pageSize,page:current+1};
}

export async function playerDetail(db,input,now) {
  const id = wholeNumber(input.id);
  const row = id ? await db.one(`SELECT u.*,${playerStats},${onlineWhere('u','?')} online FROM users u WHERE u.id=?`,
    now-presenceWindow,id) : null;
  if (!row) throw new GameError('بازیکن پیدا نشد.');
  const [results,sessions,requests] = await Promise.all([
    db.all(`SELECT r.won,r.finished_at,r.game_id,g.mode FROM results r JOIN games g ON g.id=r.game_id
      WHERE r.user_id=? ORDER BY r.finished_at DESC,r.game_id DESC LIMIT 25`,id),
    db.all('SELECT joined_at,seen_at,left_at FROM hokm_presence WHERE user_id=? ORDER BY seen_at DESC LIMIT 20',id),
    db.all('SELECT kind,status,COUNT(*) n FROM hokx_requests WHERE user_id=? GROUP BY kind,status',id),
  ]);
  return {player:player(row,now),results:results.map(r=>({win:Boolean(r.won),date:stamp(r.finished_at),mode:modes[r.mode],gameId:r.game_id})),
    sessions:sessions.map(p=>({joined:stamp(p.joined_at),left:p.left_at ? stamp(p.left_at)
      : p.seen_at+presenceWindow<now ? stamp(p.seen_at+presenceWindow) : null, inferred:!p.left_at && p.seen_at+presenceWindow<now})),
    requests};
}

export async function dashboard(db,now) {
  const [counts,events,winning,days] = await Promise.all([
    db.one(`SELECT (SELECT COUNT(*) FROM users) total,(SELECT COUNT(DISTINCT user_id) FROM hokm_presence
      WHERE left_at IS NULL AND seen_at>=?) online,(SELECT COUNT(*) FROM games WHERE status='active') games,
      (SELECT COUNT(*) FROM queue WHERE joined_at>?) queued,
      (SELECT COUNT(*) FROM hokx_requests WHERE status IN ('pending','review')) requests`,now-presenceWindow,now-720),
    db.all(`SELECT e.*,COALESCE(NULLIF(u.nickname,''),u.name) player FROM (
      SELECT user_id,joined_at at,'join' event FROM hokm_presence WHERE joined_at>?
      UNION ALL SELECT user_id,COALESCE(left_at,seen_at+?) at,CASE WHEN left_at IS NULL THEN 'timeout' ELSE 'leave' END event
      FROM hokm_presence WHERE seen_at>? AND (left_at IS NOT NULL OR seen_at+?<?)
    ) e JOIN users u ON u.id=e.user_id ORDER BY e.at DESC LIMIT 24`,
      now-86400,presenceWindow,now-86400,presenceWindow,now),
    db.all(`SELECT u.id,COALESCE(NULLIF(u.nickname,''),u.name) name,SUM(r.won) wins,COUNT(*) games
      FROM results r JOIN users u ON u.id=r.user_id WHERE r.ranked=1 GROUP BY u.id ORDER BY wins DESC,games ASC LIMIT 8`),
    db.all(`SELECT day,COUNT(*) rounds FROM results WHERE finished_at>=? GROUP BY day ORDER BY day`,now-86400*13),
  ]);
  return {counts:{...counts,offline:counts.total-counts.online},events:events.map(e=>({...e,date:stamp(e.at)})),
    winning,activity:days.map(row=>({day:periodTitle('day',row.day),rounds:row.rounds})),at:stamp(now)};
}

function gameView(game,people) {
  const state = game.state ? JSON.parse(game.state) : null;
  return {id:game.id,mode:game.mode,status:game.status,created:stamp(game.created_at),deadline:game.due_at,
    phase:state?.phase ?? null,round:state?.round ?? null,turn:state?.turn ?? null,ruler:state?.ruler ?? null,
    trump:state?.trump ?? null,score:state?.score ?? [0,0],tricks:state?.tricks ?? [0,0],
    trick:state?.trick ?? [],version:state?.v ?? null,winner:state?.winner ?? null,
    players:people.map(p=>({seat:p.seat,userId:p.user_id,name:p.user_id===null ? 'هم‌بازی '+(p.seat+1) : p.player})),
    events:(state?.events ?? []).slice(-12).map(e=>({
      type:e.type,seq:e.seq,seat:e.seat,card:e.card,winner:e.winner,round:e.round,suit:e.suit,team:e.team,
    })),
  };
}

export async function liveGames(db,input) {
  const id = wholeNumber(input.id);
  const current = page(input);
  const games = id ? await db.all('SELECT * FROM games WHERE id=?',id)
    : await db.all(`SELECT * FROM games WHERE (?=1 AND status IN ('ended','cancelled')) OR
        (?=0 AND status IN ('waiting','active'))
      ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?`,
      Number(input.finished===true),Number(input.finished===true),pageSize+1,current*pageSize);
  const shown = games.slice(0,pageSize);
  if (!shown.length) return {games:[],page:current+1,hasMore:false};
  const people = await db.all(`SELECT s.game_id,s.seat,s.user_id,COALESCE(NULLIF(u.nickname,''),u.name) player
    FROM seats s LEFT JOIN users u ON u.id=s.user_id WHERE s.game_id IN (${shown.map(()=>'?').join(',')})
    ORDER BY s.seat`,...shown.map(game=>game.id));
  return {games:shown.map(game=>gameView(game,people.filter(p=>p.game_id===game.id))),
    page:current+1,hasMore:games.length>pageSize};
}

const precision = 18;
const divisor = 10n**BigInt(precision);
function fixed(value) {
  const [whole,fraction=''] = String(value).split('.');
  return BigInt(whole)*divisor+BigInt(fraction.padEnd(precision,'0'));
}
function decimal(value) {
  const fraction = String(value%divisor).padStart(precision,'0').replace(/0+$/,'');
  return String(value/divisor)+(fraction ? '.'+fraction : '');
}

export async function finances(db,input,now) {
  const length = [7,30,90].includes(input.days) ? input.days : 30;
  const start = periodStart('day',now)-86400*(length-1);
  const [manual,stars] = await Promise.all([
    db.all(`SELECT m.*,h.reference,h.kind,h.user_id FROM hokm_cash_entries m
      JOIN hokx_requests h ON h.id=m.request_id WHERE m.recorded_at>=? ORDER BY m.recorded_at DESC`,start),
    db.all(`SELECT o.stars,r.received_at,r.refunded_at FROM hokx_skin_receipts r JOIN hokx_skin_orders o ON o.id=r.order_id
      WHERE r.received_at>=? OR r.refunded_at>=?`,start,start),
  ]);
  const buckets = new Map();
  function add(currency,dir,value,time) {
    if (!time || time<start) return;
    if (!buckets.has(currency)) buckets.set(currency,Array.from({length},()=>({in:0n,out:0n})));
    const index = Math.min(length-1,Math.floor((time-start)/86400));
    buckets.get(currency)[index][dir]+=fixed(value);
  }
  for (const row of manual) add(row.currency,row.direction,row.amount,row.recorded_at);
  for (const row of stars) {
    add('XTR','in',row.stars,row.received_at);
    add('XTR','out',row.stars,row.refunded_at);
  }
  return {
    series:[...buckets].map(([currency,values])=>({
      currency,in:decimal(values.reduce((sum,value)=>sum+value.in,0n)),out:decimal(values.reduce((sum,value)=>sum+value.out,0n)),
      values:values.map((value,i)=>({label:periodTitle('day',start+i*86400),in:decimal(value.in),out:decimal(value.out)})),
    })),
    entries:manual.slice(0,50).map(row=>({...row,date:stamp(row.recorded_at)})),
  };
}
