#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

if [[ ! -x .venv/bin/acestep ]]; then
  echo "请先在仓库根目录运行 uv sync --frozen --python 3.12" >&2
  exit 1
fi

export ACESTEP_COVER_DEMO=1
export ACESTEP_COVER_SAMPLE="$PWD/media/sugar-plum.wav"
export GRADIO_ANALYTICS_ENABLED=False
export PYTORCH_ENABLE_MPS_FALLBACK=1
export TOKENIZERS_PARALLELISM=false
exec .venv/bin/acestep --init_service true --init_llm false \
  --config_path acestep-v15-turbo --device mps --backend mlx \
  --batch_size 1 --language zh --server-name 127.0.0.1 --port "${RETONE_PORT:-7860}" \
  --allowed-path "$ACESTEP_COVER_SAMPLE"
