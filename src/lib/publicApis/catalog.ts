export interface PublicApiEntry {
  name: string;
  url: string;
  description: string;
  auth: string;
  https: boolean;
  cors: string;
  category: string;
}

export interface SearchPublicApisOptions {
  query?: string;
  category?: string;
  authFreeOnly?: boolean;
  httpsOnly?: boolean;
  limit?: number;
}

const PUBLIC_APIS_RAW_URL =
  "https://raw.githubusercontent.com/public-apis/public-apis/master/README.md";
const CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours

/**
 * Curated fallback snapshot of popular verified keyless & standard public APIs
 * from github.com/public-apis/public-apis so search stays resilient offline or
 * if GitHub raw is temporarily rate-limited.
 */
export const FALLBACK_PUBLIC_APIS: PublicApiEntry[] = [
  {
    name: "Open-Meteo",
    url: "https://open-meteo.com/",
    description: "Open-source weather forecast and historical climate API",
    auth: "No",
    https: true,
    cors: "Yes",
    category: "Weather",
  },
  {
    name: "CoinGecko",
    url: "https://www.coingecko.com/en/api",
    description: "Cryptocurrency prices, market cap, and market data",
    auth: "No",
    https: true,
    cors: "Yes",
    category: "Cryptocurrency",
  },
  {
    name: "Frankfurter",
    url: "https://www.frankfurter.app/",
    description: "Current and historical foreign exchange rates from ECB",
    auth: "No",
    https: true,
    cors: "Yes",
    category: "Currency Exchange",
  },
  {
    name: "REST Countries",
    url: "https://restcountries.com/",
    description: "Information about countries via RESTful API",
    auth: "No",
    https: true,
    cors: "Yes",
    category: "Geocoding",
  },
  {
    name: "Spaceflight News",
    url: "https://api.spaceflightnewsapi.net/v4/docs/",
    description: "Spaceflight related news, blogs, and launch reports",
    auth: "No",
    https: true,
    cors: "Yes",
    category: "Science & Math",
  },
  {
    name: "Hacker News",
    url: "https://github.com/HackerNews/API",
    description: "Social news focusing on computer science and entrepreneurship",
    auth: "No",
    https: true,
    cors: "Unknown",
    category: "News",
  },
  {
    name: "Wikipedia",
    url: "https://www.mediawiki.org/wiki/API:Main_page",
    description: "Encyclopedia articles, summaries, and knowledge graphs",
    auth: "No",
    https: true,
    cors: "Yes",
    category: "Dictionaries",
  },
  {
    name: "Alpha Vantage",
    url: "https://www.alphavantage.co/",
    description: "Realtime and historical stock, forex, and crypto data",
    auth: "apiKey",
    https: true,
    cors: "Unknown",
    category: "Finance",
  },
  {
    name: "Open Library",
    url: "https://openlibrary.org/developers/api",
    description: "Books, book covers, authors, and related works",
    auth: "No",
    https: true,
    cors: "No",
    category: "Books",
  },
  {
    name: "NASA",
    url: "https://api.nasa.gov/",
    description: "NASA imagery, astronomy picture of the day, and Mars data",
    auth: "apiKey",
    https: true,
    cors: "Yes",
    category: "Science & Math",
  },
  {
    name: "Free Dictionary",
    url: "https://dictionaryapi.dev/",
    description: "Definitions, phonetics, and usage examples for English words",
    auth: "No",
    https: true,
    cors: "Yes",
    category: "Dictionaries",
  },
  {
    name: "Open Trivia",
    url: "https://opentdb.com/api_config.php",
    description: "Trivia questions across dozens of categories",
    auth: "No",
    https: true,
    cors: "Yes",
    category: "Games & Comics",
  },
];

let cachedCatalog: {
  entries: PublicApiEntry[];
  source: "github-live" | "fallback";
  fetchedAt: number;
} | null = null;

export function resetPublicApisCache(): void {
  cachedCatalog = null;
}

/**
 * Parses github.com/public-apis/public-apis README.md Markdown tables into structured entries.
 */
export function parsePublicApisMarkdown(markdown: string): PublicApiEntry[] {
  const entries: PublicApiEntry[] = [];
  let currentCategory = "General";

  const lines = markdown.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();

    if (line.startsWith("### ")) {
      const heading = line.slice(4).trim();
      if (heading && !heading.toLowerCase().startsWith("index")) {
        currentCategory = heading;
      }
      continue;
    }

    if (!line.startsWith("|")) continue;
    // Skip table header and divider rows
    if (
      line.startsWith("| API |") ||
      line.startsWith("| ---") ||
      line.startsWith("|:---")
    ) {
      continue;
    }

    const cells = line
      .split("|")
      .slice(1, -1)
      .map((cell) => cell.trim());

    if (cells.length < 5) continue;

    const [apiCell, descCell, authCell, httpsCell, corsCell] = cells;
    const linkMatch = /^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/.exec(apiCell);
    if (!linkMatch) continue;

    const name = linkMatch[1].trim();
    const url = linkMatch[2].trim();
    const authClean = authCell.replace(/`/g, "").trim() || "No";

    entries.push({
      name,
      url,
      description: descCell,
      auth: authClean,
      https: httpsCell.toLowerCase() === "yes",
      cors: corsCell || "Unknown",
      category: currentCategory,
    });
  }

  return entries;
}

export async function getPublicApisCatalog(
  fetchFn: typeof fetch = fetch
): Promise<{
  entries: PublicApiEntry[];
  source: "github-live" | "fallback";
  fetchedAt: string;
}> {
  if (cachedCatalog && Date.now() - cachedCatalog.fetchedAt < CACHE_TTL_MS) {
    return {
      entries: cachedCatalog.entries,
      source: cachedCatalog.source,
      fetchedAt: new Date(cachedCatalog.fetchedAt).toISOString(),
    };
  }

  try {
    const res = await fetchFn(PUBLIC_APIS_RAW_URL, {
      signal: AbortSignal.timeout(8_000),
      headers: { Accept: "text/plain" },
      cache: "no-store",
    });

    if (res.ok) {
      const markdown = await res.text();
      const parsed = parsePublicApisMarkdown(markdown);
      if (parsed.length > 50) {
        const now = Date.now();
        cachedCatalog = {
          entries: parsed,
          source: "github-live",
          fetchedAt: now,
        };
        return {
          entries: parsed,
          source: "github-live",
          fetchedAt: new Date(now).toISOString(),
        };
      }
    }
  } catch {
    // Fall through to curated fallback snapshot
  }

  const now = Date.now();
  cachedCatalog = {
    entries: FALLBACK_PUBLIC_APIS,
    source: "fallback",
    fetchedAt: now,
  };
  return {
    entries: FALLBACK_PUBLIC_APIS,
    source: "fallback",
    fetchedAt: new Date(now).toISOString(),
  };
}

export function filterPublicApis(
  entries: PublicApiEntry[],
  options: SearchPublicApisOptions = {}
): {
  results: PublicApiEntry[];
  totalMatched: number;
  categories: string[];
} {
  const categories = Array.from(new Set(entries.map((e) => e.category))).sort();
  const q = options.query?.trim().toLowerCase() ?? "";
  const categoryFilter = options.category?.trim().toLowerCase() ?? "";
  const limit = Math.min(Math.max(options.limit ?? 15, 1), 50);

  const matched = entries.filter((entry) => {
    if (options.httpsOnly && !entry.https) return false;
    if (options.authFreeOnly && entry.auth.toLowerCase() !== "no") return false;
    if (categoryFilter && entry.category.toLowerCase() !== categoryFilter) {
      return false;
    }
    if (q) {
      const hay = `${entry.name} ${entry.description} ${entry.category}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return {
    results: matched.slice(0, limit),
    totalMatched: matched.length,
    categories,
  };
}
