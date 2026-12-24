"""Construct a Windows ONLY updater manifest from a versioned, signed release."""
import argparse
import json
import re
from datetime import datetime, timezone
from pathlib import Path

REPO = 'vasan06/Dayloop'
INSTALLER = 'DayLoop-Windows-Setup.exe'
VERSION_RE = re.compile(r'(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)\Z')

def manifest(release, signature):
    version = release['version']
    if not isinstance(version, str) or not VERSION_RE.fullmatch(version):
        raise ValueError('Invalid Windows version')
    if not signature.strip() or not re.fullmatch(r'[A-Za-z0-9+/=]+', signature.strip()):
        raise ValueError('Missing or malformed Tauri updater signature')
    if not isinstance(release['changes'], list) or not all(isinstance(item,str) and item.strip() for item in release['changes']):
        raise ValueError('Invalid Windows release notes')
    return {'version':version, 'notes':'\n'.join(f'- {item}' for item in release['changes']),
            'pub_date':datetime.now(timezone.utc).isoformat().replace('+00:00','Z'),
            'platforms':{'windows-x86_64':{'signature':signature.strip(), 'url':f'https://github.com/{REPO}/releases/download/windows-v{version}/{INSTALLER}'}}}

def main():
    p=argparse.ArgumentParser();p.add_argument('release',type=Path);p.add_argument('signature',type=Path);p.add_argument('output',type=Path)
    args=p.parse_args();data=manifest(json.loads(args.release.read_text()),args.signature.read_text(encoding='utf-8-sig'))
    args.output.write_text(json.dumps(data,indent=2)+'\n',encoding='utf-8')

if __name__=='__main__':main()
