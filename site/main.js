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
