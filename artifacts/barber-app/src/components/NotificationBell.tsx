import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Bell, BellRing, Clock3, Scissors, Trash2 } from "lucide-react";
import {
  getListAdminNotificationsQueryKey,
  useDeleteAdminNotification,
  useListAdminNotifications,
  useMarkAdminNotificationsRead,
} from "@workspace/api-client-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useToast } from "@/hooks/use-toast";

function formatDateTime(value: string): string {
  return new Intl.DateTimeFormat("pt-BR", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Sao_Paulo",
  }).format(new Date(value));
}

export function NotificationBell({ className = "" }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const autoMarkedSignature = useRef("");
  const notificationsQuery = useListAdminNotifications({
    query: {
      queryKey: getListAdminNotificationsQueryKey(),
      refetchInterval: 15_000,
      refetchOnWindowFocus: true,
    },
  });
  const markRead = useMarkAdminNotificationsRead();
  const deleteNotification = useDeleteAdminNotification();
  const notifications = notificationsQuery.data ?? [];
  const unreadSignature = notifications
    .filter((notification) => !notification.readAt)
    .map((notification) => `${notification.id}:${notification.createdAt}`)
    .join(",");
  const unreadCount = unreadSignature ? unreadSignature.split(",").length : 0;

  useEffect(() => {
    if (!open || !unreadSignature || autoMarkedSignature.current === unreadSignature) return;
    autoMarkedSignature.current = unreadSignature;
    markRead.mutate(
      { data: {} },
      {
        onSuccess: () => {
          void queryClient.invalidateQueries({ queryKey: getListAdminNotificationsQueryKey() });
        },
        onError: () => {
          autoMarkedSignature.current = "";
        },
      },
    );
  }, [markRead, open, queryClient, unreadSignature]);

  const handleDelete = (id: number) => {
    if (!window.confirm("Remover este aviso do histórico?")) return;
    deleteNotification.mutate(
      { id },
      {
        onSuccess: () => {
          void queryClient.invalidateQueries({ queryKey: getListAdminNotificationsQueryKey() });
        },
        onError: () => {
          toast({
            variant: "destructive",
            title: "Não foi possível remover o aviso",
            description: "Tente novamente.",
          });
        },
      },
    );
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={unreadCount > 0 ? `Notificações, ${unreadCount} não lidas` : "Notificações"}
          title="Notificações"
          className={`relative rounded-md p-2 transition-colors hover:bg-white/5 ${className}`}
          style={{ color: "hsl(var(--sidebar-foreground) / 0.75)" }}
        >
          {unreadCount > 0 ? (
            <BellRing className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Bell className="h-4 w-4" aria-hidden="true" />
          )}
          {unreadCount > 0 && (
            <span className="absolute -right-0.5 -top-0.5 flex h-3.5 w-3.5 items-center justify-center">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-400 opacity-70" />
              <span className="relative h-2.5 w-2.5 rounded-full border border-background bg-red-500" />
            </span>
          )}
          {unreadCount > 0 && (
            <span className="absolute -right-2 -top-2 min-w-4 rounded-full bg-red-600 px-1 text-center text-[9px] font-bold leading-4 text-white">
              {unreadCount > 9 ? "9+" : unreadCount}
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={8}
        className="w-[min(22rem,calc(100vw-1rem))] max-h-[min(70vh,34rem)] overflow-hidden border-white/10 bg-zinc-950 p-0 text-white shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold">Notificações</h2>
            <p className="mt-0.5 text-xs text-white/55">
              Os avisos ficam aqui até serem removidos.
            </p>
          </div>
          {unreadCount > 0 && (
            <span className="rounded-full bg-red-500/15 px-2 py-1 text-[10px] font-bold text-red-300">
              {unreadCount} novo{unreadCount === 1 ? "" : "s"}
            </span>
          )}
        </div>

        <div className="max-h-[calc(min(70vh,34rem)-4.5rem)] space-y-2 overflow-y-auto p-3">
          {notificationsQuery.isPending ? (
            <p className="px-2 py-6 text-center text-sm text-white/55">Carregando avisos…</p>
          ) : notificationsQuery.isError ? (
            <p className="px-2 py-6 text-center text-sm text-red-300">
              Não foi possível carregar os avisos. Tente atualizar a página.
            </p>
          ) : notifications.length === 0 ? (
            <p className="px-2 py-6 text-center text-sm text-white/55">
              Nenhum aviso registrado.
            </p>
          ) : (
            notifications.map((notification) => (
              <article
                key={notification.id}
                className={`rounded-xl border p-3 ${
                  notification.readAt
                    ? "border-white/10 bg-white/[0.03]"
                    : notification.type === "appointment_rescheduled"
                      ? "border-amber-400/30 bg-amber-500/[0.08]"
                      : "border-red-400/30 bg-red-500/[0.08]"
                }`}
              >
                <div className="flex items-start gap-3">
                  <span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
                    notification.type === "appointment_rescheduled"
                      ? "bg-amber-500/15 text-amber-300"
                      : "bg-red-500/15 text-red-300"
                  }`}>
                    {notification.type === "appointment_rescheduled"
                      ? <Clock3 className="h-4 w-4" aria-hidden="true" />
                      : <Bell className="h-4 w-4" aria-hidden="true" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold leading-5">
                      {notification.type === "appointment_rescheduled"
                        ? `Cliente trocou o horário: ${notification.clientName}`
                        : notification.cancelledBy === "client"
                          ? `${notification.clientName} cancelou o agendamento`
                          : `A barbearia cancelou o agendamento de ${notification.clientName}`}
                    </p>
                    <p className="mt-1 flex items-start gap-1.5 text-xs leading-5 text-white/70">
                      <Scissors className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>{notification.serviceName}</span>
                    </p>
                    <p className="mt-1 flex items-start gap-1.5 text-xs leading-5 text-white/60">
                      <Clock3 className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>
                        {notification.type === "appointment_rescheduled" ? "Novo horário: " : "Horário: "}
                        {formatDateTime(notification.scheduledAt)}
                      </span>
                    </p>
                    <p className="mt-1 text-[10px] text-white/40">
                      Aviso recebido {formatDateTime(notification.createdAt)}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label="Remover aviso"
                    title="Remover do histórico"
                    disabled={deleteNotification.isPending}
                    onClick={() => handleDelete(notification.id)}
                    className="rounded-md p-1.5 text-white/45 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-40"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </article>
            ))
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
