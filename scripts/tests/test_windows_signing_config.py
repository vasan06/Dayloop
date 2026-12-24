import base64
import sys
from pathlib import Path
import unittest
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from windows_signing_config import canonical_key, verify_key_id


def encoded(comment, record):
    return base64.b64encode(comment + b'\n' + base64.b64encode(record) + b'\n').decode()


class WindowsSigningConfigTest(unittest.TestCase):
    def test_restores_outer_padding_and_whitespace_without_changing_key(self):
        public = encoded(b'untrusted comment: minisign public key: TEST', b'Ed' + bytes(range(40)))
        wrapped = '\r\n ' + '\r\n'.join(public.rstrip('=')[i:i+25] for i in range(0,len(public.rstrip('=')),25)) + ' \n'
        self.assertEqual(canonical_key(wrapped, 'public'), public)

    def test_rejects_wrong_kind_malformed_and_truncated_key(self):
        public = encoded(b'untrusted comment: minisign public key: TEST', b'Ed' + bytes(40))
        for bad,kind in [(public,'private'),('Not a key','private'),(public[:20],'public'),(encoded(b'untrusted comment: minisign public key: TEST',b'Ed'+bytes(12)),'public')]:
            with self.assertRaises(ValueError):canonical_key(bad,kind)

    def test_signing_probe_checks_public_key_identity(self):
        kid=bytes(range(8)); pub=encoded(b'untrusted comment: minisign public key: TEST',b'Ed'+kid+bytes(32))
        signature=lambda key_id:base64.b64encode(b'untrusted comment: signature\n'+base64.b64encode(b'ED'+key_id+bytes(64))+b'\ntrusted comment: test\n'+base64.b64encode(bytes(64))+b'\n').decode()
        verify_key_id(pub,signature(kid))
        with self.assertRaises(ValueError):verify_key_id(pub,signature(b'wrong-id'))
