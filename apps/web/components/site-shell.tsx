import type { ReactNode } from "react";

/**
 * Exact standalone Vercel document shell from `https://vercel.com/design.md`
 * and `vercel-brand.css`: wordmark header left, at most two sourced fields
 * right, triangle footer left, one quiet line right.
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
          <span className="vbg-identity">
            <span aria-label="Vercel" className="vbg-wordmark" role="img" />
          </span>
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
