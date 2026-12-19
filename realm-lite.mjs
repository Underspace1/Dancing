// Lecteur minimal (lecture seule) des fichiers Realm (format de fichier 22 à 24, Realm Core 12 à 14), en JavaScript pur :
// tables, colonnes et objets, avec les types dont l'import lazer a besoin (entiers, booléens, chaînes, liens, listes de liens).
// Pas de dépendance native : la bibliothèque officielle pèse des centaines de Mo.
//
// Rappels du format : en-tête de 24 octets (deux références de « top », « T-DB », versions, drapeau du top actif), ou en
// version « streaming » une référence de fin de fichier. Chaque nœud est un tableau : 4 octets de somme « AAAA », un octet de
// drapeaux (nœud interne, contient des références, drapeau de contexte, type de largeur, largeur), 3 octets de taille.
// Un entier impair est une valeur « marquée » (v * 2 + 1), un entier pair non nul une référence (position dans le fichier).

const WIDTHS = [0, 1, 2, 4, 8, 16, 32, 64];

export function openRealm(buf) {
  if (buf.length < 24 || buf.toString('latin1', 16, 20) !== 'T-DB') throw Error('Ce fichier n’est pas une base Realm.');
  let top = Number(buf[23] & 1 ? buf.readBigUInt64LE(8) : buf.readBigUInt64LE(0));
  if (buf.readBigUInt64LE(0) === 0xffffffffffffffffn) top = Number(buf.readBigUInt64LE(buf.length - 16));   // format « streaming »
  const fmt = buf[23] & 1 ? buf[21] : buf[20];
  if (fmt < 20 || fmt > 24) throw Error(`Format de base Realm ${fmt} non pris en charge.`);

  const hdr = ref => {
    if (!ref || ref + 8 > buf.length || buf.toString('latin1', ref, ref + 4) !== 'AAAA') throw Error(`Base Realm illisible (nœud ${ref}).`);
    const f = buf[ref + 4], wtype = (f >> 3) & 3;
    if (wtype === 3) throw Error('Cette base Realm utilise une compression que Dancing! ne sait pas encore lire.');
    return { inner: !!(f & 0x80), refs: !!(f & 0x40), ctx: !!(f & 0x20), wtype, width: WIDTHS[f & 7], size: (buf[ref + 5] << 16) | (buf[ref + 6] << 8) | buf[ref + 7] };
  };
  const at = (ref, h, i) => {
    const p = ref + 8, w = h.width;
    switch (w) {
      case 0: return 0;
      case 1: return (buf[p + (i >> 3)] >> (i & 7)) & 1;
      case 2: return (buf[p + (i >> 2)] >> ((i & 3) << 1)) & 3;
      case 4: return (buf[p + (i >> 1)] >> ((i & 1) << 2)) & 15;
      case 8: return buf.readInt8(p + i);
      case 16: return buf.readInt16LE(p + 2 * i);
      case 32: return buf.readInt32LE(p + 4 * i);
      default: return Number(buf.readBigInt64LE(p + 8 * i));
    }
  };
  const ints = ref => { const h = hdr(ref), o = new Array(h.size); for (let i = 0; i < h.size; i++) o[i] = at(ref, h, i); return o; };
  // clés d'objets : entiers non signés
  const uints = ref => { const h = hdr(ref), o = new Array(h.size), m = h.width >= 8 && h.width < 64 ? 2 ** h.width : 0; for (let i = 0; i < h.size; i++) { const v = at(ref, h, i); o[i] = m && v < 0 ? v + m : v; } return o; };
  const isRef = v => v !== 0 && v % 2 === 0;
  // chaînes : courtes (largeur fixe), moyennes (fins cumulées + bloc d'octets), longues (une référence par chaîne)
  function strings(ref) {
    const h = hdr(ref), out = new Array(h.size);
    if (!h.refs) {
      if (h.wtype !== 1) { out.fill(''); return out; }
      for (let i = 0; i < h.size; i++) { const s = ref + 8 + i * h.width, pad = buf[s + h.width - 1]; out[i] = pad >= h.width ? null : buf.toString('utf8', s, s + h.width - 1 - pad); }
      return out;
    }
    if (h.ctx) { for (let i = 0; i < h.size; i++) { const r = at(ref, h, i); if (!r) { out[i] = null; continue; } const bh = hdr(r); out[i] = buf.toString('utf8', r + 8, r + 8 + Math.max(0, bh.size - 1)); } return out; }
    const [offRef, blobRef, nullRef] = ints(ref), offs = ints(offRef), nulls = nullRef ? ints(nullRef) : null, base = blobRef + 8;
    for (let i = 0; i < offs.length; i++) { const a = i ? offs[i - 1] : 0, e = offs[i]; out[i] = nulls?.[i] ? null : buf.toString('utf8', base + a, base + Math.max(a, e - 1)); }
    return out;
  }
  // feuilles d'un arbre B+ (listes) : nœuds internes [décalages, enfants…, taille totale]
  function bptree(ref, out = []) {
    const h = hdr(ref);
    if (!h.inner) { for (let i = 0; i < h.size; i++) out.push(at(ref, h, i)); return out; }
    const a = ints(ref); for (let i = 1; i < a.length - 1; i++) if (isRef(a[i])) bptree(a[i], out);
    return out;
  }
  // grappes d'objets : feuille [clés, colonne 0, colonne 1…] ; nœud interne [clés ou rien, profondeur, taille, enfants…]
  function clusters(ref, offset, cb) {
    const h = hdr(ref), a = ints(ref);
    if (h.inner) {
      const depth = a[1] >> 1, keys = isRef(a[0]) ? uints(a[0]) : null;
      for (let i = 3; i < a.length; i++) clusters(a[i], offset + (keys ? keys[i - 3] : (i - 3) * 2 ** (8 * depth)), cb);
      return;
    }
    const keys = isRef(a[0]) ? uints(a[0]) : Array.from({ length: a[0] >> 1 }, (_, i) => i);
    cb(keys.map(k => k + offset), a);
  }

  const topA = ints(top), names = strings(topA[0]), tableRefs = ints(topA[1]);
  const tables = new Map();
  names.forEach((n, i) => tables.set(String(n).replace(/^class_/, ''), tableRefs[i]));

  function table(name) {
    const tref = tables.get(name); if (tref === undefined) return null;
    const t = ints(tref), spec = ints(t[0]), types = ints(spec[0]), cols = strings(spec[1]), attrs = ints(spec[2]), colKeys = spec[5] ? ints(spec[5]) : null;
    const columns = {};
    cols.forEach((n, i) => { const key = colKeys ? colKeys[i] : i; columns[n] = { leaf: Number(BigInt(key) & 0xffffn), type: types[i], list: !!(attrs[i] & 32) }; });
    return {
      name, columns,
      // objets : [{ key, champ: valeur… }] pour les colonnes demandées (chaîne, entier, booléen, lien -> clé, liste -> clés)
      rows(want = Object.keys(columns)) {
        const out = [];
        clusters(t[2], 0, (keys, leafs) => {
          const vals = {};
          for (const c of want) {
            const col = columns[c]; if (!col) continue;
            const ref = leafs[col.leaf + 1]; if (!isRef(ref)) { vals[c] = null; continue; }
            if (col.list) vals[c] = ints(ref).map(r => (isRef(r) ? bptree(r) : []));
            else if (col.type === 2) vals[c] = strings(ref);
            else if (col.type === 12) vals[c] = ints(ref).map(v => (v ? v - 1 : null));
            else vals[c] = ints(ref);
          }
          keys.forEach((key, i) => { const o = { key }; for (const c in vals) o[c] = vals[c]?.[i] ?? null; out.push(o); });
        });
        return out;
      },
    };
  }
  return { format: fmt, tableNames: [...tables.keys()], table };
}
