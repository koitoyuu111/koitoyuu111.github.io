"""Rebuild the small, anonymous mesh set used by src/lib/optics.ts.

Run manually from the repository root with Python 3, outside the site build.
Source and license are documented in THIRD_PARTY.md and public/rhine/LICENSE.txt.
"""
from pathlib import Path
import json
import struct
import urllib.request
import hashlib

ROOT = 'https://raw.githubusercontent.com/Rhine-Music-Database/Rhine-Music-Database/main/Assets/'
OUT = Path('public/rhine')
OUT.mkdir(parents=True, exist_ok=True)


def read(path, extent=None):
    headers = {'Range': 'bytes=%s-%s' % extent} if extent else {}
    with urllib.request.urlopen(urllib.request.Request(ROOT + path, headers=headers), timeout=40) as response:
        if extent and response.status != 206:
            raise ValueError('Expected a partial response for geometry.')
        return response.read()


def extract(path, mapping):
    header = read(path, (0, 23999))
    length = struct.unpack_from('<I', header, 12)[0]
    doc = json.loads(header[20:20+length])
    offsets = {}
    for node in doc['nodes']:
        if 'mesh' not in node or node['mesh'] not in mapping:
            continue
        mesh = node['mesh']
        expected, channel = mapping[mesh]
        if expected not in node['name'] or any(k in node for k in ('translation', 'rotation', 'scale', 'matrix')):
            raise ValueError(node)
        for p in doc['meshes'][mesh]['primitives']:
            for slot in (p['attributes']['POSITION'], p['attributes']['NORMAL'], p['indices']):
                a = doc['accessors'][slot]
                view = doc['bufferViews'][a['bufferView']]
                start = length + 28 + view.get('byteOffset', 0) + a.get('byteOffset', 0)
                fmt = '<' + {'SCALAR':'', 'VEC3':'3'}[a['type']] + {5123:'H', 5125:'I', 5126:'f'}[a['componentType']]
                end = start + struct.calcsize(fmt)*a['count']
                offsets[slot] = [start, end, fmt]
    # Read only original geometric parts. No lettering, symbols or image data.
    chunks = []
    for start, end, fmt in sorted(offsets.values()):
        if chunks and chunks[-1][1] == start:
            chunks[-1][1] = end
        else:
            chunks.append([start,end])
    arrays = {}
    from concurrent.futures import ThreadPoolExecutor
    with ThreadPoolExecutor(5) as pool:
        streams = [pool.submit(read, path, (lo, hi-1)) for lo, hi in chunks]
        for (lo,hi), stream in zip(chunks, streams):
            data = stream.result()
            assert len(data) == hi-lo
            for slot,(start,end,fmt) in offsets.items():
                if lo <= start < hi:
                    arrays[slot] = list(struct.iter_unpack(fmt, data[start-lo:end-lo]))
    verts, indices = {}, []
    for mesh, (expected, channel) in mapping.items():
        for p in doc['meshes'][mesh]['primitives']:
            positions, normals = [arrays[p['attributes'][k]] for k in ('POSITION','NORMAL')]
            for (idx,) in arrays[p['indices']]:
                x,y,z = positions[idx]
                packed = struct.pack('<hhhbbbB',round(x*11900),round((y-1.85)*11900),round((z-.038)*11900),
                                     *(round(n*127) for n in normals[idx]), channel)
                indices.append(verts.setdefault(packed, len(verts)))
    return struct.pack('<II', len(verts), len(indices))+b''.join(verts)+struct.pack('<%dH'%len(indices),*indices)


if __name__ == '__main__':
    tracks = json.loads(read('animation/boot-tracks.json'))
    (OUT/'boot-tracks.json').write_text(json.dumps(tracks, separators=(',',':')), encoding='utf-8')
    paper = extract('models/archive-assembly.glb', {
        0: ('Frosted_Polymer',0), 1: ('Ivory_Edges',1), 2: ('Optical_Diffuser',2),
        5: ('Optical_Edges',3), 12: ('Index_Inlay',4), 13: ('Case_Engraving.',5),
        14: ('Case_Engraving_Highlight',6), 15: ('Case_Engraving_Highlight',7),
        16: ('Titanium_Fasteners',8)
    })
    glass = extract('models/glass/archive-assembly.glb', {
        4: ('Limb_Fasteners',8), 5: ('Limb_Glass',0)
    })
    blob = paper+glass
    Path('tools/optics-parts.bin').write_bytes(blob)
    print(len(blob), hashlib.sha256(blob).hexdigest())
