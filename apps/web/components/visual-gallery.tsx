"use client";

import { type MouseEvent, useCallback, useEffect, useState } from "react";
import type { RunScreenshot } from "../../../agent/lib/factory/run-record.js";

function screenshotSrc(url: string): string {
  return url.includes(".private.blob.")
    ? `/api/evidence?url=${encodeURIComponent(url)}`
    : url;
}

export function VisualGallery({
  screenshots,
}: {
  readonly screenshots: readonly RunScreenshot[];
}) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const handleOpen = useCallback((event: MouseEvent<HTMLButtonElement>) => {
    const raw = event.currentTarget.dataset.index;
    if (raw === undefined) {
      return;
    }
    const idx = Number.parseInt(raw, 10);
    if (!Number.isNaN(idx)) {
      setActiveIndex(idx);
    }
  }, []);

  const handleClose = useCallback(() => {
    setActiveIndex(null);
  }, []);

  useEffect(() => {
    if (activeIndex === null) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setActiveIndex(null);
      } else if (event.key === "ArrowRight") {
        setActiveIndex((prev) =>
          prev === null ? null : (prev + 1) % screenshots.length
        );
      } else if (event.key === "ArrowLeft") {
        setActiveIndex((prev) =>
          prev === null
            ? null
            : (prev - 1 + screenshots.length) % screenshots.length
        );
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeIndex, screenshots.length]);

  if (screenshots.length === 0) {
    return null;
  }

  const activeShot =
    activeIndex === null ? null : (screenshots[activeIndex] ?? null);

  return (
    <section className="vbg-custom-panel">
      <div className="vbg-custom-panel-head">
        <h2 className="vbg-custom-panel-title">Visual verification</h2>
        <span className="vbg-custom-group-count vbg-mono">
          {screenshots.length}{" "}
          {screenshots.length === 1 ? "screenshot" : "screenshots"} · click to
          inspect
        </span>
      </div>

      <div className="vbg-custom-panel-body">
        <div className="vbg-custom-gallery">
          {screenshots.map((shot, index) => {
            const src = screenshotSrc(shot.url);
            return (
              <figure className="vbg-custom-gallery-card" key={shot.url}>
                <button
                  aria-label={`Inspect full screenshot: ${shot.caption}`}
                  className="vbg-custom-gallery-trigger"
                  data-index={index}
                  onClick={handleOpen}
                  type="button"
                >
                  <img
                    alt={shot.caption}
                    className="vbg-custom-gallery-img"
                    height={600}
                    loading="lazy"
                    src={src}
                    width={960}
                  />
                </button>
                <figcaption className="vbg-custom-gallery-caption">
                  <div className="vbg-custom-gallery-meta">
                    <span className="vbg-mono vbg-custom-gallery-route">
                      {shot.route}
                    </span>
                    <a
                      className="vbg-custom-link"
                      href={src}
                      rel="noopener noreferrer"
                      target="_blank"
                    >
                      Open{"\u00A0↗"}
                    </a>
                  </div>
                  <p className="vbg-custom-gallery-desc">{shot.caption}</p>
                </figcaption>
              </figure>
            );
          })}
        </div>
      </div>

      {activeShot ? (
        <div
          aria-label={activeShot.caption}
          aria-modal="true"
          className="vbg-custom-lightbox"
          role="dialog"
        >
          <button
            aria-label="Close screenshot preview"
            className="vbg-custom-lightbox-backdrop"
            onClick={handleClose}
            type="button"
          />
          <div className="vbg-custom-lightbox-sheet">
            <div className="vbg-custom-lightbox-bar">
              <div className="vbg-custom-lightbox-meta">
                <span className="vbg-mono vbg-custom-gallery-route">
                  {activeShot.route}
                </span>
                <span className="vbg-meta">{activeShot.caption}</span>
              </div>
              <div className="vbg-custom-lightbox-actions">
                <a
                  className="vbg-custom-action-btn vbg-custom-btn-link"
                  href={screenshotSrc(activeShot.url)}
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  Open original{"\u00A0↗"}
                </a>
                <button
                  className="vbg-custom-action-btn"
                  onClick={handleClose}
                  type="button"
                >
                  Close
                </button>
              </div>
            </div>
            <div className="vbg-custom-lightbox-scroll">
              {/* biome-ignore lint/correctness/useImageSize: external dynamic evidence screenshots have variable natural dimensions */}
              <img
                alt={activeShot.caption}
                className="vbg-custom-lightbox-img"
                src={screenshotSrc(activeShot.url)}
              />
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
