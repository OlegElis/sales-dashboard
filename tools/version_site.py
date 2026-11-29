"""Run with --write after changing the page, a module, a stylesheet or a site config. Default: verify."""
import argparse
import base64
import hashlib
import json
import re
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
PAGE = ROOT / "dashboard.html"
WRITER = ROOT / "pulse-plan-store.js"
MANIFEST = ROOT / "pulse-release.json"
EMPTY = "0" * 16
VERSION = re.compile(r"const WRITER_VERSION='[a-f0-9]{16}';")
TAG = re.compile(r"<(?:script|link)\b[^>]*>", re.I)
URL = re.compile(r'\b(src|href)="([^"]+)"')
SRI = re.compile(r'\s+integrity="[^"]+"')

def digest(data):
    return hashlib.sha256(data).digest()

def meta(html, name, value):
    pattern = r'(<meta name="' + name + r'" content=")[a-f0-9]{16}(">)'
    result, count = re.subn(pattern, lambda m: m[1] + value + m[2], html)
    if count != 1:
        raise ValueError("Missing or duplicate " + name)
    return result

def render(page, writer):
    normal, count = VERSION.subn("const WRITER_VERSION='" + EMPTY + "';", writer)
    if count != 1:
        raise ValueError("Writer version declaration")
    writer_version = digest(normal.encode()).hex()[:16]
    writer = VERSION.sub("const WRITER_VERSION='" + writer_version + "';", normal)
    def tag(match):
        element = match[0]
        url = URL.search(element)
        if not url or element.startswith("<link") and 'rel="stylesheet"' not in element:
            return element
        path = urlsplit(url[2])
        if path.netloc:
            if path.netloc == 'fonts.googleapis.com':
                address = re.sub(r'&v=[^&"]+', '', url[2]) + '&v=BUILD_VERSION'
            elif path.netloc in ('cdnjs.cloudflare.com', 'www.gstatic.com'):
                pinned = re.search(r'/([0-9]+\.[0-9]+\.[0-9]+)/', path.path)
                if not pinned:
                    raise ValueError("Pin external dependency " + path.path)
                address = url[2].split('?')[0] + '?v=' + pinned[1]
            else:
                raise ValueError("Review external site dependency " + path.netloc)
            return element[:url.start(2)] + address + element[url.end(2):]
        asset = ROOT / path.path
        if asset.suffix not in ('.js', '.css') or not asset.is_file():
            raise ValueError("Missing dependency " + path.path)
        raw = writer.encode() if asset == WRITER else asset.read_bytes()
        sha = digest(raw)
        address = path.path + '?v=' + sha.hex()[:16]
        result = element[:url.start(2)] + address + element[url.end(2):]
        return SRI.sub('', result)[:-1] + ' integrity="sha256-' + base64.b64encode(sha).decode() + '">'
    page = meta(meta(TAG.sub(tag,page), 'pulse-build', EMPTY), 'pulse-writer', writer_version)
    build = digest(page.encode()).hex()[:16]
    page = meta(page, 'pulse-build', build).replace('BUILD_VERSION', build)
    manifest = json.dumps({'build': build, 'writer': writer_version}, indent=2) + '\n'
    return {WRITER: writer, PAGE: page, MANIFEST: manifest}

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--write', action='store_true')
    opts = parser.parse_args()
    changed = []
    for path, expected in render(PAGE.read_text(), WRITER.read_text()).items():
        if path.exists() and path.read_text() == expected:
            continue
        changed.append(path.name)
        if opts.write:
            path.write_text(expected)
    if changed and not opts.write:
        raise SystemExit('Run python3 tools/version_site.py --write: ' + ', '.join(changed))
    print('Site release verified' if not changed else 'Updated ' + ', '.join(changed))
