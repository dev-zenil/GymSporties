"use client";

import { AdminShell } from "@/components/admin/admin-shell";
import { RewardsAdminTab } from "@/components/admin/finance-tabs";

export default function AdminRewardsPage() {
  return (
    <AdminShell title="Loyalty & Milestone Rules">
      <RewardsAdminTab />
    </AdminShell>
  );
}
