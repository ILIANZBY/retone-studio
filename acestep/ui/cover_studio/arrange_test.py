"""Check mode dispatch, combined instructions and retention of vocal timing."""

from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import MagicMock, patch

import gradio as gr
import numpy as np
import soundfile as sf
import torch

from .arrange import BACKING_STYLES, OPTIONS, arrangement_prompt, bind_arrangement
from .stems import mix_original, split_source


class ArrangementTests(TestCase):
    """Exercise both paths without loading model weights."""

    def test_caption_keeps_genre_preferences_and_free_text(self):
        caption = arrangement_prompt("backing", "爵士三重奏", ["保留和弦"], "  用刷奏鼓  ", {})
        for part in [BACKING_STYLES["爵士三重奏"], OPTIONS["保留和弦"], "用刷奏鼓"]:
            self.assertIn(part, caption)
        self.assertEqual(arrangement_prompt("whole", "巴萨诺瓦", [], "低音轻一点", {}),
                         "巴萨诺瓦 低音轻一点")
        with self.assertRaises(gr.Error):
            arrangement_prompt("invalid", "爵士", [], "", {})

    def test_whole_uses_original_backing_uses_separated_audio(self):
        with TemporaryDirectory() as work, gr.Blocks(), patch("gradio.Button") as button:
            target = Path(work)
            generate = MagicMock(return_value=("new.wav", "done"))
            bind_arrangement(None, None, None, None, None, None, generate, target, {})
            run = button.return_value.click.call_args.args[0]
            with patch("acestep.ui.cover_studio.arrange.split_source") as split, \
                    patch("acestep.ui.cover_studio.arrange.mix_original") as mix:
                self.assertEqual(run("in.wav", "whole", "test", 25, [], "", False, MagicMock()),
                                 ("new.wav", "done"))
                split.assert_not_called()
                self.assertEqual(generate.call_args.args[:4], ("in.wav", "test", 25, False))
                split.return_value = ("voice", 44100, .1)
                path, _ = run("in.wav", "backing", "test", 25, [], "", False, MagicMock())
                self.assertEqual(generate.call_args.args[0], str(split.call_args.args[1]))
                self.assertTrue(generate.call_args.args[3])
                mix.assert_called_once_with("voice", 44100, .1, "new.wav", Path(path))

    def test_mix_keeps_vocal_timeline_and_last_syllable(self):
        with TemporaryDirectory() as work:
            src, dest = Path(work) / "back.wav", Path(work) / "mix.wav"
            rate = 48000
            voice = np.zeros((rate, 2), dtype=np.float32)
            voice[45000:45600] = 0.5
            sf.write(src, np.ones((44400, 2), dtype=np.float32) * .05, rate)
            mix_original(voice, rate, .1, src, dest)
            result, sample_rate = sf.read(dest)
            self.assertEqual((result.shape, sample_rate), (voice.shape, rate))
            self.assertGreater(result[45300, 0], .9)
            self.assertLessEqual(np.abs(result).max(), .921)

    def test_split_preserves_timing_across_overlapping_windows(self):
        """A known full-vocal stem should round-trip through mono and window overlaps."""
        model = MagicMock()
        model.sources = ["vocals"]
        model.side_effect = lambda block: block.unsqueeze(1)
        with TemporaryDirectory() as work, patch("acestep.ui.cover_studio.stems.bundle") as bundle, \
                patch("acestep.ui.cover_studio.stems._separator", return_value=model):
            bundle.sample_rate = 8000
            src, back = Path(work) / "mono.wav", Path(work) / "backing.wav"
            samples = torch.linspace(-.5, .5, 80005).numpy()
            sf.write(src, samples, 8000, subtype="FLOAT")
            vocal, rate, level = split_source(str(src), back, MagicMock())
            self.assertEqual(rate, 8000)
            self.assertEqual(model.call_count, 2)
            self.assertEqual(vocal.shape, (len(samples), 2))
            np.testing.assert_allclose(vocal[:, 0], samples, atol=1e-6)
            self.assertLess(level, 1e-6)
