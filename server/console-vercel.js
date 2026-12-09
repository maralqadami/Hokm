import { unixTime } from './core.js';
import { consoleHttp } from './console-http.js';
import { catalogImage } from './catalog.js';
import { json, readJson } from './http.js';
import { starSettings } from './stars.js';
import { ensureControl, ensureLooks, ensureRequests, gameDb, readInstallation } from './storage.js';

async function installed(runtime) {
  const client = runtime.database();
  if (!client || !runtime.origin || !runtime.botId) return null;
  const config = await readInstallation(client,runtime.botId,runtime.origin);
  if (!config?.connected_at) return null;
  await ensureLooks(client);
  await ensureRequests(client);
  await ensureControl(client);
  return gameDb(client);
}

export async function consoleApi(request,runtime) {
  try {
    const db = await installed(runtime);
    const stars = starSettings(runtime.starPrices,runtime.starSupport,runtime.telegram,runtime.origin);
    return await consoleHttp(request,{db,key:runtime.adminKey,origin:runtime.origin,readJson,now:unixTime(),stars});
  } catch (error) {
    console.error('Hokm console',error?.code ?? error?.name ?? 'Error');
    return json({error:'آماده‌سازی پنل کامل نشد. وضعیت نصب را بررسی کن.'},503);
  }
}

export async function lookArtApi(request,runtime) {
  if (!['GET','HEAD'].includes(request.method)) return new Response(null,{status:405});
  try {
    const db = await installed(runtime);
    return db ? await catalogImage(db,request) : new Response(null,{status:404});
  } catch {
    return new Response(null,{status:503});
  }
}
