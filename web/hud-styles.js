// Styles de HUD : de vraies alternatives au HUD de référence (pas une autre couleur, un autre dessin) pour le bandeau,
// le combo / pp, la barre d'erreur, les touches et le classement. Chaque fonction est appelée avec this = le HUD
// (helpers this.roll, this.sm, this.font, this.assets, this.now) et dessine dans la même zone que l'élément d'origine,
// pour que la disposition et le mode montage restent valables.
//   diffusion : habillage de retransmission (plaques en biais, bleu nuit et or)
//   epure     : minimal suisse (aucun panneau, filets fins, grands chiffres)
//   capsule   : capsules de verre arrondies, vie en anneau autour du portrait

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const group = n => Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const fix = (n, d) => (+(+n).toFixed(d)).toString();
const hex = h => { const n = parseInt(String(h).slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
const rgba = (h, a) => `rgba(${hex(h).join(',')},${a})`;
const letter = g => { g = String(g || '').toUpperCase(); return g === 'XH' || g === 'SSH' || g === 'SS' ? 'X' : g === 'SH' ? 'S' : g || 'D'; };
const GRADE = { X: '#ffe8a8', S: '#ffd866', A: '#86e57f', B: '#5aa8f0', C: '#c77be0', D: '#f26464', F: '#f26464' };
const gradeTxt = gl => (gl === 'X' ? 'SS' : gl);
const MODS = { DT: '#7b6cf6', NC: '#7b6cf6', HT: '#7b6cf6', HD: '#f5c242', FL: '#f5c242', HR: '#f2555a', EZ: '#7ad15a', NF: '#7ad15a' };
const rr = (g, x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, r); };
// parallélogramme : pente sl (px) sur la hauteur
const plate = (g, x, y, w, h, sl) => { g.beginPath(); g.moveTo(x + sl, y); g.lineTo(x + w + sl, y); g.lineTo(x + w, y + h); g.lineTo(x, y + h); g.closePath(); };
const hpLow = (h, c, hp) => (c.hpLowWarn && hp < 0.3 ? 0.55 + 0.45 * Math.sin(h.now / 140) : 0);
function avatar(h, g, x, y, w, ht, r) {
  g.save(); rr(g, x, y, w, ht, r); g.clip();
  if (h.assets.avatar) g.drawImage(h.assets.avatar, x, y, w, ht); else { const gr = g.createLinearGradient(x, y, x + w, y + ht); gr.addColorStop(0, '#9aa0aa'); gr.addColorStop(1, '#3a3e46'); g.fillStyle = gr; g.fillRect(x, y, w, ht); }
  g.restore();
}
const starShape = (g, cx, cy, R, col) => { g.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, d = i % 2 ? R * .45 : R; g.lineTo(cx + Math.cos(a) * d, cy + Math.sin(a) * d); } g.closePath(); g.fillStyle = col; g.fill(); };
const ranks = (h, st) => { const c = h.cfg, cr = c.countryRank || st.countryRank, gr = c.globalRank || st.globalRank; return [gr && `#${String(gr).replace(/^#/, '')}`, cr && `#${String(cr).replace(/^#/, '')}`]; };
const comboTxt = st => (st.combo < st.maxCombo ? `${group(st.combo)}` : `${group(st.combo)}`);
// barre d'erreur générique : fenêtres + traits ; style = { y, h, half, track(g,x,y,w,h), tick(g,x,y,col,a), cols }
function errors(h, g, st, base, o) {
  const cx = 960, k = o.half / (st.hit50 || 100);
  for (const e of st.errors) {
    const age = st.t - e.t; if (age < 0 || age > 4000) continue;
    const a = Math.abs(e.e), col = a <= st.hit300 ? o.cols[0] : a <= st.hit100 ? o.cols[1] : o.cols[2];
    g.globalAlpha = base * Math.pow(1 - age / 4000, 1.6); o.tick(g, cx + clamp(e.e * k, -o.half, o.half), col);
  }
  g.globalAlpha = base;
  return cx + clamp(h.sm('avg', 180).to(st.avgError * k, 16) , -o.half, o.half);
}

// ================================================================ Diffusion (broadcast)
const NAVY = '#0d1530', NAVY2 = '#18234a', PAPER = '#f3f5fa', INK = '#0d1530';
const diffusion = {
  top(g, st, dt) {
    const c = this.cfg, A = c.styleAccent || '#f2c94c', y = 16, H = 64, sl = 14;
    // plaques : infos map (gauche, claire), joueur (centre, nuit), score (droite, claire)
    g.save(); g.shadowColor = 'rgba(0,0,0,.22)'; g.shadowBlur = 8 * (c.glow ?? 1); g.shadowOffsetY = 3;
    g.fillStyle = PAPER; plate(g, 480, y + 8, 330, H - 16, sl); g.fill(); plate(g, 1110, y + 8, 330, H - 16, sl); g.fill();
    g.fillStyle = NAVY; plate(g, 790, y, 340, H, sl); g.fill();
    g.restore();
    g.fillStyle = NAVY2; plate(g, 790, y + H - 8, 340, 8, 0); g.fill();
    g.fillStyle = A; plate(g, 790, y, 7, H, sl); g.fill(); plate(g, 1434, y + 8, 6, H - 16, sl); g.fill(); plate(g, 480, y + 8, 6, H - 16, sl); g.fill();
    avatar(this, g, 812, y + 8, 48, 48, 3);
    g.textAlign = 'left'; g.fillStyle = '#fff'; g.font = this.font(800, 24); g.fillText(st.player || '', 872, y + 33);
    const [gr, cr] = ranks(this, st); g.font = this.font(700, 15); g.fillStyle = A;
    g.fillText([gr, cr && (cr + ' pays')].filter(Boolean).join('   ·   ').toUpperCase(), 872, y + 53);
    if (c.showFlag && this.assets.flag) { g.save(); rr(g, 1088, y + 12, 27, 19, 2); g.clip(); g.drawImage(this.assets.flag, 1088, y + 12, 27, 19); g.restore(); }
    // gauche : étoiles et bpm
    g.fillStyle = INK; g.font = this.font(800, 22); g.textAlign = 'left';
    this.roll('stars').draw(g, fix(st.stars, 2), 530, y + 41, 'left', this.now, 22, c.rollDigits);
    starShape(g, 590, y + 33, 8, A);
    g.font = this.font(700, 13); g.fillStyle = '#5a6380'; g.fillText('ÉTOILES', 512, y + 22);
    g.fillText('BPM', 650, y + 22); g.font = this.font(800, 22); g.fillStyle = INK; g.fillText(String(Math.round(st.bpm)), 650, y + 41);
    // droite : score, précision, rang
    g.font = this.font(700, 13); g.fillStyle = '#5a6380'; g.fillText('SCORE', 1150, y + 22); g.textAlign = 'right'; g.fillText('PRÉCISION', 1372, y + 22);
    g.font = this.font(800, 22); g.fillStyle = INK; this.roll('score').draw(g, group(st.score), 1150, y + 41, 'left', this.now, 22, c.rollDigits);
    this.roll('acc').draw(g, fix(st.acc, 2) + '%', 1372, y + 41, 'right', this.now, 22, c.rollDigits);
    const gl = letter(st.grade); g.fillStyle = NAVY; rr(g, 1382, y + 24, 34, 22, 3); g.fill(); g.fillStyle = GRADE[gl]; g.textAlign = 'center'; g.font = this.font(900, 16); g.fillText(gradeTxt(gl), 1399, y + 41);
    // vie : filet sous toute la largeur
    const hp = clamp(this.sm('hp', 110).to(st.hp ?? 1, dt), 0, 1), low = hpLow(this, c, hp);
    g.fillStyle = 'rgba(13,21,48,.75)'; plate(g, 480, y + H + 6, 960, 6, 0); g.fill();
    g.fillStyle = low ? `rgba(255,80,90,${0.6 + 0.4 * low})` : A; plate(g, 480, y + H + 6, 960 * hp, 6, 0); g.fill();
  },
  bottom(g, st, dt) {
    const c = this.cfg, A = c.styleAccent || '#f2c94c', y = 1008, H = 54, sl = 12;
    g.font = this.font(900, 32); const cw = this.sm('cw', 90).to(g.measureText(comboTxt(st)).width, dt) + 120;
    const pp = `${group(st.pp)}`, pw = this.sm('pw', 90).to(g.measureText(pp).width, dt) + 190;
    g.save(); g.shadowColor = 'rgba(0,0,0,.22)'; g.shadowBlur = 8 * (c.glow ?? 1); g.shadowOffsetY = 3;
    g.fillStyle = NAVY; plate(g, 790 - cw, y, cw, H, sl); g.fill(); g.fillStyle = PAPER; plate(g, 1120, y, pw, H, sl); g.fill(); g.restore();
    g.fillStyle = A; plate(g, 790 - cw, y + H - 5, cw, 5, 0); g.fill(); plate(g, 1120, y + H - 5, pw, 5, 0); g.fill();
    g.font = this.font(800, 14); g.fillStyle = A; g.textAlign = 'left'; g.fillText('COMBO', 790 - cw + 26, y + 33);
    g.font = this.font(900, 32); g.fillStyle = '#fff'; this.roll('combo').draw(g, comboTxt(st) + '×', 776, y + 39, 'right', this.now, 32, c.rollDigits);
    g.font = this.font(900, 32); g.fillStyle = INK; this.roll('pp').draw(g, pp, 1146, y + 39, 'left', this.now, 32, c.rollDigits);
    g.font = this.font(800, 14); g.fillStyle = '#5a6380'; g.textAlign = 'right'; g.fillText(`PP  /  ${Math.round(st.fc)} FC`, 1120 + pw - 8, y + 33);
  },
  hiterror(g, st, dt, base) {
    const A = this.cfg.styleAccent || '#f2c94c', half = 150, y = 1040, k = half / (st.hit50 || 100);
    g.fillStyle = 'rgba(13,21,48,.85)'; plate(g, 960 - half - 6, y - 4, half * 2 + 12, 14, 0); g.fill();
    for (const [w, col] of [[st.hit50 || 100, '#7a6a3a'], [st.hit100 || 60, '#3c7a58'], [st.hit300 || 20, '#3d77b8']]) { g.fillStyle = col; g.fillRect(960 - w * k, y, w * k * 2, 6); }
    const ax = errors(this, g, st, base, { half, cols: ['#bfe4ff', '#c4ffd6', '#ffe7a6'], tick: (g, x, col) => { g.fillStyle = col; g.fillRect(x - 1, y - 8, 2, 22); } });
    g.fillStyle = A; g.beginPath(); g.moveTo(ax, y + 14); g.lineTo(ax + 7, y + 26); g.lineTo(ax - 7, y + 26); g.closePath(); g.fill();
    g.fillStyle = NAVY; plate(g, 918, 984, 84, 40, 8); g.fill(); g.fillStyle = A; plate(g, 918, 1018, 84, 6, 0); g.fill();
    g.textAlign = 'center'; g.font = this.font(800, 11); g.fillStyle = A; g.fillText('UR', 964, 998); g.font = this.font(900, 20); g.fillStyle = '#fff';
    this.roll('ur').draw(g, String(Math.round(st.ur)), 964, 1016, 'center', this.now, 20, this.cfg.rollDigits);
    const chip = (x, v, col, lab) => { if (!v) return; g.fillStyle = PAPER; plate(g, x, 990, 54, 28, 6); g.fill(); g.fillStyle = col; g.fillRect(x, 1014, 54, 4); g.font = this.font(900, 16); g.fillStyle = INK; g.textAlign = 'center'; g.fillText(String(v), x + 30, 1010); g.font = this.font(800, 10); g.fillStyle = '#5a6380'; g.fillText(lab, x + 30, 984); };
    chip(846, st.n100, '#3c9a68', '100'); chip(1012, st.n50, '#c9a63a', '50'); chip(1066, st.nmiss, '#e0444f', 'MISS');
  },
  keys(g, st) {
    const c = this.cfg, A = c.styleAccent || '#f2c94c', xr = 1800, span = 230;
    for (const [k, y] of [['k1', 393], ['k2', 441]]) {
      const key = st.keys?.[k]; if (!key) continue;
      for (const [a, b] of key.presses) {
        const xs = xr - (st.t - a) * c.keySpeed, xe = b == null ? xr : xr - (st.t - b) * c.keySpeed; if (xe < xr - span) continue;
        const l = Math.max(xs, xr - span); g.globalAlpha = 0.25 + 0.6 * clamp((l - (xr - span)) / span, 0, 1); g.fillStyle = A; plate(g, l, y + 8, Math.max(5, xe - l), 26, 0); g.fill();
      }
      g.globalAlpha = 1; g.fillStyle = key.down ? A : NAVY; plate(g, 1808, y, 96, 42, 10); g.fill();
      g.fillStyle = key.down ? NAVY : '#fff'; g.textAlign = 'center'; g.font = this.font(900, 20); g.fillText(String(key.count), 1862, y + 28);
      g.font = this.font(800, 11); g.fillStyle = key.down ? NAVY : A; g.fillText(k.toUpperCase(), 1828, y + 27);
    }
  },
  board(g, st, dt, base) {
    const c = this.cfg, A = c.styleAccent || '#f2c94c', rows = c.boardRows, pitch = 44, top0 = 436, list = st.board; if (!list?.length) return;
    const pi = list.findIndex(e => e.player), start = this.sm('bstart', 160).to(clamp(pi - 3, 0, Math.max(0, list.length - rows)), dt);
    g.save(); g.beginPath(); g.rect(0, top0 - 6, 420, rows * pitch + 4); g.clip();
    list.forEach((e, i) => {
      let yr = this.boardY.get(e.key); if (!yr) this.boardY.set(e.key, yr = this.sm('by' + e.key, 170));
      const y = top0 + (yr.to(i, dt) - start) * pitch; if (y < top0 - pitch || y > top0 + rows * pitch) return;
      g.globalAlpha = base * (e.player ? 1 : Math.max(.55, c.boardOpacity + .2));
      g.fillStyle = e.player ? PAPER : 'rgba(13,21,48,.88)'; plate(g, 14, y, 330, 38, 8); g.fill();
      g.fillStyle = i < 3 ? A : e.player ? NAVY : '#2a3760'; plate(g, 14, y, 40, 38, 8); g.fill();
      g.fillStyle = i < 3 ? NAVY : '#fff'; g.textAlign = 'center'; g.font = this.font(900, 17); g.fillText(String(i + 1), 36, y + 25);
      g.textAlign = 'left'; g.font = this.font(800, 17); g.fillStyle = e.player ? INK : '#fff'; g.fillText(e.name, 64, y + 25);
      g.textAlign = 'right'; g.font = this.font(900, 17); g.fillStyle = e.player ? INK : A; g.fillText(e.pp == null ? '—' : group(e.pp) + 'pp', 332, y + 25);
    });
    g.restore();
  },
};

// ================================================================ Épure (minimal suisse)
const epure = {
  top(g, st, dt) {
    const c = this.cfg, A = c.styleAccent || '#ff5d73', T = c.textColor || '#f4f4f6', y = 30;
    const hp = clamp(this.sm('hp', 110).to(st.hp ?? 1, dt), 0, 1), low = hpLow(this, c, hp);
    g.fillStyle = 'rgba(255,255,255,.22)'; g.fillRect(470, y, 980, 1);
    g.fillStyle = low ? `rgba(255,80,90,${0.6 + 0.4 * low})` : A; g.fillRect(470, y - 1, 980 * hp, 3);
    const lab = (t, x, al = 'left') => { g.font = this.font(700, 12); g.fillStyle = 'rgba(255,255,255,.55)'; g.textAlign = al; g.fillText(t.split('').join(' '), x, y + 26); };
    lab('SCORE', 470); g.font = this.font(600, 34); g.fillStyle = T; this.roll('score').draw(g, group(st.score), 470, y + 66, 'left', this.now, 34, c.rollDigits);
    lab('PRÉCISION', 1450, 'right'); g.font = this.font(600, 34); g.fillStyle = T; this.roll('acc').draw(g, fix(st.acc, 2), 1410, y + 66, 'right', this.now, 34, c.rollDigits);
    g.font = this.font(600, 18); g.textAlign = 'left'; g.fillText('%', 1413, y + 66);
    const gl = letter(st.grade); g.fillStyle = GRADE[gl]; g.font = this.font(800, 20); g.textAlign = 'right'; g.fillText(gradeTxt(gl), 1300, y + 64); g.fillStyle = T;
    g.font = this.font(700, 15); g.fillStyle = T; g.fillText((st.player || '').toUpperCase().split('').join(' '), 960, y + 30);
    const [gr, cr] = ranks(this, st); g.font = this.font(600, 13); g.fillStyle = 'rgba(255,255,255,.55)';
    g.fillText([gr, cr].filter(Boolean).join('  /  '), 960, y + 52);
    g.textAlign = 'left'; g.fillText(`${fix(st.stars, 2)} ÉTOILES   ${Math.round(st.bpm)} BPM`, 680, y + 26);
    g.fillStyle = A; g.fillRect(470, y + 76, 24, 2);
  },
  bottom(g, st, dt) {
    const c = this.cfg, A = c.styleAccent || '#ff5d73', T = c.textColor || '#f4f4f6', y = 1052;
    g.font = this.font(700, 12); g.fillStyle = 'rgba(255,255,255,.55)'; g.textAlign = 'right'; g.fillText('C O M B O', 900, y - 44);
    g.textAlign = 'left'; g.fillText('P E R F O R M A N C E', 1020, y - 44);
    g.font = this.font(600, 46); g.fillStyle = T; this.roll('combo').draw(g, comboTxt(st), 900, y, 'right', this.now, 46, c.rollDigits);
    this.roll('pp').draw(g, group(st.pp), 1020, y, 'left', this.now, 46, c.rollDigits);
    const w = g.measureText(group(st.pp)).width; g.font = this.font(600, 18); g.fillStyle = 'rgba(255,255,255,.55)'; g.fillText(`pp / ${Math.round(st.fc)}`, 1028 + w, y);
    g.fillStyle = 'rgba(255,255,255,.25)'; g.fillRect(959, y - 52, 1, 56); g.fillStyle = A; g.fillRect(958, y - 52, 3, 14 + 42 * clamp(st.combo / Math.max(1, st.maxCombo), 0, 1));
  },
  hiterror(g, st, dt, base) {
    const A = this.cfg.styleAccent || '#ff5d73', half = 150, y = 1068, k = half / (st.hit50 || 100);
    g.fillStyle = 'rgba(255,255,255,.3)'; g.fillRect(960 - half, y, half * 2, 1);
    for (const w of [st.hit300 || 20, st.hit100 || 60, st.hit50 || 100]) { g.fillRect(960 - w * k, y - 4, 1, 9); g.fillRect(960 + w * k, y - 4, 1, 9); }
    const ax = errors(this, g, st, base, { half, cols: ['#ffffff', '#cfe9ff', '#ffd9a0'], tick: (g, x, col) => { g.fillStyle = col; g.fillRect(x - .5, y - 10, 1.5, 9); } });
    g.fillStyle = A; g.fillRect(ax - 1, y + 3, 3, 8);
    g.font = this.font(700, 12); g.fillStyle = 'rgba(255,255,255,.6)'; g.textAlign = 'center';
    g.fillText(`UR ${Math.round(st.ur)}${st.nmiss ? `   ·   ${st.nmiss} MISS` : ''}${st.n100 ? `   ·   ${st.n100} × 100` : ''}`, 960, 984);
  },
  keys(g, st) {
    const c = this.cfg, A = c.styleAccent || '#ff5d73', xr = 1840, span = 260;
    for (const [k, y] of [['k1', 410], ['k2', 450]]) {
      const key = st.keys?.[k]; if (!key) continue;
      g.fillStyle = 'rgba(255,255,255,.2)'; g.fillRect(xr - span, y, span, 1);
      for (const [a, b] of key.presses) { const xs = xr - (st.t - a) * c.keySpeed, xe = b == null ? xr : xr - (st.t - b) * c.keySpeed; if (xe < xr - span) continue; const l = Math.max(xs, xr - span); g.fillStyle = A; g.fillRect(l, y - 1, Math.max(3, xe - l), 3); }
      g.beginPath(); g.arc(xr + 14, y, 7, 0, Math.PI * 2); if (key.down) { g.fillStyle = A; g.fill(); } else { g.strokeStyle = 'rgba(255,255,255,.6)'; g.lineWidth = 1.5; g.stroke(); }
      g.font = this.font(600, 15); g.fillStyle = '#fff'; g.textAlign = 'left'; g.fillText(String(key.count), xr + 30, y + 5);
    }
  },
  board(g, st, dt, base) {
    const c = this.cfg, A = c.styleAccent || '#ff5d73', rows = c.boardRows, pitch = 34, top0 = 446, list = st.board; if (!list?.length) return;
    const pi = list.findIndex(e => e.player), start = this.sm('bstart', 160).to(clamp(pi - 3, 0, Math.max(0, list.length - rows)), dt);
    g.save(); g.beginPath(); g.rect(0, top0 - 6, 420, rows * pitch + 4); g.clip();
    list.forEach((e, i) => {
      let yr = this.boardY.get(e.key); if (!yr) this.boardY.set(e.key, yr = this.sm('by' + e.key, 170));
      const y = top0 + (yr.to(i, dt) - start) * pitch; if (y < top0 - pitch || y > top0 + rows * pitch) return;
      g.globalAlpha = base * (e.player ? 1 : c.boardOpacity + .15);
      if (e.player) { g.fillStyle = A; g.fillRect(20, y + 6, 2, 20); }
      g.font = this.font(600, 14); g.fillStyle = 'rgba(255,255,255,.5)'; g.textAlign = 'right'; g.fillText(String(i + 1).padStart(2, '0'), 56, y + 21);
      g.textAlign = 'left'; g.font = this.font(e.player ? 800 : 600, 16); g.fillStyle = '#fff'; g.fillText(e.name, 70, y + 21);
      g.textAlign = 'right'; g.font = this.font(600, 15); g.fillText(e.pp == null ? '—' : group(e.pp), 300, y + 21);
      g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(70, y + 30, 230, 1);
    });
    g.restore();
  },
};

// ================================================================ Capsule (verre arrondi)
const glass = (g, x, y, w, h, r, c) => {
  g.save(); g.shadowColor = 'rgba(0,0,0,.2)'; g.shadowBlur = 8 * (c.glow ?? 1); g.shadowOffsetY = 3; rr(g, x, y, w, h, r); g.fillStyle = 'rgba(22,20,30,.62)'; g.fill(); g.restore();
  const gr = g.createLinearGradient(0, y, 0, y + h); gr.addColorStop(0, 'rgba(255,255,255,.16)'); gr.addColorStop(.5, 'rgba(255,255,255,.04)'); gr.addColorStop(1, 'rgba(255,255,255,.08)');
  rr(g, x, y, w, h, r); g.fillStyle = gr; g.fill(); g.strokeStyle = 'rgba(255,255,255,.2)'; g.lineWidth = 1.2; g.stroke();
};
const capsule = {
  top(g, st, dt) {
    const c = this.cfg, A = c.styleAccent || '#ff7ab8', T = c.textColor || '#fff', cy = 60;
    glass(g, 600, cy - 30, 300, 60, 30, c); glass(g, 1020, cy - 30, 300, 60, 30, c);
    // portrait rond et anneau de vie
    const hp = clamp(this.sm('hp', 110).to(st.hp ?? 1, dt), 0, 1), low = hpLow(this, c, hp);
    g.beginPath(); g.arc(960, cy, 50, 0, Math.PI * 2); g.fillStyle = 'rgba(22,20,30,.7)'; g.fill();
    g.beginPath(); g.arc(960, cy, 46, -Math.PI / 2, Math.PI * 1.5); g.strokeStyle = 'rgba(255,255,255,.14)'; g.lineWidth = 6; g.stroke();
    g.beginPath(); g.arc(960, cy, 46, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * hp); g.strokeStyle = low ? `rgba(255,80,90,${0.6 + 0.4 * low})` : A; g.lineCap = 'round'; g.lineWidth = 6; g.stroke(); g.lineCap = 'butt';
    g.save(); g.beginPath(); g.arc(960, cy, 39, 0, Math.PI * 2); g.clip(); avatar(this, g, 921, cy - 39, 78, 78, 0); g.restore();
    g.font = this.font(800, 19); g.fillStyle = T; g.textAlign = 'center'; g.fillText(st.player || '', 960, cy + 76);
    const [gr, cr] = ranks(this, st);
    g.textAlign = 'left'; g.font = this.font(800, 22); g.fillStyle = T; this.roll('stars').draw(g, fix(st.stars, 2), 632, cy + 8, 'left', this.now, 22, c.rollDigits); starShape(g, 698, cy, 8, A);
    g.font = this.font(700, 15); g.fillStyle = 'rgba(255,255,255,.65)'; g.fillText(`${Math.round(st.bpm)} bpm${gr ? '  ·  ' + gr : ''}`, 716, cy + 7);
    g.font = this.font(800, 22); g.fillStyle = T; this.roll('score').draw(g, group(st.score), 1052, cy + 8, 'left', this.now, 22, c.rollDigits);
    this.roll('acc').draw(g, fix(st.acc, 2) + '%', 1262, cy + 8, 'right', this.now, 22, c.rollDigits);
    const gl = letter(st.grade); g.beginPath(); g.arc(1290, cy, 16, 0, Math.PI * 2); g.fillStyle = rgba(GRADE[gl], .22); g.fill();
    g.fillStyle = GRADE[gl]; g.font = this.font(900, 15); g.textAlign = 'center'; g.fillText(gradeTxt(gl), 1290, cy + 5);
  },
  bottom(g, st, dt) {
    const c = this.cfg, A = c.styleAccent || '#ff7ab8', T = c.textColor || '#fff', y = 1004;
    g.font = this.font(900, 30); const cw = this.sm('cw', 90).to(g.measureText(comboTxt(st) + '×').width, dt), pw = this.sm('pw', 90).to(g.measureText(group(st.pp)).width, dt);
    const w = cw + pw + 150, x = 960 - w / 2;
    glass(g, x, y, w, 58, 29, c);
    g.fillStyle = T; this.roll('combo').draw(g, comboTxt(st) + '×', x + 28 + cw, y + 40, 'right', this.now, 30, c.rollDigits);
    g.fillStyle = 'rgba(255,255,255,.2)'; g.fillRect(x + 50 + cw, y + 14, 1.5, 30);
    g.fillStyle = A; this.roll('pp').draw(g, group(st.pp), x + 72 + cw, y + 40, 'left', this.now, 30, c.rollDigits);
    g.font = this.font(700, 15); g.fillStyle = 'rgba(255,255,255,.6)'; g.textAlign = 'left'; g.fillText(`pp · ${Math.round(st.fc)}`, x + 78 + cw + pw, y + 38);
  },
  hiterror(g, st, dt, base) {
    const c = this.cfg, A = c.styleAccent || '#ff7ab8', half = 150, y = 1070, k = half / (st.hit50 || 100);
    rr(g, 960 - half - 10, y - 8, half * 2 + 20, 16, 8); g.fillStyle = 'rgba(22,20,30,.6)'; g.fill();
    const gr = g.createLinearGradient(960 - half, 0, 960 + half, 0); const w3 = (st.hit300 || 20) * k / half / 2, w1 = (st.hit100 || 60) * k / half / 2;
    gr.addColorStop(0, rgba('#ffd84b', .5)); gr.addColorStop(.5 - w1, rgba('#7be0a0', .5)); gr.addColorStop(.5 - w3, rgba('#7cc8ff', .6)); gr.addColorStop(.5 + w3, rgba('#7cc8ff', .6)); gr.addColorStop(.5 + w1, rgba('#7be0a0', .5)); gr.addColorStop(1, rgba('#ffd84b', .5));
    rr(g, 960 - half, y - 3, half * 2, 6, 3); g.fillStyle = gr; g.fill();
    const ax = errors(this, g, st, base, { half, cols: ['#ffffff', '#d4ffe2', '#fff0b8'], tick: (g, x, col) => { g.beginPath(); g.arc(x, y, 3.2, 0, Math.PI * 2); g.fillStyle = col; g.fill(); } });
    g.beginPath(); g.arc(ax, y - 14, 4, 0, Math.PI * 2); g.fillStyle = A; g.fill();
    glass(g, 914, 982, 92, 30, 15, c); g.font = this.font(800, 16); g.fillStyle = '#fff'; g.textAlign = 'center'; g.fillText(`${Math.round(st.ur)} UR`, 960, 1003);
    if (st.nmiss) { glass(g, 1016, 982, 70, 30, 15, c); g.fillStyle = '#ff7a85'; g.fillText(`${st.nmiss} miss`, 1051, 1003); }
  },
  keys(g, st) {
    const c = this.cfg, A = c.styleAccent || '#ff7ab8', xr = 1790, span = 220;
    for (const [k, y] of [['k1', 396], ['k2', 444]]) {
      const key = st.keys?.[k]; if (!key) continue;
      for (const [a, b] of key.presses) { const xs = xr - (st.t - a) * c.keySpeed, xe = b == null ? xr : xr - (st.t - b) * c.keySpeed; if (xe < xr - span) continue; const l = Math.max(xs, xr - span); g.globalAlpha = .3 + .5 * clamp((l - (xr - span)) / span, 0, 1); rr(g, l, y + 8, Math.max(8, xe - l), 24, 12); g.fillStyle = A; g.fill(); }
      g.globalAlpha = 1;
      if (key.down) { g.save(); g.shadowColor = A; g.shadowBlur = 18; rr(g, 1800, y, 110, 40, 20); g.fillStyle = rgba(A, .85); g.fill(); g.restore(); } else glass(g, 1800, y, 110, 40, 20, c);
      g.font = this.font(800, 18); g.fillStyle = '#fff'; g.textAlign = 'center'; g.fillText(`${k.toUpperCase()}  ${key.count}`, 1855, y + 27);
    }
  },
  board(g, st, dt, base) {
    const c = this.cfg, A = c.styleAccent || '#ff7ab8', rows = c.boardRows, pitch = 42, top0 = 444, list = st.board; if (!list?.length) return;
    glass(g, 12, top0 - 12, 330, Math.min(rows, list.length) * pitch + 16, 22, c);
    const pi = list.findIndex(e => e.player), start = this.sm('bstart', 160).to(clamp(pi - 3, 0, Math.max(0, list.length - rows)), dt);
    g.save(); g.beginPath(); g.rect(0, top0 - 6, 420, rows * pitch); g.clip();
    list.forEach((e, i) => {
      let yr = this.boardY.get(e.key); if (!yr) this.boardY.set(e.key, yr = this.sm('by' + e.key, 170));
      const y = top0 + (yr.to(i, dt) - start) * pitch; if (y < top0 - pitch || y > top0 + rows * pitch) return;
      g.globalAlpha = base * (e.player ? 1 : c.boardOpacity + .25);
      if (e.player) { rr(g, 20, y, 314, 36, 18); g.fillStyle = rgba(A, .28); g.fill(); }
      g.save(); g.beginPath(); g.arc(44, y + 18, 13, 0, Math.PI * 2); g.clip(); if (e.avatarImg) g.drawImage(e.avatarImg, 31, y + 5, 26, 26); else { g.fillStyle = '#3a3d44'; g.fillRect(31, y + 5, 26, 26); } g.restore();
      g.textAlign = 'left'; g.font = this.font(e.player ? 800 : 700, 16); g.fillStyle = '#fff'; g.fillText(`${i + 1}. ${e.name}`, 66, y + 23);
      g.textAlign = 'right'; g.font = this.font(800, 15); g.fillStyle = e.player ? '#fff' : 'rgba(255,255,255,.75)'; g.fillText(e.pp == null ? '—' : group(e.pp) + 'pp', 322, y + 23);
    });
    g.restore();
  },
};

export const HUD_STYLES = { diffusion, epure, capsule };
export const HUD_STYLE_NAMES = { reference: 'Référence', diffusion: 'Diffusion', epure: 'Épure', capsule: 'Capsule' };
