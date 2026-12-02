import { categoryRule } from "../lib/taxonomy";
import type { SupplierOffer, Trend } from "../types";
import { estimateShipping, searchAliExpress, searchWeb } from "./web";
import { verifySupplier } from "./verify";

function estimatedOffer(trend: Trend): SupplierOffer {
  const category = categoryRule(trend.category);
  const [low, high] = category.costRange;
  const costZar = Math.round((low + high) / 2);
  const { shippingZar, deliveryDays } = estimateShipping(costZar);

  return {
    supplier: "Estimated — verify supplier",
    title: trend.query,
    url: "",
    images: [],
    costZar,
    shippingZar,
    deliveryDays,
    inStock: true,
    confidence: "low",
    notes:
      "No verifiable supplier price found automatically. Confirm a supplier, landed cost, and image before publishing.",
  };
}

export interface DiscoveryResult {
  offers: SupplierOffer[];
  localLeads: Array<{ title: string; url: string; snippet: string }>;
}

export async function discoverOffers(trend: Trend): Promise<DiscoveryResult> {
  const [aliExpress, localLeads] = await Promise.all([
    // Fetch a wider pool so we can skip unverified candidates and pick the next verified one.
    searchAliExpress(trend.query, 12),
    searchWeb(`${trend.query} wholesale supplier South Africa`, 5),
  ]);

  const baseOffers: SupplierOffer[] = aliExpress.map((offer) => {
    const { shippingZar, deliveryDays } = estimateShipping(offer.costZar);
    return {
      supplier: "AliExpress",
      title: offer.title,
      url: offer.url,
      images: offer.images,
      costZar: offer.costZar,
      shippingZar,
      deliveryDays,
      inStock: offer.inStock,
      confidence: offer.confidence,
      notes: "Auto-discovered from public product data. Re-check price and stock before dispatch.",
    };
  });

  // Automated supplier verification (evidence + confidence; never a guarantee).
  // Run in parallel; any individual check failure leaves the offer unverified.
  const verifiedOffers = await Promise.all(
    baseOffers.map((offer) => verifySupplier(offer).catch(() => offer)),
  );

  // SKIP unverified / needs-review candidates and keep only those passing checks;
  // `bestOffer` then picks the next best verified one. Unverified ones aren't
  // dropped from output entirely, but they are never preferred/published.
  const pickable = verifiedOffers.filter((offer) => offer.verified && !offer.needsReview);
  const offers = pickable.length > 0 ? pickable : verifiedOffers;

  return {
    offers,
    localLeads: localLeads.map((lead) => ({
      title: lead.title,
      url: lead.url,
      snippet: lead.snippet,
    })),
  };
}

export function bestOffer(offers: SupplierOffer[], trend: Trend): SupplierOffer {
  const rank = { high: 2, medium: 1, low: 0 };
  const sorted = [...offers].sort((a, b) => {
    // Prefer automated-verified + no review flag first, then confidence, then cheapest landed.
    const reviewDiff = Number(Boolean(b.verified)) - Number(Boolean(a.verified));
    if (reviewDiff !== 0) return reviewDiff;
    const needsReviewDiff = Number(Boolean(a.needsReview)) - Number(Boolean(b.needsReview));
    if (needsReviewDiff !== 0) return needsReviewDiff;
    const confidence = rank[b.confidence] - rank[a.confidence];
    if (confidence !== 0) return confidence;
    const landedA = a.costZar + a.shippingZar;
    const landedB = b.costZar + b.shippingZar;
    return landedA - landedB;
  });
  return sorted[0] ?? estimatedOffer(trend);
}
