import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { generateDailyBriefing } from "@/lib/briefing/generator";
import { SqliteMemoryRepository } from "@/lib/memory/sqliteStore";
import {
  FALLBACK_PUBLIC_APIS,
  filterPublicApis,
  getPublicApisCatalog,
  parsePublicApisMarkdown,
  resetPublicApisCache,
} from "@/lib/publicApis/catalog";
import {
  fetchCountryInfo,
  fetchCryptoPrice,
  fetchFxRate,
  fetchStockQuote,
  fetchWeather,
  fetchWikipediaSummary,
  fetchWorldNews,
  STOCK_DISCLAIMER,
  WorldDataError,
} from "@/lib/world/connectors";
import {
  handleDailyBriefing,
  handlePublicApisSearch,
  handleStockLookup,
  handleWorldQuery,
} from "@/lib/world/handlers";
import { executeWorldTool } from "@/lib/world/tools";

const TEST_SECRET = "0123456789abcdef0123456789abcdef0123456789abcdef";
const TEST_PASSCODE = "ultron-operator-secret-99";

function makeAuthCookie(): string {
  const { token } = createSessionToken("operator");
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`;
}

const SAMPLE_PUBLIC_APIS_MD = `
## Index
* [Weather](#weather)

### Weather
API | Description | Auth | HTTPS | CORS
| :--- | :--- | :--- | :--- | :--- |
| [Open-Meteo](https://open-meteo.com/) | Free open-source weather API | No | Yes | Yes |
| [OpenWeatherMap](https://openweathermap.org/api) | Current weather and forecasts | \`apiKey\` | Yes | Unknown |

### Finance
API | Description | Auth | HTTPS | CORS
| :--- | :--- | :--- | :--- | :--- |
| [Frankfurter](https://www.frankfurter.app/) | ECB foreign exchange rates | No | Yes | Yes |
`;

describe("public-apis integration, world data connectors, stocks, and daily briefing", () => {
  const originalEnv = process.env;
  let tempDir: string;
  let dbPath: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "ultron-world-test-"));
    dbPath = path.join(tempDir, "ultron-world.sqlite");
    process.env = {
      ...originalEnv,
      NODE_ENV: "test",
      SESSION_SECRET: TEST_SECRET,
      ULTRON_OPERATOR_PASSCODE: TEST_PASSCODE,
      SQLITE_DB_PATH: dbPath,
    };
    delete process.env.DATABASE_URL;
    resetPublicApisCache();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    process.env = originalEnv;
    fs.rmSync(tempDir, { recursive: true, force: true });
    resetPublicApisCache();
    vi.restoreAllMocks();
  });

  it("parses and filters github.com/public-apis/public-apis Markdown catalog", () => {
    const parsed = parsePublicApisMarkdown(SAMPLE_PUBLIC_APIS_MD);
    expect(parsed).toHaveLength(3);
    expect(parsed[0]).toMatchObject({
      name: "Open-Meteo",
      category: "Weather",
      auth: "No",
      https: true,
    });
    expect(parsed[1].auth).toBe("apiKey");

    const authFree = filterPublicApis(parsed, { authFreeOnly: true });
    expect(authFree.totalMatched).toBe(2);
    expect(authFree.categories).toEqual(["Finance", "Weather"]);

    const finance = filterPublicApis(parsed, { category: "Finance" });
    expect(finance.results[0].name).toBe("Frankfurter");
  });

  it("falls back cleanly to curated catalog if GitHub raw is unreachable", async () => {
    const failingFetch = vi.fn().mockRejectedValue(new Error("Network down"));
    const catalog = await getPublicApisCatalog(failingFetch as unknown as typeof fetch);
    expect(catalog.source).toBe("fallback");
    expect(catalog.entries.length).toBe(FALLBACK_PUBLIC_APIS.length);
  });

  it("blocks unauthenticated requests to /api/public-apis, /api/stocks, /api/world, and /api/briefing", async () => {
    expect(
      (await handlePublicApisSearch(new Request("http://localhost:3000/api/public-apis")))
        .status
    ).toBe(401);
    expect(
      (
        await handleStockLookup(
          new Request("http://localhost:3000/api/stocks?symbol=AAPL")
        )
      ).status
    ).toBe(401);
    expect(
      (
        await handleWorldQuery(
          new Request("http://localhost:3000/api/world?type=weather&city=Karachi")
        )
      ).status
    ).toBe(401);
    expect(
      (await handleDailyBriefing(new Request("http://localhost:3000/api/briefing")))
        .status
    ).toBe(401);
  });

  it("validates stock tickers and returns informational-only quote with disclaimer", async () => {
    await expect(fetchStockQuote("AAPL;DROP TABLE")).rejects.toThrow(
      WorldDataError
    );

    const mockFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          chart: {
            result: [
              {
                meta: {
                  symbol: "AAPL",
                  shortName: "Apple Inc.",
                  exchangeName: "NMS",
                  currency: "USD",
                  regularMarketPrice: 228.5,
                  chartPreviousClose: 225.0,
                  regularMarketTime: 1765972800,
                },
              },
            ],
          },
        }),
        { status: 200 }
      )
    );

    const res = await handleStockLookup(
      new Request("http://localhost:3000/api/stocks?symbol=aapl", {
        headers: { cookie: makeAuthCookie() },
      }),
      mockFetch as unknown as typeof fetch
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.quote.symbol).toBe("AAPL");
    expect(json.quote.price).toBe(228.5);
    expect(json.quote.change).toBe(3.5);
    expect(json.quote.disclaimer).toBe(STOCK_DISCLAIMER);
  });

  it("queries Open-Meteo weather, CoinGecko crypto, Frankfurter FX, HN news, REST Countries, and Wikipedia", async () => {
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("geocoding-api.open-meteo.com")) {
        return new Response(
          JSON.stringify({
            results: [
              { name: "Karachi", country: "Pakistan", latitude: 24.86, longitude: 67.01 },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.includes("api.open-meteo.com")) {
        return new Response(
          JSON.stringify({
            timezone: "Asia/Karachi",
            current: {
              temperature_2m: 27.4,
              apparent_temperature: 28.0,
              relative_humidity_2m: 55,
              wind_speed_10m: 14.2,
              weather_code: 0,
            },
            daily: { temperature_2m_max: [29.5], temperature_2m_min: [18.2] },
          }),
          { status: 200 }
        );
      }
      if (url.includes("api.coingecko.com")) {
        return new Response(
          JSON.stringify({ bitcoin: { usd: 98500, usd_24h_change: 2.34 } }),
          { status: 200 }
        );
      }
      if (url.includes("api.frankfurter.app")) {
        return new Response(
          JSON.stringify({ date: "2026-12-17", rates: { EUR: 92.5 } }),
          { status: 200 }
        );
      }
      if (url.includes("hn.algolia.com")) {
        return new Response(
          JSON.stringify({
            hits: [{ title: "AI Assistants Go Modular", url: "https://example.com", points: 120 }],
          }),
          { status: 200 }
        );
      }
      if (url.includes("restcountries.com")) {
        return new Response(
          JSON.stringify([
            {
              name: { common: "Pakistan", official: "Islamic Republic of Pakistan" },
              capital: ["Islamabad"],
              region: "Asia",
              subregion: "Southern Asia",
              population: 240000000,
              currencies: { PKR: { name: "Pakistani rupee" } },
              languages: { urd: "Urdu", eng: "English" },
              timezones: ["UTC+05:00"],
            },
          ]),
          { status: 200 }
        );
      }
      if (url.includes("wikipedia.org")) {
        return new Response(
          JSON.stringify({
            title: "Artificial intelligence",
            description: "Field of computer science",
            extract: "Artificial intelligence is intelligence demonstrated by machines.",
          }),
          { status: 200 }
        );
      }
      return new Response("Not found", { status: 404 });
    });

    const f = mockFetch as unknown as typeof fetch;
    const weather = await fetchWeather("Karachi", f);
    expect(weather.temperatureC).toBe(27.4);
    expect(weather.condition).toBe("Clear sky");

    const crypto = await fetchCryptoPrice("bitcoin", "USD", f);
    expect(crypto.price).toBe(98500);

    const fx = await fetchFxRate("USD", "EUR", 100, f);
    expect(fx.converted).toBe(92.5);

    const news = await fetchWorldNews("AI", 3, f);
    expect(news[0].title).toBe("AI Assistants Go Modular");

    const country = await fetchCountryInfo("Pakistan", f);
    expect(country.capital).toBe("Islamabad");

    const wiki = await fetchWikipediaSummary("Artificial intelligence", f);
    expect(wiki.title).toBe("Artificial intelligence");
  });

  it("generates a Daily Briefing combining memories, weather, stocks, headlines, and calendar fallback", async () => {
    const repo = new SqliteMemoryRepository(dbPath);
    await repo.create("operator", {
      category: "preference",
      content: "Keep daily briefings concise and technical.",
      tags: ["briefing"],
      importance: 5,
      approved: true,
    });

    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("geocoding-api.open-meteo.com")) {
        return new Response(
          JSON.stringify({
            results: [{ name: "Karachi", country: "Pakistan", latitude: 24.86, longitude: 67.01 }],
          }),
          { status: 200 }
        );
      }
      if (url.includes("api.open-meteo.com")) {
        return new Response(
          JSON.stringify({
            current: { temperature_2m: 26, wind_speed_10m: 10, weather_code: 1 },
            daily: { temperature_2m_max: [28], temperature_2m_min: [17] },
          }),
          { status: 200 }
        );
      }
      if (url.includes("hn.algolia.com")) {
        return new Response(
          JSON.stringify({
            hits: [{ title: "Next-Gen Tool Calling", url: "https://example.com/news" }],
          }),
          { status: 200 }
        );
      }
      if (url.includes("query1.finance.yahoo.com")) {
        return new Response(
          JSON.stringify({
            chart: {
              result: [
                { meta: { symbol: "NVDA", shortName: "NVIDIA", currency: "USD", regularMarketPrice: 145.2, chartPreviousClose: 140.0 } },
              ],
            },
          }),
          { status: 200 }
        );
      }
      return new Response("{}", { status: 404 });
    });

    const briefing = await generateDailyBriefing("operator", {
      city: "Karachi",
      tickers: ["NVDA"],
      fetchFn: mockFetch as unknown as typeof fetch,
      repoFactory: async () => repo,
      calendarLoader: async () => ({ connected: false, events: [] }),
    });

    expect(briefing.weather?.location).toBe("Karachi");
    expect(briefing.memories).toHaveLength(1);
    expect(briefing.stocks).toHaveLength(1);
    expect(briefing.stocks[0].symbol).toBe("NVDA");
    expect(briefing.headlines[0].title).toBe("Next-Gen Tool Calling");
    expect(briefing.calendar.connected).toBe(false);
    expect(briefing.spokenSummary).toContain("Karachi");
    expect(briefing.spokenSummary).toContain("NVDA");

    // Also verify Gemini tool dispatcher handles search_public_apis
    const toolRes = await executeWorldTool(
      "search_public_apis",
      { query: "weather", authFreeOnly: true },
      { userId: "operator", fetchFn: mockFetch as unknown as typeof fetch }
    );
    expect(toolRes.status).toBe("ok");
  });
});
