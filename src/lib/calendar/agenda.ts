import {
  fetchPublicHolidays,
  getHolidayCountrySetting,
  type FetchLike,
} from "@/lib/calendar/holidays";
import { listLocalEvents } from "@/lib/calendar/store";

export interface AgendaEvent {
  id: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  kind: "event" | "holiday";
  location: string | null;
  description: string | null;
  source: string;
}

export interface CalendarAgendaOptions {
  timeMin?: string;
  timeMax?: string;
  maxResults?: number;
  query?: string;
}

export interface CalendarAgendaResult {
  timeMin: string;
  timeMax: string;
  holidayCountry: string;
  events: AgendaEvent[];
  note?: string;
}

export async function listCalendarAgenda(
  userId: string,
  options: CalendarAgendaOptions = {},
  fetchFn: FetchLike = fetch
): Promise<CalendarAgendaResult> {
  const limit = Math.min(Math.max(options.maxResults ?? 10, 1), 50);
  const timeMin = options.timeMin ?? new Date().toISOString();
  const timeMax =
    options.timeMax ??
    new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const query = options.query?.trim().toLowerCase() ?? "";

  const minDate = timeMin.slice(0, 10);
  const maxDate = timeMax.slice(0, 10);
  const startYear = Number(minDate.slice(0, 4)) || new Date().getFullYear();
  const endYear = Number(maxDate.slice(0, 4)) || startYear;
  const years: number[] = [];
  for (let year = startYear; year <= endYear; year++) years.push(year);

  const holidayCountry = getHolidayCountrySetting();

  const [localEvents, holidayResults] = await Promise.all([
    listLocalEvents(userId, {
      timeMin,
      timeMax,
      query: options.query,
      maxResults: limit,
    }),
    Promise.all(
      years.map((year) =>
        fetchPublicHolidays(year, fetchFn, holidayCountry).catch(() => null)
      )
    ),
  ]);

  const holidayEvents: AgendaEvent[] = holidayResults
    .flatMap((result) => result?.holidays ?? [])
    .filter((holiday) => holiday.date >= minDate && holiday.date <= maxDate)
    .filter(
      (holiday) =>
        !query ||
        holiday.name.toLowerCase().includes(query) ||
        holiday.kind.toLowerCase().includes(query)
    )
    .map((holiday) => ({
      id: `holiday-${holiday.date}-${holiday.name}`,
      title: holiday.name,
      start: `${holiday.date}T00:00:00`,
      end: `${holiday.date}T23:59:59`,
      allDay: true,
      kind: "holiday" as const,
      location: null,
      description: holiday.note,
      source: "the-calendar.net (public-apis Calendar)",
    }));

  const localAgenda: AgendaEvent[] = localEvents.map((event) => ({
    id: event.id,
    title: event.title,
    start: event.start,
    end: event.end,
    allDay: false,
    kind: "event" as const,
    location: event.location,
    description: event.description,
    source: "ULTRON local calendar",
  }));

  const events = [...localAgenda, ...holidayEvents]
    .sort((a, b) => a.start.localeCompare(b.start))
    .slice(0, limit);

  const holidaysAvailable = holidayResults.some(
    (result) => result && result.source !== "unavailable"
  );

  return {
    timeMin,
    timeMax,
    holidayCountry,
    events,
    ...(holidaysAvailable
      ? {}
      : {
          note: "Public holidays source is temporarily unavailable; local calendar events are still shown.",
        }),
  };
}
