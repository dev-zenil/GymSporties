"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";

export interface StaffUser {
  id: string;
  username: string;
  full_name: string;
  mobile: string;
  is_owner: boolean;
  permissions: string[];
}

export function useStaffAuth() {
  const [staff, setStaff] = useState<StaffUser | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const data = await apiFetch<StaffUser>("/api/staff/me");
      setStaff(data);
    } catch {
      setStaff(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    apiFetch<StaffUser>("/api/staff/me")
      .then((data) => {
        if (!cancelled) setStaff(data);
      })
      .catch(() => {
        if (!cancelled) setStaff(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const logout = useCallback(async () => {
    await apiFetch("/api/auth/logout", { method: "POST" });
    setStaff(null);
  }, []);

  const hasPerm = useCallback(
    (key: string) => Boolean(staff && (staff.is_owner || staff.permissions.includes(key))),
    [staff]
  );

  return { staff, loading, refresh, logout, hasPerm };
}
