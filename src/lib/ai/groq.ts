import type { Content, FunctionCall, FunctionDeclaration, Tool } from "@google/genai";
import type {
  GeminiClientLike,
  GeminiGenerateResponse,
} from "@/lib/ai/gemini";

const GROQ_CHAT_ENDPOINT = "https://api.groq.com/openai/v1/chat/completions";

interface GroqToolCall {
  id?: string;
  type?: string;
  function?: { name?: string; arguments?: string };
}

interface GroqMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: Array<{
    id: string;
    type: "function";
    function: { name: string; arguments: string };
  }>;
  tool_call_id?: string;
}

interface GroqChatResponse {
  choices?: Array<{
    message?: {
      content?: string | null;
      tool_calls?: GroqToolCall[];
    };
  }>;
}

function toJsonType(type: unknown): string | undefined {
  return typeof type === "string" ? type.toLowerCase() : undefined;
}

function convertSchema(schema: unknown): Record<string, unknown> | undefined {
  if (!schema || typeof schema !== "object") return undefined;
  const source = schema as Record<string, unknown>;
  const out: Record<string, unknown> = {};

  if (typeof source.description === "string") {
    out.description = source.description;
  }

  const type = toJsonType(source.type);
  if (type) out.type = type;

  if (source.properties && typeof source.properties === "object") {
    const props: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(
      source.properties as Record<string, unknown>
    )) {
      props[key] = convertSchema(value) ?? {};
    }
    out.properties = props;
    if (!type) out.type = "object";
  }

  if (Array.isArray(source.required)) {
    out.required = source.required.filter(
      (item): item is string => typeof item === "string"
    );
  }

  if (source.items) {
    out.items = convertSchema(source.items) ?? {};
  }

  if (Array.isArray(source.enum)) {
    out.enum = source.enum;
  }

  return out;
}

function convertTools(tools: Tool[] | undefined) {
  const converted: Array<{
    type: "function";
    function: {
      name: string;
      description?: string;
      parameters: Record<string, unknown>;
    };
  }> = [];

  for (const tool of tools ?? []) {
    const declarations: FunctionDeclaration[] =
      tool.functionDeclarations ?? [];
    for (const declaration of declarations) {
      converted.push({
        type: "function",
        function: {
          name: declaration.name ?? "unknown",
          description: declaration.description,
          parameters: convertSchema(declaration.parameters) ?? {
            type: "object",
            properties: {},
          },
        },
      });
    }
  }

  return converted;
}

function parseArguments(raw: string | undefined): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object"
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export function mapContentsToGroqMessages(
  contents: Content[],
  systemInstruction?: string
): GroqMessage[] {
  const messages: GroqMessage[] = [];
  if (systemInstruction?.trim()) {
    messages.push({ role: "system", content: systemInstruction });
  }

  for (const content of contents) {
    const parts = content.parts ?? [];
    const text = parts
      .map((part) => ("text" in part && typeof part.text === "string" ? part.text : null))
      .filter((value): value is string => Boolean(value))
      .join("\n");

    const functionCalls = parts
      .map((part) => ("functionCall" in part ? part.functionCall : null))
      .filter((call): call is FunctionCall => Boolean(call));

    const functionResponses = parts
      .map((part) => ("functionResponse" in part ? part.functionResponse : null))
      .filter((response): response is NonNullable<typeof response> => Boolean(response));

    if (functionResponses.length > 0) {
      for (const response of functionResponses) {
        messages.push({
          role: "tool",
          tool_call_id: response.id ?? "",
          content: JSON.stringify(response.response ?? {}),
        });
      }
      continue;
    }

    if (content.role === "model") {
      if (functionCalls.length > 0) {
        messages.push({
          role: "assistant",
          content: text || null,
          tool_calls: functionCalls.map((call, index) => ({
            id: call.id ?? `call_${index}`,
            type: "function",
            function: {
              name: call.name ?? "unknown",
              arguments: JSON.stringify(call.args ?? {}),
            },
          })),
        });
      } else {
        messages.push({ role: "assistant", content: text });
      }
      continue;
    }

    messages.push({ role: "user", content: text });
  }

  return messages;
}

export function createGroqClient(apiKey: string): GeminiClientLike {
  return {
    models: {
      async generateContent(params): Promise<GeminiGenerateResponse> {
        const {
          model,
          contents,
          config,
        } = params as unknown as {
          model: string;
          contents: Content[];
          config?: {
            systemInstruction?: string;
            temperature?: number;
            maxOutputTokens?: number;
            tools?: Tool[];
          };
        };

        const tools = convertTools(config?.tools);
        const body: Record<string, unknown> = {
          model,
          messages: mapContentsToGroqMessages(
            contents,
            config?.systemInstruction
          ),
          temperature: config?.temperature ?? 0.7,
          max_tokens: config?.maxOutputTokens ?? 1500,
        };
        if (tools.length > 0) {
          body.tools = tools;
          body.tool_choice = "auto";
        }

        let response: Response;
        try {
          response = await fetch(GROQ_CHAT_ENDPOINT, {
            method: "POST",
            headers: {
              Authorization: `Bearer ${apiKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(45_000),
            cache: "no-store",
          });
        } catch {
          const error = new Error("Unable to reach Groq API.") as Error & {
            status?: number;
          };
          error.status = 503;
          throw error;
        }

        if (!response.ok) {
          const detail = await response.text().catch(() => "");
          const error = new Error(
            `Groq request failed with status ${response.status}.`
          ) as Error & { status?: number; detail?: string };
          error.status = response.status;
          error.detail = detail.slice(0, 300);
          throw error;
        }

        const data = (await response.json()) as GroqChatResponse;
        const message = data.choices?.[0]?.message;
        const text =
          typeof message?.content === "string" && message.content.trim()
            ? message.content
            : null;
        const functionCalls: FunctionCall[] = (message?.tool_calls ?? []).map(
          (call, index) => ({
            id: call.id ?? `call_${index}`,
            name: call.function?.name ?? "unknown",
            args: parseArguments(call.function?.arguments),
          })
        );

        return {
          text,
          functionCalls: functionCalls.length > 0 ? functionCalls : undefined,
        };
      },
    },
  };
}
