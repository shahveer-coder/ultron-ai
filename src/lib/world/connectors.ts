import {
  CityQuerySchema,
  CryptoCoinSchema,
  CurrencyCodeSchema,
  StockSymbolSchema,
} from "@/lib/validation/world";

export type FetchLike = typeof fetch;

export const STOCK_DISCLAIMER =
  "Informational only — market quotes may be delayed and do not constitute financial or investment advice.";

export class WorldDataError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode = 502) {
    super(message);
    this.name = "WorldDataError";
    this.statusCode = statusCode;
  }
}

export interface StockQuoteResult {
  symbol: string;
  shortName: string;
  exchange: string;
  currency: string;
  price: number;
  previousClose: number | null;
  change: number | null;
  changePercent: number | null;
  marketTime: string | null;
  disclaimer: string;
  source: string;
}

export interface WeatherResult {
  location: string;
  country: string;
  latitude: number;
  longitude: number;
  timezone: string;
  temperatureC: number;
  feelsLikeC: number | null;
  windSpeedKmh: number;
  humidityPercent: number | null;
  condition: string;
  highC: number | null;
  lowC: number | null;
  source: string;
}

export interface CryptoPriceResult {
  coinId: string;
  vsCurrency: string;
  price: number;
  change24hPercent: number | null;
  disclaimer: string;
  source: string;
}

export interface FxRateResult {
  base: string;
  target: string;
  amount: number;
  rate: number;
  converted: number;
  date: string;
  source: string;
}

export interface WorldHeadline {
  title: string;
  url: string;
  source: string;
  publishedAt: string | null;
  points?: number;
}

export interface CountryInfoResult {
  name: string;
  officialName: string;
  capital: string;
  region: string;
  subregion: string;
  population: number;
  currencies: string[];
  languages: string[];
  timezones: string[];
  source: string;
}

export interface WikipediaSummaryResult {
  title: string;
  description: string | null;
  extract: string;
  url: string;
  source: string;
}

const WEATHER_CODE_LABELS: Record<number, string> = {
  0: "Clear sky",
  1: "Mainly clear",
  2: "Partly cloudy",
  3: "Overcast",
  45: "Fog",
  48: "Depositing rime fog",
  51: "Light drizzle",
  53: "Moderate drizzle",
  55: "Dense drizzle",
  61: "Slight rain",
  63: "Moderate rain",
  65: "Heavy rain",
  71: "Slight snow",
  73: "Moderate snow",
  75: "Heavy snow",
  80: "Rain showers",
  81: "Moderate rain showers",
  82: "Violent rain showers",
  95: "Thunderstorm",
};

async function fetchJson(
  url: string,
  fetchFn: FetchLike = fetch,
  headers: Record<string, string> = {}
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetchFn(url, {
      signal: AbortSignal.timeout(8_000),
      headers: {
        Accept: "application/json",
        "User-Agent": "ULTRON-AI/1.0",
        ...headers,
      },
      cache: "no-store",
    });
  } catch {
    throw new WorldDataError("Unable to reach upstream public data service.", 502);
  }

  if (response.status === 404) {
    throw new WorldDataError("Requested record was not found.", 404);
  }
  if (!response.ok) {
    throw new WorldDataError(
      `Upstream public API returned status ${response.status}.`,
      502
    );
  }

  try {
    return await response.json();
  } catch {
    throw new WorldDataError("Upstream API returned invalid JSON.", 502);
  }
}

export async function fetchStockQuote(
  rawSymbol: string,
  fetchFn: FetchLike = fetch
): Promise<StockQuoteResult> {
  const parsed = StockSymbolSchema.safeParse(rawSymbol);
  if (!parsed.success) {
    throw new WorldDataError(
      parsed.error.issues[0]?.message ?? "Invalid stock ticker.",
      400
    );
  }

  const symbol = parsed.data;
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
    symbol
  )}?interval=1d&range=5d`;

  const data = (await fetchJson(url, fetchFn)) as {
    chart?: {
      result?: Array<{
        meta?: {
          symbol?: string;
          shortName?: string;
          longName?: string;
          exchangeName?: string;
          currency?: string;
          regularMarketPrice?: number;
          chartPreviousClose?: number;
          previousClose?: number;
          regularMarketTime?: number;
        };
      }>;
      error?: { description?: string } | null;
    };
  };

  const meta = data.chart?.result?.[0]?.meta;
  if (!meta || typeof meta.regularMarketPrice !== "number") {
    throw new WorldDataError(
      data.chart?.error?.description || `No quote data found for "${symbol}".`,
      404
    );
  }

  const price = Number(meta.regularMarketPrice.toFixed(4));
  const prevClose =
    typeof meta.chartPreviousClose === "number"
      ? meta.chartPreviousClose
      : typeof meta.previousClose === "number"
        ? meta.previousClose
        : null;

  const change =
    prevClose !== null ? Number((price - prevClose).toFixed(4)) : null;
  const changePercent =
    prevClose !== null && prevClose !== 0 && change !== null
      ? Number(((change / prevClose) * 100).toFixed(2))
      : null;

  return {
    symbol: meta.symbol || symbol,
    shortName: meta.shortName || meta.longName || symbol,
    exchange: meta.exchangeName || "Unknown",
    currency: meta.currency || "USD",
    price,
    previousClose: prevClose !== null ? Number(prevClose.toFixed(4)) : null,
    change,
    changePercent,
    marketTime:
      typeof meta.regularMarketTime === "number"
        ? new Date(meta.regularMarketTime * 1000).toISOString()
        : null,
    disclaimer: STOCK_DISCLAIMER,
    source: "Yahoo Finance (public-apis Finance)",
  };
}

export async function fetchWeather(
  rawCity: string,
  fetchFn: FetchLike = fetch
): Promise<WeatherResult> {
  const parsed = CityQuerySchema.safeParse(rawCity);
  if (!parsed.success) {
    throw new WorldDataError(
      parsed.error.issues[0]?.message ?? "Invalid city name.",
      400
    );
  }

  const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
    parsed.data
  )}&count=1&language=en&format=json`;
  const geoData = (await fetchJson(geoUrl, fetchFn)) as {
    results?: Array<{
      name: string;
      country?: string;
      latitude: number;
      longitude: number;
      timezone?: string;
    }>;
  };

  const place = geoData.results?.[0];
  if (!place) {
    throw new WorldDataError(`City "${parsed.data}" was not found.`, 404);
  }

  const forecastUrl =
    `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}` +
    `&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code` +
    `&daily=temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=1`;

  const forecast = (await fetchJson(forecastUrl, fetchFn)) as {
    timezone?: string;
    current?: {
      temperature_2m?: number;
      apparent_temperature?: number;
      relative_humidity_2m?: number;
      wind_speed_10m?: number;
      weather_code?: number;
    };
    daily?: {
      temperature_2m_max?: number[];
      temperature_2m_min?: number[];
    };
  };

  if (typeof forecast.current?.temperature_2m !== "number") {
    throw new WorldDataError("Weather forecast data unavailable.", 502);
  }

  const code = forecast.current.weather_code ?? -1;
  return {
    location: place.name,
    country: place.country ?? "Unknown",
    latitude: place.latitude,
    longitude: place.longitude,
    timezone: forecast.timezone ?? place.timezone ?? "UTC",
    temperatureC: forecast.current.temperature_2m,
    feelsLikeC: forecast.current.apparent_temperature ?? null,
    windSpeedKmh: forecast.current.wind_speed_10m ?? 0,
    humidityPercent: forecast.current.relative_humidity_2m ?? null,
    condition: WEATHER_CODE_LABELS[code] ?? "Variable conditions",
    highC: forecast.daily?.temperature_2m_max?.[0] ?? null,
    lowC: forecast.daily?.temperature_2m_min?.[0] ?? null,
    source: "Open-Meteo (public-apis Weather)",
  };
}

export async function fetchCryptoPrice(
  rawCoinId: string,
  rawCurrency = "USD",
  fetchFn: FetchLike = fetch
): Promise<CryptoPriceResult> {
  const coinParsed = CryptoCoinSchema.safeParse(rawCoinId);
  if (!coinParsed.success) {
    throw new WorldDataError(
      coinParsed.error.issues[0]?.message ?? "Invalid cryptocurrency ID.",
      400
    );
  }

  const currParsed = CurrencyCodeSchema.safeParse(rawCurrency);
  if (!currParsed.success) {
    throw new WorldDataError(
      currParsed.error.issues[0]?.message ?? "Invalid currency code.",
      400
    );
  }

  const coinId = coinParsed.data;
  const vsLower = currParsed.data.toLowerCase();
  const url = `https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(
    coinId
  )}&vs_currencies=${encodeURIComponent(vsLower)}&include_24hr_change=true`;

  const data = (await fetchJson(url, fetchFn)) as Record<
    string,
    Record<string, number> | undefined
  >;
  const entry = data[coinId];
  const price = entry?.[vsLower];

  if (typeof price !== "number") {
    throw new WorldDataError(
      `No cryptocurrency quote found for "${coinId}" in ${currParsed.data}.`,
      404
    );
  }

  const changeKey = `${vsLower}_24h_change`;
  const change24h =
    typeof entry?.[changeKey] === "number"
      ? Number(entry[changeKey].toFixed(2))
      : null;

  return {
    coinId,
    vsCurrency: currParsed.data,
    price,
    change24hPercent: change24h,
    disclaimer: STOCK_DISCLAIMER,
    source: "CoinGecko (public-apis Cryptocurrency)",
  };
}

export async function fetchFxRate(
  rawBase: string,
  rawTarget: string,
  amount = 1,
  fetchFn: FetchLike = fetch
): Promise<FxRateResult> {
  const baseParsed = CurrencyCodeSchema.safeParse(rawBase);
  const targetParsed = CurrencyCodeSchema.safeParse(rawTarget);
  if (!baseParsed.success || !targetParsed.success) {
    throw new WorldDataError(
      "Both base and target must be 3-letter ISO currency codes (e.g., USD, EUR).",
      400
    );
  }

  const safeAmount =
    Number.isFinite(amount) && amount > 0 && amount <= 1_000_000_000
      ? amount
      : 1;

  if (baseParsed.data === targetParsed.data) {
    return {
      base: baseParsed.data,
      target: targetParsed.data,
      amount: safeAmount,
      rate: 1,
      converted: safeAmount,
      date: new Date().toISOString().slice(0, 10),
      source: "Frankfurter ECB (public-apis Currency Exchange)",
    };
  }

  const url = `https://api.frankfurter.app/latest?amount=${safeAmount}&from=${encodeURIComponent(
    baseParsed.data
  )}&to=${encodeURIComponent(targetParsed.data)}`;

  const data = (await fetchJson(url, fetchFn)) as {
    date?: string;
    rates?: Record<string, number>;
  };

  const converted = data.rates?.[targetParsed.data];
  if (typeof converted !== "number") {
    throw new WorldDataError(
      `Exchange rate ${baseParsed.data} -> ${targetParsed.data} is not available.`,
      404
    );
  }

  return {
    base: baseParsed.data,
    target: targetParsed.data,
    amount: safeAmount,
    rate: Number((converted / safeAmount).toFixed(6)),
    converted: Number(converted.toFixed(4)),
    date: data.date ?? new Date().toISOString().slice(0, 10),
    source: "Frankfurter ECB (public-apis Currency Exchange)",
  };
}

export async function fetchWorldNews(
  topic?: string,
  limit = 5,
  fetchFn: FetchLike = fetch
): Promise<WorldHeadline[]> {
  const safeLimit = Math.min(Math.max(Math.floor(limit), 1), 10);
  const query = topic?.trim();

  if (query) {
    const hnUrl = `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(
      query
    )}&tags=story&hitsPerPage=${safeLimit}`;
    const data = (await fetchJson(hnUrl, fetchFn)) as {
      hits?: Array<{
        title?: string;
        url?: string;
        objectID?: string;
        created_at?: string;
        points?: number;
      }>;
    };

    return (data.hits ?? [])
      .filter((h) => Boolean(h.title))
      .slice(0, safeLimit)
      .map((hit) => ({
        title: hit.title ?? "Untitled",
        url:
          hit.url ||
          `https://news.ycombinator.com/item?id=${hit.objectID ?? ""}`,
        source: "Hacker News (public-apis News)",
        publishedAt: hit.created_at ?? null,
        points: hit.points,
      }));
  }

  const hnFrontUrl = `https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=${safeLimit}`;
  const data = (await fetchJson(hnFrontUrl, fetchFn)) as {
    hits?: Array<{
      title?: string;
      url?: string;
      objectID?: string;
      created_at?: string;
      points?: number;
    }>;
  };

  return (data.hits ?? [])
    .filter((h) => Boolean(h.title))
    .slice(0, safeLimit)
    .map((hit) => ({
      title: hit.title ?? "Untitled",
      url:
        hit.url ||
        `https://news.ycombinator.com/item?id=${hit.objectID ?? ""}`,
      source: "Hacker News (public-apis News)",
      publishedAt: hit.created_at ?? null,
      points: hit.points,
    }));
}

export async function fetchCountryInfo(
  rawCountry: string,
  fetchFn: FetchLike = fetch
): Promise<CountryInfoResult> {
  const clean = rawCountry.trim();
  if (clean.length < 2 || clean.length > 80) {
    throw new WorldDataError("Country name must be 2-80 characters.", 400);
  }

  const url = `https://restcountries.com/v3.1/name/${encodeURIComponent(
    clean
  )}?fields=name,capital,region,subregion,population,currencies,languages,timezones`;
  const data = (await fetchJson(url, fetchFn)) as Array<{
    name?: { common?: string; official?: string };
    capital?: string[];
    region?: string;
    subregion?: string;
    population?: number;
    currencies?: Record<string, { name?: string; symbol?: string }>;
    languages?: Record<string, string>;
    timezones?: string[];
  }>;

  const country = Array.isArray(data) ? data[0] : undefined;
  if (!country?.name?.common) {
    throw new WorldDataError(`Country "${clean}" was not found.`, 404);
  }

  const currencies = Object.entries(country.currencies ?? {}).map(
    ([code, info]) => `${code}${info?.name ? ` (${info.name})` : ""}`
  );

  return {
    name: country.name.common,
    officialName: country.name.official ?? country.name.common,
    capital: country.capital?.[0] ?? "N/A",
    region: country.region ?? "Unknown",
    subregion: country.subregion ?? "Unknown",
    population: country.population ?? 0,
    currencies,
    languages: Object.values(country.languages ?? {}),
    timezones: country.timezones ?? [],
    source: "REST Countries (public-apis Geocoding)",
  };
}

export async function fetchWikipediaSummary(
  rawTopic: string,
  fetchFn: FetchLike = fetch
): Promise<WikipediaSummaryResult> {
  const clean = rawTopic.trim();
  if (clean.length < 2 || clean.length > 120) {
    throw new WorldDataError("Topic must be 2-120 characters.", 400);
  }

  const slug = clean.replace(/\s+/g, "_");
  const url = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(
    slug
  )}`;
  const data = (await fetchJson(url, fetchFn)) as {
    title?: string;
    description?: string;
    extract?: string;
    content_urls?: { desktop?: { page?: string } };
  };

  if (!data.extract) {
    throw new WorldDataError(
      `No Wikipedia summary found for "${clean}".`,
      404
    );
  }

  return {
    title: data.title ?? clean,
    description: data.description ?? null,
    extract: data.extract,
    url:
      data.content_urls?.desktop?.page ??
      `https://en.wikipedia.org/wiki/${encodeURIComponent(slug)}`,
    source: "Wikipedia REST API (public-apis Dictionaries)",
  };
}
