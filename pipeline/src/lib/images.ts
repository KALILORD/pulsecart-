import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { ROOT } from "../config";
import { env } from "../config";
import { warn } from "./log";

const PUBLIC_PRODUCTS = path.join(ROOT, "storefront", "public", "products");

export interface ProcessedImage {
  file: string; // e.g. /products/my-product.webp
  width: number;
  height: number;
  source: "supplier" | "ai-assisted";
}

/**
 * Download a supplier photo, then produce a clean local WebP.
 * This is image PROCESSING only: it does not change what the product looks like.
 */
export async function processSupplierImage(
  url: string,
  slug: string,
  index = 1,
): Promise<ProcessedImage | null> {
  if (!url.startsWith("http")) return null;

  let buffer: Buffer;
  try {
    const response = await fetch(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(25_000),
      headers: {
        "user-agent":
          "Mozilla/5.0 (compatible; PulseCartBot/0.1; +https://pulsecart.pages.dev)",
        accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
      },
    });
    if (!response.ok) {
      warn("images", `download failed (${response.status})`, url);
      return null;
    }
    buffer = Buffer.from(await response.arrayBuffer());
  } catch (error) {
    warn("images", "download error", (error as Error).message);
    return null;
  }

  const output = await sharp(buffer)
    .rotate() // respect EXIF orientation
    .resize(1000, 1000, { fit: "inside", withoutEnlargement: true })
    .webp({ quality: 82, effort: 4 })
    .toBuffer({ resolveWithObject: true });

  const file = `/products/${slug}${index > 1 ? `-${index}` : ""}.webp`;
  await mkdir(PUBLIC_PRODUCTS, { recursive: true });
  await writeFile(path.join(ROOT, "storefront", "public", file.replace(/^\//, "")), output.data);

  return {
    file,
    width: output.info.width,
    height: output.info.height,
    source: "supplier",
  };
}

/**
 * AI-assisted image generation from a supplier photo + product name.
 *
 * HONESTY CONTRACT:
 * - Uses the supplier image as reference; prompt preserves the exact product.
 * - Produces a SECONDARY concept image only. Never replaces the real photo.
 * - Requires an API key; returns null when absent or on failure.
 */
export interface AiConceptResult {
  buffer: Buffer | null;
  rateLimited: boolean;
  error?: string;
}

/** Generate an AI concept from a supplier photo + product name. */
export async function generateAiConcept(
  reference: Buffer,
  productName: string,
): Promise<AiConceptResult> {
  if (!env.geminiApiKey) return { buffer: null, rateLimited: false };

  const apiKey = env.geminiApiKey;
  const model = env.geminiImageModel;
  const base64 = reference.toString("base64");
  const prompt = [
    "Using the supplied product photo as the ONLY product reference, create a clean studio-style product image.",
    "The product must look EXACTLY the same in shape, colour, materials, parts and proportions. Do not invent features, change colours, or add text/logos.",
    "Only simplify the background and improve lighting. Photorealistic, neutral background, e-commerce catalog style.",
    `Product: ${productName}`,
  ].join(" ");

  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: "POST",
        signal: AbortSignal.timeout(90_000),
        headers: {
          "content-type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify({
          contents: [
            {
              role: "user",
              parts: [
                { text: prompt },
                { inline_data: { mime_type: "image/jpeg", data: base64 } },
              ],
            },
          ],
          generationConfig: { responseModalities: ["TEXT", "IMAGE"] },
        }),
      },
    );

    if (response.status === 429) {
      const detail = (await response.text()).slice(0, 500);
      warn("images", "AI image API rate limited (429) — stopping this run", detail);
      return { buffer: null, rateLimited: true };
    }
    if (!response.ok) {
      const detail = (await response.text()).slice(0, 300);
      warn("images", `AI image API ${response.status}`, detail);
      return { buffer: null, rateLimited: false, error: `HTTP ${response.status}` };
    }

    const data = (await response.json()) as {
      candidates?: Array<{
        content?: {
          parts?: Array<{
            inlineData?: { data?: string };
            inline_data?: { data?: string };
            text?: string;
          }>;
        };
      }>;
    };
    const parts = data.candidates?.[0]?.content?.parts ?? [];
    const encoded = parts
      .map((part) => part.inlineData?.data ?? part.inline_data?.data)
      .find((value): value is string => typeof value === "string" && value.length > 0);
    if (!encoded) {
      const detail = JSON.stringify(data).slice(0, 300);
      warn("images", "AI image API returned no image data", detail);
      return { buffer: null, rateLimited: false, error: "no image data" };
    }
    return { buffer: Buffer.from(encoded, "base64"), rateLimited: false };
  } catch (error) {
    const message = (error as Error).message;
    warn("images", "AI image error", message);
    return { buffer: null, rateLimited: false, error: message };
  }
}

/** Save an AI concept as a clearly-labelled secondary WebP. */
export async function saveAiConcept(
  buffer: Buffer,
  slug: string,
): Promise<ProcessedImage | null> {
  const output = await sharp(buffer)
    .resize(1000, 1000, { fit: "inside", withoutEnlargement: true })
    .webp({ quality: 80, effort: 4 })
    .toBuffer({ resolveWithObject: true });

  const file = `/products/${slug}-concept.webp`;
  await mkdir(PUBLIC_PRODUCTS, { recursive: true });
  await writeFile(path.join(ROOT, "storefront", "public", file.replace(/^\//, "")), output.data);
  return {
    file,
    width: output.info.width,
    height: output.info.height,
    source: "ai-assisted",
  };
}
