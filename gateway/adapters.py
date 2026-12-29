"""Adapters for independently running providers. Credentials belong to the operator."""
import json
import os
import urllib.request
from .core import encode

def post(config, path, payload):
    req=urllib.request.Request(config["url"].rstrip("/")+"/v1/"+path,
        data=encode(payload).encode(),headers={"Content-Type":"application/json",
        "Authorization":"Bearer "+os.environ[config["token_env"]]},method="POST")
    with urllib.request.urlopen(req,timeout=10) as response:
        data=response.read(2_000_001)
        if len(data)>2_000_000:
            raise ValueError("Provider response too large")
        return json.loads(data)

def read(config, provider, field, purpose, limit, query=""):
    kind=config.get("type","protocol")
    if kind=="lifeatlas":
        rows=post(config,"search_facts",{"field":field,"purpose":purpose,"limit":limit,"query":query})
        return [{"id":r["id"],"provider":provider,"field":r["field"],"entity":r["entity"],
                 "value":r["value"],"source":r["source"],"kind":"inference" if r["state"]=="inferred" else "statement",
                 "sensitivity":"restricted" if r.get("sensitivity")=="restricted" else "normal",
                 "state":r["state"]} for r in rows if r["state"] in ("confirmed","verified","historical")]
    if kind=="psychmap":
        domain=field.removeprefix("psychology.")
        if not field.startswith("psychology.") or "." in domain:
            return []
        package=post(config,"context/package",{"purpose":purpose,"domains":[domain],"query":query,"max_items":min(limit,50)})
        # Interpretations remain interpretations, even when confirmed by the provider.
        return [{"id":r["id"],"provider":provider,"field":field,"entity":r["id"],
                 "value":r.get("description",""),"source":r["id"],"kind":"inference",
                 "sensitivity":"restricted","state":r.get("status","provisional")}
                for r in package.get("confirmedInterpretations",[])+package.get("provisionalInterpretations",[])]
    return post(config,"get_knowledge",{"purpose":purpose,"field":field,"limit":limit,"query":query})

def propose(config, provider, item, purpose):
    kind=config.get("type","protocol")
    if kind=="lifeatlas":
        fact={"field":item["field"],"label":item["entity"],"value":item["value"],
              "source":item["source"],"state":"inferred" if item["kind"]=="inference" else "unconfirmed"}
        return post(config,"propose_facts",{"purpose":purpose,"items":[fact]})
    if kind=="psychmap":
        domain=item["field"].removeprefix("psychology.")
        if not item["field"].startswith("psychology.") or "." in domain:
            raise ValueError("Invalid psychological domain")
        if not isinstance(item.get("evidence"),str) or not item["evidence"]:
            raise ValueError("An attributed excerpt is required")
        observation={"statement":item["value"],"source_excerpt":item["evidence"],
                     "observation_type":"ai_generated_inference" if item["kind"]=="inference" else "third_party_report",
                     "domain":domain,"context":"","external_source_id":item["source"]}
        return post(config,"observations",{"purpose":purpose,"observation":observation})
    return post(config,"propose_knowledge",{"purpose":purpose,"item":item})
