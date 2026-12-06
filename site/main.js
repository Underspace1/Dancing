// Dancing! — site vitrine. Pas de dépendance, quelques lignes seulement.
(() => {
  // Deck d'aperçus piloté par le dock (chargement différé des images)
  const imgs = [...document.querySelectorAll('#deck img')];
  const tabs = [...document.querySelectorAll('.dock button')];
  let cur = 0, timer;
  const load = img => { if (img.dataset.src) { img.src = img.dataset.src; img.removeAttribute('data-src'); } };
  const show = i => {
    cur = (i + imgs.length) % imgs.length;
    load(imgs[cur]); load(imgs[(cur + 1) % imgs.length]);
    imgs.forEach((im, k) => im.classList.toggle('on', k === cur));
    tabs.forEach((t, k) => { t.classList.toggle('on', k === cur); t.setAttribute('aria-selected', k === cur); });
  };
  const auto = () => { clearInterval(timer); timer = setInterval(() => !document.hidden && show(cur + 1), 5000); };
  tabs.forEach(t => t.addEventListener('click', () => { show(+t.dataset.i); auto(); }));
  addEventListener('load', () => { load(imgs[1]); auto(); });

  // Molette au-dessus de l'aperçu : change d'écran (comme un carrousel), puis rend la main à la page aux extrémités
  const deck = document.getElementById('deck');
  let lock = 0, acc = 0;
  deck.addEventListener('wheel', e => {
    const dir = Math.sign(e.deltaY || e.deltaX);
    if (!dir || (dir > 0 && cur === imgs.length - 1) || (dir < 0 && cur === 0)) return; // bord atteint : la page défile
    e.preventDefault();
    acc += Math.abs(e.deltaY || e.deltaX);
    const now = performance.now();
    if (now < lock || acc < 40) return;
    acc = 0; lock = now + 450;
    show(cur + dir); auto();
  }, { passive: false });
  // Glissement horizontal au doigt sur mobile
  let x0 = null;
  deck.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; }, { passive: true });
  deck.addEventListener('touchend', e => {
    if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; x0 = null;
    if (Math.abs(dx) > 40) { show(cur + (dx < 0 ? 1 : -1)); auto(); }
  }, { passive: true });

  // Filtres des fonctionnalités
  const chips = [...document.querySelectorAll('#chips button')];
  const cards = [...document.querySelectorAll('#grid article')];
  chips.forEach(c => c.addEventListener('click', () => {
    chips.forEach(x => x.classList.toggle('on', x === c));
    cards.forEach(a => a.classList.toggle('off', c.dataset.f !== 'all' && a.dataset.t !== c.dataset.f));
  }));

  // Apparition douce au défilement
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' });
    document.querySelectorAll('.sec-head, .steps, .feat, .grid, .film, .trio, .rail, .stats, .faq, .cta h2').forEach(n => { n.classList.add('rv'); io.observe(n); });
  }
})();
