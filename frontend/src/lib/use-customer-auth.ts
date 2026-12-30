"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";

export interface CustomerProfile {
  id: string;
  mobile: string;
  full_name: string | null;
  email: string | null;
  date_of_birth: string | null;
  height_cm: number | null;
  weight_kg: number | null;
  whatsapp_opt_in: boolean;
  allow_profile_edit?: boolean;
  store_credit_paise: number;
  outstanding_dues_paise: number;
  addresses: Array<{
    id: string;
    label: string;
    line1: string;
    line2?: string | null;
    city: string;
    state: string;
    pincode: string;
    is_default: boolean;
  }>;
}

export function useCustomerAuth() {
  const [profile, setProfile] = useState<CustomerProfile | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const data = await apiFetch<CustomerProfile>("/api/me/profile");
      setProfile(data);
    } catch {
      setProfile(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    apiFetch<CustomerProfile>("/api/me/profile")
      .then((data) => {
        if (!cancelled) setProfile(data);
      })
      .catch(() => {
        if (!cancelled) setProfile(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onAuthChange = () => {
      void refresh();
    };
    window.addEventListener("gs:customer-auth", onAuthChange);
    return () => window.removeEventListener("gs:customer-auth", onAuthChange);
  }, [refresh]);

  const logout = useCallback(async () => {
    await apiFetch("/api/auth/logout", { method: "POST" });
    setProfile(null);
  }, []);

  return { profile, loading, refresh, logout };
}
