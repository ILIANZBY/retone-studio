"""Wire both studio arrangement modes to the same queued ACE-Step model."""

from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import uuid4

import gradio as gr

from .stems import mix_original, split_source

OPTIONS = {
    "跟随原速": "Follow the original tempo.",
    "保留和弦": "Follow the original chord roots and harmonic changes.",
    "保留重拍": "Keep the original downbeats and rhythmic accents.",
    "人声留白": "Leave space for the singer, with short fills between vocal lines.",
}

# These descriptions avoid asking a backing instrument to replace the singer's melody.
BACKING_STYLES = {
    "爵士三重奏": "Acoustic jazz ballad backing. Warm piano comping with seventh chords, "
    "plucked upright bass and softly brushed drums, gently swinging in a small jazz club.",
    "电子舞曲 · House": "Four-on-the-floor house backing, pumping synth bass, crisp claps and hi-hats.",
    "摇滚乐队": "Live rock backing with crunchy rhythm guitars, melodic electric bass and driving "
    "acoustic drums with a snare backbeat.",
    "原声民谣": "Acoustic folk backing, fingerpicked guitar, warm upright bass and light percussion.",
    "电影管弦乐": "Cinematic orchestral backing with expressive strings, brass swells and timpani.",
    "Lo-Fi 嘻哈": "Laid-back lo-fi hip hop backing, dusty drums, mellow Rhodes piano and round bass.",
}


def arrangement_prompt(mode, style, options, notes, presets):
    """Combine a preset or custom genre, selectable directions and freeform notes."""
    if mode not in ("whole", "backing"):
        raise gr.Error("请选择改编模式。")
    style = (style or "").strip()
    if not style:
        raise gr.Error("请选择或输入目标曲风。")
    styles = BACKING_STYLES if mode == "backing" else presets
    parts = ["Instrumental accompaniment only." if mode == "backing" else "",
             styles.get(style, style)]
    for option in dict.fromkeys(options or []):
        if option not in OPTIONS:
            raise gr.Error("编曲选项无效，请刷新页面。")
        parts.append(OPTIONS[option])
    parts.append((notes or "").strip())
    return " ".join(part for part in parts if part)


def bind_arrangement(source, style, change, instrumental, output, status, render_to, dest, presets):
    """Register the studio endpoint without changing the original cover_song API."""
    mode = gr.Dropdown(["whole", "backing"], value="backing", visible=False)
    options = gr.CheckboxGroup(list(OPTIONS), visible=False)
    notes = gr.Textbox(visible=False)

    def arrange(source, mode, style, change, options, notes, instrumental, progress=gr.Progress()):
        if not source:
            raise gr.Error("请先上传歌曲。")
        prompt = arrangement_prompt(mode, style, options, notes, presets)
        if mode == "whole":
            return render_to(source, prompt, change, instrumental, "", -1, progress, dest)
        dest.mkdir(parents=True, exist_ok=True)
        with TemporaryDirectory(prefix="retone-stems-") as work:
            backing = Path(work) / "backing.wav"
            progress(0, desc="正在分离原唱与伴奏")
            voice, rate, level = split_source(source, backing, progress)
            progress(0, desc="正在改编伴奏")
            track, info = render_to(str(backing), prompt, change, True, "", -1, progress, Path(work))
            progress(0.99, desc="正在混回原唱")
            path = dest / f"{uuid4()}-vocals.wav"
            mix_original(voice, rate, level, track, path)
        return str(path), info

    gr.Button(visible=False).click(
        arrange, inputs=[source, mode, style, change, options, notes, instrumental],
        outputs=[output, status], api_name="arrange_song", concurrency_id="music-generation",
    )
