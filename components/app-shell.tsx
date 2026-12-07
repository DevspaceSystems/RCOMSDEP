"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { Icon } from "@/components/icon";
import type { NavGroup } from "@/lib/nav";
import { initials } from "@/lib/format";

type ShellUser = {
  name: string;
  email: string;
  role: string;
  departmentCode: string | null;
};

export function AppShell({
  user,
  nav,
  unread,
  children,
}: {
  user: ShellUser;
  nav: NavGroup[];
  unread: number;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const [navOpen, setNavOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    document.body.classList.toggle("nav-open", navOpen);
    return () => document.body.classList.remove("nav-open");
  }, [navOpen]);

  useEffect(() => {
    setNavOpen(false);
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        const input = document.querySelector<HTMLInputElement>(".search-box input");
        if (input) {
          event.preventDefault();
          input.focus();
        }
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function isActive(href: string) {
    if (href === "/") return pathname === "/";
    return pathname === href || pathname.startsWith(`${href}/`);
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Link className="brand" href="/">
          <span className="brand-mark">
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <rect x="3" y="12" width="4.2" height="8.5" rx="1.2" fill="currentColor" />
              <rect x="9.9" y="7" width="4.2" height="13.5" rx="1.2" fill="currentColor" />
              <rect x="16.8" y="2.5" width="4.2" height="18" rx="1.2" fill="currentColor" />
            </svg>
          </span>
          <span>
            <span className="brand-name">
              RCOM<span>/SDP</span>
            </span>
            <span className="brand-sub">Digital Workspace</span>
          </span>
        </Link>

        {nav.map((group, index) => (
          <div className="side-group" key={`${group.label}-${index}`}>
            {group.label ? <div className="side-label">{group.label}</div> : null}
            {group.items.map((item) =>
              item.href ? (
                <Link
                  key={item.label}
                  className={`side-link${isActive(item.href) ? " active" : ""}`}
                  href={item.href}
                >
                  <Icon name={item.icon} size={18} />
                  <span>{item.label}</span>
                </Link>
              ) : (
                <span key={item.label} className="side-link disabled" title="Planned for phase 2">
                  <Icon name={item.icon} size={18} />
                  <span>{item.label}</span>
                  <span className="nav-soon">Soon</span>
                </span>
              ),
            )}
          </div>
        ))}

        <div className="sidebar-foot">
          <div className="support-card">
            <div className="support-top">
              <span className="support-icon">
                <Icon name="helpdesk" size={17} />
              </span>
              <span>
                <strong>Need assistance?</strong>
                <small>Contact support desk</small>
              </span>
            </div>
            <span className="support-btn" aria-disabled="true" style={{ cursor: "default" }}>
              <span>Helpdesk — phase 2</span>
              <Icon name="arrow-right" size={13} />
            </span>
          </div>
          <div className="version">v0.3.0 · Next.js + Supabase</div>
        </div>
      </aside>

      <div className="app-body">
        <header className="topbar">
          <button
            className="menu-btn"
            type="button"
            aria-label="Toggle navigation"
            onClick={() => setNavOpen((open) => !open)}
          >
            <Icon name="menu" size={19} />
          </button>

          <form className="search-box" action="/search" method="get" role="search">
            <Icon name="search" size={17} />
            <input type="text" name="q" placeholder="Search anything…" aria-label="Search" />
            <span className="search-kbd">⌘ K</span>
          </form>

          <div className="topbar-right">
            <Link className="icon-btn" href="/notifications" title="Notifications" aria-label="Notifications">
              <Icon name="bell" size={19} />
              {unread > 0 ? <span className="dot">{unread > 9 ? "9+" : unread}</span> : null}
            </Link>
            <span className="topbar-divider" />
            <details
              className="user-chip"
              open={menuOpen}
              onToggle={(event) => setMenuOpen(event.currentTarget.open)}
            >
              <summary>
                <span className="avatar">{initials(user.name)}</span>
                <span className="user-meta">
                  <strong>{user.name}</strong>
                  <span>{user.role}</span>
                </span>
                <Icon name="chevron-down" size={15} className="chev" />
              </summary>
              <div className="user-menu">
                <div className="menu-head">
                  <strong>{user.name}</strong>
                  <span>{user.email}</span>
                </div>
                <Link href="/notifications">
                  <Icon name="bell" size={15} /> Notifications
                </Link>
                {user.departmentCode ? (
                  <span className="menu-static">
                    <Icon name="building" size={15} /> {user.departmentCode}
                  </span>
                ) : null}
                <form method="post" action="/auth/signout">
                  <button className="danger" type="submit">
                    <Icon name="logout" size={15} /> Sign out
                  </button>
                </form>
              </div>
            </details>
          </div>
        </header>

        <main className="app-main">{children}</main>
      </div>
    </div>
  );
}
