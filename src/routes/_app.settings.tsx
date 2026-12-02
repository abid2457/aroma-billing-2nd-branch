import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import {
  Store,
  User,
  Lock,
  Palette,
  Receipt,
  Upload,
  Eye,
  RotateCcw,
  Printer,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { AppHeader } from "@/components/app-header";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import { STORE } from "@/lib/store";
import {
  fetchReceiptSettings,
  getDefaultReceiptSettings,
  saveReceiptSettings,
  uploadCompanyLogo,
  type ReceiptSettings,
} from "@/lib/receipt-settings";
import {
  getThermalReceiptPreviewHtml,
  openThermalPrintWindow,
} from "@/lib/services/InvoiceService";
import barakahLogo from "@/assets/barakah-logo.png";
import defaultLogoUrl from "@/assets/logo.png";

export const Route = createFileRoute("/_app/settings")({
  head: () => ({ meta: [{ title: "Settings — AromaHut Perfumes" }] }),
  component: SettingsPage,
});

function SettingsPage() {
  const { user } = useAuth();
  const [newPwd, setNewPwd] = useState("");
  const [confirmPwd, setConfirmPwd] = useState("");
  const [changingPwd, setChangingPwd] = useState(false);

  // Receipt & Invoice Settings state
  const [receiptForm, setReceiptForm] = useState<ReceiptSettings>(() =>
    getDefaultReceiptSettings(),
  );
  const [loadingReceipt, setLoadingReceipt] = useState(true);
  const [savingReceipt, setSavingReceipt] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewHtml, setPreviewHtml] = useState("");
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const data = await fetchReceiptSettings(true);
        if (active) setReceiptForm(data);
      } finally {
        if (active) setLoadingReceipt(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setUploadingLogo(true);
    try {
      const url = await uploadCompanyLogo(file);
      setReceiptForm((prev) => ({ ...prev, logo_url: url }));
      toast.success("Logo uploaded. Click Save Settings to apply it.");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to upload logo.");
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleSaveReceiptSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!receiptForm.shop_name.trim()) {
      toast.error("Company / Shop Name is required.");
      return;
    }

    setSavingReceipt(true);
    try {
      const saved = await saveReceiptSettings(receiptForm);
      setReceiptForm(saved);
      toast.success("Receipt & invoice settings saved!");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to save receipt settings.");
    } finally {
      setSavingReceipt(false);
    }
  };

  const handleOpenPreview = async () => {
    setPreviewOpen(true);
    setPreviewLoading(true);
    try {
      const html = await getThermalReceiptPreviewHtml(receiptForm);
      setPreviewHtml(html);
    } catch {
      toast.error("Unable to generate receipt preview.");
      setPreviewOpen(false);
    } finally {
      setPreviewLoading(false);
    }
  };

  const handlePrintPreview = async () => {
    if (!previewHtml) return;
    await openThermalPrintWindow(previewHtml);
  };

  const changePassword = async () => {
    if (newPwd.length < 8) { toast.error("Password must be at least 8 characters."); return; }
    if (newPwd !== confirmPwd) { toast.error("Passwords do not match."); return; }
    setChangingPwd(true);
    const { error } = await supabase.auth.updateUser({ password: newPwd });
    setChangingPwd(false);
    if (error) { toast.error(error.message); return; }
    toast.success("Password updated successfully!");
    setNewPwd(""); setConfirmPwd("");
  };

  return (
    <>
      <AppHeader title="Settings" />
      <main className="flex-1 p-4 sm:p-6">
        <div className="mx-auto max-w-3xl space-y-6">
          {/* Business Info */}
          <Section icon={Store} title="Business Details" desc="Your shop information">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Business Name" value={receiptForm.shop_name || STORE.name} readOnly />
              <Field label="Branch" value={STORE.branchName} readOnly />
              <Field label="Business Type" value="Fragrance & Attar" readOnly />
              <Field label="Currency" value="INR (₹)" readOnly />
              <Field label="Timezone" value="Asia/Kolkata (IST)" readOnly />
              <Field label="Store Phone" value={receiptForm.contact_number || STORE.phone || "Not configured"} readOnly />
            </div>
          </Section>

          {/* Receipt & Invoice Settings */}
          <Section
            icon={Receipt}
            title="Receipt & Invoice Settings"
            desc="Customize company details printed on thermal receipts, PDFs, and public invoices"
          >
            <form onSubmit={handleSaveReceiptSettings} className="space-y-4">
              {/* Company Logo */}
              <div className="space-y-2">
                <Label className="text-xs text-muted-foreground">Company Logo</Label>
                <div className="flex flex-wrap items-center gap-4 rounded-xl border bg-muted/20 p-3">
                  <img
                    src={receiptForm.logo_url || defaultLogoUrl}
                    alt="Company Logo Preview"
                    className="h-16 w-16 rounded-xl border bg-white object-contain p-1"
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).src = defaultLogoUrl;
                    }}
                  />
                  <div className="flex flex-1 flex-wrap items-center gap-2">
                    <input
                      ref={logoInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleLogoUpload}
                      className="hidden"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={uploadingLogo || loadingReceipt}
                      onClick={() => logoInputRef.current?.click()}
                      className="rounded-xl"
                    >
                      <Upload className="mr-1.5 h-3.5 w-3.5" />
                      {uploadingLogo ? "Uploading..." : "Upload Logo"}
                    </Button>
                    {receiptForm.logo_url && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={savingReceipt}
                        onClick={() =>
                          setReceiptForm((prev) => ({ ...prev, logo_url: "" }))
                        }
                        className="rounded-xl text-muted-foreground hover:text-destructive"
                      >
                        <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                        Use Default Logo
                      </Button>
                    )}
                    <p className="w-full text-[11px] text-muted-foreground">
                      PNG, JPG, or WEBP up to 2 MB. Leave default if not customized.
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="rs-shop-name" className="text-xs text-muted-foreground">
                    Company / Shop Name *
                  </Label>
                  <Input
                    id="rs-shop-name"
                    value={receiptForm.shop_name}
                    onChange={(e) =>
                      setReceiptForm((prev) => ({ ...prev, shop_name: e.target.value }))
                    }
                    placeholder="e.g., AromaHut Perfumes"
                    disabled={loadingReceipt}
                    required
                    className="rounded-xl"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="rs-contact" className="text-xs text-muted-foreground">
                    Contact Number
                  </Label>
                  <Input
                    id="rs-contact"
                    value={receiptForm.contact_number}
                    onChange={(e) =>
                      setReceiptForm((prev) => ({
                        ...prev,
                        contact_number: e.target.value,
                      }))
                    }
                    placeholder="e.g., +91 98765 43210"
                    disabled={loadingReceipt}
                    className="rounded-xl"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="rs-email" className="text-xs text-muted-foreground">
                    Email Address
                  </Label>
                  <Input
                    id="rs-email"
                    type="email"
                    value={receiptForm.email}
                    onChange={(e) =>
                      setReceiptForm((prev) => ({ ...prev, email: e.target.value }))
                    }
                    placeholder="e.g., store@aromahut.in"
                    disabled={loadingReceipt}
                    className="rounded-xl"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="rs-gst" className="text-xs text-muted-foreground">
                    GST Number (Optional)
                  </Label>
                  <Input
                    id="rs-gst"
                    value={receiptForm.gst_number}
                    onChange={(e) =>
                      setReceiptForm((prev) => ({ ...prev, gst_number: e.target.value }))
                    }
                    placeholder="e.g., 37ABCDE1234F1Z5"
                    disabled={loadingReceipt}
                    className="rounded-xl"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="rs-address" className="text-xs text-muted-foreground">
                  Shop Address
                </Label>
                <textarea
                  id="rs-address"
                  rows={3}
                  value={receiptForm.address}
                  onChange={(e) =>
                    setReceiptForm((prev) => ({ ...prev, address: e.target.value }))
                  }
                  placeholder={"Enter shop address lines\nEach new line prints on a separate line on receipts"}
                  disabled={loadingReceipt}
                  className="flex w-full rounded-xl border border-input bg-transparent px-3 py-2 text-sm shadow-xs placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="rs-footer" className="text-xs text-muted-foreground">
                  Receipt Footer Message
                </Label>
                <Input
                  id="rs-footer"
                  value={receiptForm.footer_message}
                  onChange={(e) =>
                    setReceiptForm((prev) => ({
                      ...prev,
                      footer_message: e.target.value,
                    }))
                  }
                  placeholder="e.g., Thank You! Visit Again"
                  disabled={loadingReceipt}
                  className="rounded-xl"
                />
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Button
                  type="submit"
                  disabled={savingReceipt || loadingReceipt || uploadingLogo}
                  className="rounded-xl"
                  style={{ background: "var(--gradient-primary)" }}
                >
                  {savingReceipt ? "Saving..." : "Save Receipt Settings"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={loadingReceipt}
                  onClick={handleOpenPreview}
                  className="rounded-xl"
                >
                  <Eye className="mr-1.5 h-4 w-4" />
                  Preview Receipt
                </Button>
              </div>
            </form>
          </Section>

          {/* Account */}
          <Section icon={User} title="Account" desc="Your profile details">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Email" value={user?.email ?? "—"} readOnly />
              <Field label="User ID" value={user?.id ? user.id.substring(0, 16) + "..." : "—"} readOnly />
              <Field label="Member Since" value={user?.created_at ? new Date(user.created_at).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—"} readOnly />
              <Field label="Last Sign-in" value={user?.last_sign_in_at ? new Date(user.last_sign_in_at).toLocaleString("en-IN") : "—"} readOnly />
            </div>
          </Section>

          {/* Password */}
          <Section icon={Lock} title="Change Password" desc="Update your account password">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>New Password</Label>
                <Input type="password" value={newPwd} onChange={(e) => setNewPwd(e.target.value)} placeholder="Min 6 characters" className="rounded-xl" />
              </div>
              <div className="space-y-1.5">
                <Label>Confirm Password</Label>
                <Input type="password" value={confirmPwd} onChange={(e) => setConfirmPwd(e.target.value)} placeholder="Repeat password" className="rounded-xl" />
              </div>
            </div>
            <Button onClick={changePassword} disabled={changingPwd} className="mt-4 rounded-xl" style={{ background: "var(--gradient-primary)" }}>
              {changingPwd ? "Updating..." : "Update Password"}
            </Button>
          </Section>

          {/* Theme */}
          <Section icon={Palette} title="Appearance" desc="Visual preferences">
            <div className="flex items-center gap-3">
              <Button variant="outline" className="rounded-xl" onClick={() => { document.documentElement.classList.remove("dark"); toast.success("Light mode"); }}>☀️ Light</Button>
              <Button variant="outline" className="rounded-xl" onClick={() => { document.documentElement.classList.add("dark"); toast.success("Dark mode"); }}>🌙 Dark</Button>
            </div>
          </Section>

          <div className="space-y-1 py-4 text-center">
            <p className="text-xs text-muted-foreground">AromaHut Purchase Tracker v1.0.0</p>
            <div className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
              <span>Developed by</span>
              <a href="https://www.barakahtechnologies.com/" target="_blank" rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-medium text-foreground transition-colors hover:text-primary hover:underline">
                <img src={barakahLogo} alt="Barakah Technologies" className="h-4 w-4 rounded object-contain" />
                Barakah Technologies
              </a>
            </div>
          </div>
        </div>
      </main>

      {/* Receipt Preview Modal */}
      {previewOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-label="Receipt Preview"
        >
          <div className="flex max-h-[90vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border bg-card shadow-2xl">
            <div className="flex items-center justify-between border-b px-5 py-3.5">
              <div>
                <h3 className="font-display text-base font-semibold">Receipt Preview</h3>
                <p className="text-xs text-muted-foreground">
                  Sample 80mm thermal receipt using your current form values
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewOpen(false)}
                className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                aria-label="Close preview"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto bg-muted/40 p-4">
              {previewLoading ? (
                <div className="flex h-64 items-center justify-center text-sm text-muted-foreground">
                  Generating preview...
                </div>
              ) : (
                <div className="mx-auto w-[312px] overflow-hidden rounded-xl border bg-white shadow-sm">
                  <iframe
                    title="Thermal Receipt Preview"
                    srcDoc={previewHtml}
                    sandbox=""
                    className="h-[520px] w-full border-0 bg-white"
                  />
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t px-5 py-3">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setPreviewOpen(false)}
                className="rounded-xl"
              >
                Close
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={previewLoading || !previewHtml}
                onClick={handlePrintPreview}
                className="rounded-xl"
                style={{ background: "var(--gradient-primary)" }}
              >
                <Printer className="mr-1.5 h-3.5 w-3.5" />
                Print Test Receipt
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function Section({ icon: Icon, title, desc, children }: { icon: any; title: string; desc: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border bg-card p-5 sm:p-6" style={{ boxShadow: "var(--shadow-elegant)" }}>
      <div className="flex items-center gap-3 mb-4">
        <div className="grid h-10 w-10 place-items-center rounded-xl bg-accent"><Icon className="h-5 w-5 text-accent-foreground" /></div>
        <div>
          <h3 className="font-display text-base font-semibold">{title}</h3>
          <p className="text-xs text-muted-foreground">{desc}</p>
        </div>
      </div>
      {children}
    </section>
  );
}

function Field({ label, value, readOnly }: { label: string; value: string; readOnly?: boolean }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs text-muted-foreground">{label}</Label>
      <Input value={value} readOnly={readOnly} className="rounded-xl bg-muted/30" />
    </div>
  );
}