"""Tiny OAuth helpers: catch one redirect on 127.0.0.1, PKCE, form/JSON HTTP."""
import base64
import hashlib
import http.server
import json
import secrets
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
from pathlib import Path

SECRETS = Path(__file__).resolve().parent / "secrets"


def pkce():
    verifier = secrets.token_urlsafe(64)[:96]
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    return verifier, challenge


def catch_code(auth_url, port, path="/callback"):
    """Open the consent page and wait for the redirect carrying ?code=."""
    got = {}

    class H(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            u = urllib.parse.urlparse(self.path)
            if u.path != path:
                self.send_response(404)
                self.end_headers()
                return
            got.update(urllib.parse.parse_qs(u.query))
            self.send_response(200)
            self.send_header("Content-Type", "text/plain")
            self.end_headers()
            self.wfile.write(b"Signed in. You can close this tab and go back to the terminal.")

        def log_message(self, *a):
            pass

    srv = http.server.HTTPServer(("127.0.0.1", port), H)
    print("Opening your browser to sign in. If it doesn't open, visit:\n" + auth_url)
    webbrowser.open(auth_url)
    while "code" not in got and "error" not in got:
        srv.handle_request()
    srv.server_close()
    if "error" in got:
        raise RuntimeError(f"sign-in refused: {got['error'][0]}")
    return got


def request(url, data=None, headers=None, method=None, form=False, timeout=120):
    headers = dict(headers or {})
    body = None
    if data is not None:
        if form:
            body = urllib.parse.urlencode(data).encode()
            headers.setdefault("Content-Type", "application/x-www-form-urlencoded")
        elif isinstance(data, (bytes, bytearray)):
            body = bytes(data)
        else:
            body = json.dumps(data).encode()
            headers.setdefault("Content-Type", "application/json")
    req = urllib.request.Request(url, data=body, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            raw = r.read()
            return r.status, dict(r.headers), (json.loads(raw) if raw and r.headers.get("Content-Type", "").startswith("application/json") else raw)
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"{method or ('POST' if body else 'GET')} {url} -> {e.code}: {e.read().decode(errors='replace')[:800]}") from None


def load(name):
    p = SECRETS / name
    return json.loads(p.read_text()) if p.exists() else None


def save(name, obj):
    SECRETS.mkdir(exist_ok=True)
    p = SECRETS / name
    p.write_text(json.dumps(obj, indent=2))
    p.chmod(0o600)
