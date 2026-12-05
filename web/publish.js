// Fenêtre « Publier » : envoie une vidéo rendue sur YouTube ou dans la boîte TikTok, avec titre et description proposés.
// Chacun branche sa propre application développeur (gratuite) : guide pas à pas dans la fenêtre.
const GUIDE = {
  youtube: {
    name: 'YouTube', console: 'https://console.cloud.google.com/apis/credentials',
    steps: [
      ['Crée un projet sur ', ['console.cloud.google.com', 'https://console.cloud.google.com/projectcreate'], ' (gratuit).'],
      ['Active l’API ', ['YouTube Data API v3', 'https://console.cloud.google.com/apis/library/youtube.googleapis.com'], '.'],
      ['Écran de consentement OAuth : type « Externe », ajoute ton adresse Google dans « Utilisateurs test ».'],
      ['Identifiants → Créer → ID client OAuth → type « Application de bureau ». Copie l’ID client et le code secret ici.'],
    ],
    note: 'Tant que ton projet Google n’est pas vérifié par Google, YouTube met en privé les vidéos envoyées par l’API : passe-les en public depuis YouTube Studio. Quota gratuit : environ 6 envois par jour.',
    idLabel: 'ID client', secretLabel: 'Code secret du client',
  },
  tiktok: {
    name: 'TikTok', console: 'https://developers.tiktok.com/apps',
    steps: [
      ['Crée une application sur ', ['developers.tiktok.com', 'https://developers.tiktok.com/apps'], ' (compte développeur gratuit).'],
      ['Ajoute les produits « Login Kit » (plateforme Desktop) et « Content Posting API », avec la portée video.upload.'],
      ['Dans Login Kit, ajoute l’adresse de redirection ci-dessous, à l’identique.'],
      ['Copie la Client key et le Client secret ici.'],
    ],
    note: 'La vidéo arrive dans la boîte de réception de ton appli TikTok (notification) : tu y écris la légende, choisis la musique et publies. Format vertical conseillé : fais un clip TikTok depuis l’onglet Montage.',
    idLabel: 'Client key', secretLabel: 'Client secret',
  },
};

export function createPublishView({ el, icon, api, toast, modal }) {
  let tab = 'youtube', box, name, sug, timer;
  const stop = () => { clearInterval(timer); timer = null; };

  async function open(videoName) {
    name = videoName; box = el('div', { class: 'pub' }); modal('Publier la vidéo', box);
    try { sug = await api('/api/publish/suggest', { name }); } catch { sug = { title: '', description: '', tags: [], caption: '' }; }
    draw();
  }

  async function draw() {
    stop();
    let st; try { st = await api('/api/publish/state'); } catch (e) { return box.replaceChildren(el('p', { class: 'muted' }, e.message)); }
    const P = st[tab], G = GUIDE[tab];
    const seg = el('div', { class: 'seg pub-tabs' }, ['youtube', 'tiktok'].map(k => el('button', { class: tab === k ? 'on' : '', onclick: () => { tab = k; draw(); } }, GUIDE[k].name, st[k].connected ? ' ✓' : '')));
    const head = el('div', { class: 'pub-head' }, seg, el('div', { class: 'muted pub-file', title: name }, name));
    if (st.job?.running || (st.job && st.job.name === name && (st.job.done || st.job.error) && st.job.platform === tab && box.dataset.sent)) return box.replaceChildren(head, progress(st.job));
    if (!P.configured) return box.replaceChildren(head, setup(P, G));
    if (!P.connected) return box.replaceChildren(head, connect(P, G));
    box.replaceChildren(head, tab === 'youtube' ? ytForm(P) : ttForm(P));
  }

  const link = ([t, href]) => el('a', { class: 'ext', href, target: '_blank' }, t);
  function setup(P, G) {
    const id = el('input', { placeholder: G.idLabel, value: P.clientId || '' }), secret = el('input', { type: 'password', placeholder: G.secretLabel });
    const redirect = el('div', { class: 'pub-redirect' }, el('code', {}, P.redirect), el('button', { class: 'chip-btn', onclick: () => navigator.clipboard?.writeText(P.redirect).then(() => toast('Adresse copiée')) }, 'copier'));
    return el('div', { class: 'pub-body' },
      el('p', {}, `Pour publier sur ${G.name} depuis Dancing!, branche ta propre application développeur (une seule fois, environ 5 minutes) :`),
      el('ol', { class: 'pub-steps' }, G.steps.map(s => el('li', {}, s.map(x => Array.isArray(x) ? link(x) : x)))),
      el('div', { class: 'lab' }, 'Adresse de redirection'), redirect,
      el('div', { class: 'two' }, el('label', { class: 'field' }, el('span', {}, G.idLabel), id), el('label', { class: 'field' }, el('span', {}, G.secretLabel), secret)),
      el('p', { class: 'hint' }, icon('info'), el('span', {}, G.note, ' Tes clés restent sur ce PC (dossier data de Dancing!).')),
      el('div', { class: 'vs-bar' }, el('button', { class: 'btn primary', onclick: async () => {
        try { await api('/api/publish/config', { platform: tab, clientId: id.value, clientSecret: secret.value }); draw(); } catch (e) { toast(e.message, true); }
      } }, icon('check'), 'Enregistrer')));
  }
  function connect(P, G) {
    const btn = el('button', { class: 'btn primary', onclick: async () => {
      try {
        const r = await api('/api/publish/connect', { platform: tab });
        btn.disabled = true; btn.lastChild.textContent = 'Valide dans ton navigateur…';
        wait.replaceChildren(el('span', { class: 'muted' }, 'La page de connexion ne s’est pas ouverte ? '), el('a', { class: 'ext', href: r.url, target: '_blank' }, 'ouvre-la ici'));
        timer = setInterval(async () => { const st = await api('/api/publish/state').catch(() => null); if (st?.[tab].connected) { toast(`${G.name} connecté : ${st[tab].account}`); draw(); } }, 2000);
      } catch (e) { toast(e.message, true); }
    } }, icon('power'), `Se connecter à ${G.name}`);
    const wait = el('div', { class: 'share-small' });
    return el('div', { class: 'pub-body' }, el('p', {}, `Application ${G.name} enregistrée. Connecte maintenant ton compte : une page ${G.name} s’ouvre dans ton navigateur pour autoriser Dancing!.`),
      el('div', { class: 'vs-bar' }, btn, el('button', { class: 'btn ghost sm', onclick: async () => { if (confirm('Oublier cette application (ID et clé secrète) ?')) { await api('/api/publish/forget', { platform: tab }); draw(); } } }, 'Changer d’application')), wait);
  }
  const account = P => el('div', { class: 'pub-acc' }, icon('check'), el('span', {}, 'Connecté : ', el('b', {}, P.account || 'compte')), el('button', { class: 'chip-btn', onclick: async () => { await api('/api/publish/disconnect', { platform: tab }); draw(); } }, 'déconnecter'));
  function ytForm(P) {
    const title = el('input', { value: sug.title, maxlength: 100 }), desc = el('textarea', { rows: 6 }, sug.description), tags = el('input', { value: sug.tags.join(', ') });
    const count = el('small', { class: 'muted' }, `${sug.title.length}/100`); title.oninput = () => { count.textContent = `${title.value.length}/100`; };
    let privacy = 'unlisted';
    const priv = el('div', { class: 'seg' }, [['public', 'Publique'], ['unlisted', 'Non répertoriée'], ['private', 'Privée']].map(([k, t]) => el('button', { class: k === privacy ? 'on' : '', onclick: e => { privacy = k; priv.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === e.currentTarget)); } }, t)));
    return el('div', { class: 'pub-body' }, account(P),
      el('label', { class: 'field' }, el('span', {}, 'Titre ', count), title), el('label', { class: 'field' }, el('span', {}, 'Description'), desc),
      el('label', { class: 'field' }, el('span', {}, 'Tags (séparés par des virgules)'), tags), el('div', { class: 'field' }, el('span', {}, 'Visibilité'), priv),
      el('div', { class: 'vs-bar' }, el('button', { class: 'btn primary', onclick: () => send({ title: title.value, description: desc.value, tags: tags.value.split(',').map(t => t.trim()).filter(Boolean), privacy }) }, icon('upload'), 'Publier sur YouTube')));
  }
  function ttForm(P) {
    const cap = el('textarea', { rows: 3 }, sug.caption);
    return el('div', { class: 'pub-body' }, account(P),
      el('label', { class: 'field' }, el('span', {}, 'Légende (copiée pour la coller dans TikTok)'), cap),
      el('p', { class: 'hint' }, icon('info'), el('span', {}, GUIDE.tiktok.note)),
      el('div', { class: 'vs-bar' }, el('button', { class: 'btn primary', onclick: () => { navigator.clipboard?.writeText(cap.value).catch(() => {}); send({}); } }, icon('upload'), 'Envoyer dans TikTok')));
  }
  async function send(o) {
    try { box.dataset.sent = '1'; await api('/api/publish/upload', { platform: tab, name, ...o }); draw(); poll(); } catch (e) { toast(e.message, true); }
  }
  function poll() { stop(); timer = setInterval(async () => { const st = await api('/api/publish/state').catch(() => null); if (!st || !box.isConnected) return stop(); box.replaceChildren(box.firstChild, progress(st.job)); if (!st.job?.running) stop(); }, 1000); }
  function progress(j) {
    if (!j) return el('div');
    const pct = Math.round((j.progress || 0) * 100), G = GUIDE[j.platform];
    if (j.running) return el('div', { class: 'pub-body' }, el('b', {}, `Envoi sur ${G.name}… ${pct} %`), el('div', { class: 'pub-bar' }, el('i', { style: `width:${pct}%` })),
      el('div', { class: 'vs-bar' }, el('button', { class: 'btn ghost sm', onclick: () => api('/api/publish/cancel', {}) }, icon('x'), 'Annuler')));
    if (j.error) return el('div', { class: 'pub-body' }, el('p', { class: 'hint' }, icon('alert'), el('span', {}, j.error)), el('button', { class: 'btn ghost', onclick: () => { delete box.dataset.sent; draw(); } }, 'Réessayer'));
    const r = j.result || {};
    return el('div', { class: 'pub-body pub-done' }, icon('check'),
      j.platform === 'youtube' ? el('div', {}, el('b', {}, 'Vidéo en ligne sur YouTube !'), el('div', {}, el('a', { class: 'ext', href: r.url, target: '_blank' }, r.url)),
        r.privacy === 'private' ? el('p', { class: 'muted share-small' }, 'Elle est en privé (projet Google non vérifié) : passe-la en public dans YouTube Studio.') : null,
        el('button', { class: 'chip-btn', onclick: () => navigator.clipboard?.writeText(r.url).then(() => toast('Lien copié')) }, 'copier le lien'))
        : el('div', {}, el('b', {}, r.pending ? 'Vidéo envoyée, TikTok la prépare.' : 'Vidéo envoyée dans ta boîte TikTok !'), el('p', { class: 'muted share-small' }, 'Ouvre l’appli TikTok : une notification t’attend pour finir la publication. La légende est dans ton presse-papiers.')));
  }
  return { open };
}
