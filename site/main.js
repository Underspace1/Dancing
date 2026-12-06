// Dancing! — site vitrine. Aucune dépendance.
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  // ---------- Aperçus du haut : dock, molette et glissement ----------
  const imgs = $$('#deck img');
  const tabs = $$('.dock button');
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

  const deck = $('#deck');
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
  let x0 = null;
  deck.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; }, { passive: true });
  deck.addEventListener('touchend', e => {
    if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; x0 = null;
    if (Math.abs(dx) > 40) { show(cur + (dx < 0 ? 1 : -1)); auto(); }
  }, { passive: true });

  // ---------- Catalogue : arbre sur grand écran, grille sinon ----------
  const cat = $('#catalogue');
  if (cat) {
    const tree = $('#tree'), wires = $('#wires'), tip = $('#tip');
    const nodes = $$('.node', cat), its = $$('.it', cat), chips = $$('#chips button'), views = $$('.views button');
    const wide = matchMedia('(min-width: 1001px)');
    const H = 34, ROW = 44, GAP = 20;
    let userView = null;
    const put = (el, x, y) => { el.style.transform = `translate(${x}px,${y}px)`; el.dataset.x = x; el.dataset.y = y; };

    function layout() {
      if (cat.dataset.view !== 'tree') return;
      const W = tree.clientWidth, branches = nodes.slice(1);
      const xb = nodes[0].offsetWidth + 90, xi = xb + Math.max(...branches.map(n => n.offsetWidth)) + 90;
      let y = 0;
      branches.forEach(n => {
        const mine = its.filter(f => f.dataset.g === n.dataset.g), top = y;
        let x = xi;
        mine.forEach(f => {
          if (x + f.offsetWidth > W && x > xi) { x = xi; y += ROW; }
          put(f, x, y); x += f.offsetWidth + 10;
        });
        put(n, xb, (top + y) / 2);
        y += ROW + GAP;
      });
      const h = y - GAP - ROW + H;
      put(nodes[0], 0, h / 2 - H / 2);
      tree.style.setProperty('--tree-h', `${h}px`);
      draw();
    }
    const left = el => [+el.dataset.x, +el.dataset.y + H / 2];
    const right = el => [+el.dataset.x + el.offsetWidth, +el.dataset.y + H / 2];
    const curve = ([a, b], [c, d], cls) => `<path class="${cls}" d="M${a} ${b}C${(a + c) / 2} ${b} ${(a + c) / 2} ${d} ${c} ${d}"/>`;
    function draw() {
      if (cat.dataset.view !== 'tree') return;
      const g = cat.dataset.g;
      let d = nodes.slice(1).map(n => curve(right(nodes[0]), left(n), g === n.dataset.g ? 'hi' : '')).join('');
      its.forEach(f => {
        const n = nodes.find(x => x.dataset.g === f.dataset.g);
        d += curve(right(n), left(f), g === 'all' ? '' : g === f.dataset.g ? 'hi' : 'off');
      });
      wires.innerHTML = d;
    }
    function setGroup(g) {
      cat.dataset.g = g;
      nodes.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.g === g)));
      chips.forEach(b => b.classList.toggle('on', b.dataset.g === g));
      its.forEach(f => f.classList.toggle('off', g !== 'all' && f.dataset.g !== g));
      draw();
    }
    function setView(v) {
      cat.dataset.view = v;
      views.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === v)));
      if (v === 'grid') { its.concat(nodes).forEach(el => { el.style.transform = ''; }); tip.hidden = true; }
      layout();
    }
    nodes.concat(chips).forEach(b => b.addEventListener('click', () => setGroup(b.dataset.g)));
    nodes.forEach(b => b.addEventListener('pointerenter', () => { if (cat.dataset.view === 'tree') setGroup(b.dataset.g); }));
    views.forEach(b => b.addEventListener('click', () => { userView = b.dataset.v; setView(userView); }));

    // Bulle au survol (vue arbre) : capture, titre et description
    its.forEach(f => {
      f.addEventListener('pointermove', e => {
        if (cat.dataset.view !== 'tree' || e.pointerType !== 'mouse') return;
        const im = $('img', tip);
        if (im.getAttribute('src') !== f.dataset.img) im.src = f.dataset.img;
        $('b', tip).textContent = $('h3', f).textContent;
        $('span', tip).textContent = $('p', f).textContent;
        tip.hidden = false;
        const x = Math.min(e.clientX + 18, innerWidth - tip.offsetWidth - 12);
        const y = e.clientY + tip.offsetHeight + 24 > innerHeight ? e.clientY - tip.offsetHeight - 14 : e.clientY + 18;
        tip.style.transform = `translate(${x}px,${y}px)`;
      });
      f.addEventListener('pointerleave', () => { tip.hidden = true; });
    });

    const pick = () => setView(userView && wide.matches ? userView : wide.matches ? 'tree' : 'grid');
    wide.addEventListener('change', pick);
    let rz; addEventListener('resize', () => { cancelAnimationFrame(rz); rz = requestAnimationFrame(layout); });
    document.fonts?.ready.then(layout);
    pick();
  }

  // ---------- Comment ça marche : la capture suit l'étape lue ----------
  const steps = $$('#hsteps li'), pics = $$('#hpic img');
  if (steps.length) {
    const set = k => { steps.forEach((s, i) => s.classList.toggle('on', i === k)); pics.forEach((p, i) => p.classList.toggle('on', i === k)); };
    set(0);
    steps.forEach((s, i) => s.addEventListener('pointerenter', () => set(i)));
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) set(steps.indexOf(e.target)); }), { rootMargin: '-45% 0px -45% 0px' });
    steps.forEach(s => io.observe(s));
  }

  // ---------- GitHub : lien direct vers l'installateur, version, téléchargements, nouveautés ----------
  const cached = (key, url, ttl) => {
    try { const c = JSON.parse(localStorage.getItem(key)); if (c && Date.now() - c.at < ttl) return Promise.resolve(c.data); } catch (e) {}
    return fetch(url).then(r => r.ok ? r.json() : Promise.reject(r.status)).then(data => {
      try { localStorage.setItem(key, JSON.stringify({ at: Date.now(), data })); } catch (e) {}
      return data;
    });
  };
  const countUp = (el, n) => {
    const t0 = performance.now(), fmt = new Intl.NumberFormat('fr-FR');
    const step = t => { const k = Math.min(1, (t - t0) / 1200); el.textContent = fmt.format(Math.round(n * (1 - Math.pow(1 - k, 3)))); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  };
  const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // Markdown très simple des notes de version (titres, listes, gras, code)
  const md = src => {
    let html = '', list = false;
    const inline = t => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`(.+?)`/g, '<code>$1</code>');
    for (const raw of src.split(/\r?\n/)) {
      const line = raw.trim();
      if (/^[-*] /.test(line)) { if (!list) { html += '<ul>'; list = true; } html += `<li>${inline(line.slice(2))}</li>`; continue; }
      if (list) { html += '</ul>'; list = false; }
      if (/^#{1,4} /.test(line)) html += `<h3>${inline(line.replace(/^#+ /, ''))}</h3>`;
      else if (line) html += `<p>${inline(line)}</p>`;
    }
    return html + (list ? '</ul>' : '');
  };
  cached('dancing-releases', 'https://api.github.com/repos/Underspace1/Dancing/releases?per_page=100', 600000).then(rels => {
    const rel = rels.filter(r => !r.draft && !r.prerelease)[0];
    const total = rels.reduce((n, r) => n + r.assets.reduce((m, a) => m + a.download_count, 0), 0);
    if (total >= 100) { $('#dl').hidden = false; countUp($('[data-count]'), total); }
    if (!rel) return;
    const exe = rel.assets.find(a => a.name === 'Dancing-Setup.exe');
    if (exe) {
      $$('[data-download]').forEach(a => { a.href = exe.browser_download_url; });
      $$('[data-version]').forEach(s => { s.textContent = `${rel.tag_name} · ${Math.round(exe.size / 1048576)} Mo`; });
    }
    const news = $('#nouveautes');
    if (news && rel.body) {
      $('#news-ver').textContent = rel.tag_name.replace(/^v/, '');
      $('#news-date').textContent = `Dancing! ${rel.tag_name}, sortie le ${new Date(rel.published_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}.`;
      $('#news-body').innerHTML = md(rel.body);
      $('#news-link').href = rel.html_url;
      news.hidden = false;
    }
  }).catch(() => {});

  // ---------- Apparition douce au défilement ----------
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' });
    $$('.sec-head, .feat, .film, .trio, .rail, .stats, .lists, .news-row, .faq, .cta h2').forEach(n => { n.classList.add('rv'); io.observe(n); });
  }
})();
