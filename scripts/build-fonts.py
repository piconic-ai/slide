#!/usr/bin/env -S uv run --quiet --script
# /// script
# requires-python = ">=3.11"
# dependencies = ["brotli==1.1.0", "fonttools==4.60.1", "uharfbuzz==0.50.2"]
# ///
"""Cut the service's two faces into the files under public/fonts/.

Usage: uv run scripts/build-fonts.py [--common] [DIRECTORY]

Run it when scripts/fonts.test.mjs names a character that is missing. The two
faces come from the Google Fonts repository at a fixed commit (SIL Open Font
License 1.1) and are checked against their digests; DIRECTORY keeps them
between runs (a temporary one by default). What it writes:

- outfit.<hash>.woff2: Latin letters, digits and signs, weights 700 to 800.
- seed-700.<hash>.woff2, seed-800.<hash>.woff2: Japanese in the service's own
  labels and headings (scripts/ui-characters.mjs).
- seed-<hash>/<weight>-common-<n>.woff2: the 2,400 characters that Japanese pages
  use most and the service's own words do not, 12 to a file, for the names and
  titles that people write. Which ones they are is kept in the list below, so
  the files stay as they are when the service's words change; --common chooses
  them anew.
- seed-<hash>/<weight>-<first>.woff2: every other character of LINE Seed JP, 128
  code points to a file. The hash of all these is in the folder, since one in
  each name would double their rules' compressed size.
- src/site/fonts.generated.json: the files and what each one holds, and how wide
  the characters of Outfit are, in their order (src/site/name-width.ts).
"""
import hashlib
import io
import json
import re
import subprocess
import sys
import tempfile
import urllib.request
from pathlib import Path

import uharfbuzz as hb
from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.ttLib.tables.otBase import USE_HARFBUZZ_REPACKER
from fontTools.varLib import instancer

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'public/fonts'
LISTED = 'src/site/fonts.generated.json'
SOURCE = 'https://raw.githubusercontent.com/google/fonts'
SEED = f'{SOURCE}/50f6edd14f3b6b4c4f56ae2ac86f4715554dd4d6/ofl/lineseedjp'
OUTFIT = f'{SOURCE}/c6f965a0afa8fa6ceb9909884fc9a6c035b5a29f/ofl/outfit'
FACES = {
    'outfit': (
        f'{OUTFIT}/Outfit%5Bwght%5D.ttf',
        'fc7287273e66929776e2ba54f144fe699080bec29f61bf649d70d871468aeade',
    ),
    700: (
        f'{SEED}/LINESeedJP-Bold.ttf',
        '53490f437af892d2ae7cf3bdc5ebef9db33ded119d2a53a6d447ac451d61fbd7',
    ),
    800: (
        f'{SEED}/LINESeedJP-ExtraBold.ttf',
        '649849e9e6881be25ac7bf5b02e9ea8d98e1dbfdffc5416784319731969e48ab',
    ),
}
# How much each character is used on Japanese pages: Google Fonts' slices, the
# most used last (Apache License 2.0). Only their order is taken.
USE = (
    'https://raw.githubusercontent.com/googlefonts/nam-files/'
    '80f8e537a43ff6754810666709740dc18de8a17f/slices/japanese_default.txt',
    '3032f27de94485ab2885c14b927b35d12e31a281ad4eb287b9ec28fe45b8509d',
)
COMMON = 2400
EACH = 12
# Latin with the accents of European and Vietnamese names, and the signs.
LATIN = [
    *range(0x20, 0x7F), *range(0xA0, 0x180), *range(0x1E00, 0x1F00),
    *range(0x2010, 0x2028), *range(0x2030, 0x203B), 0x20AC, 0x2122,
    *range(0x2190, 0x219A), 0x2212,
]
# Kana, Japanese punctuation and the full-width forms, whatever the words are.
KANA = [*range(0x3000, 0x3020), *range(0x3041, 0x3100), *range(0xFF01, 0xFFA0)]
# What LINE Seed JP is asked for. Letters and signs below stay with the Latin face,
# or an arrow on an English page would bring in the Japanese one.
JAPANESE = [
    range(0x3000, 0xA000), range(0xF900, 0xFB00), range(0xFF00, 0xFFF0),
    range(0x20000, 0x30000),
]
BLOCK = 128


def fetched(source, path):
    url, digest = source
    if not path.exists():
        with urllib.request.urlopen(url) as response:
            path.write_bytes(response.read())
    if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
        sys.exit(f'{path} is not the file this script was written for')
    return path


def source(name, directory):
    path = fetched(FACES[name], directory / f'{name}.ttf')
    # The same input gives the same bytes, so the time is not written.
    return TTFont(path, recalcTimestamp=False)


def by_use(directory):
    """Every character of the slices, the most used first."""
    text = fetched(USE, directory / 'use.txt').read_text()
    slices = re.findall(r'^subsets \{\n(.*?)^\}', text, re.DOTALL | re.MULTILINE)
    order = {}
    for one in reversed(slices):
        for code in re.findall(r'^  codepoints: (\d+)', one, re.MULTILINE):
            order.setdefault(int(code))
    return list(order)


def cut(font, characters):
    options = subset.Options()
    options.flavor = 'woff2'
    options.hinting = False
    options.name_IDs = [0, 1]  # The copyright and the family.
    options.layout_features = ['ccmp', 'kern', 'mark', 'mkmk']
    # Vertical text and alternate forms are not used on the service's pages.
    options.drop_tables += ['BASE', 'VORG', 'vhea', 'vmtx']
    subsetter = subset.Subsetter(options)
    subsetter.populate(unicodes=characters)
    subsetter.subset(font)
    data = io.BytesIO()
    font.flavor = 'woff2'
    # HarfBuzz is here to measure; the files stay as fontTools packs them.
    font.cfg[USE_HARFBUZZ_REPACKER] = False
    font.save(data)
    return data.getvalue()


def named(name, data):
    """The file's name, which changes with its content."""
    return f'{name}.{hashlib.sha256(data).hexdigest()[:16]}.woff2'


def ranges(characters):
    """The `unicode-range` of the characters."""
    spans = []
    for character in sorted(characters):
        if spans and spans[-1][1] == character - 1:
            spans[-1][1] = character
        else:
            spans.append([character, character])
    return ','.join(
        f'U+{a:X}' if a == b else f'U+{a:X}-{b:X}' for a, b in spans
    )


def characters(spans):
    """The characters of a `unicode-range`."""
    ends = (span[2:].split('-') for span in spans.split(','))
    return [
        c for pair in ends
        for c in range(int(pair[0], 16), int(pair[-1], 16) + 1)
    ]


def latin_file(directory):
    """Outfit's file: its bytes, and the characters in it."""
    outfit = instancer.instantiateVariableFont(
        source('outfit', directory), {'wght': (700, 800)},
    )
    latin = set(LATIN) & set(outfit.getBestCmap())
    return cut(outfit, latin), latin


def latin_widths(data, latin):
    """How wide the characters of the file are at weight 800, in thousandths of
    their size: each by itself, and what two of ASCII lose or gain side by side.
    Measured in the file as it is served, which has no ligatures."""
    plain = io.BytesIO()
    file = TTFont(io.BytesIO(data))
    file.flavor = None
    file.save(plain)
    font = hb.Font(hb.Face(plain.getvalue()))
    font.set_variations({'wght': 800})
    assert font.face.upem == 1000

    def width(text):
        buffer = hb.Buffer()
        buffer.add_str(text)
        buffer.guess_segment_properties()
        hb.shape(font, buffer)
        return sum(place.x_advance for place in buffer.glyph_positions)

    ascii = {chr(c): width(chr(c)) for c in range(0x20, 0x7F)}
    kerns = {
        a + b: width(a + b) - ascii[a] - ascii[b] for a in ascii for b in ascii
    }
    return {
        'widths': [width(chr(c)) for c in sorted(latin)],
        'kerns': '\n'.join(f'{pair}{by}' for pair, by in kerns.items() if by),
    }


def chosen(directory, has, service, choose_common):
    """The characters names use most, EACH to a file, the most used first."""
    if choose_common:
        most = [c for c in by_use(directory) if c in has - service][:COMMON]
        return [sorted(most[at:at + EACH]) for at in range(0, COMMON, EACH)]
    kept = json.loads((ROOT / LISTED).read_text())['names']['common']
    return [characters(one) for one in kept]


def blocks_of(rest):
    """The other characters, BLOCK code points to a file."""
    blocks = {}
    for character in sorted(rest):
        blocks.setdefault(character // BLOCK * BLOCK, []).append(character)
    return {f'{first:x}': own for first, own in blocks.items()}


def write(files, listed):
    """Everything is made by now, so a failure above leaves the old files alone."""
    for old in OUT.glob('**/*.woff2'):
        old.unlink()
    for old in OUT.glob('seed-*/'):
        old.rmdir()
    for name, data in files.items():
        (OUT / name).parent.mkdir(parents=True, exist_ok=True)
        (OUT / name).write_bytes(data)
    (ROOT / LISTED).write_text(json.dumps(listed))
    subprocess.run(
        ['node_modules/.bin/oxfmt', '--write', LISTED], cwd=ROOT, check=True,
    )
    size = sum(map(len, files.values()))
    print(f'{len(files)} files, {size / 1024 / 1024:.1f} MB')


def main(directory, choose_common):
    words = json.loads(subprocess.run(
        ['node', 'scripts/ui-characters.mjs', '--json'],
        cwd=ROOT, check=True, capture_output=True, text=True,
    ).stdout)
    data, latin = latin_file(directory)
    listed = {
        'outfit': {
            'file': named('outfit', data),
            'range': ranges(latin),
            **latin_widths(data, latin),
        },
        'main': {},
    }
    files = {listed['outfit']['file']: data}

    # The two weights hold the same characters.
    has = {
        c for c in source(700, directory).getBestCmap()
        if any(c in part for part in JAPANESE)
    }
    assert has <= set(source(800, directory).getBestCmap())
    service = set(has)
    for weight, group in ((700, 'labels'), (800, 'headings')):
        own = (set(KANA) | set(map(ord, words[group]))) & has
        data = cut(source(weight, directory), own)
        name = named(f'seed-{weight}', data)
        listed['main'][weight] = {'file': name, 'range': ranges(own)}
        files[name] = data
        service &= own

    common = chosen(directory, has, service, choose_common)
    blocks = blocks_of(has - {c for one in common for c in one})
    parts = blocks | {f'common-{n}': own for n, own in enumerate(common)}
    small = {
        f'{weight}-{name}.woff2': cut(source(weight, directory), own)
        for weight in (700, 800)
        for name, own in parts.items()
    }
    folder = f"seed-{hashlib.sha256(b''.join(small.values())).hexdigest()[:16]}"
    files |= {f'{folder}/{name}': data for name, data in small.items()}
    listed['names'] = {
        'folder': folder,
        'common': [ranges(one) for one in common],
        'size': BLOCK,
        'first': list(blocks),
    }
    write(files, listed)


if __name__ == '__main__':
    arguments = sys.argv[1:]
    choose = '--common' in arguments
    kept = [one for one in arguments if one != '--common']
    if kept:
        main(Path(kept[0]), choose)
    else:
        with tempfile.TemporaryDirectory() as temporary:
            main(Path(temporary), choose)
