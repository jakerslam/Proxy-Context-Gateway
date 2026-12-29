"""Small deterministic relevance helpers for scoped context retrieval."""
import re

_STOP = frozenset("a an and are as at be for from how i in is it my of on or the to what with you your".split())


def terms(text):
    return set(re.findall(r"[^\W_]+", str(text).lower(), re.UNICODE)) - _STOP


def rank(query, records, limit):
    wanted = terms(query)
    if not wanted:
        return []
    scored = []
    for row in records:
        label = terms(row.get("field", "") + " " + row.get("entity", ""))
        value = terms(row.get("value", ""))
        score = 3 * len(wanted & label) + len(wanted & value)
        if score:
            scored.append((score, row["id"], row))
    scored.sort(key=lambda entry: (-entry[0], entry[1]))
    return [{"id": r["id"], "field": r["field"], "entity": r["entity"],
             "excerpt": str(r["value"])[:160], "state": r["state"]}
            for _, _, r in scored[:limit]]
