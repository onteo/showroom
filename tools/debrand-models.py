"""Blank the pictures of maker's marks inside the car models.

The game already leaves the marked parts out, but the pictures themselves would still ship in
the model files. This overwrites them in place with one dark pixel. Geometry, vertex order and
file layout stay as they are, so the baked occlusion files keep matching.

Run from the repository root: python3 tools/debrand-models.py
"""
import base64
import json
import pathlib
import struct

# One opaque dark pixel.
PNG = base64.b64decode(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGMQExMHAACJAEQLtaoxAAAAAElFTkSuQmCC'
)
MARKED = {
    'sf26.glb': ['sf25_decals', 'sf25_decals2', 'sf25_sw_decals', 'numbers', 'gp21_cinture.005',
                 'tyre_sides', 'tyre_tread'],
    'roadster.glb': ['Material.003', 'Material.010', 'LOGO', 'Steering_Wheel_Logo', 'CENTENARIO'],
}


def textures(material):
    pbr = material.get('pbrMetallicRoughness', {})
    slots = [pbr.get('baseColorTexture'), material.get('emissiveTexture')]
    return [s['index'] for s in slots if s]


def picture(gltf, index):
    texture = gltf['textures'][index]
    webp = texture.get('extensions', {}).get('EXT_texture_webp', {})
    return webp.get('source', texture.get('source'))


for name, marked in MARKED.items():
    path = pathlib.Path('public/models') / name
    data = bytearray(path.read_bytes())
    length = struct.unpack('<I', data[12:16])[0]
    gltf = json.loads(data[20:20 + length])
    start = 20 + length + 8
    blank, kept = set(), set()
    for material in gltf['materials']:
        group = blank if material.get('name') in marked else kept
        group.update(picture(gltf, t) for t in textures(material))
    for index in sorted(blank - kept):
        image = gltf['images'][index]
        view = gltf['bufferViews'][image['bufferView']]
        at, size = start + view.get('byteOffset', 0), view['byteLength']
        if size <= len(PNG):
            continue
        data[at:at + size] = PNG + bytes(size - len(PNG))
        view['byteLength'] = len(PNG)
        image['mimeType'] = 'image/png'
        print(name, image.get('name', index), size, 'bytes blanked')
    shared = blank & kept
    if shared:
        print(name, 'shared with unmarked materials, left alone:', shared)
    # Keep the header the same length, so every offset in the file still holds.
    text = json.dumps(gltf, separators=(',', ':'), ensure_ascii=False).encode()
    assert len(text) <= length, 'The header grew'
    data[20:20 + length] = text + b' ' * (length - len(text))
    path.write_bytes(data)
