"use client";

import { AdminShell } from "@/components/admin/admin-shell";
import { ReportsTab } from "@/components/admin/settings-reports-tabs";

export default function AdminReportsPage() {
  return (
    <AdminShell title="Logs, Sales & Stock Reports">
      <ReportsTab />
    </AdminShell>
  );
}
