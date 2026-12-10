"use client";

import { AdminShell } from "@/components/admin/admin-shell";
import { PurchasesTab } from "@/components/admin/purchases-tab";

export default function AdminPurchasesPage() {
  return (
    <AdminShell title="Purchases & Suppliers">
      <PurchasesTab />
    </AdminShell>
  );
}
