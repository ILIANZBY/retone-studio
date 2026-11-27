"""Compact Chinese cover tab using the official ACE-Step inference pipeline."""

import json
import os
import secrets
import time
from functools import partial
from pathlib import Path

import gradio as gr

from acestep.constants import TASK_INSTRUCTIONS
from acestep.inference import GenerationConfig, GenerationParams, generate_music


STYLES = {
    "爵士三重奏": "Acoustic jazz piano trio, swinging ride cymbal and brushed snare, "
    "walking upright bass, warm grand piano playing the main melody, intimate jazz club.",
    "电子舞曲 · House": "Punchy four-on-the-floor house, pumping synth bass, bright "
    "synth lead carrying the melody, crisp claps and open hi-hats, energetic dance floor.",
    "摇滚乐队": "Live rock band, crunchy electric guitar riff, melodic electric bass, "
    "driving acoustic drums with snare backbeat, electric guitar playing the main hook.",
    "原声民谣": "Intimate acoustic folk arrangement, fingerpicked steel-string guitar, "
    "soft upright bass, light hand percussion, warm dry acoustic recording.",
    "电影管弦乐": "Cinematic symphonic orchestra, expressive strings carrying the theme, "
    "brass swells, woodwind countermelodies and orchestral timpani.",
    "Lo-Fi 嘻哈": "Laid-back lo-fi hip hop beat, dusty boom bap drums, mellow Rhodes "
    "electric piano, round bass and a softly swung groove.",
}


def cover_params(source, style, change, instrumental, lyrics, seed):
    """Translate user controls into native Cover parameters."""
    if not source:
        raise gr.Error("请先上传歌曲或载入示例。")
    style = (style or "").strip()
    if not style:
        raise gr.Error("请选择曲风或输入目标风格。")
    return GenerationParams(
        task_type="cover", instruction=TASK_INSTRUCTIONS["cover"], src_audio=source,
        caption=STYLES.get(style, style), audio_cover_strength=1 - float(change) / 100,
        inference_steps=8, shift=3.0,
        lyrics="[Instrumental]" if instrumental else (lyrics or "").strip(),
        instrumental=instrumental, seed=int(seed) if seed is not None else -1,
        thinking=False, use_cot_caption=False, use_cot_language=False, use_cot_metas=False,
    )


def create_cover_tab(dit_handler, llm_handler, output_dir):
    """Register the inputs, A/B players and queued generation on the shared model."""
    sample = os.environ.get("ACESTEP_COVER_SAMPLE")
    sample = sample if sample and Path(sample).is_file() else None
    destination = Path(output_dir) / "covers"

    def render_to(source, style, change, instrumental, lyrics, seed, progress, target):
        params = cover_params(source, style, change, instrumental, lyrics, seed)
        if params.seed < 0:
            params.seed = secrets.randbelow(2**31)
        config = GenerationConfig(
            batch_size=1, audio_format="wav", use_random_seed=False, seeds=[params.seed],
        )
        target.mkdir(parents=True, exist_ok=True)
        start = time.monotonic()
        progress(0, desc="读取原曲并准备改编")
        result = generate_music(
            dit_handler, llm_handler, params, config, save_dir=str(target), progress=progress,
        )
        if not result.success or not result.audios or not result.audios[0]["path"]:
            raise gr.Error(result.error or result.status_message or "改编失败，请重新生成。")
        elapsed = time.monotonic() - start
        return result.audios[0]["path"], (
            f"{style} · 改编幅度 {change:g}% · 种子 {params.seed} · 用时 {elapsed:.1f} 秒"
        )

    def render(source, style, change, instrumental, lyrics, seed, progress=gr.Progress()):
        return render_to(source, style, change, instrumental, lyrics, seed, progress, destination)

    with gr.Tab("曲风改编"):
        with gr.Row():
            source = gr.Audio(
                value=sample, label="原曲 · 上传或拖入歌曲（WAV、MP3、FLAC）",
                type="filepath", format=None, sources=["upload"], interactive=True,
                buttons=["download"],
            )
            output = gr.Audio(label="改编版 · 试听 / 下载 WAV", interactive=False, buttons=["download"])
        if sample:
            gr.Button("载入示例 · 糖梅仙子之舞（20 秒）", size="sm").click(
                lambda: sample, outputs=source, queue=False, api_visibility="private",
            )
            gr.Markdown(
                "示例节选自柴可夫斯基《糖梅仙子之舞》，录音由 Kevin MacLeod 提供。"
                "[录音来源](https://freemusicarchive.org/music/Kevin_MacLeod/Classical_Sampler/Dance_of_the_Sugar_Plum_Fairy) · "
                "[CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)"
            )
        with gr.Row():
            style = gr.Dropdown(
                list(STYLES), value=next(iter(STYLES)), allow_custom_value=True,
                label="目标曲风", info="可选择预设，也可直接输入想听的乐器、节奏和风格。",
            )
            change = gr.Slider(
                0, 100, value=50, step=12.5, label="改编幅度（%）",
                info="调低更贴近原曲，调高让目标曲风更自由地改写旋律与伴奏。",
            )
        with gr.Accordion("人声、歌词与随机种子", open=False):
            instrumental = gr.Checkbox(label="生成纯音乐", value=False)
            lyrics = gr.Textbox(label="歌词（可选）", lines=3, info="有明确歌词时可在此填入。")
            seed = gr.Number(label="随机种子（-1 为每次随机）", value=-1, precision=0)
        submit = gr.Button("生成改编", variant="primary")
        status = gr.Textbox(label="生成结果", interactive=False)
        submit.click(
            render, inputs=[source, style, change, instrumental, lyrics, seed],
            outputs=[output, status], api_name="cover_song", concurrency_id="music-generation",
        )
        from acestep.ui.cover_studio.arrange import bind_arrangement

        bind_arrangement(source, style, change, instrumental, output, status,
                         render_to, destination, STYLES)
        if sample:
            bind_previews(Path(sample), destination / "examples", [
                source, style, change, instrumental, lyrics, seed, output, status,
            ])


def bind_previews(sample, directory, controls):
    """Load previously generated local examples with their exact inputs for replay."""
    manifest = directory / "examples.json"
    if not manifest.is_file():
        return
    examples = json.loads(manifest.read_text(encoding="utf-8"))

    def load(row, path):
        return (
            str(sample), row["style"], row["change"], True, "", row["seed"], str(path),
            f"已载入本机生成的示例 · {row['style']} · 改编幅度 {row['change']:g}% · 种子 {row['seed']}",
        )

    with gr.Row():
        for row in examples:
            path = directory / row["file"]
            if path.is_file():
                gr.Button(f"试听示例 · {row['style']}", size="sm").click(
                    partial(load, row, path), outputs=controls, queue=False,
                    api_visibility="private",
                )
