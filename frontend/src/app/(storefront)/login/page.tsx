"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, Phone, ShieldCheck, User } from "lucide-react";
import { StorefrontShell } from "@/components/storefront-shell";
import { apiFetch } from "@/lib/api";

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextUrl = searchParams.get("next") || "/";

  const [mobile, setMobile] = useState("");
  const [fullName, setFullName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiFetch("/api/auth/customer/direct-login", {
        method: "POST",
        body: JSON.stringify({
          mobile: mobile.trim(),
          full_name: fullName.trim() || null,
        }),
      });
      window.dispatchEvent(new Event("gs:storefront-counts"));
      router.push(nextUrl);
      router.refresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not sign in");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-md px-4 py-10 sm:py-16">
      <div className="rounded-[20px] border border-[#313030] bg-[#121212] p-6 sm:p-8 space-y-6">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-[#FFB70F]">
            <ShieldCheck className="w-4 h-4" />
            <span>Quick Member Access</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
            Access your GymSporties account
          </h1>
          <p className="text-xs text-[#ADABAA] leading-relaxed">
            Enter your mobile number and name to view your purchase progress tracker, invoices, and pickup cart.
          </p>
        </div>

        <form onSubmit={handleLogin} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-white">Mobile Number</label>
            <div className="relative">
              <Phone className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#ADABAA]" />
              <input
                type="tel"
                required
                value={mobile}
                onChange={(e) => setMobile(e.target.value)}
                placeholder="+91 98765 43210"
                className="w-full h-11 pl-10 pr-4 rounded-full border border-[#313030] bg-[#1C1B1B] font-mono-num text-sm text-white placeholder:text-[#ADABAA] focus:outline-none focus:border-[#FFB70F]"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-white">
              Full Name <span className="text-[#ADABAA] font-normal">(required for new accounts)</span>
            </label>
            <div className="relative">
              <User className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#ADABAA]" />
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g. Arjun Mehta"
                className="w-full h-11 pl-10 pr-4 rounded-full border border-[#313030] bg-[#1C1B1B] text-sm text-white placeholder:text-[#ADABAA] focus:outline-none focus:border-[#FFB70F]"
              />
            </div>
          </div>

          {error && (
            <p className="text-xs font-semibold text-[#FF5449] bg-[#FF5449]/10 border border-[#FF5449]/30 p-3 rounded-[12px]">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full h-11 rounded-full bg-[#FFB70F] text-black text-sm font-bold inline-flex items-center justify-center gap-2 hover:bg-[#E09F00] transition-colors disabled:opacity-60"
          >
            <span>{busy ? "Signing in..." : "Continue"}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <StorefrontShell>
      <Suspense fallback={<div className="p-8 text-sm text-[#ADABAA]">Loading...</div>}>
        <LoginContent />
      </Suspense>
    </StorefrontShell>
  );
}
