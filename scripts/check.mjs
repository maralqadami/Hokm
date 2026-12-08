import { spawnSync } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

for (const directory of ['api','server','public/mini']) {
  for (const file of await readdir(directory)) {
    if (!file.endsWith('.js')) continue;
    const result = spawnSync(process.execPath,['--check',join(directory,file)],{stdio:'inherit'});
    if (result.status !== 0) process.exit(1);
  }
}
JSON.parse(await readFile('vercel.json','utf8'));
