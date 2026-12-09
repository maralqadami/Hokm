import { GameError } from './game.js';

export const presenceWindow = 65;
export const sessionFormat = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
export const onlineWhere = (alias,where) =>
  `EXISTS (SELECT 1 FROM hokm_presence p WHERE p.user_id=${alias}.id AND p.left_at IS NULL AND p.seen_at>=${where})`;

export async function touchPresence(db,id,session,now) {
  if (typeof session!=='string' || !sessionFormat.test(session)) return;
  await db.run(`INSERT INTO hokm_presence(session,user_id,joined_at,seen_at)
    VALUES(?,?,?,?) ON CONFLICT(session) DO UPDATE SET seen_at=excluded.seen_at,
      joined_at=CASE WHEN hokm_presence.seen_at < ? OR hokm_presence.left_at IS NOT NULL
        THEN excluded.joined_at ELSE hokm_presence.joined_at END,left_at=NULL
    WHERE hokm_presence.user_id=excluded.user_id
      AND (hokm_presence.seen_at<=? OR hokm_presence.left_at IS NOT NULL)`,
    session,id,now,now,now-presenceWindow,now-12);
  if (now%97===0) await db.run('DELETE FROM hokm_presence WHERE seen_at<?',now-86400*90).catch(()=>{});
}

export async function leavePresence(db,id,session,now) {
  if (typeof session!=='string' || !sessionFormat.test(session)) throw new GameError('نشست بازیکن معتبر نیست.');
  await db.run('UPDATE hokm_presence SET left_at=? WHERE session=? AND user_id=? AND left_at IS NULL',now,session,id);
  return {ok:true};
}
