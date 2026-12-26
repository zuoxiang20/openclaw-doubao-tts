import { definePluginEntry } from "openclaw/plugin-sdk/plugin-entry";
import { buildSpeechProvider } from "./speech.js";
import { buildTools } from "./tools.js";

export default definePluginEntry({
  id: "doubao-tts",
  name: "Doubao SEED TTS 3.0",
  description: "Volcengine (Doubao) SEED TTS 3.0 speech provider with voice list, voice design and voice cloning tools.",
  register(api) {
    api.registerSpeechProvider(buildSpeechProvider());
    for (const tool of buildTools(api)) {
      api.registerTool(tool);
    }
  },
});
