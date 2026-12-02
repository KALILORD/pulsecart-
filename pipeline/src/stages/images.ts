import path from "node:path";
import { readFile } from "node:fs/promises";
import { env, ROOT } from "../config";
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

  let localised = 0;
  let concepts = 0;
  let aiAttempts = 0;
  let rateLimited = false;
  const conceptLimit = env.aiImagesPerRun;

  for (const product of list) {
    const source = product.images[0];

    // 1. Localise a remote supplier photo if still needed.
    if (source && source.startsWith("http")) {
      const local = await processSupplierImage(source, product.slug, 1);
      if (local) {
        product.images = [local.file, ...product.images.slice(1)];
        localised += 1;
      } else {
        warn("images", `could not localise ${product.slug}`);
      }
    }

    // 2. AI concept — optional, limited per run, never replaces the real photo.
    if (
      env.geminiApiKey &&
      !product.aiConceptImage &&
      aiAttempts < conceptLimit &&
      !rateLimited
    ) {
      const referencePath = product.images[0];
      if (referencePath) {
        try {
          let reference: Buffer | null = null;
          if (referencePath.startsWith("http")) {
            const response = await fetch(referencePath, {
              signal: AbortSignal.timeout(25_000),
            });
            if (response.ok) reference = Buffer.from(await response.arrayBuffer());
          } else {
            reference = await readFile(
              path.join(ROOT, "storefront", "public", referencePath.replace(/^\//, "")),
            );
          }

          if (reference) {
          aiAttempts += 1;
          log("images", `AI concept ${aiAttempts}/${conceptLimit} for ${product.slug}`);
          const result = await generateAiConcept(reference, product.title);
          if (result.rateLimited) {
            rateLimited = true;
          } else if (result.buffer) {
            const saved = await saveAiConcept(result.buffer, product.slug);
            if (saved) {
              product.aiConceptImage = saved.file;
              concepts += 1;
              log("images", `concept created for ${product.slug}`, saved.file);
            }
          }
          if (!rateLimited && aiAttempts < conceptLimit) {
            await new Promise((resolve) => setTimeout(resolve, 2500));
          }
          }
        } catch (error) {
          warn("images", `concept skipped for ${product.slug}`, (error as Error).message);
        }
      }
    }

    product.updatedAt = new Date().toISOString();
    writeJson(path.join(PRODUCTS_DIR, `${product.slug}.json`), product);
  }

  log(
    "images",
    `${localised} image(s) localised, ${concepts} AI concept(s) (limit ${conceptLimit}/run)`,
  );
  return list;
}
