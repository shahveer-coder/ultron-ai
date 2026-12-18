export type FetchLike = typeof fetch;

export interface PublicHoliday {
  name: string;
  date: string;
  kind: string;
  dayOff: string | null;
  status: string;
  note: string | null;
}

export interface HolidayLookupResult {
  country: string;
  year: number;
  holidays: PublicHoliday[];
  source: string;
}

const HOLIDAY_API_BASE = "https://the-calendar.net/api/holidays/by-country";

const COUNTRY_SLUGS: Record<string, string> = {
  in: "india",
  india: "india",
  us: "united-states",
  usa: "united-states",
  "united states": "united-states",
  gb: "united-kingdom",
  uk: "united-kingdom",
  "united kingdom": "united-kingdom",
  de: "germany",
  germany: "germany",
  fr: "france",
  france: "france",
  ca: "canada",
  canada: "canada",
  au: "australia",
  australia: "australia",
  jp: "japan",
  japan: "japan",
  sg: "singapore",
  singapore: "singapore",
  ae: "united-arab-emirates",
  "united arab emirates": "united-arab-emirates",
};

const CACHE_TTL_MS = 6 * 60 * 60 * 1000;

const globalForHolidayCache = globalThis as unknown as {
  __ultronHolidayCache?: Map<
    string,
    { fetchedAt: number; result: HolidayLookupResult }
  >;
};

function holidayCache() {
  if (!globalForHolidayCache.__ultronHolidayCache) {
    globalForHolidayCache.__ultronHolidayCache = new Map();
  }
  return globalForHolidayCache.__ultronHolidayCache;
}

export function getHolidayCountrySetting(): string {
  return process.env.ULTRON_HOLIDAY_COUNTRY?.trim() || "india";
}

export function resolveHolidayCountrySlug(raw: string): string {
  const clean = raw.trim().toLowerCase();
  if (COUNTRY_SLUGS[clean]) return COUNTRY_SLUGS[clean];
  return clean.replace(/\s+/g, "-");
}

export async function fetchPublicHolidays(
  year: number,
  fetchFn: FetchLike = fetch,
  countrySetting: string = getHolidayCountrySetting()
): Promise<HolidayLookupResult> {
  const slug = resolveHolidayCountrySlug(countrySetting);
  const cacheKey = `${slug}:${year}`;
  const cached = holidayCache().get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return cached.result;
  }

  const url = `${HOLIDAY_API_BASE}/${encodeURIComponent(slug)}/${year}.json`;
  let response: Response;
  try {
    response = await fetchFn(url, {
      signal: AbortSignal.timeout(8_000),
      headers: { Accept: "application/json", "User-Agent": "ULTRON-AI/1.0" },
      cache: "no-store",
    });
  } catch {
    return { country: countrySetting, year, holidays: [], source: "unavailable" };
  }

  if (!response.ok) {
    return { country: countrySetting, year, holidays: [], source: "unavailable" };
  }

  let data: {
    holidays?: Array<{
      name?: string;
      date?: string;
      kind?: string;
      dayOff?: string | null;
      status?: string;
      note?: string | null;
    }>;
  };
  try {
    data = (await response.json()) as typeof data;
  } catch {
    return { country: countrySetting, year, holidays: [], source: "unavailable" };
  }

  const holidays: PublicHoliday[] = (data.holidays ?? [])
    .filter(
      (item): item is { name: string; date: string } & typeof item =>
        typeof item.name === "string" && typeof item.date === "string"
    )
    .map((item) => ({
      name: item.name,
      date: item.date,
      kind: item.kind ?? "public",
      dayOff: item.dayOff ?? null,
      status: item.status ?? "official",
      note: item.note ?? null,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const result: HolidayLookupResult = {
    country: countrySetting,
    year,
    holidays,
    source: "the-calendar.net (public-apis Calendar)",
  };
  holidayCache().set(cacheKey, { fetchedAt: Date.now(), result });
  return result;
}
