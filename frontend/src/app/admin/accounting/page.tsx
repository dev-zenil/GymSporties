"use client";

import { AdminShell } from "@/components/admin/admin-shell";
import { AccountingTab } from "@/components/admin/finance-tabs";

export default function AdminAccountingPage() {
  return (
    <AdminShell title="Cashbook & Expenses">
      <AccountingTab />
    </AdminShell>
  );
}
