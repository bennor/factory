import Link from "next/link";
import type { ReactNode } from "react";

export function FactoryMark() {
  return (
    <svg
      aria-hidden="true"
      className="vbg-custom-brand-mark"
      fill="none"
      height={20}
      viewBox="0 0 24 24"
      width={20}
    >
      <path d="M2 20V3h4v9l5-4v4l5-4v4l5-4v12H2Z" fill="currentColor" />
    </svg>
  );
}

/**
 * Restrained document shell built on `vercel-brand.css` with the factory
 * geometric mark in the header and quiet Vercel triangle footer.
 */
export function SiteShell({
  children,
  metaPrimary,
  metaSecondary,
}: {
  readonly children: ReactNode;
  readonly metaPrimary: string;
  readonly metaSecondary?: string;
}) {
  return (
    <div className="vbg-shell">
      <a className="vbg-skip-link" href="#main">
        Skip to content
      </a>
      <header className="vbg-header">
        <div className="vbg-masthead">
          <Link className="vbg-custom-brand" href="/">
            <FactoryMark />
            <span>Factory</span>
          </Link>
          <div className="vbg-document-meta">
            <span className="vbg-state">{metaPrimary}</span>
            {metaSecondary ? (
              <span className="vbg-date">{metaSecondary}</span>
            ) : null}
          </div>
        </div>
      </header>
      <main id="main">{children}</main>
      <footer className="vbg-footer">
        <span aria-label="Vercel" className="vbg-logo" role="img" />
        <span>Protected by Vercel Passport</span>
      </footer>
    </div>
  );
}
