"""Falkner Colony photo reader: a Google Cloud Run function (docs/FRAMEWORK.md §4).

POST JSON {"kind": "add" | "remove", "image": <base64>, "media_type": "image/jpeg"} with the
user's Google access token as "Authorization: Bearer …". Returns the card reading:
  add    -> {"cards": [{cage_id, sex_num, strain, dob, wean, location, protocol, contact,
                        genotype, animals, tbg}, …]}
  remove -> {"cage_ids": ["C…", …]}
Errors: {"error": "message for the user"} with 400 / 401 / 403 / 405 / 413 / 422 / 429 / 502 / 503.

It stores nothing: photos and readings go back to the browser, which shows them for review and
writes to the Sheet itself. It is not an open proxy: every request needs a Google token issued to
the colony app, from a user who may use the reader, within the daily cap.

Settings (environment variables; none are secrets except the API key):
  ANTHROPIC_API_KEY  from Secret Manager, never in the repo
  GOOGLE_CLIENT_ID   the app's OAuth client ID; tokens issued to any other app are refused
  SHEET_ID           allow users who can edit this Sheet (the colony Sheet), and/or
  ALLOWED_EMAILS     allow these addresses (comma-separated)
  DAILY_CAP          photos per day for everyone together (default 200)
  USER_DAILY_CAP     photos per day per user (default 100)
  ALLOWED_ORIGINS    comma-separated (default: the Pages site and http://localhost:8642)
  MODEL              default claude-opus-5-6
  EFFORT             default medium
  FALLBACKS          "default" (server-side refusal fallback) or "" to turn it off
The caps are counted in memory, so deploy with --max-instances=1 for them to be lab-wide; they
reset when the instance restarts. Set a monthly spend limit on the Anthropic account as the
hard ceiling.
"""

import base64
import binascii
import datetime
import hashlib
import json
import logging
import os
import threading
import time

import anthropic
import functions_framework
import requests

from prompts import PROMPTS
from schemas import SCHEMAS

MODEL = os.environ.get("MODEL", "claude-opus-5-6")
EFFORT = os.environ.get("EFFORT", "medium")
FALLBACKS = os.environ.get("FALLBACKS", "default")
GOOGLE_CLIENT_ID = os.environ.get("GOOGLE_CLIENT_ID", "")
SHEET_ID = os.environ.get("SHEET_ID", "")
ALLOWED_EMAILS = {e.strip().lower() for e in os.environ.get("ALLOWED_EMAILS", "").split(",") if e.strip()}
DAILY_CAP = int(os.environ.get("DAILY_CAP", "200"))
USER_DAILY_CAP = int(os.environ.get("USER_DAILY_CAP", "100"))
ALLOWED_ORIGINS = [
    o.strip()
    for o in os.environ.get("ALLOWED_ORIGINS", "https://falknerlab.github.io,http://localhost:8642").split(",")
    if o.strip()
]
MEDIA_TYPES = {"image/jpeg", "image/png", "image/webp"}
MAX_IMAGE_BYTES = 5 * 1024 * 1024  # the browser sends ≤1800 px JPEGs, well under this
GOOGLE = "https://www.googleapis.com"

log = logging.getLogger("reader")
_client = None


def claude():
    global _client
    if _client is None:
        _client = anthropic.Anthropic()  # reads ANTHROPIC_API_KEY
    return _client


class Refused(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status
        self.message = message


# ---------- who is asking ----------

_seen = {}  # sha256(token) -> (email, checked_at): saves Google round trips for repeat photos
_seen_lock = threading.Lock()
SEEN_SECONDS = 300


def caller(token):
    """The signed-in user's email, if the token is valid, issued to the colony app, and the user
    may use the reader. Raises Refused otherwise."""
    if not token:
        raise Refused(401, "Sign in first.")
    key = hashlib.sha256(token.encode()).hexdigest()
    with _seen_lock:
        hit = _seen.get(key)
        if hit and time.time() - hit[1] < SEEN_SECONDS:
            return hit[0]

    info = requests.get("https://oauth2.googleapis.com/tokeninfo", params={"access_token": token}, timeout=10)
    if info.status_code != 200:
        raise Refused(401, "Sign-in expired: sign in again.")
    aud = info.json().get("aud") or info.json().get("azp")
    if not GOOGLE_CLIENT_ID or aud != GOOGLE_CLIENT_ID:
        raise Refused(401, "This sign-in wasn't made for the colony app.")

    auth = {"Authorization": f"Bearer {token}"}
    about = requests.get(f"{GOOGLE}/drive/v3/about", params={"fields": "user(emailAddress)"}, headers=auth, timeout=10)
    if about.status_code != 200:
        raise Refused(401, "Sign-in expired: sign in again.")
    email = about.json().get("user", {}).get("emailAddress", "").lower()

    allowed = email in ALLOWED_EMAILS
    if not allowed and SHEET_ID:
        f = requests.get(
            f"{GOOGLE}/drive/v3/files/{SHEET_ID}",
            params={"fields": "capabilities(canEdit)", "supportsAllDrives": "true"},
            headers=auth,
            timeout=10,
        )
        allowed = f.status_code == 200 and bool(f.json().get("capabilities", {}).get("canEdit"))
    if not allowed:
        raise Refused(403, f"{email or 'This account'} isn't allowed to use the photo reader. Ask the lab admin.")

    with _seen_lock:
        _seen[key] = (email, time.time())
    return email


# ---------- daily caps (in memory; see the module docstring) ----------

_counts = {"day": None, "all": 0, "users": {}}
_counts_lock = threading.Lock()


def count_photo(email):
    today = datetime.datetime.now(datetime.timezone.utc).date().isoformat()
    with _counts_lock:
        if _counts["day"] != today:
            _counts.update(day=today, all=0, users={})
        if _counts["all"] >= DAILY_CAP:
            raise Refused(429, f"The lab's daily limit of {DAILY_CAP} photos is reached. Try again tomorrow.")
        if _counts["users"].get(email, 0) >= USER_DAILY_CAP:
            raise Refused(429, f"Your daily limit of {USER_DAILY_CAP} photos is reached. Try again tomorrow.")
        _counts["all"] += 1
        _counts["users"][email] = _counts["users"].get(email, 0) + 1


# ---------- reading ----------

def read_photo(kind, image_b64, media_type):
    """Asks Claude to read the photo. Returns the parsed reading. Raises Refused."""
    params = dict(
        model=MODEL,
        max_tokens=16000,
        output_config={"effort": EFFORT, "format": {"type": "json_schema", "schema": SCHEMAS[kind]}},
        messages=[{
            "role": "user",
            "content": [
                {"type": "image", "source": {"type": "base64", "media_type": media_type, "data": image_b64}},
                {"type": "text", "text": PROMPTS[kind]},
            ],
        }],
    )
    if FALLBACKS:
        params.update(betas=["server-side-fallback-2026-07-01"], fallbacks=FALLBACKS)

    for attempt in (1, 2):
        try:
            resp = claude().beta.messages.create(**params)
        except anthropic.RateLimitError:
            raise Refused(503, "The photo reader is busy. Try again in a minute.")
        except anthropic.BadRequestError as e:
            log.error("bad request to Claude: %s (request %s)", e.message, getattr(e, "request_id", ""))
            raise Refused(422, "This photo couldn't be read. Try a clearer photo.")
        except anthropic.APIStatusError as e:
            log.error("Claude API error %s: %s", e.status_code, e.message)
            raise Refused(502, "The photo reader had a problem. Try again.")
        except anthropic.APIConnectionError:
            raise Refused(502, "The photo reader couldn't reach Claude. Try again.")

        if resp.stop_reason == "schema_enforcement_failed" and attempt == 1:
            continue  # discard and resend once
        if resp.stop_reason == "refusal":
            raise Refused(422, "This photo couldn't be read.")
        if resp.stop_reason != "end_turn":
            log.warning("unusable reading: stop_reason=%s", resp.stop_reason)
            raise Refused(422, "This photo couldn't be read. Try a photo with fewer cards.")
        text = next((b.text for b in reversed(resp.content) if b.type == "text"), "")
        try:
            return json.loads(text)
        except json.JSONDecodeError:
            raise Refused(422, "This photo couldn't be read. Try again.")
    raise Refused(422, "This photo couldn't be read. Try again.")


# ---------- HTTP ----------

def _cors(origin):
    if origin not in ALLOWED_ORIGINS:
        return {}
    return {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "Authorization, Content-Type",
        "Access-Control-Max-Age": "3600",
        "Vary": "Origin",
    }


def _reply(status, body, headers):
    return (json.dumps(body), status, {**headers, "Content-Type": "application/json"})


@functions_framework.http
def read_card(request):
    origin = request.headers.get("Origin", "")
    headers = _cors(origin)
    if request.method == "OPTIONS":
        return ("", 204 if headers else 403, headers)
    if origin and not headers:
        return _reply(403, {"error": "This site may not use the photo reader."}, {})
    if request.method != "POST":
        return _reply(405, {"error": "Use POST."}, headers)
    try:
        auth = request.headers.get("Authorization", "")
        email = caller(auth[7:] if auth.startswith("Bearer ") else "")

        body = request.get_json(silent=True) or {}
        kind = body.get("kind")
        media_type = body.get("media_type", "image/jpeg")
        image = body.get("image", "")
        if kind not in SCHEMAS:
            raise Refused(400, "Unknown kind of reading.")
        if media_type not in MEDIA_TYPES or not isinstance(image, str) or not image:
            raise Refused(400, "Send a JPEG, PNG or WebP photo.")
        try:
            size = len(base64.b64decode(image, validate=True))
        except (binascii.Error, ValueError):
            raise Refused(400, "The photo data is damaged.")
        if size > MAX_IMAGE_BYTES:
            raise Refused(413, "The photo is too large.")

        count_photo(email)
        reading = read_photo(kind, image, media_type)
        n = len(reading.get("cards" if kind == "add" else "cage_ids", []))
        log.info("read %s: %d item(s) for %s", kind, n, email)  # no card contents in the logs
        return _reply(200, reading, headers)
    except Refused as r:
        return _reply(r.status, {"error": r.message}, headers)
