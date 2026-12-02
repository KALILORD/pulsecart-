"use client";

import { useState } from "react";
import { ProductImage } from "./ProductImage";
import { cx } from "@/lib/format";

interface ProductGalleryProps {
  images: string[];
  videos?: string[];
  title: string;
}

type Slide = { kind: "image"; src: string } | { kind: "video"; src: string };

export function ProductGallery({ images, videos = [], title }: ProductGalleryProps) {
  const slides: Slide[] = [
    ...images.filter(Boolean).map((src): Slide => ({ kind: "image", src })),
    ...videos.filter(Boolean).map((src): Slide => ({ kind: "video", src })),
  ];
  if (slides.length === 0) slides.push({ kind: "image", src: "" });

  const [active, setActive] = useState(0);
  const current = slides[active] ?? slides[0]!;

  return (
    <div className="grid gap-3 sm:grid-cols-[72px_1fr] sm:items-start">
      {slides.length > 1 && (
        <div className="hide-scrollbar order-2 flex gap-2 overflow-x-auto sm:order-1 sm:flex-col">
          {slides.map((slide, index) => (
            <button
              key={`${slide.kind}-${slide.src}-${index}`}
              type="button"
              onClick={() => setActive(index)}
              aria-label={`View ${slide.kind} ${index + 1} of ${slides.length}`}
              aria-pressed={index === active}
              className={cx(
                "grid h-[72px] w-[72px] shrink-0 place-items-center overflow-hidden rounded-xl border bg-mist transition",
                index === active ? "border-ink" : "border-transparent hover:border-ink/30",
              )}
            >
              {slide.kind === "video" ? (
                <span className="text-[10px] font-bold uppercase tracking-wide text-slate">
                  Video {index - images.filter(Boolean).length + 1}
                </span>
              ) : (
                <ProductImage src={slide.src} alt="" className="h-full w-full" />
              )}
            </button>
          ))}
        </div>
      )}

      <div className="order-1 overflow-hidden rounded-[1.5rem] border border-ink/10 bg-mist sm:order-2">
        <div className="aspect-square">
          {current.kind === "video" ? (
            <video
              key={current.src}
              src={current.src}
              controls
              playsInline
              preload="metadata"
              aria-label={`${title} demo video`}
              className="h-full w-full object-cover"
            />
          ) : (
            <ProductImage
              key={current.src}
              src={current.src}
              alt={title}
              priority
              sizes="(max-width: 1024px) 100vw, 55vw"
              imageClassName="transition duration-500"
            />
          )}
        </div>
      </div>
    </div>
  );
}
