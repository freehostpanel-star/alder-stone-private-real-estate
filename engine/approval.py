"""The approval gate. An approval is tied to the exact video + caption by checksum: change either and it is void."""
import hashlib, secrets
from .config import read_json, write_json
from .state import now


class NotApproved(Exception):
    pass


def digest(run):
    h = hashlib.sha256()
    with open(run.path("final.mp4"), "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    h.update(b"\0" + full_caption(run).encode("utf-8"))
    return h.hexdigest()


def full_caption(run):
    s = read_json(run.path("script.json"), {})
    return (s.get("caption", "").strip() + "\n\n" + " ".join(s.get("hashtags", []))).strip()


def request(run):
    rv = read_json(run.path("review.json"))
    dg = digest(run)
    if not rv or rv.get("digest") != dg:
        raise NotApproved("this cut has not been reviewed yet. Run the reviewer first.")
    if rv["verdict"] != "pass" and run.data["fix_round"] < run.client.settings["max_fix_rounds"]:
        raise NotApproved("the reviewer failed this cut and fix rounds are left. Fix it first.")
    a = {"status": "pending", "token": secrets.token_urlsafe(12), "digest": dg, "requested": now(),
         "open_issues": [i["problem"] for i in rv.get("issues", [])] if rv["verdict"] != "pass" else []}
    write_json(run.path("approval.json"), a)
    run.step("approval", "working", "waiting for your yes")
    return a


def allowed(client):
    return {x.strip() for x in client.secret("TELEGRAM_APPROVER_IDS").split(",") if x.strip()}


def decide(run, status, user_id, note=""):
    """Record a decision. Only people listed in TELEGRAM_APPROVER_IDS can make one."""
    if status not in ("approved", "rejected", "changes"):
        raise ValueError(status)
    if str(user_id) not in allowed(run.client):
        raise PermissionError(f"user {user_id} is not an approver for {run.client.slug}")
    a = read_json(run.path("approval.json"))
    if not a or a["status"] != "pending":
        raise NotApproved("nothing is waiting for a decision")
    if status == "approved" and digest(run) != a["digest"]:
        raise NotApproved("the video or caption changed after it was sent. Send it again.")
    a.update(status=status, by=str(user_id), at=now(), note=note)
    write_json(run.path("approval.json"), a)
    if status == "changes":
        run.update(fix_round=0)          # you asked, so the fix budget starts again
    label = {"approved": "approved", "rejected": "rejected", "changes": "changes asked: " + note}[status]
    run.step("approval", "done" if status == "approved" else "failed", label)
    return a


def verify(run):
    """Raises unless THIS exact cut was approved by someone who is still an approver."""
    a = read_json(run.path("approval.json"))
    if not a or a.get("status") != "approved":
        raise NotApproved("not approved")
    if a.get("by") not in allowed(run.client):
        raise NotApproved("approved by someone who is not on the approver list")
    if a.get("digest") != digest(run):
        raise NotApproved("the video or caption changed after approval")
    return a
