"""Tests for the reader function, with Google and Claude replaced by fakes. No network, no cost.
Run with: pip install -r requirements.txt pytest && pytest   (Python isn't on the dev machine yet,
so these haven't been run.)"""

import base64
import json
import os
from types import SimpleNamespace

os.environ.update(GOOGLE_CLIENT_ID="client-1", SHEET_ID="sheet-1", DAILY_CAP="3", USER_DAILY_CAP="2")

import main  # noqa: E402

ORIGIN = "https://falknerlab.github.io"
IMAGE = base64.b64encode(b"\xff\xd8 not really a jpeg").decode()


class Req:
    def __init__(self, method="POST", body=None, token="tok", origin=ORIGIN):
        self.method = method
        self.headers = {"Origin": origin} if origin else {}
        if token:
            self.headers["Authorization"] = f"Bearer {token}"
        self._body = body

    def get_json(self, silent=True):
        return self._body


class Resp:
    def __init__(self, status, body):
        self.status_code = status
        self._body = body

    def json(self):
        return self._body


def fake_google(monkeypatch, aud="client-1", email="tester@example.com", can_edit=True):
    def get(url, params=None, headers=None, timeout=None):
        if "tokeninfo" in url:
            return Resp(200, {"aud": aud})
        if url.endswith("/about"):
            return Resp(200, {"user": {"emailAddress": email}})
        return Resp(200, {"capabilities": {"canEdit": can_edit}})
    monkeypatch.setattr(main.requests, "get", get)


def fake_claude(monkeypatch, replies):
    calls = []

    class Messages:
        def create(self, **params):
            calls.append(params)
            stop, text = replies.pop(0)
            return SimpleNamespace(stop_reason=stop, content=[SimpleNamespace(type="text", text=text)])

    monkeypatch.setattr(main, "_client", SimpleNamespace(beta=SimpleNamespace(messages=Messages())))
    return calls


def reset(monkeypatch):
    main._seen.clear()
    monkeypatch.setattr(main, "_counts", {"day": None, "all": 0, "users": {}})


def call(req):
    body, status, headers = main.read_card(req)
    return status, (json.loads(body) if body else None), headers


def test_reads_cards_for_an_allowed_user(monkeypatch):
    reset(monkeypatch)
    fake_google(monkeypatch)
    calls = fake_claude(monkeypatch, [("end_turn", json.dumps({"cards": []}))])
    status, body, headers = call(Req(body={"kind": "add", "image": IMAGE, "media_type": "image/jpeg"}))
    assert status == 200 and body == {"cards": []}
    assert headers["Access-Control-Allow-Origin"] == ORIGIN
    p = calls[0]
    assert p["output_config"]["format"]["schema"] == main.SCHEMAS["add"]
    assert p["messages"][0]["content"][0]["source"]["data"] == IMAGE
    assert p["fallbacks"] == "default"


def test_refuses_tokens_for_other_apps_and_users_without_access(monkeypatch):
    reset(monkeypatch)
    fake_google(monkeypatch, aud="someone-else")
    assert call(Req(body={"kind": "add", "image": IMAGE}))[0] == 401
    reset(monkeypatch)
    fake_google(monkeypatch, can_edit=False)
    status, body, _ = call(Req(body={"kind": "add", "image": IMAGE}))
    assert status == 403 and "isn't allowed" in body["error"]
    assert call(Req(token=None, body={"kind": "add", "image": IMAGE}))[0] == 401


def test_cors_and_bad_requests(monkeypatch):
    reset(monkeypatch)
    fake_google(monkeypatch)
    assert call(Req(method="OPTIONS"))[0] == 204
    assert call(Req(method="OPTIONS", origin="https://evil.example"))[0] == 403
    assert call(Req(origin="https://evil.example", body={}))[0] == 403
    assert call(Req(body={"kind": "nope", "image": IMAGE}))[0] == 400
    assert call(Req(body={"kind": "add", "image": "%%%"}))[0] == 400
    assert call(Req(body={"kind": "add", "image": IMAGE, "media_type": "image/gif"}))[0] == 400


def test_daily_caps(monkeypatch):
    reset(monkeypatch)
    fake_google(monkeypatch)
    fake_claude(monkeypatch, [("end_turn", '{"cage_ids": []}')] * 5)
    ok = Req(body={"kind": "remove", "image": IMAGE})
    assert [call(ok)[0] for _ in range(3)] == [200, 200, 429]  # USER_DAILY_CAP=2


def test_unusable_readings(monkeypatch):
    reset(monkeypatch)
    fake_google(monkeypatch)
    calls = fake_claude(monkeypatch, [("schema_enforcement_failed", ""), ("end_turn", '{"cage_ids": ["C00000001"]}')])
    status, body, _ = call(Req(body={"kind": "remove", "image": IMAGE}))
    assert status == 200 and body == {"cage_ids": ["C00000001"]} and len(calls) == 2
    reset(monkeypatch)
    fake_claude(monkeypatch, [("refusal", "")])
    assert call(Req(body={"kind": "remove", "image": IMAGE}))[0] == 422
