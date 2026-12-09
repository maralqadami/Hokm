import { nonce, periodNames, periodStart } from './core.js';
import { finishGame, GameError, playAction, runBots, startGame, voteRedeal } from './game.js';

export const modes = { ranked: 'رقابتی', private: 'خصوصی', practice: 'تمرینی' };
export const playerName = profile => profile.nickname || profile.name || 'بازیکن';
const turnSeconds = 300;
const queueSeconds = 720;
const roomSeconds = 3600;

export class Db {
  constructor(binding) { this.binding = binding; }
  prepare(sql, ...args) { return this.binding.prepare(sql).bind(...args); }
  async all(sql, ...args) { return (await this.prepare(sql, ...args).all()).results; }
  one(sql, ...args) { return this.prepare(sql, ...args).first(); }
  async scalar(sql, ...args) {
    const row = await this.one(sql, ...args);
    return row ? Object.values(row)[0] : null;
  }
  async run(sql, ...args) { return (await this.prepare(sql, ...args).run()).meta.changes; }
}

export class Tables {
  constructor(db, now) {
    this.db = db;
    this.now = now;
  }

  // D1 batches commit or roll back together. The CHECK rolls back a stale plan
  // if any other request committed a game change while this one was reading.
  async change(plan) {
    const db = this.db;
    for (let attempt = 0; attempt < 8; attempt++) {
      const version = await db.scalar('SELECT value FROM game_version WHERE id=1');
      const writes = [];
      const write = (sql, ...args) => writes.push(db.prepare(sql, ...args));
      const result = await plan(write);
      if (!writes.length) return result;
      try {
        await db.binding.batch([
          db.prepare('UPDATE game_version SET value=value+1 WHERE id=1 AND value=?', version),
          db.prepare('INSERT INTO game_write_guard VALUES(1,changes())'),
          db.prepare('DELETE FROM game_write_guard WHERE id=1'),
          ...writes,
        ]);
        return result;
      } catch (error) {
        if (!String(error?.message).includes('game_version_matches')) throw error;
        await new Promise(resolve => setTimeout(resolve, 3 * attempt + Math.random() * 18));
      }
    }
    throw new GameError('میز در حال به‌روزرسانی است. دوباره تلاش کن.');
  }

  current(user) {
    return this.db.one(`SELECT g.* FROM games g JOIN seats s ON s.game_id=g.id
      WHERE s.user_id=? AND g.status IN ('waiting','active') ORDER BY g.created_at DESC LIMIT 1`, user);
  }

  members(game) {
    return this.db.all(`SELECT s.*,u.name,u.nickname,u.alias,a.avatar,f.sku avatar_sku,
      c.updated_at image_revision,c.image IS NOT NULL has_image FROM seats s
      LEFT JOIN users u ON u.id=s.user_id LEFT JOIN hokx_appearance a ON a.user_id=u.id
      LEFT JOIN hokm_avatar_selection f ON f.user_id=u.id LEFT JOIN hokm_catalog c ON c.sku=COALESCE(f.sku,'avatar-'||COALESCE(a.avatar,0))
      WHERE s.game_id=? ORDER BY s.seat`, game);
  }

  async queued(user) {
    const start = this.now - queueSeconds;
    const row = await this.db.one(`SELECT q.joined_at,q.level,
      (SELECT COUNT(*) FROM queue WHERE joined_at>? AND level=q.level) count
      FROM queue q WHERE q.user_id=? AND q.joined_at>?`, start, user, start);
    return row ? { count: row.count, level: row.level, expiresAt: row.joined_at + queueSeconds } : null;
  }

  async available(user) {
    if (await this.current(user)) throw new GameError('یک میز باز داری. از «میز من» ادامه بده.');
  }

  async queue(write, user, level) {
    if (!Number.isInteger(level) || level < 25 || level > 1000 || level % 25 !== 0) {
      throw new GameError('ردهٔ معتبر میز را انتخاب کن.');
    }
    await this.available(user);
    const start = this.now - queueSeconds;
    const existing = await this.db.one('SELECT joined_at,level FROM queue WHERE user_id=? AND joined_at>?', user, start);
    const joined = existing?.level === level ? existing.joined_at : this.now;
    const others = await this.db.all(`SELECT user_id,joined_at FROM queue WHERE user_id<>?
      AND level=? AND joined_at>? ORDER BY joined_at,user_id LIMIT 4`, user, level, start);
    write(`INSERT INTO queue(user_id,joined_at,level) VALUES(?,?,?) ON CONFLICT(user_id)
      DO UPDATE SET joined_at=excluded.joined_at,level=excluded.level`, user, joined, level);
    others.push({ user_id: user, joined_at: joined });
    if (others.length >= 4) {
      others.sort((a,b) => a.joined_at - b.joined_at || a.user_id - b.user_id);
      this.activate(write, this.insert(write, 'ranked', null, null), others.slice(0,4).map(row => row.user_id), level);
    }
  }

  insert(write, mode, owner, code) {
    const id = Number.parseInt(nonce(6),16) + 1;
    write(`INSERT INTO games(id,mode,status,owner_id,code,created_at,due_at)
      VALUES(?,?,'waiting',?,?,?,?)`, id, mode, owner, code, this.now, this.now + roomSeconds);
    return id;
  }

  activate(write, id, users, level = null) {
    const { seats, state } = startGame(users);
    state.level = level;
    runBots(state,seats);
    write('DELETE FROM seats WHERE game_id=?', id);
    for (const [seat,user] of seats.entries()) {
      write('INSERT INTO seats(game_id,seat,user_id) VALUES(?,?,?)', id, seat, user);
      if (user !== null) write('DELETE FROM queue WHERE user_id=?', user);
    }
    write("UPDATE games SET status='active',state=?,due_at=? WHERE id=?",
      JSON.stringify(state), this.now + turnSeconds, id);
  }

  async practice(write, user) {
    await this.available(user);
    const id = this.insert(write, 'practice', user, null);
    this.activate(write, id, [user,null,null,null]);
  }

  async openRoom(write, user) {
    const existing = await this.current(user);
    if (existing?.status === 'waiting' && existing.mode === 'private') return existing.id;
    if (existing) throw new GameError('یک میز باز داری. از «میز من» ادامه بده.');
    const id = this.insert(write, 'private', user, nonce(6));
    write('DELETE FROM queue WHERE user_id=?', user);
    write('INSERT INTO seats(game_id,seat,user_id) VALUES(?,0,?)', id, user);
    return id;
  }

  async joinRoom(write, user, code) {
    const game = await this.db.one("SELECT * FROM games WHERE status='waiting' AND code=? AND due_at>?", code, this.now);
    if (!game) throw new GameError('این دعوت معتبر نیست یا میز پر شده.');
    const current = await this.current(user);
    if (current?.id === game.id) return;
    if (current) throw new GameError('یک میز باز داری. از «میز من» ادامه بده.');
    const players = await this.members(game.id);
    const free = [0,1,2,3].filter(seat => !players.some(player => player.seat === seat));
    if (!free.length) throw new GameError('این میز پر شده است.');
    write('DELETE FROM queue WHERE user_id=?', user);
    if (free.length === 1) this.activate(write, game.id, [...players.map(row => row.user_id), user]);
    else write('INSERT INTO seats(game_id,seat,user_id) VALUES(?,?,?)', game.id, free[0], user);
  }

  async invite(write, from, user) {
    if (from === user) throw new GameError('این پروفایل خودت است.');
    if (!await this.db.scalar('SELECT 1 FROM users WHERE id=?', user)) throw new GameError('بازیکن پیدا نشد.');
    if (await this.db.scalar('SELECT COUNT(*) FROM invites WHERE from_id=? AND created_at>?', from, this.now - 300) >= 5) {
      throw new GameError('تا چند دقیقه دیگر دوباره دعوت بفرست.');
    }
    const game = await this.openRoom(write, from);
    if (await this.db.scalar('SELECT 1 FROM invites WHERE game_id=? AND user_id=?', game, user)) {
      throw new GameError('قبلاً دعوت این میز برای این بازیکن ارسال شده.');
    }
    write('INSERT INTO invites VALUES(?,?,?,?)', game, from, user, this.now);
  }

  async leaveWaiting(write, game, user) {
    const current = await this.current(user);
    if (current?.status !== 'waiting' || current.id !== game) throw new GameError('این میز انتظار دیگر در دسترس نیست.');
    if (current.owner_id === user) this.cancel(write, game);
    else write('DELETE FROM seats WHERE game_id=? AND user_id=?', game, user);
  }

  cancel(write, id) {
    write("UPDATE games SET status='cancelled',due_at=NULL,ended_at=? WHERE id=?", this.now, id);
  }

  async expire(user) {
    const first = await this.current(user);
    if (!first?.due_at || first.due_at > this.now) return;
    await this.change(async write => {
      const game = await this.current(user);
      if (!game?.due_at || game.due_at > this.now) return;
      if (game.status === 'waiting') return this.cancel(write, game.id);
      const state = JSON.parse(game.state);
      const seats = (await this.members(game.id)).map(row => row.user_id);
      if (state.phase === 'bam') {
        playAction(state,state.turn,'bam',0);
        runBots(state,seats);
      } else finishGame(state, 1 - state.turn % 2, 'timeout');
      this.save(write, game, state, seats);
    });
  }

  async act(write, actor, gameId, version, action, value) {
    const game = await this.current(actor);
    if (!game || game.id !== gameId || game.status !== 'active') throw new GameError('این میز دیگر فعال نیست.');
    if (game.due_at <= this.now) throw new GameError('زمان این نوبت تمام شده. میز را دوباره باز کن.');
    const seats = (await this.members(gameId)).map(row => row.user_id);
    const seat = seats.indexOf(actor);
    const state = JSON.parse(game.state);
    if (action === 'vote') {
      if (version !== state.round) throw new GameError('این رأی برای دست قبلی بود.');
      const before = state.v;
      voteRedeal(state,seat);
      if (before !== state.v) runBots(state,seats);
      this.save(write, game,state,seats,before !== state.v);
      return;
    }
    if (version !== state.v) throw new GameError('میز به‌روز شد. دوباره حرکتت را انتخاب کن.');
    if (action === 'resign') finishGame(state, 1 - seat % 2, 'resign');
    else {
      playAction(state,seat,action,value);
      runBots(state,seats);
    }
    this.save(write, game, state, seats);
  }

  save(write, game, state, seats, progress = true) {
    if (state.phase !== 'ended') {
      const due = progress ? this.now + turnSeconds : game.due_at;
      write('UPDATE games SET state=?,due_at=? WHERE id=?', JSON.stringify(state), due, game.id);
      return;
    }
    write("UPDATE games SET status='ended',state=?,ended_at=?,due_at=NULL WHERE id=?", JSON.stringify(state), this.now, game.id);
    if (game.mode === 'practice' || state.winner === null) return;
    const ranked = Number(game.mode === 'ranked' && ['score','bam'].includes(state.reason));
    const keys = Object.keys(periodNames).map(type => periodStart(type,this.now));
    for (const [seat,user] of seats.entries()) {
      write('INSERT INTO results VALUES(?,?,?,?,?,?,?,?)', game.id,user,Number(seat%2 === state.winner),ranked,this.now,...keys);
    }
  }

  board(kind, boundary, user = null, limit = 10) {
    if (!Object.hasOwn(periodNames,kind)) throw new Error('Invalid leaderboard period');
    const where = user === null ? '' : ' WHERE ranks.user_id=?';
    const args = user === null ? [boundary,limit] : [boundary,user,limit];
    return this.db.all(`WITH stats AS (
      SELECT user_id,SUM(won) wins,SUM(1-won) losses,MIN(CASE WHEN won=1 THEN finished_at END) first_win
      FROM results WHERE ranked=1 AND ${kind}=? GROUP BY user_id),
      ranks AS (SELECT stats.*,ROW_NUMBER() OVER(ORDER BY wins DESC,losses ASC,first_win ASC,user_id ASC) position FROM stats)
      SELECT ranks.*,users.name,users.nickname,a.avatar,f.sku avatar_sku,c.updated_at image_revision,c.image IS NOT NULL has_image
      FROM ranks JOIN users ON users.id=ranks.user_id LEFT JOIN hokx_appearance a ON a.user_id=users.id
        LEFT JOIN hokm_avatar_selection f ON f.user_id=users.id
        LEFT JOIN hokm_catalog c ON c.sku=COALESCE(f.sku,'avatar-'||COALESCE(a.avatar,0))${where} ORDER BY position LIMIT ?`, ...args);
  }
}
