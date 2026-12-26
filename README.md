# Doubao SEED TTS 3.0 (OpenClaw 插件)

把火山引擎**豆包语音合成 3.0**（Doubao-Seed-TTS-3.0）接进 OpenClaw：
- 作为原生 **speech provider**，`tts` 工具 / 语音回复 / 语音通话都能用
- 额外提供 **音色列表 / 音色合成 / 音色设计 / 音色克隆 / 音色状态** 五个工具

兼容音色：3.0 全量 67 个官方音色（团子、知性女声、温柔淑雅……），以及你账号下复刻/设计的 `S_` 音色。

---

## 一、拿 API Key（关键，别拿错）

这是最容易踩的坑：火山有**两种 Key**，用错会 401 / 403。

| Key | 长什么样 | 用途 |
|---|---|---|
| 方舟 ModelArk Key | `ark-...` | 调大模型（豆包对话），**不能**用于语音合成 |
| 豆包语音 API Key | UUID 形式，如 `6c9fa8ca-....` | **TTS 用这个** |

获取：火山引擎控制台 → **豆包语音** → **API 管理** →
`https://console.volcengine.com/speech/new/setting/apikeys`

> 拿到 Key 后，还要在控制台**开通**「语音合成 3.0」服务（点「开通服务」，不是「开始体验」）。没开通会报 `requested resource not granted`。

---

## 二、安装

```bash
openclaw plugins install path:/root/.openclaw/workspace/projects/doubao-tts
```

或先放进 `~/.openclaw/extensions/doubao-tts/`，再用配置 `plugins.load.paths` 加载。

安装后：

```bash
openclaw plugins list | grep doubao
```

---

## 三、填 Key

**方式 A：配置里填（推荐）**

```json5
{
  "tts": {
    "provider": "doubao-tts",
    "providers": {
      "doubao-tts": {
        "apiKey": "6c9fa8ca-....",
        "voice": "multi_female_tuanzi_v3_uranus_bigtts",
        "modelId": "doubao-seed-tts-3.0"
      }
    }
  }
}
```

**方式 B：环境变量**

```bash
export DOUBAO_TTS_API_KEY="6c9fa8ca-...."
# 或复用 VOLCENGINE_TTS_API_KEY
```

---

## 四、怎么用

### 原生 TTS
配好 `tts.provider: "doubao-tts"` 后，直接让 agent “用语音说……”即可；`tts` 工具也会走这个 provider。

### 工具

| 工具 | 作用 | 关键参数 |
|---|---|---|
| `doubao_tts_voices` | 列音色 | `scene` / `language` / `query` |
| `doubao_tts_speak` | 合成到文件 | `text`、`voice_id`、`speed`、`instructions`、`format` |
| `doubao_tts_design` | 文字/图片设计音色 | `speaker_id(S_)`、`text`、`text_prompt` / `image_url` |
| `doubao_tts_clone` | 克隆声音 | `audio_path`（10-60s 本地录音）、`speaker_id` |
| `doubao_tts_voice_status` | 查音色状态 | `speaker_id` |

**情感控制**：`instructions` 传表达指令，例如 `["温柔自然"]`、`["语速稍慢","低沉"]`；文本里也可内嵌 `[happy]`、`[laughs]` 等标签。

---

## 五、计费参考

- 语音合成 3.0：**1.5 元/万字符**（资源包 20 万字 29.4 元 ≈ 1.47 元/万字符）
- 新账号免费额度：2 万字符（半年有效）
- 声音复刻 2.0：约 2.8–3 元/万字符

---

## 六、常见错误

| 报错 | 原因 | 处理 |
|---|---|---|
| `401 Invalid X-Api-Key` | 拿的是方舟 `ark-` key | 换成豆包语音的 API Key |
| `45000030 requested resource not granted` | 没开通「语音合成 3.0」 | 控制台点「开通服务」 |
| `resource ID is mismatched...` | 用了 get_voice 旧接口 / 资源不匹配 | 本插件合成走 3.0 流式接口，不受影响 |
| 无音频返回 | 音色不是 3.0 音色 | 用 `doubao_tts_voices` 里的 3.0 音色 |

---

## 说明

- 合成接口：`POST /api/v3/text-to-speech/{voice_id}/streaming`（JSONL 流式，本插件自动拼接音频）
- 只支持 **3.0 音色**；1.0 / 2.0 音色不能用于 3.0 接口
