"use client";

import Link from "next/link";
import { useAuth } from "./AuthProvider";

export function AccountButton() {
  const { configured, loading, user, profile } = useAuth();

  if (!configured) {
    return (
      <Link
        href="/account/"
        className="hidden h-11 items-center rounded-full border border-ink/15 bg-white/70 px-4 text-sm font-semibold text-ink transition hover:border-ink hover:bg-white sm:inline-flex"
      >
        Account
      </Link>
    );
  }

  if (loading) {
    return <span className="hidden h-11 w-20 animate-pulse rounded-full bg-mist sm:block" />;
  }

  if (!user) {
    return (
      <Link
        href="/account/"
        className="hidden h-11 items-center rounded-full border border-ink/15 bg-white/70 px-4 text-sm font-semibold text-ink transition hover:border-ink hover:bg-white sm:inline-flex"
      >
        Sign in
      </Link>
    );
  }

  const label = profile?.full_name?.trim().split(/\s+/)[0] || user.email?.split("@")[0] || "Account";

  return (
    <Link
      href="/account/"
      className="hidden h-11 items-center gap-2 rounded-full border border-ink/15 bg-white/70 px-4 text-sm font-semibold text-ink transition hover:border-ink hover:bg-white sm:inline-flex"
    >
      <span className="grid h-6 w-6 place-items-center rounded-full bg-ink text-[10px] font-bold text-paper">
        {label.slice(0, 1).toUpperCase()}
      </span>
      <span className="max-w-24 truncate">{label}</span>
    </Link>
  );
}
