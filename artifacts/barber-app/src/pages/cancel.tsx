import { useState, useEffect, useMemo, useRef } from "react";
import { useLocation, useRoute, useSearch } from "wouter";
import {
  useGetAppointmentByToken,
  useCancelAppointmentByToken,
  useRescheduleAppointmentByToken,
  useGetAvailability,
  getGetAppointmentByTokenQueryKey,
  getGetAvailabilityQueryKey,
  useGetSettings,
  getGetSettingsQueryKey,
  useGetLoyaltyBalance,
  getGetLoyaltyBalanceQueryKey,
  useRecoverAppointments,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Calendar as CalendarIcon, Clock, User, Scissors, CheckCircle2, XCircle, AlertTriangle, CalendarClock, Bell, BellOff, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { playRescheduled } from "@/lib/sounds";
import { buildRescheduleDays } from "./rescheduleWindow";

const AMBER = "hsl(38 88% 55%)";
const AMBER_SOFT = "hsl(38 88% 55% / 0.15)";

function getPendingTokenStorages(): Storage[] {
  const storages: Storage[] = [];
  try {
    storages.push(localStorage);
  } catch {
    // Safari private browsing may deny local storage.
  }
  try {
    storages.push(sessionStorage);
  } catch {
    // Keep working if session storage is also unavailable.
  }
  return storages;
}

function removePendingAppointmentToken(tokensKey: string, legacyKey: string, token: string): void {
  for (const storage of getPendingTokenStorages()) {
    try {
      const saved = storage.getItem(tokensKey);
      const tokens = saved ? JSON.parse(saved) : [];
      if (Array.isArray(tokens)) {
        const remaining = tokens.filter((value): value is string => typeof value === "string" && value !== token);
        if (remaining.length > 0) {
          storage.setItem(tokensKey, JSON.stringify(remaining));
        } else {
          storage.removeItem(tokensKey);
        }
      }
      if (storage.getItem(legacyKey) === token) {
        storage.removeItem(legacyKey);
      }
    } catch {
      // Local storage may be unavailable; the server-side cancellation still succeeds.
    }
  }
}

function saveRecoveredAppointmentTokens(tokensKey: string, legacyKey: string, tokens: string[]): void {
  const uniqueTokens = [...new Set(tokens.filter(Boolean))];
  for (const storage of getPendingTokenStorages()) {
    let tokenListSaved = false;
    try {
      if (uniqueTokens.length > 0) {
        storage.setItem(tokensKey, JSON.stringify(uniqueTokens));
      } else {
        storage.removeItem(tokensKey);
      }
      tokenListSaved = true;
    } catch {
      // Try the other available storage.
    }
    if (tokenListSaved) {
      try {
        storage.removeItem(legacyKey);
      } catch {
        // Ignore legacy-key cleanup failures.
      }
    }
  }
}

function rememberAppointmentToken(tokensKey: string, legacyKey: string, token: string): void {
  const tokens = new Set<string>([token]);
  for (const storage of getPendingTokenStorages()) {
    try {
      const storedTokens = storage.getItem(tokensKey);
      if (storedTokens) {
        const parsed: unknown = JSON.parse(storedTokens);
        if (Array.isArray(parsed)) {
          for (const value of parsed) {
            if (typeof value === "string" && value) tokens.add(value);
          }
        }
      }
    } catch {
      // Ignore malformed token lists and check the other available storage.
    }
    try {
      const legacyToken = storage.getItem(legacyKey);
      if (legacyToken) tokens.add(legacyToken);
    } catch {
      // Continue with the other available storage.
    }
  }
  const serializedTokens = JSON.stringify([...tokens]);
  for (const storage of getPendingTokenStorages()) {
    let tokenListSaved = false;
    try {
      storage.setItem(tokensKey, serializedTokens);
      tokenListSaved = true;
    } catch {
      // Try the other available storage.
    }
    if (tokenListSaved) {
      try {
        storage.removeItem(legacyKey);
      } catch {
        // Ignore legacy-key cleanup failures.
      }
    }
  }
}

const STATUS_LABEL: Record<string, string> = {
  pending: "Confirmado",
  pending_payment: "Aguardando confirmação do Pix",
  payment_rejected: "Pagamento Pix não confirmado",
  in_progress: "Em atendimento",
  completed: "Concluído",
  cancelled: "Cancelado",
};

export default function CancelBooking() {
  const [, params] = useRoute("/agendamento/:token");
  const [, setLocation] = useLocation();
  const search = useSearch();
  const isNew = new URLSearchParams(search).get("novo") === "1";
  const openedFromChooser = new URLSearchParams(search).get("fromChooser") === "1";
  const chooserActionValue = new URLSearchParams(search).get("action");
  const chooserAction = chooserActionValue === "cancel" || chooserActionValue === "reschedule"
    ? chooserActionValue
    : null;
  const token = params?.token ?? "";
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [reschedOpen, setReschedOpen] = useState(false);
  const [childModal, setChildModal] = useState(false);
  const [childName, setChildName] = useState("");
  const [childLastName, setChildLastName] = useState("");
  const [pushState, setPushState] = useState<"unknown" | "denied" | "subscribed" | "idle">("unknown");
  const [reminderBanner, setReminderBanner] = useState(false);
  const [cancelRedirectSeconds, setCancelRedirectSeconds] = useState<number | null>(null);
  const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");
  // Gate: client must interact with the notification prompt before seeing details
  const [notifGatePassed, setNotifGatePassed] = useState<boolean>(() => {
    try { return localStorage.getItem(`notif_gate_${params?.token ?? ""}`) === "1"; } catch { return false; }
  });
  const [reschedDate, setReschedDate] = useState<string>(""); // YYYY-MM-DD
  const [reschedTime, setReschedTime] = useState<string>(""); // HH:MM
  const [checkingRelatedAppointments, setCheckingRelatedAppointments] = useState(false);
  const [relatedAppointmentCount, setRelatedAppointmentCount] = useState<number | null>(null);
  const checkedRelatedAppointmentsFor = useRef<string | null>(null);
  const handledChooserActionFor = useRef<string | null>(null);

  const urlShopId = new URLSearchParams(window.location.search).get("shopId") ?? undefined;

  const { data: appointment, isLoading, isError } = useGetAppointmentByToken(token, {
    query: {
      queryKey: getGetAppointmentByTokenQueryKey(token),
      enabled: !!token,
      refetchInterval: (query) => {
        const status = query.state.data?.status;
        return status === "cancelled" || status === "completed" || status === "no_show"
          ? false
          : 5_000;
      },
    },
  });
  // Older appointment links may not include shopId. The token response still
  // carries the appointment owner's userId, which is the shop identifier.
  const shopId = urlShopId ?? appointment?.userId ?? undefined;
  const tokensStorageKey = `barber_pending_tokens_${shopId ?? "admin"}`;
  const legacyStorageKey = `barber_pending_token_${shopId ?? "admin"}`;
  const loyaltyPhone = appointment?.notes?.match(/Tel:\s*([^.]+)/)?.[1]?.replace(/\D/g, "") ?? "";
  useEffect(() => {
    if (!appointment?.cancelToken) return;
    rememberAppointmentToken(tokensStorageKey, legacyStorageKey, appointment.cancelToken);
  }, [appointment?.cancelToken, legacyStorageKey, tokensStorageKey]);

  const loyaltyQueryParams = {
    ...(shopId ? { shopId } : {}),
    phone: loyaltyPhone,
  };
  const { data: loyaltyBalance, isLoading: loyaltyBalanceLoading } = useGetLoyaltyBalance(
    loyaltyQueryParams,
    {
      query: {
        queryKey: getGetLoyaltyBalanceQueryKey(loyaltyQueryParams),
        enabled: Boolean(shopId) && loyaltyPhone.length >= 8,
      },
    },
  );

  // Check appointment time and show reminder banner when 15 min left
  useEffect(() => {
    if (!appointment || appointment.status === "cancelled" || appointment.status === "no_show" || appointment.status === "in_progress" || appointment.status === "completed") return;
    const check = () => {
      const apptTime = new Date(appointment.scheduledAt).getTime();
      const diffMin = (apptTime - Date.now()) / 60000;
      if (diffMin <= 15 && diffMin > -5) {
        setReminderBanner(true);
      }
    };
    check();
    const id = setInterval(check, 60_000);
    return () => clearInterval(id);
  }, [appointment?.scheduledAt, appointment?.status]);

  // Ping the server every minute to trigger push reminders (autoscale-safe)
  useEffect(() => {
    const ping = () => {
      fetch(`${BASE}/api/push/trigger-reminders`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shopId: shopId ?? undefined }),
      }).catch(() => {});
    };
    ping();
    const id = setInterval(ping, 60_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
      setPushState("denied");
      return;
    }
    if (Notification.permission === "denied") { setPushState("denied"); return; }
    navigator.serviceWorker.register("/sw.js").then((reg) => {
      return reg.pushManager.getSubscription().then((sub) => {
        setPushState(sub ? "subscribed" : "idle");
      });
    }).catch(() => setPushState("denied"));
  }, []);

  useEffect(() => {
    if (cancelRedirectSeconds === null) return;

    const redirectToNewBooking = () => {
      const shopParam = shopId ? `shopId=${encodeURIComponent(shopId)}` : "";
      const newBookingParam = openedFromChooser ? "" : "novo=1";
      const query = [shopParam, newBookingParam].filter(Boolean).join("&");
      const bookingUrl = query ? `/booking?${query}` : "/booking";
      window.location.href = bookingUrl;
    };

    const timeout = window.setTimeout(() => {
      if (cancelRedirectSeconds <= 1) {
        redirectToNewBooking();
      } else {
        setCancelRedirectSeconds((seconds) => seconds === null ? null : seconds - 1);
      }
    }, 1000);

    return () => window.clearTimeout(timeout);
  }, [cancelRedirectSeconds, openedFromChooser, shopId]);

  const passGate = () => {
    try { localStorage.setItem(`notif_gate_${token}`, "1"); } catch { /* ignore */ }
    setNotifGatePassed(true);
  };

  const handleEnableNotifications = async (fromGate = false) => {
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") { setPushState("denied"); if (fromGate) passGate(); return; }
      const keyRes = await fetch(`${BASE}/api/push/vapid-public-key`);
      const { key } = await keyRes.json();
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(key),
      });
      const json = sub.toJSON();
      if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) { if (fromGate) passGate(); return; }
      await fetch(`${BASE}/api/push/subscribe`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cancelToken: token,
          scheduledAt: appointment?.scheduledAt ?? "",
          endpoint: json.endpoint,
          p256dh: json.keys.p256dh,
          auth: json.keys.auth,
        }),
      });
      await fetch(`${BASE}/api/push/reengagement-subscribe`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cancelToken: token,
          endpoint: json.endpoint,
          p256dh: json.keys.p256dh,
          auth: json.keys.auth,
        }),
      });
      setPushState("subscribed");
      if (fromGate) passGate();
    } catch { setPushState("idle"); if (fromGate) passGate(); }
  };

  function urlBase64ToUint8Array(base64String: string) {
    const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
    const rawData = atob(base64);
    return Uint8Array.from([...rawData].map((c) => c.charCodeAt(0)));
  }
  const { data: settings } = useGetSettings(
    shopId ? { shopId } : undefined,
    { query: { queryKey: getGetSettingsQueryKey(shopId ? { shopId } : undefined) } }
  );
  const cancelMut = useCancelAppointmentByToken();
  const rescheduleMut = useRescheduleAppointmentByToken();
  const recoverAppointments = useRecoverAppointments();

  const handleRecoverOtherAppointments = () => {
    if (!shopId || loyaltyPhone.length < 10 || !token) return;
    setErrorMsg(null);
    recoverAppointments.mutate(
      { data: { shopId, phone: loyaltyPhone, verificationToken: token } },
      {
        onSuccess: (appointments) => {
          const tokens = appointments
            .map((recoveredAppointment) => recoveredAppointment.cancelToken)
            .filter((recoveredToken): recoveredToken is string => Boolean(recoveredToken));
          setRelatedAppointmentCount(tokens.length);
          if (tokens.length <= 1) {
            setErrorMsg("Não encontramos outros agendamentos ativos.");
            return;
          }
          saveRecoveredAppointmentTokens(tokensStorageKey, legacyStorageKey, tokens);
          setLocation(`/booking?shopId=${encodeURIComponent(shopId)}`);
        },
        onError: () => {
          setErrorMsg("Não foi possível recuperar seus agendamentos agora.");
        },
      },
    );
  };

  useEffect(() => {
    const canCheckRelatedAppointments =
      Boolean(appointment?.cancelToken) &&
      Boolean(shopId) &&
      loyaltyPhone.length >= 10 &&
      !openedFromChooser &&
      !["cancelled", "payment_rejected", "completed", "no_show"].includes(appointment?.status ?? "");
    if (
      !canCheckRelatedAppointments ||
      !appointment?.cancelToken ||
      !shopId ||
      checkedRelatedAppointmentsFor.current === token
    ) {
      return;
    }

    checkedRelatedAppointmentsFor.current = token;
    setCheckingRelatedAppointments(true);
    recoverAppointments.mutate(
      { data: { shopId, phone: loyaltyPhone, verificationToken: appointment.cancelToken } },
      {
        onSuccess: (recovered) => {
          const recoveredTokens = recovered
            .map((item) => item.cancelToken)
            .filter((value): value is string => Boolean(value));
          setRelatedAppointmentCount(recoveredTokens.length);
          if (recoveredTokens.length > 1) {
            saveRecoveredAppointmentTokens(tokensStorageKey, legacyStorageKey, recoveredTokens);
            setLocation(`/booking?shopId=${encodeURIComponent(shopId)}`);
            return;
          }
          setCheckingRelatedAppointments(false);
        },
        onError: () => setCheckingRelatedAppointments(false),
      },
    );
  }, [
    appointment?.cancelToken,
    appointment?.status,
    checkedRelatedAppointmentsFor,
    legacyStorageKey,
    loyaltyPhone,
    openedFromChooser,
    recoverAppointments.mutate,
    setLocation,
    shopId,
    token,
    tokensStorageKey,
  ]);

  const serviceDuration = appointment?.serviceDuration ?? 0;
  const maxBookingDays = Math.max(1, Math.floor(Number(settings?.maxBookingDays ?? 30)));
  const availParams = {
    ...(shopId ? { shopId } : {}),
    date: reschedDate,
    serviceDuration,
    excludeAppointmentToken: token,
  };
  const { data: availability, isFetching: loadingSlots } = useGetAvailability(
    availParams,
    {
      query: {
        queryKey: getGetAvailabilityQueryKey(availParams),
        enabled: reschedOpen && !!reschedDate && serviceDuration > 0,
      },
    },
  );

  useEffect(() => {
    if (
      !openedFromChooser ||
      !chooserAction ||
      !appointment?.cancelToken ||
      handledChooserActionFor.current === token ||
      ["cancelled", "payment_rejected", "completed", "no_show"].includes(appointment.status)
    ) {
      return;
    }

    handledChooserActionFor.current = token;
    if (chooserAction === "cancel") {
      setConfirming(true);
      return;
    }

    setErrorMsg(null);
    const currentDate = new Date(appointment.scheduledAt);
    const year = currentDate.getFullYear();
    const month = (currentDate.getMonth() + 1).toString().padStart(2, "0");
    const day = currentDate.getDate().toString().padStart(2, "0");
    setReschedDate(`${year}-${month}-${day}`);
    setReschedTime("");
    setReschedOpen(true);
  }, [
    appointment?.cancelToken,
    appointment?.scheduledAt,
    appointment?.status,
    chooserAction,
    openedFromChooser,
    token,
  ]);

  const formatDateTime = (iso: string) => {
    const d = new Date(iso);
    return {
      date: d.toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "long", year: "numeric" }),
      time: d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }),
    };
  };

  if (!token) {
    return <Centered icon={<XCircle className="w-12 h-12" />} title="Link inválido" text="Token não informado." />;
  }
  if (isLoading) {
    return <Centered title="Carregando…" text="" />;
  }
  if (isError || !appointment) {
    return <Centered icon={<XCircle className="w-12 h-12" />} title="Agendamento não encontrado" text="O link pode ter expirado ou está incorreto." />;
  }

  if (checkingRelatedAppointments) {
    return <Centered title="Seus agendamentos" text="Abrindo a lista para você escolher qual agendamento deseja mudar ou cancelar." />;
  }

  const { date, time } = formatDateTime(appointment.scheduledAt);
  const paymentRejected = appointment.status === "payment_rejected";
  const cancelled = appointment.status === "cancelled" || paymentRejected;
  const noShow = appointment.status === "no_show";
  const locked = appointment.status === "in_progress" || appointment.status === "completed" || noShow;
  const paidInAdvance = appointment.paymentMethod === "now";
  const paymentPending = appointment.status === "pending_payment";

  // Show notification gate for active appointments the user hasn't interacted with yet
  const showNotifGate = !openedFromChooser && !cancelled && !locked && !notifGatePassed && pushState !== "subscribed";

  if (showNotifGate) {
    const loading = pushState === "unknown";
    const denied = pushState === "denied";
    return (
      <div className="min-h-screen bg-background text-foreground flex flex-col items-center justify-center px-4">
        <div className="max-w-sm w-full space-y-8 text-center">
          <div className="space-y-3">
            <div
              className="mx-auto rounded-full flex items-center justify-center"
              style={{ width: 80, height: 80, backgroundColor: "hsl(38 88% 55% / 0.15)", border: `2px solid ${AMBER}` }}
            >
              <Bell className="w-9 h-9" style={{ color: AMBER }} />
            </div>
            <h1 className="text-xl font-bold">{settings?.barbershopName || "Barbearia"}</h1>
            <p className="text-sm text-muted-foreground">Seu agendamento</p>
          </div>

          <div className="space-y-2">
            <p className="text-base font-semibold">Ativar lembrete do agendamento</p>
            <p className="text-sm text-muted-foreground">
              Receba uma notificação 15 minutos antes do seu corte e lembretes da barbearia quando ficar muito tempo sem agendar.
            </p>
          </div>

          {denied ? (
            <div className="space-y-4">
              <div
                className="rounded-xl py-3 px-4 flex items-center justify-center gap-2 text-sm"
                style={{ backgroundColor: "hsl(0 0% 14%)", border: "1px solid hsl(0 0% 22%)", color: "hsl(0 0% 55%)" }}
              >
                <BellOff className="w-4 h-4 flex-shrink-0" />
                Notificações bloqueadas neste dispositivo.
              </div>
              <button
                type="button"
                onClick={passGate}
                className="w-full rounded-xl py-3 text-sm font-semibold"
                style={{ backgroundColor: "hsl(0 0% 16%)", border: "1px solid hsl(0 0% 24%)", color: "hsl(0 0% 70%)", cursor: "pointer" }}
              >
                Continuar mesmo assim
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <button
                type="button"
                disabled={loading}
                onClick={() => handleEnableNotifications(true)}
                className="w-full rounded-xl py-4 text-sm font-semibold flex items-center justify-center gap-2"
                style={{
                  backgroundColor: loading ? "hsl(38 88% 55% / 0.08)" : "hsl(38 88% 55% / 0.15)",
                  border: `1px solid ${loading ? "hsl(38 88% 55% / 0.3)" : "hsl(38 88% 55% / 0.6)"}`,
                  color: loading ? "hsl(38 88% 55% / 0.5)" : AMBER,
                  cursor: loading ? "default" : "pointer",
                }}
              >
                <Bell className="w-4 h-4" />
                {loading ? "Aguardando…" : "Ativar lembrete 15 min antes"}
              </button>
              <button
                type="button"
                onClick={passGate}
                className="w-full text-xs py-2"
                style={{ color: "hsl(0 0% 45%)", background: "none", border: "none", cursor: "pointer" }}
              >
                Agora não
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  const openReschedule = () => {
    setErrorMsg(null);
    // Default the picker to the appointment's current date so the user sees
    // the day's slots straight away.
    const cur = appointment ? new Date(appointment.scheduledAt) : new Date();
    const y = cur.getFullYear();
    const m = (cur.getMonth() + 1).toString().padStart(2, "0");
    const d = cur.getDate().toString().padStart(2, "0");
    setReschedDate(`${y}-${m}-${d}`);
    setReschedTime("");
    setReschedOpen(true);
  };

  const handleReschedule = () => {
    if (!reschedDate || !reschedTime) return;
    setErrorMsg(null);
    // Fixed -03:00 (Brazil) — matches server's TZ assumption.
    const scheduledAt = new Date(`${reschedDate}T${reschedTime}:00-03:00`).toISOString();
    // Remember old date to invalidate its availability cache
    const oldDate = appointment ? new Date(appointment.scheduledAt).toISOString().split("T")[0] : "";
    rescheduleMut.mutate(
      { token, data: { scheduledAt } },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetAppointmentByTokenQueryKey(token) });
          // Invalidate new date and old date so the old slot frees up immediately
          queryClient.invalidateQueries({
            queryKey: getGetAvailabilityQueryKey({
              ...(shopId ? { shopId } : {}),
              date: reschedDate,
              serviceDuration,
              excludeAppointmentToken: token,
            }),
          });
          if (oldDate && oldDate !== reschedDate) {
            queryClient.invalidateQueries({
              queryKey: getGetAvailabilityQueryKey({
                ...(shopId ? { shopId } : {}),
                date: oldDate,
                serviceDuration,
                excludeAppointmentToken: token,
              }),
            });
          }
          queryClient.invalidateQueries({ queryKey: ["/api/availability"], exact: false });
          setReschedOpen(false);
          playRescheduled();
        },
        onError: (err: unknown) => {
          const data = (err as { data?: { error?: string } } | null)?.data;
          setErrorMsg(data?.error ?? "Não foi possível alterar o horário. Tente outro.");
          // If the slot was taken, clear it so the user picks again.
          setReschedTime("");
          queryClient.invalidateQueries({
            queryKey: getGetAvailabilityQueryKey({
              ...(shopId ? { shopId } : {}),
              date: reschedDate,
              serviceDuration,
              excludeAppointmentToken: token,
            }),
          });
        },
      },
    );
  };

  const handleCancel = () => {
    setErrorMsg(null);
    cancelMut.mutate(
      { token },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetAppointmentByTokenQueryKey(token) });
          removePendingAppointmentToken(tokensStorageKey, legacyStorageKey, token);
          setConfirming(false);
          setCancelRedirectSeconds(5);
        },
        onError: (err: unknown) => {
          const data = (err as { data?: { error?: string } } | null)?.data;
          setErrorMsg(data?.error ?? "Não foi possível cancelar. Tente novamente.");
          setConfirming(false);
        },
      }
    );
  };

  return (
    <div className="min-h-screen bg-background text-foreground py-10 px-4 flex flex-col items-center">
      <div className="max-w-md w-full space-y-6">
        <div className="text-center space-y-3">
          <div
            className="mx-auto rounded-full flex items-center justify-center"
            style={{ width: 72, height: 72, backgroundColor: AMBER_SOFT, border: `2px solid ${AMBER}` }}
          >
            <Scissors className="w-8 h-8" style={{ color: AMBER }} />
          </div>
          <h1 className="text-2xl font-bold">{settings?.barbershopName || "Barbearia"}</h1>
          <p className="text-sm text-muted-foreground">Seu agendamento</p>
        </div>

        {reminderBanner && !cancelled && !locked && (
          <div
            className="rounded-xl p-4 flex items-start gap-3"
            style={{ backgroundColor: "hsl(38 88% 55% / 0.12)", border: "1px solid hsl(38 88% 55% / 0.5)" }}
          >
            <Bell className="w-5 h-5 flex-shrink-0 mt-0.5" style={{ color: AMBER }} />
            <div className="space-y-1">
              <p className="text-sm font-semibold" style={{ color: AMBER }}>Seu horário está chegando!</p>
              <p className="text-xs text-muted-foreground">Faltam 15 minutos ou menos para o seu agendamento.</p>
            </div>
          </div>
        )}

        {isNew && !cancelled && !locked && (
          <>
            <div
              className="rounded-xl p-4 flex items-start gap-3"
              data-testid="banner-new-booking"
              style={{ backgroundColor: "hsl(142 70% 45% / 0.12)", border: "1px solid hsl(142 70% 45% / 0.4)" }}
            >
              <CheckCircle2 className="w-5 h-5 flex-shrink-0 mt-0.5" style={{ color: "hsl(142 70% 55%)" }} />
              <div className="space-y-1">
                <p className="text-sm font-semibold" style={{ color: "hsl(142 70% 75%)" }}>
                  Agendamento confirmado!
                </p>
                <p className="text-xs text-muted-foreground">
                  Salve este link individual para consultar ou alterar seu horário depois. O link público da barbearia inicia uma nova reserva.
                </p>
              </div>
            </div>
            {pushState === "subscribed" && (
              <div className="rounded-xl py-3 px-4 flex items-center justify-center gap-2 text-sm" style={{ backgroundColor: "hsl(38 88% 55% / 0.08)", border: "1px solid hsl(38 88% 55% / 0.3)", color: "hsl(38 88% 65%)" }}>
                <Bell className="w-4 h-4" />
                Lembrete ativado — você receberá uma notificação 15 min antes.
              </div>
            )}
          </>
        )}

        {!cancelled && !locked && pushState === "idle" && (
          <button
            type="button"
            onClick={() => handleEnableNotifications(false)}
            className="w-full rounded-xl py-3 px-4 flex items-center justify-center gap-2 text-sm font-semibold"
            style={{ backgroundColor: "hsl(38 88% 55% / 0.12)", border: "1px solid hsl(38 88% 55% / 0.5)", color: AMBER, cursor: "pointer" }}
          >
            <Bell className="w-4 h-4" />
            Ativar lembrete 15 min antes
          </button>
        )}
        {!cancelled && !locked && pushState === "subscribed" && (
          <div className="rounded-xl py-3 px-4 flex items-center justify-center gap-2 text-sm" style={{ backgroundColor: "hsl(38 88% 55% / 0.08)", border: "1px solid hsl(38 88% 55% / 0.3)", color: "hsl(38 88% 65%)" }}>
            <Bell className="w-4 h-4" />
            Lembrete ativado — notificação 15 min antes do seu horário.
          </div>
        )}
        {!cancelled && !locked && pushState === "denied" && (
          <div className="rounded-xl py-3 px-4 flex items-center gap-3 text-sm" style={{ backgroundColor: "hsl(0 0% 14%)", border: "1px solid hsl(0 0% 22%)", color: "hsl(0 0% 55%)" }}>
            <BellOff className="w-4 h-4 flex-shrink-0" />
            <span>Notificações bloqueadas neste dispositivo. Para ativar, permita nas configurações do browser.</span>
          </div>
        )}

        <div className="bg-card border border-border p-6 rounded-2xl space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Status</span>
            <span
              className="text-xs font-bold uppercase tracking-wider px-3 py-1 rounded-full"
              style={{
                backgroundColor: cancelled ? "hsl(0 62% 50% / 0.15)" : locked ? "hsl(0 0% 50% / 0.15)" : paymentPending ? "hsl(38 88% 55% / 0.15)" : "hsl(142 70% 45% / 0.15)",
                color: cancelled ? "hsl(0 70% 65%)" : locked ? "hsl(0 0% 70%)" : paymentPending ? AMBER : "hsl(142 70% 55%)",
              }}
              data-testid="text-status"
            >
              {STATUS_LABEL[appointment.status] ?? appointment.status}
            </span>
          </div>

        {paymentPending && (
          <div
            className="rounded-xl p-4 flex items-start gap-3"
            style={{ backgroundColor: "hsl(38 88% 55% / 0.12)", border: `1px solid ${AMBER}66` }}
          >
            <AlertTriangle className="w-5 h-5 flex-shrink-0 mt-0.5" style={{ color: AMBER }} />
            <p className="text-sm" style={{ color: "hsl(38 88% 75%)" }}>
              O horário está reservado enquanto a barbearia confere o pagamento Pix. Você será avisado quando o pagamento for aprovado ou recusado.
            </p>
          </div>
        )}

          <div className="space-y-3 pt-2">
            <Row icon={<User className="w-4 h-4" />} label="Cliente" value={appointment.clientName} />
            <Row icon={<Scissors className="w-4 h-4" />} label="Serviço" value={`${appointment.serviceName} · ${appointment.serviceDuration} min`} />
            <Row icon={<CalendarIcon className="w-4 h-4" />} label="Data" value={date} />
            <Row icon={<Clock className="w-4 h-4" />} label="Horário" value={time} />
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-xl p-4 flex items-start gap-3" style={{ backgroundColor: "hsl(0 62% 50% / 0.12)", border: "1px solid hsl(0 62% 50% / 0.4)" }}>
            <AlertTriangle className="w-5 h-5 flex-shrink-0 mt-0.5" style={{ color: "hsl(0 70% 65%)" }} />
            <p className="text-sm" style={{ color: "hsl(0 70% 75%)" }}>{errorMsg}</p>
          </div>
        )}

        {paymentRejected ? (
          <div className="rounded-xl p-4 flex items-start gap-3" style={{ backgroundColor: "hsl(0 62% 50% / 0.12)", border: "1px solid hsl(0 62% 50% / 0.4)" }}>
            <XCircle className="w-5 h-5" style={{ color: "hsl(0 70% 65%)" }} />
            <div className="space-y-1">
              <p className="text-sm font-semibold" style={{ color: "hsl(0 70% 75%)" }}>O pagamento Pix não foi confirmado pela barbearia.</p>
              <p className="text-sm text-muted-foreground">O horário foi liberado. Faça um novo agendamento quando quiser.</p>
            </div>
          </div>
        ) : cancelled ? (
          <div className="rounded-xl p-4 flex items-start gap-3" style={{ backgroundColor: "hsl(0 0% 14%)", border: "1px solid hsl(0 0% 20%)" }}>
            <CheckCircle2 className="w-5 h-5" style={{ color: "hsl(0 70% 65%)" }} />
            <div className="space-y-1">
              <p className="text-sm text-muted-foreground">Este agendamento foi cancelado.</p>
              {cancelRedirectSeconds !== null && (
                <p className="text-sm font-semibold" style={{ color: AMBER }} data-testid="text-cancel-redirect-countdown">
                  {openedFromChooser ? "Voltando aos seus agendamentos" : "Voltando ao início do agendamento"} em {cancelRedirectSeconds} segundo{cancelRedirectSeconds === 1 ? "" : "s"}…
                </p>
              )}
            </div>
          </div>
        ) : noShow ? (
          <div className="space-y-3">
            <p className="text-sm text-center text-muted-foreground">
              Este agendamento foi encerrado porque o cliente não compareceu. O saldo de pontos foi zerado e o horário não pode mais ser alterado pelo link.
            </p>
          </div>
        ) : paidInAdvance ? (
          <div className="space-y-3">
            <p className="text-sm text-center text-muted-foreground">
              Este agendamento foi pago antecipadamente e não pode ser cancelado pelo link. Você pode mudar o horário e manter seu pagamento.
            </p>
            <Button
              className="w-full"
              data-testid="button-reschedule-paid-booking"
              onClick={openReschedule}
            >
              <CalendarClock className="mr-2 h-4 w-4" />
              Mudar horário
            </Button>
          </div>
        ) : locked ? (
          <div className="space-y-3">
            <p className="text-sm text-center text-muted-foreground">
              {noShow
                ? "Este agendamento foi encerrado porque o cliente não compareceu."
                : "Este agendamento já está em andamento ou foi concluído e não pode ser cancelado pelo link."}
            </p>
            <Button
              className="w-full"
              data-testid="button-new-booking"
              onClick={() => {
                removePendingAppointmentToken(tokensStorageKey, legacyStorageKey, token);
                window.location.href = shopId ? `/booking?shopId=${shopId}&novo=1` : "/booking?novo=1";
              }}
            >
              Fazer novo agendamento
            </Button>
          </div>
        ) : confirming ? (
          <div className="space-y-3">
            <div
              className="rounded-xl p-4 flex items-start gap-3"
              style={{ backgroundColor: "hsl(0 62% 50% / 0.12)", border: "1px solid hsl(0 62% 50% / 0.4)" }}
            >
              <AlertTriangle className="w-5 h-5 flex-shrink-0 mt-0.5" style={{ color: "hsl(0 70% 65%)" }} />
              <div className="space-y-1">
                <p className="text-sm font-semibold" style={{ color: "hsl(0 70% 75%)" }}>
                  Atenção: só os pontos deste agendamento serão ajustados.
                </p>
                <p className="text-sm text-muted-foreground">
                  {loyaltyBalanceLoading
                    ? "Consultando seu saldo de pontos…"
                    : `Seu saldo atual é ${loyaltyBalance?.points ?? 0} ponto${(loyaltyBalance?.points ?? 0) === 1 ? "" : "s"}. Ao cancelar, somente os pontos ligados a este agendamento serão ajustados. Os pontos dos outros agendamentos válidos serão mantidos.`}
                </p>
              </div>
            </div>
            <Button
              variant="outline"
              className="w-full"
              onClick={() => {
                setConfirming(false);
                openReschedule();
              }}
              disabled={cancelMut.isPending}
              data-testid="button-reschedule-keep-points"
            >
              <CalendarClock className="mr-2 h-4 w-4" />
              Mudar horário e manter meus pontos
            </Button>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" onClick={() => setConfirming(false)} disabled={cancelMut.isPending}>
                Voltar
              </Button>
              <button
                type="button"
                onClick={handleCancel}
                disabled={cancelMut.isPending}
                data-testid="button-confirm-cancel"
                className="rounded-md text-sm font-semibold"
                style={{
                  backgroundColor: "hsl(0 62% 45%)",
                  color: "white",
                  border: "none",
                  cursor: cancelMut.isPending ? "not-allowed" : "pointer",
                  opacity: cancelMut.isPending ? 0.6 : 1,
                  padding: "0.5rem 1rem",
                }}
              >
                {cancelMut.isPending ? "Cancelando…" : "Sim, cancelar"}
              </button>
            </div>
          </div>
        ) : reschedOpen ? (
          <ReschedulePanel
            date={reschedDate}
            setDate={setReschedDate}
            maxBookingDays={maxBookingDays}
            time={reschedTime}
            setTime={setReschedTime}
            slots={availability?.slots ?? []}
            loadingSlots={loadingSlots}
            pending={rescheduleMut.isPending}
            onCancel={() => {
              setReschedOpen(false);
              setReschedTime("");
            }}
            onConfirm={handleReschedule}
          />
        ) : (
          <div className="space-y-3">
            {/* Agendar outro corte — pede nome antes de abrir */}
            {!childModal ? (
              <button
                type="button"
                onClick={() => { setChildName(""); setChildLastName(""); setChildModal(true); }}
                className="w-full rounded-xl py-3 text-sm font-semibold flex items-center justify-center gap-2"
                style={{
                  backgroundColor: "hsl(142 70% 45% / 0.12)",
                  border: "1px solid hsl(142 70% 45% / 0.4)",
                  color: "hsl(142 70% 55%)",
                  cursor: "pointer",
                }}
              >
                <Plus className="w-4 h-4" />
                Agendar outro corte
              </button>
            ) : (
              <div className="rounded-2xl p-4 space-y-3" style={{ backgroundColor: "hsl(0 0% 10%)", border: "1px solid hsl(142 70% 45% / 0.3)" }}>
                <p className="text-sm font-semibold" style={{ color: "hsl(142 70% 55%)" }}>Nome de quem vai cortar</p>
                <div className="space-y-2">
                  <input
                    type="text"
                    value={childName}
                    onChange={e => setChildName(e.target.value)}
                    placeholder="Nome"
                    autoFocus
                    className="w-full rounded-xl px-3 text-sm outline-none"
                    style={{ backgroundColor: "hsl(0 0% 14%)", border: "1px solid hsl(0 0% 22%)", color: "#fff", height: 44 }}
                  />
                  <input
                    type="text"
                    value={childLastName}
                    onChange={e => setChildLastName(e.target.value)}
                    placeholder="Sobrenome"
                    className="w-full rounded-xl px-3 text-sm outline-none"
                    style={{ backgroundColor: "hsl(0 0% 14%)", border: "1px solid hsl(0 0% 22%)", color: "#fff", height: 44 }}
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setChildModal(false)}
                    className="rounded-xl py-2.5 text-sm font-semibold"
                    style={{ backgroundColor: "hsl(0 0% 14%)", border: "1px solid hsl(0 0% 22%)", color: "hsl(0 0% 65%)", cursor: "pointer" }}
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={!childName.trim() || !childLastName.trim()}
                    onClick={() => {
                      if (!shopId) return;
                      setChildModal(false);
                      setLocation(`/booking?shopId=${encodeURIComponent(shopId)}&novo=1&cn=${encodeURIComponent(childName.trim())}&cls=${encodeURIComponent(childLastName.trim())}`);
                    }}
                    className="rounded-xl py-2.5 text-sm font-semibold"
                    style={{
                      backgroundColor: childName.trim() && childLastName.trim() ? "hsl(142 60% 40%)" : "hsl(142 60% 40% / 0.4)",
                      border: "none",
                      color: "#fff",
                      cursor: childName.trim() && childLastName.trim() ? "pointer" : "not-allowed",
                    }}
                  >
                    Agendar
                  </button>
                </div>
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={openReschedule}
                data-testid="button-reschedule"
                className="rounded-xl py-3 text-sm font-semibold flex items-center justify-center gap-2"
                style={{
                  backgroundColor: "hsl(0 0% 9%)",
                  border: `1px solid ${AMBER}`,
                  color: AMBER,
                  cursor: "pointer",
                }}
              >
                <CalendarClock className="w-4 h-4" />
                Mudar horário
              </button>
              {!paidInAdvance && (
                <button
                  type="button"
                  onClick={() => setConfirming(true)}
                  data-testid="button-cancel"
                  className="rounded-xl py-3 text-sm font-semibold"
                  style={{
                    backgroundColor: "hsl(0 0% 9%)",
                    border: "1px solid hsl(0 62% 50% / 0.4)",
                    color: "hsl(0 70% 65%)",
                    cursor: "pointer",
                  }}
                >
                  Cancelar
                </button>
              )}
            </div>
          </div>
        )}

        {!cancelled &&
          !locked &&
          shopId &&
          loyaltyPhone.length >= 10 &&
          (openedFromChooser || (relatedAppointmentCount ?? 0) > 1) && (
          <button
            type="button"
            onClick={handleRecoverOtherAppointments}
            disabled={recoverAppointments.isPending}
            data-testid="button-recover-other-appointments"
            className="w-full rounded-xl py-3 text-sm font-semibold flex items-center justify-center gap-2"
            style={{
              backgroundColor: "hsl(38 88% 55% / 0.1)",
              border: `1px solid ${AMBER}88`,
              color: AMBER,
              cursor: recoverAppointments.isPending ? "wait" : "pointer",
              opacity: recoverAppointments.isPending ? 0.65 : 1,
            }}
          >
            <CalendarIcon className="w-4 h-4" />
            {recoverAppointments.isPending ? "Recuperando…" : "Ver meus outros agendamentos"}
          </button>
        )}
      </div>
    </div>
  );
}

function ReschedulePanel({
  date,
  setDate,
  maxBookingDays,
  time,
  setTime,
  slots,
  loadingSlots,
  pending,
  onCancel,
  onConfirm,
}: {
  date: string;
  setDate: (d: string) => void;
  maxBookingDays: number;
  time: string;
  setTime: (t: string) => void;
  slots: Array<{ time: string; available: boolean }>;
  loadingSlots: boolean;
  pending: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const availableSlots = slots.filter((slot) => slot.available);
  const days = useMemo(
    () => buildRescheduleDays(new Date(), maxBookingDays),
    [maxBookingDays],
  );

  useEffect(() => {
    if (days.length > 0 && !days.some((day) => day.key === date)) {
      setDate(days[0].key);
      setTime("");
    }
  }, [date, days, setDate, setTime]);

  return (
    <div className="space-y-4 bg-card border border-border rounded-2xl p-5">
      <div className="flex items-center gap-2">
        <CalendarClock className="w-4 h-4" style={{ color: AMBER }} />
        <h2 className="text-sm font-bold uppercase tracking-wider">Escolha um novo horário</h2>
      </div>

      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">Dia</p>
        <div className="flex gap-1.5 overflow-x-auto pb-1" data-testid="reschedule-days">
          {days.map((d) => {
            const active = d.key === date;
            return (
              <button
                key={d.key}
                type="button"
                onClick={() => {
                  setDate(d.key);
                  setTime("");
                }}
                data-testid={`day-${d.key}`}
                className="flex flex-col items-center rounded-lg flex-shrink-0"
                style={{
                  width: 48,
                  padding: "0.4rem 0",
                  backgroundColor: active ? AMBER : "hsl(0 0% 12%)",
                  color: active ? "hsl(0 0% 0%)" : "hsl(0 0% 70%)",
                  border: `1px solid ${active ? AMBER : "hsl(0 0% 18%)"}`,
                  cursor: "pointer",
                  fontWeight: 600,
                  fontSize: "0.7rem",
                }}
              >
                <span style={{ opacity: 0.8 }}>{d.weekday}</span>
                <span style={{ fontSize: "1rem", fontWeight: 700 }}>{d.dayNum}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">Horário</p>
        {loadingSlots ? (
          <p className="text-sm text-muted-foreground">Carregando horários…</p>
        ) : availableSlots.length === 0 ? (
          <p className="text-sm text-muted-foreground">Sem horários neste dia.</p>
        ) : (
          <div className="grid grid-cols-4 gap-1.5" data-testid="reschedule-slots">
            {availableSlots.map((s) => {
              const active = s.time === time;
              return (
                <button
                  key={s.time}
                  type="button"
                  onClick={() => setTime(s.time)}
                  data-testid={`slot-${s.time}`}
                  className="rounded-md text-xs font-semibold py-2"
                  style={{
                    backgroundColor: active ? AMBER : "hsl(0 0% 12%)",
                    color: active ? "hsl(0 0% 0%)" : "hsl(0 0% 80%)",
                    border: `1px solid ${active ? AMBER : "hsl(0 0% 16%)"}`,
                    cursor: "pointer",
                  }}
                >
                  {s.time}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2 pt-1">
        <Button variant="outline" onClick={onCancel} disabled={pending}>
          Voltar
        </Button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={!time || pending}
          data-testid="button-confirm-reschedule"
          className="rounded-md text-sm font-semibold"
          style={{
            backgroundColor: !time || pending ? "hsl(38 30% 30%)" : AMBER,
            color: "hsl(0 0% 0%)",
            border: "none",
            cursor: !time || pending ? "not-allowed" : "pointer",
            padding: "0.5rem 1rem",
          }}
        >
          {pending ? "Salvando…" : "Confirmar"}
        </button>
      </div>
    </div>
  );
}

function Row({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="flex items-center gap-3">
      <span className="text-muted-foreground">{icon}</span>
      <div className="flex-1 min-w-0">
        <p className="text-[0.7rem] font-semibold uppercase tracking-wider text-muted-foreground">{label}</p>
        <p className="text-sm font-medium truncate">{value}</p>
      </div>
    </div>
  );
}

function Centered({ icon, title, text }: { icon?: React.ReactNode; title: string; text: string }) {
  return (
    <div className="min-h-screen bg-background flex flex-col items-center justify-center p-4 text-center">
      {icon && <div className="text-muted-foreground mb-4">{icon}</div>}
      <h1 className="text-xl font-semibold mb-2">{title}</h1>
      {text && <p className="text-sm text-muted-foreground max-w-sm">{text}</p>}
    </div>
  );
}
