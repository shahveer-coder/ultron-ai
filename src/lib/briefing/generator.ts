import { listCalendarAgenda } from "@/lib/calendar/agenda";
import { getMemoryRepository } from "@/lib/memory/repository";
import type { MemoryRepository } from "@/lib/memory/types";
import {
  fetchStockQuote,
  fetchWeather,
  fetchWorldNews,
  STOCK_DISCLAIMER,
  type FetchLike,
  type StockQuoteResult,
  type WeatherResult,
  type WorldHeadline,
} from "@/lib/world/connectors";

export interface BriefingCalendarEvent {
  id: string;
  title: string;
  start: string;
  end: string;
  kind?: "event" | "holiday";
}

export interface DailyBriefingOptions {
  city?: string;
  tickers?: string[];
  newsTopic?: string;
  fetchFn?: FetchLike;
  repoFactory?: () => Promise<MemoryRepository>;
  calendarLoader?: (
    userId: string
  ) => Promise<{ connected: boolean; events: BriefingCalendarEvent[] }>;
}

export interface DailyBriefingResult {
  generatedAt: string;
  city: string;
  weather: WeatherResult | null;
  weatherError?: string;
  calendar: {
    connected: boolean;
    events: BriefingCalendarEvent[];
    note?: string;
  };
  memories: Array<{ id: string; category: string; content: string }>;
  headlines: WorldHeadline[];
  stocks: StockQuoteResult[];
  stockDisclaimer: string;
  spokenSummary: string;
}

async function defaultCalendarLoader(
  userId: string,
  fetchFn: FetchLike
): Promise<{ connected: boolean; events: BriefingCalendarEvent[] }> {
  const now = new Date();
  const endOfDay = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  try {
    const agenda = await listCalendarAgenda(
      userId,
      {
        timeMin: now.toISOString(),
        timeMax: endOfDay.toISOString(),
        maxResults: 8,
      },
      fetchFn
    );
    return { connected: true, events: agenda.events };
  } catch {
    return { connected: false, events: [] };
  }
}

export async function generateDailyBriefing(
  userId: string,
  options: DailyBriefingOptions = {}
): Promise<DailyBriefingResult> {
  const city = options.city?.trim() || "Karachi";
  const tickers = (
    options.tickers && options.tickers.length > 0
      ? options.tickers
      : ["AAPL", "NVDA", "MSFT"]
  ).slice(0, 5);
  const fetchFn = options.fetchFn ?? fetch;

  const memoryPromise = (async () => {
    const repo = await (options.repoFactory ?? getMemoryRepository)();
    return repo.retrieveRelevant(userId, "daily briefing schedule preferences", 5);
  })();

  const weatherPromise = fetchWeather(city, fetchFn);
  const newsPromise = fetchWorldNews(options.newsTopic, 5, fetchFn);
  const calendarPromise = options.calendarLoader
    ? options.calendarLoader(userId)
    : defaultCalendarLoader(userId, fetchFn);
  const stocksPromise = Promise.allSettled(
    tickers.map((symbol) => fetchStockQuote(symbol, fetchFn))
  );

  const [memRes, weatherRes, newsRes, calRes, stocksRes] =
    await Promise.allSettled([
      memoryPromise,
      weatherPromise,
      newsPromise,
      calendarPromise,
      stocksPromise,
    ]);

  const memories =
    memRes.status === "fulfilled"
      ? memRes.value.map((m) => ({
          id: m.id,
          category: m.category,
          content: m.content,
        }))
      : [];

  const weather = weatherRes.status === "fulfilled" ? weatherRes.value : null;
  const weatherError =
    weatherRes.status === "rejected"
      ? weatherRes.reason instanceof Error
        ? weatherRes.reason.message
        : "Weather unavailable."
      : undefined;

  const headlines = newsRes.status === "fulfilled" ? newsRes.value : [];
  const calendar =
    calRes.status === "fulfilled"
      ? calRes.value
      : {
          connected: false,
          events: [],
          note: "Calendar data is unavailable.",
        };

  const stocks: StockQuoteResult[] =
    stocksRes.status === "fulfilled"
      ? stocksRes.value
          .filter(
            (r): r is PromiseFulfilledResult<StockQuoteResult> =>
              r.status === "fulfilled"
          )
          .map((r) => r.value)
      : [];

  const parts: string[] = ["Daily briefing ready, Operator."];
  if (weather) {
    parts.push(
      `In ${weather.location}, it is currently ${weather.temperatureC} degrees Celsius with ${weather.condition.toLowerCase()}.`
    );
  }
  if (calendar.connected) {
    parts.push(
      calendar.events.length > 0
        ? `You have ${calendar.events.length} calendar events in the next 24 hours, starting with ${calendar.events[0].title}.`
        : "Your calendar is clear for the next 24 hours."
    );
  } else {
    parts.push("Calendar data is currently unavailable.");
  }
  if (stocks.length > 0) {
    const top = stocks[0];
    parts.push(
      `For informational market tracking, ${top.symbol} is at ${top.price} ${top.currency}.`
    );
  }
  if (headlines.length > 0) {
    parts.push(`Top headline: ${headlines[0].title}.`);
  }

  return {
    generatedAt: new Date().toISOString(),
    city,
    weather,
    weatherError,
    calendar,
    memories,
    headlines,
    stocks,
    stockDisclaimer: STOCK_DISCLAIMER,
    spokenSummary: parts.join(" "),
  };
}
