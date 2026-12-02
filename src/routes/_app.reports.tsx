import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import type { DateRange } from "react-day-picker";
import { escapeHtml } from "@/lib/security";
import {
  Download,
  FileSpreadsheet,
  FileText,
  TrendingUp,
  Users,
  Package,
  CreditCard,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  Area,
  AreaChart,
} from "recharts";
import { AppHeader } from "@/components/app-header";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { formatINR, formatDate } from "@/lib/types";
import { supabase } from "@/lib/supabase";

export const Route = createFileRoute("/_app/reports")({
  head: () => ({ meta: [{ title: "Reports — AromaHut Perfumes" }] }),
  component: ReportsPage,
});

type Period = "daily" | "weekly" | "monthly" | "yearly";
type Tab = "overview" | "products" | "customers" | "payments";
type CustomRange = { from: string; to: string };

// ─── Constants ────────────────────────────────────────────────────────────────
const IST_MS = 5.5 * 60 * 60 * 1000; // UTC+5:30 offset in ms
const MONTH_NAMES_FULL = [
  "January","February","March","April","May","June",
  "July","August","September","October","November","December",
];
const MONTH_NAMES_SHORT = [
  "Jan","Feb","Mar","Apr","May","Jun",
  "Jul","Aug","Sep","Oct","Nov","Dec",
];

// ─── Date helpers ─────────────────────────────────────────────────────────────

/** IST year/month/day for a UTC ms timestamp */
function toISTComponents(ms: number) {
  const ist = new Date(ms + IST_MS);
  return {
    year:  ist.getUTCFullYear(),
    month: ist.getUTCMonth() + 1, // 1-12
    day:   ist.getUTCDate(),
  };
}

/**
 * Returns the ISO string for the start of a given IST day (year, month, day).
 * month is 1-indexed.
 */
function istDayStartISO(year: number, month: number, day: number): string {
  // IST midnight = UTC (day start) - 5h30m
  return new Date(Date.UTC(year, month - 1, day) - IST_MS).toISOString();
}

/** Format YYYY-MM-DD in IST from epoch ms */
function toISTDateString(ms: number): string {
  const ist = toISTComponents(ms);
  return `${ist.year}-${String(ist.month).padStart(2, "0")}-${String(ist.day).padStart(2, "0")}`;
}

/** Normalize a CustomRange so from <= to */
function normalizeCustomRange(range: CustomRange): CustomRange {
  return range.from <= range.to ? range : { from: range.to, to: range.from };
}

/**
 * Compute [startISO, endISO] for the selected period or custom date range.
 * endISO is exclusive (strict less-than).
 */
function computeDateRange(
  period: Period,
  customRange: CustomRange | null,
  selMonth: number,
  selYear: number
): { startISO: string; endISO: string | null } {
  if (customRange) {
    const { from, to } = normalizeCustomRange(customRange);
    const [fy, fm, fd] = from.split("-").map(Number);
    const [ty, tm, td] = to.split("-").map(Number);
    return {
      startISO: istDayStartISO(fy, fm, fd),
      endISO:   istDayStartISO(ty, tm, td + 1),
    };
  }

  const ist = toISTComponents(Date.now());

  switch (period) {
    case "daily":
      return {
        startISO: istDayStartISO(ist.year, ist.month, ist.day),
        endISO:   istDayStartISO(ist.year, ist.month, ist.day + 1),
      };

    case "weekly": {
      const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
      const istAgo = toISTComponents(sevenDaysAgo.getTime());
      return {
        startISO: istDayStartISO(istAgo.year, istAgo.month, istAgo.day),
        endISO:   istDayStartISO(ist.year, ist.month, ist.day + 1),
      };
    }

    case "monthly":
      // Start: 1st of selected month at IST midnight
      // End:   1st of next month at IST midnight (exclusive)
      return {
        startISO: new Date(Date.UTC(selYear, selMonth - 1, 1) - IST_MS).toISOString(),
        endISO:   new Date(Date.UTC(selYear, selMonth,     1) - IST_MS).toISOString(),
      };

    case "yearly":
      return {
        startISO: new Date(Date.UTC(selYear,     0, 1) - IST_MS).toISOString(),
        endISO:   new Date(Date.UTC(selYear + 1, 0, 1) - IST_MS).toISOString(),
      };

    default:
      return {
        startISO: new Date(Date.UTC(selYear, selMonth - 1, 1) - IST_MS).toISOString(),
        endISO:   new Date(Date.UTC(selYear, selMonth,     1) - IST_MS).toISOString(),
      };
  }
}

/**
 * Build a zero-filled chart array for the selected period or custom range.
 * Returns the skeleton; caller fills revenue/orders from actual purchases.
 */
function buildChartSkeleton(
  period: Period,
  customRange: CustomRange | null,
  selMonth: number,
  selYear: number
): { label: string; dayKey?: string; monthKey?: string; monthIdx?: number; revenue: number; orders: number }[] {
  if (customRange) {
    const { from, to } = normalizeCustomRange(customRange);
    const [fy, fm, fd] = from.split("-").map(Number);
    const [ty, tm, td] = to.split("-").map(Number);
    const startUTC = Date.UTC(fy, fm - 1, fd);
    const endUTC   = Date.UTC(ty, tm - 1, td);
    const totalDays = Math.round((endUTC - startUTC) / (24 * 60 * 60 * 1000)) + 1;

    if (totalDays > 90) {
      // Group by month for multi-month ranges so the chart remains legible
      const buckets: { label: string; monthKey: string; revenue: number; orders: number }[] = [];
      let y = fy;
      let m = fm;
      while (y < ty || (y === ty && m <= tm)) {
        buckets.push({
          label: `${MONTH_NAMES_SHORT[m - 1]} ${String(y).slice(-2)}`,
          monthKey: `${y}-${String(m).padStart(2, "0")}`,
          revenue: 0,
          orders: 0,
        });
        m++;
        if (m > 12) { m = 1; y++; }
      }
      return buckets;
    }

    return Array.from({ length: totalDays }, (_, i) => {
      const dt = new Date(Date.UTC(fy, fm - 1, fd + i));
      const y = dt.getUTCFullYear();
      const m = dt.getUTCMonth() + 1;
      const d = dt.getUTCDate();
      return {
        label: `${String(d).padStart(2, "0")} ${MONTH_NAMES_SHORT[m - 1]}`,
        dayKey: `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
        revenue: 0,
        orders: 0,
      };
    });
  }

  if (period === "monthly") {
    const daysInMonth = new Date(selYear, selMonth, 0).getDate(); // correct last-day-of-month
    const mShort = MONTH_NAMES_SHORT[selMonth - 1];
    return Array.from({ length: daysInMonth }, (_, i) => ({
      label: `${String(i + 1).padStart(2, "0")} ${mShort}`,
      dayKey: `${selYear}-${String(selMonth).padStart(2, "0")}-${String(i + 1).padStart(2, "0")}`,
      revenue: 0,
      orders: 0,
    }));
  }

  if (period === "yearly") {
    return MONTH_NAMES_SHORT.map((m, idx) => ({
      label: m,
      monthIdx: idx,
      revenue: 0,
      orders: 0,
    }));
  }

  if (period === "weekly") {
    const result = [];
    for (let i = 6; i >= 0; i--) {
      const ms  = Date.now() - i * 24 * 60 * 60 * 1000;
      const ist = toISTComponents(ms);
      const key = `${ist.year}-${String(ist.month).padStart(2, "0")}-${String(ist.day).padStart(2, "0")}`;
      result.push({
        label:   `${String(ist.day).padStart(2, "0")} ${MONTH_NAMES_SHORT[ist.month - 1]}`,
        dayKey:  key,
        revenue: 0,
        orders:  0,
      });
    }
    return result;
  }

  // Daily — single bucket
  const ist = toISTComponents(Date.now());
  return [{
    label:   `${String(ist.day).padStart(2, "0")} ${MONTH_NAMES_SHORT[ist.month - 1]}`,
    dayKey:  `${ist.year}-${String(ist.month).padStart(2, "0")}-${String(ist.day).padStart(2, "0")}`,
    revenue: 0,
    orders:  0,
  }];
}

/** Fill a skeleton chart with actual purchase data */
function fillChart(
  skeleton: ReturnType<typeof buildChartSkeleton>,
  purchases: any[],
  period: Period,
  customRange: CustomRange | null
): { label: string; revenue: number; orders: number }[] {
  const filled = skeleton.map(b => ({ ...b }));

  for (const p of purchases) {
    const ist = toISTComponents(new Date(p.purchase_date).getTime());
    const dayKey   = `${ist.year}-${String(ist.month).padStart(2, "0")}-${String(ist.day).padStart(2, "0")}`;
    const monthKey = `${ist.year}-${String(ist.month).padStart(2, "0")}`;

    if (customRange) {
      const bucket = filled.find(b => (b.monthKey ? b.monthKey === monthKey : b.dayKey === dayKey));
      if (bucket) { bucket.revenue += p.total_amount; bucket.orders += 1; }
    } else if (period === "yearly") {
      const bucket = filled.find(b => b.monthIdx === ist.month - 1);
      if (bucket) { bucket.revenue += p.total_amount; bucket.orders += 1; }
    } else {
      const bucket = filled.find(b => b.dayKey === dayKey);
      if (bucket) { bucket.revenue += p.total_amount; bucket.orders += 1; }
    }
  }

  return filled.map(({ label, revenue, orders }) => ({ label, revenue, orders }));
}

/** Format YYYY-MM-DD → "10 Aug 2026" */
function formatExactDate(d: string) {
  return new Date(d + "T12:00:00+05:30").toLocaleDateString("en-IN", {
    day: "2-digit", month: "short", year: "numeric",
  });
}

/** Format YYYY-MM-DD → "10 Aug" */
function formatShortDay(d: string) {
  return new Date(d + "T12:00:00+05:30").toLocaleDateString("en-IN", {
    day: "2-digit", month: "short",
  });
}

/** Format Date from Calendar cell → "YYYY-MM-DD" */
function toLocalYMD(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** Parse "YYYY-MM-DD" at local noon so Calendar renders the exact day */
function fromYMD(ymd: string): Date {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(y, m - 1, d, 12, 0, 0);
}

// ─── Component ────────────────────────────────────────────────────────────────

function ReportsPage() {
  const nowIST   = toISTComponents(Date.now());
  const todayYMD = toISTDateString(Date.now());

  const [period,       setPeriod]       = useState<Period>("monthly");
  const [tab,          setTab]          = useState<Tab>("overview");
  const [loading,      setLoading]      = useState(true);
  const [customRange,  setCustomRange]  = useState<CustomRange | null>(null);
  const [selMonth,     setSelMonth]     = useState(nowIST.month);  // 1-12
  const [selYear,      setSelYear]      = useState(nowIST.year);
  const [rangeOpen,    setRangeOpen]    = useState(false);
  const [draftFrom,    setDraftFrom]    = useState(todayYMD);
  const [draftTo,      setDraftTo]      = useState(todayYMD);

  const [stats, setStats] = useState({
    revenue: 0, orders: 0, avgOrder: 0,
    customers: 0, repeatCustomers: 0,
    todayRevenue: 0, currentMonthRevenue: 0,
  });
  const [chartData, setChartData] = useState<{ label: string; revenue: number; orders: number }[]>([]);
  const [topProducts, setTopProducts] = useState<{ name: string; revenue: number; qty: number; orders: number }[]>([]);
  const [topCustomers, setTopCustomers] = useState<{ name: string; phone: string; total: number; count: number; avg: number; last: string }[]>([]);
  const [paymentSummary, setPaymentSummary] = useState<Record<string, number>>({});
  const [paymentTxns, setPaymentTxns] = useState<{ invoice: string; customer: string; date: string; method: string; upiAccount: string | null; amount: number }[]>([]);

  // ── Navigation helpers ────────────────────────────────────────────────────

  const isNextDisabled = () => {
    if (period === "yearly")  return selYear  >= nowIST.year;
    if (period === "monthly") return selYear  >= nowIST.year && selMonth >= nowIST.month;
    return true;
  };

  const goToPrev = () => {
    if (period === "yearly") { setSelYear(y => y - 1); return; }
    if (selMonth === 1) { setSelMonth(12); setSelYear(y => y - 1); }
    else setSelMonth(m => m - 1);
  };

  const goToNext = () => {
    if (isNextDisabled()) return;
    if (period === "yearly") { setSelYear(y => y + 1); return; }
    if (selMonth === 12) { setSelMonth(1); setSelYear(y => y + 1); }
    else setSelMonth(m => m + 1);
  };

  // ── Period label ─────────────────────────────────────────────────────────

  const formatCustomRangeLabel = (range: CustomRange): string => {
    const { from, to } = normalizeCustomRange(range);
    if (from === to) return formatExactDate(from);
    const sameYear = from.slice(0, 4) === to.slice(0, 4);
    return sameYear
      ? `${formatShortDay(from)} – ${formatExactDate(to)}`
      : `${formatExactDate(from)} – ${formatExactDate(to)}`;
  };

  const getPeriodLabel = (): string => {
    if (customRange) {
      const { from, to } = normalizeCustomRange(customRange);
      return from === to ? formatExactDate(from) : "Custom Range";
    }
    if (period === "monthly") return `${MONTH_NAMES_FULL[selMonth - 1]} ${selYear}`;
    if (period === "yearly")  return `Year ${selYear}`;
    if (period === "daily")   return "Today";
    if (period === "weekly")  return "Last 7 Days";
    return "Monthly";
  };

  const getDateRangeLabel = (): string => {
    if (customRange) return formatCustomRangeLabel(customRange);
    if (period === "monthly") {
      const daysInMonth = new Date(selYear, selMonth, 0).getDate();
      return `${MONTH_NAMES_FULL[selMonth - 1]} 1 – ${MONTH_NAMES_FULL[selMonth - 1]} ${daysInMonth}, ${selYear}`;
    }
    if (period === "yearly")  return `1 Jan – 31 Dec, ${selYear}`;
    if (period === "daily")   return new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "long", year: "numeric" });
    if (period === "weekly")  return "Last 7 days";
    return "";
  };

  const getExportFilename = (): string => {
    if (customRange) {
      const { from, to } = normalizeCustomRange(customRange);
      return from === to ? from : `${from}_to_${to}`;
    }
    if (period === "monthly") return `${MONTH_NAMES_SHORT[selMonth - 1]}_${selYear}`;
    if (period === "yearly")  return `Year_${selYear}`;
    return period;
  };

  // ── Data fetch ────────────────────────────────────────────────────────────

  useEffect(() => {
    (async () => {
      setLoading(true);

      const { startISO, endISO } = computeDateRange(period, customRange, selMonth, selYear);

      // Always compute today's and current-month's revenue for the reference cards
      const ist     = toISTComponents(Date.now());
      const todayStartISO       = istDayStartISO(ist.year, ist.month, ist.day);
      const currMonthStartISO   = new Date(Date.UTC(ist.year, ist.month - 1, 1) - IST_MS).toISOString();
      const currMonthEndISO     = new Date(Date.UTC(ist.year, ist.month,     1) - IST_MS).toISOString();

      /**
       * ── Paginated fetch — bypasses Supabase's hard 1 000-row cap ──────────
       *
       * Supabase PostgREST returns at most 1 000 rows per request by default.
       * For yearly (or any high-volume) periods this silently truncates the
       * result, making totals and order counts wrong.
       *
       * We loop in pages of 1 000 until a page comes back with fewer than
       * 1 000 rows, then merge everything into a single array.
       */
      async function fetchAllPurchases(
        startISO: string,
        endISO: string | null,
        columns = "id, invoice_number, total_amount, purchase_date, customer_id, payment_method, upi_account, customers(customer_name, phone_number)"
      ): Promise<any[]> {
        const PAGE = 1000;
        let all: any[] = [];
        let from = 0;
        while (true) {
          let q = supabase
            .from("purchases")
            .select(columns)
            .gte("purchase_date", startISO)
            .order("purchase_date", { ascending: true })
            .range(from, from + PAGE - 1);
          if (endISO) q = q.lt("purchase_date", endISO);
          const { data, error } = await q;
          if (error) throw error;
          const rows = data ?? [];
          all = all.concat(rows);
          if (rows.length < PAGE) break; // last page — we're done
          from += PAGE;
        }
        return all;
      }

      async function fetchAllAmounts(
        startISO: string,
        endISO: string | null
      ): Promise<{ total_amount: number }[]> {
        const PAGE = 1000;
        let all: { total_amount: number }[] = [];
        let from = 0;
        while (true) {
          let q = supabase
            .from("purchases")
            .select("total_amount")
            .gte("purchase_date", startISO)
            .range(from, from + PAGE - 1);
          if (endISO) q = q.lt("purchase_date", endISO);
          const { data, error } = await q;
          if (error) throw error;
          const rows = (data ?? []) as { total_amount: number }[];
          all = all.concat(rows);
          if (rows.length < PAGE) break;
          from += PAGE;
        }
        return all;
      }

      const [purchases, todayPurchases, currMonthPurchases] = await Promise.all([
        fetchAllPurchases(startISO, endISO),
        fetchAllAmounts(todayStartISO, null),
        fetchAllAmounts(currMonthStartISO, currMonthEndISO),
      ]);

      const list = purchases as any[];
      const revenue = list.reduce((s, p) => s + (p.total_amount ?? 0), 0);

      const customerIds = list.filter(p => p.customer_id).map(p => p.customer_id);
      const uniqueCustomers = new Set(customerIds).size;
      const customerCounts = new Map<string, number>();
      customerIds.forEach(id => customerCounts.set(id, (customerCounts.get(id) ?? 0) + 1));
      const repeatCustomers = Array.from(customerCounts.values()).filter(c => c > 1).length;

      setStats({
        revenue,
        orders:              list.length,
        avgOrder:            list.length > 0 ? Math.round(revenue / list.length) : 0,
        customers:           uniqueCustomers,
        repeatCustomers,
        todayRevenue:        todayPurchases.reduce((s, p) => s + (p.total_amount ?? 0), 0),
        currentMonthRevenue: currMonthPurchases.reduce((s, p) => s + (p.total_amount ?? 0), 0),
      });

      // ── Chart (zero-filled for every period) ───────────────────────────
      const skeleton = buildChartSkeleton(period, customRange, selMonth, selYear);
      setChartData(fillChart(skeleton, list, period, customRange));

      // ── Payment summary ──────────────────────────────────────────────────
      const pSummary: Record<string, number> = {};
      const addTo = (key: string, amt: number) => { pSummary[key] = (pSummary[key] ?? 0) + amt; };

      const mixedIds = list.filter(p => p.payment_method === "Mixed").map(p => p.id);
      let mixedAllocs: any[] = [];
      for (let i = 0; i < mixedIds.length; i += 50) {
        const chunk = mixedIds.slice(i, i + 50);
        if (!chunk.length) break;
        const { data: rows } = await supabase
          .from("purchase_payments")
          .select("purchase_id, payment_method, amount")
          .in("purchase_id", chunk);
        mixedAllocs = mixedAllocs.concat(rows ?? []);
      }
      const mixedMap = new Map<string, { payment_method: string; amount: number }[]>();
      mixedAllocs.forEach((r: any) => {
        const arr = mixedMap.get(r.purchase_id) ?? [];
        arr.push({ payment_method: r.payment_method, amount: r.amount });
        mixedMap.set(r.purchase_id, arr);
      });

      list.forEach((p: any) => {
        const method: string = p.payment_method ?? "Cash";
        const amount: number = p.total_amount   ?? 0;
        if (method === "Mixed") {
          (mixedMap.get(p.id) ?? []).forEach(a => {
            const sub = a.payment_method ?? "Cash";
            addTo(sub === "UPI" ? "UPI 3" : sub, a.amount);
          });
        } else if (method === "UPI") {
          const acc = (p.upi_account as string | null)?.toLowerCase().trim();
          if      (acc === "upi_1" || acc === "upi 1" || acc === "upi1" || acc === "1") addTo("UPI 1", amount);
          else if (acc === "upi_2" || acc === "upi 2" || acc === "upi2" || acc === "2") addTo("UPI 2", amount);
          else                                                                           addTo("UPI 3", amount);
        } else {
          addTo(method, amount);
        }
      });
      setPaymentSummary(pSummary);

      setPaymentTxns(list.map((p: any) => ({
        invoice:    p.invoice_number ?? "",
        customer:   p.customers?.customer_name ?? "Walk-in Customer",
        date:       p.purchase_date,
        method:     p.payment_method ?? "Cash",
        upiAccount: p.upi_account ?? null,
        amount:     p.total_amount ?? 0,
      })));

      // ── Top products ────────────────────────────────────────────────────
      const purchaseIds = list.map(p => p.id);
      let allItems: any[] = [];
      for (let i = 0; i < purchaseIds.length; i += 50) {
        const chunk = purchaseIds.slice(i, i + 50);
        const { data: items } = await supabase
          .from("purchase_items")
          .select("product_name, quantity, total, purchase_id")
          .in("purchase_id", chunk);
        allItems = allItems.concat(items ?? []);
      }
      const prodMap = new Map<string, { revenue: number; qty: number; orders: Set<string> }>();
      allItems.forEach((i: any) => {
        const cur = prodMap.get(i.product_name) ?? { revenue: 0, qty: 0, orders: new Set<string>() };
        cur.revenue += i.total;
        cur.qty     += i.quantity;
        cur.orders.add(i.purchase_id);
        prodMap.set(i.product_name, cur);
      });
      setTopProducts(
        Array.from(prodMap.entries())
          .map(([name, v]) => ({ name, revenue: v.revenue, qty: v.qty, orders: v.orders.size }))
          .sort((a, b) => b.revenue - a.revenue)
      );

      // ── Top customers ───────────────────────────────────────────────────
      const custMap = new Map<string, { name: string; phone: string; total: number; count: number; last: string }>();
      list.forEach((p: any) => {
        if (!p.customer_id) return;
        const cur = custMap.get(p.customer_id) ?? {
          name:  p.customers?.customer_name ?? "Unknown",
          phone: p.customers?.phone_number  ?? "",
          total: 0, count: 0, last: p.purchase_date,
        };
        cur.total += p.total_amount;
        cur.count += 1;
        custMap.set(p.customer_id, cur);
      });
      setTopCustomers(
        Array.from(custMap.values())
          .map(c => ({ ...c, avg: c.count > 0 ? Math.round(c.total / c.count) : 0 }))
          .sort((a, b) => b.total - a.total)
      );

      setLoading(false);
    })();
  }, [period, customRange, selMonth, selYear]);

  // ── Exports ───────────────────────────────────────────────────────────────

  const periodLabel    = getPeriodLabel();
  const dateRangeLabel = getDateRangeLabel();
  const exportFilename = getExportFilename();

  const exportCSV = () => {
    let csv = `AromaHut Perfumes — ${tab.charAt(0).toUpperCase() + tab.slice(1)} Report\n`;
    csv += `Period: ${periodLabel}\nDate Range: ${dateRangeLabel}\nGenerated: ${new Date().toLocaleString("en-IN")}\n\n`;

    const csvSafe = (val: unknown) => {
      const s = String(val ?? "").replace(/"/g, '""');
      return /^[=+\-@\t\r]/.test(s) ? `"'${s}"` : `"${s}"`;
    };

    if (tab === "overview") {
      csv += `Metric,Value\nRevenue,${stats.revenue}\nOrders,${stats.orders}\nAvg Order,${stats.avgOrder}\nCustomers,${stats.customers}\nRepeat Customers,${stats.repeatCustomers}\n\n`;
      csv += "Date,Revenue,Orders\n";
      chartData.forEach(d => { csv += `${csvSafe(d.label)},${d.revenue},${d.orders}\n`; });
      csv += "\nPayment Collection Summary\nPayment Method,Amount\n";
      Object.entries(paymentSummary).forEach(([k, v]) => { csv += `${csvSafe(k)},${v}\n`; });
    } else if (tab === "payments") {
      csv += "Invoice,Customer,Date,Method,Amount\n";
      paymentTxns.forEach(t => {
        const method = t.method === "UPI" && t.upiAccount
          ? `UPI (${t.upiAccount.replace("upi_", "UPI ")})`
          : t.method;
        csv += `${csvSafe(t.invoice)},${csvSafe(t.customer)},${csvSafe(t.date)},${csvSafe(method)},${t.amount}\n`;
      });
    } else if (tab === "products") {
      csv += "Product,Revenue,Units Sold,Orders\n";
      topProducts.forEach(p => { csv += `${csvSafe(p.name)},${p.revenue},${p.qty},${p.orders}\n`; });
    } else {
      csv += "Customer,Phone,Total Spent,Orders,Avg Order,Last Purchase\n";
      topCustomers.forEach(c => { csv += `${csvSafe(c.name)},${csvSafe(c.phone)},${c.total},${c.count},${c.avg},${csvSafe(c.last)}\n`; });
    }
    download(csv, `aromahut_${tab}_${exportFilename}.csv`, "text/csv");
  };

  const exportExcel = () => {
    let html = `<html><head><meta charset='utf-8'><style>
      body{font-family:sans-serif}table{border-collapse:collapse;width:100%}
      th{background:#f5f0eb;padding:8px;border:1px solid #ddd}
      td{padding:8px;border:1px solid #ddd}
      h1{color:#8B5E3C}h2{color:#666;font-size:14px}
    </style></head><body>`;
    html += `<h1>AromaHut Perfumes — ${escapeHtml(tab.charAt(0).toUpperCase() + tab.slice(1))} Report</h1>`;
    html += `<h2>Period: ${escapeHtml(periodLabel)} | ${escapeHtml(dateRangeLabel)} | Generated: ${escapeHtml(new Date().toLocaleString("en-IN"))}</h2>`;
    html += "<table>";

    if (tab === "products") {
      html += "<tr><th>#</th><th>Product</th><th>Revenue</th><th>Units Sold</th><th>Orders</th></tr>";
      topProducts.forEach((p, i) => { html += `<tr><td>${i+1}</td><td>${escapeHtml(p.name)}</td><td>₹${p.revenue.toLocaleString("en-IN")}</td><td>${p.qty}</td><td>${p.orders}</td></tr>`; });
    } else if (tab === "customers") {
      html += "<tr><th>#</th><th>Customer</th><th>Phone</th><th>Total Spent</th><th>Orders</th><th>Avg Order</th></tr>";
      topCustomers.forEach((c, i) => { html += `<tr><td>${i+1}</td><td>${escapeHtml(c.name)}</td><td>${escapeHtml(c.phone)}</td><td>₹${c.total.toLocaleString("en-IN")}</td><td>${c.count}</td><td>₹${c.avg.toLocaleString("en-IN")}</td></tr>`; });
    } else if (tab === "payments") {
      html += "<tr><th>#</th><th>Invoice</th><th>Customer</th><th>Date</th><th>Method</th><th>Amount</th></tr>";
      paymentTxns.forEach((t, i) => {
        const method = t.method === "UPI" && t.upiAccount ? `UPI (${t.upiAccount.replace("upi_", "UPI ")})` : t.method;
        html += `<tr><td>${i+1}</td><td>${escapeHtml(t.invoice)}</td><td>${escapeHtml(t.customer)}</td><td>${escapeHtml(t.date.slice(0,10))}</td><td>${escapeHtml(method)}</td><td>₹${t.amount.toLocaleString("en-IN")}</td></tr>`;
      });
    } else {
      html += "<tr><th>Metric</th><th>Value</th></tr>";
      html += `<tr><td>Revenue</td><td>₹${stats.revenue.toLocaleString("en-IN")}</td></tr>`;
      html += `<tr><td>Orders</td><td>${stats.orders}</td></tr>`;
      html += `<tr><td>Avg Order</td><td>₹${stats.avgOrder.toLocaleString("en-IN")}</td></tr>`;
      html += `<tr><td>Customers</td><td>${stats.customers}</td></tr>`;
      html += "<tr><td colspan='2'><b>Payment Collection Summary</b></td></tr>";
      Object.entries(paymentSummary).forEach(([k, v]) => { html += `<tr><td>${escapeHtml(k)}</td><td>₹${v.toLocaleString("en-IN")}</td></tr>`; });
      html += "<tr><td colspan='2'><b>Revenue & Orders Trend</b></td></tr>";
      html += "<tr><th>Date</th><th>Revenue</th><th>Orders</th></tr>";
      chartData.forEach(d => { html += `<tr><td>${escapeHtml(d.label)}</td><td>₹${d.revenue.toLocaleString("en-IN")}</td><td>${d.orders}</td></tr>`; });
    }
    html += "</table></body></html>";
    download(html, `aromahut_${tab}_${exportFilename}.xls`, "application/vnd.ms-excel");
  };

  const exportPDF = () => {
    const printWindow = window.open("", "_blank");
    if (!printWindow) return;
    let content = `<html><head><title>AromaHut Report — ${escapeHtml(periodLabel)}</title>
      <style>body{font-family:sans-serif;padding:20px}table{width:100%;border-collapse:collapse;margin-top:16px}th,td{border:1px solid #ddd;padding:8px;text-align:left}th{background:#f5f0eb}h1{color:#8B5E3C}h2{color:#666;font-size:14px}</style>
    </head><body>`;
    content += `<h1>AromaHut Perfumes — ${escapeHtml(tab.charAt(0).toUpperCase() + tab.slice(1))} Report</h1>`;
    content += `<h2>Period: ${escapeHtml(periodLabel)} | ${escapeHtml(dateRangeLabel)}</h2>`;
    content += `<h2>Generated: ${escapeHtml(new Date().toLocaleString("en-IN"))}</h2>`;

    if (tab === "overview") {
      content += `<table><tr><th>Revenue</th><th>Orders</th><th>Avg Order</th><th>Customers</th></tr>`;
      content += `<tr><td>₹${stats.revenue.toLocaleString("en-IN")}</td><td>${stats.orders}</td><td>₹${stats.avgOrder.toLocaleString("en-IN")}</td><td>${stats.customers}</td></tr></table>`;
      if (Object.keys(paymentSummary).length > 0) {
        content += `<h2>Payment Collection Summary</h2><table><tr><th>Method</th><th>Amount</th></tr>`;
        Object.entries(paymentSummary).forEach(([k, v]) => { content += `<tr><td>${escapeHtml(k)}</td><td>₹${v.toLocaleString("en-IN")}</td></tr>`; });
        content += "</table>";
      }
      content += `<h2>Revenue & Orders Trend</h2><table><tr><th>Date</th><th>Revenue</th><th>Orders</th></tr>`;
      chartData.forEach(d => { content += `<tr><td>${escapeHtml(d.label)}</td><td>₹${d.revenue.toLocaleString("en-IN")}</td><td>${d.orders}</td></tr>`; });
      content += "</table>";
    } else if (tab === "payments") {
      content += `<table><tr><th>#</th><th>Invoice</th><th>Customer</th><th>Date</th><th>Method</th><th>Amount</th></tr>`;
      paymentTxns.forEach((t, i) => {
        const method = t.method === "UPI" && t.upiAccount ? `UPI (${t.upiAccount.replace("upi_", "UPI ")})` : t.method;
        content += `<tr><td>${i+1}</td><td>${escapeHtml(t.invoice)}</td><td>${escapeHtml(t.customer)}</td><td>${escapeHtml(new Date(t.date).toLocaleDateString("en-IN"))}</td><td>${escapeHtml(method)}</td><td>₹${t.amount.toLocaleString("en-IN")}</td></tr>`;
      });
      content += "</table>";
    } else if (tab === "products") {
      content += `<table><tr><th>#</th><th>Product</th><th>Revenue</th><th>Units</th><th>Orders</th></tr>`;
      topProducts.forEach((p, i) => { content += `<tr><td>${i+1}</td><td>${escapeHtml(p.name)}</td><td>₹${p.revenue.toLocaleString("en-IN")}</td><td>${p.qty}</td><td>${p.orders}</td></tr>`; });
      content += "</table>";
    } else {
      content += `<table><tr><th>#</th><th>Customer</th><th>Phone</th><th>Total Spent</th><th>Orders</th><th>Avg Order</th></tr>`;
      topCustomers.forEach((c, i) => { content += `<tr><td>${i+1}</td><td>${escapeHtml(c.name)}</td><td>${escapeHtml(c.phone)}</td><td>₹${c.total.toLocaleString("en-IN")}</td><td>${c.count}</td><td>₹${c.avg.toLocaleString("en-IN")}</td></tr>`; });
      content += "</table>";
    }
    content += "</body></html>";
    printWindow.document.write(content);
    printWindow.document.close();
    printWindow.print();
  };

  const download = (content: string, filename: string, type: string) => {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  // ── Render ────────────────────────────────────────────────────────────────

  const isMonthlyOrYearly = period === "monthly" || period === "yearly";

  // 4th stat card label & value: show selected period's context
  const fourthCardLabel = customRange
    ? "Selected Range"
    : period === "monthly"
    ? `${MONTH_NAMES_SHORT[selMonth - 1]} ${selYear} Revenue`
    : period === "yearly"
    ? `${selYear} Revenue`
    : "Current Month";
  const fourthCardValue = (customRange || period === "monthly" || period === "yearly")
    ? formatINR(stats.revenue)
    : formatINR(stats.currentMonthRevenue);
  const fourthCardSub = (customRange || period === "monthly" || period === "yearly")
    ? `${stats.orders} order${stats.orders !== 1 ? "s" : ""}`
    : "Current month";

  const openRangePopover = (open: boolean) => {
    if (open) {
      if (customRange) {
        setDraftFrom(customRange.from);
        setDraftTo(customRange.to);
      } else {
        const monthStartYMD = `${selYear}-${String(selMonth).padStart(2, "0")}-01`;
        setDraftFrom(period === "monthly" ? monthStartYMD : todayYMD);
        setDraftTo(todayYMD);
      }
    }
    setRangeOpen(open);
  };

  const applyDraftRange = (fromStr = draftFrom, toStr = draftTo || draftFrom) => {
    if (!fromStr) return;
    setCustomRange(normalizeCustomRange({ from: fromStr, to: toStr || fromStr }));
    setRangeOpen(false);
  };

  const calendarSelected: DateRange | undefined = draftFrom
    ? { from: fromYMD(draftFrom), to: draftTo ? fromYMD(draftTo) : undefined }
    : undefined;

  return (
    <>
      <AppHeader title="Reports" />
      <main className="flex-1 space-y-6 p-4 sm:p-6">

        {/* ── Header row ── */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 className="font-display text-2xl font-bold tracking-tight">Reports</h2>
            <p className="text-sm text-muted-foreground">Analyze your business performance.</p>
          </div>

          <div className="flex flex-col gap-2">
            {/* Period buttons */}
            <div className="flex flex-wrap gap-2">
              {(["daily", "weekly", "monthly", "yearly"] as Period[]).map(p => (
                <Button
                  key={p}
                  variant={period === p && !customRange ? "default" : "outline"}
                  size="sm"
                  className="rounded-xl capitalize"
                  style={period === p && !customRange ? { background: "var(--gradient-primary)" } : {}}
                  onClick={() => { setPeriod(p); setCustomRange(null); }}
                >
                  {p}
                </Button>
              ))}

              {/* Custom Range — Popover with Calendar range picker + From/To inputs */}
              <Popover open={rangeOpen} onOpenChange={openRangePopover}>
                <PopoverTrigger asChild>
                  <Button
                    variant={customRange ? "default" : "outline"}
                    size="sm"
                    className="rounded-xl gap-1.5"
                    style={customRange ? { background: "var(--gradient-primary)" } : {}}
                  >
                    <CalendarDays className="h-3.5 w-3.5" />
                    {customRange ? formatCustomRangeLabel(customRange) : "Custom Range"}
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="end" className="w-auto rounded-2xl p-4 shadow-xl">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-display text-sm font-semibold">Custom Date Range</p>
                      <div className="flex flex-wrap gap-1">
                        <button
                          type="button"
                          onClick={() => applyDraftRange(todayYMD, todayYMD)}
                          className="rounded-lg border px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
                        >
                          Today
                        </button>
                        <button
                          type="button"
                          onClick={() => applyDraftRange(toISTDateString(Date.now() - 6 * 86400000), todayYMD)}
                          className="rounded-lg border px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
                        >
                          7D
                        </button>
                        <button
                          type="button"
                          onClick={() => applyDraftRange(`${nowIST.year}-${String(nowIST.month).padStart(2, "0")}-01`, todayYMD)}
                          className="rounded-lg border px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
                        >
                          MTD
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <Label className="text-[11px] text-muted-foreground">From</Label>
                        <Input
                          type="date"
                          max={todayYMD}
                          value={draftFrom}
                          onChange={(e) => {
                            const val = e.target.value;
                            setDraftFrom(val);
                            if (val && draftTo && val > draftTo) setDraftTo(val);
                          }}
                          className="h-8 rounded-lg text-xs"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-[11px] text-muted-foreground">To</Label>
                        <Input
                          type="date"
                          min={draftFrom || undefined}
                          max={todayYMD}
                          value={draftTo}
                          onChange={(e) => setDraftTo(e.target.value)}
                          className="h-8 rounded-lg text-xs"
                        />
                      </div>
                    </div>

                    <Calendar
                      mode="range"
                      selected={calendarSelected}
                      onSelect={(range) => {
                        if (!range?.from) {
                          setDraftFrom("");
                          setDraftTo("");
                          return;
                        }
                        const f = toLocalYMD(range.from);
                        const t = range.to ? toLocalYMD(range.to) : f;
                        setDraftFrom(f);
                        setDraftTo(t);
                      }}
                      defaultMonth={draftFrom ? fromYMD(draftFrom) : undefined}
                      disabled={{ after: fromYMD(todayYMD) }}
                      numberOfMonths={1}
                      className="rounded-xl border p-2"
                    />

                    <div className="flex items-center justify-between pt-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-8 rounded-lg text-xs"
                        onClick={() => { setCustomRange(null); setRangeOpen(false); }}
                      >
                        Reset
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        disabled={!draftFrom}
                        className="h-8 rounded-lg px-4 text-xs"
                        style={{ background: "var(--gradient-primary)" }}
                        onClick={() => applyDraftRange()}
                      >
                        Apply Range
                      </Button>
                    </div>
                  </div>
                </PopoverContent>
              </Popover>

              {customRange && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="rounded-xl px-2 text-muted-foreground hover:text-foreground"
                  onClick={() => setCustomRange(null)}
                  title="Clear custom range"
                >
                  ✕
                </Button>
              )}
            </div>

            {/* Month / Year navigator — shown when period is monthly or yearly */}
            {isMonthlyOrYearly && !customRange && (
              <div className="flex items-center gap-2 justify-end">
                <button
                  type="button"
                  onClick={goToPrev}
                  className="flex h-8 w-8 items-center justify-center rounded-lg border bg-card text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  aria-label="Previous"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>

                <div className="min-w-[140px] text-center">
                  <p className="text-sm font-semibold">
                    {period === "yearly"
                      ? selYear
                      : `${MONTH_NAMES_FULL[selMonth - 1]} ${selYear}`}
                  </p>
                  <p className="text-[11px] text-muted-foreground">{dateRangeLabel}</p>
                </div>

                <button
                  type="button"
                  onClick={goToNext}
                  disabled={isNextDisabled()}
                  className="flex h-8 w-8 items-center justify-center rounded-lg border bg-card text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
                  aria-label="Next"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Period banner */}
        {!loading && (
          <div className="flex items-center gap-2 rounded-xl border border-[var(--color-primary)]/20 bg-[var(--color-primary)]/5 px-4 py-2.5 text-sm">
            <CalendarDays className="h-4 w-4 shrink-0 text-[var(--color-primary)]" />
            <span>
              Showing data for <strong>{periodLabel}</strong>
              {dateRangeLabel && dateRangeLabel !== periodLabel && (
                <span className="text-muted-foreground"> — {dateRangeLabel}</span>
              )}
            </span>
            {stats.orders === 0 && !loading && (
              <span className="ml-auto text-xs text-amber-600 font-medium">No transactions found</span>
            )}
          </div>
        )}

        {/* Tabs + exports */}
        <div className="flex items-center gap-2 border-b pb-2">
          {([
            { key: "overview",   icon: TrendingUp, label: "Overview" },
            { key: "products",   icon: Package,    label: "Products" },
            { key: "customers",  icon: Users,      label: "Customers" },
            { key: "payments",   icon: CreditCard, label: "Payments" },
          ] as { key: Tab; icon: any; label: string }[]).map(({ key, icon: Icon, label }) => (
            <Button
              key={key}
              variant={tab === key ? "default" : "ghost"}
              size="sm"
              className="rounded-xl"
              style={tab === key ? { background: "var(--gradient-primary)" } : {}}
              onClick={() => setTab(key)}
            >
              <Icon className="mr-1.5 h-3.5 w-3.5" /> {label}
            </Button>
          ))}
          <div className="ml-auto flex gap-1.5">
            <Button variant="outline" size="sm" className="rounded-xl" onClick={exportCSV}>
              <Download className="mr-1 h-3.5 w-3.5" /> CSV
            </Button>
            <Button variant="outline" size="sm" className="rounded-xl" onClick={exportExcel}>
              <FileSpreadsheet className="mr-1 h-3.5 w-3.5" /> Excel
            </Button>
            <Button variant="outline" size="sm" className="rounded-xl" onClick={exportPDF}>
              <FileText className="mr-1 h-3.5 w-3.5" /> PDF
            </Button>
          </div>
        </div>

        {/* Loading skeletons */}
        {loading ? (
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {[...Array(4)].map((_, i) => (
                <div key={i} className="h-28 animate-pulse rounded-2xl bg-muted" />
              ))}
            </div>
            <div className="h-72 animate-pulse rounded-2xl bg-muted" />
          </div>
        ) : (
          <>
            {/* ── OVERVIEW TAB ── */}
            {tab === "overview" && (
              <>
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                  <StatBox
                    label="Revenue"
                    value={formatINR(stats.revenue)}
                    sub={`Today: ${formatINR(stats.todayRevenue)}`}
                  />
                  <StatBox
                    label="Orders"
                    value={String(stats.orders)}
                    sub={`Avg: ${formatINR(stats.avgOrder)}`}
                  />
                  <StatBox
                    label="Customers"
                    value={String(stats.customers)}
                    sub={`Repeat: ${stats.repeatCustomers}`}
                  />
                  <StatBox
                    label={fourthCardLabel}
                    value={fourthCardValue}
                    sub={fourthCardSub}
                  />
                </div>

                {/* Revenue trend chart */}
                <section className="overflow-hidden rounded-2xl border bg-card" style={{ boxShadow: "var(--shadow-elegant)" }}>
                  <div className="border-b p-5 flex items-center justify-between">
                    <div>
                      <h3 className="font-display text-base font-semibold">Revenue & Orders Trend</h3>
                      <p className="text-xs text-muted-foreground mt-0.5">{periodLabel} — {dateRangeLabel}</p>
                    </div>
                    <span className="text-xs font-semibold tabular-nums" style={{ color: "var(--color-primary)" }}>
                      {formatINR(stats.revenue)} total
                    </span>
                  </div>
                  <div className="h-80 p-2">
                    {chartData.every(d => d.revenue === 0) ? (
                      <div className="flex h-full items-center justify-center text-muted-foreground">
                        <p className="text-sm">No revenue data for this period</p>
                      </div>
                    ) : (
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={chartData} margin={{ top: 16, right: 16, bottom: 8, left: 8 }}>
                          <defs>
                            <linearGradient id="revGrad" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor="var(--primary)" stopOpacity={0.3} />
                              <stop offset="100%" stopColor="var(--primary)" stopOpacity={0} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                          <XAxis
                            dataKey="label"
                            tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                            axisLine={false}
                            tickLine={false}
                            interval={!customRange && period === "monthly" ? 4 : (!customRange && period === "yearly") || chartData.length <= 14 ? 0 : "preserveStartEnd"}
                            tickFormatter={label => !customRange && period === "monthly" ? label.split(" ")[0] : label}
                          />
                          <YAxis
                            tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                            axisLine={false}
                            tickLine={false}
                            tickFormatter={v => v >= 1000 ? `₹${Math.round(v / 1000)}k` : `₹${v}`}
                          />
                          <Tooltip
                            contentStyle={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 12, fontSize: 12 }}
                            formatter={(v: number, name: string) => [
                              name === "revenue" ? formatINR(v) : v,
                              name === "revenue" ? "Revenue" : "Orders",
                            ]}
                            labelFormatter={label => {
                              if (!customRange && period === "monthly") {
                                // label is "01 Oct" — show full "01 October 2026"
                                const day = label.split(" ")[0];
                                return `${day} ${MONTH_NAMES_FULL[selMonth - 1]} ${selYear}`;
                              }
                              return label;
                            }}
                          />
                          <Area type="monotone" dataKey="revenue" stroke="var(--primary)" strokeWidth={2.5} fill="url(#revGrad)" />
                        </AreaChart>
                      </ResponsiveContainer>
                    )}
                  </div>
                </section>

                {/* Orders trend chart */}
                <section className="overflow-hidden rounded-2xl border bg-card" style={{ boxShadow: "var(--shadow-elegant)" }}>
                  <div className="border-b p-5">
                    <h3 className="font-display text-base font-semibold">Orders Trend</h3>
                  </div>
                  <div className="h-64 p-2">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={chartData} margin={{ top: 16, right: 16, bottom: 8, left: 8 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                        <XAxis
                          dataKey="label"
                          tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                          axisLine={false}
                          tickLine={false}
                          interval={!customRange && period === "monthly" ? 4 : (!customRange && period === "yearly") || chartData.length <= 14 ? 0 : "preserveStartEnd"}
                          tickFormatter={label => !customRange && period === "monthly" ? label.split(" ")[0] : label}
                        />
                        <YAxis tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} axisLine={false} tickLine={false} />
                        <Tooltip
                          contentStyle={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 12 }}
                          labelFormatter={label => {
                            if (!customRange && period === "monthly") {
                              const day = label.split(" ")[0];
                              return `${day} ${MONTH_NAMES_FULL[selMonth - 1]} ${selYear}`;
                            }
                            return label;
                          }}
                        />
                        <Bar dataKey="orders" fill="var(--primary)" radius={[8, 8, 0, 0]} name="Orders" />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </section>

                <PaymentCollectionSummary summary={paymentSummary} periodLabel={periodLabel} />
              </>
            )}

            {/* ── PRODUCTS TAB ── */}
            {tab === "products" && (
              <>
                <div className="grid gap-4 sm:grid-cols-3">
                  <StatBox label="Total Units Sold" value={String(topProducts.reduce((s, p) => s + p.qty, 0))} sub={`${topProducts.length} unique products`} />
                  <StatBox label="Product Revenue"  value={formatINR(topProducts.reduce((s, p) => s + p.revenue, 0))} sub={periodLabel} />
                  <StatBox label="Best Seller"      value={topProducts[0]?.name ?? "—"} sub={topProducts[0] ? `${formatINR(topProducts[0].revenue)} · ${topProducts[0].qty} units` : ""} />
                </div>

                <section className="overflow-hidden rounded-2xl border bg-card" style={{ boxShadow: "var(--shadow-elegant)" }}>
                  <div className="border-b p-5">
                    <h3 className="font-display text-base font-semibold">Product Revenue</h3>
                    <p className="text-xs text-muted-foreground mt-0.5">{periodLabel}</p>
                  </div>
                  <div className="h-72 p-2">
                    {topProducts.length === 0 ? (
                      <div className="flex h-full items-center justify-center text-muted-foreground">
                        <p className="text-sm">No product data for this period</p>
                      </div>
                    ) : (
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={topProducts.slice(0, 10)} layout="vertical" margin={{ top: 12, right: 16, bottom: 8, left: 8 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" horizontal={false} />
                          <XAxis type="number" tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} axisLine={false} tickLine={false}
                            tickFormatter={v => v >= 1000 ? `₹${Math.round(v / 1000)}k` : `₹${v}`} />
                          <YAxis type="category" dataKey="name" tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} axisLine={false} tickLine={false} width={140} />
                          <Tooltip contentStyle={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 12 }} formatter={(v: number) => [formatINR(v), "Revenue"]} />
                          <Bar dataKey="revenue" fill="var(--primary)" radius={[0, 8, 8, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    )}
                  </div>
                </section>

                <section className="overflow-hidden rounded-2xl border bg-card" style={{ boxShadow: "var(--shadow-elegant)" }}>
                  <div className="border-b p-5">
                    <h3 className="font-display text-base font-semibold">All Products — {periodLabel}</h3>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-muted/50 text-xs uppercase tracking-wider text-muted-foreground">
                        <tr>
                          <th className="px-5 py-3 text-left font-medium">#</th>
                          <th className="px-5 py-3 text-left font-medium">Product</th>
                          <th className="px-5 py-3 text-right font-medium">Revenue</th>
                          <th className="px-5 py-3 text-center font-medium">Units</th>
                          <th className="px-5 py-3 text-center font-medium">Orders</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {topProducts.map((p, i) => (
                          <tr key={i} className="hover:bg-muted/30">
                            <td className="px-5 py-3">{i + 1}</td>
                            <td className="px-5 py-3 font-medium">{p.name}</td>
                            <td className="px-5 py-3 text-right font-semibold tabular-nums">{formatINR(p.revenue)}</td>
                            <td className="px-5 py-3 text-center">{p.qty}</td>
                            <td className="px-5 py-3 text-center">{p.orders}</td>
                          </tr>
                        ))}
                        {topProducts.length === 0 && (
                          <tr><td colSpan={5} className="px-5 py-10 text-center text-muted-foreground">No product data for this period.</td></tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </section>
              </>
            )}

            {/* ── CUSTOMERS TAB ── */}
            {tab === "customers" && (
              <>
                <div className="grid gap-4 sm:grid-cols-3">
                  <StatBox label="Unique Customers" value={String(stats.customers)} sub={periodLabel} />
                  <StatBox label="Repeat Customers" value={String(stats.repeatCustomers)}
                    sub={stats.customers > 0 ? `${Math.round((stats.repeatCustomers / stats.customers) * 100)}% repeat rate` : "—"} />
                  <StatBox label="Top Spender" value={topCustomers[0]?.name ?? "—"}
                    sub={topCustomers[0] ? `${formatINR(topCustomers[0].total)} · ${topCustomers[0].count} orders` : ""} />
                </div>

                <section className="overflow-hidden rounded-2xl border bg-card" style={{ boxShadow: "var(--shadow-elegant)" }}>
                  <div className="border-b p-5">
                    <h3 className="font-display text-base font-semibold">All Customers — {periodLabel}</h3>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-muted/50 text-xs uppercase tracking-wider text-muted-foreground">
                        <tr>
                          <th className="px-5 py-3 text-left font-medium">#</th>
                          <th className="px-5 py-3 text-left font-medium">Customer</th>
                          <th className="px-5 py-3 text-left font-medium">Phone</th>
                          <th className="px-5 py-3 text-right font-medium">Total Spent</th>
                          <th className="px-5 py-3 text-center font-medium">Orders</th>
                          <th className="px-5 py-3 text-right font-medium">Avg Order</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {topCustomers.map((c, i) => (
                          <tr key={i} className="hover:bg-muted/30">
                            <td className="px-5 py-3">{i + 1}</td>
                            <td className="px-5 py-3 font-medium">{c.name}</td>
                            <td className="px-5 py-3 text-muted-foreground tabular-nums">{c.phone}</td>
                            <td className="px-5 py-3 text-right font-semibold tabular-nums">{formatINR(c.total)}</td>
                            <td className="px-5 py-3 text-center">{c.count}</td>
                            <td className="px-5 py-3 text-right tabular-nums">{formatINR(c.avg)}</td>
                          </tr>
                        ))}
                        {topCustomers.length === 0 && (
                          <tr><td colSpan={6} className="px-5 py-10 text-center text-muted-foreground">No customer data for this period.</td></tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </section>
              </>
            )}

            {/* ── PAYMENTS TAB ── */}
            {tab === "payments" && (
              <>
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                  {(() => {
                    const total      = Object.values(paymentSummary).reduce((s, v) => s + v, 0);
                    const txnCount   = paymentTxns.length;
                    const methodCount = Object.keys(paymentSummary).length;
                    const topMethod  = Object.entries(paymentSummary).sort((a, b) => b[1] - a[1])[0];
                    return (
                      <>
                        <StatBox label="Total Collected"  value={formatINR(total)} sub={periodLabel} />
                        <StatBox label="Transactions"     value={String(txnCount)} sub={txnCount > 0 ? `Avg: ${formatINR(Math.round(total / txnCount))}` : "—"} />
                        <StatBox label="Payment Methods"  value={String(methodCount)} sub="active methods" />
                        <StatBox label="Top Method"       value={topMethod?.[0] ?? "—"} sub={topMethod ? formatINR(topMethod[1]) : "—"} />
                      </>
                    );
                  })()}
                </div>

                <PaymentCollectionSummary summary={paymentSummary} periodLabel={periodLabel} />

                <section className="overflow-hidden rounded-2xl border bg-card" style={{ boxShadow: "var(--shadow-elegant)" }}>
                  <div className="border-b p-5">
                    <h3 className="font-display text-base font-semibold">All Payments — {periodLabel}</h3>
                    <p className="mt-0.5 text-xs text-muted-foreground">{paymentTxns.length} transactions</p>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-muted/50 text-xs uppercase tracking-wider text-muted-foreground">
                        <tr>
                          <th className="px-5 py-3 text-left font-medium">#</th>
                          <th className="px-5 py-3 text-left font-medium">Invoice</th>
                          <th className="px-5 py-3 text-left font-medium">Customer</th>
                          <th className="px-5 py-3 text-left font-medium">Date</th>
                          <th className="px-5 py-3 text-left font-medium">Method</th>
                          <th className="px-5 py-3 text-right font-medium">Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {paymentTxns.map((t, i) => {
                          const displayMethod = t.method === "UPI" && t.upiAccount
                            ? `UPI (${t.upiAccount === "upi_1" ? "UPI 1" : t.upiAccount === "upi_2" ? "UPI 2" : "UPI 3"})`
                            : t.method;
                          const color = METHOD_COLORS[displayMethod] ?? METHOD_COLORS[t.method] ?? "#9ca3af";
                          return (
                            <tr key={i} className="hover:bg-muted/30">
                              <td className="px-5 py-3 text-muted-foreground">{i + 1}</td>
                              <td className="px-5 py-3 font-mono text-xs font-medium text-primary">{t.invoice}</td>
                              <td className="px-5 py-3 font-medium">{t.customer}</td>
                              <td className="px-5 py-3 text-muted-foreground tabular-nums">
                                {new Date(t.date).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}
                              </td>
                              <td className="px-5 py-3">
                                <span
                                  className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                                  style={{ background: color + "22", color }}
                                >
                                  <span className="h-1.5 w-1.5 rounded-full" style={{ background: color }} />
                                  {displayMethod}
                                </span>
                              </td>
                              <td className="px-5 py-3 text-right font-semibold tabular-nums">{formatINR(t.amount)}</td>
                            </tr>
                          );
                        })}
                        {paymentTxns.length === 0 && (
                          <tr><td colSpan={6} className="px-5 py-10 text-center text-muted-foreground">No payment records for this period.</td></tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </section>
              </>
            )}
          </>
        )}
      </main>
    </>
  );
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function StatBox({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-2xl border bg-card p-5" style={{ boxShadow: "var(--shadow-elegant)" }}>
      <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="font-display mt-2 text-2xl font-bold">{value}</p>
      {sub && <p className="mt-1 text-xs text-muted-foreground">{sub}</p>}
    </div>
  );
}

const PAYMENT_METHOD_ORDER = ["Cash", "UPI 1", "UPI 2", "UPI 3", "Card", "Bank Transfer", "Other"];

const METHOD_COLORS: Record<string, string> = {
  "Cash":          "#22c55e",
  "UPI 1":         "#8B5E3C",
  "UPI 2":         "#a87d5a",
  "UPI 3":         "#c9a07d",
  "Card":          "#3b82f6",
  "Bank Transfer": "#6366f1",
  "Other":         "#9ca3af",
};

function PaymentCollectionSummary({
  summary,
  periodLabel,
}: {
  summary: Record<string, number>;
  periodLabel: string;
}) {
  const total   = Object.values(summary).reduce((s, v) => s + v, 0);
  const ordered = [
    ...PAYMENT_METHOD_ORDER.filter(m => summary[m] !== undefined),
    ...Object.keys(summary).filter(m => !PAYMENT_METHOD_ORDER.includes(m)),
  ];
  const chartData = ordered.map(m => ({ name: m, amount: summary[m] ?? 0 }));

  return (
    <section className="overflow-hidden rounded-2xl border bg-card" style={{ boxShadow: "var(--shadow-elegant)" }}>
      <div className="border-b p-5 flex items-center justify-between">
        <div>
          <h3 className="font-display text-base font-semibold">Payment Collection Summary</h3>
          <p className="mt-0.5 text-xs text-muted-foreground capitalize">
            {periodLabel} · Total: {formatINR(total)}
          </p>
        </div>
      </div>

      {ordered.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
          <p className="text-sm">No payment data for this period.</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 p-5 sm:grid-cols-3 lg:grid-cols-4">
            {ordered.map(method => {
              const amt   = summary[method] ?? 0;
              const pct   = total > 0 ? Math.round((amt / total) * 100) : 0;
              const color = METHOD_COLORS[method] ?? "#8B5E3C";
              return (
                <div key={method} className="relative overflow-hidden rounded-xl border bg-card p-4" style={{ boxShadow: "var(--shadow-elegant)" }}>
                  <div className="absolute left-0 top-0 h-full w-1 rounded-l-xl" style={{ background: color }} />
                  <p className="pl-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{method}</p>
                  <p className="pl-2 mt-2 font-display text-xl font-bold tabular-nums">{formatINR(amt)}</p>
                  <p className="pl-2 mt-1 text-[11px] text-muted-foreground">{pct}% of total</p>
                </div>
              );
            })}
          </div>

          <div className="border-t px-5 pb-5 pt-4">
            <p className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Distribution</p>
            <div className="space-y-2.5">
              {chartData.map(({ name, amount }) => {
                const pct   = total > 0 ? (amount / total) * 100 : 0;
                const color = METHOD_COLORS[name] ?? "#8B5E3C";
                return (
                  <div key={name} className="flex items-center gap-3">
                    <span className="w-28 shrink-0 text-right text-[11px] font-medium text-muted-foreground">{name}</span>
                    <div className="flex-1 overflow-hidden rounded-full bg-muted/50" style={{ height: 10 }}>
                      <div
                        className="h-full rounded-full transition-all duration-700"
                        style={{ width: `${pct}%`, background: color }}
                      />
                    </div>
                    <span className="w-20 shrink-0 text-right text-[11px] font-semibold tabular-nums">{formatINR(amount)}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
