export interface BrowserSpeechRecognitionEvent {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0: {
      transcript: string;
      confidence: number;
    };
  }>;
}

export interface BrowserSpeechRecognitionErrorEvent {
  error: string;
  message?: string;
}

export interface BrowserSpeechRecognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: BrowserSpeechRecognitionErrorEvent) => void) | null;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

export type BrowserSpeechRecognitionConstructor = new () => BrowserSpeechRecognition;

export function getSpeechRecognitionConstructor(): BrowserSpeechRecognitionConstructor | null {
  if (typeof window === "undefined") return null;

  const win = window as unknown as {
    SpeechRecognition?: BrowserSpeechRecognitionConstructor;
    webkitSpeechRecognition?: BrowserSpeechRecognitionConstructor;
  };

  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export function isSpeechRecognitionSupported(): boolean {
  return getSpeechRecognitionConstructor() !== null;
}

export interface WakePhraseMatch {
  matched: boolean;
  command: string;
}

const WAKE_PHRASE_REGEX = /\b(?:hey|ok(?:ay)?)\s+ultron\b[\s,.:;!?-]*(.*)$/i;

/**
 * Checks whether a transcript contains the "Hey Ultron" wake phrase
 * and returns any command spoken immediately after it.
 */
export function extractWakePhraseCommand(transcript: string): WakePhraseMatch {
  const normalized = transcript.trim();
  if (!normalized) {
    return { matched: false, command: "" };
  }

  const match = WAKE_PHRASE_REGEX.exec(normalized);
  if (!match) {
    return { matched: false, command: "" };
  }

  return {
    matched: true,
    command: (match[1] ?? "").trim(),
  };
}
