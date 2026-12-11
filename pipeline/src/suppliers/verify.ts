import { aiEnabled, aiJson } from "../lib/ai";
import { fetchText } from "../lib/http";
import type { Confidence, SupplierOffer } from "../types";

/**
 * Automated supplier verification.
 *
 * IMPORTANT HONESTY CONTRACT:
 * This produces *evidence + confidence*, NOT a guarantee. It cannot prove a
 * supplier's true legal identity/registration, the true country goods were
 * manufactured in (vs shipped from), that inventory really exists, that a
 * supplier is signed under contract, or that anything is safe. Those require
 * independent verification + human review. `verified` here only means
 * "automated checks passed + not flagged"; `needsReview` means a human must
 * look. Default is `unverified`. Never label a product `local` unless a
 * verified South African supplier actually ships from South Africa.
 */

export type OriginKind = "south-africa" | "overseas" | "unknown";

export interface VerificationEvidence {
  listingReachable: boolean;
  notBlocked: boolean;
  hasProductData: boolean;
  hasSupplierName: boolean;
  hasImage: boolean;
  inStock: boolean;
  hasRating: boolean;
  hasSoldCount: boolean;
  declaredOrigin?: string;
  priceMatches?: boolean;
}

export interface VerifiedSupplier extends SupplierOffer {
  country?: string;
  origin: OriginKind;
  /** True only when a *verified* South African supplier ships from South Africa. */
  local: boolean;
  /** Automated checks passed AND nothing flagged. NOT a legal/truth guarantee. */
  verified: boolean;
  needsReview: boolean;
  evidence: VerificationEvidence;
  evidenceNotes: string[];
  reviewedAt: string;
}

const SA_COUNTRIES = [
  "south africa",
  "south-africa",
  "za",
  "south african",
  "republic of south africa",
];

/** Detect a declared origin country from listing text. Detection of a CLAIM, not proof. */
export function detectCountry(text: string): string | undefined {
  const haystack = text.toLowerCase();
  // Explicit "ships from X" / "origin: X" patterns first.
  const patterns = [
    /ships?\s+from[:\s]+([a-zA-Z][a-zA-Z\s.'-]{1,40})/i,
    /origin[:\s]+([a-zA-Z][a-zA-Z\s.'-]{1,40})/i,
    /manufactured\s+in[:\s]+([a-zA-Z][a-zA-Z\s.'-]{1,40})/i,
    /made\s+in[:\s]+([a-zA-Z][a-zA-Z\s.'-]{1,40})/i,
  ];
  for (const pattern of patterns) {
    const match = haystack.match(pattern);
    if (match?.[1]) return match[1].trim().replace(/[.,;].*$/, "");
  }
  if (SA_COUNTRIES.some((c) => haystack.includes(c))) return "South Africa";
  return undefined;
}

function toOrigin(country?: string): OriginKind {
  if (!country) return "unknown";
  const c = country.toLowerCase().trim();
  if (SA_COUNTRIES.some((sa) => c === sa || c.includes(sa))) return "south-africa";
  return "overseas";
}

function isBlockedPage(html: string): boolean {
  const lower = html.toLowerCase();
  return (
    lower.includes("punish") ||
    lower.includes("captcha") ||
    lower.includes("robot check") ||
    lower.includes("access denied") ||
    lower.includes("are you a human") ||
    lower.includes("cf-browser-verification")
  );
}

interface LlmSupplierReview {
  claimsSupported?: boolean;
  safetyClaimsPresent?: boolean;
  issues?: string[];
}

/**
 * Run automated verification on a supplier offer.
 * Combines cheap deterministic checks with an optional LLM sanity review.
 */
export async function verifySupplier(offer: SupplierOffer): Promise<VerifiedSupplier> {
  const notes: string[] = [];
  const evidence: VerificationEvidence = {
    listingReachable: false,
    notBlocked: false,
    hasProductData: Boolean(offer.title && offer.title.trim().length > 4),
    hasSupplierName: Boolean(offer.supplier && offer.supplier.trim().length > 1),
    hasImage: (offer.images?.length ?? 0) > 0,
    inStock: offer.inStock !== false,
    hasRating: typeof offer.rating === "number",
    hasSoldCount: typeof offer.orders === "number",
  };

  // 1. Is the listing reachable and not an anti-bot page? (best effort, no retry)
  let listingText = "";
  if (offer.url) {
    const html = await fetchText(offer.url, { timeoutMs: 20_000, retries: 0 });
    if (html) {
      evidence.listingReachable = true;
      evidence.notBlocked = !isBlockedPage(html);
      listingText = stripHtml(html).slice(0, 8000);
      if (!evidence.notBlocked) notes.push("listing appears blocked / anti-bot page");
      const hasLd =
        /application\/ld\+json/i.test(html) ||
        /og:title|product:price|itemprop="price"/i.test(html);
      evidence.hasProductData = evidence.hasProductData || hasLd;
    } else {
      notes.push("listing not reachable or fetch blocked");
    }
  } else {
    notes.push("no supplier URL");
  }

  // Structured marketplace search results (title, URL, price, image, sold count)
  // are useful evidence even when a direct listing fetch hits an anti-bot page.
  // This is still evidence, never a guarantee of stock, identity or origin.
  const fromStructuredSearch =
    /aliexpress\.com\/item\//i.test(offer.url) && offer.images.length > 0 && offer.costZar > 0;
  const listingFetchBlocked =
    Boolean(offer.url) && (!evidence.listingReachable || !evidence.notBlocked);

  // 2. Origin detection — reads the supplier's CLAIM, not independent proof.
  const country = detectCountry(`${offer.title} ${listingText}`);
  evidence.declaredOrigin = country;
  let origin = toOrigin(country);
  if (!country && fromStructuredSearch) origin = "overseas";
  if (!country) {
    notes.push(
      fromStructuredSearch
        ? "overseas marketplace listing; manufacturing country not independently verified"
        : "no declared origin found; country not guaranteed",
    );
  }
  if (listingFetchBlocked && fromStructuredSearch) {
    notes.push("direct listing fetch blocked; verification based on public search-result data");
  }

  // 3. Optional LLM sanity review of claims (no invented facts; conservative).
  let llmReview: LlmSupplierReview | null = null;
  if (aiEnabled() && (listingText || offer.title)) {
    llmReview = await aiJson<LlmSupplierReview>(
      `You are a careful product-compliance reviewer. You have a product title and listing text.
Do NOT assume anything not stated. Judge ONLY what's in the text.
Return JSON {"claimsSupported": boolean, "safetyClaimsPresent": boolean, "issues": string[]}.
- claimsSupported: are explicit claims in the title supported by the listing text? (if unsure, false)
- safetyClaimsPresent: does the text claim safety/pet-friendly/quality-certified/medical etc.? (those are NOT auto-verified)
- issues: short strings, max 3. Keep concise. No invented facts.

Title: ${offer.title}
Supplier: ${offer.supplier}
Listing text: ${listingText || "(not retrieved)"}`,
    ).catch(() => null);
    if (llmReview?.safetyClaimsPresent) {
      notes.push("safety/quality claims present in listing; NOT independently verified");
    }
    for (const issue of llmReview?.issues ?? []) notes.push(`llm: ${issue}`);
  }

  // 4. Confidence — conservative.
  const confidence = recomputeConfidence(
    offer,
    evidence,
    llmReview,
    listingFetchBlocked && fromStructuredSearch,
  );

  // 5. needsReview — never auto-"verified" a safety/legal claim.
  const searchEvidenceUsable =
    fromStructuredSearch &&
    !llmReview?.safetyClaimsPresent &&
    llmReview?.claimsSupported !== false;

  const needsReview =
    (listingFetchBlocked && !searchEvidenceUsable) ||
    !evidence.hasProductData ||
    !evidence.hasImage ||
    !evidence.inStock ||
    confidence === "low" ||
    (!country && !fromStructuredSearch) ||
    Boolean(llmReview?.safetyClaimsPresent) ||
    Boolean(llmReview && llmReview.claimsSupported === false);

  const verified = !needsReview;

  // local: only when we have a verified SA supplier + origin. We never auto-set it true here.
  const local = false;

  return {
    ...offer,
    confidence,
    country,
    origin,
    local,
    verified,
    needsReview,
    evidence,
    evidenceNotes: notes,
    reviewedAt: new Date().toISOString(),
  };
}

function recomputeConfidence(
  offer: SupplierOffer,
  evidence: VerificationEvidence,
  llmReview: LlmSupplierReview | null,
  searchOnlyEvidence = false,
): Confidence {
  // Search-result evidence is useful but weaker than a fetched listing.
  // Never label it "high" confidence on its own.
  if (searchOnlyEvidence) return "medium";

  let score = 0;
  if (offer.url) score += 1;
  if (evidence.listingReachable) score += 1;
  if (evidence.notBlocked) score += 1;
  if (evidence.hasProductData) score += 1;
  if (evidence.hasImage) score += 1;
  if (evidence.inStock) score += 1;
  if (evidence.hasRating) score += 1;
  if (evidence.hasSoldCount) score += 1;
  if (offer.costZar > 0) score += 1;
  if (llmReview?.claimsSupported) score += 1;
  if (llmReview?.safetyClaimsPresent) score -= 1;
  if (llmReview && llmReview.claimsSupported === false) score -= 1;

  // Cap at the original confidence ceiling: never *upgrade* trust blindly.
  if (score >= 7 && offer.confidence === "high") return "high";
  if (score >= 5) return offer.confidence === "low" ? "medium" : offer.confidence;
  return "low";
}

function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
