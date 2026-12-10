"use client";

import { AdminShell } from "@/components/admin/admin-shell";
import { MembershipsAdminTab } from "@/components/admin/finance-tabs";

export default function AdminMembershipsPage() {
  return (
    <AdminShell title="Memberships & Coupons">
      <MembershipsAdminTab />
    </AdminShell>
  );
}
