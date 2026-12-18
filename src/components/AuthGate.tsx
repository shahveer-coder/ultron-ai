"use client";

import React, { useState } from "react";
import { AlertTriangle, KeyRound, Lock, ShieldCheck } from "lucide-react";

interface AuthGateProps {
  configured: boolean;
  configError?: string | null;
  onAuthenticated: (expiresAt: string) => void;
}

export function AuthGate({
  configured,
  configError,
  onAuthenticated,
}: AuthGateProps) {
  const [passcode, setPasscode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!passcode || submitting) return;
    setSubmitting(true);
    setError(null);

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ passcode }),
      });

      const data = (await res.json()) as {
        authenticated?: boolean;
        expiresAt?: string;
        error?: string;
        remainingAttempts?: number;
      };

      if (!res.ok || !data.authenticated) {
        const suffix =
          typeof data.remainingAttempts === "number"
            ? ` (${data.remainingAttempts} attempts remaining)`
            : "";
        throw new Error((data.error || "Authentication failed.") + suffix);
      }

      setPasscode("");
      onAuthenticated(data.expiresAt ?? "");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to verify passcode."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section
      aria-label="Operator authentication"
      className="flex h-full items-center justify-center rounded-2xl border border-red-500/25 bg-[#0a0b10]/90 p-6 shadow-[0_0_50px_rgba(0,0,0,0.7)] backdrop-blur-md"
    >
      <div className="w-full max-w-md space-y-5 rounded-2xl border border-red-500/20 bg-black/55 p-6">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-red-500/40 bg-red-500/10 text-red-400">
            <Lock className="h-5 w-5" />
          </div>
          <div>
            <h2
              className="text-sm font-semibold tracking-[0.2em] text-zinc-100 uppercase"
              style={{ fontFamily: "var(--font-orbitron)" }}
            >
              Operator Clearance
            </h2>
            <p className="font-mono text-[11px] text-zinc-400">
              Encrypted HttpOnly Session Required
            </p>
          </div>
        </div>

        {!configured && (
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/35 bg-amber-950/30 p-3 text-xs text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <div>
              <p className="font-medium">Security configuration incomplete</p>
              <p className="mt-1 text-amber-200/80">
                {configError ||
                  "Set ULTRON_OPERATOR_PASSCODE and SESSION_SECRET (32+ chars) in .env.local."}
              </p>
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="operator-passcode"
              className="mb-1.5 block font-mono text-[11px] tracking-wider text-zinc-400 uppercase"
            >
              Operator Passcode
            </label>
            <div className="flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2.5 focus-within:border-red-500/60">
              <KeyRound className="h-4 w-4 text-red-400" />
              <input
                id="operator-passcode"
                type="password"
                autoComplete="current-password"
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="Enter ULTRON_OPERATOR_PASSCODE"
                disabled={submitting || !configured}
                className="w-full bg-transparent text-sm text-zinc-100 placeholder-zinc-600 focus:outline-none disabled:opacity-50"
              />
            </div>
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-lg border border-red-500/35 bg-red-950/35 px-3 py-2 text-xs text-red-200"
            >
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting || !configured || !passcode}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-xs font-semibold tracking-[0.18em] text-white uppercase shadow-[0_0_20px_rgba(255,30,56,0.4)] transition hover:bg-red-500 disabled:cursor-not-allowed disabled:bg-zinc-800 disabled:text-zinc-500 disabled:shadow-none"
          >
            <ShieldCheck className="h-4 w-4" />
            <span>{submitting ? "Verifying..." : "Authenticate"}</span>
          </button>
        </form>
      </div>
    </section>
  );
}
