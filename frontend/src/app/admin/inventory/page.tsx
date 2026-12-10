"use client";

import { AdminShell } from "@/components/admin/admin-shell";
import { InventoryTab } from "@/components/admin/inventory-tab";

export default function AdminInventoryPage() {
  return (
    <AdminShell title="Inventory & Batches">
      <InventoryTab />
    </AdminShell>
  );
}
