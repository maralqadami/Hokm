import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Db } from './tables.js';

// The gameplay code uses the same prepared-statement interface as the live D1 app.
export function gameDb(client) {
  const binding = {
    prepare(sql) {
      return { bind(...args) {
        const query = { sql,args };
        return {
          query,
          async first() { return (await client.execute(query)).rows[0] ?? null; },
          async all() { return { results:(await client.execute(query)).rows }; },
          async run() { return { meta:{ changes:(await client.execute(query)).rowsAffected } }; },
        };
      }};
    },
    batch(statements) { return client.batch(statements.map(item => item.query),'write'); },
  };
  return new Db(binding);
}

export async function readInstallation(client, botId, origin) {
  try {
    const result = await client.execute({
      sql:'SELECT username,webhook_secret,connected_at FROM hokm_browser_install WHERE bot_id=? AND origin=?',
      args:[botId,origin],
    });
    return result.rows[0] ?? null;
  } catch (error) {
    if (/no such table:\s*(?:main\.)?hokm_browser_install\b/i.test(String(error?.message))) return null;
    throw error;
  }
}

async function readSql(filename) {
  const source = await readFile(join(process.cwd(),'drizzle',filename),'utf8');
  return source.split('--> statement-breakpoint').map(statement => statement.trim()).filter(Boolean);
}

function prepareFeature(filename, table) {
  const migrations = new WeakMap();
  return client => {
    if (migrations.has(client)) return migrations.get(client);
    const ready = (async () => {
      const existing = await client.execute({ sql:"SELECT 1 FROM sqlite_schema WHERE name=? AND type='table'",args:[table] });
      if (!existing.rows.length) await client.batch(await readSql(filename),'write');
    })().catch(error => { migrations.delete(client); throw error; });
    migrations.set(client,ready);
    return ready;
  };
}

export const ensureLooks = prepareFeature('0001_hokx_looks.sql','hokx_skin_receipts');
export const ensureRequests = prepareFeature('0002_hokx_requests.sql','hokx_requests');

const controlSchema = new WeakMap();
export function ensureControl(client) {
  if (controlSchema.has(client)) return controlSchema.get(client);
  const ready = (async ()=>{
    const installed = () => client.execute("SELECT 1 FROM sqlite_schema WHERE name='hokm_presence' AND type='table'");
    if ((await installed()).rows.length) return;
    try { await client.batch(await readSql('0003_hokm_console.sql'),'write'); }
    catch (error) {
      if (!/already exists/i.test(String(error?.message)) || !(await installed()).rows.length) throw error;
    }
  })().catch(error=>{ controlSchema.delete(client); throw error; });
  controlSchema.set(client,ready);
  return ready;
}

export async function migrate(client) {
  const schema = (await Promise.all([
    readSql('0000_hokm.sql'),readSql('0001_hokx_looks.sql'),readSql('0002_hokx_requests.sql'),
  ])).flat();
  for (let attempt=0;attempt<3;attempt++) {
    const [queue, feedback, oldLevels] = await client.batch([
      'PRAGMA table_info(queue)',
      'PRAGMA table_info(feedback)',
      "SELECT name FROM sqlite_schema WHERE type='table' AND name='queue_levels'",
    ],'read');
    const upgrade = [];
    if (queue.rows.length && !queue.rows.some(row => row.name === 'level')) {
      upgrade.push('ALTER TABLE queue ADD COLUMN level INTEGER NOT NULL DEFAULT 25 CHECK(level BETWEEN 25 AND 1000 AND level % 25 = 0)');
      if (oldLevels.rows.length) {
        upgrade.push('UPDATE queue SET level=COALESCE((SELECT level FROM queue_levels WHERE user_id=queue.user_id),25)');
      }
    }
    if (feedback.rows.length && !feedback.rows.some(row => row.name === 'kind')) {
      upgrade.push("ALTER TABLE feedback ADD COLUMN kind TEXT NOT NULL DEFAULT 'feedback'");
    }
    try {
      await client.batch([...upgrade,...schema],'write');
      await ensureControl(client);
      return;
    } catch (error) {
      const collision = /duplicate column name|SQLITE_BUSY|SQLITE_LOCKED/i.test(String(error?.message));
      if (!collision || attempt === 2) throw error;
    }
  }
}
