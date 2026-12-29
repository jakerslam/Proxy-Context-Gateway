import tempfile
import unittest
from pathlib import Path
from gateway.core import Store, Denied
from gateway.server import Service

class GatewayTest(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.s=Store(Path(self.tmp.name)/"test.sqlite")
        self.owner=self.s.auth(self.s.grant("alice","owner",{},3600,owner=True)["token"])
        self.s.register(self.owner,"lifeatlas",["technology","health"])
        self.policy={"operations":["discover","read","propose"],"providers":["lifeatlas"],
                     "fields":["technology.device.model","health.condition"],"purposes":["coding"]}
        self.credential=self.s.grant("alice","agent",self.policy,3600)
        self.agent=self.s.auth(self.credential["token"])
        self.item={"provider":"lifeatlas","field":"technology.device.model","entity":"laptop",
                   "value":"ExampleBook","source":"user:synthetic","kind":"statement"}
    def test_lifecycle(self):
        r=self.s.propose(self.agent,self.item,"coding")
        self.assertEqual(self.s.read(self.agent,{"purpose":"coding"}),[])
        self.assertTrue(self.s.propose(self.agent,self.item,"coding")["duplicate"])
        self.s.review(self.owner,r["id"],"accepted")
        self.assertEqual(len(self.s.read(self.agent,{"purpose":"coding"})),1)
        self.s.erase(self.owner,r["id"])
        self.assertEqual(self.s.read(self.agent,{"purpose":"coding"}),[])
    def test_isolation(self):
        with self.assertRaises(Denied):
            self.s.propose(self.agent,self.item,"other")
        with self.assertRaises(Denied):
            self.s.propose(self.agent,self.item|{"field":"health.condition","sensitivity":"restricted"},"coding")
        with self.assertRaises(ValueError):
            self.s.propose(self.agent,self.item|{"field":"health.condition"},"coding")
        with self.assertRaises(Denied):
            self.s.grant("alice","owner",{},3600) if False else self.s.review(self.agent,"x","accepted")
        other=self.s.auth(self.s.grant("bob","owner",{},3600,owner=True)["token"])
        r=self.s.propose(self.agent,self.item,"coding")
        self.s.review(self.owner,r["id"],"accepted")
        self.assertEqual(self.s.read(other,{"purpose":"coding"}),[])
    def test_revocation(self):
        self.s.revoke(self.owner,self.credential["id"])
        with self.assertRaises(Denied):
            self.s.auth(self.credential["token"])
        with self.assertRaises(Denied):
            self.s.read(self.agent,{"purpose":"coding"})
    def test_mcp(self):
        service=Service(self.s)
        r=service.rpc(self.agent,{"id":1,"method":"tools/list"})
        self.assertIn("get_knowledge",[t["name"] for t in r["result"]["tools"]])
        r=service.rpc(self.agent,{"id":2,"method":"tools/call","params":{"name":"discover_providers","arguments":{"purpose":"coding"}}})
        self.assertIn("lifeatlas",r["result"]["content"][0]["text"])
if __name__=="__main__":
    unittest.main()
