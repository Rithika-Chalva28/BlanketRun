"""Turn free text like '15 blankets needed urgently at the bus stand near Sector 5, Delhi'
into structured fields. Uses Amazon Bedrock (Converse API); falls back to a rule-based parser
if Bedrock is disabled, not yet approved, or returns something unusable."""
import json
import os
import re

import boto3

from common import ITEM_TYPES, URGENCY_LEVELS, normalize_item_type

_bedrock = None

PROMPT = """You extract structured data from a winter-relief request for blankets or warm clothes.
Return ONLY a JSON object, no other text, with exactly these keys:
  "item_type": one of {items}
  "quantity": integer number of items needed (best estimate, at least 1)
  "people_count": integer number of people affected, or null
  "location": short place description as written by the user
  "city": city name if mentioned, else null
  "urgency": one of "low", "medium", "high" (high if words like urgent, tonight, children, elderly, sick, freezing)
  "summary": one short sentence

Request: \"\"\"{text}\"\"\""""


def _client():
    global _bedrock
    if _bedrock is None:
        _bedrock = boto3.client("bedrock-runtime")
    return _bedrock


def _extract_json(text):
    match = re.search(r"\{.*\}", text, re.S)
    if not match:
        raise ValueError("No JSON object in model output")
    return json.loads(match.group(0))


def _normalize(raw, text):
    try:
        quantity = max(1, int(raw.get("quantity") or 1))
    except (TypeError, ValueError):
        quantity = 1
    try:
        people = int(raw["people_count"]) if raw.get("people_count") not in (None, "") else None
    except (TypeError, ValueError):
        people = None
    urgency = str(raw.get("urgency") or "medium").lower()
    return {
        "item_type": normalize_item_type(raw.get("item_type")),
        "quantity": quantity,
        "people_count": people,
        "location": (raw.get("location") or "").strip() or None,
        "city": (raw.get("city") or "").strip() or None,
        "urgency": urgency if urgency in URGENCY_LEVELS else "medium",
        "summary": (raw.get("summary") or text[:120]).strip(),
    }


def parse_with_bedrock(text):
    resp = _client().converse(
        modelId=os.environ.get("BEDROCK_MODEL_ID", "apac.amazon.nova-lite-v1:0"),
        messages=[{"role": "user", "content": [{"text": PROMPT.format(items=sorted(ITEM_TYPES), text=text)}]}],
        inferenceConfig={"maxTokens": 300, "temperature": 0},
    )
    out = "".join(b.get("text", "") for b in resp["output"]["message"]["content"])
    return _normalize(_extract_json(out), text)


URGENT_WORDS = ("urgent", "asap", "immediately", "tonight", "emergency", "freezing",
                "children", "kids", "elderly", "old age", "sick", "infant", "baby")
NUM_WORDS = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7,
             "eight": 8, "nine": 9, "ten": 10, "twenty": 20, "thirty": 30, "fifty": 50, "hundred": 100}


def parse_with_rules(text):
    t = text.lower()
    item_type = "blanket"
    for it in sorted(ITEM_TYPES - {"other"}):
        if re.search(rf"\b{it}s?\b", t):
            item_type = it
            break
    qty = None
    m = re.search(r"(\d+)\s*(?:\w+\s){0,2}?(blankets?|coats?|sweaters?|jackets?|gloves?|socks?|caps?|pieces|items)", t)
    if m:
        qty = int(m.group(1))
    else:
        nums = re.findall(r"\b\d+\b", t)
        if nums:
            qty = int(nums[0])
        else:
            for w, n in NUM_WORDS.items():
                if re.search(rf"\b{w}\b", t):
                    qty = n
                    break
    people = None
    pm = re.search(r"(\d+)\s*(people|persons|families|kids|children|elderly|homeless)", t)
    if pm:
        people = int(pm.group(1))
    loc = None
    lm = re.search(r"\b(?:at|near|in|around)\s+(.+?)(?:[.!]|$)", text, re.I)
    if lm:
        loc = re.split(r"\s+(?:for|tonight|today|asap|urgently)\b", lm.group(1), flags=re.I)[0].strip()
    urgency = "high" if any(w in t for w in URGENT_WORDS) else "medium"
    return _normalize({"item_type": item_type, "quantity": qty or 1, "people_count": people,
                       "location": loc, "city": None, "urgency": urgency, "summary": text[:120]}, text)


def parse_request_text(text):
    """Returns (parsed_fields, source) where source is 'bedrock' or 'rules'."""
    if os.environ.get("USE_BEDROCK", "true").lower() == "true":
        try:
            return parse_with_bedrock(text), "bedrock"
        except Exception as exc:
            print(f"[bedrock] falling back to rules: {exc}")
    return parse_with_rules(text), "rules"
