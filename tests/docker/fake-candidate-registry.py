#!/usr/bin/env python3
"""Test-only Docker/registry double for the candidate publication contract."""
import hashlib
import json
import os
from pathlib import Path
import sys

state_file=Path(os.environ["CANDIDATE_FAKE_STATE"])
state=json.loads(state_file.read_text())
args=sys.argv[1:]
def save():
    state_file.write_text(json.dumps(state))
def fail(message):
    print(message,file=sys.stderr)
    sys.exit(1)
def digest(value):
    return "sha256:"+hashlib.sha256(json.dumps(value,sort_keys=True).encode()).hexdigest()
def get(ref):
    if ref in state["remote"]:
        return state["remote"][ref]
    if "@" in ref:
        repo, wanted=ref.rsplit("@",1)
        for tag,data in state["remote"].items():
            if tag.startswith(repo+":") and digest(data)==wanted:return data
    fail("manifest unknown")
if args[0]=="load":
    sys.stdin.buffer.read()
elif args[:2]==["image","inspect"]:
    ref=args[-1]
    if ref not in state["local"]:fail("local image not found")
    obj=state["local"][ref]
    if args[3]=="{{.Id}}":print(obj["Id"])
    elif args[3]=="{{json .}}":print(json.dumps(obj))
    else:fail("unexpected inspect format")
elif args[0]=="tag":
    state["local"][args[2]]=state["local"][args[1]]
elif args[0]=="push":
    ref=args[1]
    if ref in state["remote"]:fail("overwrite forbidden in fixture")
    attempts=state.setdefault("pushAttempts",[])
    attempts.append(ref)
    failures=state.get("pushFailures",{}).get(ref,[])
    outcome=failures.pop(0) if failures else ""
    if outcome and outcome!="committed unknown blob":
        save()
        fail(outcome)
    obj=state["local"][ref]
    state["remote"][ref]={"schemaVersion":2,"mediaType":"application/vnd.oci.image.manifest.v1+json",
                          "config":{"digest":obj["Id"]},"layers":[{"digest":"sha256:"+"f"*64}]}
    state["platforms"][digest(state["remote"][ref])]=obj["Architecture"]
    state["pushes"].append(ref)
    if outcome=="committed unknown blob":
        save()
        fail("unknown blob")
elif args[:3]==["buildx","imagetools","inspect"]:
    if state.get("lookupUnauthenticated"):fail("unauthorized: authentication required")
    data=get(args[-1])
    if "--raw" in args:print(json.dumps(data))
    else:print(json.dumps({"digest":digest(data)}))
elif args[:3]==["buildx","imagetools","create"]:
    ref=args[4]
    if ref in state["remote"]:fail("overwrite forbidden in fixture")
    rows=[]
    for src in args[5:]:
        data=get(src); item=digest(data)
        rows.append({"digest":item,"size":123,"mediaType":data["mediaType"],
                     "platform":{"os":"linux","architecture":state["platforms"][item]}})
    state["remote"][ref]={"schemaVersion":2,"mediaType":"application/vnd.oci.image.index.v1+json","manifests":rows}
    state["indexes"].append(ref)
else:
    fail("unexpected Docker command")
save()
