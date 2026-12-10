"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { MessageSquare, Phone, ShieldCheck } from "lucide-react";
import { StorefrontShell } from "@/components/storefront-shell";
import { apiFetch } from "@/lib/api";

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextUrl = searchParams.get("next") || "/";

  const [mobile, setMobile] = useState("+91 98765 43210");
  const [channel, setChannel] = useState<"SMS" | "WHATSAPP">("WHATSAPP");
  const [step, setStep] = useState<"REQUEST" | "VERIFY">("REQUEST");
  const [otp, setOtp] = useState("");
  const [fullName, setFullName] = useState("");
  const [sandboxOtp, setSandboxOtp] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{ ok: boolean; sandbox_otp?: string }>("/api/auth/otp/request", {
        method: "POST",
        body: JSON.stringify({ mobile, purpose: "CUSTOMER_LOGIN", channel }),
      });
      setSandboxOtp(res.sandbox_otp ?? null);
      if (res.sandbox_otp) setOtp(res.sandbox_otp);
      setStep("VERIFY");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to send OTP");
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiFetch("/api/auth/otp/verify", {
        method: "POST",
        body: JSON.stringify({
          mobile,
          code: otp,
          purpose: "CUSTOMER_LOGIN",
          full_name: fullName.trim() || undefined,
        }),
      });
      router.push(nextUrl);
      router.refresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "OTP verification failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-md px-4 py-10">
      <div className="rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-6 space-y-5">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--gs-primary)]">
            <ShieldCheck className="w-4 h-4" />
            <span>Customer OTP Sign In</span>
          </div>
          <h1 className="font-display text-xl font-bold">Access your Gym Sporties account</h1>
          <p className="text-xs text-[var(--gs-on-surface-variant)]">
            Sync your saved store cart QR, member rate, invoices, and 365-day reward progress.
          </p>
        </div>

        {step === "REQUEST" ? (
          <form onSubmit={handleRequestOtp} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold">Mobile Number</label>
              <div className="relative">
                <Phone className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--gs-on-surface-variant)]" />
                <input
                  type="tel"
                  required
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                  placeholder="+91 98765 43210"
                  className="w-full pl-9 pr-3 py-2.5 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num text-sm"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold">OTP Channel</label>
              <div className="grid grid-cols-2 gap-2">
                {(["WHATSAPP", "SMS"] as const).map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => setChannel(ch)}
                    className={`py-2 px-3 rounded-[6px] border text-xs font-semibold flex items-center justify-center gap-1.5 ${
                      channel === ch
                        ? "border-[var(--gs-primary)] bg-[var(--gs-primary)] text-[var(--gs-on-primary)]"
                        : "border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]"
                    }`}
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>{ch}</span>
                  </button>
                ))}
              </div>
            </div>

            {error && (
              <p className="text-xs text-[var(--gs-error)] bg-[var(--gs-error-container)] p-2.5 rounded-[6px]">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 rounded-[6px] bg-[var(--gs-primary)] text-[var(--gs-on-primary)] text-sm font-semibold disabled:opacity-60"
            >
              {busy ? "Sending OTP..." : `Send OTP via ${channel}`}
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerifyOtp} className="space-y-4">
            {sandboxOtp && (
              <div className="p-3 rounded-[6px] border border-[var(--gs-primary)] bg-[var(--gs-surface-low)] text-xs space-y-1">
                <p className="font-semibold text-[var(--gs-primary)]">Sandbox Mode OTP</p>
                <p className="font-mono-num text-base font-bold tracking-widest">{sandboxOtp}</p>
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-xs font-semibold">Enter 6-digit OTP</label>
              <input
                type="text"
                required
                value={otp}
                onChange={(e) => setOtp(e.target.value)}
                className="w-full px-3 py-2.5 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num text-base tracking-widest"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold">Full Name (for new accounts)</label>
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Optional if already registered"
                className="w-full px-3 py-2 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] text-sm"
              />
            </div>

            {error && (
              <p className="text-xs text-[var(--gs-error)] bg-[var(--gs-error-container)] p-2.5 rounded-[6px]">
                {error}
              </p>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setStep("REQUEST")}
                className="px-4 py-2.5 rounded-[6px] border border-[var(--gs-outline-variant)] text-xs font-semibold"
              >
                Back
              </button>
              <button
                type="submit"
                disabled={busy}
                className="flex-1 py-2.5 rounded-[6px] bg-[var(--gs-primary)] text-[var(--gs-on-primary)] text-sm font-semibold disabled:opacity-60"
              >
                {busy ? "Verifying..." : "Verify & Continue"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <StorefrontShell>
      <Suspense fallback={<div className="p-8 text-sm">Loading...</div>}>
        <LoginContent />
      </Suspense>
    </StorefrontShell>
  );
}
