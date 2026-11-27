"""Separate the original singer and mix that performance onto a new backing."""

from functools import lru_cache
from math import gcd
from pathlib import Path

import numpy as np
import soundfile as sf
import torch
from scipy.signal import resample_poly
from torchaudio.pipelines import HDEMUCS_HIGH_MUSDB_PLUS as bundle


def _at_rate(audio, rate, target):
    if rate == target:
        return audio
    divisor = gcd(rate, target)
    return resample_poly(audio, target // divisor, rate // divisor, axis=0)


@lru_cache(maxsize=1)
def _separator():
    return bundle.get_model().cpu().eval()


def _rms(x):
    return float(np.sqrt(np.einsum("ij,ij->", x, x, dtype=np.float64) / x.size))


@torch.inference_mode()
def split_source(source: str, backing_path: Path, progress):
    """Write the stereo accompaniment and retain the isolated vocal at the same origin."""
    data, rate = sf.read(source, dtype="float32", always_2d=True)
    if not len(data) or not np.isfinite(data).all():
        raise ValueError("原曲为空或含有无效采样，请更换音频。")
    data = _at_rate(data, rate, bundle.sample_rate)
    if data.shape[1] == 1:
        data = np.repeat(data, 2, axis=1)
    x = torch.from_numpy(data[:, :2].T.copy())
    center = x.mean(0)
    mu, scale = center.mean(), center.std(unbiased=False).clamp_min(1e-6)
    window, overlap = 8 * bundle.sample_rate, bundle.sample_rate
    model = _separator()
    voice_index = model.sources.index("vocals")
    n = x.shape[1]
    vocal, weights = torch.zeros_like(x), torch.zeros(n)
    for start in range(0, n, window - overlap):
        stop = min(n, start + window)
        size = stop - start
        clip = (x[:, start:stop] - mu) / scale
        padded = torch.nn.functional.pad(clip, (0, window - size))
        stem = model(padded.unsqueeze(0))[0, voice_index, :, :size] * scale + mu
        weight = torch.ones(size)
        fade = min(size, overlap)
        if start:
            weight[:fade] = torch.linspace(0, 1, fade)
        if stop < n:
            weight[-fade:] = torch.linspace(1, 0, fade)
        vocal[:, start:stop] += stem * weight
        weights[start:stop] += weight
        progress(stop / n, desc="正在分离原唱与伴奏")
        if stop == n:
            break
    voice = (vocal / weights.clamp_min(1e-6)).T.contiguous().numpy()
    backing = data[:, :2] - voice
    sf.write(backing_path, backing, bundle.sample_rate, subtype="FLOAT")
    return voice, bundle.sample_rate, _rms(backing)


def mix_original(voice, voice_rate, backing_level, generated_path, destination):
    """Keep vocal timing, match the backing level and export a stereo WAV."""
    backing, rate = sf.read(generated_path, always_2d=True, dtype="float32")
    voice = _at_rate(voice, voice_rate, rate)
    if abs(len(voice) - len(backing)) > rate:
        raise ValueError("新伴奏长度与原曲不符，请重新生成。")
    level = _rms(backing) if backing.size else 0
    if not np.isfinite(level) or level < 1e-8:
        raise ValueError("生成的伴奏为空，请重新生成。")
    n = min(len(voice), len(backing))
    mix = voice.copy()
    mix[:n] += backing[:n] * (0.86 * backing_level / level)
    edge = min(int(.025 * rate), len(mix) // 2)
    if edge:
        mix[:edge] *= np.linspace(0, 1, edge)[:, None]
        mix[-edge:] *= np.linspace(1, 0, edge)[:, None]
    peak = np.max(np.abs(mix))
    if not np.isfinite(peak) or peak < 1e-8:
        raise ValueError("未检测到有效音频，请检查原曲。")
    sf.write(destination, mix * (0.92 / peak), rate, subtype="PCM_24")
