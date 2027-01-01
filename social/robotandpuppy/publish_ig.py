"""Post a day's seek-and-find to @robotandpuppy on Instagram.

  ../.venv/bin/python publish_ig.py --date 2027-01-01            # dry run: checks everything, posts nothing
  ../.venv/bin/python publish_ig.py --date 2027-01-01 --go       # really post

Instagram only takes images from a public URL, so the post is saved as a JPEG and uploaded
to a public Cloudflare R2 bucket first, then handed to the Instagram Graph API.

Secrets (social/secrets/, git-ignored):
  instagram.json   {"access_token": "...", "ig_user_id": "17841400059750008"}
  cloudflare.json  {"account_id": "...", "api_token": "...",
                    "r2_bucket": "robotandpuppy", "r2_public_url": "https://pub-....r2.dev",
                    "r2_token": "..."}            # r2_token: a token with R2 edit rights
"""
import argparse
import datetime as dt
import hashlib
import hmac
import io
import json
import time
from pathlib import Path
from urllib.parse import quote

import httpx
from PIL import Image

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "out"
SECRETS = ROOT.parent / "secrets"
GRAPH = "https://graph.facebook.com/v23.0"
IG_USER = "17841400059750008"   # @robotandpuppy


def _ig():
    s = json.loads((SECRETS / "instagram.json").read_text())
    tok = s["access_token"].strip()
    if "PASTE" in tok:
        raise SystemExit("put the Instagram token in social/secrets/instagram.json")
    return tok, s.get("ig_user_id", IG_USER)


def _r2():
    s = json.loads((SECRETS / "cloudflare.json").read_text())
    missing = [k for k in ("r2_bucket", "r2_public_url") if not s.get(k)]
    if missing:
        raise SystemExit(f"add {', '.join(missing)} (and r2_token) to social/secrets/cloudflare.json")
    return s["account_id"], (s.get("r2_token") or s["api_token"]).strip(), s["r2_bucket"], s["r2_public_url"].rstrip("/")


def jpeg(png):
    buf = io.BytesIO()
    Image.open(png).convert("RGB").save(buf, "JPEG", quality=92, optimize=True)
    return buf.getvalue()


def _s3_keys(acct, tok):
    """An R2 API token works as S3 credentials: key id = the token's id, secret = sha256(token)."""
    r = httpx.get(f"https://api.cloudflare.com/client/v4/accounts/{acct}/tokens/verify",
                  headers={"Authorization": f"Bearer {tok}"}, timeout=30)
    if r.status_code != 200:
        raise SystemExit(f"R2 token check failed {r.status_code}: {r.text[:200]}")
    return r.json()["result"]["id"], hashlib.sha256(tok.encode()).hexdigest()


def _s3(method, acct, tok, bucket, key, data=b"", ctype=None):
    """A SigV4-signed request to R2's S3 endpoint (no boto3 needed)."""
    kid, secret = _s3_keys(acct, tok)
    host = f"{acct}.r2.cloudflarestorage.com"
    path = f"/{bucket}/{quote(key)}"
    now = dt.datetime.now(dt.timezone.utc)
    amz, day = now.strftime("%Y%m%dT%H%M%SZ"), now.strftime("%Y%m%d")
    h = {"host": host, "x-amz-content-sha256": hashlib.sha256(data).hexdigest(), "x-amz-date": amz}
    if ctype:
        h["content-type"] = ctype
    names = ";".join(sorted(h))
    canon = "\n".join([method, path, "", "".join(f"{k}:{h[k]}\n" for k in sorted(h)), names, h["x-amz-content-sha256"]])
    scope = f"{day}/auto/s3/aws4_request"
    to_sign = "\n".join(["AWS4-HMAC-SHA256", amz, scope, hashlib.sha256(canon.encode()).hexdigest()])
    k = ("AWS4" + secret).encode()
    for part in (day, "auto", "s3", "aws4_request"):
        k = hmac.new(k, part.encode(), hashlib.sha256).digest()
    sig = hmac.new(k, to_sign.encode(), hashlib.sha256).hexdigest()
    h["authorization"] = f"AWS4-HMAC-SHA256 Credential={kid}/{scope}, SignedHeaders={names}, Signature={sig}"
    return httpx.request(method, f"https://{host}{path}", headers=h, content=data, timeout=60)


def upload(data, key):
    acct, tok, bucket, public = _r2()
    r = _s3("PUT", acct, tok, bucket, key, data, "image/jpeg")
    if r.status_code >= 300:
        raise SystemExit(f"R2 upload failed {r.status_code}: {r.text[:300]}")
    url = f"{public}/{key}"
    for _ in range(10):                       # make sure Instagram will be able to fetch it
        if httpx.head(url, timeout=30).status_code == 200:
            return url
        time.sleep(2)
    raise SystemExit(f"uploaded, but {url} is not publicly reachable: is the bucket's public URL on?")


def remove(key):
    acct, tok, bucket, _ = _r2()
    return _s3("DELETE", acct, tok, bucket, key).status_code


def graph(method, path, **params):
    tok, _ = _ig()
    r = httpx.request(method, f"{GRAPH}/{path}", params={**params, "access_token": tok}, timeout=60)
    j = r.json()
    if r.status_code >= 300 or "error" in j:
        raise SystemExit(f"Instagram {path}: {j.get('error', {}).get('message', r.text[:300])}")
    return j


def publish(ig, url, **fields):
    c = graph("POST", f"{ig}/media", image_url=url, **fields)["id"]
    for _ in range(30):
        if graph("GET", c, fields="status_code")["status_code"] == "FINISHED":
            break
        time.sleep(2)
    return graph("POST", f"{ig}/media_publish", creation_id=c)["id"]


def answer(date, go):
    """Yesterday's answer: the circled solution.png as a Story."""
    day = OUT / date
    done = day / "answer_posted.json"
    if done.exists():
        print(f"answer for {date} already posted"); return
    if not (day / "posted.json").exists():
        print(f"no post for {date}, so no answer to give"); return
    _, ig = _ig()
    print(f"answer Story for {date}: {day / 'solution.png'}")
    if not go:
        print("dry run: nothing posted."); return
    url = upload(jpeg(day / "solution.png"), f"{date}-answer.jpg")
    m = publish(ig, url, media_type="STORIES")
    done.write_text(json.dumps({"media_id": m, "image_url": url,
                                "posted_at": dt.datetime.now().isoformat(timespec="seconds")}, indent=2))
    print("answer Story posted")


def answers_due(go):
    """Every answer still owed: posts from before today (daily or bonus) with no answer Story yet."""
    today = dt.date.today().isoformat()
    for done in sorted(OUT.glob("*/posted.json")):
        if json.loads(done.read_text())["posted_at"][:10] < today:
            answer(done.parent.name, go)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--date", default=dt.date.today().isoformat())
    ap.add_argument("--answer", metavar="DATE", help="post that day's answer as a Story instead")
    ap.add_argument("--answers-due", action="store_true", help="post every answer still owed as Stories")
    ap.add_argument("--go", action="store_true", help="really post (otherwise a dry run)")
    a = ap.parse_args()
    if a.answers_due:
        return answers_due(a.go)
    if a.answer:
        return answer(a.answer, a.go)
    day = OUT / a.date
    done = day / "posted.json"
    if done.exists():
        print(f"already posted: {json.loads(done.read_text())['permalink']}"); return
    post, cap = day / "post.png", (day / "caption.txt").read_text()

    _, ig = _ig()
    me = graph("GET", ig, fields="username")
    quota = graph("GET", f"{ig}/content_publishing_limit", fields="quota_usage,config")["data"][0]
    print(f"account: @{me['username']}  posts used in last 24h: {quota['quota_usage']}/{quota['config']['quota_total']}")
    print(f"image: {post}\ncaption:\n{cap}\n")
    if not a.go:
        _r2()
        print("dry run: nothing uploaded or posted. Add --go to post.")
        return

    url = upload(jpeg(post), f"{a.date}.jpg")
    print("hosted at", url)
    m = publish(ig, url, caption=cap)
    link = graph("GET", m, fields="permalink")["permalink"]
    done.write_text(json.dumps({"media_id": m, "permalink": link, "image_url": url,
                                "posted_at": dt.datetime.now().isoformat(timespec="seconds")}, indent=2))
    print("posted:", link)


if __name__ == "__main__":
    main()
