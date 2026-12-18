"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  CloudSun,
  ExternalLink,
  Globe,
  Newspaper,
  RefreshCw,
  Search,
  TrendingUp,
  Volume2,
  X,
} from "lucide-react";
import type { DailyBriefingResult } from "@/lib/briefing/generator";
import type { PublicApiEntry } from "@/lib/publicApis/catalog";
import type { StockQuoteResult } from "@/lib/world/connectors";

interface WorldBriefingDrawerProps {
  open: boolean;
  onClose: () => void;
  onSpeakBriefing?: (text: string) => void;
  ttsConfigured?: boolean;
}

type DrawerTab = "briefing" | "markets" | "catalog";

export function WorldBriefingDrawer({
  open,
  onClose,
  onSpeakBriefing,
  ttsConfigured = false,
}: WorldBriefingDrawerProps) {
  const [tab, setTab] = useState<DrawerTab>("briefing");

  // Daily Briefing state
  const [city, setCity] = useState("Karachi");
  const [briefing, setBriefing] = useState<DailyBriefingResult | null>(null);
  const [briefingLoading, setBriefingLoading] = useState(false);
  const [briefingError, setBriefingError] = useState<string | null>(null);

  // Stock Lookup state
  const [ticker, setTicker] = useState("AAPL");
  const [quote, setQuote] = useState<StockQuoteResult | null>(null);
  const [stockLoading, setStockLoading] = useState(false);
  const [stockError, setStockError] = useState<string | null>(null);

  // Public APIs Catalog state
  const [apiQuery, setApiQuery] = useState("");
  const [apiCategory, setApiCategory] = useState("");
  const [authFreeOnly, setAuthFreeOnly] = useState(true);
  const [catalogEntries, setCatalogEntries] = useState<PublicApiEntry[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [catalogSource, setCatalogSource] = useState<string>("");
  const [catalogTotal, setCatalogTotal] = useState<number>(0);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  const loadBriefing = useCallback(async (targetCity: string) => {
    setBriefingLoading(true);
    setBriefingError(null);
    try {
      const res = await fetch(
        `/api/briefing?city=${encodeURIComponent(targetCity.trim() || "Karachi")}`
      );
      const data = (await res.json()) as {
        briefing?: DailyBriefingResult;
        error?: string;
      };
      if (!res.ok || !data.briefing) {
        throw new Error(data.error || "Failed to generate daily briefing.");
      }
      setBriefing(data.briefing);
    } catch (err) {
      setBriefingError(
        err instanceof Error ? err.message : "Failed to load daily briefing."
      );
    } finally {
      setBriefingLoading(false);
    }
  }, []);

  const loadStock = useCallback(async (symbol: string) => {
    const clean = symbol.trim().toUpperCase();
    if (!clean) return;
    setStockLoading(true);
    setStockError(null);
    try {
      const res = await fetch(`/api/stocks?symbol=${encodeURIComponent(clean)}`);
      const data = (await res.json()) as {
        quote?: StockQuoteResult;
        error?: string;
      };
      if (!res.ok || !data.quote) {
        throw new Error(data.error || "Unable to fetch stock quote.");
      }
      setQuote(data.quote);
    } catch (err) {
      setStockError(
        err instanceof Error ? err.message : "Stock lookup failed."
      );
    } finally {
      setStockLoading(false);
    }
  }, []);

  const loadCatalog = useCallback(async () => {
    setCatalogLoading(true);
    setCatalogError(null);
    try {
      const params = new URLSearchParams();
      if (apiQuery.trim()) params.set("q", apiQuery.trim());
      if (apiCategory) params.set("category", apiCategory);
      if (authFreeOnly) params.set("authFree", "true");
      params.set("limit", "25");

      const res = await fetch(`/api/public-apis?${params.toString()}`);
      const data = (await res.json()) as {
        source?: string;
        totalCatalogEntries?: number;
        categories?: string[];
        results?: PublicApiEntry[];
        error?: string;
      };

      if (!res.ok) {
        throw new Error(data.error || "Failed to load public-apis catalog.");
      }
      setCatalogSource(data.source ?? "fallback");
      setCatalogTotal(data.totalCatalogEntries ?? 0);
      setCategories(data.categories ?? []);
      setCatalogEntries(data.results ?? []);
    } catch (err) {
      setCatalogError(
        err instanceof Error ? err.message : "Failed to search public APIs."
      );
    } finally {
      setCatalogLoading(false);
    }
  }, [apiQuery, apiCategory, authFreeOnly]);

  useEffect(() => {
    if (!open) return;
    if (tab === "briefing" && !briefing && !briefingLoading) {
      void loadBriefing(city);
    } else if (tab === "markets" && !quote && !stockLoading) {
      void loadStock(ticker);
    } else if (tab === "catalog" && catalogEntries.length === 0 && !catalogLoading) {
      void loadCatalog();
    }
  }, [
    open,
    tab,
    briefing,
    briefingLoading,
    city,
    loadBriefing,
    quote,
    stockLoading,
    ticker,
    loadStock,
    catalogEntries.length,
    catalogLoading,
    loadCatalog,
  ]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/75 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="World Data, Stocks, and Daily Briefing"
    >
      <div className="flex h-full w-full max-w-2xl flex-col border-l border-red-500/25 bg-[#08090e] shadow-[0_0_60px_rgba(0,0,0,0.85)]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-red-500/20 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Globe className="h-5 w-5 text-red-400" />
            <div>
              <h2
                className="text-sm font-semibold tracking-[0.2em] text-zinc-100 uppercase"
                style={{ fontFamily: "var(--font-orbitron)" }}
              >
                World &amp; Briefing Hub
              </h2>
              <p className="font-mono text-[10px] text-zinc-400 uppercase">
                public-apis/public-apis • Stocks • Weather • Headlines
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close world and briefing hub"
            className="rounded-lg border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-400 hover:border-red-500/40 hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex gap-2 border-b border-zinc-800/80 px-5 py-3">
          {(
            [
              { id: "briefing", label: "Daily Briefing", icon: Newspaper },
              { id: "markets", label: "Stocks (Info)", icon: TrendingUp },
              { id: "catalog", label: "Public APIs", icon: Globe },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                  active
                    ? "border-red-500/60 bg-red-950/40 text-red-200"
                    : "border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="ultron-scroll flex-1 space-y-4 overflow-y-auto p-5">
          {tab === "briefing" && (
            <>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void loadBriefing(city);
                }}
                className="flex flex-wrap items-center gap-2"
              >
                <input
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="City for weather (e.g. Karachi)"
                  className="flex-1 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder-zinc-600 focus:border-red-500 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={briefingLoading}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-red-500 disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${briefingLoading ? "animate-spin" : ""}`}
                  />
                  <span>{briefingLoading ? "Syncing..." : "Refresh"}</span>
                </button>
                {briefing && onSpeakBriefing && (
                  <button
                    type="button"
                    disabled={!ttsConfigured}
                    onClick={() => onSpeakBriefing(briefing.spokenSummary)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/40 bg-red-950/30 px-3 py-2 text-xs text-red-200 hover:border-red-500/60 disabled:opacity-40"
                  >
                    <Volume2 className="h-3.5 w-3.5" />
                    <span>Read Aloud</span>
                  </button>
                )}
              </form>

              {briefingError && (
                <div className="rounded-xl border border-amber-500/35 bg-amber-950/30 p-3 text-xs text-amber-200">
                  {briefingError}
                </div>
              )}

              {briefing && (
                <div className="space-y-4">
                  {/* Weather */}
                  <div className="rounded-xl border border-zinc-800 bg-zinc-950/80 p-4">
                    <div className="flex items-center gap-2 font-mono text-[11px] text-red-400 uppercase">
                      <CloudSun className="h-4 w-4" />
                      <span>Weather • {briefing.city}</span>
                    </div>
                    {briefing.weather ? (
                      <div className="mt-2 flex flex-wrap items-baseline justify-between gap-2">
                        <div>
                          <p className="text-xl font-semibold text-zinc-100">
                            {briefing.weather.temperatureC}°C{" "}
                            <span className="text-sm font-normal text-zinc-400">
                              • {briefing.weather.condition}
                            </span>
                          </p>
                          <p className="mt-1 font-mono text-[11px] text-zinc-400">
                            {briefing.weather.location}, {briefing.weather.country} •
                            Wind {briefing.weather.windSpeedKmh} km/h
                            {briefing.weather.highC !== null &&
                              ` • H: ${briefing.weather.highC}° L: ${briefing.weather.lowC}°`}
                          </p>
                        </div>
                      </div>
                    ) : (
                      <p className="mt-2 text-xs text-zinc-400">
                        {briefing.weatherError || "Weather unavailable."}
                      </p>
                    )}
                  </div>

                  {/* Stocks Snapshot */}
                  <div className="rounded-xl border border-zinc-800 bg-zinc-950/80 p-4">
                    <p className="font-mono text-[11px] text-red-400 uppercase">
                      Market Watch (Informational Only)
                    </p>
                    {briefing.stocks.length > 0 ? (
                      <div className="mt-2 grid gap-2 sm:grid-cols-3">
                        {briefing.stocks.map((s) => (
                          <div
                            key={s.symbol}
                            className="rounded-lg border border-zinc-800/80 bg-black/50 p-2.5"
                          >
                            <div className="flex items-center justify-between font-mono text-xs">
                              <span className="font-semibold text-zinc-100">
                                {s.symbol}
                              </span>
                              <span
                                className={
                                  (s.changePercent ?? 0) >= 0
                                    ? "text-emerald-400"
                                    : "text-red-400"
                                }
                              >
                                {s.changePercent !== null
                                  ? `${s.changePercent >= 0 ? "+" : ""}${s.changePercent}%`
                                  : "--"}
                              </span>
                            </div>
                            <p className="mt-1 font-mono text-sm text-zinc-200">
                              {s.price} {s.currency}
                            </p>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="mt-2 text-xs text-zinc-400">
                        Stock quotes temporarily unavailable.
                      </p>
                    )}
                    <p className="mt-2 font-mono text-[10px] text-zinc-500">
                      {briefing.stockDisclaimer}
                    </p>
                  </div>

                  {/* Headlines */}
                  <div className="rounded-xl border border-zinc-800 bg-zinc-950/80 p-4">
                    <p className="font-mono text-[11px] text-red-400 uppercase">
                      World &amp; Tech Headlines
                    </p>
                    <ul className="mt-2 space-y-2">
                      {briefing.headlines.map((item, idx) => (
                        <li
                          key={`${item.url}-${idx}`}
                          className="flex items-start justify-between gap-2 text-xs"
                        >
                          <a
                            href={item.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-zinc-200 hover:text-red-300"
                          >
                            {item.title}
                          </a>
                          <ExternalLink className="mt-0.5 h-3 w-3 shrink-0 text-zinc-500" />
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* Calendar & Memories */}
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="rounded-xl border border-zinc-800 bg-zinc-950/80 p-3.5">
                      <p className="font-mono text-[11px] text-red-400 uppercase">
                        Calendar (Next 24h)
                      </p>
                      {briefing.calendar.connected ? (
                        briefing.calendar.events.length > 0 ? (
                          <ul className="mt-2 space-y-1.5 text-xs text-zinc-300">
                            {briefing.calendar.events.map((ev) => (
                              <li key={ev.id}>• {ev.title}</li>
                            ))}
                          </ul>
                        ) : (
                          <p className="mt-2 text-xs text-zinc-400">
                            No events scheduled.
                          </p>
                        )
                      ) : (
                        <p className="mt-2 text-xs text-zinc-400">
                          Calendar unavailable.
                        </p>
                      )}
                    </div>

                    <div className="rounded-xl border border-zinc-800 bg-zinc-950/80 p-3.5">
                      <p className="font-mono text-[11px] text-red-400 uppercase">
                        Active Memories ({briefing.memories.length})
                      </p>
                      {briefing.memories.length > 0 ? (
                        <ul className="mt-2 space-y-1.5 text-xs text-zinc-300">
                          {briefing.memories.map((m) => (
                            <li key={m.id}>• {m.content}</li>
                          ))}
                        </ul>
                      ) : (
                        <p className="mt-2 text-xs text-zinc-400">
                          No stored memories yet.
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </>
          )}

          {tab === "markets" && (
            <div className="space-y-4">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void loadStock(ticker);
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={ticker}
                  onChange={(e) => setTicker(e.target.value.toUpperCase())}
                  placeholder="Enter ticker (e.g. AAPL, NVDA, TSLA)"
                  maxLength={12}
                  className="flex-1 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-xs text-zinc-100 uppercase focus:border-red-500 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={stockLoading || !ticker.trim()}
                  className="rounded-xl bg-red-600 px-4 py-2 text-xs font-medium text-white hover:bg-red-500 disabled:opacity-50"
                >
                  {stockLoading ? "Fetching..." : "Lookup"}
                </button>
              </form>

              {stockError && (
                <div className="rounded-xl border border-amber-500/35 bg-amber-950/30 p-3 text-xs text-amber-200">
                  {stockError}
                </div>
              )}

              {quote && (
                <div className="rounded-xl border border-red-500/25 bg-zinc-950/85 p-4">
                  <div className="flex items-start justify-between">
                    <div>
                      <p className="font-mono text-xs text-red-400">
                        {quote.symbol} • {quote.exchange}
                      </p>
                      <h3 className="mt-0.5 text-base font-semibold text-zinc-100">
                        {quote.shortName}
                      </h3>
                    </div>
                    <div className="text-right font-mono">
                      <p className="text-xl font-bold text-zinc-100">
                        {quote.price} {quote.currency}
                      </p>
                      {quote.change !== null && quote.changePercent !== null && (
                        <p
                          className={`text-xs ${
                            quote.change >= 0 ? "text-emerald-400" : "text-red-400"
                          }`}
                        >
                          {quote.change >= 0 ? "+" : ""}
                          {quote.change} ({quote.changePercent}%)
                        </p>
                      )}
                    </div>
                  </div>
                  <p className="mt-3 rounded-lg border border-zinc-800 bg-black/50 p-2.5 font-mono text-[10px] text-zinc-400">
                    {quote.disclaimer}
                  </p>
                </div>
              )}
            </div>
          )}

          {tab === "catalog" && (
            <div className="space-y-4">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void loadCatalog();
                }}
                className="space-y-2.5"
              >
                <div className="flex gap-2">
                  <div className="flex flex-1 items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2">
                    <Search className="h-3.5 w-3.5 text-zinc-500" />
                    <input
                      type="text"
                      value={apiQuery}
                      onChange={(e) => setApiQuery(e.target.value)}
                      placeholder="Search github.com/public-apis/public-apis..."
                      className="w-full bg-transparent text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={catalogLoading}
                    className="rounded-xl bg-red-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-red-500 disabled:opacity-50"
                  >
                    {catalogLoading ? "..." : "Search"}
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={apiCategory}
                    onChange={(e) => setApiCategory(e.target.value)}
                    className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200"
                  >
                    <option value="">All Categories</option>
                    {categories.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>

                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-zinc-300">
                    <input
                      type="checkbox"
                      checked={authFreeOnly}
                      onChange={(e) => setAuthFreeOnly(e.target.checked)}
                      className="accent-red-500"
                    />
                    <span>No API Key Required (Auth: No)</span>
                  </label>

                  {catalogTotal > 0 && (
                    <span className="ml-auto font-mono text-[10px] text-zinc-500 uppercase">
                      {catalogTotal} APIs ({catalogSource})
                    </span>
                  )}
                </div>
              </form>

              {catalogError && (
                <div className="rounded-xl border border-amber-500/35 bg-amber-950/30 p-3 text-xs text-amber-200">
                  {catalogError}
                </div>
              )}

              <div className="space-y-2">
                {catalogEntries.map((entry) => (
                  <div
                    key={`${entry.category}-${entry.name}-${entry.url}`}
                    className="rounded-xl border border-zinc-800 bg-zinc-950/85 p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <a
                          href={entry.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-sm font-medium text-red-300 hover:text-red-200"
                        >
                          <span>{entry.name}</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                        <p className="mt-0.5 text-xs text-zinc-300">
                          {entry.description}
                        </p>
                      </div>
                      <span className="shrink-0 rounded-md border border-zinc-700 bg-zinc-900 px-2 py-0.5 font-mono text-[10px] text-zinc-300">
                        {entry.category}
                      </span>
                    </div>
                    <div className="mt-2 flex gap-3 font-mono text-[10px] text-zinc-500">
                      <span>Auth: {entry.auth}</span>
                      <span>HTTPS: {entry.https ? "Yes" : "No"}</span>
                      <span>CORS: {entry.cors}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
