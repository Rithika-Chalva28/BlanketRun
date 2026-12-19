from common import ok, now_iso


def handler(event, context):
    return ok({"status": "ok", "service": "blanket-run", "time": now_iso()})
