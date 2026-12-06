import Link from "next/link";
import type { ReactNode } from "react";
import type { DashboardUser } from "../lib/auth.js";

export function FactoryMark() {
  return (
    <svg
      aria-hidden="true"
      className="vbg-custom-brand-mark"
      fill="none"
      height={18}
      viewBox="0 0 24 24"
      width={18}
    >
      <path d="M2 20V3h4v9l5-4v4l5-4v4l5-4v12H2Z" fill="currentColor" />
    </svg>
  );
}

function UserIcon() {
  return (
    <svg
      aria-hidden="true"
      className="vbg-custom-user-icon"
      fill="none"
      height={14}
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={1.75}
      viewBox="0 0 24 24"
      width={14}
    >
      <circle cx="12" cy="8" r="4" />
      <path d="M4 20c0-3.3 3.6-6 8-6s8 2.7 8 6" />
    </svg>
  );
}

/**
 * Cohesive Vercel product shell: vertically aligned 56px topbar with factory
 * mark, top-level Runs / Repositories navigation, live indicator, and
 * signed-in Passport user identity, plus a quiet Vercel triangle footer.
 */
export function SiteShell({
  activeNav,
  breadcrumb,
  children,
  modeLabel,
  user,
}: {
  readonly activeNav?: "runs" | "repositories";
  readonly breadcrumb?: string;
  readonly children: ReactNode;
  readonly modeLabel?: string;
  readonly user?: DashboardUser | null;
}) {
  return (
    <div className="vbg-custom-app">
      <a className="vbg-skip-link" href="#main">
        Skip to content
      </a>
      <header className="vbg-custom-topbar">
        <div className="vbg-custom-topbar-inner">
          <div className="vbg-custom-topbar-left">
            <Link className="vbg-custom-brand" href="/">
              <FactoryMark />
              <span>Factory</span>
            </Link>
            <span aria-hidden="true" className="vbg-custom-divider" />
            <nav aria-label="Primary" className="vbg-custom-nav">
              <Link
                aria-current={activeNav === "runs" ? "page" : undefined}
                className={
                  activeNav === "runs"
                    ? "vbg-custom-nav-link vbg-custom-nav-link-active"
                    : "vbg-custom-nav-link"
                }
                href="/"
              >
                Runs
              </Link>
              <Link
                aria-current={activeNav === "repositories" ? "page" : undefined}
                className={
                  activeNav === "repositories"
                    ? "vbg-custom-nav-link vbg-custom-nav-link-active"
                    : "vbg-custom-nav-link"
                }
                href="/repositories"
              >
                Repositories
              </Link>
            </nav>
            {breadcrumb ? (
              <>
                <span aria-hidden="true" className="vbg-custom-slash">
                  /
                </span>
                <span className="vbg-custom-crumb vbg-mono">{breadcrumb}</span>
              </>
            ) : null}
          </div>

          <div className="vbg-custom-topbar-right">
            {modeLabel ? (
              <span className="vbg-custom-mode">
                <span
                  aria-hidden="true"
                  className="vbg-custom-dot vbg-custom-dot-success"
                />
                {modeLabel}
              </span>
            ) : null}
            {modeLabel && user ? (
              <span aria-hidden="true" className="vbg-custom-divider" />
            ) : null}
            {user ? (
              <span className="vbg-custom-user" title={user.email ?? user.name}>
                <UserIcon />
                <span className="vbg-visually-hidden">Signed in as </span>
                <span>{user.name}</span>
              </span>
            ) : null}
          </div>
        </div>
      </header>

      <main className="vbg-custom-main" id="main">
        {children}
      </main>

      <footer className="vbg-custom-footer">
        <div className="vbg-custom-footer-inner">
          <span aria-label="Vercel" className="vbg-logo" role="img" />
          <span className="vbg-custom-footer-meta vbg-meta">
            <a
              className="vbg-custom-footer-link vbg-mono"
              href={
                process.env.FACTORY_SOURCE_URL ??
                "https://github.com/bennor/factory"
              }
              rel="noopener noreferrer"
              target="_blank"
            >
              bennor/factory{"\u00A0↗"}
            </a>
            <span aria-hidden="true">·</span>
            <span>Protected by Vercel Passport</span>
          </span>
        </div>
      </footer>
    </div>
  );
}
