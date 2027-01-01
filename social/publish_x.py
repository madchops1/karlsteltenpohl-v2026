"""Post a short to X (@madchops1) with the video attached.

Setup (once):
  1. developer.x.com: create a Project + App, add pay-per-use credit.
  2. App settings > User authentication: OAuth 2.0, type "Web App / Automated
     app or bot", permissions Read and write, callback URL exactly
       http://127.0.0.1:8764/callback
  3. Save the OAuth 2.0 Client ID and Client Secret to
       social/secrets/x_client.json  as  {"client_id": "...", "client_secret": "..."}
  4. .venv/bin/python publish_x.py auth

Cost: X bills per request. A post is ~$0.015, but one containing a URL is
~$0.20, so the daily post carries no link; the site lives on the profile.
"""
import json
import sys
import time
import urllib.parse
import uuid
from base64 import b64encode
from pathlib import Path

from oauth_local import catch_code, load, pkce, request, save

API = "https://api.x.com"
PORT = 8764
REDIRECT = f"http://127.0.0.1:{PORT}/callback"
SCOPES = "tweet.read tweet.write users.read media.write offline.access"
CHUNK = 4 * 1024 * 1024


def _client():
    c = load("x_client.json")
    if not c:
        raise SystemExit("Missing social/secrets/x_client.json (see setup at the top of publish_x.py)")
    basic = b64encode(f"{c['client_id']}:{c['client_secret']}".encode()).decode()
    return c["client_id"], {"Authorization": f"Basic {basic}"}


def auth():
    cid, basic = _client()
    verifier, challenge = pkce()
    state = uuid.uuid4().hex
    url = "https://x.com/i/oauth2/authorize?" + urllib.parse.urlencode({
        "response_type": "code", "client_id": cid, "redirect_uri": REDIRECT, "scope": SCOPES,
        "state": state, "code_challenge": challenge, "code_challenge_method": "S256",
    })
    got = catch_code(url, PORT)
    if got.get("state", [""])[0] != state:
        raise SystemExit("OAuth state mismatch; try again")
    _, _, tok = request(f"{API}/2/oauth2/token", {
        "grant_type": "authorization_code", "code": got["code"][0], "redirect_uri": REDIRECT,
        "code_verifier": verifier, "client_id": cid,
    }, headers=basic, form=True)
    save("x_token.json", {"refresh_token": tok["refresh_token"]})
    print("X signed in; refresh token saved.")


def _access_token():
    cid, basic = _client()
    t = load("x_token.json")
    if not t:
        raise SystemExit("Not signed in to X: run  .venv/bin/python publish_x.py auth")
    _, _, tok = request(f"{API}/2/oauth2/token", {
        "grant_type": "refresh_token", "refresh_token": t["refresh_token"], "client_id": cid,
    }, headers=basic, form=True)
    save("x_token.json", {"refresh_token": tok["refresh_token"]})  # X rotates refresh tokens
    return tok["access_token"]


def _multipart(fields, file_field, file_bytes):
    b = uuid.uuid4().hex
    parts = []
    for k, v in fields.items():
        parts.append(f'--{b}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode())
    parts.append(f'--{b}\r\nContent-Disposition: form-data; name="{file_field}"; filename="chunk"\r\nContent-Type: application/octet-stream\r\n\r\n'.encode())
    parts.append(file_bytes)
    parts.append(f"\r\n--{b}--\r\n".encode())
    return b"".join(parts), f"multipart/form-data; boundary={b}"


def upload_video(token, path):
    h = {"Authorization": f"Bearer {token}"}
    data = Path(path).read_bytes()
    _, _, init = request(f"{API}/2/media/upload/initialize",
                         {"media_type": "video/mp4", "total_bytes": len(data), "media_category": "amplify_video"}, headers=h)
    mid = init["data"]["id"]
    for i in range(0, len(data), CHUNK):
        body, ctype = _multipart({"segment_index": i // CHUNK}, "media", data[i:i + CHUNK])
        request(f"{API}/2/media/upload/{mid}/append", body, headers={**h, "Content-Type": ctype})
    _, _, fin = request(f"{API}/2/media/upload/{mid}/finalize", b"", headers=h, method="POST")
    info = (fin.get("data") or {}).get("processing_info")
    while info and info.get("state") in ("pending", "in_progress"):
        time.sleep(info.get("check_after_secs", 3))
        _, _, st = request(f"{API}/2/media/upload?command=STATUS&media_id={mid}", headers=h)
        info = (st.get("data") or {}).get("processing_info")
    if info and info.get("state") == "failed":
        raise RuntimeError(f"X video processing failed: {info}")
    return mid


def post(text, video_path):
    token = _access_token()
    mid = upload_video(token, video_path)
    _, _, r = request(f"{API}/2/tweets", {"text": text, "media": {"media_ids": [mid]}},
                      headers={"Authorization": f"Bearer {token}"})
    pid = r["data"]["id"]
    return {"id": pid, "url": f"https://x.com/madchops1/status/{pid}"}


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd == "auth":
        auth()
    elif cmd == "post":
        day = Path(sys.argv[2])
        s = json.loads((day / "script.json").read_text())
        print(post(s["x_post"], day / "short.mp4"))
    else:
        print(__doc__)
