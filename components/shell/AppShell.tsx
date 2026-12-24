'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  LayoutDashboard,
  Upload,
  Users,
  ListChecks,
  AudioLines,
  Wallet,
  KanbanSquare,
  CalendarClock,
  MessageCircleQuestion,
  PhoneCall,
  PhoneIncoming,
  LogOut,
  Menu,
  X,
  Radio,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import { cn, initials } from '@/lib/utils';
import type { Profile } from '@/lib/types';

const NAV = {
  admin: [
    { href: '/admin', label: 'Overview', icon: LayoutDashboard },
    { href: '/admin/leads', label: 'Leads', icon: ListChecks },
    { href: '/admin/pipeline', label: 'Pipeline', icon: KanbanSquare },
    { href: '/admin/upload', label: 'Bulk Upload', icon: Upload },
    { href: '/admin/reps', label: 'Sales Reps', icon: Users },
    { href: '/admin/recordings', label: 'Call Audit', icon: AudioLines },
    { href: '/admin/incoming', label: 'Incoming', icon: PhoneIncoming },
    { href: '/admin/money-tracker', label: 'Money Tracker', icon: Wallet },
    { href: '/admin/faqs', label: 'Common Questions', icon: MessageCircleQuestion },
  ],
  sales: [
    { href: '/dialer', label: 'Dialer', icon: PhoneCall },
    { href: '/dialer/leads', label: 'My Leads', icon: ListChecks },
    { href: '/dialer/pipeline', label: 'Pipeline', icon: KanbanSquare },
    { href: '/dialer/callbacks', label: 'Callbacks', icon: CalendarClock },
    { href: '/dialer/recordings', label: 'My Recordings', icon: AudioLines },
    { href: '/dialer/faqs', label: 'Common Questions', icon: MessageCircleQuestion },
  ],
} as const;

const STORAGE_KEY = 'syncra.sidebar.collapsed';

/** Hover label shown next to icons when the sidebar is collapsed. */
function RailTooltip({ children }: { children: React.ReactNode }) {
  return (
    <span
      role="tooltip"
      className="pointer-events-none absolute left-full top-1/2 z-50 ml-3 -translate-y-1/2 translate-x-1 whitespace-nowrap rounded-lg border border-white/[0.08] bg-[#11151c] px-2.5 py-1.5 text-xs font-medium text-slate-100 opacity-0 shadow-popover transition-all duration-150 group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:translate-x-0 group-focus-visible:opacity-100"
    >
      {children}
    </span>
  );
}

export function AppShell({ profile, children }: { profile: Profile; children: React.ReactNode }) {
  const pathname = usePathname();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const items = NAV[profile.role];

  // Restore the persisted sidebar state after hydration.
  useEffect(() => {
    try {
      setCollapsed(window.localStorage.getItem(STORAGE_KEY) === '1');
    } catch {
      /* storage unavailable */
    }
  }, []);

  const toggleCollapsed = () =>
    setCollapsed((c) => {
      const next = !c;
      try {
        window.localStorage.setItem(STORAGE_KEY, next ? '1' : '0');
      } catch {
        /* ignore */
      }
      return next;
    });

  // Close the mobile drawer on navigation and on Escape.
  useEffect(() => setDrawerOpen(false), [pathname]);
  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setDrawerOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawerOpen]);

  const isActive = (href: string) =>
    href === '/admin' || href === '/dialer' ? pathname === href : pathname.startsWith(href);

  /** `rail` = icon-only desktop mode. The mobile drawer is always rendered expanded. */
  const renderNav = (rail: boolean) => (
    <nav aria-label="Main" className="flex flex-1 flex-col gap-0.5">
      {items.map(({ href, label, icon: Icon }) => {
        const active = isActive(href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? 'page' : undefined}
            aria-label={rail ? label : undefined}
            className={cn(
              'group relative flex h-9 items-center rounded-lg text-[13px] font-medium outline-none transition-colors duration-150',
              'focus-visible:ring-2 focus-visible:ring-neon-cyan/40',
              rail ? 'justify-center' : 'gap-3 px-3',
              active ? 'bg-white/[0.06] text-white' : 'text-slate-400 hover:bg-white/[0.04] hover:text-slate-100',
            )}
          >
            <span
              aria-hidden
              className={cn(
                'absolute -left-3 top-1/2 h-4 w-[3px] -translate-y-1/2 rounded-r-full bg-neon-cyan transition-all duration-200',
                active ? 'opacity-100' : 'h-2 opacity-0',
              )}
            />
            <Icon className={cn('h-4 w-4 shrink-0 transition-colors', active ? 'text-neon-cyan' : 'text-slate-500 group-hover:text-slate-300')} />
            {!rail && <span className="truncate">{label}</span>}
            {rail && <RailTooltip>{label}</RailTooltip>}
          </Link>
        );
      })}
    </nav>
  );

  const renderUser = (rail: boolean) => (
    <div className="border-t hairline pt-3">
      <div className={cn('flex items-center gap-2.5', rail ? 'flex-col' : 'px-1')}>
        <div
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/[0.07] text-[11px] font-semibold text-slate-100 ring-1 ring-white/10"
          title={rail ? `${profile.full_name ?? profile.email} · ${profile.role}` : undefined}
        >
          {initials(profile.full_name ?? profile.email)}
        </div>
        {!rail && (
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-medium leading-tight text-slate-100">{profile.full_name ?? profile.email}</p>
            <p className="truncate text-[11px] capitalize leading-tight text-slate-500">{profile.role}</p>
          </div>
        )}
        <form action="/auth/signout" method="post" className={cn(rail && 'group relative')}>
          <button
            type="submit"
            className="rounded-lg p-2 text-slate-500 outline-none transition-colors hover:bg-white/[0.05] hover:text-neon-rose focus-visible:ring-2 focus-visible:ring-neon-cyan/40"
            title={rail ? undefined : 'Sign out'}
            aria-label="Sign out"
          >
            <LogOut className="h-4 w-4" />
          </button>
          {rail && <RailTooltip>Sign out</RailTooltip>}
        </form>
      </div>
    </div>
  );

  const brand = (rail: boolean) => (
    <Link
      href="/"
      aria-label="Syncra CRM home"
      className={cn('flex h-9 items-center gap-2.5 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-neon-cyan/40', rail ? 'justify-center' : 'px-1.5')}
    >
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-neon-cyan/10 ring-1 ring-neon-cyan/25">
        <Radio className="h-3.5 w-3.5 text-neon-cyan" />
      </span>
      {!rail && (
        <span className="text-[15px] font-semibold tracking-tight text-white">
          Syncra <span className="font-medium text-slate-500">CRM</span>
        </span>
      )}
    </Link>
  );

  return (
    <div className={cn('min-h-screen transition-[padding] duration-200 ease-out', collapsed ? 'lg:pl-[68px]' : 'lg:pl-60')}>
      {/* Desktop sidebar */}
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-40 hidden flex-col gap-5 border-r hairline bg-ink-900 p-3 transition-[width] duration-200 ease-out lg:flex',
          collapsed ? 'w-[68px]' : 'w-60',
        )}
      >
        {brand(collapsed)}
        {renderNav(collapsed)}
        <button
          type="button"
          onClick={toggleCollapsed}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-expanded={!collapsed}
          className={cn(
            'group relative flex h-9 items-center rounded-lg text-[13px] text-slate-500 outline-none transition-colors hover:bg-white/[0.04] hover:text-slate-200 focus-visible:ring-2 focus-visible:ring-neon-cyan/40',
            collapsed ? 'justify-center' : 'gap-3 px-3',
          )}
        >
          {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          {!collapsed && <span>Collapse</span>}
          {collapsed && <RailTooltip>Expand</RailTooltip>}
        </button>
        {renderUser(collapsed)}
      </aside>

      {/* Mobile top bar */}
      <header className="sticky top-0 z-40 flex items-center justify-between border-b hairline bg-ink-900/95 px-4 py-2.5 backdrop-blur lg:hidden">
        {brand(false)}
        <button
          onClick={() => setDrawerOpen(true)}
          className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-white/[0.05] hover:text-white"
          aria-label="Open menu"
          aria-expanded={drawerOpen}
        >
          <Menu className="h-5 w-5" />
        </button>
      </header>

      {/* Mobile drawer (always mounted so it can transition) */}
      <div
        className={cn(
          'fixed inset-0 z-50 transition-[visibility] duration-200 lg:hidden',
          drawerOpen ? 'visible pointer-events-auto' : 'invisible pointer-events-none',
        )}
        aria-hidden={!drawerOpen}
      >
        <div
          className={cn('absolute inset-0 bg-black/60 transition-opacity duration-200', drawerOpen ? 'opacity-100' : 'opacity-0')}
          onClick={() => setDrawerOpen(false)}
        />
        <aside
          className={cn(
            'absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col gap-5 border-r hairline bg-ink-900 p-3 transition-transform duration-200 ease-out',
            drawerOpen ? 'translate-x-0' : '-translate-x-full',
          )}
        >
          <div className="flex items-center justify-between">
            {brand(false)}
            <button
              onClick={() => setDrawerOpen(false)}
              className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-white/[0.05] hover:text-white"
              aria-label="Close menu"
              tabIndex={drawerOpen ? 0 : -1}
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          {renderNav(false)}
          {renderUser(false)}
        </aside>
      </div>

      <main className="mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</main>
    </div>
  );
}
