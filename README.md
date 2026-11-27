# ReTone 曲风改编工作室

把同一首歌改成爵士、摇滚、民谣等曲风，在浏览器里对比试听。选「整曲改编」可以听到新的演绎，选「只改伴奏」可以保留歌手的音色、歌词和咬字。

## 演示视频

https://github.com/user-attachments/assets/c7710dae-f6d3-4cec-99e7-804a65d686fd

[下载完整 MP4（1 分 27 秒，1080p，立体声）](https://github.com/ILIANZBY/retone-studio/raw/refs/heads/main/media/retone-demo.mp4)

| 时间 | 操作 |
| --- | --- |
| 00:00 | 《雨爱》整曲改为摇摆爵士，自定义乐器要求，幅度 50% |
| 00:17 | 《雨爱》保留原唱，换成钢琴、低音提琴和刷奏鼓伴奏，幅度 12.5% |
| 00:52 | 《东风破》保留原唱，换成电吉他、贝斯和鼓，幅度 25% |

## 工作原理

两种模式都使用 **ACE-Step 1.5 Turbo** 的 Cover 任务，以源音频和曲风文字为条件生成新的编曲。曲风可以从六个预设中选，也可以直接输入；节奏、和弦、重拍等勾选项会和补充文字一起传给模型。[ACE-Step 模型](https://huggingface.co/ACE-Step/Ace-Step1.5)

- **整曲改编**将完整音频交给模型重演，人声、旋律和伴奏都可能变化，原歌词也可能丢失。
- **只改伴奏**先用 torchaudio 的 **Hybrid Demucs** 分离原唱，再将伴奏送给 ACE-Step 生成纯器乐编曲。最后匹配伴奏电平，把原唱按原时间位置混回，导出立体声 WAV。[人声分离模型](https://docs.pytorch.org/audio/stable/generated/torchaudio.pipelines.HDEMUCS_HIGH_MUSDB_PLUS.html)

![ACE-Step 1.5 模型架构。左侧为文本编码器、音频 VAE 和扩散 Transformer，右侧为 Cover 提取源音频特征的流程。](media/ace-step-1.5-architecture.png)

ACE-Step 1.5 官方架构图。右上角的 `src latent (for cover)` 是从原曲提取的音乐特征。ReTone 使用 Turbo 版扩散 Transformer（DiT），结合这些特征和目标曲风描述生成新的编曲。[官方原图](https://github.com/ace-step/ACE-Step-1.5/blob/ca1e85fe9430179831e6bc6be790c332190a3866/assets/ACE-Step_framework.png) · [技术报告 · 图 2](https://arxiv.org/html/2602.00744v1#S3.F2)

## Quick start

已在 Apple M3 Pro、36 GB 统一内存的 Mac 上验证。以下命令适用于 Apple 芯片的 macOS；使用 Python 3.12 和 uv 管理依赖。[安装 uv](https://docs.astral.sh/uv/getting-started/installation/)

1. 克隆仓库、安装依赖并启动工作室。

   ```bash
   git clone https://github.com/ILIANZBY/retone-studio.git
   cd retone-studio
   uv sync --frozen --python 3.12
   ./start.sh
   ```

2. 首次启动需要联网下载 ACE-Step 权重。首次使用「只改伴奏」还会下载约 320 MiB 的 Demucs 权重。看到终端给出本地地址后，打开 [ReTone 工作室](http://127.0.0.1:7860/)。
3. 拖入 WAV、MP3 或 FLAC，或点「试用示例」。选模式和目标曲风，可勾选「跟随原速」「保留和弦」「保留重拍」「人声留白」，再输入具体要求，例如“钢琴铺七和弦，刷奏鼓在乐句间回应”。调好幅度，点 **生成改编** 即可试听并下载 WAV。幅度越低，模型越受原曲约束。

再次使用直接运行 `./start.sh`。端口被占用时可以运行 `RETONE_PORT=7861 ./start.sh`。服务只监听本机；按 `Ctrl+C` 停止。

## 来源

生成代码基于 ACE-Step 1.5 的固定版本。代码许可见 [LICENSE](LICENSE)；模型和演示录音的权利归各自权利人。内置试听素材为 Kevin MacLeod 演奏的《糖梅仙子之舞》20 秒节选，按 CC BY 3.0 使用。[上游源码](https://github.com/ace-step/ACE-Step-1.5/tree/ca1e85fe9430179831e6bc6be790c332190a3866) · [示例录音来源](https://freemusicarchive.org/music/Kevin_MacLeod/Classical_Sampler/Dance_of_the_Sugar_Plum_Fairy) · [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)
