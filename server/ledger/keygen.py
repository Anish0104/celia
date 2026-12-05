"""Print a fresh Ed25519 key for .env:  python -m server.ledger.keygen"""
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

from server.ledger.keys import public_hex, seed_hex

if __name__ == "__main__":
    k = Ed25519PrivateKey.generate()
    print(f"LEDGER_SIGNING_KEY={seed_hex(k)}")
    print(f"# public key (safe to share): {public_hex(k)}")
