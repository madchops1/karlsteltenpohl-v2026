"""One-time: connect the Robot and Puppy Facebook Page for posting.

Opens Facebook's permission pop-up in the browser, catches the answer on localhost, swaps it for a
long-lived token and saves the Page's own token (which never expires) to social/secrets/facebook.json.
Needs "app_secret" in that file (developers.facebook.com → the app → App settings → Basic).
"""
import http.server
import json
import secrets
import subprocess
import threading
import urllib.parse
from pathlib import Path

import httpx

APP_ID = "1183294004417285"       # RobotAndPuppy Publisher
PORT = 8765
REDIRECT = f"http://localhost:{PORT}/"
SCOPES = "pages_show_list,pages_read_engagement,pages_manage_posts"
G = "https://graph.facebook.com/v23.0"
FILE = Path(__file__).resolve().parent.parent / "secrets" / "facebook.json"

state = secrets.token_urlsafe(16)
got = {}


class H(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        q = dict(urllib.parse.parse_qsl(urllib.parse.urlparse(self.path).query))
        if q.get("state") == state and ("code" in q or "error" in q):
            got.update(q)
            msg = "Done. You can close this tab and go back to Claude." if "code" in q else f"Facebook said: {q.get('error_description', q.get('error'))}"
        else:
            msg = "Waiting for Facebook…"
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.end_headers()
        self.wfile.write(f"<p style='font:20px sans-serif;margin:3em'>{msg}</p>".encode())

    def log_message(self, *a):
        pass


def main():
    s = json.loads(FILE.read_text())
    secret = s.get("app_secret", "").strip()
    if not secret or "PASTE" in secret:
        raise SystemExit("put the app secret in social/secrets/facebook.json first")

    srv = http.server.HTTPServer(("localhost", PORT), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    url = "https://www.facebook.com/v23.0/dialog/oauth?" + urllib.parse.urlencode({
        "client_id": APP_ID, "redirect_uri": REDIRECT, "state": state, "scope": SCOPES,
        "response_type": "code", "auth_type": "rerequest"})
    subprocess.run(["open", url])
    print("opened Facebook's permission pop-up in your browser; waiting…", flush=True)
    import time
    for _ in range(600):
        if got:
            break
        time.sleep(0.5)
    srv.shutdown()
    if "code" not in got:
        raise SystemExit(f"no answer from Facebook: {got or 'timed out'}")

    short = httpx.get(f"{G}/oauth/access_token", params={"client_id": APP_ID, "client_secret": secret,
                      "redirect_uri": REDIRECT, "code": got["code"]}, timeout=30).json()
    if "access_token" not in short:
        raise SystemExit(f"code swap failed: {short.get('error', short)}")
    long = httpx.get(f"{G}/oauth/access_token", params={"grant_type": "fb_exchange_token", "client_id": APP_ID,
                     "client_secret": secret, "fb_exchange_token": short["access_token"]}, timeout=30).json()
    ut = long.get("access_token") or short["access_token"]
    pages = httpx.get(f"{G}/me/accounts", params={"fields": "id,name,tasks,access_token", "access_token": ut},
                      timeout=30).json().get("data", [])
    print("pages this login can manage:", [p["name"] for p in pages] or "none")
    rp = [p for p in pages if "robot" in p["name"].lower()]
    s["user_token"] = ut
    if rp:
        p = rp[0]
        s.update(page_id=p["id"], page_name=p["name"], page_token=p["access_token"], page_tasks=p.get("tasks"))
    FILE.write_text(json.dumps(s, indent=2) + "\n")
    FILE.chmod(0o600)
    if not rp:
        raise SystemExit("logged in, but the Robot and Puppy Page wasn't shared: tick it in the pop-up")
    print(f"saved: {p['name']} ({p['id']}), tasks {p.get('tasks')}")


if __name__ == "__main__":
    main()
