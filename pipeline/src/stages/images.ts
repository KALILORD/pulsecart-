import path from "node:path";
import { log, warn } from "../lib/log";
import { listJson, writeJson } from "../lib/store";
import {
  generateAiConcept,
  processSupplierImage,
  saveAiConcept,
} from "../lib/images";
import { PRODUCTS_DIR } from "../config";
import type { Product } from "../types";

/**
 * Localise supplier photos into optimised WebP files and (optionally) create
 * a clearly-labelled AI concept image from them.
 *
 * The real supplier photo always stays FIRST in `images`. AI output is stored
 * separately in `aiConceptImage` and labelled as a concept in the storefront.
 */
export async function imagesStage(): Promise<Product[]> {
  const list = listJson<Product>(PRODUCTS_DIR).filter(
    (product) => product.status !== "archived",
  );

  if (list.length === 0) {
    log("images", "No products to process.");
    return [];
  }

  let processed = 0;
  let concepts = 0;

  for (const product of list) {
    const source = product.images[0];
    if (!source || !source.startsWith("http")) continue; // already local

    const local = await processSupplierImage(source, product.slug, 1);
    if (!local) {
      warn("images", `could not process ${product.slug}`);
      continue;
    }

    product.images = [local.file, ...product.images.slice(1)];
    processed += 1;

    // AI concept is optional: needs a Gemini key, and never replaces the real photo.
    try {
      const downloaded = await fetch(source, { signal: AbortSignal.timeout(25_000) });
      if (downloaded.ok) {
        const buffer = Buffer.from(await downloaded.arrayBuffer());
        const concept = await generateAiConcept(buffer, product.title);
        if (concept) {
          const saved = await saveAiConcept(concept, product.slug);
          if (saved) {
            product.aiConceptImage = saved.file;
            concepts += 1;
          }
        }
      }
    } catch (error) {
      warn("images", `AI concept skipped for ${product.slug}`, (error as Error).message);
    }

    product.updatedAt = new Date().toISOString();
    writeJson(path.join(PRODUCTS_DIR, `${product.slug}.json`), product);
  }

  log("images", `${processed} product image(s) localised, ${concepts} AI concept(s)`);
  return list;
}
