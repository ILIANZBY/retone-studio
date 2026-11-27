"""Exercise the cover studio's local-only routes separately from model loading."""

import os
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from starlette.applications import Starlette
from starlette.testclient import TestClient

from . import studio_app_kwargs


class CoverStudioTests(unittest.TestCase):
    """Check asset, session and example delivery for the local launcher."""

    def setUp(self):
        self.blocks = SimpleNamespace(fns={
            3: SimpleNamespace(api_name="cover_song"), 9: SimpleNamespace(api_name="arrange_song"),
        })

    def kwargs(self, host="127.0.0.1", auth=None, share=False):
        return studio_app_kwargs(self.blocks, {"enable_generate": True}, host, auth, share)

    @patch.dict(os.environ, {"ACESTEP_COVER_DEMO": "1"})
    def test_only_registered_for_local_cover(self):
        self.assertEqual(self.kwargs("0.0.0.0"), {})
        self.assertEqual(self.kwargs(share=True), {})
        self.assertEqual(self.kwargs(auth=("a", "b")), {})
        with patch.dict(os.environ, {"ACESTEP_COVER_DEMO": "0"}):
            self.assertEqual(self.kwargs(), {})

    @patch.dict(os.environ, {"ACESTEP_COVER_DEMO": "1", "ACESTEP_COVER_SAMPLE": ""})
    def test_session_and_source_without_example(self):
        with TestClient(Starlette(**self.kwargs())) as client:
            self.assertIn("曲风改编", client.get("/").text)
            session = client.get("/studio/session").json()
            self.assertTrue(session["ready"])
            self.assertEqual(session["fn_index"], 3)
            self.assertEqual(session["arrange_index"], 9)
            self.assertIn("人声留白", session["options"])
            self.assertIn("爵士三重奏", session["styles"])
            self.assertFalse(session["sample_available"])
            self.assertEqual(client.get("/studio/example.wav").status_code, 404)
            self.assertEqual(client.get("/studio-assets/studio.js").status_code, 200)

    def test_configured_example_is_served(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "sugar-plum.wav"
            path.write_bytes(b"test")
            env = {"ACESTEP_COVER_DEMO": "1", "ACESTEP_COVER_SAMPLE": str(path)}
            with patch.dict(os.environ, env), TestClient(Starlette(**self.kwargs())) as client:
                self.assertTrue(client.get("/studio/session").json()["sample_available"])
                self.assertEqual(client.get("/studio/example.wav").content, b"test")
