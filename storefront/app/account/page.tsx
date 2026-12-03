import type { Metadata } from "next";
import { AccountClient } from "@/components/AccountClient";

export const metadata: Metadata = {
  title: "Your account",
  description: "Sign in to your PulseCart account to save your details and view orders.",
  robots: { index: false, follow: true },
};

export default function AccountPage() {
  return <AccountClient />;
}
