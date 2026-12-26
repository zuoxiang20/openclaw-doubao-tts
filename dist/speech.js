// Speech provider implementation for OpenClaw's tts pipeline.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { resolveConfig, synthesizeAudio, DEFAULT_VOICE } from "./client.js";

const here = dirname(fileURLToPath(import.meta.url));

let VOICES = [];
try {
  VOICES = JSON.parse(readFileSync(join(here, "voices.json"), "utf-8"));
} catch {
  VOICES = [];
}

const VOICE_IDS = VOICES.map((v) => v.voice_id);

export function voiceCatalog() {
  return VOICES;
}

export function buildSpeechProvider() {
  return {
    id: "doubao-tts",
    label: "Doubao SEED TTS 3.0",
    autoSelectOrder: 95,
    aliases: ["doubao3"],
    voices: VOICE_IDS,

    resolveConfig: ({ rawConfig }) => resolveConfig(rawConfig),

    isConfigured: ({ providerConfig }) => Boolean(resolveConfig(providerConfig).apiKey),
    isConfiguredAsync: async ({ providerConfig }) => Boolean(resolveConfig(providerConfig).apiKey),

    listVoices: async () =>
      VOICES.map((v) => ({
        id: v.voice_id,
        name: v.name,
        locale: v.language,
        gender: /female|女|姐姐|少女|女孩/.test(v.voice_id + v.name) ? "female" : "male",
        description: `${v.scene} · ${v.capabilities}`,
      })),

    synthesize: async (req) => {
      const cfg = resolveConfig(req.providerConfig);
      if (!cfg.apiKey) {
        throw new Error(
          "Doubao TTS API key missing. Set tts.providers.doubao-tts.apiKey, or DOUBAO_TTS_API_KEY / VOLCENGINE_TTS_API_KEY.",
        );
      }
      const overrides = req.providerOverrides ?? {};
      const isVoiceNote = req.target === "voice-note";
      const format = isVoiceNote ? "ogg_opus" : "mp3";
      const voiceId = overrides.voice || cfg.voice || DEFAULT_VOICE;
      const speed = typeof overrides.speedRatio === "number" ? overrides.speedRatio : overrides.speed;

      const audioBuffer = await synthesizeAudio({
        apiKey: cfg.apiKey,
        baseUrl: cfg.baseUrl,
        voiceId,
        text: req.text,
        modelId: cfg.modelId,
        format,
        sampleRate: isVoiceNote ? 48000 : 24000,
        speed,
        instructions: Array.isArray(overrides.instructions) ? overrides.instructions : undefined,
        timeoutMs: req.timeoutMs ?? 120000,
        signal: req.signal,
      });

      return {
        audioBuffer,
        outputFormat: format,
        fileExtension: `.${format === "ogg_opus" ? "ogg" : format}`,
        voiceCompatible: isVoiceNote,
      };
    },
  };
}
