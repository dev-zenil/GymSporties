# Gym Sporties — Supplement Store, POS & Admin Platform

Unified single-platform retail application implementing the Gym Sporties Master PRD v1.0 and Technical Retail Design System:

- **Customer Storefront (`/`, `/shop`, `/products/[slug]`, `/cart`, `/rewards`, `/profile`, `/login`)**: Mobile-first responsive catalogue with search, category & price filters, light/dark mode, prominent 365-day annual purchase-progress tracker, out-of-stock wishlist, persistent cart with scannable QR token, and OTP sign-in.
- **POS Billing Terminal (`/pos`)**: Barcode/SKU/name search (`F2`), FEFO batch expiry display, regular vs common member pricing, customer mobile/QR lookup with cashier-confirmed cart merge, item/bill discounts & coupons, Cash/UPI/Card/Split/Credit payments, held bills, invoice-linked returns & exchanges, membership sell/renew, reward claim confirmation, owner-only shift closing & cash-in/out, and 80mm/A5/A4 print preview.
- **Admin Panel (`/admin`)**: RBAC-protected modules for Dashboard (1/2/3/5/7-day growth & FEFO gross profit), Sales, Inventory (store vs warehouse stock, transfers, audited adjustments, 90/60/30-day expiry alerts, CSV import/export), Purchases (Suppliers, POs, GRNs, Supplier Payments), Customers & Credit Receivables, Memberships & Coupons, Loyalty Milestone Rules, Cashbook & Expenses, Reports (CSV/XLSX/PDF + Audit Trail), and Store Settings / RBAC / Backups.

## Local Setup (Windows / PostgreSQL 18)

1. **Create PostgreSQL Database & Configure `.env`**:
   Create database `gymsporties` in PostgreSQL 18, copy `backend/.env.example` to `backend/.env`, and set your `DATABASE_URL` credentials:
   ```env
   DATABASE_URL="postgresql+psycopg://postgres:<YOUR_PASSWORD>@localhost:5432/gymsporties"
   ```

2. **Seed Database & Start FastAPI Backend (`http://127.0.0.1:8000`)**:
   ```powershell
   cd backend
   .\.venv\Scripts\python.exe -m app.seed
   .\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
   ```

3. **Start Next.js Frontend (`http://localhost:3000`)**:
   ```powershell
   cd frontend
   npm.cmd run dev
   ```

4. **Demo Credentials (Seeded)**:
   - **Owner (Admin & POS)**: `owner` / `owner1234`
   - **Cashier (POS)**: `rohan` / `cashier1234`
   - **Customer (OTP Sandbox)**: `+91 98765 43210` (Arjun Mehta — Pro Member with ₹14,200 / ₹20,000 loyalty progress & 2 saved cart items)
