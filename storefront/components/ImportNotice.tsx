import { ShieldIcon } from "./Icons";

interface ImportNoticeProps {
  compact?: boolean;
}

/**
 * Honest, sourced disclosure. SARS rules on low-value parcels have changed;
 * do not state a rate here. Link out to SARS and tell the buyer to check
 * current rules with the courier.
 */
export function ImportNotice({ compact = false }: ImportNoticeProps) {
  return (
    <aside className="rounded-xl border border-ink/10 bg-paper p-4 text-xs leading-relaxed text-slate">
      <p className="flex items-start gap-2 font-semibold text-ink">
        <ShieldIcon className="mt-0.5 h-4 w-4 shrink-0 text-signal-deep" />
        Imported goods — duties and tax
      </p>
      <p className="mt-2">
        This item ships from an overseas supplier. The price shown is the item price in rand.
        <strong className="text-ink"> Customs duty, import VAT and courier import fees are not included</strong>
        {compact ? "." : " in the listed price and may be charged by SARS or the courier on arrival."}
      </p>
      <p className="mt-2">
        South Africa&apos;s low-value parcel rules have changed recently and are still being phased
        in. Check the current position on{" "}
        <a
          href="https://www.sars.gov.za/customs-and-excise/duties-and-taxes/duties-and-taxes-for-importers/"
          target="_blank"
          rel="noreferrer"
          className="font-semibold text-ink underline underline-offset-2"
        >
          SARS&apos;s importer page
        </a>{" "}
        and confirm with your courier before ordering. We are not a tax adviser.
      </p>
    </aside>
  );
}
