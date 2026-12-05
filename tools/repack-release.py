"""Fabrique un nouvel installateur Dancing! sans rien compiler.

L'installateur publié = programme d'installation + archive .zip de l'appli complète (Dancing!.exe, danser, tosu, Node,
Chromium, node_modules, code) + 8 octets (position de l'archive) + « DNCPAYLD ». Ce script garde tout, sauf le code de
l'appli, remplacé par celui du dépôt : fichiers .mjs, package.json, README.md, RELEASE_NOTES.md (+ .en.md), dossiers web/ et store/,
plus edition.json (osu ou quaver) : la version que Dancing! ouvre par défaut.
Il suffit tant que les programmes eux-mêmes (Dancing!.exe, danser, tosu, dépendances Node) ne changent pas.

    python3 tools/repack-release.py <installateur de base.exe> <dossier du dépôt> <nouvel installateur.exe> [osu|quaver]
"""
import json
import os
import struct
import sys
import zipfile

MAGIC = b'DNCPAYLD'
SKIP = {'dancing.test.mjs', 'make-store-widgets.mjs'}
DIRS = ('web', 'store')


def code_files(repo):
    """Fichiers du dépôt à mettre dans l'appli : chemin dans l'archive -> chemin sur le disque."""
    out = {}
    for name in sorted(os.listdir(repo)):
        if (name.endswith('.mjs') and name not in SKIP) or name in ('package.json', 'README.md', 'RELEASE_NOTES.md', 'RELEASE_NOTES.en.md'):
            out[name] = os.path.join(repo, name)
    for d in DIRS:
        for base, _, files in os.walk(os.path.join(repo, d)):
            for f in files:
                full = os.path.join(base, f)
                out[os.path.relpath(full, repo).replace(os.sep, '/')] = full
    return out


def main(base_exe, repo, out_exe, edition='osu'):
    if edition not in ('osu', 'quaver'):
        sys.exit('Édition inconnue : osu ou quaver.')
    data = open(base_exe, 'rb').read()
    if data[-8:] != MAGIC:
        sys.exit('Ce fichier n’est pas un installateur Dancing! (signature absente).')
    off = struct.unpack('<Q', data[-16:-8])[0]
    stub, payload = data[:off], data[off:-16]
    tmp_in = out_exe + '.base.zip'
    open(tmp_in, 'wb').write(payload)
    new = code_files(repo)
    version = json.load(open(os.path.join(repo, 'package.json'), encoding='utf-8'))['version']
    tmp_out = out_exe + '.zip'
    kept = replaced = 0
    with zipfile.ZipFile(tmp_in) as src, zipfile.ZipFile(tmp_out, 'w', zipfile.ZIP_DEFLATED, compresslevel=6) as dst:
        for info in src.infolist():
            rel = info.filename[2:] if info.filename.startswith('./') else info.filename
            if rel in new or rel == 'edition.json':
                continue  # remplacé plus bas par la version du dépôt
            dst.writestr(info, src.read(info), compress_type=info.compress_type)
            kept += 1
        for rel, path in new.items():
            dst.write(path, './' + rel)
            replaced += 1
        dst.writestr('edition.json', json.dumps({'edition': edition}))
    with open(out_exe, 'wb') as f:
        f.write(stub)
        with open(tmp_out, 'rb') as z:
            while chunk := z.read(1 << 20):
                f.write(chunk)
        f.write(struct.pack('<Q', len(stub)) + MAGIC)
    os.remove(tmp_in)
    os.remove(tmp_out)
    print(f'Dancing! {version} ({edition}) : {replaced} fichiers de code mis à jour, {kept} gardés -> {out_exe} '
          f'({os.path.getsize(out_exe) / 1048576:.0f} Mo)')


if __name__ == '__main__':
    if len(sys.argv) not in (4, 5):
        sys.exit(__doc__)
    main(*sys.argv[1:])
