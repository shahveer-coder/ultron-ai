import { Type, type FunctionDeclaration } from "@google/genai";
import { z } from "zod";
import { generateDailyBriefing } from "@/lib/briefing/generator";
import type { MemoryRepository } from "@/lib/memory/types";
import {
  filterPublicApis,
  getPublicApisCatalog,
} from "@/lib/publicApis/catalog";
import {
  fetchCountryInfo,
  fetchCryptoPrice,
  fetchFxRate,
  fetchStockQuote,
  fetchWeather,
  fetchWikipediaSummary,
  fetchWorldNews,
  WorldDataError,
  type FetchLike,
} from "@/lib/world/connectors";

export const WORLD_TOOL_NAMES = [
  "search_public_apis",
  "get_weather",
  "get_stock_quote",
  "get_crypto_price",
  "get_fx_rate",
  "get_world_news",
  "get_country_info",
  "get_wikipedia_summary",
  "get_daily_briefing",
] as const;

export type WorldToolName = (typeof WORLD_TOOL_NAMES)[number];

export function isWorldToolName(name: string): name is WorldToolName {
  return (WORLD_TOOL_NAMES as readonly string[]).includes(name);
}

export const WORLD_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: "search_public_apis",
    description:
      "Search the github.com/public-apis/public-apis directory of public APIs by keyword, category, or auth-free filter.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: "Keyword to search API names, descriptions, or categories.",
        },
        category: {
          type: Type.STRING,
          description: "Optional category name, e.g. Weather, Finance, Science & Math.",
        },
        authFreeOnly: {
          type: Type.BOOLEAN,
          description: "If true, return only APIs that require no API key or OAuth.",
        },
        limit: {
          type: Type.INTEGER,
          description: "Maximum results (1-20, default 8).",
        },
      },
    },
  },
  {
    name: "get_weather",
    description: "Get live current weather and today's high/low for a city via Open-Meteo.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        city: {
          type: Type.STRING,
          description: "City name, e.g. Karachi, London, Tokyo.",
        },
      },
      required: ["city"],
    },
  },
  {
    name: "get_stock_quote",
    description:
      "Get informational-only stock quote data for a ticker symbol (e.g. AAPL, NVDA, MSFT, TSLA). Never give financial advice.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        symbol: {
          type: Type.STRING,
          description: "Stock ticker symbol, e.g. AAPL, NVDA, MSFT.",
        },
      },
      required: ["symbol"],
    },
  },
  {
    name: "get_crypto_price",
    description: "Get live informational cryptocurrency price via CoinGecko.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        coinId: {
          type: Type.STRING,
          description: "CoinGecko coin ID, e.g. bitcoin, ethereum, solana.",
        },
        vsCurrency: {
          type: Type.STRING,
          description: "3-letter fiat currency code, e.g. USD, EUR, PKR (default USD).",
        },
      },
      required: ["coinId"],
    },
  },
  {
    name: "get_fx_rate",
    description: "Convert currency or check foreign exchange rates via Frankfurter (ECB).",
    parameters: {
      type: Type.OBJECT,
      properties: {
        base: { type: Type.STRING, description: "3-letter base currency, e.g. USD." },
        target: { type: Type.STRING, description: "3-letter target currency, e.g. EUR." },
        amount: { type: Type.NUMBER, description: "Amount to convert (default 1)." },
      },
      required: ["base", "target"],
    },
  },
  {
    name: "get_world_news",
    description: "Fetch top current tech and world headlines via Hacker News public API.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        topic: {
          type: Type.STRING,
          description: "Optional topic filter, e.g. AI, space, cybersecurity.",
        },
        limit: {
          type: Type.INTEGER,
          description: "Number of headlines (1-10, default 5).",
        },
      },
    },
  },
  {
    name: "get_country_info",
    description: "Get factual country information (capital, population, currencies, languages) via REST Countries.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        country: { type: Type.STRING, description: "Country name, e.g. Pakistan, Japan." },
      },
      required: ["country"],
    },
  },
  {
    name: "get_wikipedia_summary",
    description: "Fetch a concise factual summary from Wikipedia REST API.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        topic: { type: Type.STRING, description: "Article or entity topic name." },
      },
      required: ["topic"],
    },
  },
  {
    name: "get_daily_briefing",
    description:
      "Generate ULTRON's daily briefing combining weather, today's calendar (if connected), recalled memories, informational stock snapshot, and top headlines.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        city: { type: Type.STRING, description: "City for weather (default Karachi)." },
        tickers: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: "Optional up to 5 stock tickers.",
        },
        newsTopic: { type: Type.STRING, description: "Optional news focus topic." },
      },
    },
  },
];

export interface WorldToolContext {
  userId: string;
  repoFactory?: () => Promise<MemoryRepository>;
  fetchFn?: FetchLike;
}

const SearchPublicApisArgs = z.object({
  query: z.string().trim().max(100).optional(),
  category: z.string().trim().max(80).optional(),
  authFreeOnly: z.boolean().optional(),
  limit: z.number().int().min(1).max(20).optional(),
});

const WeatherArgs = z.object({ city: z.string().trim().min(2).max(80) });
const StockArgs = z.object({ symbol: z.string().trim().min(1).max(12) });
const CryptoArgs = z.object({
  coinId: z.string().trim().min(2).max(40),
  vsCurrency: z.string().trim().length(3).optional(),
});
const FxArgs = z.object({
  base: z.string().trim().length(3),
  target: z.string().trim().length(3),
  amount: z.number().positive().optional(),
});
const NewsArgs = z.object({
  topic: z.string().trim().max(60).optional(),
  limit: z.number().int().min(1).max(10).optional(),
});
const CountryArgs = z.object({ country: z.string().trim().min(2).max(80) });
const WikiArgs = z.object({ topic: z.string().trim().min(2).max(120) });
const BriefingArgs = z.object({
  city: z.string().trim().min(2).max(80).optional(),
  tickers: z.array(z.string().trim().min(1).max(12)).max(5).optional(),
  newsTopic: z.string().trim().max(60).optional(),
});

export async function executeWorldTool(
  name: WorldToolName,
  rawArgs: unknown,
  context: WorldToolContext
): Promise<Record<string, unknown>> {
  const fetchFn = context.fetchFn ?? fetch;

  try {
    switch (name) {
      case "search_public_apis": {
        const parsed = SearchPublicApisArgs.safeParse(rawArgs ?? {});
        if (!parsed.success) {
          return { status: "error", error: "Invalid search_public_apis arguments." };
        }
        const catalog = await getPublicApisCatalog(fetchFn);
        const filtered = filterPublicApis(catalog.entries, {
          query: parsed.data.query,
          category: parsed.data.category,
          authFreeOnly: parsed.data.authFreeOnly,
          limit: parsed.data.limit ?? 8,
        });
        return {
          status: "ok",
          catalogSource: catalog.source,
          totalCatalogEntries: catalog.entries.length,
          totalMatched: filtered.totalMatched,
          results: filtered.results,
        };
      }
      case "get_weather": {
        const parsed = WeatherArgs.safeParse(rawArgs ?? {});
        if (!parsed.success) {
          return { status: "error", error: "City name is required." };
        }
        return {
          status: "ok",
          weather: await fetchWeather(parsed.data.city, fetchFn),
        };
      }
      case "get_stock_quote": {
        const parsed = StockArgs.safeParse(rawArgs ?? {});
        if (!parsed.success) {
          return { status: "error", error: "Valid stock symbol is required." };
        }
        return {
          status: "ok",
          quote: await fetchStockQuote(parsed.data.symbol, fetchFn),
        };
      }
      case "get_crypto_price": {
        const parsed = CryptoArgs.safeParse(rawArgs ?? {});
        if (!parsed.success) {
          return { status: "error", error: "Valid coinId is required." };
        }
        return {
          status: "ok",
          crypto: await fetchCryptoPrice(
            parsed.data.coinId,
            parsed.data.vsCurrency ?? "USD",
            fetchFn
          ),
        };
      }
      case "get_fx_rate": {
        const parsed = FxArgs.safeParse(rawArgs ?? {});
        if (!parsed.success) {
          return { status: "error", error: "Valid 3-letter base and target currencies required." };
        }
        return {
          status: "ok",
          fx: await fetchFxRate(
            parsed.data.base,
            parsed.data.target,
            parsed.data.amount ?? 1,
            fetchFn
          ),
        };
      }
      case "get_world_news": {
        const parsed = NewsArgs.safeParse(rawArgs ?? {});
        if (!parsed.success) {
          return { status: "error", error: "Invalid news arguments." };
        }
        return {
          status: "ok",
          headlines: await fetchWorldNews(
            parsed.data.topic,
            parsed.data.limit ?? 5,
            fetchFn
          ),
        };
      }
      case "get_country_info": {
        const parsed = CountryArgs.safeParse(rawArgs ?? {});
        if (!parsed.success) {
          return { status: "error", error: "Country name is required." };
        }
        return {
          status: "ok",
          country: await fetchCountryInfo(parsed.data.country, fetchFn),
        };
      }
      case "get_wikipedia_summary": {
        const parsed = WikiArgs.safeParse(rawArgs ?? {});
        if (!parsed.success) {
          return { status: "error", error: "Topic is required." };
        }
        return {
          status: "ok",
          summary: await fetchWikipediaSummary(parsed.data.topic, fetchFn),
        };
      }
      case "get_daily_briefing": {
        const parsed = BriefingArgs.safeParse(rawArgs ?? {});
        if (!parsed.success) {
          return { status: "error", error: "Invalid briefing arguments." };
        }
        return {
          status: "ok",
          briefing: await generateDailyBriefing(context.userId, {
            city: parsed.data.city,
            tickers: parsed.data.tickers,
            newsTopic: parsed.data.newsTopic,
            fetchFn,
            repoFactory: context.repoFactory,
          }),
        };
      }
    }
  } catch (error) {
    if (error instanceof WorldDataError) {
      return { status: "error", error: error.message };
    }
    return { status: "error", error: "Public data lookup failed unexpectedly." };
  }
}
