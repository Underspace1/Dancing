// Point d'entrée de Dancing! (lancé par l'application : runtime/node.exe server.mjs).
// Le port est ouvert immédiatement, avant de charger le reste du serveur : l'écran de démarrage
// est connecté tout de suite et les requêtes arrivées entre-temps attendent simplement leur tour.
import http from 'node:http';
import { execFile } from 'node:child_process';

const PORT = Number(process.env.PORT || 24070);
const openBrowser = () => execFile('cmd', ['/c', 'start', '', `http://127.0.0.1:${PORT}/`], { windowsHide: true });
let handle = null;
const waiting = [];

http.createServer((req, res) => (handle ? handle(req, res) : waiting.push([req, res])))
  .on('error', e => {
    if (e.code === 'EADDRINUSE') { if (process.argv.includes('--open')) openBrowser(); console.log('Replay HUD tourne déjà.'); process.exit(0); }
    throw e;
  })
  .listen(PORT, '127.0.0.1', async () => {
    console.log(`Replay HUD : http://127.0.0.1:${PORT}`);
    try {
      ({ handle } = await import('./dancing-server.mjs'));
    } catch (e) {
      // Erreur de chargement : on répond quand même, pour que l'écran de démarrage ne reste pas bloqué.
      console.error(e);
      handle = (req, res) => { res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' }); res.end('Dancing! n’a pas pu démarrer : ' + (e?.message || e)); };
    }
    for (const [req, res] of waiting.splice(0)) handle(req, res);
    if (process.argv.includes('--open')) openBrowser();
  });
