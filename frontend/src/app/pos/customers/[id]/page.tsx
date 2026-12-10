"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, LogOut, Moon, Sun } from "lucide-react";
import { StaffCustomerProfileView } from "@/components/staff-customer-profile";
import { StaffLoginCard } from "@/components/staff-login-card";
import { useTheme } from "@/components/theme-provider";
import { useStaffAuth } from "@/lib/use-staff-auth";

export default function PosCustomerProfilePage() {
  const params = useParams<{ id: string }>();
  const { staff, loading, refresh, logout, hasPerm } = useStaffAuth();
  const { theme, toggleTheme } = useTheme();

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center text-sm">Loading POS Profile...</div>;
  }
  if (!staff) {
    return <StaffLoginCard title="Gym Sporties POS Customer Profile" onSuccess={refresh} />;
  }
  if (!hasPerm("pos.sale.create") && !hasPerm("customers.view")) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-sm font-semibold text-[var(--gs-error)]">
          Missing permission (`pos.sale.create` or `customers.view`) to view customer profiles.
        </p>
        <Link
          href="/pos"
          className="px-4 py-2 rounded-[6px] bg-[var(--gs-primary)] text-[var(--gs-on-primary)] text-xs font-semibold"
        >
          Return to POS
        </Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[var(--gs-background)] text-[var(--gs-on-background)]">
      {/* Dedicated POS Header (no Admin sidebar/redirect) */}
      <header className="min-h-14 py-2 px-4 border-b border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href="/pos"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] text-xs font-semibold hover:bg-[var(--gs-surface-container)]"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to POS Terminal</span>
          </Link>
          <span className="font-display font-bold text-sm sm:text-base truncate">
            POS Customer Profile
          </span>
          <span className="hidden md:inline text-xs text-[var(--gs-on-surface-variant)]">
            Staff: {staff.full_name}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Toggle theme"
            className="p-1.5 rounded-[6px] border border-[var(--gs-outline-variant)]"
          >
            {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={logout}
            title="Sign out"
            className="p-1.5 rounded-[6px] border border-[var(--gs-outline-variant)] hover:text-[var(--gs-error)]"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      <main className="flex-1 p-4 sm:p-6 max-w-5xl w-full mx-auto">
        {params?.id && (
          <StaffCustomerProfileView
            apiUrl={`/api/pos/customers/${params.id}/profile`}
            primaryActionHref="/pos"
            primaryActionLabel="Return to POS Terminal"
          />
        )}
      </main>
    </div>
  );
}
