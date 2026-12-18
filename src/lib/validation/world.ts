import { z } from "zod";

export const StockSymbolSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(
    /^[A-Z0-9.^=-]{1,12}$/,
    "Stock ticker must be 1-12 alphanumeric characters (or . ^ = -)."
  );

export const CityQuerySchema = z
  .string()
  .trim()
  .min(2, "City name must be at least 2 characters.")
  .max(80, "City name cannot exceed 80 characters.");

export const CurrencyCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, "Currency code must be a 3-letter ISO code (e.g., USD, EUR, PKR).");

export const CryptoCoinSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9-]{2,40}$/, "Coin ID must be lowercase alphanumeric/hyphens (e.g., bitcoin, ethereum).");

export const PublicApisQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  category: z.string().trim().max(80).optional(),
  authFree: z.boolean().optional(),
  httpsOnly: z.boolean().optional(),
  limit: z.number().int().min(1).max(50).optional(),
});

export const BriefingQuerySchema = z.object({
  city: CityQuerySchema.optional(),
  tickers: z.array(StockSymbolSchema).max(5).optional(),
  newsTopic: z.string().trim().max(60).optional(),
});
