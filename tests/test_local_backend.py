import os
import tempfile
import unittest
from pathlib import Path

with tempfile.TemporaryDirectory() as initial:
    os.environ["FAMO_DATA_DIR"] = initial
    from backend.main import create_app
    os.environ.pop("FAMO_DATA_DIR", None)

from fastapi.testclient import TestClient

class LocalBackendTests(unittest.TestCase):
    def test_persistence_and_assets(self):
        with tempfile.TemporaryDirectory() as directory:
            client=TestClient(create_app(directory),base_url="http://localhost",client=("127.0.0.1",50000))
            self.assertEqual(client.get("/api/me").status_code,200)
            first=client.get("/api/snapshot")
            self.assertEqual(first.json()["revision"],0)
            self.assertEqual(client.get("/api/snapshot",headers={"If-None-Match":first.headers["etag"]}).status_code,304)
            rows=[{"collection":"artigos","id":"REF001","data":{"ref":"REF001","codigos":[{"uid":"piece"}]}},{"collection":"lojas","id":"store","data":{"itens":[{"artigoId":"REF001","uid":"line"}]}}]
            self.assertEqual(client.post("/api/import/docs",json=rows).json()["count"],2)
            f=b"%PDF-1.7\nfixture"
            self.assertEqual(client.put("/api/assets/original-id",content=f).status_code,200)
            self.assertEqual(client.put("/api/assets/bad",content=b"not an image").status_code,415)
            other=TestClient(create_app(directory),base_url="http://localhost",client=("127.0.0.1",50000))
            self.assertEqual(other.get("/api/snapshot").json()["collections"]["artigos"][0]["id"],"REF001")
            self.assertEqual(other.get("/_blob/original-id").content,f)
            self.assertEqual(other.get("/api/assets").json()[0]["id"],"original-id")
            self.assertEqual(other.get("/_blob/missing").status_code,404)
            self.assertEqual(other.put("/api/docs/artigos/test",json={},headers={"Origin":"https://example.org"}).status_code,403)
            self.assertEqual(other.delete("/api/assets/original-id").status_code,200)
            self.assertEqual(other.get("/_blob/original-id").status_code,404)

if __name__=="__main__": unittest.main()
