"""Generate an unpublished Venera source draft without changing the live index."""
import argparse
import json
import re
from pathlib import Path
from urllib.parse import urlsplit


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('url')
    parser.add_argument('name')
    parser.add_argument('key')
    args = parser.parse_args()
    url = urlsplit(args.url)
    if url.scheme not in ('http', 'https') or not url.hostname or url.username or url.password:
        parser.error('url must be an HTTP(S) website address without credentials')
    if not re.fullmatch(r'[a-z][a-z0-9_]*', args.key):
        parser.error('key must start with a lowercase letter and contain lowercase letters, digits or underscores')
    root = Path(__file__).resolve().parents[1]
    entries = json.loads((root / 'index.json').read_text(encoding='utf-8'))
    if any(entry['key'] == args.key for entry in entries):
        parser.error('key already exists in index.json')
    filename = args.key + '.js'
    if (root / filename).exists():
        parser.error('source file already exists')
    drafts = root / 'drafts'
    drafts.mkdir(exist_ok=True)
    target = drafts / filename
    values = {
        'name': args.name,
        'key': args.key,
        'version': '0.1.0',
        'minAppVersion': '1.6.0',
        'url': 'https://raw.githubusercontent.com/ChopDream/venera-source-hub/main/' + filename,
        'baseUrl': args.url.rstrip('/'),
    }
    lines = ['class GeneratedSource extends ComicSource {']
    for key, value in values.items():
        lines.append(f'    {key} = {json.dumps(value, ensure_ascii=False)};')
    for feature in ('search', 'comic', 'chapter'):
        lines.append(f'    {feature} = {{ load: async () => {{ throw new Error("待实现并验证"); }} }};')
    lines.append('}')
    try:
        with target.open('x', encoding='utf-8') as output:
            output.write('\n'.join(lines) + '\n')
    except FileExistsError:
        parser.error('draft already exists; refusing to overwrite')
    print(f'DRAFT {target}')
    print('Implement and verify search, details, chapters and images before adding this file to index.json.')


if __name__ == '__main__':
    main()
