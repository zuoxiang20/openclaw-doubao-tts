// Doubao SEED TTS 3.0 HTTP client.
// Endpoints (voice.cn-beijing.volces.com/api/v3):
//   POST /text-to-speech/{voice_id}/streaming   (JSONL: ready/audio/alignment/final/error)
//   POST /tts/voice_design
//   POST /tts/voice_clone
//   POST /tts/get_voice

import { randomUUID } from "node:crypto";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";

export const DEFAULT_BASE_URL = "https://voice.cn-beijing.volces.com/api/v3";
export const DEFAULT_VOICE = "multi_female_tuanzi_v3_uranus_bigtts";
export const DEFAULT_MODEL_ID = "doubao-seed-tts-3.0";

function readFromConfigFile() {
  try {
    const cfgPath = process.env.OPENCLAW_CONFIG_PATH || join(process.env.OPENCLAW_STATE_DIR || join(homedir(), ".openclaw"), "openclaw.json");
    if (!existsSync(cfgPath)) return {};
    const json = JSON.parse(readFileSync(cfgPath, "utf-8"));
    const providers = json?.tts?.providers ?? {};
    return providers["doubao-tts"] || providers["doubao3"] || {};
  } catch {
    return {};
  }
}

export function resolveConfig(providerConfig) {
  let cfg = providerConfig ?? {};
  // Accept either a single-provider config, or a full tts config with a providers map.
  if (!normalizeString(cfg.apiKey) && cfg.providers && typeof cfg.providers === "object") {
    cfg = cfg.providers["doubao-tts"] || cfg.providers["doubao3"] || cfg;
  }
  let apiKey =
    normalizeString(cfg.apiKey) ||
    normalizeString(process.env.DOUBAO_TTS_API_KEY) ||
    normalizeString(process.env.VOLCENGINE_TTS_API_KEY);
  let baseUrl = normalizeString(cfg.baseUrl);
  let voice = normalizeString(cfg.voice);
  let modelId = normalizeString(cfg.modelId);
  if (!apiKey) {
    const file = readFromConfigFile();
    apiKey = normalizeString(file.apiKey) || apiKey;
    baseUrl = baseUrl || normalizeString(file.baseUrl);
    voice = voice || normalizeString(file.voice);
    modelId = modelId || normalizeString(file.modelId);
  }
  return {
    apiKey,
    baseUrl: baseUrl || normalizeString(process.env.DOUBAO_TTS_BASE_URL) || DEFAULT_BASE_URL,
    voice: voice || normalizeString(process.env.DOUBAO_TTS_VOICE) || DEFAULT_VOICE,
    modelId: modelId || normalizeString(process.env.DOUBAO_TTS_MODEL_ID) || DEFAULT_MODEL_ID,
  };
}

function normalizeString(v) {
  return typeof v === "string" && v.trim() ? v.trim() : undefined;
}

function joinUrl(baseUrl, path) {
  return String(baseUrl).replace(/\/+$/, "") + path;
}

async function postJson(url, apiKey, body, { timeoutMs = 60000, signal, requestId = randomUUID(), withRequestId = true } = {}) {
  const headers = {
    "Content-Type": "application/json",
    "X-Api-Key": apiKey,
  };
  if (withRequestId) headers["X-Api-Request-Id"] = requestId;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error("request timeout")), timeoutMs);
  const onAbort = () => controller.abort(signal?.reason ?? new Error("aborted"));
  if (signal) signal.addEventListener("abort", onAbort, { once: true });
  try {
    return await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener("abort", onAbort);
  }
}

async function readError(resp) {
  let detail = "";
  try {
    detail = (await resp.text()).slice(0, 800);
  } catch {}
  return `HTTP ${resp.status}${detail ? ": " + detail : ""}`;
}

/** Synthesize speech via the streaming endpoint; returns an MP3/OGG/PCM Buffer. */
export async function synthesizeAudio({
  apiKey,
  baseUrl,
  voiceId,
  text,
  modelId = DEFAULT_MODEL_ID,
  languageCode,
  format = "mp3",
  sampleRate,
  bitRate,
  speed,
  volume,
  pitch,
  instructions,
  enableSubtitle = false,
  similarityBoost,
  fidelityBoost,
  timeoutMs = 120000,
  signal,
}) {
  if (!apiKey) throw new Error("Doubao TTS: missing API key");
  if (!voiceId) throw new Error("Doubao TTS: missing voice_id");
  if (!text || !String(text).trim()) throw new Error("Doubao TTS: empty text");

  const outputFormat = { format };
  if (sampleRate) outputFormat.sample_rate = sampleRate;
  if (bitRate) outputFormat.bit_rate = bitRate;
  const voiceSettings = {};
  if (typeof speed === "number") voiceSettings.speed = speed;
  if (typeof volume === "number") voiceSettings.volume = volume;
  if (typeof pitch === "number") voiceSettings.pitch = pitch;
  if (Array.isArray(instructions) && instructions.length) voiceSettings.instructions = instructions;
  if (typeof similarityBoost === "boolean") voiceSettings.similarity_boost = similarityBoost;
  if (typeof fidelityBoost === "boolean") voiceSettings.fidelity_boost = fidelityBoost;

  const body = { text: String(text), model_id: modelId, output_format: outputFormat };
  if (languageCode) body.language_code = languageCode;
  if (Object.keys(voiceSettings).length) body.voice_settings = voiceSettings;
  if (enableSubtitle) body.enable_subtitle = true;

  const url = joinUrl(baseUrl, `/text-to-speech/${encodeURIComponent(voiceId)}/streaming`);
  const resp = await postJson(url, apiKey, body, { timeoutMs, signal, withRequestId: false });
  if (!resp.ok) throw new Error(`Doubao TTS synthesize failed: ${await readError(resp)}`);

  const textResp = await resp.text();
  const chunks = [];
  for (const line of textResp.split(/\r?\n/)) {
    const s = line.trim();
    if (!s) continue;
    let ev;
    try {
      ev = JSON.parse(s);
    } catch {
      continue;
    }
    if (ev.event === "error") {
      const e = ev.error ?? {};
      throw new Error(`Doubao TTS error ${e.code ?? ""}: ${e.message ?? "unknown"}`);
    }
    if (ev.event === "audio" && typeof ev.audio === "string" && ev.audio) {
      chunks.push(Buffer.from(ev.audio, "base64"));
    }
  }
  if (!chunks.length) throw new Error("Doubao TTS: no audio data returned");
  return Buffer.concat(chunks);
}

export async function voiceDesign({ apiKey, baseUrl, speakerId, text, textPrompt, imageUrl, imageBytes, language, timeoutMs = 120000, signal }) {
  if (!apiKey) throw new Error("Doubao TTS: missing API key");
  const prompt = {};
  if (textPrompt) prompt.text_prompt = textPrompt;
  if (imageUrl || imageBytes) {
    prompt.image_prompt = {};
    if (imageUrl) prompt.image_prompt.image_url = imageUrl;
    if (imageBytes) prompt.image_prompt.image_bytes = imageBytes;
  }
  if (!Object.keys(prompt).length) throw new Error("Doubao TTS voice_design: need textPrompt or imageUrl/imageBytes");
  const body = { speaker_id: speakerId, text, prompt };
  if (typeof language === "number") body.language = language;
  const resp = await postJson(joinUrl(baseUrl, "/tts/voice_design"), apiKey, body, { timeoutMs, signal });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(`Doubao TTS voice_design failed: ${json.message ?? (await readError(resp))}`);
  return json;
}

export async function voiceClone({ apiKey, baseUrl, speakerId, customSpeakerId, audioBase64, format, language, promptText, demoText, prosodyBoost, denoise, timeoutMs = 300000, signal }) {
  if (!apiKey) throw new Error("Doubao TTS: missing API key");
  if (!audioBase64) throw new Error("Doubao TTS voice_clone: missing audio");
  const body = { speaker_id: speakerId, audio: { data: audioBase64 } };
  if (format) body.audio.format = format;
  if (customSpeakerId) body.custom_speaker_id = customSpeakerId;
  if (typeof language === "number") body.language = language;
  const extra = {};
  if (promptText) extra.prompt_text = promptText;
  if (demoText) extra.demo_text = demoText;
  if (typeof prosodyBoost === "boolean") extra.prosody_boost = prosodyBoost;
  if (typeof denoise === "boolean") extra.enable_audio_denoise = denoise;
  if (Object.keys(extra).length) body.extra_params = extra;
  const resp = await postJson(joinUrl(baseUrl, "/tts/voice_clone"), apiKey, body, { timeoutMs, signal });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(`Doubao TTS voice_clone failed: ${json.message ?? (await readError(resp))}`);
  return json;
}

export async function voiceQuery({ apiKey, baseUrl, speakerId, customSpeakerId, timeoutMs = 60000, signal }) {
  if (!apiKey) throw new Error("Doubao TTS: missing API key");
  const body = { speaker_id: speakerId };
  if (customSpeakerId) body.custom_speaker_id = customSpeakerId;
  const resp = await postJson(joinUrl(baseUrl, "/tts/get_voice"), apiKey, body, { timeoutMs, signal });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(`Doubao TTS get_voice failed: ${json.message ?? (await readError(resp))}`);
  return json;
}

export function formatStatus(s) {
  return { 0: "未找到", 2: "训练成功", 4: "已激活" }[s] ?? `未知(${s})`;
}
