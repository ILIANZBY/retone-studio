// Speak to the same upload endpoint and generation queue as the official cover tab.
export async function getSession() {
  const response = await fetch("/studio/session", { cache: "no-store" });
  if (!response.ok) throw new Error("无法连接本地引擎，请确认工作室已启动。");
  return response.json();
}

async function upload(file) {
  const form = new FormData();
  form.append("files", file);
  const response = await fetch("/gradio_api/upload", { method: "POST", body: form });
  if (!response.ok) throw new Error("上传失败，请重新选择文件后再试。");
  const [path] = await response.json();
  if (!path) throw new Error("文件未上传成功。");
  return { path, orig_name: file.name, meta: { _type: "gradio.FileData" } };
}

function waitForResult(hash, eventId, update) {
  return new Promise((resolve, reject) => {
    const stream = new EventSource("/gradio_api/queue/data?session_hash=" + hash);
    function fail(message) {
      stream.close();
      reject(new Error(message));
    }
    stream.onerror = () => fail("与本地引擎的连接已断开，请重新生成。");
    stream.onmessage = ({ data }) => {
      const event = JSON.parse(data);
      if (event.event_id && event.event_id !== eventId) return;
      if (event.msg === "estimation") update(event.rank ? "排队中 · 前方 " + event.rank + " 个任务" : "等待本地引擎");
      if (event.msg === "process_starts") update("正在准备改编");
      if (event.msg === "progress") {
        const stage = event.progress_data?.at(-1)?.desc;
        if (["正在分离原唱与伴奏", "正在改编伴奏", "正在混回原唱"].includes(stage)) update(stage);
        else update("正在生成编曲");
      }
      if (event.msg === "unexpected_error" || event.msg === "close_stream") {
        fail("本次改编提前结束，请重试。");
      }
      if (event.msg !== "process_completed") return;
      const file = event.output?.data?.[0];
      if (!event.success || !file?.url) {
        fail(event.output?.error || "改编失败，请检查音频能否播放后重试。");
        return;
      }
      stream.close();
      resolve(file.url);
    };
  });
}

export async function generate({ file, mode, style, strength, options, notes, instrumental, index }, update) {
  update("正在读取音频");
  const uploaded = await upload(file);
  const hash = crypto.randomUUID();
  const response = await fetch("/gradio_api/queue/join", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      data: [uploaded, mode, style, strength, options, notes, instrumental],
      event_data: null, fn_index: index, session_hash: hash,
    }),
  });
  if (!response.ok) throw new Error("暂时无法加入生成队列，请稍后重试。");
  const { event_id: id } = await response.json();
  if (!id) throw new Error("本地引擎未能接收任务。");
  return waitForResult(hash, id, update);
}
