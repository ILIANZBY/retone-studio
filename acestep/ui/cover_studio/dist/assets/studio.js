import { getSession, generate } from "./api.js";

const $ = id => document.getElementById(id);
const genreLabels = new Map([
  ["爵士三重奏", ["爵士三重奏", "music-note-beamed"]],
  ["电子舞曲 · House", ["House 舞曲", "soundwave"]],
  ["摇滚乐队", ["摇滚乐队", "lightning-charge"]],
  ["原声民谣", ["原声民谣", "music-note"]],
  ["电影管弦乐", ["电影管弦乐", "music-note-list"]],
  ["Lo-Fi 嘻哈", ["Lo-Fi 嘻哈", "cassette"]],
]);
let file, sourceUrl, isExample = false, busy = false;

function status(message = "", error = false) {
  $("status").textContent = message;
  $("status").hidden = !message;
  $("status").classList.toggle("error", error);
}
function busyState(active) {
  busy = active;
  $("workspace").setAttribute("aria-busy", String(active));
  for (const element of $("workspace").querySelectorAll("button,input,textarea,fieldset")) element.disabled = active;
}
function resetResult() {
  $("cover").pause();
  $("cover").removeAttribute("src");
  $("cover").load();
  $("download").removeAttribute("href");
  $("result").hidden = true;
}
function selectFile(next, sample = false) {
  if (next && (!/\.(wav|mp3|flac)$/i.test(next.name) || !next.size)) {
    status("请选择非空的 WAV、MP3 或 FLAC 音频文件。", true);
    return;
  }
  const player = $("original");
  player.pause();
  if (sourceUrl) URL.revokeObjectURL(sourceUrl);
  sourceUrl = null;
  file = next;
  isExample = sample;
  resetResult();
  status();
  $("file").value = "";
  $("drop").hidden = !!file;
  $("loaded").hidden = !file;
  $("credit").hidden = !sample;
  if (file) {
    sourceUrl = URL.createObjectURL(file);
    player.src = sourceUrl;
    $("file-name").textContent = file.name;
  } else {
    player.removeAttribute("src");
    player.load();
    $("drop").focus();
  }
}
function showGenres(styles) {
  const container = $("genres");
  const chosen = container.querySelector(":checked")?.value || styles[0];
  container.replaceChildren();
  for (const style of styles) {
    const [title, icon] = genreLabels.get(style) || [style, "music-note"];
    const label = document.createElement("label");
    const input = document.createElement("input");
    const span = document.createElement("span");
    const glyph = document.createElement("i");
    input.type = "radio";
    input.name = "style";
    input.value = style;
    input.checked = style === chosen;
    glyph.className = "ic ic-" + icon;
    glyph.setAttribute("aria-hidden", "true");
    span.append(glyph, title);
    label.className = "genre";
    label.append(input, span);
    container.append(label);
  }
}
async function connect() {
  try {
    const session = await getSession();
    $("engine").classList.toggle("ready", session.ready);
    $("engine").lastElementChild.textContent = session.ready ? "本地引擎就绪" : "引擎未就绪";
    $("example").hidden = !session.sample_available;
    return session;
  } catch (error) {
    $("engine").classList.remove("ready");
    $("engine").lastElementChild.textContent = "引擎未连接";
    throw error;
  }
}
showGenres([...genreLabels.keys()]);
connect().then(session => {
  showGenres(session.styles);
  for (const title of session.options) {
    const label = document.createElement("label");
    const box = document.createElement("input");
    const caption = document.createElement("span");
    label.className = "pref";
    box.type = "checkbox";
    box.value = title;
    box.checked = ["跟随原速", "保留和弦"].includes(title);
    caption.textContent = title;
    label.append(box, caption);
    $("arrangement-options").append(label);
  }
}).catch(() => status("编曲设置未加载，请刷新页面重试。", true));

const custom = $("custom-style");
$("style-mode").onclick = () => {
  const entering = custom.hidden;
  custom.hidden = !entering;
  $("genres").hidden = entering;
  $("style-mode").textContent = entering ? "使用预设" : "自定义曲风";
  $("style-mode").setAttribute("aria-expanded", String(entering));
  if (entering) custom.focus();
};

$("drop").onclick = $("replace").onclick = () => $("file").click();
$("remove").onclick = () => selectFile(null);
$("file").onchange = () => { if ($("file").files.length) selectFile($("file").files[0]); };
const source = document.querySelector(".source");
source.ondragover = event => {
  event.preventDefault();
  if (!busy) $("drop").classList.add("dragging");
};
source.ondragleave = event => {
  if (!source.contains(event.relatedTarget)) $("drop").classList.remove("dragging");
};
source.ondrop = event => {
  event.preventDefault();
  $("drop").classList.remove("dragging");
  if (!busy && event.dataTransfer.files.length) selectFile(event.dataTransfer.files[0]);
};
$("example").onclick = async () => {
  busyState(true);
  status("正在载入示例");
  try {
    const response = await fetch("/studio/example.wav");
    if (!response.ok) throw new Error();
    selectFile(new File([await response.blob()], "糖梅仙子之舞.wav", { type: "audio/wav" }), true);
  } catch { status("示例载入失败，请重试或选择本地音频。", true); }
  finally { busyState(false); }
};
$("strength").oninput = () => {
  const value = $("strength").value + "%";
  $("strength-value").textContent = value;
  $("strength").style.setProperty("--fill", value);
  $("strength").setAttribute("aria-valuetext", value);
};
$("original").onplay = () => $("cover").pause();
$("cover").onplay = () => $("original").pause();

$("workspace").onsubmit = async event => {
  event.preventDefault();
  if (busy) return;
  if (!file) {
    status("请先拖入歌曲，或试用示例。", true);
    $("drop").focus();
    return;
  }
  const style = custom.hidden ? $("genres").querySelector(":checked").value : custom.value.trim();
  if (!style) {
    status("请描述目标曲风，或切换回预设。", true);
    custom.focus();
    return;
  }
  busyState(true);
  const name = file.name.replace(/\.[^.]+$/, "");
  const strength = Number($("strength").value);
  const mode = document.querySelector("input[name=mode]:checked").value;
  const options = [...$("arrangement-options").querySelectorAll(":checked")].map(box => box.value);
  const notes = $("notes").value.trim();
  const started = performance.now();
  let phase = "正在连接引擎";
  const displayStatus = () => status(phase + " · " + Math.floor((performance.now() - started) / 1000) + " 秒");
  displayStatus();
  const timer = setInterval(displayStatus, 1000);
  try {
    const session = await connect();
    if (!session.ready) throw new Error("引擎尚未就绪，请稍后重试。");
    const url = await generate({ file, mode, style, strength, options, notes, instrumental: isExample, index: session.arrange_index },
      message => { phase = message; displayStatus(); });
    $("cover").src = url;
    $("download").href = url;
    const modeLabel = mode === "backing" ? "只改伴奏 · 保留原唱" : "整曲改编";
    const safeStyle = style.replace(/[/\\\r\n]/g, " ").slice(0, 45);
    $("download").download = [name, safeStyle, modeLabel, strength + "%"].join(" - ") + ".wav";
    $("result-details").textContent = [name, modeLabel, style, "幅度 " + strength + "%"].join(" · ");
    $("result").hidden = false;
    status("改编完成 · " + Math.round((performance.now() - started) / 1000) + " 秒");
    $("result").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block: "nearest" });
  } catch (error) {
    status(error instanceof TypeError ? "无法连接本地引擎，请确认服务已启动。" : error.message, true);
  } finally {
    clearInterval(timer);
    busyState(false);
  }
};
