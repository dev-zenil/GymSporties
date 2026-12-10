"use client";

import { AdminShell } from "@/components/admin/admin-shell";
import { SettingsTab } from "@/components/admin/settings-reports-tabs";

export default function AdminSettingsPage() {
  return (
    <AdminShell title="Settings, Users & RBAC">
      <SettingsTab />
    </AdminShell>
  );
}
