"use client";

import { useState } from "react";
import { KeyRound, ShieldCheck } from "lucide-react";
import { apiFetch } from "@/lib/api";

export function StaffLoginCard({
  title,
  onSuccess,
}: {
  title: string;
  onSuccess: () => void;
}) {
  const [mode, setMode] = useState<"PASSWORD" | "OTP">("PASSWORD");
  const [username, setUsername] = useState("owner");
  const [password, setPassword] = useState("owner1234");
  const [mfaChallenge, setMfaChallenge] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState("");

  const [mobile, setMobile] = useState("+919900022222");
  const [otpRequested, setOtpRequested] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [sandboxOtp, setSandboxOtp] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{ mfa_required: boolean; challenge_token?: string }>(
        "/api/staff/login",
        {
          method: "POST",
          body: JSON.stringify({ username, password }),
        }
      );
      if (res.mfa_required && res.challenge_token) {
        setMfaChallenge(res.challenge_token);
      } else {
        onSuccess();
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setBusy(false);
    }
  };

  const handleMfaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiFetch("/api/staff/mfa/verify", {
        method: "POST",
        body: JSON.stringify({ challenge_token: mfaChallenge, code: mfaCode }),
      });
      onSuccess();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "MFA verification failed");
    } finally {
      setBusy(false);
    }
  };

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{ sandbox_otp?: string }>("/api/auth/otp/request", {
        method: "POST",
        body: JSON.stringify({ mobile, purpose: "STAFF_LOGIN", channel: "SMS" }),
      });
      setSandboxOtp(res.sandbox_otp ?? null);
      if (res.sandbox_otp) setOtpCode(res.sandbox_otp);
      setOtpRequested(true);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "OTP request failed");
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
        body: JSON.stringify({ mobile, code: otpCode, purpose: "STAFF_LOGIN" }),
      });
      onSuccess();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "OTP login failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--gs-background)] p-4">
      <div className="w-full max-w-md rounded-[8px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] p-6 space-y-5">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--gs-primary)]">
            <ShieldCheck className="w-4 h-4" />
            <span>Staff Authentication</span>
          </div>
          <h1 className="font-display text-xl font-bold">{title}</h1>
          <p className="text-xs text-[var(--gs-on-surface-variant)]">
            Demo accounts: <code className="font-mono-num">owner / owner1234</code> or{" "}
            <code className="font-mono-num">rohan / cashier1234</code>
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              setMode("PASSWORD");
              setError(null);
            }}
            className={`py-2 rounded-[6px] text-xs font-semibold border ${
              mode === "PASSWORD"
                ? "bg-[var(--gs-primary)] text-[var(--gs-on-primary)] border-[var(--gs-primary)]"
                : "bg-[var(--gs-surface-low)] border-[var(--gs-outline-variant)]"
            }`}
          >
            Username + Password
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("OTP");
              setError(null);
            }}
            className={`py-2 rounded-[6px] text-xs font-semibold border ${
              mode === "OTP"
                ? "bg-[var(--gs-primary)] text-[var(--gs-on-primary)] border-[var(--gs-primary)]"
                : "bg-[var(--gs-surface-low)] border-[var(--gs-outline-variant)]"
            }`}
          >
            Mobile OTP
          </button>
        </div>

        {mode === "PASSWORD" ? (
          mfaChallenge ? (
            <form onSubmit={handleMfaSubmit} className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold">Authenticator TOTP Code</label>
                <input
                  type="text"
                  required
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value)}
                  className="w-full px-3 py-2 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num"
                />
              </div>
              {error && <p className="text-xs text-[var(--gs-error)]">{error}</p>}
              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 rounded-[6px] bg-[var(--gs-primary)] text-[var(--gs-on-primary)] text-sm font-semibold"
              >
                Verify MFA
              </button>
            </form>
          ) : (
            <form onSubmit={handlePasswordSubmit} className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold">Username</label>
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full px-3 py-2 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] text-sm"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold">Password</label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3 py-2 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] text-sm"
                />
              </div>
              {error && <p className="text-xs text-[var(--gs-error)]">{error}</p>}
              <button
                type="submit"
                disabled={busy}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-[6px] bg-[var(--gs-primary)] text-[var(--gs-on-primary)] text-sm font-semibold"
              >
                <KeyRound className="w-4 h-4" />
                <span>{busy ? "Signing in..." : "Sign in"}</span>
              </button>
            </form>
          )
        ) : !otpRequested ? (
          <form onSubmit={handleRequestOtp} className="space-y-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold">Staff Mobile Number</label>
              <input
                type="tel"
                required
                value={mobile}
                onChange={(e) => setMobile(e.target.value)}
                className="w-full px-3 py-2 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num text-sm"
              />
            </div>
            {error && <p className="text-xs text-[var(--gs-error)]">{error}</p>}
            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 rounded-[6px] bg-[var(--gs-primary)] text-[var(--gs-on-primary)] text-sm font-semibold"
            >
              Send Staff OTP
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerifyOtp} className="space-y-3">
            {sandboxOtp && (
              <div className="p-2.5 rounded-[6px] border border-[var(--gs-primary)] bg-[var(--gs-surface-low)] text-xs">
                Sandbox OTP: <strong className="font-mono-num">{sandboxOtp}</strong>
              </div>
            )}
            <div className="space-y-1">
              <label className="text-xs font-semibold">OTP Code</label>
              <input
                type="text"
                required
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value)}
                className="w-full px-3 py-2 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num"
              />
            </div>
            {error && <p className="text-xs text-[var(--gs-error)]">{error}</p>}
            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 rounded-[6px] bg-[var(--gs-primary)] text-[var(--gs-on-primary)] text-sm font-semibold"
            >
              Verify Staff OTP
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
