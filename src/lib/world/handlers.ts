import { NextResponse } from "next/server";
import { InvalidEnvError, MissingEnvError } from "@/lib/env";
import {
  requireOperatorSession,
  UnauthorizedError,
} from "@/lib/auth/session";
import {
  generateDailyBriefing,
  type DailyBriefingOptions,
} from "@/lib/briefing/generator";
import {
  filterPublicApis,
  getPublicApisCatalog,
} from "@/lib/publicApis/catalog";
import {
  BriefingQuerySchema,
  PublicApisQuerySchema,
} from "@/lib/validation/world";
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

function mapWorldError(error: unknown): NextResponse {
  if (error instanceof UnauthorizedError) {
    return NextResponse.json({ error: error.message }, { status: 401 });
  }
  if (error instanceof MissingEnvError || error instanceof InvalidEnvError) {
    return NextResponse.json({ error: error.message }, { status: 503 });
  }
  if (error instanceof WorldDataError) {
    return NextResponse.json(
      { error: error.message },
      { status: error.statusCode }
    );
  }
  return NextResponse.json(
    { error: "Unexpected error querying public world data." },
    { status: 500 }
  );
}

export async function handlePublicApisSearch(
  request: Request,
  fetchFn: FetchLike = fetch
): Promise<NextResponse> {
  try {
    requireOperatorSession(request);
    const url = new URL(request.url);
    const parsed = PublicApisQuerySchema.safeParse({
      q: url.searchParams.get("q") ?? undefined,
      category: url.searchParams.get("category") ?? undefined,
      authFree: url.searchParams.get("authFree") === "true",
      httpsOnly: url.searchParams.get("httpsOnly") === "true",
      limit: url.searchParams.get("limit")
        ? Number(url.searchParams.get("limit"))
        : undefined,
    });

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid query parameters.",
          details: parsed.error.issues.map((i) => i.message),
        },
        { status: 400 }
      );
    }

    const catalog = await getPublicApisCatalog(fetchFn);
    const filtered = filterPublicApis(catalog.entries, {
      query: parsed.data.q,
      category: parsed.data.category,
      authFreeOnly: parsed.data.authFree,
      httpsOnly: parsed.data.httpsOnly,
      limit: parsed.data.limit,
    });

    return NextResponse.json(
      {
        source: catalog.source,
        fetchedAt: catalog.fetchedAt,
        totalCatalogEntries: catalog.entries.length,
        totalMatched: filtered.totalMatched,
        categories: filtered.categories,
        results: filtered.results,
      },
      { status: 200 }
    );
  } catch (error) {
    return mapWorldError(error);
  }
}

export async function handleStockLookup(
  request: Request,
  fetchFn: FetchLike = fetch
): Promise<NextResponse> {
  try {
    requireOperatorSession(request);
    const url = new URL(request.url);
    const symbol = url.searchParams.get("symbol")?.trim() ?? "";
    if (!symbol) {
      return NextResponse.json(
        { error: "Query parameter 'symbol' is required (e.g. ?symbol=AAPL)." },
        { status: 400 }
      );
    }

    const quote = await fetchStockQuote(symbol, fetchFn);
    return NextResponse.json({ quote }, { status: 200 });
  } catch (error) {
    return mapWorldError(error);
  }
}

export async function handleWorldQuery(
  request: Request,
  fetchFn: FetchLike = fetch
): Promise<NextResponse> {
  try {
    requireOperatorSession(request);
    const url = new URL(request.url);
    const type = url.searchParams.get("type")?.trim() ?? "";

    switch (type) {
      case "weather": {
        const city = url.searchParams.get("city") ?? "";
        const weather = await fetchWeather(city, fetchFn);
        return NextResponse.json({ type, data: weather }, { status: 200 });
      }
      case "crypto": {
        const coin = url.searchParams.get("coin") ?? "bitcoin";
        const vs = url.searchParams.get("vs") ?? "USD";
        const crypto = await fetchCryptoPrice(coin, vs, fetchFn);
        return NextResponse.json({ type, data: crypto }, { status: 200 });
      }
      case "fx": {
        const base = url.searchParams.get("base") ?? "USD";
        const target = url.searchParams.get("target") ?? "EUR";
        const amount = url.searchParams.get("amount")
          ? Number(url.searchParams.get("amount"))
          : 1;
        const fx = await fetchFxRate(base, target, amount, fetchFn);
        return NextResponse.json({ type, data: fx }, { status: 200 });
      }
      case "news": {
        const topic = url.searchParams.get("topic") ?? undefined;
        const limit = url.searchParams.get("limit")
          ? Number(url.searchParams.get("limit"))
          : 5;
        const headlines = await fetchWorldNews(topic, limit, fetchFn);
        return NextResponse.json({ type, data: headlines }, { status: 200 });
      }
      case "country": {
        const name = url.searchParams.get("name") ?? "";
        const country = await fetchCountryInfo(name, fetchFn);
        return NextResponse.json({ type, data: country }, { status: 200 });
      }
      case "wiki": {
        const topic = url.searchParams.get("topic") ?? "";
        const summary = await fetchWikipediaSummary(topic, fetchFn);
        return NextResponse.json({ type, data: summary }, { status: 200 });
      }
      default:
        return NextResponse.json(
          {
            error:
              "Query parameter 'type' must be one of: weather, crypto, fx, news, country, wiki.",
          },
          { status: 400 }
        );
    }
  } catch (error) {
    return mapWorldError(error);
  }
}

export async function handleDailyBriefing(
  request: Request,
  deps: Partial<DailyBriefingOptions> = {}
): Promise<NextResponse> {
  try {
    const session = requireOperatorSession(request);
    const url = new URL(request.url);

    const rawTickers = url.searchParams.get("tickers");
    const tickers = rawTickers
      ? rawTickers
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean)
      : undefined;

    const parsed = BriefingQuerySchema.safeParse({
      city: url.searchParams.get("city") ?? undefined,
      tickers,
      newsTopic: url.searchParams.get("topic") ?? undefined,
    });

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid briefing parameters.",
          details: parsed.error.issues.map((i) => i.message),
        },
        { status: 400 }
      );
    }

    const briefing = await generateDailyBriefing(session.userId, {
      ...deps,
      city: parsed.data.city,
      tickers: parsed.data.tickers,
      newsTopic: parsed.data.newsTopic,
    });

    return NextResponse.json({ briefing }, { status: 200 });
  } catch (error) {
    return mapWorldError(error);
  }
}
