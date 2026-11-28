import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Store, User, Lock, Palette, Database } from "lucide-react";
import { toast } from "sonner";
import { AppHeader } from "@/components/app-header";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import { STORE } from "@/lib/store";
import barakahLogo from "@/assets/barakah-logo.png";

function getSupabaseProjectRef(): string {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  if (!url || url.includes("YOUR-NEW-PROJECT") || url.includes("your-project")) {
    return "Not configured";
  }
  try {
    return new URL(url).hostname.split(".")[0] || "Custom";
  } catch {
    return "Configured";
  }
}

export const Route = createFileRoute("/_app/settings")({
  head: () => ({ meta: [{ title: "Settings — AromaHut Perfumes" }] }),
  component: SettingsPage,
});

function SettingsPage() {
  const { user } = useAuth();
  const [newPwd, setNewPwd] = useState("");
  const [confirmPwd, setConfirmPwd] = useState("");
  const [changingPwd, setChangingPwd] = useState(false);

  const changePassword = async () => {
    if (newPwd.length < 6) { toast.error("Password must be at least 6 characters."); return; }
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
              <Field label="Business Name" value={STORE.name} readOnly />
              <Field label="Branch" value={STORE.branchName} readOnly />
              <Field label="Business Type" value="Fragrance & Attar" readOnly />
              <Field label="Currency" value="INR (₹)" readOnly />
              <Field label="Timezone" value="Asia/Kolkata (IST)" readOnly />
              <Field label="Store Phone" value={STORE.phone || "Not configured"} readOnly />
            </div>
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

          {/* Database */}
          <Section icon={Database} title="Database" desc="Connection status">
            <div className="flex items-center gap-3">
              <span className={`h-3 w-3 rounded-full ${getSupabaseProjectRef() === "Not configured" ? "bg-amber-500" : "bg-green-500 animate-pulse"}`} />
              <span className="text-sm font-medium">
                {getSupabaseProjectRef() === "Not configured" ? "Supabase URL placeholder — update .env" : "Connected to Supabase"}
              </span>
              <span className="text-xs text-muted-foreground">Project: {getSupabaseProjectRef()}</span>
            </div>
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