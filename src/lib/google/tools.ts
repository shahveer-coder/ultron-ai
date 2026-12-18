import { Type, type FunctionDeclaration } from "@google/genai";
import { z } from "zod";
import { listCalendarAgenda } from "@/lib/calendar/agenda";
import { createLocalEvent } from "@/lib/calendar/store";
import {
  searchYouTubePublic,
  YouTubeSearchError,
} from "@/lib/youtube/publicSearch";

export const GOOGLE_TOOL_NAMES = [
  "youtube_search",
  "calendar_list_events",
  "calendar_create_event",
] as const;

export type GoogleToolName = (typeof GOOGLE_TOOL_NAMES)[number];

export function isGoogleToolName(name: string): name is GoogleToolName {
  return (GOOGLE_TOOL_NAMES as readonly string[]).includes(name);
}

export const GOOGLE_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: "youtube_search",
    description:
      "Search YouTube for videos matching a query using keyless public Piped/Invidious APIs. Returns titles, channels, publish dates and watch URLs.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: "Search terms, e.g. the channel, topic or video title.",
        },
        maxResults: {
          type: Type.INTEGER,
          description: "How many results to return (1-10, default 5).",
        },
      },
      required: ["query"],
    },
  },
  {
    name: "calendar_list_events",
    description:
      "List upcoming items from ULTRON's local calendar plus public holidays for the configured country. Defaults to the next 7 days.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        timeMin: {
          type: Type.STRING,
          description: "ISO 8601 start of the window (defaults to now).",
        },
        timeMax: {
          type: Type.STRING,
          description: "ISO 8601 end of the window (defaults to 7 days from now).",
        },
        maxResults: {
          type: Type.INTEGER,
          description: "How many items to return (1-50, default 10).",
        },
        query: {
          type: Type.STRING,
          description: "Optional free-text filter for event or holiday titles.",
        },
      },
    },
  },
  {
    name: "calendar_create_event",
    description:
      "Create an event in ULTRON's local calendar database. Use ISO 8601 date-times; the operator's default timezone is applied when timeZone is omitted.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        summary: {
          type: Type.STRING,
          description: "Event title.",
        },
        startTime: {
          type: Type.STRING,
          description: "ISO 8601 start date-time, e.g. 2026-12-06T18:00:00.",
        },
        endTime: {
          type: Type.STRING,
          description: "ISO 8601 end date-time, e.g. 2026-12-06T19:00:00.",
        },
        timeZone: {
          type: Type.STRING,
          description: "IANA timezone such as Asia/Kolkata. Optional.",
        },
        description: {
          type: Type.STRING,
          description: "Optional event notes.",
        },
        location: {
          type: Type.STRING,
          description: "Optional event location.",
        },
      },
      required: ["summary", "startTime", "endTime"],
    },
  },
];

const YouTubeSearchArgsSchema = z.object({
  query: z.string().trim().min(1).max(200),
  maxResults: z.number().int().min(1).max(10).optional(),
});

const CalendarListArgsSchema = z.object({
  timeMin: z.string().trim().min(1).optional(),
  timeMax: z.string().trim().min(1).optional(),
  maxResults: z.number().int().min(1).max(50).optional(),
  query: z.string().trim().max(200).optional(),
});

const CalendarCreateArgsSchema = z.object({
  summary: z.string().trim().min(1).max(200),
  startTime: z.string().trim().min(1),
  endTime: z.string().trim().min(1),
  timeZone: z.string().trim().max(64).optional(),
  description: z.string().trim().max(2000).optional(),
  location: z.string().trim().max(300).optional(),
});

export type GoogleToolResult = Record<string, unknown>;

export async function executeGoogleTool(
  name: GoogleToolName,
  rawArgs: unknown,
  userId: string
): Promise<GoogleToolResult> {
  try {
    if (name === "youtube_search") {
      const parsed = YouTubeSearchArgsSchema.safeParse(rawArgs ?? {});
      if (!parsed.success) {
        return { status: "error", error: "Invalid youtube_search arguments." };
      }
      try {
        const data = await searchYouTubePublic(
          parsed.data.query,
          parsed.data.maxResults
        );
        return {
          status: "ok",
          query: data.query,
          resultCount: data.results.length,
          source: data.results[0]?.source ?? "public-apis Video",
          results: data.results,
        };
      } catch (error) {
        if (error instanceof YouTubeSearchError) {
          return { status: "error", error: error.message };
        }
        throw error;
      }
    }

    if (name === "calendar_list_events") {
      const parsed = CalendarListArgsSchema.safeParse(rawArgs ?? {});
      if (!parsed.success) {
        return { status: "error", error: "Invalid calendar_list_events arguments." };
      }
      const data = await listCalendarAgenda(userId, parsed.data);
      return {
        status: "ok",
        timeMin: data.timeMin,
        timeMax: data.timeMax,
        holidayCountry: data.holidayCountry,
        eventCount: data.events.length,
        events: data.events,
        ...(data.note ? { note: data.note } : {}),
      };
    }

    const parsed = CalendarCreateArgsSchema.safeParse(rawArgs ?? {});
    if (!parsed.success) {
      return { status: "error", error: "Invalid calendar_create_event arguments." };
    }
    const start = new Date(parsed.data.startTime);
    const end = new Date(parsed.data.endTime);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      return {
        status: "error",
        error: "startTime and endTime must be valid ISO 8601 date-times.",
      };
    }
    if (end.getTime() <= start.getTime()) {
      return { status: "error", error: "endTime must be after startTime." };
    }

    const created = await createLocalEvent(userId, parsed.data);
    return {
      status: "ok",
      calendar: "ULTRON local calendar",
      event: {
        id: created.id,
        title: created.title,
        start: created.start,
        end: created.end,
        timeZone: created.timeZone,
        location: created.location,
        description: created.description,
      },
    };
  } catch {
    return {
      status: "error",
      error: "Calendar or YouTube request failed unexpectedly.",
    };
  }
}
