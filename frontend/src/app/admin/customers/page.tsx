"use client";

import { AdminShell } from "@/components/admin/admin-shell";
import { CustomersTab } from "@/components/admin/finance-tabs";

export default function AdminCustomersPage() {
  return (
    <AdminShell title="Customers & Credit Receivables">
      <CustomersTab />
    </AdminShell>
  );
}
