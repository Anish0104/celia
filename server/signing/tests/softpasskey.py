"""A software passkey for tests: one P-256 key that makes genuine WebAuthn assertions, so the
real py_webauthn verification runs. Not a platform authenticator; tests only."""
import base64
import hashlib
import json

import cbor2
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec

RP_ID, ORIGIN = "localhost", "http://localhost:3000"


def b64u(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


class SoftPasskey:
    """A minimal platform authenticator: one P-256 key, user verification always performed."""

    def __init__(self, user="judge-1"):
        self.key = ec.generate_private_key(ec.SECP256R1())
        self.cred_id = b64u(b"cred-" + user.encode())
        self.user = user
        self.count = 0

    def stored(self) -> dict:
        n = self.key.public_key().public_numbers()
        cose = cbor2.dumps({1: 2, 3: -7, -1: 1, -2: n.x.to_bytes(32, "big"), -3: n.y.to_bytes(32, "big")})
        return {"credential_id": self.cred_id, "public_key": b64u(cose), "sign_count": 0,
                "user": self.user, "created_at": "2026-12-05T00:00:00Z"}

    def assert_(self, challenge: bytes, origin=ORIGIN, rp_id=RP_ID) -> dict:
        self.count += 1
        client_data = json.dumps({"type": "webauthn.get", "challenge": b64u(challenge),
                                  "origin": origin, "crossOrigin": False}).encode()
        auth_data = hashlib.sha256(rp_id.encode()).digest() + bytes([0x05]) + self.count.to_bytes(4, "big")
        sig = self.key.sign(auth_data + hashlib.sha256(client_data).digest(), ec.ECDSA(hashes.SHA256()))
        return {"id": self.cred_id, "rawId": self.cred_id, "type": "public-key",
                "response": {"authenticatorData": b64u(auth_data), "clientDataJSON": b64u(client_data),
                             "signature": b64u(sig), "userHandle": b64u(self.user.encode())},
                "clientExtensionResults": {}}
