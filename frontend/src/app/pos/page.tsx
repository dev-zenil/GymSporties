"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Camera,
  CreditCard,
  Crown,
  Download,
  Gift,
  LogOut,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PauseCircle,
  Printer,
  QrCode,
  RotateCcw,
  Search,
  Send,
  Sun,
  UserCheck,
  UserPlus,
  Wallet,
  X,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { StaffLoginCard } from "@/components/staff-login-card";
import { useTheme } from "@/components/theme-provider";
import { apiFetch } from "@/lib/api";
import { formatDateTime, formatINR, formatMonthYear } from "@/lib/format";
import { useStaffAuth } from "@/lib/use-staff-auth";

interface PosCatalogItem {
  variant_id: string;
  product_id: string;
  product_name: string;
  variant_name: string;
  sku: string;
  barcodes: string[];
  category: string | null;
  category_slug: string | null;
  mrp_paise: number;
  regular_price_paise: number;
  member_price_paise: number;
  gst_rate_bps: number;
  is_tax_inclusive: boolean;
  low_stock_threshold: number;
  store_stock: number;
  earliest_batch_number: string | null;
  earliest_expiry: string | null;
}

interface PosCustomer {
  id: string;
  mobile: string;
  full_name: string;
  is_active_member: boolean;
  active_plan_name: string | null;
  membership_expires_at: string | null;
  loyalty_spend_paise: number;
  loyalty_next_threshold_paise: number | null;
  loyalty_days_remaining: number | null;
  store_credit_paise: number;
  outstanding_dues_paise: number;
  saved_cart_items: Array<{
    variant_id: string;
    sku: string;
    product_name: string;
    variant_name: string;
    quantity: number;
  }>;
  pending_reward_claims: Array<{
    claim_id: string;
    claim_code: string;
    reward_title: string;
    reward_type: string;
  }>;
}

interface MembershipPlanItem {
  id: string;
  name: string;
  price_paise: number;
  duration_value: number;
  duration_unit: string;
}

type BillLine =
  | {
      kind: "PRODUCT";
      item: PosCatalogItem;
      quantity: number;
      override_price_paise: number | null;
      item_discount_paise: number;
    }
  | {
      kind: "MEMBERSHIP";
      plan: MembershipPlanItem;
      action: "SELL" | "RENEW" | "UPGRADE";
      quantity: 1;
      override_price_paise: number | null;
      item_discount_paise: number;
    };

interface HeldBillRecord {
  id: string;
  label: string;
  customer_id: string | null;
  customer_mobile: string | null;
  bill_discount_paise: number;
  items: Array<{ variant_id: string; quantity: number; override_price_paise: number | null; item_discount_paise: number }>;
}

interface ReceiptData {
  store: {
    name: string;
    legal_name: string | null;
    gstin: string | null;
    is_gst_registered: boolean;
    address: string;
    phone: string | null;
    receipt_footer: string | null;
  };
  invoice: {
    id: string;
    invoice_number: string;
    status: string;
    issued_at: string;
    customer_name: string | null;
    customer_mobile: string | null;
    subtotal_paise: number;
    member_savings_paise: number;
    discount_paise: number;
    taxable_paise: number;
    tax_paise: number;
    total_paise: number;
    paid_paise: number;
    credit_due_paise: number;
    items: Array<{
      sku: string;
      name: string;
      quantity: number;
      unit_applied_price_paise: number;
      line_total_paise: number;
    }>;
  };
}

export default function PosPage() {
  const { staff, loading: authLoading, refresh: refreshAuth, logout, hasPerm } = useStaffAuth();
  const { theme, toggleTheme } = useTheme();
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [catalogCollapsed, setCatalogCollapsed] = useState(false);

  const [catalog, setCatalog] = useState<PosCatalogItem[]>([]);
  const [posStore, setPosStore] = useState<{
    name: string;
    legal_name: string | null;
    gstin: string | null;
    is_gst_registered: boolean;
    phone: string | null;
    invoice_prefix: string;
  } | null>(null);
  const [categories, setCategories] = useState<Array<{ id: string; name: string; slug: string }>>([]);
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");

  const [shift, setShift] = useState<{ id: string; cashier_name: string; status: string; opening_cash_paise: number } | null>(null);
  const [heldBills, setHeldBills] = useState<HeldBillRecord[]>([]);
  const [membershipPlans, setMembershipPlans] = useState<MembershipPlanItem[]>([]);

  // Customer & Cart state
  const [lookupInput, setLookupInput] = useState("");
  const [customer, setCustomer] = useState<PosCustomer | null>(null);
  const [customerMatches, setCustomerMatches] = useState<
    Array<{ id: string; mobile: string; full_name: string }>
  >([]);
  const [cartMergedNotice, setCartMergedNotice] = useState(false);
  const [showSavedCartPrompt, setShowSavedCartPrompt] = useState(false);

  // Active Bill
  const [billLines, setBillLines] = useState<BillLine[]>([]);
  const [activeHeldBillId, setActiveHeldBillId] = useState<string | null>(null);
  const [billDiscountInr, setBillDiscountInr] = useState("");
  const [couponCode, setCouponCode] = useState("");
  const [paymentMode, setPaymentMode] = useState<"UPI" | "CASH" | "CARD" | "SPLIT" | "CREDIT">("UPI");
  const [paymentRef, setPaymentRef] = useState("");
  const [splitCashInr, setSplitCashInr] = useState("");
  const [splitUpiInr, setSplitUpiInr] = useState("");
  const [splitCardInr, setSplitCardInr] = useState("");
  const [customIssuedAt, setCustomIssuedAt] = useState("");
  const [creditDueDate, setCreditDueDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    return d.toISOString().slice(0, 10);
  });
  const todayISO = new Date().toISOString().slice(0, 10);
  const lastLookedUpRef = useRef<string>("");
  const [idempotencyKey, setIdempotencyKey] = useState(() => `pos-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);

  const [statusBanner, setStatusBanner] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Modals
  const [showQuickRegister, setShowQuickRegister] = useState(false);
  const [regMobile, setRegMobile] = useState("");
  const [regName, setRegName] = useState("");
  const [showHeldModal, setShowHeldModal] = useState(false);
  const [showMembershipModal, setShowMembershipModal] = useState(false);
  const [selectedPlanId, setSelectedPlanId] = useState("");
  const [showReturnsModal, setShowReturnsModal] = useState(false);
  const [returnInvSearch, setReturnInvSearch] = useState("");
  const [showQrScanner, setShowQrScanner] = useState(false);
  const [qrScanError, setQrScanError] = useState<string | null>(null);
  const qrVideoRef = useRef<HTMLVideoElement | null>(null);
  const [returnInvoice, setReturnInvoice] = useState<{
    id: string;
    invoice_number: string;
    status: string;
    credit_due_paise: number;
    previously_refunded_paise: number;
    items: Array<{
      id: string;
      name: string;
      quantity: number;
      returned_quantity: number;
      returnable_quantity: number;
      is_returnable: boolean;
      line_total_paise: number;
    }>;
  } | null>(null);
  const [returnQtys, setReturnQtys] = useState<Record<string, number>>({});
  const [returnMethod, setReturnMethod] = useState("CASH");
  const [returnRestock, setReturnRestock] = useState(true);
  const [returnReason, setReturnReason] = useState("POS customer return");
  const [returnError, setReturnError] = useState<string | null>(null);
  const [returnBusy, setReturnBusy] = useState(false);
  const [showShiftModal, setShowShiftModal] = useState(false);
  const [countedCashInr, setCountedCashInr] = useState("");
  const [cashMoveType, setCashMoveType] = useState<"CASH_IN" | "CASH_OUT">("CASH_IN");
  const [cashMoveInr, setCashMoveInr] = useState("");
  const [cashMoveReason, setCashMoveReason] = useState("");

  // Receipt Print Modal
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);
  const [printFormat, setPrintFormat] = useState<"80MM" | "A5" | "A4">("80MM");

  const loadPosData = useCallback(async () => {
    if (!staff) return;
    const [catRes, cats, shRes, hbRes, mpRes] = await Promise.all([
      apiFetch<{ items: PosCatalogItem[]; store?: typeof posStore }>("/api/pos/catalog"),
      apiFetch<Array<{ id: string; name: string; slug: string }>>("/api/categories"),
      apiFetch<{ shift: typeof shift }>("/api/pos/shifts/current"),
      apiFetch<{ held_bills: HeldBillRecord[] }>("/api/pos/held-bills"),
      apiFetch<{ plans: typeof membershipPlans }>("/api/pos/membership-plans"),
    ]);
    setCatalog(catRes.items);
    if (catRes.store) setPosStore(catRes.store);
    setCategories(cats);
    setShift(shRes.shift);
    setHeldBills(hbRes.held_bills);
    setMembershipPlans(mpRes.plans);
    if (mpRes.plans.length > 0 && !selectedPlanId) {
      setSelectedPlanId(mpRes.plans[0].id);
    }
  }, [staff, selectedPlanId]);

  useEffect(() => {
    queueMicrotask(() => {
      void loadPosData();
    });
  }, [loadPosData]);

  // Keyboard shortcut F2 for search focus
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "F2") {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const filteredCatalog = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return catalog.filter((item) => {
      if (selectedCategory !== "all" && item.category_slug !== selectedCategory) return false;
      if (!q) return true;
      return (
        item.product_name.toLowerCase().includes(q) ||
        item.variant_name.toLowerCase().includes(q) ||
        item.sku.toLowerCase().includes(q) ||
        item.barcodes.some((b) => b.toLowerCase().includes(q))
      );
    });
  }, [catalog, selectedCategory, searchQuery]);

  const addItemToBill = (item: PosCatalogItem, qtyToAdd = 1) => {
    setStatusBanner(null);
    if (item.store_stock <= 0) {
      setStatusBanner({
        type: "err",
        text: `${item.product_name} has 0 store stock.`,
      });
      return;
    }
    setBillLines((prev) => {
      const idx = prev.findIndex(
        (l) => l.kind === "PRODUCT" && l.item.variant_id === item.variant_id
      );
      if (idx >= 0) {
        const existing = prev[idx];
        if (existing.kind !== "PRODUCT") return prev;
        const nextQty = existing.quantity + qtyToAdd;
        if (nextQty > item.store_stock) {
          setStatusBanner({ type: "err", text: `Only ${item.store_stock} units available in store for ${item.sku}.` });
          return prev;
        }
        const clone = [...prev];
        clone[idx] = { ...existing, quantity: nextQty };
        return clone;
      }
      if (qtyToAdd > item.store_stock) {
        setStatusBanner({ type: "err", text: `Only ${item.store_stock} units available in store for ${item.sku}.` });
        return prev;
      }
      return [
        ...prev,
        {
          kind: "PRODUCT",
          item,
          quantity: qtyToAdd,
          override_price_paise: null,
          item_discount_paise: 0,
        },
      ];
    });
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      const exact = catalog.find(
        (c) => c.sku.toLowerCase() === q || c.barcodes.some((b) => b.toLowerCase() === q)
      );
      if (exact) {
        addItemToBill(exact, 1);
        setSearchQuery("");
      }
    }
  };

  const handleLookupCustomer = useCallback(
    async (inputOverride?: string, customerId?: string, silentNameSearch = false) => {
      const val = (inputOverride ?? lookupInput).trim();
      if (!val && !customerId) return;
      if (!silentNameSearch) {
        setStatusBanner(null);
        setShowSavedCartPrompt(false);
        setCartMergedNotice(false);
      }
      const isQr = val.includes(".") && val.length > 30;
      const digitsOnly = val.replace(/\D/g, "");
      const looksLikePhone = digitsOnly.length >= 7 && !/[a-zA-Z]/.test(val);
      try {
        const res = await apiFetch<{
          found: boolean;
          customer: PosCustomer | null;
          matches?: Array<{ id: string; mobile: string; full_name: string }>;
        }>("/api/pos/customers/lookup", {
          method: "POST",
          body: JSON.stringify(
            customerId
              ? { customer_id: customerId }
              : isQr
              ? { qr_token: val }
              : { query: val }
          ),
        });
        if (res.matches && res.matches.length > 0) {
          setCustomerMatches(res.matches);
          return;
        }
        setCustomerMatches([]);
        if (!res.found || !res.customer) {
          if (silentNameSearch) return;
          setCustomer(null);
          setShowSavedCartPrompt(false);
          setCartMergedNotice(false);
          if (looksLikePhone) {
            setRegMobile(val);
            setShowQuickRegister(true);
          } else {
            setStatusBanner({
              type: "err",
              text: `No customer found matching "${val}". Click New to register.`,
            });
          }
          return;
        }
        setCustomer(res.customer);
        setBillLines((prev) =>
          prev.map((l) => (l.kind === "PRODUCT" ? { ...l, override_price_paise: null } : l))
        );
        setLookupInput(res.customer.mobile);
        lastLookedUpRef.current = res.customer.mobile.replace(/\D/g, "").slice(-10);
        setCartMergedNotice(false);
        setShowSavedCartPrompt(res.customer.saved_cart_items.length > 0);
      } catch (err: unknown) {
        if (!silentNameSearch) {
          setStatusBanner({
            type: "err",
            text: err instanceof Error ? err.message : "Customer lookup failed",
          });
        }
      }
    },
    [lookupInput]
  );

  // Automatic lookup when a 10-digit phone is entered, or name suggestions for >= 3 letters
  useEffect(() => {
    if (!staff) return;
    const val = lookupInput.trim();
    const digits = val.replace(/\D/g, "");
    const hasLetters = /[a-zA-Z]/.test(val);
    const isCompletePhone = !hasLetters && (digits.length === 10 || (digits.startsWith("91") && digits.length === 12));

    if (isCompletePhone) {
      const normalizedKey = digits.slice(-10);
      if (lastLookedUpRef.current === normalizedKey) return;
      const timer = setTimeout(() => {
        lastLookedUpRef.current = normalizedKey;
        void handleLookupCustomer(val);
      }, 350);
      return () => clearTimeout(timer);
    }

    if (hasLetters && val.length >= 3 && (!customer || !customer.full_name.toLowerCase().includes(val.toLowerCase()))) {
      const timer = setTimeout(() => {
        void handleLookupCustomer(val, undefined, true);
      }, 350);
      return () => clearTimeout(timer);
    }

    if (!val) {
      queueMicrotask(() => {
        setCustomerMatches([]);
        setCustomer(null);
        setShowSavedCartPrompt(false);
        setCartMergedNotice(false);
        lastLookedUpRef.current = "";
      });
    }
  }, [lookupInput, staff, customer, handleLookupCustomer]);

  const handleConfirmMergeSavedCart = () => {
    if (!customer) return;
    for (const sci of customer.saved_cart_items) {
      const catItem = catalog.find((c) => c.variant_id === sci.variant_id);
      if (catItem) {
        addItemToBill(catItem, sci.quantity);
      }
    }
    setCartMergedNotice(true);
    setShowSavedCartPrompt(false);
  };

  const handleQuickRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/api/pos/customers/quick-register", {
        method: "POST",
        body: JSON.stringify({ mobile: regMobile, full_name: regName || null, whatsapp_opt_in: true }),
      });
      setShowQuickRegister(false);
      setRegName("");
      setLookupInput(regMobile);
      lastLookedUpRef.current = regMobile.replace(/\D/g, "").slice(-10);
      await handleLookupCustomer(regMobile);
    } catch (err: unknown) {
      setStatusBanner({ type: "err", text: err instanceof Error ? err.message : "Quick registration failed" });
    }
  };

  const isMember = Boolean(customer?.is_active_member);
  const billSummary = useMemo(() => {
    let regularSubtotal = 0;
    let memberSavings = 0;
    let lineTotals = 0;
    for (const line of billLines) {
      if (line.kind === "MEMBERSHIP") {
        const applied = line.override_price_paise ?? line.plan.price_paise;
        regularSubtotal += line.plan.price_paise;
        lineTotals += Math.max(0, applied - line.item_discount_paise);
        continue;
      }
      const base = isMember ? line.item.member_price_paise : line.item.regular_price_paise;
      const applied = line.override_price_paise ?? base;
      regularSubtotal += line.item.regular_price_paise * line.quantity;
      if (isMember && line.override_price_paise === null) {
        memberSavings += Math.max(0, (line.item.regular_price_paise - line.item.member_price_paise) * line.quantity);
      }
      lineTotals += Math.max(0, applied * line.quantity - line.item_discount_paise);
    }
    const billDiscPaise = Math.max(0, Math.round(Number(billDiscountInr || 0) * 100));
    const totalPayable = Math.max(0, lineTotals - billDiscPaise);
    return { regularSubtotal, memberSavings, totalPayable, billDiscPaise };
  }, [billLines, isMember, billDiscountInr]);

  const handleFinalizeBill = async () => {
    if (!customer) {
      setStatusBanner({ type: "err", text: "Identify customer by mobile number or QR before finalizing." });
      return;
    }
    if (billLines.length === 0) {
      setStatusBanner({ type: "err", text: "Add at least one item to the bill." });
      return;
    }
    if (paymentMode === "CREDIT") {
      if (!creditDueDate) {
        setStatusBanner({ type: "err", text: "Please select a credit due date." });
        return;
      }
      if (creditDueDate < todayISO) {
        setStatusBanner({ type: "err", text: "Credit due date cannot be in the past." });
        return;
      }
    }
    setBusy(true);
    setStatusBanner(null);

    try {
      let payments: Array<{ method: string; amount_paise: number; reference?: string }> = [];
      if (paymentMode === "CASH") {
        payments = [{ method: "CASH", amount_paise: billSummary.totalPayable }];
      } else if (paymentMode === "UPI") {
        payments = [{ method: "UPI", amount_paise: billSummary.totalPayable, reference: paymentRef || "UPI-POS" }];
      } else if (paymentMode === "CARD") {
        payments = [{ method: "CARD", amount_paise: billSummary.totalPayable, reference: paymentRef || "CARD-POS" }];
      } else if (paymentMode === "SPLIT") {
        const c = Math.round(Number(splitCashInr || 0) * 100);
        const u = Math.round(Number(splitUpiInr || 0) * 100);
        const k = Math.round(Number(splitCardInr || 0) * 100);
        if (c + u + k !== billSummary.totalPayable) {
          setBusy(false);
          setStatusBanner({
            type: "err",
            text: `Split total (${formatINR(c + u + k)}) must equal payable amount (${formatINR(billSummary.totalPayable)}).`,
          });
          return;
        }
        if (c > 0) payments.push({ method: "CASH", amount_paise: c });
        if (u > 0) payments.push({ method: "UPI", amount_paise: u, reference: paymentRef || "SPLIT-UPI" });
        if (k > 0) payments.push({ method: "CARD", amount_paise: k, reference: paymentRef || "SPLIT-CARD" });
      } else if (paymentMode === "CREDIT") {
        payments = [];
      }

      const inv = await apiFetch<{ id: string; invoice_number: string; total_paise: number }>("/api/pos/invoices", {
        method: "POST",
        body: JSON.stringify({
          customer_id: customer.id,
          lines: billLines.map((l) =>
            l.kind === "MEMBERSHIP"
              ? {
                  membership_plan_id: l.plan.id,
                  membership_action: l.action,
                  quantity: 1,
                  override_price_paise: l.override_price_paise,
                  item_discount_paise: l.item_discount_paise,
                }
              : {
                  variant_id: l.item.variant_id,
                  quantity: l.quantity,
                  override_price_paise: l.override_price_paise,
                  item_discount_paise: l.item_discount_paise,
                }
          ),
          payments,
          bill_discount_paise: billSummary.billDiscPaise,
          coupon_code: couponCode.trim() || null,
          credit_due_date: paymentMode === "CREDIT" && creditDueDate ? creditDueDate : null,
          issued_at: staff?.is_owner && customIssuedAt ? new Date(customIssuedAt).toISOString() : null,
          idempotency_key: idempotencyKey,
          held_bill_id: activeHeldBillId,
        }),
      });

      const rec = await apiFetch<ReceiptData>(`/api/pos/invoices/${inv.id}/receipt`);
      setReceipt(rec);

      // Reset bill for next customer
      setBillLines([]);
      setBillDiscountInr("");
      setCouponCode("");
      setPaymentRef("");
      setSplitCashInr("");
      setSplitUpiInr("");
      setSplitCardInr("");
      setCustomIssuedAt("");
      setActiveHeldBillId(null);
      setIdempotencyKey(`pos-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
      setStatusBanner({ type: "ok", text: `Invoice ${inv.invoice_number} finalized (${formatINR(inv.total_paise)}).` });
      await loadPosData();
      await handleLookupCustomer(customer.mobile);
    } catch (err: unknown) {
      setStatusBanner({ type: "err", text: err instanceof Error ? err.message : "Failed to finalize bill" });
    } finally {
      setBusy(false);
    }
  };

  const handleHoldBill = async () => {
    const productLines = billLines.filter(
      (l): l is Extract<BillLine, { kind: "PRODUCT" }> => l.kind === "PRODUCT"
    );
    if (productLines.length === 0) {
      setStatusBanner({ type: "err", text: "Add at least one supplement product to place a bill on hold." });
      return;
    }
    await apiFetch("/api/pos/held-bills", {
      method: "POST",
      body: JSON.stringify({
        customer_id: customer?.id ?? null,
        label: customer ? `${customer.full_name} (${productLines.length} items)` : `Held (${productLines.length} items)`,
        bill_discount_paise: billSummary.billDiscPaise,
        items: productLines.map((l) => ({
          variant_id: l.item.variant_id,
          quantity: l.quantity,
          override_price_paise: l.override_price_paise,
          item_discount_paise: l.item_discount_paise,
        })),
      }),
    });
    setBillLines([]);
    setActiveHeldBillId(null);
    await loadPosData();
    setStatusBanner({ type: "ok", text: "Bill placed on hold (no stock reserved)." });
  };

  const handleResumeHeldBill = async (hb: HeldBillRecord) => {
    const nextLines: BillLine[] = [];
    for (const hi of hb.items) {
      const cat = catalog.find((c) => c.variant_id === hi.variant_id);
      if (cat) {
        nextLines.push({
          kind: "PRODUCT",
          item: cat,
          quantity: hi.quantity,
          override_price_paise: hi.override_price_paise,
          item_discount_paise: hi.item_discount_paise,
        });
      }
    }
    setBillLines(nextLines);
    setActiveHeldBillId(hb.id);
    if (hb.customer_mobile) {
      setLookupInput(hb.customer_mobile);
      await handleLookupCustomer(hb.customer_mobile);
    }
    setShowHeldModal(false);
  };

  const handleAddMembershipToBill = (action: "SELL" | "RENEW" | "UPGRADE") => {
    if (!customer) {
      setStatusBanner({ type: "err", text: "Select a customer before adding a membership plan." });
      return;
    }
    const plan = membershipPlans.find((p) => p.id === selectedPlanId);
    if (!plan) return;
    setBillLines((prev) => {
      const withoutMembership = prev.filter((l) => l.kind !== "MEMBERSHIP");
      return [
        ...withoutMembership,
        {
          kind: "MEMBERSHIP",
          plan,
          action,
          quantity: 1,
          override_price_paise: null,
          item_discount_paise: 0,
        },
      ];
    });
    setShowMembershipModal(false);
    setStatusBanner({
      type: "ok",
      text: `${plan.name} (${action}) added to bill items. Finalize bill to activate membership & issue invoice.`,
    });
  };

  const handleConfirmRewardClaim = async (claimId: string) => {
    if (!customer) return;
    await apiFetch(`/api/pos/reward-claims/${claimId}/confirm`, {
      method: "POST",
      body: JSON.stringify({ idempotency_key: `claim-${claimId}` }),
    });
    await handleLookupCustomer(customer.mobile);
    setStatusBanner({ type: "ok", text: "Reward redemption confirmed at POS." });
  };

  const extractInvoiceNumberFromScan = (raw: string): string => {
    const trimmed = raw.trim();
    if (!trimmed) return "";
    if (trimmed.startsWith("{")) {
      try {
        const parsed = JSON.parse(trimmed) as { invoice_number?: string; invoice?: string };
        if (parsed.invoice_number) return parsed.invoice_number.trim();
        if (parsed.invoice) return parsed.invoice.trim();
      } catch {
        // ignore invalid json
      }
    }
    const invMatch = trimmed.match(/INV-[A-Z0-9-]+/i);
    if (invMatch) return invMatch[0].toUpperCase();
    return trimmed;
  };

  const handleLookupReturnInvoice = async (overrideRaw?: string) => {
    const invNumber = extractInvoiceNumberFromScan(overrideRaw ?? returnInvSearch);
    if (!invNumber) return;
    setReturnInvSearch(invNumber);
    try {
      const inv = await apiFetch<typeof returnInvoice>(`/api/pos/invoices/by-number/${encodeURIComponent(invNumber)}`);
      setReturnInvoice(inv);
      setReturnQtys({});
      setQrScanError(null);
    } catch (err: unknown) {
      setReturnInvoice(null);
      setQrScanError(err instanceof Error ? err.message : `Invoice "${invNumber}" not found`);
    }
  };

  // Live camera QR scanner for Invoice Lookup when supported
  useEffect(() => {
    if (!showQrScanner) return;
    let cancelled = false;
    let stream: MediaStream | null = null;
    let rafId = 0;

    const startCamera = async () => {
      try {
        setQrScanError(null);
        const DetectorCtor = (window as unknown as { BarcodeDetector?: new (opts: { formats: string[] }) => { detect: (src: HTMLVideoElement) => Promise<Array<{ rawValue: string }>> } }).BarcodeDetector;
        if (!navigator.mediaDevices?.getUserMedia || !DetectorCtor) {
          setQrScanError("Camera QR detector is unavailable in this browser. Use a handheld scanner or paste QR payload into the invoice input box.");
          return;
        }
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        if (qrVideoRef.current) {
          qrVideoRef.current.srcObject = stream;
          await qrVideoRef.current.play();
        }
        const detector = new DetectorCtor({ formats: ["qr_code"] });
        const tick = async () => {
          if (cancelled || !qrVideoRef.current) return;
          try {
            const codes = await detector.detect(qrVideoRef.current);
            if (codes.length > 0 && codes[0].rawValue) {
              const scanned = extractInvoiceNumberFromScan(codes[0].rawValue);
              setShowQrScanner(false);
              void handleLookupReturnInvoice(scanned);
              return;
            }
          } catch {
            // continue polling
          }
          rafId = requestAnimationFrame(() => void tick());
        };
        rafId = requestAnimationFrame(() => void tick());
      } catch (err: unknown) {
        if (!cancelled) {
          setQrScanError(err instanceof Error ? err.message : "Could not access camera for QR scanning.");
        }
      }
    };

    void startCamera();
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, [showQrScanner]); // eslint-disable-line react-hooks/exhaustive-deps

  const formatSplitInr = (val: number) => (Number.isInteger(val) ? String(val) : val.toFixed(2));

  const handleSplitCashChange = (val: string) => {
    setSplitCashInr(val);
    if (!val && !splitCardInr) {
      setSplitUpiInr("");
      return;
    }
    const totalInr = billSummary.totalPayable / 100;
    const cash = Math.max(0, Number(val || 0));
    const card = Math.max(0, Number(splitCardInr || 0));
    const rem = Math.max(0, totalInr - cash - card);
    setSplitUpiInr(formatSplitInr(rem));
  };

  const handleSplitUpiChange = (val: string) => {
    setSplitUpiInr(val);
    if (!val && !splitCardInr) {
      setSplitCashInr("");
      return;
    }
    const totalInr = billSummary.totalPayable / 100;
    const upi = Math.max(0, Number(val || 0));
    const card = Math.max(0, Number(splitCardInr || 0));
    const rem = Math.max(0, totalInr - upi - card);
    setSplitCashInr(formatSplitInr(rem));
  };

  const handleSplitCardChange = (val: string) => {
    setSplitCardInr(val);
    const totalInr = billSummary.totalPayable / 100;
    const card = Math.max(0, Number(val || 0));
    const cash = Math.max(0, Number(splitCashInr || 0));
    const rem = Math.max(0, totalInr - card - cash);
    setSplitUpiInr(formatSplitInr(rem));
  };

  const handleSubmitReturn = async () => {
    if (!returnInvoice) return;
    if (returnInvoice.status !== "COMPLETED") {
      setReturnError("Voided invoices cannot be returned.");
      return;
    }
    const items = Object.entries(returnQtys)
      .filter(([, q]) => q > 0)
      .map(([invoice_item_id, quantity]) => ({
        invoice_item_id,
        quantity,
        restock: returnRestock,
      }));
    if (items.length === 0) {
      setReturnError("Select at least one return quantity.");
      return;
    }
    setReturnBusy(true);
    setReturnError(null);
    try {
      const res = await apiFetch<{ return_number: string; total_refund_paise: number }>("/api/pos/returns", {
        method: "POST",
        body: JSON.stringify({
          original_invoice_id: returnInvoice.id,
          items,
          refund_method: returnMethod,
          reason: returnReason.trim() || "POS customer return",
        }),
      });
      setShowReturnsModal(false);
      setReturnInvoice(null);
      setReturnQtys({});
      await loadPosData();
      if (customer?.mobile) {
        await handleLookupCustomer(customer.mobile);
      }
      setStatusBanner({
        type: "ok",
        text: `Return ${res.return_number} processed (${formatINR(res.total_refund_paise)}).`,
      });
    } catch (err: unknown) {
      setReturnError(err instanceof Error ? err.message : "Failed to process return");
    } finally {
      setReturnBusy(false);
    }
  };

  if (authLoading) {
    return <div className="min-h-screen flex items-center justify-center text-sm">Loading POS...</div>;
  }
  if (!staff) {
    return <StaffLoginCard title="Gym Sporties POS Terminal" onSuccess={refreshAuth} />;
  }

  const firstAdminHref =
    (hasPerm("reports.view") && "/admin") ||
    (hasPerm("inventory.view") && "/admin/inventory") ||
    (hasPerm("customers.view") && "/admin/customers") ||
    (hasPerm("purchase.manage") && "/admin/purchases") ||
    (hasPerm("membership.manage") && "/admin/memberships") ||
    (hasPerm("rewards.manage") && "/admin/rewards") ||
    (hasPerm("accounting.view") && "/admin/accounting") ||
    (hasPerm("settings.manage") && "/admin/settings") ||
    null;

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden flex flex-col bg-[var(--gs-background)] text-[var(--gs-on-background)]">
      {/* Responsive Top POS Header */}
      <header className="no-print shrink-0 min-h-14 py-2 px-4 border-b border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 sm:gap-3 min-w-0">
          <img
            src="/gs-wordmark.png"
            alt="GymSporties"
            className="h-5 sm:h-6 w-auto object-contain shrink-0"
          />
          <span className="px-2 py-0.5 rounded-full bg-[#271900] border border-[#FFB70F]/40 text-[#FFB70F] text-[10px] font-bold uppercase tracking-wider shrink-0">
            POS
          </span>
          <span className="hidden lg:inline text-xs text-[var(--gs-on-surface-variant)] truncate">
            {posStore?.name || "Store"} · Cashier: {staff.full_name}
            {posStore?.is_gst_registered && posStore.gstin ? ` · GSTIN ${posStore.gstin}` : ""}
          </span>
          <button
            type="button"
            onClick={() => setShowShiftModal(true)}
            className={`px-2.5 py-0.5 rounded-[4px] text-xs font-semibold shrink-0 ${
              shift
                ? "bg-[var(--gs-success-container)] text-[var(--gs-on-success-container)]"
                : "bg-[var(--gs-warning-container)] text-[var(--gs-on-warning-container)]"
            }`}
          >
            {shift ? "Register Open" : "Register Closed"}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => setCatalogCollapsed((c) => !c)}
            title={catalogCollapsed ? "Show product catalog" : "Minimize product catalog"}
            aria-label={catalogCollapsed ? "Show product catalog" : "Minimize product catalog"}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] text-xs font-semibold hover:bg-[var(--gs-surface-low)]"
          >
            {catalogCollapsed ? <PanelLeftOpen className="w-3.5 h-3.5" /> : <PanelLeftClose className="w-3.5 h-3.5" />}
            <span>{catalogCollapsed ? "Show Products" : "Hide Products"}</span>
          </button>
          {hasPerm("pos.return.create") && (
            <button
              type="button"
              onClick={() => {
                setReturnError(null);
                setQrScanError(null);
                setShowReturnsModal(true);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] text-xs font-semibold hover:bg-[var(--gs-surface-low)]"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Returns</span>
            </button>
          )}
          {hasPerm("membership.sell") && (
            <button
              type="button"
              onClick={() => setShowMembershipModal(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] text-xs font-semibold hover:bg-[var(--gs-surface-low)]"
            >
              <CreditCard className="w-3.5 h-3.5" />
              <span>Membership</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowHeldModal(true)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] text-xs font-semibold hover:bg-[var(--gs-surface-low)]"
          >
            <PauseCircle className="w-3.5 h-3.5" />
            <span>Held ({heldBills.length})</span>
          </button>
          {firstAdminHref && (
            <Link
              href={firstAdminHref}
              className="inline-flex px-2.5 py-1.5 rounded-[6px] border border-[var(--gs-outline-variant)] text-xs font-semibold"
            >
              Admin
            </Link>
          )}
          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Toggle theme"
            className="p-1.5 rounded-[6px] border border-[var(--gs-outline-variant)]"
          >
            {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={logout}
            title="Sign out"
            className="p-1.5 rounded-[6px] border border-[var(--gs-outline-variant)] hover:text-[var(--gs-error)]"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Split Terminal (Slideable Products + Customer & Billing) */}
      <div className="no-print flex-1 flex flex-col lg:grid lg:grid-cols-12 min-h-0">
        {/* Left: Search, Categories & Scrollable Product Tiles */}
        {!catalogCollapsed && (
          <section className="lg:col-span-7 p-4 space-y-4 border-b lg:border-b-0 lg:border-r border-[var(--gs-outline-variant)] max-h-[48vh] lg:max-h-none lg:h-full overflow-y-auto">
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--gs-on-surface-variant)]" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={handleSearchKeyDown}
              placeholder="Scan barcode, enter SKU, or search supplement name... (F2)"
              className="w-full pl-10 pr-4 py-2.5 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] text-sm focus:outline-none focus:border-[var(--gs-primary)]"
            />
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setSelectedCategory("all")}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border ${
                selectedCategory === "all"
                  ? "bg-[var(--gs-primary)] text-[var(--gs-on-primary)] border-[var(--gs-primary)]"
                  : "bg-[var(--gs-surface-lowest)] border-[var(--gs-outline-variant)]"
              }`}
            >
              All Items
            </button>
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(cat.slug)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border ${
                  selectedCategory === cat.slug
                    ? "bg-[var(--gs-primary)] text-[var(--gs-on-primary)] border-[var(--gs-primary)]"
                    : "bg-[var(--gs-surface-lowest)] border-[var(--gs-outline-variant)]"
                }`}
              >
                {cat.name}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {filteredCatalog.map((item) => {
              const inBill = billLines.some((l) => l.kind === "PRODUCT" && l.item.variant_id === item.variant_id);
              const isLow = item.store_stock > 0 && item.store_stock <= item.low_stock_threshold;
              const isOos = item.store_stock === 0;
              const activeRate = isMember ? item.member_price_paise : item.regular_price_paise;
              return (
                <button
                  key={item.variant_id}
                  type="button"
                  onClick={() => addItemToBill(item, 1)}
                  className={`text-left rounded-[6px] border p-3.5 bg-[var(--gs-surface-lowest)] transition-colors duration-100 space-y-2 ${
                    inBill
                      ? "border-[var(--gs-primary)] ring-1 ring-[var(--gs-primary)]"
                      : "border-[var(--gs-outline-variant)] hover:border-[var(--gs-primary)]"
                  } ${isOos ? "opacity-60" : ""}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono-num text-[11px] text-[var(--gs-on-surface-variant)]">
                      {item.sku}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-[4px] text-[11px] font-semibold ${
                        isOos
                          ? "bg-[var(--gs-error-container)] text-[var(--gs-on-error-container)]"
                          : isLow
                          ? "bg-[var(--gs-warning-container)] text-[var(--gs-on-warning-container)]"
                          : "bg-[var(--gs-success-container)] text-[var(--gs-on-success-container)]"
                      }`}
                    >
                      {isOos ? "Out of stock" : isLow ? `${item.store_stock} left` : `${item.store_stock} in stock`}
                    </span>
                  </div>

                  <div>
                    <h3 className="font-display font-bold text-sm leading-snug">
                      {item.product_name} · {item.variant_name}
                    </h3>
                    <p className="font-mono-num text-[11px] text-[var(--gs-on-surface-variant)] mt-0.5">
                      {item.earliest_batch_number
                        ? `Batch ${item.earliest_batch_number} · Exp ${formatMonthYear(item.earliest_expiry)}`
                        : "No sellable store batch"}
                    </p>
                  </div>

                  <div className="flex items-baseline justify-between pt-1">
                    <div className="flex items-baseline gap-2">
                      <span className="font-mono-num text-sm font-bold text-[var(--gs-primary)]">
                        {formatINR(activeRate)}
                      </span>
                      <span className="font-mono-num text-xs line-through text-[var(--gs-on-surface-variant)]">
                        {formatINR(isMember ? item.regular_price_paise : item.mrp_paise)}
                      </span>
                    </div>
                    <span className="text-[11px] font-semibold text-[var(--gs-secondary)]">
                      {isMember ? "Member rate" : `Member ${formatINR(item.member_price_paise)}`}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
        )}

        {/* Right: Customer Lookup, Bill Items & Settlement Rail */}
        <section
          className={`${
            catalogCollapsed ? "lg:col-span-12" : "lg:col-span-5"
          } bg-[var(--gs-surface-lowest)] flex flex-col justify-between min-h-0`}
        >
          <div className="p-4 space-y-4 overflow-y-auto flex-1">
            {/* Customer Mobile / Name / QR Lookup */}
            <div className="space-y-1.5">
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <UserCheck className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--gs-on-surface-variant)]" />
                  <input
                    type="text"
                    value={lookupInput}
                    onChange={(e) => setLookupInput(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && handleLookupCustomer()}
                    placeholder="Search mobile, customer name, or Cart QR..."
                    className="w-full pl-9 pr-3 py-2 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num text-sm"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => handleLookupCustomer()}
                  className="px-3 py-2 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] text-xs font-semibold hover:bg-[var(--gs-surface-container)]"
                >
                  Lookup
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRegMobile(/[a-zA-Z]/.test(lookupInput) ? "" : lookupInput);
                    setRegName(/[a-zA-Z]/.test(lookupInput) ? lookupInput : "");
                    setShowQuickRegister(true);
                  }}
                  title="Quick register new customer"
                  className="px-3 py-2 rounded-[6px] border border-[var(--gs-outline-variant)] text-xs font-semibold inline-flex items-center gap-1"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>New</span>
                </button>
              </div>
              {customerMatches.length > 0 && (
                <div className="rounded-[6px] border border-[var(--gs-primary)] bg-[var(--gs-surface-low)] divide-y divide-[var(--gs-outline-variant)] max-h-44 overflow-y-auto">
                  <p className="px-3 py-1.5 text-[11px] font-semibold text-[var(--gs-on-surface-variant)]">
                    Select matching customer ({customerMatches.length}):
                  </p>
                  {customerMatches.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => void handleLookupCustomer(m.mobile, m.id)}
                      className="w-full px-3 py-2 text-left text-xs flex items-center justify-between hover:bg-[var(--gs-surface-container)]"
                    >
                      <span className="font-semibold">{m.full_name}</span>
                      <span className="font-mono-num text-[var(--gs-on-surface-variant)]">{m.mobile}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {customer && (
              <div className="rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-display font-bold text-sm">{customer.full_name}</span>
                      {customer.is_active_member && (
                        <span className="px-2 py-0.5 rounded-[4px] bg-[var(--gs-secondary)] text-[var(--gs-on-secondary)] text-[11px] font-semibold">
                          {customer.active_plan_name || "Member"}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setCustomer(null);
                          setLookupInput("");
                          setShowSavedCartPrompt(false);
                          setCartMergedNotice(false);
                          lastLookedUpRef.current = "";
                          setBillLines((prev) =>
                            prev.map((l) => (l.kind === "PRODUCT" ? { ...l, override_price_paise: null } : l))
                          );
                        }}
                        className="text-[11px] text-[var(--gs-on-surface-variant)] hover:text-[var(--gs-error)] underline"
                      >
                        Change
                      </button>
                    </div>
                    <p className="font-mono-num text-xs text-[var(--gs-on-surface-variant)]">
                      365-day progress: {formatINR(customer.loyalty_spend_paise)}
                      {customer.loyalty_next_threshold_paise
                        ? ` / ${formatINR(customer.loyalty_next_threshold_paise)}`
                        : ""}
                    </p>
                    <Link
                      href={`/pos/customers/${customer.id}`}
                      className="inline-block mt-1 text-[11px] font-semibold text-[var(--gs-primary)] hover:underline"
                    >
                      Open Customer Profile →
                    </Link>
                  </div>

                  {customer.saved_cart_items.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowSavedCartPrompt(true)}
                      className="px-2.5 py-1.5 rounded-[6px] bg-[var(--gs-primary)] text-[var(--gs-on-primary)] text-xs font-semibold inline-flex items-center gap-1"
                    >
                      <QrCode className="w-3.5 h-3.5" />
                      <span>
                        {cartMergedNotice
                          ? `Cart Loaded (${customer.saved_cart_items.length})`
                          : `Load Cart (${customer.saved_cart_items.length})`}
                      </span>
                    </button>
                  )}
                </div>

                {customer.pending_reward_claims.length > 0 && (
                  <div className="pt-1 border-t border-[var(--gs-outline-variant)] space-y-1.5">
                    {customer.pending_reward_claims.map((cl) => (
                      <div key={cl.claim_id} className="flex items-center justify-between text-xs">
                        <span className="inline-flex items-center gap-1 font-medium">
                          <Gift className="w-3.5 h-3.5 text-[var(--gs-secondary)]" />
                          {cl.reward_title} ({cl.claim_code})
                        </span>
                        <button
                          type="button"
                          onClick={() => handleConfirmRewardClaim(cl.claim_id)}
                          className="px-2 py-1 rounded-[4px] bg-[var(--gs-primary)] text-[var(--gs-on-primary)] text-[11px] font-semibold"
                        >
                          Confirm Reward
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Cashier Confirmation Prompt for Saved Cart Merge (PRD §3.3 / T07) */}
            {showSavedCartPrompt && customer && customer.saved_cart_items.length > 0 && (
              <div className="rounded-[6px] border border-[var(--gs-primary)] bg-[var(--gs-surface-low)] p-3 space-y-2 text-xs">
                <p className="font-semibold">
                  Confirm loading {customer.saved_cart_items.length} saved cart item(s) into current bill?
                </p>
                <ul className="space-y-0.5 text-[var(--gs-on-surface-variant)]">
                  {customer.saved_cart_items.map((sci) => (
                    <li key={sci.variant_id}>
                      • {sci.product_name} · {sci.variant_name} × {sci.quantity}
                    </li>
                  ))}
                </ul>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleConfirmMergeSavedCart}
                    className="px-3 py-1 rounded-[4px] bg-[var(--gs-primary)] text-[var(--gs-on-primary)] font-semibold"
                  >
                    Confirm Merge
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowSavedCartPrompt(false)}
                    className="px-3 py-1 rounded-[4px] border border-[var(--gs-outline-variant)]"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            )}

            {/* Bill Items Header */}
            <div className="flex items-center justify-between border-b border-[var(--gs-outline-variant)] pb-2">
              <span className="font-display font-bold text-sm">
                Bill Items ({billLines.reduce((acc, l) => acc + l.quantity, 0)})
              </span>
              <div className="flex items-center gap-2">
                {billLines.length > 0 && (
                  <button
                    type="button"
                    onClick={handleHoldBill}
                    className="text-xs font-semibold text-[var(--gs-primary)] hover:underline"
                  >
                    Hold Bill
                  </button>
                )}
                <span className="font-mono-num text-xs text-[var(--gs-on-surface-variant)]">
                  AUTO-INV
                </span>
              </div>
            </div>

            {billLines.length === 0 ? (
              <div className="py-10 text-center text-xs text-[var(--gs-on-surface-variant)]">
                Click a supplement tile or scan a barcode to start billing.
              </div>
            ) : (
              <div className="divide-y divide-[var(--gs-outline-variant)]">
                {billLines.map((line) => {
                  if (line.kind === "MEMBERSHIP") {
                    const unitRate = line.override_price_paise ?? line.plan.price_paise;
                    const lineTotal = Math.max(0, unitRate - line.item_discount_paise);
                    return (
                      <div key={`mem-${line.plan.id}`} className="py-3 flex items-center justify-between gap-2 bg-[var(--gs-surface-low)] px-2 rounded-[4px]">
                        <div className="min-w-0 flex-1">
                          <p className="font-display font-semibold text-sm truncate flex items-center gap-1.5">
                            <Crown className="w-3.5 h-3.5 text-[var(--gs-secondary)] shrink-0" />
                            <span>
                              Membership: {line.plan.name} ({line.action})
                            </span>
                          </p>
                          <p className="font-mono-num text-xs text-[var(--gs-on-surface-variant)]">
                            {line.plan.duration_value} {line.plan.duration_unit.toLowerCase()} · Generates invoice &amp; activates on payment
                          </p>
                        </div>
                        <div className="flex items-center gap-2.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => setBillLines((prev) => prev.filter((l) => l.kind !== "MEMBERSHIP"))}
                            className="px-2 py-0.5 rounded-[4px] border border-[var(--gs-outline-variant)] text-xs font-semibold text-[var(--gs-error)]"
                          >
                            Remove
                          </button>
                          <span className="font-mono-num font-bold text-sm w-18 text-right">
                            {formatINR(lineTotal)}
                          </span>
                        </div>
                      </div>
                    );
                  }

                  const base = isMember
                    ? line.item.member_price_paise
                    : line.item.regular_price_paise;
                  const unitRate = line.override_price_paise ?? base;
                  const lineTotal = Math.max(0, unitRate * line.quantity - line.item_discount_paise);
                  const savingsUnit = isMember ? line.item.regular_price_paise - line.item.member_price_paise : 0;

                  return (
                    <div key={line.item.variant_id} className="py-3 flex items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="font-display font-semibold text-sm truncate">
                          {line.item.product_name} · {line.item.variant_name}
                        </p>
                        <p className="font-mono-num text-xs text-[var(--gs-on-surface-variant)]">
                          {formatINR(unitRate)} × {line.quantity}
                          {isMember && savingsUnit > 0
                            ? ` · Member price (−${formatINR(savingsUnit)})`
                            : ""}
                        </p>
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0">
                        <div className="inline-flex items-center border border-[var(--gs-outline-variant)] rounded-[6px] bg-[var(--gs-surface-low)]">
                          <button
                            type="button"
                            onClick={() =>
                              setBillLines((prev) =>
                                prev
                                  .map((l) =>
                                    l.kind === "PRODUCT" && l.item.variant_id === line.item.variant_id
                                      ? { ...l, quantity: l.quantity - 1 }
                                      : l
                                  )
                                  .filter((l) => l.quantity > 0)
                              )
                            }
                            className="px-2 py-0.5 text-sm font-semibold"
                          >
                            −
                          </button>
                          <span className="px-2 font-mono-num text-xs font-semibold">{line.quantity}</span>
                          <button
                            type="button"
                            onClick={() => addItemToBill(line.item, 1)}
                            className="px-2 py-0.5 text-sm font-semibold"
                          >
                            +
                          </button>
                        </div>
                        <span className="font-mono-num font-bold text-sm w-18 text-right">
                          {formatINR(lineTotal)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Bottom Summary & Payment Controls */}
          <div className="border-t border-[var(--gs-outline-variant)] p-4 space-y-3 bg-[var(--gs-surface-low)]">
            {statusBanner && (
              <div
                className={`p-2.5 rounded-[6px] text-xs font-semibold ${
                  statusBanner.type === "ok"
                    ? "bg-[var(--gs-success-container)] text-[var(--gs-on-success-container)]"
                    : "bg-[var(--gs-error-container)] text-[var(--gs-on-error-container)]"
                }`}
              >
                {statusBanner.text}
              </div>
            )}

            {/* Optional Discount / Coupon */}
            <div className="grid grid-cols-2 gap-2">
              {hasPerm("pos.discount.apply") && (
                <input
                  type="number"
                  min="0"
                  placeholder="Bill discount ₹"
                  value={billDiscountInr}
                  onChange={(e) => setBillDiscountInr(e.target.value)}
                  className="px-2.5 py-1.5 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] font-mono-num text-xs"
                />
              )}
              <input
                type="text"
                placeholder="Coupon code"
                value={couponCode}
                onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                className="px-2.5 py-1.5 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] font-mono-num text-xs"
              />
            </div>

            <div className="space-y-1 text-xs">
              {billSummary.memberSavings > 0 && (
                <div className="flex items-center justify-between">
                  <span className="text-[var(--gs-on-surface-variant)]">Member savings applied</span>
                  <span className="font-mono-num font-semibold text-[var(--gs-secondary)]">
                    −{formatINR(billSummary.memberSavings, true)}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between">
                <span className="text-[var(--gs-on-surface-variant)]">
                  {posStore?.is_gst_registered ? "Taxable value + GST (incl.)" : "Bill Subtotal"}
                </span>
                <span className="font-mono-num">{formatINR(billSummary.totalPayable, true)}</span>
              </div>
              <div className="flex items-baseline justify-between pt-1">
                <span className="font-display font-bold text-base">Total Payable</span>
                <span className="font-mono-num font-bold text-2xl text-[var(--gs-primary)]">
                  {formatINR(billSummary.totalPayable)}
                </span>
              </div>
            </div>

            {/* Payment Mode Grid */}
            <div className="grid grid-cols-5 gap-1.5">
              {(["UPI", "CASH", "CARD", "SPLIT", "CREDIT"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setPaymentMode(mode)}
                  className={`py-2 rounded-[6px] border text-xs font-semibold ${
                    paymentMode === mode
                      ? "bg-[var(--gs-primary)] text-[var(--gs-on-primary)] border-[var(--gs-primary)]"
                      : "bg-[var(--gs-surface-lowest)] border-[var(--gs-outline-variant)]"
                  }`}
                >
                  {mode === "CASH" ? "Cash" : mode === "CARD" ? "Card" : mode === "SPLIT" ? "Split" : mode === "CREDIT" ? "Credit" : "UPI"}
                </button>
              ))}
            </div>

            {(paymentMode === "UPI" || paymentMode === "CARD") && (
              <input
                type="text"
                value={paymentRef}
                onChange={(e) => setPaymentRef(e.target.value)}
                placeholder={`${paymentMode} transaction reference (optional)`}
                className="w-full px-3 py-1.5 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] font-mono-num text-xs"
              />
            )}

            {paymentMode === "SPLIT" && (
              <div className="space-y-1.5">
                <div className="grid grid-cols-3 gap-2">
                  <label className="space-y-0.5">
                    <span className="text-[10px] font-semibold text-[var(--gs-on-surface-variant)]">Cash ₹</span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="Cash ₹"
                      value={splitCashInr}
                      onChange={(e) => handleSplitCashChange(e.target.value)}
                      className="w-full px-2 py-1.5 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] font-mono-num text-xs"
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[10px] font-semibold text-[var(--gs-on-surface-variant)]">UPI ₹ (auto-bal)</span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="UPI ₹"
                      value={splitUpiInr}
                      onChange={(e) => handleSplitUpiChange(e.target.value)}
                      className="w-full px-2 py-1.5 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] font-mono-num text-xs"
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[10px] font-semibold text-[var(--gs-on-surface-variant)]">Card ₹</span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="Card ₹"
                      value={splitCardInr}
                      onChange={(e) => handleSplitCardChange(e.target.value)}
                      className="w-full px-2 py-1.5 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] font-mono-num text-xs"
                    />
                  </label>
                </div>
                {(() => {
                  const enteredPaise =
                    Math.round(Number(splitCashInr || 0) * 100) +
                    Math.round(Number(splitUpiInr || 0) * 100) +
                    Math.round(Number(splitCardInr || 0) * 100);
                  const diff = billSummary.totalPayable - enteredPaise;
                  return (
                    <p
                      className={`font-mono-num text-[11px] ${
                        diff === 0 ? "text-[var(--gs-success)] font-semibold" : "text-[var(--gs-secondary)]"
                      }`}
                    >
                      Split entered: {formatINR(enteredPaise)} / Total: {formatINR(billSummary.totalPayable)}
                      {diff === 0 ? " · Balanced" : diff > 0 ? ` · Balance remaining: ${formatINR(diff)}` : ` · Excess: ${formatINR(-diff)}`}
                    </p>
                  );
                })()}
              </div>
            )}

            {paymentMode === "CREDIT" && (
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <label className="text-xs font-semibold shrink-0">Due date *:</label>
                  <input
                    type="date"
                    required
                    min={todayISO}
                    value={creditDueDate}
                    onChange={(e) => setCreditDueDate(e.target.value)}
                    className="flex-1 px-2.5 py-1.5 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] text-xs"
                  />
                </div>
                {(!creditDueDate || creditDueDate < todayISO) && (
                  <p className="text-[11px] text-[var(--gs-error)]">
                    Due date must be today or a future date.
                  </p>
                )}
              </div>
            )}

            {staff?.is_owner && (
              <div className="flex items-center justify-between gap-2 text-xs">
                <label className="font-semibold text-[var(--gs-on-surface-variant)] shrink-0">
                  Invoice Date (Owner):
                </label>
                <div className="flex items-center gap-1.5 flex-1 justify-end">
                  <input
                    type="datetime-local"
                    value={customIssuedAt}
                    onChange={(e) => setCustomIssuedAt(e.target.value)}
                    className="px-2 py-1 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-lowest)] font-mono-num text-[11px]"
                  />
                  {customIssuedAt && (
                    <button
                      type="button"
                      onClick={() => setCustomIssuedAt("")}
                      className="text-[11px] font-semibold text-[var(--gs-secondary)] hover:underline"
                    >
                      Now
                    </button>
                  )}
                </div>
              </div>
            )}

            <button
              type="button"
              disabled={busy || billLines.length === 0}
              onClick={handleFinalizeBill}
              className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-[6px] bg-[var(--gs-primary)] text-[var(--gs-on-primary)] font-display font-bold text-sm disabled:opacity-50"
            >
              <Printer className="w-4 h-4" />
              <span>
                {busy
                  ? "Finalizing..."
                  : `Finalize & Print Bill · ${formatINR(billSummary.totalPayable)}`}
              </span>
            </button>
          </div>
        </section>
      </div>

      {/* Quick Register Modal */}
      {showQuickRegister && (
        <div className="no-print fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleQuickRegister}
            className="w-full max-w-sm rounded-[8px] border border-[var(--gs-outline)] bg-[var(--gs-surface-lowest)] p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display font-bold text-base">Register POS Customer</h2>
              <button type="button" onClick={() => setShowQuickRegister(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2">
              <label className="text-xs font-semibold">Mobile Number</label>
              <input
                type="tel"
                required
                value={regMobile}
                onChange={(e) => setRegMobile(e.target.value)}
                className="w-full px-3 py-2 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num text-sm"
              />
              <label className="text-xs font-semibold block pt-1">Customer Name</label>
              <input
                type="text"
                value={regName}
                onChange={(e) => setRegName(e.target.value)}
                className="w-full px-3 py-2 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] text-sm"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2 rounded-[6px] bg-[var(--gs-primary)] text-[var(--gs-on-primary)] text-xs font-semibold"
            >
              Register & Select Customer
            </button>
          </form>
        </div>
      )}

      {/* Held Bills Modal */}
      {showHeldModal && (
        <div className="no-print fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-[8px] border border-[var(--gs-outline)] bg-[var(--gs-surface-lowest)] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display font-bold text-base">Held Bills</h2>
              <button type="button" onClick={() => setShowHeldModal(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            {heldBills.length === 0 ? (
              <p className="text-xs text-[var(--gs-on-surface-variant)]">No held bills.</p>
            ) : (
              <div className="divide-y divide-[var(--gs-outline-variant)]">
                {heldBills.map((hb) => (
                  <div key={hb.id} className="py-2.5 flex items-center justify-between">
                    <div>
                      <p className="text-sm font-semibold">{hb.label}</p>
                      <p className="text-xs text-[var(--gs-on-surface-variant)]">{hb.items.length} line(s)</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleResumeHeldBill(hb)}
                      className="px-3 py-1 rounded-[6px] bg-[var(--gs-primary)] text-[var(--gs-on-primary)] text-xs font-semibold"
                    >
                      Resume
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Sell / Renew Membership Modal (adds plan into Bill Items) */}
      {showMembershipModal && (
        <div className="no-print fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-[8px] border border-[var(--gs-outline)] bg-[var(--gs-surface-lowest)] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display font-bold text-base">Add Membership to Bill</h2>
              <button type="button" onClick={() => setShowMembershipModal(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            {!customer ? (
              <p className="text-xs text-[var(--gs-error)]">
                Lookup and select a customer first before adding a membership plan to the bill.
              </p>
            ) : (
              <div className="space-y-3">
                <p className="text-xs">
                  Customer: <strong>{customer.full_name}</strong> ({customer.mobile})
                </p>
                <div className="space-y-1.5">
                  {membershipPlans.map((pl) => (
                    <label
                      key={pl.id}
                      className="flex items-center justify-between p-2.5 rounded-[6px] border border-[var(--gs-outline-variant)] cursor-pointer text-xs"
                    >
                      <span className="flex items-center gap-2">
                        <input
                          type="radio"
                          checked={selectedPlanId === pl.id}
                          onChange={() => setSelectedPlanId(pl.id)}
                        />
                        <span className="font-semibold">{pl.name}</span>
                        <span className="text-[var(--gs-on-surface-variant)]">
                          ({pl.duration_value} {pl.duration_unit.toLowerCase()})
                        </span>
                      </span>
                      <span className="font-mono-num font-bold">{formatINR(pl.price_paise)}</span>
                    </label>
                  ))}
                </div>
                <p className="text-[11px] text-[var(--gs-on-surface-variant)]">
                  Adding a membership places it directly into Bill Items so payment, invoice PDF/QR, and accounting match standard product sales.
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => handleAddMembershipToBill("SELL")}
                    className="flex-1 py-2 rounded-[6px] bg-[var(--gs-primary)] text-[var(--gs-on-primary)] text-xs font-semibold"
                  >
                    Add New Plan to Bill
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddMembershipToBill("RENEW")}
                    className="flex-1 py-2 rounded-[6px] border border-[var(--gs-primary)] text-[var(--gs-primary)] text-xs font-semibold"
                  >
                    Add Renewal to Bill
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Returns & QR Invoice Lookup Modal */}
      {showReturnsModal && (
        <div className="no-print fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-[8px] border border-[var(--gs-outline)] bg-[var(--gs-surface-lowest)] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display font-bold text-base">Invoice Lookup &amp; Return</h2>
              <button
                type="button"
                onClick={() => {
                  setShowQrScanner(false);
                  setShowReturnsModal(false);
                }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={returnInvSearch}
                onChange={(e) => {
                  const val = e.target.value;
                  setReturnInvSearch(val);
                  if (val.startsWith("{") && val.endsWith("}")) {
                    void handleLookupReturnInvoice(val);
                  }
                }}
                onKeyDown={(e) => e.key === "Enter" && void handleLookupReturnInvoice()}
                placeholder="Scan Invoice QR or enter INV-2026-0420"
                className="flex-1 px-3 py-2 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] font-mono-num text-xs"
              />
              <button
                type="button"
                onClick={() => setShowQrScanner((s) => !s)}
                title="Scan Invoice QR with Camera"
                className="inline-flex items-center gap-1 px-3 py-2 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)] text-xs font-semibold"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>{showQrScanner ? "Stop QR" : "Scan QR"}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleLookupReturnInvoice()}
                className="px-3 py-2 rounded-[6px] bg-[var(--gs-primary)] text-[var(--gs-on-primary)] text-xs font-semibold"
              >
                Find
              </button>
            </div>
            {showQrScanner && (
              <div className="rounded-[6px] border border-[var(--gs-outline-variant)] bg-black/90 p-2 space-y-1.5">
                <video ref={qrVideoRef} className="w-full max-h-48 object-cover rounded" muted playsInline />
                <p className="text-[11px] text-white/80 text-center">
                  Point camera at the QR code on the customer&apos;s PDF or printed invoice.
                </p>
              </div>
            )}
            {qrScanError && (
              <p className="text-xs text-[var(--gs-error)]">{qrScanError}</p>
            )}
            {returnError && (
              <div className="p-2.5 rounded-[6px] bg-[var(--gs-error-container)] text-[var(--gs-on-error-container)] text-xs font-semibold">
                {returnError}
              </div>
            )}
            {returnInvoice && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-mono-num font-bold">
                    {returnInvoice.invoice_number} ({returnInvoice.status})
                  </span>
                  {returnInvoice.previously_refunded_paise > 0 && (
                    <span className="font-mono-num text-[var(--gs-on-surface-variant)]">
                      Prev. refunded: {formatINR(returnInvoice.previously_refunded_paise)}
                    </span>
                  )}
                </div>
                {returnInvoice.status !== "COMPLETED" && (
                  <p className="text-xs font-semibold text-[var(--gs-error)]">
                    This invoice is voided and cannot be returned.
                  </p>
                )}
                {returnInvoice.credit_due_paise > 0 && (
                  <p className="p-2 rounded bg-[var(--gs-warning-container)] text-[var(--gs-on-warning-container)] text-[11px] font-semibold">
                    Unpaid Credit Due on invoice: {formatINR(returnInvoice.credit_due_paise)} — return credit reduces unpaid dues first before cash/UPI/store-credit refund.
                  </p>
                )}
                <div className="divide-y divide-[var(--gs-outline-variant)] border border-[var(--gs-outline-variant)] rounded-[6px] max-h-56 overflow-y-auto">
                  {returnInvoice.items.map((it) => (
                    <div key={it.id} className="p-2.5 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <p className="font-semibold truncate">{it.name}</p>
                        <p className="text-[11px] text-[var(--gs-on-surface-variant)]">
                          Purchased: {it.quantity} · Returned: {it.returned_quantity} · Returnable: {it.returnable_quantity}
                          {!it.is_returnable ? " · Membership (non-returnable here)" : ""}
                        </p>
                      </div>
                      <input
                        type="number"
                        min={0}
                        max={it.returnable_quantity}
                        disabled={!it.is_returnable || it.returnable_quantity === 0 || returnInvoice.status !== "COMPLETED"}
                        value={returnQtys[it.id] || 0}
                        onChange={(e) => {
                          const clamped = Math.max(0, Math.min(it.returnable_quantity, Number(e.target.value) || 0));
                          setReturnQtys((prev) => ({ ...prev, [it.id]: clamped }));
                        }}
                        className="w-16 px-2 py-1 rounded border border-[var(--gs-outline-variant)] font-mono-num disabled:opacity-50"
                      />
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  <select
                    value={returnMethod}
                    onChange={(e) => setReturnMethod(e.target.value)}
                    className="w-full px-3 py-2 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]"
                  >
                    <option value="CASH">Refund Cash</option>
                    <option value="UPI">Refund UPI</option>
                    <option value="ORIGINAL">Original Method</option>
                  </select>
                  <input
                    type="text"
                    placeholder="Return reason"
                    value={returnReason}
                    onChange={(e) => setReturnReason(e.target.value)}
                    className="w-full px-3 py-2 rounded-[6px] border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]"
                  />
                </div>
                <label className="flex items-center gap-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={returnRestock}
                    onChange={(e) => setReturnRestock(e.target.checked)}
                  />
                  <span>Restock returned units back into Store Floor inventory</span>
                </label>
                <button
                  type="button"
                  disabled={returnBusy || returnInvoice.status !== "COMPLETED"}
                  onClick={handleSubmitReturn}
                  className="w-full py-2 rounded-[6px] bg-[var(--gs-secondary)] text-[var(--gs-on-secondary)] text-xs font-semibold disabled:opacity-50"
                >
                  {returnBusy ? "Processing..." : "Process Return & Update Loyalty"}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Owner Shift Close & Cash Movement Modal */}
      {showShiftModal && (
        <div className="no-print fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-[8px] border border-[var(--gs-outline)] bg-[var(--gs-surface-lowest)] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display font-bold text-base">Register Shift & Cash Drawer</h2>
              <button type="button" onClick={() => setShowShiftModal(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            {shift ? (
              <div className="space-y-3 text-xs">
                <p>
                  Active Shift: <strong>{shift.cashier_name}</strong> · Opening cash:{" "}
                  <span className="font-mono-num">{formatINR(shift.opening_cash_paise)}</span>
                </p>
                {staff.is_owner ? (
                  <>
                    <div className="p-3 rounded-[6px] border border-[var(--gs-outline-variant)] space-y-2">
                      <p className="font-semibold flex items-center gap-1">
                        <Wallet className="w-3.5 h-3.5" /> Owner Cash-In / Cash-Out
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        <select
                          value={cashMoveType}
                          onChange={(e) => setCashMoveType(e.target.value as "CASH_IN" | "CASH_OUT")}
                          className="px-2 py-1.5 rounded border border-[var(--gs-outline-variant)] bg-[var(--gs-surface-low)]"
                        >
                          <option value="CASH_IN">Cash In</option>
                          <option value="CASH_OUT">Cash Out</option>
                        </select>
                        <input
                          type="number"
                          placeholder="Amount ₹"
                          value={cashMoveInr}
                          onChange={(e) => setCashMoveInr(e.target.value)}
                          className="px-2 py-1.5 rounded border border-[var(--gs-outline-variant)] font-mono-num"
                        />
                      </div>
                      <input
                        type="text"
                        placeholder="Reason"
                        value={cashMoveReason}
                        onChange={(e) => setCashMoveReason(e.target.value)}
                        className="w-full px-2 py-1.5 rounded border border-[var(--gs-outline-variant)]"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch("/api/pos/cash-movements", {
                            method: "POST",
                            body: JSON.stringify({
                              movement_type: cashMoveType,
                              amount_paise: Math.round(Number(cashMoveInr || 0) * 100),
                              reason: cashMoveReason,
                              shift_id: shift.id,
                            }),
                          });
                          setCashMoveInr("");
                          setCashMoveReason("");
                          setStatusBanner({ type: "ok", text: "Owner cash movement recorded." });
                        }}
                        className="px-3 py-1.5 rounded bg-[var(--gs-primary)] text-[var(--gs-on-primary)] font-semibold"
                      >
                        Post Cash Movement
                      </button>
                    </div>

                    <div className="p-3 rounded-[6px] border border-[var(--gs-outline-variant)] space-y-2">
                      <p className="font-semibold">Close Shift (Owner Only)</p>
                      <input
                        type="number"
                        placeholder="Counted Drawer Cash ₹"
                        value={countedCashInr}
                        onChange={(e) => setCountedCashInr(e.target.value)}
                        className="w-full px-2 py-1.5 rounded border border-[var(--gs-outline-variant)] font-mono-num"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/api/pos/shifts/${shift.id}/close`, {
                            method: "POST",
                            body: JSON.stringify({
                              counted_cash_paise: Math.round(Number(countedCashInr || 0) * 100),
                            }),
                          });
                          setShowShiftModal(false);
                          await loadPosData();
                        }}
                        className="w-full py-1.5 rounded bg-[var(--gs-secondary)] text-[var(--gs-on-secondary)] font-semibold"
                      >
                        Close Register Shift
                      </button>
                    </div>
                  </>
                ) : (
                  <p className="text-[var(--gs-warning)]">
                    Only the store owner can close shifts or record cash-in/out movements.
                  </p>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={async () => {
                  await apiFetch("/api/pos/shifts/open", {
                    method: "POST",
                    body: JSON.stringify({ opening_cash_paise: 200000 }),
                  });
                  setShowShiftModal(false);
                  await loadPosData();
                }}
                className="w-full py-2 rounded-[6px] bg-[var(--gs-primary)] text-[var(--gs-on-primary)] text-xs font-semibold"
              >
                Open Register Shift (₹2,000 float)
              </button>
            )}
          </div>
        </div>
      )}

      {/* Printable Receipt Preview Modal (80mm / A5 / A4) */}
      {receipt && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white text-neutral-900 rounded-[8px] border border-neutral-300 p-5 space-y-4 w-full max-w-2xl my-auto">
            <div className="no-print space-y-3 border-b border-neutral-200 pb-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-display font-bold text-sm">Receipt Print Preview</span>
                <button
                  type="button"
                  onClick={() => setReceipt(null)}
                  aria-label="Close receipt preview"
                  className="p-1.5 rounded hover:bg-neutral-100 text-neutral-600"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  {(["80MM", "A5", "A4"] as const).map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => setPrintFormat(fmt)}
                      className={`px-2.5 py-1 rounded-full text-xs font-semibold border whitespace-nowrap ${
                        printFormat === fmt ? "bg-black text-[#FFB70F] border-black" : "border-neutral-300 hover:bg-neutral-50"
                      }`}
                    >
                      {fmt}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={`/api/pos/invoices/${receipt.invoice.id}/pdf`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-neutral-300 text-xs font-semibold hover:bg-neutral-100 whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download PDF (QR)</span>
                  </a>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiFetch(`/api/pos/invoices/${receipt.invoice.id}/resend-receipt`, { method: "POST" });
                      setStatusBanner({ type: "ok", text: "WhatsApp receipt queued/resent." });
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-neutral-300 text-xs font-semibold hover:bg-neutral-100 whitespace-nowrap shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Resend WhatsApp</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-black text-[#FFB70F] text-xs font-bold hover:bg-neutral-900 whitespace-nowrap shrink-0"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Print</span>
                  </button>
                </div>
              </div>
            </div>

            <div
              className={`mx-auto border border-dashed border-neutral-300 p-4 space-y-3 ${
                printFormat === "80MM" ? "max-w-[300px] text-xs" : printFormat === "A5" ? "max-w-[500px] text-xs" : "w-full text-sm"
              }`}
            >
              <div className="text-center space-y-0.5 border-b pb-2">
                <p className="font-bold text-base">{receipt.store.legal_name || receipt.store.name}</p>
                {receipt.store.legal_name && receipt.store.legal_name !== receipt.store.name && (
                  <p className="text-[11px]">{receipt.store.name}</p>
                )}
                {receipt.store.is_gst_registered && receipt.store.gstin && (
                  <p className="font-mono-num text-[11px]">GSTIN: {receipt.store.gstin}</p>
                )}
                <p className="text-[11px]">
                  {receipt.store.address}
                  {receipt.store.phone ? ` · ${receipt.store.phone}` : ""}
                </p>
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <div className="space-y-0.5">
                  <div className="font-mono-num font-bold">{receipt.invoice.invoice_number}</div>
                  <div>{formatDateTime(receipt.invoice.issued_at)}</div>
                  <div>
                    Customer: {receipt.invoice.customer_name || "Customer"} ({receipt.invoice.customer_mobile})
                  </div>
                </div>
                <div className="shrink-0 p-1 bg-white border border-neutral-200 rounded">
                  <QRCodeSVG value={receipt.invoice.invoice_number} size={58} />
                </div>
              </div>
              <div className="border-y py-2 space-y-1">
                {receipt.invoice.items.map((it, idx) => (
                  <div key={idx} className="flex justify-between gap-2">
                    <span>
                      {it.name} × {it.quantity}
                    </span>
                    <span className="font-mono-num">{formatINR(it.line_total_paise)}</span>
                  </div>
                ))}
              </div>
              <div className="space-y-0.5">
                {receipt.invoice.member_savings_paise > 0 && (
                  <div className="flex justify-between text-[11px] text-rose-700">
                    <span>Member Savings</span>
                    <span className="font-mono-num">−{formatINR(receipt.invoice.member_savings_paise)}</span>
                  </div>
                )}
                <div className="flex justify-between font-bold">
                  <span>Total Payable</span>
                  <span className="font-mono-num">{formatINR(receipt.invoice.total_paise)}</span>
                </div>
                <div className="flex justify-between text-[11px]">
                  <span>Paid: {formatINR(receipt.invoice.paid_paise)}</span>
                  <span>Due: {formatINR(receipt.invoice.credit_due_paise)}</span>
                </div>
              </div>
              {receipt.store.receipt_footer && (
                <p className="text-center text-[11px] pt-2 border-t">{receipt.store.receipt_footer}</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
