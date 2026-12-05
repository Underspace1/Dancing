// Appelé par Windows quand on clique un lien dancing://… ou qu'on ouvre un fichier .dancing (voir share.mjs).
// Dépose la demande dans data/inbox, puis démarre Dancing! s'il n'est pas déjà ouvert : l'appli propose l'import.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url)), inbox = path.join(root, 'data', 'inbox');
const arg = String(process.argv[2] || '').trim();
fs.mkdirSync(inbox, { recursive: true });
const stamp = Date.now() + '-' + process.pid;
if (/^dancing:/i.test(arg)) fs.writeFileSync(path.join(inbox, stamp + '.link'), arg);
else if (arg && fs.existsSync(arg) && fs.statSync(arg).size < 40 * 1024 * 1024) fs.copyFileSync(arg, path.join(inbox, stamp + '.dancing'));
else process.exit(0);

const up = await fetch('http://127.0.0.1:24070/', { signal: AbortSignal.timeout(1500) }).then(r => r.ok, () => false);
if (!up) {
  const exe = path.join(root, 'Dancing!.exe');
  if (fs.existsSync(exe)) spawn(exe, [], { cwd: root, detached: true, stdio: 'ignore' }).unref();
}
