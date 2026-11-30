import {
  BadgeDollarSign,
  Bell,
  ChevronRight,
  CreditCard,
  Instagram,
  LayoutDashboard,
  List,
  LogOut,
  RefreshCw,
  Scissors,
  Settings,
  Star,
  UserRound,
  Users,
  X,
} from "lucide-react";

const NAV_ITEMS = [
  { href: "/dashboard", label: "Visão Geral", icon: LayoutDashboard },
  { href: "/appointments", label: "Agendamentos", icon: List },
  { href: "/clients", label: "Clientes", icon: UserRound },
  { href: "/loyalty", label: "Pontos", icon: Star },
  { href: "/services", label: "Serviços", icon: Scissors },
  { href: "/barbers", label: "Barbeiros", icon: Users },
  { href: "/financial", label: "Financeiro", icon: CreditCard },
  { href: "/subscription", label: "Assinatura", icon: BadgeDollarSign },
  { href: "/settings", label: "Configurações", icon: Settings },
  { href: "https://www.instagram.com/mc_softwares/", label: "Suporte", icon: Instagram },
];

type SidebarPreviewProps = {
  variant: "current" | "app";
};

export function SidebarPreview({ variant }: SidebarPreviewProps) {
  const isApp = variant === "app";

  return (
    <div
      className="relative flex h-screen min-h-[720px] w-full overflow-hidden font-sans text-white"
      style={{ backgroundColor: "#0c0c0c" }}
    >
      <main className="absolute inset-0">
        <div className="flex h-[52px] items-center justify-between border-b px-4" style={{ borderColor: "#1a1a1a" }}>
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Scissors className="h-5 w-5" style={{ color: "#c9a84c" }} />
            Barbearia Skinna
          </div>
          <div className="flex items-center gap-4 text-white/50">
            <Bell className="h-4 w-4" />
            <RefreshCw className="h-4 w-4" />
          </div>
        </div>
        <div className="space-y-5 p-5 opacity-70">
          <div>
            <h1 className="text-xl font-bold">Agendamentos</h1>
            <p className="mt-1 text-sm text-white/60">Gerencie a agenda do período selecionado.</p>
          </div>
          <div className="h-24 rounded-xl border border-white/10 bg-white/[0.03]" />
          <div className="h-56 rounded-xl border border-white/10 bg-white/[0.03]" />
        </div>
      </main>

      <div className="absolute inset-0 z-[1] bg-black/55" />

      <aside
        className={`relative z-10 flex h-[calc(100dvh-24px)] min-h-[696px] shrink-0 flex-col border-r ${
          isApp ? "w-[210px]" : "w-64"
        }`}
        style={{
          backgroundColor: isApp ? "#0f0f0f" : "hsl(var(--sidebar))",
          borderColor: "#1a1a1a",
        }}
      >
        <header
          className={`flex h-[52px] shrink-0 items-center border-b ${
            isApp ? "gap-2.5 px-[14px]" : "justify-between gap-2 px-5"
          }`}
          style={{ borderColor: "#1a1a1a" }}
        >
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <Scissors className="h-5 w-5 shrink-0" style={{ color: "#c9a84c" }} />
            <span className="truncate text-[15px] font-bold tracking-tight">Barbearia Skinna</span>
          </div>
          <button
            type="button"
            aria-label="Fechar menu"
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
              isApp ? "bg-[#1a1a1a] text-[#aaa]" : "text-white/60"
            }`}
          >
            <X className="h-5 w-5" />
          </button>
        </header>

        <nav className={`flex-1 overflow-y-auto ${isApp ? "px-2 pt-2" : "space-y-0.5 px-3 py-3"}`}>
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = item.href === "/appointments";
            return (
              <a
                key={item.href}
                href="#"
                onClick={(event) => event.preventDefault()}
                className={`flex w-full items-center text-sm transition-colors ${
                  isApp
                    ? "mb-0.5 min-h-[46px] gap-2.5 rounded-lg border-2 border-transparent px-2.5 py-2.5"
                    : "gap-3 rounded-md px-3 py-2.5"
                }`}
                style={{
                  backgroundColor: active
                    ? isApp
                      ? "#c9a84c"
                      : "#10b981"
                    : "transparent",
                  color: active
                    ? isApp
                      ? "#0f0f0f"
                      : "#ffffff"
                    : isApp
                      ? "#aaa"
                      : "rgba(255,255,255,0.65)",
                  fontWeight: active ? (isApp ? 700 : 500) : 400,
                }}
              >
                <Icon className="h-[18px] w-[18px] shrink-0" />
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                {isApp && active && (
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#0f0f0f]/50" />
                )}
              </a>
            );
          })}

          {isApp ? (
            <button
              type="button"
              className="mt-3 flex w-full items-center gap-[11px] rounded-xl border px-[11px] py-2.5 text-left"
              style={{ borderColor: "#563039", backgroundColor: "#211316" }}
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] bg-[#3a1b21]">
                <LogOut className="h-[17px] w-[17px]" style={{ color: "#ff9c9f" }} />
              </span>
              <span className="flex-1 text-sm font-bold" style={{ color: "#f2c3c6" }}>Sair da conta</span>
              <ChevronRight className="h-4 w-4 shrink-0" style={{ color: "#a26d73" }} />
            </button>
          ) : (
            <div className="mt-3 border-t border-white/10 px-1 pt-4">
              <div className="flex items-center gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-500/20 text-sm font-semibold text-emerald-400">
                  JR
                </span>
                <div className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">José Romilson</span>
                  <span className="block truncate text-xs text-white/45">Barbearia Skinna</span>
                </div>
                <button
                  type="button"
                  aria-label="Sair da conta"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-red-500/25 bg-red-500/10 text-red-300"
                >
                  <LogOut className="h-[18px] w-[18px]" />
                </button>
              </div>
            </div>
          )}
        </nav>
      </aside>

      <div className="absolute bottom-0 left-0 right-0 z-20 flex h-6 items-center justify-center gap-14 bg-[#050505] text-white/70">
        <span className="h-3 w-3 rounded-sm border border-current" />
        <span className="h-4 w-4 rounded-full border border-current" />
        <span className="h-3 w-3 rotate-45 border-b border-l border-current" />
      </div>
    </div>
  );
}
