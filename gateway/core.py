"""Deterministic local reference implementation of knowledge protocol v1."""
import hashlib
import json
import secrets
import sqlite3
import time
import uuid
from contextlib import contextmanager

def uid():
    return str(uuid.uuid4())

def encode(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False)

def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()

class Denied(Exception):
    pass

class Store:
    def __init__(self, path):
        self.path = str(path)
        with self.db() as db:
            db.executescript("""
            CREATE TABLE IF NOT EXISTS grants(id TEXT PRIMARY KEY, token TEXT UNIQUE,
              user TEXT, app TEXT, policy TEXT, expires REAL, revoked INTEGER DEFAULT 0);
            CREATE TABLE IF NOT EXISTS providers(id TEXT, user TEXT, domains TEXT, PRIMARY KEY(user,id));
            CREATE TABLE IF NOT EXISTS records(id TEXT PRIMARY KEY, user TEXT, provider TEXT,
              fingerprint TEXT, body TEXT, state TEXT, UNIQUE(user,provider,fingerprint));
            CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, at REAL, user TEXT,
              actor TEXT, action TEXT, target TEXT, outcome TEXT);
            """)
            # Upgrade older local stores whose provider IDs were globally unique.
            columns = db.execute("PRAGMA table_info(providers)").fetchall()
            if next(c["pk"] for c in columns if c["name"] == "user") == 0:
                db.execute("ALTER TABLE providers RENAME TO providers_old")
                db.execute("CREATE TABLE providers(id TEXT, user TEXT, domains TEXT, PRIMARY KEY(user,id))")
                db.execute("INSERT INTO providers SELECT id,user,domains FROM providers_old")
                db.execute("DROP TABLE providers_old")
    @contextmanager
    def db(self):
        db = sqlite3.connect(self.path, timeout=15)
        db.row_factory = sqlite3.Row
        try:
            db.execute("BEGIN IMMEDIATE")
            yield db
            db.commit()
        except Exception:
            db.rollback()
            raise
        finally:
            db.close()
    def audit(self, db, actor, action, target, outcome="allowed"):
        db.execute("INSERT INTO audit(at,user,actor,action,target,outcome) VALUES(?,?,?,?,?,?)",
                   (time.time(),actor["user"],actor["app"],action,target,outcome))
    def grant(self, user, app, policy, ttl, owner=False):
        if not user or not app or not 0 < ttl <= 31536000:
            raise ValueError("Invalid grant")
        if not owner:
            if set(policy) - {"operations","providers","fields","purposes","sensitivities"}:
                raise ValueError("Unknown policy property")
            for key in ("operations","providers","fields","purposes"):
                if not isinstance(policy.get(key),list) or not policy[key] or "*" in policy[key]:
                    raise ValueError("Explicit grant scopes required")
        token = secrets.token_urlsafe(32)
        ident = uid()
        with self.db() as db:
            db.execute("INSERT INTO grants(id,token,user,app,policy,expires) VALUES(?,?,?,?,?,?)",
                       (ident,digest(token),user,app,encode({"owner":True} if owner else policy),time.time()+ttl))
            self.audit(db,{"user":user,"app":"owner"},"grant",ident)
        return {"id":ident,"token":token}
    def auth(self, token):
        with self.db() as db:
            row = db.execute("SELECT * FROM grants WHERE token=? AND revoked=0 AND expires>?",
                             (digest(token),time.time())).fetchone()
            if not row:
                raise Denied("Invalid or expired credential")
            return dict(row) | {"policy":json.loads(row["policy"])}
    def check(self, db, actor, op, provider=None, field=None, purpose=None, sensitivity="normal"):
        # Recheck credentials within the transaction to enforce revocation.
        row = db.execute("SELECT revoked,expires FROM grants WHERE id=?", (actor["id"],)).fetchone()
        if not row or row["revoked"] or row["expires"] <= time.time():
            raise Denied("Credential expired or revoked")
        p = actor["policy"]
        if p.get("owner"):
            return
        if op not in p.get("operations",[]) or purpose not in p.get("purposes",[]):
            raise Denied("Operation denied")
        if provider and provider not in p.get("providers",[]):
            raise Denied("Provider denied")
        if field and field not in p.get("fields",[]):
            raise Denied("Field denied")
        if sensitivity != "normal" and sensitivity not in p.get("sensitivities",[]):
            raise Denied("Sensitivity denied")
    def owner(self, actor):
        if not actor["policy"].get("owner"):
            raise Denied("Owner required")
    def register(self, actor, provider, domains):
        self.owner(actor)
        if not provider or not isinstance(domains,list) or not domains:
            raise ValueError("Invalid provider")
        with self.db() as db:
            self.check(db,actor,"admin")
            db.execute("INSERT INTO providers VALUES(?,?,?) ON CONFLICT(user,id) DO UPDATE SET domains=excluded.domains",
                       (provider,actor["user"],encode(domains)))
            self.audit(db,actor,"register",provider)
    def discover(self, actor, purpose):
        with self.db() as db:
            self.check(db,actor,"discover",purpose=purpose)
            rows = db.execute("SELECT * FROM providers WHERE user=?",(actor["user"],))
            out = []
            for r in rows:
                try:
                    self.check(db,actor,"discover",r["id"],purpose=purpose)
                except Denied:
                    continue
                out.append({"id":r["id"],"version":"1","domains":json.loads(r["domains"]),
                            "operations":["read","propose"],"schema":"/v1/schema"})
            self.audit(db,actor,"discover","providers")
            return out
    def propose(self, actor, item, purpose):
        required = ("provider","field","entity","value","source","kind")
        if any(k not in item for k in required) or item["kind"] not in ("statement","inference"):
            raise ValueError("Invalid assertion")
        for k in ("provider","field","entity","source"):
            if not isinstance(item[k],str) or not item[k] or len(item[k])>512:
                raise ValueError("Invalid assertion identifier")
        sensitivity = item.get("sensitivity","normal")
        if sensitivity not in ("normal","restricted"):
            raise ValueError("Invalid sensitivity")
        # Restricted fields are classified by the provider, never by the submitting agent.
        with self.db() as db:
            self.check(db,actor,"propose",item["provider"],item["field"],purpose,sensitivity)
            row = db.execute("SELECT domains FROM providers WHERE id=? AND user=?",
                             (item["provider"],actor["user"])).fetchone()
            if not row:
                raise Denied("Provider unavailable")
            domains = json.loads(row["domains"])
            if not any(item["field"] == d or item["field"].startswith(d+".") for d in domains):
                raise ValueError("Field outside provider domain")
            if any(item["field"] == d or item["field"].startswith(d+".") for d in ("health","psychology","finance")) and sensitivity != "restricted":
                raise ValueError("Restricted field requires restricted sensitivity")
            body = {k:item[k] for k in required}
            body.update(sensitivity=sensitivity, agent=actor["app"], learned=time.time(),
                        valid_from=item.get("valid_from"), valid_to=item.get("valid_to"))
            fingerprint = digest(encode([body[k] for k in ("field","entity","value","kind","valid_from","valid_to")]))
            old = db.execute("SELECT id FROM records WHERE user=? AND provider=? AND fingerprint=?",
                             (actor["user"],item["provider"],fingerprint)).fetchone()
            if old:
                self.audit(db,actor,"duplicate",old["id"])
                return {"id":old["id"],"duplicate":True}
            ident = uid()
            db.execute("INSERT INTO records VALUES(?,?,?,?,?,?)",
                       (ident,actor["user"],item["provider"],fingerprint,encode(body),"pending"))
            self.audit(db,actor,"propose",ident)
            return {"id":ident,"state":"pending"}
    def read(self, actor, args):
        purpose = args.get("purpose")
        limit = max(1,min(int(args.get("limit",20)),100))
        budget = max(1,min(int(args.get("budget",4000)),16000))
        with self.db() as db:
            self.check(db,actor,"read",purpose=purpose)
            out = []
            size = 0
            for row in db.execute("SELECT * FROM records WHERE user=? AND state='accepted' ORDER BY id",(actor["user"],)):
                b = json.loads(row["body"])
                try:
                    self.check(db,actor,"read",b["provider"],b["field"],purpose,b["sensitivity"])
                except Denied:
                    continue
                if any(args.get(k) and args[k] != b[k] for k in ("provider","field","entity")):
                    continue
                if args.get("query") and args["query"].lower() not in encode(b).lower():
                    continue
                result = {"id":row["id"],"state":row["state"],**b}
                # Conservative byte budget, approximately four bytes per token.
                cost = len(encode(result).encode())
                if size+cost > budget*4:
                    continue
                out.append(result)
                size += cost
                if len(out)>=limit:
                    break
            self.audit(db,actor,"read",str(len(out)))
            return out
    def context_rows(self, actor, purpose, ids=None, exclude=()):
        """Return only accepted, authorized local records. Never reveal missing IDs."""
        if not isinstance(purpose, str) or not purpose:
            raise ValueError("Purpose required")
        if ids is not None and (not isinstance(ids, list) or not 1 <= len(ids) <= 10 or
                                not all(isinstance(i, str) and len(i) <= 64 for i in ids)):
            raise ValueError("Provide 1–10 record IDs")
        with self.db() as db:
            self.check(db, actor, "read", purpose=purpose)
            sql = "SELECT * FROM records WHERE user=? AND state='accepted'"
            params = [actor["user"]]
            if ids is not None:
                sql += " AND id IN (" + ",".join("?" for _ in ids) + ")"
                params.extend(ids)
            else:
                sql += " ORDER BY rowid DESC LIMIT 2001"
            rows = db.execute(sql, params).fetchall()
            truncated = ids is None and len(rows) > 2000
            out = []
            for row in rows[:2000]:
                if row["provider"] in exclude:
                    continue
                body = json.loads(row["body"])
                try:
                    self.check(db, actor, "read", row["provider"], body["field"], purpose, body["sensitivity"])
                except Denied:
                    continue
                out.append({**body, "id": row["id"], "state": row["state"]})
            self.audit(db, actor, "context_read", str(len(out)))
            return out, truncated

    def search_context(self, actor, args, exclude=()):
        from .context import rank, terms
        query = args.get("query")
        if not isinstance(query, str) or not 1 <= len(query) <= 512 or not terms(query):
            raise ValueError("A meaningful query of at most 512 characters is required")
        limit = max(1, min(int(args.get("limit", 5)), 20))
        rows, truncated = self.context_rows(actor, args.get("purpose"), exclude=exclude)
        return {"matches": rank(query, rows, limit), "scan_truncated": truncated}

    def fetch_context(self, actor, args, exclude=()):
        ids = args.get("ids")
        if ids is None:
            raise ValueError("Provide 1–10 record IDs")
        rows, _ = self.context_rows(actor, args.get("purpose"), ids, exclude)
        by_id = {r["id"]: r for r in rows}
        result, size = [], 0
        for ident in dict.fromkeys(ids):
            if ident not in by_id:
                continue
            row = by_id[ident]
            cost = len(encode(row).encode())
            if size + cost <= 16000:
                result.append(row)
                size += cost
        return result

    def review(self, actor, ident, state):
        self.owner(actor)
        if state not in ("accepted","rejected","revoked","superseded","conflicting"):
            raise ValueError("Invalid state")
        with self.db() as db:
            self.check(db,actor,"admin")
            row=db.execute("SELECT state FROM records WHERE id=? AND user=?",(ident,actor["user"])).fetchone()
            if not row or row["state"]=="revoked":
                raise ValueError("Record unavailable")
            db.execute("UPDATE records SET state=? WHERE id=?",(state,ident))
            self.audit(db,actor,"review:"+state,ident)
    def revoke(self, actor, ident):
        self.owner(actor)
        with self.db() as db:
            self.check(db,actor,"admin")
            db.execute("UPDATE grants SET revoked=1 WHERE id=? AND user=? AND id!=?",(ident,actor["user"],actor["id"]))
            self.audit(db,actor,"revoke",ident)
    def activity(self, actor):
        self.owner(actor)
        with self.db() as db:
            self.check(db,actor,"admin")
            return [dict(r) for r in db.execute("SELECT * FROM audit WHERE user=? ORDER BY id DESC LIMIT 200",(actor["user"],))]
    def pending(self, actor):
        self.owner(actor)
        with self.db() as db:
            self.check(db,actor,"admin")
            return [{"id":r["id"],"state":r["state"],**json.loads(r["body"])}
                    for r in db.execute("SELECT * FROM records WHERE user=? AND state='pending'",(actor["user"],))]
    def grants(self, actor):
        self.owner(actor)
        with self.db() as db:
            self.check(db,actor,"admin")
            return [{k:r[k] for k in ("id","app","expires","revoked","policy")}
                    for r in db.execute("SELECT * FROM grants WHERE user=?",(actor["user"],))]
    def erase(self, actor, ident):
        self.owner(actor)
        with self.db() as db:
            self.check(db,actor,"admin")
            db.execute("DELETE FROM records WHERE id=? AND user=?",(ident,actor["user"]))
            self.audit(db,actor,"erase",ident)
