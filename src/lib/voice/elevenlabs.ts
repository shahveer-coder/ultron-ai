import { getElevenLabsConfig, MissingEnvError } from "@/lib/env";

export class ElevenLabsUpstreamError extends Error {
  readonly statusCode: number;

  constructor(
    message = "Upstream ElevenLabs TTS service failed to synthesize audio.",
    statusCode = 502
  ) {
    super(message);
    this.name = "ElevenLabsUpstreamError";
    this.statusCode = statusCode;
  }
}

export type FetchLike = typeof fetch;

export async function synthesizeSpeech(
  text: string,
  fetchFn: FetchLike = fetch
): Promise<{ audioBuffer: ArrayBuffer; contentType: string }> {
  const { apiKey, voiceId, modelId } = getElevenLabsConfig();

  const endpoint = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(
    voiceId
  )}`;

  let response: Response;
  try {
    response = await fetchFn(endpoint, {
      method: "POST",
      headers: {
        "xi-api-key": apiKey,
        "Content-Type": "application/json",
        Accept: "audio/mpeg",
      },
      body: JSON.stringify({
        text,
        model_id: modelId,
        voice_settings: {
          stability: 0.4,
          similarity_boost: 0.8,
          style: 0.2,
          use_speaker_boost: true,
        },
      }),
    });
  } catch {
    throw new ElevenLabsUpstreamError(
      "Unable to reach ElevenLabs TTS service."
    );
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new ElevenLabsUpstreamError(
        "ElevenLabs authentication failed. Check ELEVENLABS_KEY on the server.",
        502
      );
    }
    if (response.status === 429) {
      throw new ElevenLabsUpstreamError(
        "ElevenLabs rate limit or quota exceeded.",
        429
      );
    }
    if (response.status === 402) {
      throw new ElevenLabsUpstreamError(
        "ElevenLabs requires a paid plan for this VOICE_ID. Free plans can only use stock or cloned voices, so set VOICE_ID to a stock voice (e.g. TX3LPaxmHKxFdv7VOQHJ) or upgrade the account.",
        402
      );
    }
    throw new ElevenLabsUpstreamError(
      `ElevenLabs TTS returned status ${response.status}.`,
      502
    );
  }

  try {
    const audioBuffer = await response.arrayBuffer();
    if (audioBuffer.byteLength === 0) {
      throw new ElevenLabsUpstreamError("ElevenLabs returned empty audio.");
    }
    const contentType = response.headers.get("content-type") || "audio/mpeg";
    return { audioBuffer, contentType };
  } catch (error) {
    if (
      error instanceof MissingEnvError ||
      error instanceof ElevenLabsUpstreamError
    ) {
      throw error;
    }
    throw new ElevenLabsUpstreamError();
  }
}
