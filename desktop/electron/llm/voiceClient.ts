import type { AppSettings, VoiceProvider } from "../../shared/types/settings";
import { isCloudConnected, normalizedGatewayUrl } from "../../shared/domain/engineModeSwitcher";
import { HttpPool, TIMEOUT_AUDIO_MS } from "./httpPool";

export class VoiceService {
  constructor(private readonly http: HttpPool) {}

  async transcribe(
    wavBase64: string,
    settings: AppSettings,
  ): Promise<{ ok: boolean; text?: string; error?: string }> {
    const audioBuf = Buffer.from(wavBase64, "base64");
    const activeProvider: VoiceProvider | undefined =
      settings.voice.recognitionProviders.find((p) => p.id === settings.voice.activeProviderId) ??
      settings.voice.recognitionProviders[0];

    // 1. Cloud God Mode /v1/audio/transcriptions if connected and no BYOK voice provider
    if (!activeProvider && isCloudConnected(settings.cloud)) {
      const form = new FormData();
      form.append("file", new Blob([audioBuf], { type: "audio/wav" }), "dictation.wav");
      form.append("model", "whisper-1");
      if (settings.voice.language) form.append("language", settings.voice.language);
      try {
        const res = await this.http.fetchWithTimeout(`${normalizedGatewayUrl(settings.cloud)}/v1/audio/transcriptions`, {
          method: "POST",
          headers: { Authorization: `Bearer ${settings.cloud.accessToken}` },
          body: form,
          timeoutMs: TIMEOUT_AUDIO_MS,
        });
        if (!res.ok) return { ok: false, error: `Gateway transcription HTTP ${res.status}` };
        const data = (await res.json()) as { text?: string };
        return { ok: true, text: data.text ?? "" };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    }

    // 2. Configured BYOK Voice provider (OpenAI / Gemini / ElevenLabs)
    if (activeProvider) {
      try {
        const base = activeProvider.baseUrl.trim().replace(/\/+$/, "");
        if (activeProvider.format === "GEMINI") {
          const url = `${base}/models/${encodeURIComponent(activeProvider.transcriptionModel || "gemini-2.5-flash")}:generateContent`;
          const res = await this.http.fetchWithTimeout(url, {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-goog-api-key": activeProvider.apiKey },
            body: JSON.stringify({
              contents: [
                {
                  role: "user",
                  parts: [
                    { text: "Transcribe this audio accurately. Output ONLY the transcript." },
                    { inlineData: { mimeType: "audio/wav", data: wavBase64 } },
                  ],
                },
              ],
            }),
            timeoutMs: TIMEOUT_AUDIO_MS,
          });
          if (!res.ok) return { ok: false, error: `Gemini STT HTTP ${res.status}` };
          const data = (await res.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
          return { ok: true, text: data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "" };
        }

        const form = new FormData();
        form.append("file", new Blob([audioBuf], { type: "audio/wav" }), "dictation.wav");
        form.append("model", activeProvider.transcriptionModel || "whisper-1");
        if (settings.voice.language) form.append("language", settings.voice.language);

        const endpoint =
          activeProvider.format === "ELEVENLABS" ? `${base}/speech-to-text` : `${base}/audio/transcriptions`;
        const headers: Record<string, string> =
          activeProvider.format === "ELEVENLABS"
            ? { "xi-api-key": activeProvider.apiKey }
            : { Authorization: `Bearer ${activeProvider.apiKey}` };

        const res = await this.http.fetchWithTimeout(endpoint, {
          method: "POST",
          headers,
          body: form,
          timeoutMs: TIMEOUT_AUDIO_MS,
        });
        if (!res.ok) return { ok: false, error: `STT HTTP ${res.status}` };
        const data = (await res.json()) as { text?: string };
        return { ok: true, text: data.text ?? "" };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    }

    return {
      ok: false,
      error: "No voice transcription provider configured. Add an OpenAI/Gemini/ElevenLabs voice provider or connect God Mode in Settings → Voice.",
    };
  }

  async speak(
    text: string,
    settings: AppSettings,
    agentId?: string,
  ): Promise<{ ok: boolean; audioBase64?: string; mimeType?: string; useSystemTts?: boolean; error?: string }> {
    const agent = settings.agents.agents.find((a) => a.id === agentId);
    const provider =
      settings.voice.speechProviders.find((p) => p.id === agent?.voice.providerId) ??
      (settings.voice.speechOutput === "PROVIDER"
        ? settings.voice.speechProviders.find((p) => p.id === settings.voice.speechProviderId) ?? settings.voice.speechProviders[0]
        : undefined);

    if (!provider && settings.voice.speechOutput === "SYSTEM") {
      return { ok: true, useSystemTts: true };
    }

    try {
      if (provider) {
        const base = provider.baseUrl.trim().replace(/\/+$/, "");
        const voiceId = agent?.voice.voiceId || provider.speechVoice || "alloy";
        if (provider.format === "ELEVENLABS") {
          const res = await this.http.fetchWithTimeout(`${base}/text-to-speech/${encodeURIComponent(voiceId)}`, {
            method: "POST",
            headers: { "Content-Type": "application/json", "xi-api-key": provider.apiKey },
            body: JSON.stringify({ text, model_id: provider.speechModel || "eleven_multilingual_v2" }),
            timeoutMs: TIMEOUT_AUDIO_MS,
          });
          if (!res.ok) return { ok: false, error: `ElevenLabs TTS HTTP ${res.status}` };
          const buf = Buffer.from(await res.arrayBuffer());
          return { ok: true, audioBase64: buf.toString("base64"), mimeType: "audio/mpeg" };
        }
        const res = await this.http.fetchWithTimeout(`${base}/audio/speech`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${provider.apiKey}` },
          body: JSON.stringify({ model: provider.speechModel || "gpt-4o-mini-tts", voice: voiceId, input: text }),
          timeoutMs: TIMEOUT_AUDIO_MS,
        });
        if (!res.ok) return { ok: false, error: `TTS HTTP ${res.status}` };
        const buf = Buffer.from(await res.arrayBuffer());
        return { ok: true, audioBase64: buf.toString("base64"), mimeType: "audio/mpeg" };
      }

      if (isCloudConnected(settings.cloud)) {
        const res = await this.http.fetchWithTimeout(`${normalizedGatewayUrl(settings.cloud)}/v1/audio/speech`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${settings.cloud.accessToken}` },
          body: JSON.stringify({ model: "gpt-4o-mini-tts", voice: "alloy", input: text }),
          timeoutMs: TIMEOUT_AUDIO_MS,
        });
        if (!res.ok) return { ok: true, useSystemTts: true };
        const buf = Buffer.from(await res.arrayBuffer());
        return { ok: true, audioBase64: buf.toString("base64"), mimeType: "audio/mpeg" };
      }

      return { ok: true, useSystemTts: true };
    } catch {
      return { ok: true, useSystemTts: true };
    }
  }
}
