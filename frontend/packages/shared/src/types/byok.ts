export type ByokMode = "multimodal_single" | "asr_plus_llm";
export type ByokMultimodalProvider = "gemini" | "openai_compatible";

export interface ByokAiConfig {
  mode: ByokMode;
  multimodalProvider: ByokMultimodalProvider;
  /** 单步原生音频模型（如 Gemini 2.5 Flash / Qwen-Omni） */
  mmBaseUrl: string;
  mmApiKey: string;
  mmModel: string;
  /** 两步模式第 1 步：ASR 语音识别（如 智谱 GLM-ASR-2512 / Whisper 兼容） */
  asrBaseUrl: string;
  asrApiKey: string;
  asrModel: string;
  /** 两步模式第 2 步：文本整理与三轨翻译（如 GLM-5.3-Flash / DeepSeek / OpenAI 兼容） */
  llmBaseUrl: string;
  llmApiKey: string;
  llmModel: string;
  /** 可选 HTTP/SOCKS 代理，留空直连 */
  proxyUrl: string;
  /** 可自定义微调的 HACHI 歌回歌词 Skill Prompt */
  skillPrompt: string;
}

export const DEFAULT_HACHI_LIVE_SKILL_PROMPT = `你是专精虚拟歌手 HACHI 深夜歌回（歌枠）的日文歌词听写、中文翻译与罗马音标注专家。

【核心任务】
请认真聆听音频（或在两步模式中结合 ASR 听写草稿），并参考用户提供的原唱参考歌词（如有），严格按照音频中实际发生的**时间先后顺序**，整理出完整的三轨纯文本脚本。

【严格规则】
1. **绝不要输出任何时间戳**（时间轴将由人工敲空格精确打点）。
2. **完整保留歌回真实氛围**：
   - 按实际唱出的歌词逐句分行（遇到忘词、改词、重复唱或跳段时，以 HACHI 实际唱出的内容为准）；
   - 唱歌过程中出现笑场、噗嗤笑出声时，在发生位置插入独立行（例如 \`[笑场]\` 或 \`（笑）\`）；
   - 唱歌中途或间隙 HACHI 说话、吐槽、互动（如「ごめん！もう一回」「あはは、間違えた」等），同样按发生顺序单独成行保留。
3. **三轨排版与网易云官方歌词规范 100% 一致**：
   - 每一行必须同时包含三个字段：
     - \`text\`：日语原文（唱词、\`[笑场]\` 标注或口播日文原文）；
     - \`translation\`：自然信达的中文译文（笑场行写「[笑场]」或对应中文语气，口播行翻译出自然中文）；
     - \`romaji\`：标准平文式（Hepburn）罗马音标注（单词间以空格分隔，笑场行可写 \`[warai]\` 或留空）。
   - 三轨逐行严格一一对应，顺序完全一致，不要合并多句，也不要把译文或罗马音混入 \`text\`。
4. **仅输出纯 JSON 数组**（不要额外解释文字），格式如下：
[
  {
    "text": "夜空に溶ける声",
    "translation": "融化在夜空中的声音",
    "romaji": "Yozora ni tokeru koe"
  },
  {
    "text": "[笑场] あはは、ごめん間違えちゃった！",
    "translation": "[笑场] 啊哈哈，抱歉唱错啦！",
    "romaji": "[warai] Ahaha, gomen machigaechatta!"
  }
]`;

export const DEFAULT_BYOK_AI_CONFIG: ByokAiConfig = {
  mode: "multimodal_single",
  multimodalProvider: "gemini",
  mmBaseUrl: "https://generativelanguage.googleapis.com/v1beta",
  mmApiKey: "",
  mmModel: "gemini-2.5-flash",
  asrBaseUrl: "https://open.bigmodel.cn/api/paas/v4/audio/transcriptions",
  asrApiKey: "",
  asrModel: "glm-asr-2512",
  llmBaseUrl: "https://open.bigmodel.cn/api/paas/v4/chat/completions",
  llmApiKey: "",
  llmModel: "glm-4.5-flash",
  proxyUrl: "",
  skillPrompt: DEFAULT_HACHI_LIVE_SKILL_PROMPT,
};

export interface ByokGenerateRequest {
  config: ByokAiConfig;
  trackTitle: string;
  originalArtist?: string | null;
  referenceLyrics?: string;
  /** 本地音频绝对路径（用户端本地曲库） */
  audioFilePath?: string;
  /** 云端音频签名流 URL（管理员端云端曲目） */
  audioUrl?: string;
}

export interface ByokGenerateResult {
  raw_text: string;
  asr_transcript?: string | null;
}

export type ByokStageStatus = "pending" | "active" | "done" | "error" | "skipped";

export interface ByokStageProgress {
  status: ByokStageStatus;
  percent: number;
  detail: string;
}

export interface ByokProgressSnapshot {
  active: boolean;
  mode: string;
  transcode: ByokStageProgress;
  asr: ByokStageProgress;
  llm: ByokStageProgress;
  asr_preview: string;
  error: string | null;
}

export function loadByokConfig(storageKey: string): ByokAiConfig {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return { ...DEFAULT_BYOK_AI_CONFIG };
    const parsed = JSON.parse(raw) as Partial<ByokAiConfig>;
    return {
      ...DEFAULT_BYOK_AI_CONFIG,
      ...parsed,
      skillPrompt: parsed.skillPrompt?.trim() ? parsed.skillPrompt : DEFAULT_HACHI_LIVE_SKILL_PROMPT,
    };
  } catch {
    return { ...DEFAULT_BYOK_AI_CONFIG };
  }
}

export function saveByokConfig(storageKey: string, cfg: ByokAiConfig): void {
  localStorage.setItem(storageKey, JSON.stringify(cfg));
}
