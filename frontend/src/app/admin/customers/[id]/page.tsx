"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { AdminShell } from "@/components/admin/admin-shell";
import { StaffCustomerProfileView } from "@/components/staff-customer-profile";

export default function AdminCustomerDetailPage() {
  const params = useParams<{ id: string }>();

  return (
    <AdminShell title="Staff Customer Profile">
      <div className="space-y-6">
        <div className="flex items-center justify-between gap-2">
          <Link
            href="/admin/customers"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--gs-on-surface-variant)] hover:text-[var(--gs-primary)]"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Customers</span>
          </Link>
          <Link
            href="/admin/sales"
            className="text-xs font-semibold text-[var(--gs-primary)] hover:underline"
          >
            Sales History →
          </Link>
        </div>

        {params?.id && (
          <StaffCustomerProfileView
            apiUrl={`/api/admin/customers/${params.id}`}
            primaryActionHref="/pos"
            primaryActionLabel="Bill in POS"
          />
        )}
      </div>
    </AdminShell>
  );
}
