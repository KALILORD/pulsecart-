import type { Metadata } from "next";
import Link from "next/link";
import { CheckoutClient } from "@/components/CheckoutClient";
import { ImportNotice } from "@/components/ImportNotice";
import { WhatsAppIcon } from "@/components/Icons";
import { getConfig } from "@/lib/data";
import { whatsappLink } from "@/lib/contact";

export const metadata: Metadata = {
  title: "Checkout",
  description: "Complete your PulseCart order. Delivery nationwide across South Africa.",
  robots: { index: false, follow: true },
};

export default function CheckoutPage() {
  const site = getConfig();

  return (
    <>
      <section className="border-b border-ink/10 bg-white">
        <div className="container-page py-10 md:py-14">
          <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-slate">
            <Link href="/" className="transition hover:text-ink">
              Home
            </Link>
            <span aria-hidden>/</span>
            <Link href="/cart/" className="transition hover:text-ink">
              Cart
            </Link>
            <span aria-hidden>/</span>
            <span className="text-ink">Checkout</span>
          </nav>
          <div className="mt-5">
            <p className="eyebrow text-signal-deep">Last step</p>
            <h1 className="mt-3 text-4xl font-bold sm:text-5xl">Checkout.</h1>
            <p className="mt-3 max-w-xl text-sm leading-relaxed text-slate">
              Tell us where it is going. We will check stock, confirm the total and send a secure
              payment link — no card details needed here.
            </p>
          </div>
        </div>
      </section>

      <section className="container-page py-10 md:py-14">
        <div className="mb-6 grid gap-4 lg:grid-cols-[1fr_1.4fr] lg:items-start">
          <ImportNotice compact />
          {whatsappLink(site.brand.whatsapp, "Hi PulseCart — I need help with checkout.") && (
            <a
              href={whatsappLink(site.brand.whatsapp, "Hi PulseCart — I need help with checkout.")}
              target="_blank"
              rel="noreferrer"
              className="btn-ghost h-12 w-full border-ink/20 text-sm"
            >
              <WhatsAppIcon className="h-4 w-4" />
              Ask a question on WhatsApp (support only)
            </a>
          )}
        </div>
        <CheckoutClient brand={site.brand} legal={site.legal} />
      </section>
    </>
  );
}
