import React, { useState } from "react";
import { Link, useLocation } from "wouter";
import {
  Scissors,
  ChevronRight,
  CreditCard,
  BadgeDollarSign,
  Settings as SettingsIcon,
  LayoutDashboard,
  List,
  Users,
  UserRound,
  Star,
  LogOut,
  Menu,
  Activity,
  RefreshCw,
  Instagram,
  ShieldCheck,
} from "lucide-react";
import { NotificationBell } from "./NotificationBell";
import { useGetSettings } from "@workspace/api-client-react";
import { useAuth } from "../context/AuthContext";
import { useIsMobile } from "../hooks/use-mobile";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "./ui/sheet";

type NavItem = {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string; style?: React.CSSProperties }>;
  external?: boolean;
};

const NAV_ITEMS: NavItem[] = [
  { href: "/dashboard", label: "Visão Geral", icon: LayoutDashboard },
  { href: "/appointments", label: "Agendamentos", icon: List },
  { href: "/clients", label: "Clientes", icon: UserRound },
  { href: "/loyalty", label: "Pontos", icon: Star },
  { href: "/services", label: "Serviços", icon: Scissors },
  { href: "/barbers", label: "Barbeiros", icon: Users },
  { href: "/financial", label: "Financeiro", icon: CreditCard },
  { href: "/subscription", label: "Assinatura", icon: BadgeDollarSign },
  { href: "/settings", label: "Configurações", icon: SettingsIcon },
  { href: "https://www.instagram.com/mc_softwares/", label: "Suporte", icon: Instagram, external: true },
];

const ADMIN_NAV_ITEM: NavItem = {
  href: "/admin",
  label: "Administração",
  icon: ShieldCheck,
};

function NavLinks({
  location,
  onNavigate,
  mobileAppStyle = false,
  onLogout,
}: {
  location: string;
  onNavigate?: () => void;
  mobileAppStyle?: boolean;
  onLogout?: () => void;
}) {
  const { user } = useAuth();
  const itemClass = mobileAppStyle
    ? "flex min-h-[46px] w-full items-center gap-2.5 rounded-lg border-2 border-transparent px-2.5 py-2.5 text-[13px] transition-colors"
    : "flex items-center gap-3 px-3 py-2.5 rounded-md text-sm transition-colors w-full";
  const navItems = user?.isSystemAdmin
    ? [...NAV_ITEMS, ADMIN_NAV_ITEM]
    : NAV_ITEMS;

  const hoverOn = (e: React.MouseEvent) => {
    (e.currentTarget as HTMLElement).style.backgroundColor = "hsl(var(--sidebar-accent))";
    (e.currentTarget as HTMLElement).style.color = "hsl(var(--sidebar-foreground))";
  };
  const hoverOff = (e: React.MouseEvent, isActive: boolean) => {
    (e.currentTarget as HTMLElement).style.backgroundColor = "";
    (e.currentTarget as HTMLElement).style.color = isActive
      ? "hsl(var(--sidebar-primary-foreground))"
      : "hsl(var(--sidebar-foreground) / 0.65)";
  };

  return (
    <nav
      className={
        mobileAppStyle
          ? "flex-1 overflow-y-auto space-y-0.5 px-2 pt-2"
          : "flex-1 overflow-y-auto py-3 px-3 space-y-0.5"
      }
    >
      {navItems.map((item) => {
        const href = item.href;
        const isActive = !item.external && (
          location === item.href ||
          (item.href !== "/" && location.startsWith(item.href))
        );
        const activeStyle = mobileAppStyle
          ? {
              backgroundColor: "#c9a84c",
              borderColor: "transparent",
              color: "#0f0f0f",
              fontWeight: 700,
            }
          : {
              backgroundColor: "hsl(var(--sidebar-primary))",
              color: "hsl(var(--sidebar-primary-foreground))",
              fontWeight: 500 as const,
            };
        const inactiveStyle = {
          color: mobileAppStyle ? "#aaa" : "hsl(var(--sidebar-foreground) / 0.65)",
        };

        if (item.external) {
          return (
            <a
              key={item.href}
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className={itemClass}
              style={inactiveStyle}
              onClick={onNavigate}
              onMouseEnter={mobileAppStyle ? undefined : hoverOn}
              onMouseLeave={mobileAppStyle ? undefined : (e) => hoverOff(e, false)}
            >
              <item.icon className={mobileAppStyle ? "h-[18px] w-[18px] flex-shrink-0" : "h-4 w-4 flex-shrink-0"} />
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
            </a>
          );
        }

        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            className={itemClass}
            style={isActive ? activeStyle : inactiveStyle}
            onMouseEnter={mobileAppStyle ? undefined : (e) => { if (!isActive) hoverOn(e); }}
            onMouseLeave={mobileAppStyle ? undefined : (e) => { if (!isActive) hoverOff(e, false); }}
          >
            <item.icon className={mobileAppStyle ? "h-[18px] w-[18px] flex-shrink-0" : "h-4 w-4 flex-shrink-0"} />
            <span className="min-w-0 flex-1 truncate">{item.label}</span>
            {mobileAppStyle && isActive && (
              <span className="h-1.5 w-1.5 flex-shrink-0 rounded-full bg-[#0f0f0f]/50" />
            )}
          </Link>
        );
      })}

      {mobileAppStyle && onLogout && (
        <button
          type="button"
          onClick={() => void onLogout()}
          title="Sair da conta"
          aria-label="Sair da conta"
          data-testid="mobile-web-dashboard-logout"
          className="mt-3 flex w-full items-center gap-[11px] rounded-xl border px-[11px] py-2.5 text-left transition-colors active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400/50"
          style={{ borderColor: "#563039", backgroundColor: "#211316" }}
        >
          <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-[9px] bg-[#3a1b21]">
            <LogOut className="h-[17px] w-[17px] text-[#ff9c9f]" />
          </span>
          <span className="flex-1 text-sm font-bold text-[#f2c3c6]">Sair da conta</span>
          <ChevronRight className="h-4 w-4 flex-shrink-0 text-[#a26d73]" />
        </button>
      )}
    </nav>
  );
}

function UserFooter({
  ownerName,
  barbershopName,
  initials,
  onLogout,
}: {
  ownerName: string;
  barbershopName: string;
  initials: string;
  onLogout: () => void;
}) {
  return (
    <div className="border-t" style={{ borderColor: "hsl(var(--sidebar-border))" }}>
      <div className="p-4 flex items-center gap-3">
        <div
          className="h-8 w-8 rounded-full flex items-center justify-center text-sm font-semibold flex-shrink-0"
          style={{
            backgroundColor: "hsl(var(--sidebar-primary) / 0.2)",
            color: "hsl(var(--sidebar-primary))",
          }}
        >
          {initials}
        </div>
        <div className="flex flex-col min-w-0 flex-1">
          <span
            className="text-sm font-medium truncate"
            style={{ color: "hsl(var(--sidebar-foreground))" }}
          >
            {ownerName}
          </span>
          <span
            className="text-xs truncate"
            style={{ color: "hsl(var(--sidebar-foreground) / 0.45)" }}
          >
            {barbershopName}
          </span>
        </div>
        <button
          type="button"
          onClick={onLogout}
          title="Sair da conta"
          aria-label="Sair da conta"
          className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl border border-red-500/25 bg-red-500/10 text-red-300 transition-all duration-200 hover:border-red-400/50 hover:bg-red-500/15 hover:text-red-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400/50 active:scale-95"
        >
          <LogOut className="h-[18px] w-[18px]" />
        </button>
      </div>
    </div>
  );
}

function SidebarContent({ barbershopName }: { barbershopName: string }) {
  const [location] = useLocation();
  return (
    <>
      <div
        className="h-14 flex items-center justify-between px-5 border-b flex-shrink-0"
        style={{ borderColor: "hsl(var(--sidebar-border))" }}
      >
        <div className="flex items-center gap-2">
          <Scissors className="h-5 w-5" style={{ color: "hsl(var(--sidebar-primary))" }} />
          <span
            className="font-semibold text-base tracking-tight"
            style={{ color: "hsl(var(--sidebar-foreground))" }}
          >
            {barbershopName}
          </span>
        </div>
        <button
          onClick={() => window.location.reload()}
          title="Atualizar página"
          className="rounded-md p-1.5 transition-colors"
          style={{ color: "hsl(var(--sidebar-foreground) / 0.45)" }}
          onMouseEnter={(e) => {
            (e.currentTarget as HTMLElement).style.backgroundColor = "hsl(var(--sidebar-accent))";
            (e.currentTarget as HTMLElement).style.color = "hsl(var(--sidebar-foreground))";
          }}
          onMouseLeave={(e) => {
            (e.currentTarget as HTMLElement).style.backgroundColor = "";
            (e.currentTarget as HTMLElement).style.color = "hsl(var(--sidebar-foreground) / 0.45)";
          }}
        >
          <RefreshCw className="h-4 w-4" />
        </button>
        <NotificationBell />
      </div>
      <NavLinks location={location} />
    </>
  );
}

export function Sidebar({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();
  const [, setLocation] = useLocation();
  const isMobile = useIsMobile();
  const [drawerOpen, setDrawerOpen] = useState(false);

  // When embedded inside the native AgendaPlay app, the native sidebar handles
  // all navigation — render only the page content, no web header/sidebar.
  const isAppEmbedded =
    typeof window !== "undefined" &&
    (!!(window as any).__AGENDAPLAY_MOBILE__ ||
      window.location.search.includes("view=mobile"));

  if (isAppEmbedded) {
    return (
      <div className="relative flex flex-col h-screen w-full bg-background text-foreground">
        <div className="fixed right-3 top-3 z-[60]">
          <NotificationBell />
        </div>
        <main className="flex-1 flex flex-col overflow-hidden">{children}</main>
      </div>
    );
  }

  const { data: settings } = useGetSettings(undefined, { query: { queryKey: ["settings"] } });
  const { user, logout } = useAuth();

  const ownerName = user?.ownerName || settings?.ownerName || "Barbeiro";
  const barbershopName = user?.barbershopName || settings?.barbershopName || "Barbearia";
  const initials = ownerName
    .split(" ")
    .slice(0, 2)
    .map((n: string) => n.charAt(0).toUpperCase())
    .join("");

  const handleLogout = async () => {
    setDrawerOpen(false);
    await logout();
    setLocation("/login");
  };

  const footerProps = {
    ownerName,
    barbershopName,
    initials,
    onLogout: handleLogout,
  };

  // The subscription checkout is intentionally a focused mobile screen.
  // Do not show the panel header/menu over it when this route is ever rendered
  // inside the authenticated shell (for example from the mobile WebView).
  const isSubscriptionPage = location === "/subscribe";

  // Desktop: fixed sidebar
  if (!isMobile) {
    return (
      <div className="flex h-screen w-full bg-background text-foreground">
        <aside
          className="w-60 flex-shrink-0 flex flex-col"
          style={{
            backgroundColor: "hsl(var(--sidebar))",
            borderRight: "1px solid hsl(var(--sidebar-border))",
          }}
        >
          <SidebarContent barbershopName={barbershopName} />
          <UserFooter {...footerProps} />
        </aside>
        <main className="flex-1 flex flex-col overflow-hidden">{children}</main>
      </div>
    );
  }

  // Mobile: top bar + drawer
  if (isSubscriptionPage) {
    return (
      <div className="flex flex-col h-screen w-full bg-background text-foreground">
        <main className="flex-1 flex flex-col overflow-hidden">{children}</main>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-screen w-full bg-background text-foreground">
      <header
        className="h-14 flex items-center justify-between px-4 flex-shrink-0"
        style={{
          backgroundColor: "hsl(var(--sidebar))",
          borderBottom: "1px solid hsl(var(--sidebar-border))",
        }}
      >
        <div className="flex items-center gap-2">
          <Scissors className="h-5 w-5" style={{ color: "hsl(var(--sidebar-primary))" }} />
          <span
            className="font-semibold text-base tracking-tight"
            style={{ color: "hsl(var(--sidebar-foreground))" }}
          >
            {barbershopName}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <NotificationBell />
          <button
            onClick={() => window.location.reload()}
            title="Atualizar página"
            className="rounded-md p-2 transition-colors"
            style={{ color: "hsl(var(--sidebar-foreground) / 0.55)" }}
          >
            <RefreshCw className="h-4 w-4" />
          </button>
          <button
            onClick={() => setDrawerOpen(true)}
            className="rounded-md p-2 transition-colors"
            style={{ color: "hsl(var(--sidebar-foreground))" }}
          >
            <Menu className="h-5 w-5" />
          </button>
        </div>
      </header>

      <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
        <SheetContent
          side="left"
          className="flex w-[210px] max-w-[85vw] flex-col p-0"
          overlayClassName="bg-black/50"
          closeButtonClassName="right-3 top-3 flex h-8 w-8 items-center justify-center rounded-lg bg-[#1a1a1a] p-0 text-[#aaa] opacity-100 hover:bg-[#252525] hover:text-white"
          style={{
            backgroundColor: "#0f0f0f",
            borderRight: "1px solid #1a1a1a",
          }}
        >
          <SheetHeader className="h-[52px] flex flex-row items-center justify-between space-y-0 px-[14px] border-b flex-shrink-0" style={{ borderColor: "#1a1a1a" }}>
            <SheetTitle
              className="flex min-w-0 items-center gap-2 font-bold text-[15px] tracking-tight"
              style={{ color: "#f5f5f5" }}
            >
              <Scissors className="h-5 w-5 flex-shrink-0" style={{ color: "#c9a84c" }} />
              <span className="truncate">{barbershopName}</span>
            </SheetTitle>
          </SheetHeader>

          <NavLinks
            location={location}
            onNavigate={() => setDrawerOpen(false)}
            mobileAppStyle
            onLogout={handleLogout}
          />
        </SheetContent>
      </Sheet>

      <main className="flex-1 flex flex-col overflow-hidden">{children}</main>
    </div>
  );
}
