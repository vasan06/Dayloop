"""Validate updater signing input before an expensive native build.

Temporary normalized keys are captured by the parent PowerShell process, not logged.
This is a format/key-ID check only; Tauri signs the probe and minisign later verifies
its cryptography against the shipped public key.
"""
import base64
import binascii
import json
import os
import re
import sys
from pathlib import Path


def _decode(value, label):
    compact = ''.join(value.split())
    if not compact or not re.fullmatch(r'[A-Za-z0-9+/]+={0,2}', compact):
        raise ValueError(f'Invalid {label} encoding; copy the complete value from the original file.')
    # GitHub pastes can omit a trailing padding character or add line wrapping.
    # Decoded content, headers and exact record sizes are still validated below.
    unpadded = compact.rstrip('=')
    if len(unpadded) % 4 == 1:
        raise ValueError(f'Truncated {label}; copy the complete value from the original file.')
    try:
        return base64.b64decode(unpadded + '=' * (-len(unpadded) % 4), validate=True)
    except binascii.Error:
        raise ValueError(f'Invalid {label} encoding; copy the complete value from the original file.') from None


def canonical_key(value, kind):
    decoded = _decode(value, f'Tauri {kind} key')
    lines = decoded.splitlines()
    expected = b'encrypted secret key' if kind == 'private' else b'public key'
    size = 158 if kind == 'private' else 42
    if len(lines) != 2 or not lines[0].startswith(b'untrusted comment:') or expected not in lines[0]:
        raise ValueError(f'Wrong or incomplete Tauri {kind} key; use the original matching key file.')
    try:
        record = base64.b64decode(lines[1], validate=True)
    except binascii.Error:
        raise ValueError(f'Corrupt Tauri {kind} key record.') from None
    if len(record) != size or record[:2] not in (b'Ed', b'ED'):
        raise ValueError(f'Incomplete or unsupported Tauri {kind} key record.')
    return base64.b64encode(decoded).decode('ascii')


def verify_key_id(public, signature):
    public_record = base64.b64decode(base64.b64decode(canonical_key(public,'public')).splitlines()[1])
    lines = _decode(signature, 'probe signature').splitlines()
    try:
        if len(lines) != 4:
            raise ValueError
        sig = base64.b64decode(lines[1],validate=True)
        if len(sig) != 74 or sig[:2] not in (b'Ed',b'ED') or sig[2:10] != public_record[2:10]:
            raise ValueError
    except (binascii.Error, ValueError):
        raise ValueError('Signing probe does not match the configured public key.') from None


def main():
    try:
        pub=canonical_key(os.environ.get('DAYLOOP_WINDOWS_UPDATER_PUBLIC_KEY',''),'public')
        if sys.argv[1:] == ['--public-only']:
            print(pub)
        elif len(sys.argv)==2:
            verify_key_id(pub,Path(sys.argv[1]).read_text(encoding='utf-8-sig'))
            print('Signing probe key ID matches configured public key.')
        else:
            private=canonical_key(os.environ.get('TAURI_SIGNING_PRIVATE_KEY',''),'private')
            # Do not invoke this standalone in CI; the calling PowerShell captures stdout.
            print(json.dumps({'private':private,'public':pub}))
    except ValueError as exc:
        print(f'Signing preflight: {exc}',file=sys.stderr)
        return 1
    return 0

if __name__=='__main__':sys.exit(main())
