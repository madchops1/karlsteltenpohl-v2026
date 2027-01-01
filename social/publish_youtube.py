"""Upload a short to YouTube, and update the channel's description and banner.

Setup (once):
  1. console.cloud.google.com: new project, enable "YouTube Data API v3".
  2. OAuth consent screen: External, add yourself as a test user.
  3. Credentials: OAuth client ID, type "Desktop app"; download the JSON to
     social/secrets/youtube_client.json
  4. .venv/bin/python publish_youtube.py auth

Note: until Google audits the API project, videos uploaded through it are
locked to private. Uploads default to private here either way; flip them public
in YouTube Studio, or request the audit to post public automatically.
"""
import json
import sys
import time
import urllib.parse
from pathlib import Path

from oauth_local import catch_code, load, pkce, request, save

SCOPE = "https://www.googleapis.com/auth/youtube"
PORT = 8763
REDIRECT = f"http://127.0.0.1:{PORT}/callback"


def _client():
    c = load("youtube_client.json")
    if not c:
        raise SystemExit("Missing social/secrets/youtube_client.json (see setup at the top of publish_youtube.py)")
    c = c.get("installed") or c.get("web")
    return c["client_id"], c["client_secret"]


def auth():
    cid, secret = _client()
    verifier, challenge = pkce()
    url = "https://accounts.google.com/o/oauth2/v2/auth?" + urllib.parse.urlencode({
        "client_id": cid, "redirect_uri": REDIRECT, "response_type": "code", "scope": SCOPE,
        "access_type": "offline", "prompt": "consent",
        "code_challenge": challenge, "code_challenge_method": "S256",
    })
    code = catch_code(url, PORT)["code"][0]
    _, _, tok = request("https://oauth2.googleapis.com/token", {
        "code": code, "client_id": cid, "client_secret": secret, "redirect_uri": REDIRECT,
        "grant_type": "authorization_code", "code_verifier": verifier,
    }, form=True)
    save("youtube_token.json", {"refresh_token": tok["refresh_token"]})
    print("YouTube signed in; refresh token saved.")


def _access_token():
    cid, secret = _client()
    t = load("youtube_token.json")
    if not t:
        raise SystemExit("Not signed in to YouTube: run  .venv/bin/python publish_youtube.py auth")
    _, _, tok = request("https://oauth2.googleapis.com/token", {
        "client_id": cid, "client_secret": secret, "refresh_token": t["refresh_token"], "grant_type": "refresh_token",
    }, form=True)
    return tok["access_token"]


def upload(video_path, title, description, tags, privacy="private"):
    token = _access_token()
    title = title if "#shorts" in title.lower() else f"{title} #Shorts"
    meta = {
        "snippet": {"title": title[:100], "description": description, "tags": tags[:15], "categoryId": "28"},  # Science & Technology
        "status": {"privacyStatus": privacy, "selfDeclaredMadeForKids": False, "containsSyntheticMedia": True},
    }
    data = Path(video_path).read_bytes()
    _, headers, _ = request(
        "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status",
        meta,
        headers={"Authorization": f"Bearer {token}", "X-Upload-Content-Type": "video/mp4", "X-Upload-Content-Length": str(len(data))},
    )
    loc = headers.get("Location") or headers.get("location")
    _, _, video = request(loc, data, headers={"Authorization": f"Bearer {token}", "Content-Type": "video/mp4"}, method="PUT", timeout=900)
    vid = video["id"]
    return {"id": vid, "url": f"https://youtube.com/shorts/{vid}", "privacy": privacy}


def update_channel(description=None, keywords=None, banner_path=None):
    """Set the channel description/keywords and/or upload a 2560x1440 banner."""
    token = _access_token()
    auth_h = {"Authorization": f"Bearer {token}"}
    _, _, ch = request("https://www.googleapis.com/youtube/v3/channels?part=brandingSettings&mine=true", headers=auth_h)
    item = ch["items"][0]
    bs = item["brandingSettings"]
    if description is not None:
        bs.setdefault("channel", {})["description"] = description
    if keywords is not None:
        bs.setdefault("channel", {})["keywords"] = keywords
    if banner_path:
        _, _, b = request("https://www.googleapis.com/upload/youtube/v3/channelBanners/insert",
                          Path(banner_path).read_bytes(), headers={**auth_h, "Content-Type": "image/png"})
        bs.setdefault("image", {})["bannerExternalUrl"] = b["url"]
    request("https://www.googleapis.com/youtube/v3/channels?part=brandingSettings",
            {"id": item["id"], "brandingSettings": bs}, headers=auth_h, method="PUT")
    return item["id"]


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd == "auth":
        auth()
    elif cmd == "upload":
        day = Path(sys.argv[2])
        s = json.loads((day / "script.json").read_text())
        print(upload(day / "short.mp4", s["title"], s["description"], s["tags"], sys.argv[3] if len(sys.argv) > 3 else "private"))
    else:
        print(__doc__)
