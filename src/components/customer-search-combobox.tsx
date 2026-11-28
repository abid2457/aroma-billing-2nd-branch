/**
 * CustomerSearchCombobox
 *
 * Reusable searchable dropdown for looking up existing customers by name OR phone.
 * Implements:
 *  - 300 ms debounced Supabase search (name + phone, case-insensitive)
 *  - Keyboard navigation (↑ ↓ Enter Escape)
 *  - Loading / empty / error states
 *  - Accessible combobox ARIA attributes
 *  - Auto-dismiss on outside click
 *  - Clear-selection ×  button
 *  - AbortController-style stale-request guard via request counter
 */

import { useEffect, useRef, useState, useId, useCallback } from "react";
import { CheckCircle2, Loader2, X, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { searchCustomers } from "@/lib/data";
import type { Customer } from "@/lib/types";

// ─── Props ────────────────────────────────────────────────────────────────────

interface CustomerSearchComboboxProps {
  /** Which field is this combobox driving? Controls placeholder & label */
  field: "name" | "phone";
  /** Current text value shown in the input */
  value: string;
  /** Called whenever the user types — parent should update its own state */
  onChange: (val: string) => void;
  /** Called when the user selects a customer from the list */
  onSelect: (customer: Customer) => void;
  /**
   * Called when the user manually edits the field after a customer was selected.
   * Parent should clear selectedCustomer (but NOT wipe the other field).
   */
  onDeselect: () => void;
  /**
   * Called when the user clicks the × clear button.
   * Parent should clear BOTH name + phone text AND selectedCustomer.
   */
  onClearAll: () => void;
  /** The currently selected customer — used to show the ✓ badge */
  selectedCustomer: Customer | null;
  /** Disabled while Quick Bill mode is active */
  disabled?: boolean;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

const DEBOUNCE_MS = 300;
const MIN_CHARS = 2; // start searching from 2 chars

// ─── Component ────────────────────────────────────────────────────────────────

export function CustomerSearchCombobox({
  field,
  value,
  onChange,
  onSelect,
  onDeselect,
  onClearAll,
  selectedCustomer,
  disabled = false,
}: CustomerSearchComboboxProps) {
  const id = useId();
  const listboxId = `${id}-listbox`;
  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // request counter to discard stale responses
  const requestCounterRef = useRef(0);

  const [results, setResults] = useState<Customer[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [highlighted, setHighlighted] = useState(-1);

  const isSelected = !!selectedCustomer;
  const label = field === "name" ? "Customer Name" : "Phone Number";
  const placeholder =
    field === "name" ? "Type name to search…" : "10-digit mobile / search…";
  const inputId = field === "name" ? "cname" : "cphone";

  // ── Close on outside click ──
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
        setHighlighted(-1);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  // ── Debounced search ──
  const handleInput = useCallback(
    (raw: string) => {
      onChange(raw);
      // If a customer was selected and the user edits the field, deselect
      // (but DON'T wipe the other field — that's what onDeselect is for)
      if (selectedCustomer) onDeselect();

      setError(null);
      clearTimeout(timerRef.current);

      const trimmed = raw.trim();
      if (trimmed.length < MIN_CHARS) {
        setResults([]);
        setOpen(false);
        setLoading(false);
        return;
      }

      setLoading(true);
      const myRequest = ++requestCounterRef.current;

      timerRef.current = setTimeout(async () => {
        try {
          const data = await searchCustomers(trimmed);
          // Discard stale responses
          if (myRequest !== requestCounterRef.current) return;
          setResults(data);
          setOpen(true);
          setHighlighted(-1);
        } catch {
          if (myRequest !== requestCounterRef.current) return;
          setError("Search failed. Check your connection.");
          setResults([]);
          setOpen(true);
        } finally {
          if (myRequest === requestCounterRef.current) setLoading(false);
        }
      }, DEBOUNCE_MS);
    },
    [onChange, onDeselect, selectedCustomer]
  );

  // ── Keyboard navigation ──
  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open) return;
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        setHighlighted((h) => Math.min(h + 1, results.length - 1));
        break;
      case "ArrowUp":
        e.preventDefault();
        setHighlighted((h) => Math.max(h - 1, 0));
        break;
      case "Enter":
        e.preventDefault();
        if (highlighted >= 0 && results[highlighted]) {
          handleSelect(results[highlighted]);
        }
        break;
      case "Escape":
        e.preventDefault();
        setOpen(false);
        setHighlighted(-1);
        break;
    }
  };

  const handleSelect = (customer: Customer) => {
    onSelect(customer);
    setOpen(false);
    setResults([]);
    setHighlighted(-1);
    setLoading(false);
    clearTimeout(timerRef.current);
    // Increment counter so any in-flight request is discarded
    requestCounterRef.current++;
  };

  const handleClear = () => {
    // Clear this field's own text first
    onChange("");
    // Notify parent to wipe BOTH name + phone + selectedCustomer
    onClearAll();
    setOpen(false);
    setResults([]);
    setHighlighted(-1);
    setLoading(false);
    clearTimeout(timerRef.current);
    requestCounterRef.current++;
    // Refocus input after clear
    setTimeout(() => inputRef.current?.focus(), 0);
  };

  // ── Cleanup timer on unmount ──
  useEffect(() => {
    return () => clearTimeout(timerRef.current);
  }, []);

  return (
    <div className="space-y-1.5" ref={containerRef}>
      <Label htmlFor={inputId}>{label}</Label>

      {/* ── Input wrapper ── */}
      <div className="relative">
        {/* Search icon (left) */}
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />

        <Input
          ref={inputRef}
          id={inputId}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={open ? listboxId : undefined}
          aria-activedescendant={
            highlighted >= 0 ? `${id}-option-${highlighted}` : undefined
          }
          value={value}
          disabled={disabled}
          placeholder={placeholder}
          autoComplete="off"
          className="h-11 rounded-xl pl-9 pr-16"
          onChange={(e) => handleInput(e.target.value)}
          onKeyDown={handleKeyDown}
          onFocus={() => {
            // Reopen dropdown if there are cached results for current query
            if (results.length > 0 && value.trim().length >= MIN_CHARS) {
              setOpen(true);
            }
          }}
        />

        {/* Right-side indicators */}
        <div className="absolute right-3 top-1/2 flex -translate-y-1/2 items-center gap-1">
          {loading && (
            <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
          )}
          {isSelected && !loading && (
            <CheckCircle2 className="h-4 w-4 text-green-600" />
          )}
          {(isSelected || value.trim().length > 0) && !loading && (
            <button
              type="button"
              aria-label="Clear customer selection"
              onClick={handleClear}
              className="flex h-5 w-5 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* ── Dropdown ── */}
      {open && (
        <div
          id={listboxId}
          role="listbox"
          aria-label={`Customer suggestions for ${label}`}
          className="absolute z-50 mt-1 w-[var(--combobox-width,280px)] overflow-hidden rounded-xl border bg-card shadow-lg"
          style={
            {
              // Stretch to match the input width via CSS variable set in parent
              width: containerRef.current
                ? `${containerRef.current.offsetWidth}px`
                : "280px",
            } as React.CSSProperties
          }
        >
          {error ? (
            <div className="px-4 py-3 text-sm text-destructive">{error}</div>
          ) : results.length === 0 ? (
            <div className="px-4 py-4 text-center">
              <p className="text-sm font-medium text-muted-foreground">
                No existing customer found
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Continue typing or save as a new customer
              </p>
            </div>
          ) : (
            results.map((c, idx) => (
              <button
                key={c.id}
                id={`${id}-option-${idx}`}
                role="option"
                aria-selected={idx === highlighted}
                type="button"
                onClick={() => handleSelect(c)}
                onMouseEnter={() => setHighlighted(idx)}
                className={`flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm transition-colors ${
                  idx === highlighted ? "bg-accent" : "hover:bg-accent/60"
                }`}
              >
                {/* Avatar initial */}
                <div
                  className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-xs font-bold text-primary-foreground"
                  style={{ background: "var(--gradient-primary)" }}
                  aria-hidden="true"
                >
                  {c.customer_name.charAt(0).toUpperCase()}
                </div>

                {/* Customer info */}
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium leading-tight">
                    {c.customer_name}
                  </p>
                  <p className="truncate text-xs text-muted-foreground leading-tight">
                    {c.phone_number || "No phone on record"}
                  </p>
                </div>

                {/* Selected check */}
                {selectedCustomer?.id === c.id && (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-green-600" />
                )}
              </button>
            ))
          )}
        </div>
      )}

      {/* Screen-reader announcement for selected customer */}
      {isSelected && (
        <p className="sr-only" role="status" aria-live="polite">
          Selected customer: {selectedCustomer.customer_name},{" "}
          {selectedCustomer.phone_number}
        </p>
      )}
    </div>
  );
}
