"""Check the local Cover tab's mapping to upstream inference."""

import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import gradio as gr

from .cover_demo import STYLES, bind_previews, cover_params


class CoverDemoTests(unittest.TestCase):
    def test_preset_keeps_source_and_uses_native_cover(self):
        p = cover_params("song.wav", "爵士三重奏", 25, False, "verse", 123)
        self.assertEqual((p.task_type, p.src_audio, p.audio_cover_strength),
                         ("cover", "song.wav", 0.75))
        self.assertEqual((p.caption, p.lyrics, p.seed), (STYLES["爵士三重奏"], "verse", 123))
        self.assertFalse(p.thinking)
        self.assertEqual((p.inference_steps, p.shift), (8, 3.0))

    def test_custom_style_and_instrumental(self):
        p = cover_params("song.mp3", "  bossa nova  ", 100, True, "verse", None)
        self.assertEqual((p.caption, p.audio_cover_strength, p.lyrics, p.seed),
                         ("bossa nova", 0, "[Instrumental]", -1))

    def test_freeform_chinese_arrangement_for_vocal_cover(self):
        """Pass the listener's freeform description through to the model."""
        style = "摇摆爵士，温暖的钢琴、低音提琴与刷奏鼓"
        params = cover_params("song.wav", f"  {style}\n", 50, False, "", 42)
        self.assertEqual(params.caption, style)
        self.assertEqual(params.audio_cover_strength, 0.5)
        self.assertFalse(params.instrumental)

    def test_missing_inputs(self):
        for source, style in [(None, "Rock"), ("clip.wav", "   ")]:
            with self.subTest(source=source), self.assertRaises(gr.Error):
                cover_params(source, style, 50, False, "", -1)

    def test_preview_restores_the_generation_inputs_and_audio(self):
        with tempfile.TemporaryDirectory() as folder:
            directory = Path(folder)
            sample = directory / "source.wav"
            row = {"style": "爵士三重奏", "change": 50, "seed": 4242, "file": "jazz.wav"}
            (directory / "examples.json").write_text(json.dumps([row]), encoding="utf-8")
            (directory / row["file"]).touch()
            with gr.Blocks(), patch("gradio.Button") as button:
                bind_previews(sample, directory, [])
                load = button.return_value.click.call_args.args[0]
                self.assertEqual(load()[:7], (
                    str(sample), row["style"], 50, True, "", 4242, str(directory / "jazz.wav"),
                ))
