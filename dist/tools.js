// Agent tools: voice list / speak / design / clone / status.

// Minimal Type shim -> plain JSON Schema (avoids external typebox dependency).
const Type = {
  Object(properties = {}, opts = {}) {
    const props = {};
    const required = [];
    for (const [k, v] of Object.entries(properties)) {
      if (v && v.__optional) {
        const { __optional, ...rest } = v;
        props[k] = rest;
      } else {
        props[k] = v;
        required.push(k);
      }
    }
    return { type: "object", properties: props, ...(required.length ? { required } : {}), additionalProperties: false, ...opts };
  },
  String: (o = {}) => ({ type: "string", ...o }),
  Number: (o = {}) => ({ type: "number", ...o }),
  Integer: (o = {}) => ({ type: "integer", ...o }),
  Boolean: (o = {}) => ({ type: "boolean", ...o }),
  Array: (items, o = {}) => ({ type: "array", items, ...o }),
  Optional: (schema) => ({ ...schema, __optional: true }),
};

import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import {
  resolveConfig,
  synthesizeAudio,
  voiceDesign,
  voiceClone,
  voiceQuery,
  formatStatus,
  DEFAULT_VOICE,
} from "./client.js";
import { voiceCatalog } from "./speech.js";

function readTtsProviderConfig(api) {
  // 1) explicit plugin config passed at registration (plugins.entries.doubao-tts.config)
  const entry = api?.pluginConfig ?? {};
  // 2) tts.providers.doubao-tts / doubao3 from openclaw.json
  let fromFile = {};
  try {
    const cfgPath = process.env.OPENCLAW_CONFIG_PATH || join(process.env.OPENCLAW_STATE_DIR || join(homedir(), ".openclaw"), "openclaw.json");
    if (existsSync(cfgPath)) {
      const json = JSON.parse(readFileSync(cfgPath, "utf-8"));
      const providers = json?.tts?.providers ?? {};
      fromFile = providers["doubao-tts"] || providers["doubao3"] || {};
    }
  } catch {}
  return { ...fromFile, ...entry };
}

function outDir() {
  const dir = join(process.env.OPENCLAW_WORKSPACE || join(homedir(), ".openclaw/workspace"), "tmp", "doubao-tts");
  try {
    mkdirSync(dir, { recursive: true });
    return dir;
  } catch {
    const fallback = join(tmpdir(), "doubao-tts");
    mkdirSync(fallback, { recursive: true });
    return fallback;
  }
}

function text(t) {
  return { content: [{ type: "text", text: t }] };
}

export function buildTools(api) {
  const getCfg = () => resolveConfig(readTtsProviderConfig(api));

  const tools = [];

  tools.push({
    name: "doubao_tts_voices",
    description:
      "List Doubao SEED TTS 3.0 built-in voices (voice_id, name, language, scene). Filter by scene/language/keyword. Use the returned voice_id with doubao_tts_speak or the tts tool.",
    parameters: Type.Object({
      scene: Type.Optional(Type.String({ description: "场景过滤，如 通用场景 / 客服场景 / 有声阅读 / 视频配音 / 教学场景 / 趣味口音 / 陪聊" })),
      language: Type.Optional(Type.String({ description: "语种过滤，如 中文 / 英语  / 粤语 / 四川话" })),
      query: Type.Optional(Type.String({ description: "按音色名称或 voice_id 模糊搜索" })),
      limit: Type.Optional(Type.Number({ description: "最多返回条数，默认 100" })),
    }),
    async execute(_id, p) {
      let list = voiceCatalog();
      if (p.scene) list = list.filter((v) => v.scene.includes(p.scene));
      if (p.language) list = list.filter((v) => v.language.includes(p.language));
      if (p.query) {
        const q = p.query.toLowerCase();
        list = list.filter((v) => v.name.toLowerCase().includes(q) || v.voice_id.toLowerCase().includes(q));
      }
      const limit = p.limit ?? 100;
      const sliced = list.slice(0, limit);
      const lines = sliced.map((v, i) => `${i + 1}. ${v.name}  (${v.voice_id})  ${v.language} · ${v.scene}`);
      return text(`共 ${list.length} 个音色${list.length > limit ? `，显示前 ${limit}` : ""}：\n` + lines.join("\n"));
    },
  });

  tools.push({
    name: "doubao_tts_speak",
    description:
      "Synthesize speech with Doubao SEED TTS 3.0 and save an audio file. Returns the file path. Supports speed, emotional instructions (e.g. [\"温柔自然\"]), format and language.",
    parameters: Type.Object({
      text: Type.String({ description: "要合成的文本，最长 10000 字符。可内嵌情感标签如 [happy]、[laughs]。" }),
      voice_id: Type.Optional(Type.String({ description: "音色 ID，默认用配置里的音色（默认团子 3.0）" })),
      speed: Type.Optional(Type.Number({ description: "语速 0.5-2.0，默认 1.0" })),
      instructions: Type.Optional(Type.Array(Type.String(), { description: "表达指令，如 [\"温柔自然\",\"语速稍慢\"]" })),
      format: Type.Optional(Type.String({ description: "mp3 / pcm / ogg_opus，默认 mp3" })),
      sample_rate: Type.Optional(Type.Number({ description: "采样率，默认 24000" })),
      language_code: Type.Optional(Type.String({ description: "语种/方言，如 zh-CN / zh-CN-x-sichuan，默认 auto" })),
    }),
    async execute(_id, p) {
      const cfg = getCfg();
      if (!cfg.apiKey) throw new Error("缺少 API Key：在插件配置里填 apiKey，或设置 DOUBAO_TTS_API_KEY / VOLCENGINE_TTS_API_KEY。");
      const format = p.format || "mp3";
      const buf = await synthesizeAudio({
        apiKey: cfg.apiKey,
        baseUrl: cfg.baseUrl,
        voiceId: p.voice_id || cfg.voice || DEFAULT_VOICE,
        text: p.text,
        modelId: cfg.modelId,
        format,
        sampleRate: p.sample_rate || (format === "ogg_opus" ? 48000 : 24000),
        speed: p.speed,
        instructions: p.instructions,
        languageCode: p.language_code,
      });
      const ext = format === "ogg_opus" ? "ogg" : format;
      const file = join(outDir(), `speak-${Date.now()}.${ext}`);
      writeFileSync(file, buf);
      return text(`✅ 已生成音频：${file}（${(buf.length / 1024).toFixed(1)} KB，${format}）`);
    },
  });

  tools.push({
    name: "doubao_tts_design",
    description:
      "Design a voice from a text description or a character image (Doubao voice_design). Requires an account-owned S_-prefixed speaker_id with remaining design quota. Returns status and a demo audio URL.",
    parameters: Type.Object({
      speaker_id: Type.String({ description: "以 S_ 开头的账号内有设计次数的音色 ID" }),
      text: Type.String({ description: "试听文本，最多 300 字" }),
      text_prompt: Type.Optional(Type.String({ description: "音色描述，最多 200 字，如『女性，语速中等偏快，语调低沉有力』" })),
      image_url: Type.Optional(Type.String({ description: "角色图片 URL（≤10MB），与 text_prompt 二选一或同时给（图片优先）" })),
      language: Type.Optional(Type.Number({ description: "0 中文（默认）/ 1 英语" })),
    }),
    async execute(_id, p) {
      const cfg = getCfg();
      if (!cfg.apiKey) throw new Error("缺少 API Key。");
      const r = await voiceDesign({
        apiKey: cfg.apiKey,
        baseUrl: cfg.baseUrl,
        speakerId: p.speaker_id,
        text: p.text,
        textPrompt: p.text_prompt,
        imageUrl: p.image_url,
        language: p.language,
      });
      return text(
        `音色设计结果：speaker_id=${r.speaker_id ?? p.speaker_id}，状态=${formatStatus(r.status)}，剩余设计次数=${r.available_training_times ?? "?"}\n试听：${r.demo_audio ?? "(无)"}`,
      );
    },
  });

  tools.push({
    name: "doubao_tts_clone",
    description:
      "Clone a voice from a local audio sample (Doubao voice_clone). Provide a local audio file path (10-60s, ≤10MB). Returns training status and a demo audio URL.",
    parameters: Type.Object({
      audio_path: Type.String({ description: "本地录音文件路径（wav/mp3/ogg/m4a/aac/pcm，10-60 秒）" }),
      speaker_id: Type.Optional(Type.String({ description: "账号内已有音色 ID；或用固定值 custom_speaker_id 配 custom_speaker_id 字段" })),
      custom_speaker_id: Type.Optional(Type.String({ description: "自定义名称（speaker_id 传 custom_speaker_id 时填），如 StudioVoice_01" })),
      format: Type.Optional(Type.String({ description: "音频格式：wav/mp3/ogg/m4a/aac/pcm" })),
      language: Type.Optional(Type.Number({ description: "语种编号，默认 0 中文" })),
      prompt_text: Type.Optional(Type.String({ description: "录音对应转写文本（部分语种必传）" })),
      demo_text: Type.Optional(Type.String({ description: "试听文本 4-300 字" })),
    }),
    async execute(_id, p) {
      const cfg = getCfg();
      if (!cfg.apiKey) throw new Error("缺少 API Key。");
      if (!existsSync(p.audio_path)) throw new Error(`找不到音频文件：${p.audio_path}`);
      const bytes = readFileSync(p.audio_path);
      if (bytes.length > 10 * 1024 * 1024) throw new Error("音频超过 10MB 限制");
      const audioBase64 = bytes.toString("base64");
      const speakerId = p.speaker_id || (p.custom_speaker_id ? "custom_speaker_id" : undefined);
      if (!speakerId) throw new Error("需要 speaker_id，或 speaker_id=custom_speaker_id + custom_speaker_id 字段");
      const r = await voiceClone({
        apiKey: cfg.apiKey,
        baseUrl: cfg.baseUrl,
        speakerId,
        customSpeakerId: p.custom_speaker_id,
        audioBase64,
        format: p.format,
        language: p.language,
        promptText: p.prompt_text,
        demoText: p.demo_text,
      });
      return text(
        `音色克隆结果：speaker_id=${r.speaker_id ?? speakerId}，状态=${formatStatus(r.status)}，剩余复刻次数=${r.available_training_times ?? "?"}\n试听：${r.demo_audio ?? "(无，训练中或未返回)"}`,
      );
    },
  });

  tools.push({
    name: "doubao_tts_voice_status",
    description: "Query a cloned/designed voice's training status, remaining quota and demo audio (Doubao get_voice).",
    parameters: Type.Object({
      speaker_id: Type.Optional(Type.String({ description: "音色 ID，或固定值 custom_speaker_id" })),
      custom_speaker_id: Type.Optional(Type.String({ description: "自定义名称（speaker_id=custom_speaker_id 时填）" })),
    }),
    async execute(_id, p) {
      const cfg = getCfg();
      if (!cfg.apiKey) throw new Error("缺少 API Key。");
      if (!p.speaker_id) throw new Error("需要 speaker_id");
      const r = await voiceQuery({
        apiKey: cfg.apiKey,
        baseUrl: cfg.baseUrl,
        speakerId: p.speaker_id,
        customSpeakerId: p.custom_speaker_id,
      });
      return text(
        `音色状态：speaker_id=${r.speaker_id ?? p.speaker_id}，状态=${formatStatus(r.status)}，剩余次数=${r.available_training_times ?? "?"}\n试听：${r.demo_audio ?? "(无)"}`,
      );
    },
  });

  return tools;
}
