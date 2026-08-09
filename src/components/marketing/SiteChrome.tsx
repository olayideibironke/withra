"use client";

/**
 * Marketing navigation and footer.
 *
 * The nav is a client component only because the mobile menu needs state; the
 * pages it wraps stay server-rendered.
 */

import Link from "next/link";
import { useState } from "react";

import { BrandLockup, Icon } from "@/components/Brand";

const links = [
  { href: "#how-it-works", label: "How it works" },
  { href: "#privacy", label: "Privacy" },
  { href: "#ai", label: "AI" },
];

export function SiteHeader() {
  const [open, setOpen] = useState(false);

  return (
    <header className="sticky top-0 z-50 border-b border-ink-100 bg-canvas/85 backdrop-blur-md">
      <nav
        aria-label="Main"
        className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-5 sm:px-8"
      >
        <Link
          href="/"
          className="rounded-md"
          aria-label="WITHRA home"
        >
          <BrandLockup />
        </Link>

        <ul className="ml-auto hidden items-center gap-8 md:flex">
          {links.map((link) => (
            <li key={link.href}>
              <a
                href={link.href}
                className="text-callout font-medium text-ink-500 transition-colors hover:text-ink-900"
              >
                {link.label}
              </a>
            </li>
          ))}
        </ul>

        <div className="ml-auto flex items-center gap-2 md:ml-0">
          <Link
            href="/app"
            className="hidden rounded-field px-3.5 py-2 text-callout font-medium text-ink-600 transition-colors hover:bg-ink-50 hover:text-ink-900 sm:block"
          >
            Sign in
          </Link>

          <Link
            href="/app"
            className="rounded-field bg-violet-500 px-4 py-2.5 text-callout font-semibold text-white transition-colors hover:bg-violet-600"
          >
            Open WITHRA
          </Link>

          <button
            type="button"
            onClick={() => setOpen((current) => !current)}
            aria-expanded={open}
            aria-controls="mobile-nav"
            aria-label={open ? "Close menu" : "Open menu"}
            className="-mr-2 grid size-11 place-items-center rounded-field text-ink-600 md:hidden"
          >
            <Icon name={open ? "close" : "menu"} size={22} />
          </button>
        </div>
      </nav>

      {open ? (
        <div
          id="mobile-nav"
          className="border-t border-ink-100 bg-surface px-5 pb-4 pt-2 md:hidden"
        >
          <ul className="flex flex-col">
            {links.map((link) => (
              <li key={link.href}>
                <a
                  href={link.href}
                  onClick={() => setOpen(false)}
                  className="block py-3 text-[0.9375rem] font-medium text-ink-700"
                >
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="border-t border-ink-100 bg-surface">
      <div className="mx-auto max-w-6xl px-5 py-12 sm:px-8">
        <div className="flex flex-col gap-8 sm:flex-row sm:items-start sm:justify-between">
          <div className="max-w-xs">
            <BrandLockup />

            <p className="mt-3 text-footnote leading-relaxed text-ink-400">
              A private messenger for real conversations between people.
            </p>
          </div>

          <nav aria-label="Footer" className="flex gap-12">
            <div>
              <h2 className="text-caption font-semibold uppercase tracking-wider text-ink-400">
                Product
              </h2>

              <ul className="mt-3 space-y-2.5">
                <li>
                  <a
                    href="#how-it-works"
                    className="text-footnote text-ink-500 hover:text-ink-900"
                  >
                    How it works
                  </a>
                </li>
                <li>
                  <a
                    href="#privacy"
                    className="text-footnote text-ink-500 hover:text-ink-900"
                  >
                    Privacy
                  </a>
                </li>
                <li>
                  <Link
                    href="/app"
                    className="text-footnote text-ink-500 hover:text-ink-900"
                  >
                    Open WITHRA
                  </Link>
                </li>
              </ul>
            </div>
          </nav>
        </div>

        <div className="mt-10 flex flex-col gap-2 border-t border-ink-100 pt-6 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-caption text-ink-400">
            © {new Date().getFullYear()} WITHRA
          </p>

          <p className="text-caption text-ink-400">withra.us · Private beta</p>
        </div>
      </div>
    </footer>
  );
}
