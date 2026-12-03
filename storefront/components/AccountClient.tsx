"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { useAuth } from "@/components/AuthProvider";
import { ArrowRightIcon, CheckIcon, MailIcon, ShieldIcon } from "@/components/Icons";
import { supabase } from "@/lib/supabase";
import { cx, formatZar, shortDate } from "@/lib/format";

type Mode = "login" | "signup";

interface OrderRow {
  id: string;
  created_at: string;
  reference: string | null;
  total_zar: number;
  status: string;
  gateway: string | null;
  items_json: unknown;
}

export function AccountClient() {
  const {
    configured,
    loading,
    user,
    profile,
    signIn,
    signUp,
    signOut,
    saveProfile,
  } = useAuth();

  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);

  useEffect(() => {
    if (profile) {
      setFullName(profile.full_name);
      setPhone(profile.phone);
    }
  }, [profile]);

  useEffect(() => {
    if (!user || !supabase) return;
    setOrdersLoading(true);
    supabase
      .from("orders")
      .select("id, created_at, reference, total_zar, status, gateway, items_json")
      .order("created_at", { ascending: false })
      .then(({ data, error }) => {
        if (error) setError(error.message);
        else setOrders((data ?? []) as OrderRow[]);
        setOrdersLoading(false);
      });
  }, [user]);

  async function handleAuth(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    const result =
      mode === "login"
        ? await signIn(email, password)
        : await signUp(email, password, fullName, phone);
    setBusy(false);
    if (result) {
      setError(result);
      return;
    }
    if (mode === "signup") {
      setNotice("Account created. Check your email to confirm, then sign in.");
      setMode("login");
    }
  }

  async function handleProfile(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    const result = await saveProfile({ full_name: fullName, phone });
    setBusy(false);
    if (result) setError(result);
    else setNotice("Your details were saved.");
  }

  if (!configured) {
    return (
      <section className="container-page py-16 md:py-24">
        <div className="mx-auto max-w-xl rounded-[1.5rem] border border-ink/10 bg-white p-8 text-center">
          <h1 className="font-display text-3xl font-bold">Accounts coming soon</h1>
          <p className="mt-3 text-sm leading-relaxed text-slate">
            Account sign-in is not configured yet. You can still shop and contact us by email.
          </p>
          <Link href="/shop/" className="btn-primary mt-6">
            Continue shopping
            <ArrowRightIcon className="h-4 w-4" />
          </Link>
        </div>
      </section>
    );
  }

  if (loading) {
    return (
      <section className="container-page py-16">
        <div className="mx-auto h-64 max-w-xl animate-pulse rounded-2xl border border-ink/10 bg-white" />
      </section>
    );
  }

  if (!user) {
    return (
      <section className="container-page py-16 md:py-24">
        <div className="mx-auto max-w-md rounded-[1.5rem] border border-ink/10 bg-white p-7 sm:p-9">
          <p className="eyebrow text-signal-deep">PulseCart account</p>
          <h1 className="mt-3 font-display text-3xl font-bold">Welcome back.</h1>
          <p className="mt-2 text-sm leading-relaxed text-slate">
            Sign in so we remember your details and can show your orders. We never store card
            details.
          </p>

          <div className="mt-6 flex gap-2 border-b border-ink/10">
            <button
              type="button"
              onClick={() => { setMode("login"); setError(null); setNotice(null); }}
              className={cx(
                "px-4 py-2 text-sm font-semibold",
                mode === "login" ? "border-b-2 border-ink text-ink" : "text-slate",
              )}
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => { setMode("signup"); setError(null); setNotice(null); }}
              className={cx(
                "px-4 py-2 text-sm font-semibold",
                mode === "signup" ? "border-b-2 border-ink text-ink" : "text-slate",
              )}
            >
              Create account
            </button>
          </div>

          <form onSubmit={handleAuth} className="mt-6 grid gap-4">
            {mode === "signup" && (
              <>
                <label className="field-label" htmlFor="fullName">Full name</label>
                <input id="fullName" value={fullName} onChange={(e) => setFullName(e.target.value)} className="field-input" autoComplete="name" required />
                <label className="field-label" htmlFor="phone">Phone number</label>
                <input id="phone" value={phone} onChange={(e) => setPhone(e.target.value)} className="field-input" autoComplete="tel" />
              </>
            )}
            <label className="field-label" htmlFor="email">Email address</label>
            <input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="field-input" autoComplete="email" required />
            <label className="field-label" htmlFor="password">Password</label>
            <input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} className="field-input" autoComplete={mode === "login" ? "current-password" : "new-password"} minLength={6} required />

            {error && <p className="text-xs font-semibold text-signal-deep">{error}</p>}
            {notice && <p className="text-xs font-semibold text-ink">{notice}</p>}

            <button type="submit" disabled={busy} className="btn-signal h-12 w-full disabled:opacity-60">
              {busy ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}
              {!busy && <ArrowRightIcon className="h-4 w-4" />}
            </button>
          </form>

          <p className="mt-5 flex items-start gap-2 text-[11px] leading-relaxed text-slate">
            <ShieldIcon className="mt-0.5 h-4 w-4 shrink-0 text-signal-deep" />
            Passwords are handled by Supabase Auth. We never see or store your password. Your
            details are protected by row-level security.
          </p>
        </div>
      </section>
    );
  }

  return (
    <section className="container-page py-16 md:py-24">
      <div className="mx-auto max-w-2xl space-y-6">
        <div className="rounded-[1.5rem] border border-ink/10 bg-white p-7 sm:p-9">
          <p className="eyebrow text-signal-deep">Your account</p>
          <h1 className="mt-3 font-display text-3xl font-bold">Signed in.</h1>
          <p className="mt-2 flex items-center gap-2 text-sm text-slate">
            <MailIcon className="h-4 w-4" />
            {user.email}
          </p>

          <form onSubmit={handleProfile} className="mt-7 grid gap-4">
            <label className="field-label" htmlFor="profileName">Full name</label>
            <input id="profileName" value={fullName} onChange={(e) => setFullName(e.target.value)} className="field-input" />
            <label className="field-label" htmlFor="profilePhone">Phone number</label>
            <input id="profilePhone" value={phone} onChange={(e) => setPhone(e.target.value)} className="field-input" />
            {error && <p className="text-xs font-semibold text-signal-deep">{error}</p>}
            {notice && <p className="flex items-center gap-2 text-xs font-semibold text-ink"><CheckIcon className="h-4 w-4" />{notice}</p>}
            <button type="submit" disabled={busy} className="btn-primary h-12 w-full disabled:opacity-60">
              Save details
            </button>
          </form>

          <button type="button" onClick={() => void signOut()} className="btn-ghost mt-4 h-12 w-full">
            Sign out
          </button>
        </div>

        <div className="rounded-[1.5rem] border border-ink/10 bg-white p-7 sm:p-9">
          <h2 className="font-display text-xl font-bold">Order history</h2>
          {ordersLoading ? (
            <p className="mt-4 text-sm text-slate">Loading orders…</p>
          ) : orders.length === 0 ? (
            <p className="mt-4 text-sm text-slate">No orders yet.</p>
          ) : (
            <ul className="mt-4 divide-y divide-ink/10">
              {orders.map((order) => (
                <li key={order.id} className="flex items-center justify-between gap-4 py-4">
                  <div>
                    <p className="text-sm font-semibold">{order.reference || order.id.slice(0, 8)}</p>
                    <p className="text-xs text-slate">{shortDate(order.created_at)} · {order.gateway || "payment"}</p>
                  </div>
                  <p className="font-display text-sm font-bold">{formatZar(Number(order.total_zar))}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
