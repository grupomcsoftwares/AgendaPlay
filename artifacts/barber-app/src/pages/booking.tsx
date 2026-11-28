import React, { useState, useEffect } from "react";
import { useLocation } from "wouter";
import {
  getEffectiveServicePrice as resolveEffectiveServicePrice,
  getPromotionalServicePrice,
  getServiceCardPriceDisplay,
  getTotalServicePrice,
} from "./bookingPricing";
import {
  canRedeemPointsOnService,
  hasAdditionalPaidServiceAbovePoints,
} from "./bookingLoyalty";
import {
  familyProfilesForPhone,
  normalizeFamilyPhone,
  upsertFamilyProfile,
  type FamilyProfile,
} from "./familyProfiles";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { useQueries } from "@tanstack/react-query";
import { useListServices, useCreateAppointment, getListServicesQueryKey, useGetSettings, getGetSettingsQueryKey, useGetAvailability, getGetAvailabilityQueryKey, useListBarbers, getListBarbersQueryKey, useListComboDiscounts, getListComboDiscountsQueryKey, getAppointmentByToken, getGetAppointmentByTokenQueryKey, useGetLoyaltyBalance, getGetLoyaltyBalanceQueryKey, useCheckSubscription, getCheckSubscriptionQueryKey, useJoinWaitlist, useGetWaitlistEntry, getGetWaitlistEntryQueryKey, useLeaveWaitlist } from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Calendar } from "@/components/ui/calendar";
import { Textarea } from "@/components/ui/textarea";
import { Scissors, Calendar as CalendarIcon, CalendarClock, Clock, User, UsersRound, ChevronRight, ChevronLeft, CirclePlus, Phone, DollarSign, CreditCard, Banknote, Check, Copy, X, Star, AlertTriangle, KeyRound } from "lucide-react";

const AMBER = "hsl(38 88% 55%)";
const AMBER_SOFT = "hsl(38 88% 55% / 0.15)";
const AMBER_DEEP = "hsl(38 80% 45%)";
const WEEKDAY_KEYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] as const;
const STEP_LABELS_BASE = ["Seus dados", "Dia", "Serviço", "Horário", "Revisão", "Pagamento"] as const;
const STEP_LABELS_WITH_BARBER = ["Seus dados", "Profissional", "Dia", "Serviço", "Horário", "Revisão", "Pagamento"] as const;
const DEFAULT_OPEN_MINUTES = 9 * 60;
const DEFAULT_CLOSE_MINUTES = 18 * 60;
const BUSYNESS_REFRESH_INTERVAL_MS = 2 * 60 * 1000;

type BookingDaySchedule = {
  closed?: boolean;
  open?: string;
  close?: string;
};

type BarberBusyness = {
  dayClosed: boolean;
  level: "closed" | "low" | "moderate" | "high" | "critical";
};

function parseBookingTime(value: string | undefined, fallback: number): number {
  if (!value || !/^\d{1,2}:\d{2}$/.test(value)) return fallback;
  const [hours, minutes] = value.split(":").map(Number);
  return Number.isFinite(hours) && Number.isFinite(minutes)
    ? hours * 60 + minutes
    : fallback;
}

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

function readPendingAppointmentTokens(tokensKey: string, legacyKey: string): string[] {
  const tokens = new Set<string>();
  for (const storage of getPendingTokenStorages()) {
    try {
      const savedTokens = storage.getItem(tokensKey);
      if (savedTokens) {
        const parsed: unknown = JSON.parse(savedTokens);
        if (Array.isArray(parsed)) {
          for (const token of parsed) {
            if (typeof token === "string" && token.length > 0) tokens.add(token);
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
  return [...tokens];
}

function savePendingAppointmentTokens(tokensKey: string, legacyKey: string, tokens: string[]): void {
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

function addPendingAppointmentToken(tokensKey: string, legacyKey: string, token: string): void {
  const tokens = readPendingAppointmentTokens(tokensKey, legacyKey);
  savePendingAppointmentTokens(tokensKey, legacyKey, [...tokens, token]);
}

function formatPendingAppointmentDate(value: string): string {
  return new Date(value).toLocaleDateString("pt-BR", {
    weekday: "long",
    day: "2-digit",
    month: "long",
  });
}

function formatPendingAppointmentTime(value: string): string {
  return new Date(value).toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Sao_Paulo",
  });
}

function getAppointmentPath(token: string, shopId?: string): string {
  const shopParam = shopId ? `?shopId=${encodeURIComponent(shopId)}` : "";
  return `/agendamento/${encodeURIComponent(token)}${shopParam}`;
}

type PendingAppointmentSummary = {
  cancelToken?: string | null;
  clientName: string;
  serviceName: string;
  serviceDuration: number;
  scheduledAt: string;
  status: string;
};

type StoredClientInfo = {
  name?: string;
  lastName?: string;
  phone?: string;
};

function parseClientInfo(value: string): StoredClientInfo | null {
  try {
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const info = parsed as StoredClientInfo;
    return info.name?.trim() && info.phone?.trim() ? info : null;
  } catch {
    return null;
  }
}

function readFamilyProfiles(key: string): FamilyProfile[] {
  try {
    const saved = localStorage.getItem(key);
    if (!saved) return [];
    const parsed: unknown = JSON.parse(saved);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((profile): profile is FamilyProfile =>
      typeof profile?.name === "string" &&
      typeof profile?.lastName === "string" &&
      typeof profile?.phone === "string" &&
      typeof profile?.isPrimary === "boolean",
    );
  } catch {
    return [];
  }
}

function familyProfilesForContact(
  key: string,
  phone: string,
  contactInfo: StoredClientInfo | null = null,
): FamilyProfile[] {
  const savedProfiles = familyProfilesForPhone(readFamilyProfiles(key), phone);
  if (savedProfiles.length > 0) return savedProfiles;

  const savedContact = contactInfo ?? null;
  if (
    !savedContact?.name?.trim() ||
    !savedContact.lastName?.trim() ||
    normalizeFamilyPhone(savedContact.phone ?? "") !== normalizeFamilyPhone(phone)
  ) {
    return [];
  }
  return [{
    name: savedContact.name.trim(),
    lastName: savedContact.lastName.trim(),
    phone: normalizeFamilyPhone(phone),
    isPrimary: true,
  }];
}

function saveFamilyProfile(
  key: string,
  profile: FamilyProfile,
  primaryProfile?: FamilyProfile,
): FamilyProfile[] {
  let profiles = readFamilyProfiles(key);
  if (primaryProfile) profiles = upsertFamilyProfile(profiles, primaryProfile);
  const updated = upsertFamilyProfile(profiles, profile);
  try {
    localStorage.setItem(key, JSON.stringify(updated));
  } catch {
    // Family suggestions are optional and must not block an appointment.
  }
  return familyProfilesForPhone(updated, profile.phone);
}

function readClientInfo(key: string): StoredClientInfo | null {
  try {
    const saved = localStorage.getItem(key);
    if (saved) {
      const parsed = parseClientInfo(saved);
      if (parsed) return parsed;
    }
  } catch {
    // Safari private browsing can reject localStorage access.
  }

  try {
    const cookie = document.cookie
      .split("; ")
      .find((entry) => entry.startsWith(`${encodeURIComponent(key)}=`));
    if (!cookie) return null;
    return parseClientInfo(decodeURIComponent(cookie.slice(cookie.indexOf("=") + 1)));
  } catch {
    return null;
  }
}

function saveClientInfo(key: string, info: StoredClientInfo): void {
  const value = JSON.stringify(info);
  try {
    localStorage.setItem(key, value);
  } catch {
    // Continue with the cookie fallback below.
  }

  try {
    document.cookie = `${encodeURIComponent(key)}=${encodeURIComponent(value)}; Max-Age=31536000; Path=/; SameSite=Lax`;
  } catch {
    // The booking itself must not fail if browser storage is unavailable.
  }
}

type PublicWaitlistStatus = {
  desiredDate: string;
  serviceName: string;
  barberName?: string | null;
  status: string;
  offeredScheduledAt?: string | null;
  offerToken?: string | null;
};

const PENDING_STATUS_LABEL: Record<string, string> = {
  pending: "Confirmado",
  pending_payment: "Aguardando Pix",
  in_progress: "Em atendimento",
};

function AppointmentChooser({
  appointments,
  onSelect,
  onNewBooking,
}: {
  appointments: PendingAppointmentSummary[];
  onSelect: (token: string, action: "reschedule" | "cancel") => void;
  onNewBooking: () => void;
}) {
  return (
    <div className="min-h-screen bg-background text-foreground py-10 px-4 flex flex-col items-center">
      <div className="max-w-md w-full space-y-6">
        <div className="text-center space-y-3">
          <div
            className="mx-auto rounded-full flex items-center justify-center"
            style={{ width: 72, height: 72, backgroundColor: AMBER_SOFT, border: `2px solid ${AMBER}` }}
          >
            <CalendarIcon className="w-8 h-8" style={{ color: AMBER }} />
          </div>
          <h1 className="text-2xl font-bold">Seus agendamentos</h1>
          <p className="text-sm text-muted-foreground">
            Você tem mais de um agendamento. Escolha qual deseja cancelar ou mudar de horário.
          </p>
        </div>

        <div className="space-y-4">
          {appointments.map((appointment) => (
            <article
              key={appointment.cancelToken}
              className="w-full rounded-2xl p-5 space-y-4"
              style={{
                backgroundColor: "hsl(0 0% 7%)",
                border: "1px solid hsl(0 0% 19%)",
              }}
            >
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Agendamento
                </span>
                <span
                  className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full"
                  style={{
                    backgroundColor: "hsl(142 70% 45% / 0.15)",
                    color: "hsl(142 70% 55%)",
                  }}
                >
                  {PENDING_STATUS_LABEL[appointment.status] ?? appointment.status}
                </span>
              </div>

              <div className="space-y-3">
                <div className="flex items-start gap-3">
                  <User className="w-4 h-4 mt-0.5 shrink-0 text-muted-foreground" />
                  <div className="min-w-0">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Cliente</p>
                    <p className="text-sm font-semibold truncate">{appointment.clientName}</p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <Scissors className="w-4 h-4 mt-0.5 shrink-0 text-muted-foreground" />
                  <div className="min-w-0">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Serviço</p>
                    <p className="text-sm font-semibold truncate">
                      {appointment.serviceName} · {appointment.serviceDuration} min
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <CalendarIcon className="w-4 h-4 mt-0.5 shrink-0 text-muted-foreground" />
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Data</p>
                    <p className="text-sm font-semibold capitalize">{formatPendingAppointmentDate(appointment.scheduledAt)}</p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <Clock className="w-4 h-4 mt-0.5 shrink-0 text-muted-foreground" />
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Horário</p>
                    <p className="text-sm font-semibold">{formatPendingAppointmentTime(appointment.scheduledAt)}</p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    if (appointment.cancelToken) onSelect(appointment.cancelToken, "reschedule");
                  }}
                  className="rounded-xl py-2.5 text-xs font-semibold flex items-center justify-center gap-1.5"
                  style={{
                    backgroundColor: "hsl(0 0% 9%)",
                    border: `1px solid ${AMBER}`,
                    color: AMBER,
                    cursor: "pointer",
                  }}
                >
                  <CalendarClock className="w-3.5 h-3.5" />
                  Mudar horário
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (appointment.cancelToken) onSelect(appointment.cancelToken, "cancel");
                  }}
                  className="rounded-xl py-2.5 text-xs font-semibold flex items-center justify-center gap-1.5"
                  style={{
                    backgroundColor: "hsl(0 0% 9%)",
                    border: "1px solid hsl(0 62% 50% / 0.45)",
                    color: "hsl(0 70% 65%)",
                    cursor: "pointer",
                  }}
                >
                  <X className="w-3.5 h-3.5" />
                  Cancelar
                </button>
              </div>
            </article>
          ))}
        </div>

        <button
          type="button"
          onClick={onNewBooking}
          className="w-full rounded-xl py-3 text-sm font-semibold"
          style={{
            backgroundColor: AMBER_DEEP,
            color: "white",
            border: "none",
            cursor: "pointer",
          }}
        >
          Fazer outro agendamento
        </button>
      </div>
    </div>
  );
}

function StepIndicator({
  current,
  labels,
  compactOnMobile = false,
}: {
  current: number;
  labels: readonly string[];
  compactOnMobile?: boolean;
}) {
  return (
    <>
      {compactOnMobile && (
        <div className="space-y-2 sm:hidden" aria-label={`Etapa ${current} de ${labels.length}`}>
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-muted-foreground">Etapa {current} de {labels.length}</span>
            <span className="font-semibold text-foreground">{labels[current - 1]}</span>
          </div>
          <div
            className="h-1.5 overflow-hidden rounded-full bg-white/10"
            role="progressbar"
            aria-valuemin={1}
            aria-valuemax={labels.length}
            aria-valuenow={current}
            aria-label="Progresso do agendamento"
          >
            <div
              className="h-full rounded-full transition-[width] duration-300"
              style={{ width: `${(current / labels.length) * 100}%`, backgroundColor: AMBER }}
            />
          </div>
        </div>
      )}
      <div
        className={`${compactOnMobile ? "hidden sm:grid" : "grid"} gap-3 w-full`}
        style={{ gridTemplateColumns: `repeat(${labels.length}, minmax(0, 1fr))` }}
      >
        {labels.map((label, i) => {
          const idx = i + 1;
          const isActive = idx <= current;
          return (
            <div key={label} className="flex flex-col items-stretch gap-2">
              <div
                style={{
                  height: 2,
                  borderRadius: 2,
                  backgroundColor: isActive ? AMBER : "hsl(0 0% 22%)",
                  transition: "background-color 0.2s",
                }}
              />
              <span
                className="text-center text-xs"
                style={{
                  color: isActive ? "hsl(var(--foreground))" : "hsl(0 0% 45%)",
                  fontWeight: idx === current ? 600 : 400,
                }}
              >
                {label}
              </span>
            </div>
          );
        })}
      </div>
    </>
  );
}

export default function Booking({ shopId: shopIdProp, slug: slugProp }: { shopId?: string; slug?: string } = {}) {
  const [, setLocation] = useLocation();
  const { user: adminUser } = useAuth();

  // shopIdProp takes priority (used by public slug-based pages).
  // Falls back to URL query string (?shopId=<userId>) for the admin-fresh link.
  // Admin users arriving without shopId rely on their session cookie instead.
  const searchParams = new URLSearchParams(window.location.search);
  const shopId = shopIdProp ?? searchParams.get("shopId") ?? undefined;
  const isNewBooking = searchParams.get("novo") === "1";
  // Pre-filled child name from "Agendar outro corte" flow — skips step 0
  const urlChildName = searchParams.get("cn") ?? "";
  const urlChildLastName = searchParams.get("cls") ?? "";
  const [isFamilyAppointment, setIsFamilyAppointment] = useState(
    Boolean(urlChildName || urlChildLastName),
  );
  const isBookingForAnotherPerson = isFamilyAppointment;

  // ── Existing-appointment redirect ──────────────────────────────────────────
  // Keep every active appointment token so a client can choose which booking
  // to cancel or reschedule when they return to the public link.
  const storageKey = `barber_pending_token_${shopId ?? "admin"}`;
  const tokensStorageKey = `barber_pending_tokens_${shopId ?? "admin"}`;
  const waitlistStorageKey = `barber_waitlist_token_${shopId ?? "public"}`;
  const [waitlistToken, setWaitlistToken] = useState<string | null>(() => {
    if (isNewBooking) return null;
    try {
      const token = localStorage.getItem(waitlistStorageKey);
      return token || null;
    } catch {
      return null;
    }
  });
  const waitlistEntryQuery = useGetWaitlistEntry(waitlistToken ?? "", {
    query: {
      queryKey: getGetWaitlistEntryQueryKey(waitlistToken ?? ""),
      enabled: Boolean(waitlistToken) && !isNewBooking,
    },
  });
  const [joinedWaitlistEntry, setJoinedWaitlistEntry] = useState<PublicWaitlistStatus | null>(null);
  const activeWaitlistEntry = waitlistToken
    ? joinedWaitlistEntry ?? waitlistEntryQuery.data ?? null
    : null;

  useEffect(() => {
    if (!waitlistToken || waitlistEntryQuery.isPending || waitlistEntryQuery.isFetching) return;
    if (waitlistEntryQuery.isError || !waitlistEntryQuery.data) {
      setWaitlistToken(null);
      setJoinedWaitlistEntry(null);
      try {
        localStorage.removeItem(waitlistStorageKey);
      } catch {
        // Ignore storage cleanup failures.
      }
      return;
    }
    setJoinedWaitlistEntry(waitlistEntryQuery.data);
  }, [waitlistEntryQuery.data, waitlistEntryQuery.isError, waitlistEntryQuery.isFetching, waitlistEntryQuery.isPending, waitlistStorageKey, waitlistToken]);

  const [pendingTokens, setPendingTokens] = useState<string[]>(() =>
    isNewBooking ? [] : readPendingAppointmentTokens(tokensStorageKey, storageKey)
  );
  const pendingAppointmentQueries = useQueries({
    queries: pendingTokens.map((token) => ({
      queryKey: getGetAppointmentByTokenQueryKey(token),
      queryFn: () => getAppointmentByToken(token),
      enabled: !isNewBooking,
    })),
  });
  const pendingAppointments = pendingAppointmentQueries
    .map((query) => query.data)
    .filter((appointment): appointment is NonNullable<typeof appointment> => Boolean(appointment));
  const pendingQueriesSettled = pendingAppointmentQueries.every((query) => !query.isPending && !query.isFetching);
  const redirectedPendingToken = React.useRef<string | null>(null);
  const activePendingAppointments = pendingAppointments.filter((appointment) =>
    appointment.status !== "cancelled" &&
    appointment.status !== "no_show" &&
    appointment.status !== "completed" &&
    appointment.status !== "payment_rejected" &&
    Boolean(appointment.cancelToken)
  );

  useEffect(() => {
    if (isNewBooking || !shopId || pendingTokens.length === 0 || !pendingQueriesSettled) return;

    const activeAppointments = activePendingAppointments;
    const activeTokens = activeAppointments
      .map((appointment) => appointment.cancelToken)
      .filter((token): token is string => Boolean(token));

    if (activeTokens.length !== pendingTokens.length || activeTokens.some((token, index) => token !== pendingTokens[index])) {
      setPendingTokens(activeTokens);
      savePendingAppointmentTokens(tokensStorageKey, storageKey, activeTokens);
    }

    if (activeAppointments.length !== 1) return;
    const token = activeAppointments[0]?.cancelToken;
    if (!token || redirectedPendingToken.current === token) return;
    redirectedPendingToken.current = token;
    setLocation(getAppointmentPath(token, shopId));
  }, [
    isNewBooking,
    activePendingAppointments,
    pendingQueriesSettled,
    pendingTokens,
    shopId,
    shopIdProp,
    setLocation,
    storageKey,
    tokensStorageKey,
  ]);
  // ──────────────────────────────────────────────────────────────────────────

  const { data: services } = useListServices(
    shopId ? { shopId } : undefined,
    { query: { queryKey: getListServicesQueryKey(shopId ? { shopId } : undefined) } }
  );
  const { data: settings } = useGetSettings(
    shopId ? { shopId } : undefined,
    { query: { queryKey: getGetSettingsQueryKey(shopId ? { shopId } : undefined) } }
  );
  const showServicePrices = (settings as { showServicePrices?: boolean } | undefined)?.showServicePrices !== false;
  const { data: barbers } = useListBarbers(
    { activeOnly: true, ...(shopId ? { shopId } : {}) },
    { query: { queryKey: getListBarbersQueryKey({ activeOnly: true, ...(shopId ? { shopId } : {}) }) } }
  );
  const createAppointment = useCreateAppointment();
  const { toast } = useToast();

  const [redeemedServiceIds, setRedeemedServiceIds] = useState<number[]>([]);
  const [pointsModal, setPointsModal] = useState<{ open: boolean; serviceId: number | null; serviceName: string; servicePrice: number }>({ open: false, serviceId: null, serviceName: "", servicePrice: 0 });

  const [step, setStep] = useState<number>(() => {
    // If child name came via URL, jump straight to step 1 (no phone needed)
    if (urlChildName) return 1;
    const saved = readClientInfo(`barber_client_info_${shopId ?? "public"}`);
    if (saved?.name && saved.phone) return 1;
    return 0;
  });
  const [showNoShowWarning, setShowNoShowWarning] = useState(false);
  const [noShowWarningSeconds, setNoShowWarningSeconds] = useState(30);
  const [activeNoShowWarningId, setActiveNoShowWarningId] = useState<number | null>(null);
  const checkedNoShowPhones = React.useRef(new Map<string, "checking" | "none" | "warning">());
  // Plays a celebratory check animation after a successful booking before
  // navigating to the confirmation page.
  const [confirmed, setConfirmed] = useState(false);
  const [confirmedToken, setConfirmedToken] = useState<string | null>(null);
  // When true, step 1 shows the barber picker instead of the service list.
  // Default to true until barbers load; switches off if 0/1 active barbers.
  const [pickingBarber, setPickingBarber] = useState(true);

  // ── Push notification banner ────────────────────────────────────────────────
  const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");
  const [pushState, setPushState] = useState<"unknown" | "idle" | "subscribed" | "denied">("unknown");
  const [pendingPushSub, setPendingPushSub] = useState<PushSubscriptionJSON | null>(null);
  const [pixCopied, setPixCopied] = useState(false);

  // Keep the autoscale-safe push trigger alive while a public booking page is open.
  // The server scheduler remains the fallback when the page is closed.
  useEffect(() => {
    if (!shopId || adminUser) return;
    const ping = () => {
      fetch(`${BASE}/api/push/trigger-reminders`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shopId }),
      }).catch(() => {});
    };
    ping();
    const id = window.setInterval(ping, 60_000);
    return () => window.clearInterval(id);
  }, [BASE, shopId, adminUser]);

  useEffect(() => {
    if (adminUser) return; // no push prompt for admin
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) { setPushState("denied"); return; }
    if (Notification.permission === "denied") { setPushState("denied"); return; }
    navigator.serviceWorker.register("/sw.js").then((reg) =>
      reg.pushManager.getSubscription().then((sub) => {
        setPendingPushSub(sub?.toJSON() ?? null);
        setPushState(sub ? "subscribed" : "idle");
      })
    ).catch(() => setPushState("denied"));
  }, [adminUser]);

  const urlBase64ToUint8Array = (b64: string) => {
    const padding = "=".repeat((4 - (b64.length % 4)) % 4);
    const base64 = (b64 + padding).replace(/-/g, "+").replace(/_/g, "/");
    const raw = atob(base64);
    return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
  };

  const handleEnablePush = async (): Promise<PushSubscriptionJSON | null> => {
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") { setPushState("denied"); return null; }
      const keyRes = await fetch(`${BASE}/api/push/vapid-public-key`);
      const { key } = await keyRes.json() as { key: string };
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(key) });
      const json = sub.toJSON();
      setPendingPushSub(json);
      setPushState("subscribed");
      return json;
    } catch { setPushState("idle"); return null; }
  };

  const clientInfoKey = `barber_client_info_${shopId ?? "public"}`;
  const familyProfileStorageKey = `barber_family_profiles_${shopId ?? "public"}`;

  const [formData, setFormData] = useState<{
    serviceIds: number[];
    barberId: string;
    date: Date;
    time: string;
    name: string;
    lastName: string;
    phone: string;
    notes: string;
    paymentMethod: "now" | "on_site";
    usePlan: boolean;
  }>(() => {
    // Child booking via "Agendar outro corte" — use URL-provided name, inherit parent phone
    if (urlChildName) {
      const parentPhone = readClientInfo(`barber_client_info_${shopId ?? "public"}`)?.phone ?? "";
      return {
        serviceIds: [],
        barberId: "",
        date: new Date(),
        time: "",
        name: urlChildName,
        lastName: urlChildLastName,
        phone: parentPhone,
        notes: "",
        paymentMethod: "on_site",
        usePlan: false,
      };
    }
    const saved = readClientInfo(clientInfoKey);
    if (saved) {
      return {
        serviceIds: [],
        barberId: "",
        date: new Date(),
        time: "",
        name: saved.name ?? "",
        lastName: saved.lastName ?? "",
        phone: saved.phone ?? "",
        notes: "",
        paymentMethod: "on_site",
        usePlan: false,
      };
    }
    return {
      serviceIds: [],
      barberId: "",
      date: new Date(),
      time: "",
      name: "",
      lastName: "",
      phone: "",
      notes: "",
      paymentMethod: "on_site",
      usePlan: false,
    };
  });
  const [familyProfiles, setFamilyProfiles] = useState<FamilyProfile[]>(() => {
    if (adminUser) return [];
    const saved = readClientInfo(clientInfoKey);
    return familyProfilesForContact(familyProfileStorageKey, saved?.phone ?? "", saved);
  });
  const [familyPickerVisible, setFamilyPickerVisible] = useState(() => {
    if (adminUser || urlChildName || urlChildLastName) return false;
    const saved = readClientInfo(clientInfoKey);
    return familyProfilesForContact(familyProfileStorageKey, saved?.phone ?? "", saved).length > 0;
  });
  const [addingFamilyMember, setAddingFamilyMember] = useState(false);

  // Sync client name from DB on mount — in case the barber edited the name in the panel.
  // Only runs when the phone is already known from localStorage (returning client).
  useEffect(() => {
    // In the "Agendar outro corte" flow, the phone belongs to the responsible
    // client but the appointment name belongs to the person who will cut.
    // Never replace the explicitly supplied name with the responsible client's name.
    if (isBookingForAnotherPerson) return;
    const phone = formData.phone;
    const sid = shopId;
    if (!phone || !sid) return;
    const params = new URLSearchParams({ phone, shopId: sid });
    fetch(`/api/b/client?${params}`)
      .then(r => r.ok ? r.json() : null)
      .then((client: { name: string } | null) => {
        if (!client?.name) return;
        const parts = client.name.trim().split(" ");
        const first = parts[0] ?? "";
        const last = parts.slice(1).join(" ");
        setFormData(prev => {
          if (prev.name === first && prev.lastName === last) return prev;
          return { ...prev, name: first, lastName: last };
        });
        const key = `barber_client_info_${sid}`;
        const saved = readClientInfo(key);
        if (saved) saveClientInfo(key, { ...saved, name: first, lastName: last });
      })
      .catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isBookingForAnotherPerson]);

  // Save while the client fills the first step, not only after booking succeeds.
  // This protects the form data when Safari suspends or reloads the page during
  // the transition to the confirmation screen.
  useEffect(() => {
    if (isBookingForAnotherPerson || !formData.name.trim() || !formData.phone.trim()) return;
    saveClientInfo(clientInfoKey, {
      name: formData.name,
      lastName: formData.lastName,
      phone: formData.phone,
    });
  }, [clientInfoKey, formData.name, formData.lastName, formData.phone, isBookingForAnotherPerson]);

  const handleSelectFamilyProfile = (profile: FamilyProfile) => {
    setFormData((previous) => ({
      ...previous,
      name: profile.name,
      lastName: profile.lastName,
      phone: previous.phone || profile.phone,
    }));
    setIsFamilyAppointment(!profile.isPrimary);
    setFamilyPickerVisible(false);
    setAddingFamilyMember(false);
    setStep(1);
  };

  const handleAddFamilyMember = () => {
    setFormData((previous) => ({ ...previous, name: "", lastName: "" }));
    setIsFamilyAppointment(true);
    setAddingFamilyMember(true);
  };

  const handleCancelAddingFamilyMember = () => {
    const primary = familyProfiles.find((profile) => profile.isPrimary) ?? familyProfiles[0];
    if (primary) {
      setFormData((previous) => ({
        ...previous,
        name: primary.name,
        lastName: primary.lastName,
      }));
      setIsFamilyAppointment(false);
    }
    setAddingFamilyMember(false);
  };

  const handleContinueWithNewFamilyMember = () => {
    if (!formData.name.trim() || !formData.lastName.trim()) return;
    setFamilyPickerVisible(false);
    setAddingFamilyMember(false);
    setIsFamilyAppointment(true);
    setStep(1);
  };

  const handleBook = () => {
    if (selectedServices.length === 0) return;
    const barber = formData.barberId
      ? barbers?.find(b => b.id.toString() === formData.barberId)
      : undefined;

    const y = formData.date.getFullYear();
    const m = (formData.date.getMonth() + 1).toString().padStart(2, "0");
    const d = formData.date.getDate().toString().padStart(2, "0");
    // Fixed America/Sao_Paulo offset (UTC-3, no DST) — matches server's TZ assumption.
    const scheduledAt = new Date(`${y}-${m}-${d}T${formData.time}:00-03:00`).toISOString();

    const combinedName = selectedServices.map(s => s.name).join(" + ");

    createAppointment.mutate(
      { data: {
        ...(shopId ? { shopId } : {}),
        clientName: `${formData.name.trim()} ${formData.lastName.trim()}`.trim(),
        serviceIds: selectedServices.map((service) => service.id),
        serviceName: combinedName,
        servicePrice: comboTotalPrice,
        serviceDuration: totalDuration,
        bookedForAnotherPerson: isBookingForAnotherPerson,
        ...(barber ? { barberId: barber.id, barberName: barber.name } : {}),
        scheduledAt,
        paymentMethod: formData.paymentMethod,
        notes: formData.phone ? `Tel: ${formData.phone}. ${formData.notes}` : formData.notes,
        ...(loyaltyPointsToSpend > 0 ? { loyaltyPointsRedeemed: loyaltyPointsToSpend } : {}),
        ...(loyaltyPointsToSpend > 0 && redeemedServiceIds.length > 0
          ? { loyaltyServiceIds: redeemedServiceIds }
          : {}),
        ...(formData.usePlan ? { coveredByPlan: true } : {}),
        // Send serviceId for single-service bookings so server can resolve day-based pricing
        ...(selectedServices.length === 1 ? { serviceId: selectedServices[0]!.id } : {}),
      }},
      {
        onSuccess: (created) => {
          // Keep every active token on the public booking page so the client can
          // choose which appointment to manage when returning to the link.
          if (created?.cancelToken) {
            if (shopId) {
              addPendingAppointmentToken(tokensStorageKey, storageKey, created.cancelToken);
            }
            setConfirmedToken(created.cancelToken);
          }
          // Persist name+phone so the client doesn't have to retype next visit
          if (formData.name && formData.phone) {
            if (!isBookingForAnotherPerson) {
              saveClientInfo(clientInfoKey, {
                name: formData.name,
                lastName: formData.lastName,
                phone: formData.phone,
              });
            }
            const savedContact = readClientInfo(clientInfoKey);
            const primaryProfile = isBookingForAnotherPerson &&
              savedContact?.name &&
              savedContact.lastName
              ? {
                  name: savedContact.name,
                  lastName: savedContact.lastName,
                  phone: normalizeFamilyPhone(formData.phone),
                  isPrimary: true,
                }
              : undefined;
            setFamilyProfiles(saveFamilyProfile(familyProfileStorageKey, {
              name: formData.name.trim(),
              lastName: formData.lastName.trim(),
              phone: normalizeFamilyPhone(formData.phone),
              isPrimary: !isBookingForAnotherPerson,
            }, primaryProfile));
          }
          // Register push subscription (collected before booking) now that we have the cancelToken
          if (pendingPushSub && created?.cancelToken && created?.scheduledAt) {
            const json = pendingPushSub;
            if (json.endpoint && json.keys?.p256dh && json.keys?.auth) {
              fetch(`${BASE}/api/push/subscribe`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  cancelToken: created.cancelToken,
                  scheduledAt: created.scheduledAt,
                  endpoint: json.endpoint,
                  p256dh: json.keys.p256dh,
                  auth: json.keys.auth,
                }),
              }).catch(() => {});
              fetch(`${BASE}/api/push/reengagement-subscribe`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  cancelToken: created.cancelToken,
                  endpoint: json.endpoint,
                  p256dh: json.keys.p256dh,
                  auth: json.keys.auth,
                }),
              }).catch(() => {});
            }
          }
          setConfirmed(true);
        },
        onError: (err: any) => {
          const msg = err?.response?.data?.error || err?.message || "Erro ao confirmar agendamento";
          toast({ title: msg, variant: "destructive" });
        },
      }
    );
  };

  const selectedBarber = formData.barberId
    ? barbers?.find(b => b.id.toString() === formData.barberId)
    : undefined;

  const comboParams = shopId ? { shopId } : {};
  const { data: comboDiscounts } = useListComboDiscounts(
    comboParams,
    {
      query: {
        queryKey: getListComboDiscountsQueryKey(comboParams),
        refetchOnMount: "always",
        refetchOnWindowFocus: true,
        refetchInterval: 30_000,
      },
    }
  );

  const normalizedPhone = formData.phone.replace(/\D/g, "");
  const checkNoShowWarning = async (phone: string): Promise<boolean> => {
    const digits = phone.replace(/\D/g, "");
    if (!shopId || digits.length < 10 || adminUser) return false;
    const checkKey = `${shopId}:${digits}`;
    const previousCheck = checkedNoShowPhones.current.get(checkKey);
    if (previousCheck) return previousCheck !== "none";
    checkedNoShowPhones.current.set(checkKey, "checking");

    try {
      const params = new URLSearchParams({ phone: digits, shopId });
      const response = await fetch(`${BASE}/api/b/client?${params}`, { cache: "no-store" });
      if (!response.ok) {
        checkedNoShowPhones.current.set(checkKey, "none");
        return false;
      }
      const result = await response.json() as { noShowWarningId?: number | null } | null;
      const warningId = result?.noShowWarningId;
      if (!warningId) {
        checkedNoShowPhones.current.set(checkKey, "none");
        return false;
      }

      const acknowledgedKey = `barber_no_show_warning_${shopId}_${digits}`;
      if (localStorage.getItem(acknowledgedKey) === String(warningId)) {
        checkedNoShowPhones.current.set(checkKey, "none");
        return false;
      }

      checkedNoShowPhones.current.set(checkKey, "warning");
      setActiveNoShowWarningId(warningId);
      setNoShowWarningSeconds(30);
      setShowNoShowWarning(true);
      return true;
    } catch {
      // Do not prevent a customer from booking if the optional warning check fails.
      checkedNoShowPhones.current.set(checkKey, "none");
      return false;
    }
  };

  useEffect(() => {
    if (step > 0 && normalizedPhone.length >= 10) {
      void checkNoShowWarning(formData.phone);
    }
  // Existing-client and child bookings can start after the contact step.
  // The per-phone set prevents duplicate checks during the normal step flow.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, normalizedPhone, shopId, adminUser]);

  useEffect(() => {
    if (!showNoShowWarning) return;
    if (noShowWarningSeconds <= 0) {
      checkedNoShowPhones.current.set(`${shopId}:${normalizedPhone}`, "none");
      if (activeNoShowWarningId !== null && shopId) {
        try {
          localStorage.setItem(
            `barber_no_show_warning_${shopId}_${normalizedPhone}`,
            String(activeNoShowWarningId),
          );
        } catch {
          // Keep the booking available if browser storage is disabled.
        }
      }
      setShowNoShowWarning(false);
      setStep(1);
      return;
    }
    const timeout = window.setTimeout(() => setNoShowWarningSeconds((remaining) => remaining - 1), 1000);
    return () => window.clearTimeout(timeout);
  }, [showNoShowWarning, noShowWarningSeconds, activeNoShowWarningId, shopId, normalizedPhone]);

  const loyaltyQueryParams = { ...(shopId ? { shopId } : {}), phone: normalizedPhone };
  // Pre-load loyalty and subscription data as soon as phone is valid so they're
  // ready when the user reaches step 1 — prevents the points modal from failing
  // to open on the first service click due to stale undefined balance.
  // Only query loyalty/subscription when shopId is resolved (public links load
  // shopId asynchronously from slug resolution; querying before causes 400).
  const { data: loyaltyBalance } = useGetLoyaltyBalance(
    loyaltyQueryParams,
    { query: { queryKey: getGetLoyaltyBalanceQueryKey(loyaltyQueryParams), enabled: normalizedPhone.length >= 8 && !!shopId } }
  );
  const { data: subscriptionCheck } = useCheckSubscription(
    { ...(shopId ? { shopId } : {}), phone: normalizedPhone },
    { query: { queryKey: getCheckSubscriptionQueryKey({ ...(shopId ? { shopId } : {}), phone: normalizedPhone }), enabled: normalizedPhone.length >= 8 && !!shopId } }
  );

  // Services this barber can perform (empty serviceIds = all services).
  const eligibleServicesAll = React.useMemo(() => {
    if (!services) return [];
    if (!selectedBarber) return services;
    if (selectedBarber.serviceIds.length === 0) return services;
    return services.filter(s => selectedBarber.serviceIds.includes(s.id));
  }, [services, selectedBarber]);

  const selectedServices = React.useMemo(
    () => (services ?? []).filter(s => formData.serviceIds.includes(s.id)),
    [services, formData.serviceIds]
  );
  const getEffectiveServicePrice = (service: typeof selectedServices[number], date: Date) => {
    return resolveEffectiveServicePrice(service, date);
  };
  const servicesWithDayDiscount = selectedServices.filter(service =>
    (service.dayPricing ?? []).some(dayPrice =>
      Number.isFinite(Number(dayPrice.price)) && Number(dayPrice.price) < Number(service.price)
    )
  );
  const servicesWithoutSelectedDayDiscount = servicesWithDayDiscount.filter(service =>
    getPromotionalServicePrice(service, formData.date) === null
  );
  const dayDiscountMessage = servicesWithoutSelectedDayDiscount.length === 0
    ? null
    : servicesWithoutSelectedDayDiscount.length === servicesWithDayDiscount.length
      ? "O desconto não se aplica neste dia."
      : "O desconto não se aplica a todos os serviços neste dia.";

  const totalDurationRaw = selectedServices.reduce((acc, s) => acc + s.durationMinutes, 0);
  const totalPriceRaw = getTotalServicePrice(selectedServices, formData.date);

  // Pre-declare loyalty state for combo dependency
  const useLoyaltyPoints = redeemedServiceIds.length > 0;

  const matchingCombos = React.useMemo(() => {
    if ((settings as any)?.combosEnabled === false) return [];
    if (!comboDiscounts || selectedServices.length < 2) return [];
    const selectedIds = formData.serviceIds;
    return comboDiscounts.filter(c =>
      c.enabled !== false &&
      (c.serviceIds as number[]).length >= 2 &&
      (c.serviceIds as number[]).every(id => selectedIds.includes(id))
    );
  }, [comboDiscounts, formData.serviceIds, selectedServices.length, settings]);

  const bestCombo = React.useMemo(() => {
    if (!matchingCombos.length) return null;
    return [...matchingCombos].sort((a, b) => {
      const va = a.discountType === "value" ? a.discountPercent : (totalPriceRaw * a.discountPercent) / 100;
      const vb = b.discountType === "value" ? b.discountPercent : (totalPriceRaw * b.discountPercent) / 100;
      return vb - va;
    })[0];
  }, [matchingCombos, totalPriceRaw]);

  const bestTimeCombo = React.useMemo(
    () => [...matchingCombos].sort((a, b) => (b.timeDiscountMinutes ?? 0) - (a.timeDiscountMinutes ?? 0))[0] ?? null,
    [matchingCombos],
  );

  // Price discount: only when not using loyalty points (can't stack combo + points)
  const appliedCombo = useLoyaltyPoints ? null : bestCombo;

  // Price and time benefits can come from different matching combos.
  const comboTimeDiscount = bestTimeCombo?.timeDiscountMinutes ?? 0;
  const totalDuration = Math.max(5, totalDurationRaw - comboTimeDiscount);

  // For percentage combos, apply the discount only to the services that are
  // part of the combo — not to every selected service. A fixed-value combo
  // always deducts the same amount regardless of extra services.
  const comboServicesPrice = appliedCombo
    ? selectedServices
        .filter(s => (appliedCombo.serviceIds as number[]).includes(s.id))
        .reduce((acc, s) => acc + getEffectiveServicePrice(s, formData.date), 0)
    : 0;
  const discountAmount = appliedCombo
    ? appliedCombo.discountType === "value"
      ? Number(appliedCombo.discountPercent)
      : (comboServicesPrice * Number(appliedCombo.discountPercent)) / 100
    : 0;
  const comboTotalPrice = Math.max(0, totalPriceRaw - discountAmount);

  // Loyalty discount
  const loyaltyAvailableDiscount = loyaltyBalance?.enabled && loyaltyBalance.pointsPerRedemptionUnit > 0
    ? Math.floor(loyaltyBalance.points / loyaltyBalance.pointsPerRedemptionUnit)
    : 0;
  // Points already committed to services the client chose to redeem
  const loyaltyAlreadyCommitted = selectedServices
    .filter(s => redeemedServiceIds.includes(s.id))
    .reduce((acc, s) => acc + getEffectiveServicePrice(s, formData.date), 0);
  // Remaining discount budget available for additional redemptions
  const loyaltyRemainingDiscount = Math.max(0, loyaltyAvailableDiscount - loyaltyAlreadyCommitted);
  // Expiration guidance is useful only when a redemption target and a
  // separate qualifying paid service exist in the catalog.
  const hasRedeemableService = loyaltyBalance?.enabled === true &&
    loyaltyAvailableDiscount > 0 &&
    eligibleServicesAll.some((service) =>
      canRedeemPointsOnService(getEffectiveServicePrice(service, formData.date), loyaltyAvailableDiscount) &&
      hasAdditionalPaidServiceAbovePoints(
        eligibleServicesAll.map((candidate) => ({
          serviceId: candidate.id,
          price: getEffectiveServicePrice(candidate, formData.date),
        })),
        service.id,
        loyaltyAvailableDiscount,
      ),
    );
  // Auto-clear plan selection when loyalty is active (can't combine)
  useEffect(() => {
    if (useLoyaltyPoints && formData.usePlan) {
      setFormData(prev => ({ ...prev, usePlan: false }));
    }
  }, [useLoyaltyPoints, formData.usePlan]);

  // After booking confirmation, open the appointment preview with a full
  // navigation. This is more reliable on iPhone Safari/PWA contexts than
  // leaving the booking form in the browser history.
  // Falls back to localStorage in case confirmedToken state wasn't set.
  useEffect(() => {
    if (!confirmed) return;
    let token = confirmedToken;
    if (!token) {
      try {
        token = localStorage.getItem(storageKey);
      } catch {
        token = null;
      }
    }
    if (!token) return;
    const timer = setTimeout(() => {
      window.location.replace(getAppointmentPath(token, shopId));
    }, 5000);
    return () => clearTimeout(timer);
  }, [confirmed, confirmedToken, shopId, storageKey]);
  const loyaltyDiscountAmount = useLoyaltyPoints
    ? Math.min(
        loyaltyAvailableDiscount,
        selectedServices
          .filter(s => redeemedServiceIds.includes(s.id))
          .reduce((acc, s) => acc + getEffectiveServicePrice(s, formData.date), 0)
      )
    : 0;
  const loyaltyPointsToSpend = useLoyaltyPoints && loyaltyBalance?.pointsPerRedemptionUnit
    ? Math.ceil(loyaltyDiscountAmount * loyaltyBalance.pointsPerRedemptionUnit)
    : 0;
  const totalPriceRawLoyalty = Math.max(0, comboTotalPrice - loyaltyDiscountAmount);

  // Subscription plan logic
  const hasActivePlan = subscriptionCheck?.active === true;
  const planCredits = subscriptionCheck?.creditsRemaining ?? 0;
  const planTotal = subscriptionCheck?.creditsTotal ?? 0;
  const planExpired = subscriptionCheck?.expiresAt ? new Date(subscriptionCheck.expiresAt) < new Date() : false;
  const planCreditCost = Math.ceil(totalPriceRawLoyalty);
  const planEnoughCredits = planCredits >= planCreditCost;
  // When using plan, price is 0 (covered by subscription credits). Cannot combine with loyalty points.
  const usePlan = formData.usePlan && hasActivePlan && !planExpired && planEnoughCredits && redeemedServiceIds.length === 0;
  const totalPrice = usePlan ? 0 : totalPriceRawLoyalty;

  // Backend already filters to active barbers via activeOnly=true.
  const activeBarbers = barbers ?? [];
  const needsBarberStep = activeBarbers.length >= 2;
  const barberBusynessQueries = useQueries({
    queries: activeBarbers.map((barber) => ({
      queryKey: ["public-barber-busyness", slugProp, barber.id],
      queryFn: async (): Promise<BarberBusyness> => {
        if (!slugProp) {
          throw new Error("Slug da barbearia não informado");
        }
        const params = new URLSearchParams({ barberId: barber.id.toString() });
        const response = await fetch(
          `${BASE}/api/b/${encodeURIComponent(slugProp)}/busyness?${params.toString()}`,
          { cache: "no-store" },
        );
        if (!response.ok) {
          throw new Error("Não foi possível consultar a disponibilidade");
        }
        return response.json() as Promise<BarberBusyness>;
      },
      enabled: Boolean(slugProp) && needsBarberStep,
      staleTime: 30_000,
      refetchInterval: BUSYNESS_REFRESH_INTERVAL_MS,
      refetchIntervalInBackground: false,
      refetchOnWindowFocus: true,
    })),
  });
  const barberBusynessById = React.useMemo(() => {
    const result = new Map<number, BarberBusyness>();
    activeBarbers.forEach((barber, index) => {
      const data = barberBusynessQueries[index]?.data;
      if (data) result.set(barber.id, data);
    });
    return result;
  }, [activeBarbers, barberBusynessQueries]);
  const bookingWeekly = (selectedBarber?.weeklySchedule ?? settings?.weeklySchedule) as
    | Partial<Record<typeof WEEKDAY_KEYS[number], BookingDaySchedule>>
    | null
    | undefined;
  const bookingDayOptions = React.useMemo(() => {
    const maxDays = Math.max(1, Number((settings as any)?.maxBookingDays ?? 7));
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return Array.from({ length: maxDays }, (_, i) => {
      const day = new Date(today);
      day.setDate(today.getDate() + i);
      return day;
    }).filter((day) => !bookingWeekly?.[WEEKDAY_KEYS[day.getDay()]]?.closed);
  }, [settings, bookingWeekly]);
  const isBookingDateClosed = (date: Date) =>
    Boolean(bookingWeekly?.[WEEKDAY_KEYS[date.getDay()]]?.closed);
  const stepLabels = needsBarberStep ? STEP_LABELS_WITH_BARBER : STEP_LABELS_BASE;
  // The booking order is day → service → time → review → payment,
  // with barber selection inserted before the day when the shop has multiple barbers.
  const indicatorStep = needsBarberStep
    ? (step === 0 ? 1 : pickingBarber ? 2 : step === 1 ? 3 : step + 2)
    : step + 1;
  const isDaySelectionScreen = step === 1 && !pickingBarber;

  // Auto-select the single barber (or none) and skip the picker.
  useEffect(() => {
    if (!barbers) return;
    if (barbers.length >= 2) return;
    setPickingBarber(false);
    const onlyId = barbers[0]?.id.toString() ?? "";
    setFormData(prev => (prev.barberId === onlyId ? prev : { ...prev, barberId: onlyId }));
  }, [barbers]);

  useEffect(() => {
    if (bookingDayOptions.length === 0) return;
    const hasOpenSelectedDate = bookingDayOptions.some(
      (day) => day.toDateString() === formData.date.toDateString(),
    );
    if (!hasOpenSelectedDate) {
      setFormData((prev) => ({ ...prev, date: bookingDayOptions[0]!, time: "" }));
    }
  }, [bookingDayOptions, formData.date]);

  // When the public link is opened outside today's business hours, start on
  // the next open day. During business hours, keep today selected so the
  // "Nenhum horário disponível" notice can explain that today's slots are full.
  const autoAdvancedOutsideHours = React.useRef(false);
  useEffect(() => {
    if (autoAdvancedOutsideHours.current || !settings || !barbers || bookingDayOptions.length === 0) return;
    // Wait for the selected barber's schedule when the shop has barber-specific
    // schedules; otherwise the initial fallback could make the wrong decision.
    if (barbers.length > 0 && !selectedBarber) return;

    const now = new Date();
    const today = new Date(now);
    today.setHours(0, 0, 0, 0);
    if (formData.date.toDateString() !== today.toDateString()) {
      autoAdvancedOutsideHours.current = true;
      return;
    }

    const todaySchedule = bookingWeekly?.[WEEKDAY_KEYS[today.getDay()]];
    const currentMinutes = now.getHours() * 60 + now.getMinutes();
    const openMinutes = parseBookingTime(todaySchedule?.open, DEFAULT_OPEN_MINUTES);
    const closeMinutes = parseBookingTime(todaySchedule?.close, DEFAULT_CLOSE_MINUTES);
    const outsideBusinessHours = todaySchedule?.closed === true ||
      currentMinutes < openMinutes ||
      currentMinutes >= closeMinutes;

    autoAdvancedOutsideHours.current = true;
    if (!outsideBusinessHours) return;

    const nextOpenDay = bookingDayOptions.find((day) => day.getTime() > today.getTime());
    if (nextOpenDay) {
      setFormData((prev) => ({ ...prev, date: nextOpenDay, time: "" }));
    }
  }, [
    bookingDayOptions,
    bookingWeekly,
    barbers,
    formData.date,
    needsBarberStep,
    selectedBarber,
    settings,
  ]);

  // Sync selected service IDs whenever the eligible services list changes (e.g. after
  // the barber loads and filters which services they can perform). This prevents
  // formData.serviceIds from referencing services no longer in eligibleServicesAll,
  // which would cause the count and price to be out of sync.
  useEffect(() => {
    if (eligibleServicesAll.length === 0) return;
    const eligibleIds = new Set(eligibleServicesAll.map(s => s.id));
    setFormData(prev => {
      const filtered = prev.serviceIds.filter(id => eligibleIds.has(id));
      if (filtered.length === prev.serviceIds.length) return prev;
      return { ...prev, serviceIds: filtered, time: "" };
    });
  }, [eligibleServicesAll]);

  const handleBarberPick = (barberId: number) => {
    setFormData(prev => ({ ...prev, barberId: barberId.toString(), serviceIds: [], time: "" }));
    setPickingBarber(false);
  };

  type ServiceExclusion = { services: [number, number]; enabled: boolean };
  const serviceExclusions = (settings as any)?.serviceRestrictionsEnabled === false
    ? []
    : ((settings?.serviceExclusions ?? []) as unknown[])
        .map((item): ServiceExclusion =>
          Array.isArray(item)
            ? { services: [item[0], item[1]] as [number, number], enabled: true }
            : item as ServiceExclusion
        )
        .filter(e => e.enabled !== false);

  const handleToggleService = (serviceId: number) => {
    setFormData(prev => {
      const alreadySelected = prev.serviceIds.includes(serviceId);
      if (alreadySelected) {
        const ids = prev.serviceIds.filter(id => id !== serviceId);
        const remainingSelectedServices = ids.flatMap((id) => {
          const service = services?.find((candidate) => candidate.id === id);
          return service
            ? [{
                serviceId: service.id,
                price: getEffectiveServicePrice(service, formData.date),
                redeemed: redeemedServiceIds.includes(service.id),
              }]
            : [];
        });
        const wouldBreakRedemption = redeemedServiceIds.some((redemptionServiceId) =>
          redemptionServiceId !== serviceId &&
          !hasAdditionalPaidServiceAbovePoints(
            remainingSelectedServices,
            redemptionServiceId,
            loyaltyAvailableDiscount,
          ),
        );
        if (wouldBreakRedemption) {
          alert(
            `Para manter o resgate, deixe outro serviço pago acima de R$ ${loyaltyAvailableDiscount.toFixed(2).replace(".", ",")} no agendamento. Remova o resgate de pontos antes de retirar esse serviço.`,
          );
          return prev;
        }
        setRedeemedServiceIds(r => r.filter(id => id !== serviceId));
        return { ...prev, serviceIds: ids, time: "" };
      }
      // Check if any currently selected service is excluded from this one
      const blockedBy = prev.serviceIds.find(selectedId =>
        serviceExclusions.some(pair =>
          (pair.services[0] === selectedId && pair.services[1] === serviceId) ||
          (pair.services[0] === serviceId && pair.services[1] === selectedId)
        )
      );
      if (blockedBy) {
        const blockedName = services?.find(s => s.id === serviceId)?.name ?? "Esse serviço";
        const currentName = services?.find(s => s.id === blockedBy)?.name ?? "o serviço selecionado";
        alert(`Não é possível escolher ${blockedName} junto com ${currentName}. Remova ${currentName} primeiro.`);
        return prev;
      }
      return { ...prev, serviceIds: [...prev.serviceIds, serviceId], time: "" };
    });
  };

  const handleServicesConfirm = () => {
    if (selectedServices.length === 0) return;
    setStep(3);
  };

  const paymentEnableNow = settings?.paymentEnableNow ?? false;
  const paymentEnableOnSite = settings?.paymentEnableOnSite ?? true;
  const pixKey = settings?.pixKey ?? null;
  const prepaymentBonusPoints = settings?.loyaltyConfig?.prepaymentBonusPoints ?? 0;
  const enabledPayments = ([
    paymentEnableNow ? ("now" as const) : null,
    paymentEnableOnSite ? ("on_site" as const) : null,
  ].filter(Boolean)) as Array<"now" | "on_site">;

  useEffect(() => {
    if (enabledPayments.length === 0) return;
    if (!enabledPayments.includes(formData.paymentMethod)) {
      setFormData(prev => ({ ...prev, paymentMethod: enabledPayments[0] }));
    }
  }, [enabledPayments.join(","), formData.paymentMethod]);

  const dateKey = `${formData.date.getFullYear()}-${(formData.date.getMonth()+1).toString().padStart(2,"0")}-${formData.date.getDate().toString().padStart(2,"0")}`;
  const availabilityBarberId = formData.barberId ? parseInt(formData.barberId, 10) : undefined;
  const availabilityParams = {
    ...(shopId ? { shopId } : {}),
    date: dateKey,
    serviceDuration: totalDuration,
    ...(availabilityBarberId ? { barberId: availabilityBarberId } : {}),
  };
  const { data: availability, isFetching: loadingSlots } = useGetAvailability(
    availabilityParams,
    { query: {
      queryKey: getGetAvailabilityQueryKey(availabilityParams),
      enabled: step === 3 && totalDuration > 0 && !pickingBarber && !isBookingDateClosed(formData.date),
    } }
  );
  const scheduledDuration = availability?.date === dateKey
    ? availability.scheduledDuration
    : totalDuration;
  const joinWaitlist = useJoinWaitlist();
  const leaveWaitlist = useLeaveWaitlist();
  const [joiningWaitlist, setJoiningWaitlist] = useState(false);
  const [waitlistNeedsPush, setWaitlistNeedsPush] = useState(false);
  const [leavingWaitlist, setLeavingWaitlist] = useState(false);

  const handleJoinWaitlist = async () => {
    if (!shopId || !formData.name.trim() || !formData.phone.trim() || selectedServices.length === 0) return;
    setJoiningWaitlist(true);
    setWaitlistNeedsPush(false);
    try {
      const pushSub = pendingPushSub ?? await handleEnablePush();
      if (!pushSub?.endpoint || !pushSub.keys?.p256dh || !pushSub.keys?.auth) {
        setWaitlistNeedsPush(true);
        toast({ title: "Ative as notificações para entrar na fila.", variant: "destructive" });
        return;
      }
      const entry = await joinWaitlist.mutateAsync({
        data: {
          shopId,
          clientName: `${formData.name.trim()} ${formData.lastName.trim()}`.trim(),
          clientPhone: formData.phone,
          serviceIds: selectedServices.map((service) => service.id),
          serviceName: selectedServices.map((service) => service.name).join(" + "),
          serviceDuration: totalDuration,
          barberId: availabilityBarberId ?? null,
          barberName: selectedBarber?.name ?? null,
          desiredDate: dateKey,
          endpoint: pushSub.endpoint,
          p256dh: pushSub.keys.p256dh,
          auth: pushSub.keys.auth,
        },
      });
      setJoinedWaitlistEntry(entry);
      if (entry.offerToken) {
        setWaitlistToken(entry.offerToken);
        try {
          localStorage.setItem(waitlistStorageKey, entry.offerToken);
        } catch {
          // The server entry remains valid if local storage is unavailable.
        }
        saveClientInfo(clientInfoKey, {
          name: formData.name,
          lastName: formData.lastName,
          phone: formData.phone,
        });
      }
    } catch (error: any) {
      toast({ title: error?.response?.data?.error ?? error?.message ?? "Não foi possível entrar na fila.", variant: "destructive" });
    } finally {
      setJoiningWaitlist(false);
    }
  };

  const handleLeaveWaitlist = async () => {
    if (!waitlistToken || leavingWaitlist) return;
    if (!window.confirm("Deseja sair da fila de espera?")) return;
    setLeavingWaitlist(true);
    try {
      await leaveWaitlist.mutateAsync({ token: waitlistToken });
      setWaitlistToken(null);
      setJoinedWaitlistEntry(null);
      try {
        localStorage.removeItem(waitlistStorageKey);
      } catch {
        // Ignore storage cleanup failures.
      }
      toast({ title: "Você saiu da fila de espera." });
    } catch (error: any) {
      toast({ title: error?.response?.data?.error ?? error?.message ?? "Não foi possível sair da fila.", variant: "destructive" });
    } finally {
      setLeavingWaitlist(false);
    }
  };

  // Clear selected time if it's no longer available after a refresh.
  useEffect(() => {
    if (!formData.time || !availability) return;
    const slot = availability.slots.find(s => s.time === formData.time);
    if (!slot || !slot.available) {
      setFormData(prev => ({ ...prev, time: "" }));
    }
  }, [availability, formData.time]);

  const showAppointmentChooser =
    !isNewBooking &&
    pendingQueriesSettled &&
    activePendingAppointments.length > 1;
  if (showAppointmentChooser) {
    return (
      <AppointmentChooser
        appointments={activePendingAppointments}
        onSelect={(token, action) => {
          const query = new URLSearchParams({ fromChooser: "1" });
          if (shopId) query.set("shopId", shopId);
          query.set("action", action);
          setLocation(`/agendamento/${encodeURIComponent(token)}?${query.toString()}`);
        }}
        onNewBooking={() => setLocation(`/booking?${shopId ? `shopId=${encodeURIComponent(shopId)}&` : ""}novo=1`)}
      />
    );
  }

  if (familyPickerVisible && !adminUser) {
    return (
      <div
        className="min-h-screen px-5 py-7 text-foreground sm:px-8 sm:py-10"
        style={{
          background: `radial-gradient(ellipse at 50% -20%, ${AMBER_SOFT.replace("0.15", "0.11")}, transparent 48%), hsl(var(--background))`,
        }}
      >
        <div className="mx-auto w-full max-w-[440px]">
          <div className="mb-10 flex items-center gap-2">
            <span
              className="flex h-8 w-8 items-center justify-center rounded-xl border"
              style={{ borderColor: "hsl(38 88% 55% / 0.4)", backgroundColor: AMBER_SOFT, color: AMBER }}
            >
              <Scissors className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="text-[11px] font-extrabold uppercase tracking-[0.17em]" style={{ color: AMBER }}>
              AgendaPlay
            </span>
          </div>

          <header className="mb-8">
            <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.16em]" style={{ color: AMBER }}>
              Para quem é o corte?
            </p>
            <h1 className="max-w-[360px] text-[34px] font-bold leading-[1.08] tracking-[-0.045em] sm:text-[39px]">
              Quem vai cortar o cabelo?
            </h1>
            <p className="mt-3 max-w-[370px] text-sm leading-6 text-muted-foreground">
              Escolha você ou um familiar. O telefone continua sendo o contato do agendamento.
            </p>
          </header>

          {addingFamilyMember ? (
            <div
              className="space-y-5 rounded-[22px] border p-5 sm:p-6"
              style={{
                backgroundColor: "hsl(0 0% 8%)",
                borderColor: "hsl(0 0% 20%)",
                boxShadow: "0 16px 36px rgba(0, 0, 0, .18)",
              }}
              data-testid="family-member-form"
            >
              <div className="flex items-start gap-3">
                <span
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[14px] border"
                  style={{ borderColor: "hsl(38 88% 55% / 0.2)", backgroundColor: "hsl(38 30% 12%)", color: AMBER }}
                >
                  <CirclePlus className="h-5 w-5" aria-hidden="true" />
                </span>
                <div>
                  <h2 className="text-[17px] font-bold">Adicionar familiar</h2>
                  <p className="mt-1 text-[13px] text-muted-foreground">
                    Informe o nome de quem vai receber o corte.
                  </p>
                </div>
              </div>
              <div className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="family-first-name" className="text-xs font-semibold">Nome</Label>
                  <Input
                    id="family-first-name"
                    data-testid="input-family-first-name"
                    value={formData.name}
                    onChange={(event) => setFormData((previous) => ({ ...previous, name: event.target.value }))}
                    placeholder="Nome"
                    autoFocus
                    className="h-12 rounded-xl px-4"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="family-last-name" className="text-xs font-semibold">Sobrenome</Label>
                  <Input
                    id="family-last-name"
                    data-testid="input-family-last-name"
                    value={formData.lastName}
                    onChange={(event) => setFormData((previous) => ({ ...previous, lastName: event.target.value }))}
                    placeholder="Sobrenome"
                    className="h-12 rounded-xl px-4"
                  />
                </div>
              </div>
              <div
                className="flex items-start gap-3 rounded-xl border px-4 py-3 text-xs leading-5"
                style={{ borderColor: "hsl(38 88% 55% / 0.15)", backgroundColor: "hsl(38 30% 10%)", color: "hsl(42 26% 72%)" }}
              >
                <Phone className="mt-0.5 h-4 w-4 shrink-0" style={{ color: AMBER }} aria-hidden="true" />
                <p>O telefone informado nos dados de contato continua valendo para todos da família.</p>
              </div>
              <div className="grid grid-cols-[.8fr_1.2fr] gap-3">
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleCancelAddingFamilyMember}
                  className="h-12 rounded-xl font-semibold"
                >
                  <ChevronLeft className="mr-1 h-4 w-4" aria-hidden="true" />
                  Voltar
                </Button>
                <Button
                  type="button"
                  data-testid="button-continue-family-member"
                  disabled={!formData.name.trim() || !formData.lastName.trim()}
                  onClick={handleContinueWithNewFamilyMember}
                  className="h-12 rounded-xl font-semibold"
                  style={{ backgroundColor: AMBER_DEEP, color: "hsl(0 0% 8%)" }}
                >
                  Continuar
                  <ChevronRight className="ml-1 h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
            </div>
          ) : (
            <div data-testid="family-member-picker">
              <div className="mb-3 flex items-center justify-between px-1">
                <h2 className="text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">
                  Perfis disponíveis
                </h2>
                <span className="text-[11px] font-medium text-muted-foreground">
                  {familyProfiles.length} {familyProfiles.length === 1 ? "perfil" : "perfis"}
                </span>
              </div>
              <div className="space-y-3">
                {familyProfiles.map((profile, index) => (
                  <button
                    key={`${normalizeFamilyPhone(profile.phone)}-${profile.name}-${profile.lastName}-${index}`}
                    type="button"
                    data-testid={`button-family-profile-${index}`}
                    aria-label={`Agendar para ${profile.name} ${profile.lastName}`}
                    onClick={() => handleSelectFamilyProfile(profile)}
                    className="group flex w-full items-center gap-4 rounded-[20px] border p-4 text-left transition-all hover:-translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                    style={{
                      backgroundColor: "hsl(0 0% 8%)",
                      borderColor: "hsl(0 0% 20%)",
                      boxShadow: "0 16px 36px rgba(0, 0, 0, .18)",
                    }}
                  >
                    <span
                      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[16px]"
                      style={{
                        backgroundColor: profile.isPrimary ? AMBER : "hsl(0 0% 13%)",
                        color: profile.isPrimary ? "hsl(0 0% 8%)" : AMBER,
                      }}
                    >
                      {profile.isPrimary
                        ? <User className="h-5 w-5" aria-hidden="true" />
                        : <UsersRound className="h-5 w-5" aria-hidden="true" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-base font-bold tracking-[-0.02em]">
                        {profile.name} {profile.lastName}
                      </span>
                      <span className="mt-1 block text-xs font-medium text-muted-foreground">
                        {profile.isPrimary ? "Você" : "Familiar"}
                      </span>
                    </span>
                    <span
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border transition-colors group-hover:bg-amber-400/10"
                      style={{ borderColor: "hsl(38 88% 55% / 0.4)", color: AMBER }}
                    >
                      <ChevronRight className="h-4 w-4" aria-hidden="true" />
                    </span>
                  </button>
                ))}
              </div>
              <Button
                type="button"
                data-testid="button-add-family-member"
                variant="outline"
                className="mt-4 h-[58px] w-full rounded-[17px] border-dashed font-bold"
                style={{ borderColor: "hsl(38 88% 55% / 0.4)", backgroundColor: "hsl(38 30% 10%)", color: AMBER }}
                onClick={handleAddFamilyMember}
              >
                <CirclePlus className="mr-2 h-[18px] w-[18px]" aria-hidden="true" />
                Agendar para outra pessoa
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="mt-3 h-11 w-full rounded-xl text-[13px] font-semibold text-muted-foreground hover:bg-white/5"
                onClick={() => {
                  setFamilyPickerVisible(false);
                  setStep(0);
                }}
              >
                Voltar aos dados de contato
              </Button>
              <div
                className="mt-4 flex items-center justify-center gap-2 px-2 text-center text-[11px] leading-5"
                style={{ color: "hsl(0 0% 52%)" }}
              >
                <Phone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <p>O telefone de contato é compartilhado por todos os perfis da família.</p>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className={`min-h-screen bg-background text-foreground px-4 flex flex-col items-center ${isDaySelectionScreen ? "pt-6" : "pt-10"} pb-24 sm:py-10 sm:pb-10`}>
      <div className={`max-w-md w-full ${isDaySelectionScreen ? "space-y-5 sm:space-y-8" : "space-y-8"}`}>
        <div className={`text-center ${isDaySelectionScreen ? "space-y-2" : "space-y-4"}`}>
          <div
            className="mx-auto rounded-full flex items-center justify-center overflow-hidden"
            style={{
              width: isDaySelectionScreen ? 64 : 88,
              height: isDaySelectionScreen ? 64 : 88,
              backgroundColor: AMBER_SOFT,
              border: `2px solid ${AMBER}`,
              color: AMBER,
            }}
          >
            {settings?.logoUrl ? (
              <img
                src={settings.logoUrl}
                alt={settings?.barbershopName || "Logo"}
                className="w-full h-full object-cover"
                data-testid="img-shop-logo"
              />
            ) : (
              <Scissors className="w-9 h-9" />
            )}
          </div>
          <h1 className={`${isDaySelectionScreen ? "text-xl sm:text-2xl" : "text-2xl"} font-bold tracking-tight`}>
            {settings?.barbershopName || "Barbearia"}
          </h1>
        </div>

        {/* Link desativado pelo dono da barbearia */}
        {(settings as any)?.bookingEnabled === false && (
          <div className="text-center space-y-3 py-6">
            <div
              className="mx-auto flex items-center justify-center rounded-full"
              style={{ width: 56, height: 56, backgroundColor: "hsl(0 70% 50% / 0.12)", color: "hsl(0 70% 60%)" }}
            >
              <X className="w-7 h-7" />
            </div>
            <h2 className="text-lg font-semibold">Agendamentos indisponíveis</h2>
            <p className="text-sm text-muted-foreground">No momento, os agendamentos estão temporariamente desativados. Tente novamente mais tarde ou entre em contato com a barbearia.</p>
          </div>
        )}

        {(settings as any)?.bookingEnabled !== false && (
          <StepIndicator
            current={indicatorStep}
            labels={stepLabels}
            compactOnMobile={isDaySelectionScreen}
          />
        )}

        {(settings as any)?.bookingEnabled !== false && activeWaitlistEntry && (
          <div
            className="mt-5 rounded-2xl p-4 space-y-3"
            style={{
              backgroundColor: "hsl(142 60% 40% / 0.12)",
              border: "1px solid hsl(142 60% 40% / 0.35)",
            }}
            data-testid="card-waitlist-status"
          >
            <div className="flex items-start gap-3">
              <div
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full"
                style={{ backgroundColor: "hsl(142 60% 40% / 0.18)" }}
              >
                <span className="text-lg">🔔</span>
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-base font-bold">
                  {activeWaitlistEntry.status === "offered" ? "Há um horário esperando por você" : "Você está na fila de espera"}
                </p>
                <p className="mt-1 text-sm leading-relaxed" style={{ color: "hsl(0 0% 65%)" }}>
                  {activeWaitlistEntry.status === "offered"
                    ? "Confira a notificação recebida para aceitar o horário antes que ele expire."
                    : `Avisaremos por notificação se surgir um horário compatível para ${activeWaitlistEntry.desiredDate.split("-").reverse().join("/")}.`}
                </p>
                <p className="mt-2 text-xs font-medium" style={{ color: "hsl(0 0% 75%)" }}>
                  {activeWaitlistEntry.serviceName}
                  {activeWaitlistEntry.barberName ? ` · ${activeWaitlistEntry.barberName}` : ""}
                </p>
              </div>
            </div>
            <button
              type="button"
              data-testid="button-leave-waitlist"
              onClick={handleLeaveWaitlist}
              disabled={leavingWaitlist}
              className="w-full rounded-lg px-4 py-2 text-sm font-semibold transition-opacity"
              style={{
                backgroundColor: "hsl(0 0% 10%)",
                color: "hsl(0 0% 78%)",
                border: "1px solid hsl(0 0% 24%)",
                cursor: leavingWaitlist ? "wait" : "pointer",
                opacity: leavingWaitlist ? 0.65 : 1,
              }}
            >
              {leavingWaitlist ? "Saindo da fila…" : "Sair da fila de espera"}
            </button>
          </div>
        )}

        {(settings as any)?.bookingEnabled !== false && step === 0 && (
          <div className="space-y-6">
            <div className="space-y-1">
              <h2 className="text-xl font-bold">Seus Dados</h2>
              <p className="text-sm text-muted-foreground">
                Informe seu nome e telefone para continuar com o agendamento.
              </p>
            </div>
            {!isNewBooking && (
              <p
                className="rounded-xl px-4 py-3 text-sm"
                style={{
                  backgroundColor: "hsl(38 88% 55% / 0.08)",
                  border: "1px solid hsl(38 88% 55% / 0.25)",
                  color: "hsl(0 0% 72%)",
                }}
              >
                Já tem um horário marcado? Abra o link individual exibido após a confirmação. Este link da barbearia inicia uma nova reserva.
              </p>
            )}
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="name-step0" className="text-sm font-semibold">Nome</Label>
                <div className="relative">
                  <User
                    className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4"
                    style={{ color: "hsl(0 0% 45%)" }}
                  />
                  <Input
                    id="name-step0"
                    data-testid="input-booking-name"
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    placeholder="João"
                    className="pl-9 h-11"
                    autoFocus
                  />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="lastname-step0" className="text-sm font-semibold">Sobrenome</Label>
                <Input
                  id="lastname-step0"
                  data-testid="input-booking-lastname"
                  value={formData.lastName}
                  onChange={(e) => setFormData({ ...formData, lastName: e.target.value })}
                  placeholder="Silva"
                  className="h-11"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="phone-step0" className="text-sm font-semibold">Telefone</Label>
                <Input
                  id="phone-step0"
                  data-testid="input-booking-phone"
                  type="tel"
                  value={formData.phone}
                  onChange={(e) => {
                    const digits = e.target.value.replace(/\D/g, "").slice(0, 11);
                    let masked = digits;
                    if (digits.length > 2) {
                      masked = `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
                      if (digits.length > 7) {
                        masked = `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
                      }
                    }
                    setFormData({ ...formData, phone: masked });
                  }}
                  placeholder="(11) 99999-9999"
                  className="h-11"
                />
              </div>
            </div>
            <button
              type="button"
              data-testid="button-continue-step0"
              disabled={!formData.name.trim() || !formData.lastName.trim() || formData.phone.replace(/\D/g, "").length < 10}
              onClick={async () => {
                saveClientInfo(clientInfoKey, {
                  name: formData.name.trim(),
                  lastName: formData.lastName.trim(),
                  phone: formData.phone,
                });
                const warningShown = await checkNoShowWarning(formData.phone);
                if (warningShown) return;
                const profiles = adminUser
                  ? []
                  : familyProfilesForContact(familyProfileStorageKey, formData.phone, readClientInfo(clientInfoKey));
                if (profiles.length > 0) {
                  setFamilyProfiles(profiles);
                  setFamilyPickerVisible(true);
                  return;
                }
                setIsFamilyAppointment(false);
                setStep(1);
              }}
              className="w-full rounded-xl text-center font-semibold transition-opacity"
              style={{
                height: 52,
                backgroundColor: AMBER_DEEP,
                color: "hsl(0 0% 100%)",
                border: "none",
                cursor: formData.name.trim() && formData.lastName.trim() && formData.phone.replace(/\D/g, "").length >= 10 ? "pointer" : "not-allowed",
                opacity: formData.name.trim() && formData.lastName.trim() && formData.phone.replace(/\D/g, "").length >= 10 ? 1 : 0.55,
              }}
            >
              Continuar
            </button>
          </div>
        )}

        {(settings as any)?.bookingEnabled !== false && step === 1 && pickingBarber && (
          <div className="space-y-4">
            <button
              type="button"
              onClick={() => { if (!urlChildName) setStep(0); }}
              data-testid="button-back-barber-to-step0"
              className="flex items-center gap-1 text-sm transition-opacity hover:opacity-70"
              style={{ background: "none", border: "none", color: "hsl(0 0% 65%)", cursor: "pointer", padding: 0 }}
            >
              <ChevronLeft className="w-4 h-4" />
              Voltar
            </button>
            <div className="space-y-1">
              <h2 className="text-xl font-bold">Escolha o profissional</h2>
              <p className="text-sm text-muted-foreground">
                Quem você prefere para o seu atendimento?
              </p>
            </div>
            <div className="space-y-3">
              {activeBarbers.map((b) => {
                const isSelected = formData.barberId === b.id.toString();
                const initials = b.name
                  .split(" ")
                  .slice(0, 2)
                  .map((n) => n.charAt(0).toUpperCase())
                  .join("");
                const busyness = barberBusynessById.get(b.id);
                const hasFewSlots = busyness?.dayClosed ||
                  busyness?.level === "high" ||
                  busyness?.level === "critical";
                const availabilityLabel = busyness
                  ? hasFewSlots ? "Poucas vagas" : "Bastante disponível"
                  : "Verificando disponibilidade";
                return (
                  <button
                    key={b.id}
                    type="button"
                    data-testid={`button-barber-${b.id}`}
                    onClick={() => handleBarberPick(b.id)}
                    className="w-full text-left rounded-2xl p-4 transition-all flex items-center gap-4"
                    style={{
                      backgroundColor: "hsl(0 0% 7%)",
                      border: `1px solid ${isSelected ? AMBER : "hsl(0 0% 14%)"}`,
                      cursor: "pointer",
                    }}
                  >
                    <div
                      className="w-14 h-14 rounded-full overflow-hidden flex-shrink-0 flex items-center justify-center"
                      style={{
                        backgroundColor: AMBER_SOFT,
                        color: AMBER,
                        fontWeight: 700,
                        fontSize: "1.05rem",
                        border: `1px solid ${AMBER}`,
                      }}
                    >
                      {b.photoUrl ? (
                        <img src={b.photoUrl} alt={b.name} className="w-full h-full object-cover" />
                      ) : (
                        <span>{initials || <User className="w-5 h-5" />}</span>
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold text-base">{b.name}</p>
                      {b.bio && <p className="text-xs text-muted-foreground mt-0.5 truncate">{b.bio}</p>}
                      <span
                        className="inline-flex mt-1.5 rounded-full px-2 py-0.5 text-[10px] font-semibold"
                        style={{
                          backgroundColor: hasFewSlots
                            ? "hsl(38 88% 55% / 0.15)"
                            : "hsl(142 70% 45% / 0.15)",
                          color: hasFewSlots
                            ? "hsl(38 88% 65%)"
                            : "hsl(142 70% 60%)",
                        }}
                      >
                        {availabilityLabel}
                      </span>
                    </div>
                    <ChevronRight className="w-5 h-5 flex-shrink-0" style={{ color: "hsl(0 0% 40%)" }} />
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {(settings as any)?.bookingEnabled !== false && step === 2 && !pickingBarber && (
          <div className="space-y-4">
            {needsBarberStep ? (
              <button
                type="button"
                onClick={() => { setStep(1); setPickingBarber(true); }}
                data-testid="button-back-to-barbers"
                className="flex items-center gap-1 text-sm transition-opacity hover:opacity-70"
                style={{ background: "none", border: "none", color: "hsl(0 0% 65%)", cursor: "pointer", padding: 0 }}
              >
                <ChevronLeft className="w-4 h-4" />
                Trocar profissional
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setStep(1)}
                data-testid="button-back-service-to-day"
                className="flex items-center gap-1 text-sm transition-opacity hover:opacity-70"
                style={{ background: "none", border: "none", color: "hsl(0 0% 65%)", cursor: "pointer", padding: 0 }}
              >
                <ChevronLeft className="w-4 h-4" />
                Voltar para escolha do dia
              </button>
            )}
            {selectedBarber && needsBarberStep && (
              <div
                className="rounded-xl p-3 flex items-center gap-3"
                style={{ backgroundColor: "hsl(0 0% 9%)", border: "1px solid hsl(0 0% 14%)" }}
              >
                <div
                  className="w-10 h-10 rounded-full overflow-hidden flex-shrink-0 flex items-center justify-center"
                  style={{ backgroundColor: AMBER_SOFT, color: AMBER, border: `1px solid ${AMBER}`, fontWeight: 700 }}
                >
                  {selectedBarber.photoUrl ? (
                    <img src={selectedBarber.photoUrl} alt={selectedBarber.name} className="w-full h-full object-cover" />
                  ) : (
                    <span className="text-xs">
                      {selectedBarber.name.split(" ").slice(0, 2).map((n) => n.charAt(0).toUpperCase()).join("")}
                    </span>
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs uppercase tracking-wide text-muted-foreground">Profissional</p>
                  <p className="font-semibold text-sm truncate">{selectedBarber.name}</p>
                </div>
              </div>
            )}
            <div className="space-y-1">
              <h2 className="text-xl font-bold">Escolha os serviços</h2>
              <p className="text-sm text-muted-foreground">Selecione um ou mais serviços</p>
            </div>

            {/* Loyalty banner — redemption requires a covered service and a separate higher-value service */}
            {loyaltyBalance?.enabled && hasRedeemableService && (
              <div
                className="flex items-center gap-2 px-4 py-3 rounded-xl text-sm font-medium"
                style={{ backgroundColor: `${AMBER}18`, border: `1px solid ${AMBER}55`, color: AMBER }}
              >
                <Star className="w-4 h-4 shrink-0" />
                <span>
                  Seus <strong>{loyaltyBalance.points} pontos</strong> valem até{" "}
                  <strong>R$ {loyaltyAvailableDiscount.toFixed(2).replace(".", ",")}</strong>.
                  Para resgatar um serviço desse valor ou menor, adicione também outro serviço pago acima desse valor.
                </span>
              </div>
            )}
            {hasRedeemableService &&
              loyaltyBalance.daysUntilExpiration !== null &&
              loyaltyBalance.daysUntilExpiration <= loyaltyBalance.expirationWarningDays && (
                <div
                  className="flex items-center gap-2 px-4 py-3 rounded-xl text-sm font-medium"
                  style={{ backgroundColor: "hsl(38 88% 55% / 0.12)", border: "1px solid hsl(38 88% 55% / 0.45)", color: AMBER }}
                >
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>
                    Seus pontos expiram{" "}
                    <strong>
                      {loyaltyBalance.daysUntilExpiration === 0
                        ? "hoje"
                        : loyaltyBalance.daysUntilExpiration === 1
                          ? "amanhã"
                          : `em ${loyaltyBalance.daysUntilExpiration} dias`}
                    </strong>
                    . Use-os antes que expirem.
                  </span>
                </div>
              )}

            <div className="space-y-3">
              {eligibleServicesAll.map((service) => {
                const isSelected = formData.serviceIds.includes(service.id);
                const effectivePrice = getEffectiveServicePrice(service, formData.date);
                const cardPriceDisplay = getServiceCardPriceDisplay(service, formData.date, showServicePrices);
                const isRedeemed = redeemedServiceIds.includes(service.id);
                const canRedeemTarget = loyaltyBalance?.enabled === true &&
                  canRedeemPointsOnService(effectivePrice, loyaltyRemainingDiscount);
                const hasQualifyingPaidService = hasAdditionalPaidServiceAbovePoints(
                  selectedServices.map((selectedService) => ({
                    serviceId: selectedService.id,
                    price: getEffectiveServicePrice(selectedService, formData.date),
                    redeemed: redeemedServiceIds.includes(selectedService.id),
                  })),
                  service.id,
                  loyaltyAvailableDiscount,
                );
                const canRedeemNow = canRedeemTarget && hasQualifyingPaidService;
                const isBlocked = !isSelected && serviceExclusions.some(pair =>
                  formData.serviceIds.some(selectedId =>
                    (pair.services[0] === selectedId && pair.services[1] === service.id) ||
                    (pair.services[0] === service.id && pair.services[1] === selectedId)
                  )
                );
                return (
                  <div key={service.id} className="relative">
                    <button
                      type="button"
                      data-testid={`button-service-${service.id}`}
                      onClick={() => {
                        if (!isSelected && !isBlocked) handleToggleService(service.id);
                      }}
                      className="w-full text-left rounded-2xl p-4 transition-all"
                      style={{
                        backgroundColor: isSelected ? "hsl(0 0% 10%)" : isBlocked ? "hsl(0 0% 5%)" : "hsl(0 0% 7%)",
                        border: `2px solid ${isSelected || canRedeemTarget ? AMBER : isBlocked ? "hsl(0 80% 35%)" : "hsl(0 0% 14%)"}`,
                        cursor: isSelected ? "default" : isBlocked ? "not-allowed" : "pointer",
                        opacity: isBlocked ? 0.6 : 1,
                      }}
                    >
                      <div className={`grid grid-cols-[4rem_minmax(0,1fr)_1.375rem] items-start gap-3 ${!showServicePrices ? "items-center" : ""}`}>
                        <div
                          className="w-16 h-16 rounded-xl overflow-hidden flex items-center justify-center shrink-0"
                          style={{
                            backgroundColor: "hsl(0 0% 10%)",
                            border: "1px solid hsl(0 0% 16%)",
                          }}
                        >
                          {service.imageUrl ? (
                            <img
                              src={service.imageUrl}
                              alt={service.name}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <Scissors className="w-6 h-6" style={{ color: AMBER }} />
                          )}
                        </div>
                        <div className="flex-1 min-w-0 space-y-2">
                          <div>
                            <p className="font-semibold text-base">{service.name}</p>
                          </div>
                          {service.description && (
                            <p className="text-sm text-muted-foreground mt-0.5">
                              {service.description}
                            </p>
                          )}
                          <div className="flex items-start gap-4 text-sm">
                            <span className="flex items-center gap-1 text-muted-foreground whitespace-nowrap">
                              <Clock className="w-3.5 h-3.5" />
                              {service.durationMinutes} min
                            </span>
                            {cardPriceDisplay && (
                              <span
                                className="flex items-center gap-1 font-semibold"
                                style={{ color: AMBER, whiteSpace: "nowrap" }}
                              >
                                {cardPriceDisplay.isPromotional ? (
                                  <span className="flex flex-col items-center gap-0.5">
                                    <span className="flex items-center gap-1">
                                      <span className="line-through opacity-60">
                                        R$ {cardPriceDisplay.regularPrice.toFixed(2).replace(".", ",")}
                                      </span>
                                      <span className="flex items-center gap-1" style={{ color: "hsl(142 71% 45%)" }}>
                                        <DollarSign className="w-3.5 h-3.5" />
                                        R$ {cardPriceDisplay.currentPrice.toFixed(2).replace(".", ",")}
                                      </span>
                                    </span>
                                     <span
                                       className="text-xs font-bold tracking-wide animate-pulse"
                                       style={{ color: "hsl(142 71% 45%)" }}
                                     >
                                       PROMOÇÃO
                                     </span>
                                  </span>
                                ) : (
                                  <>
                                    <DollarSign className="w-3.5 h-3.5" />
                                    R$ {cardPriceDisplay.currentPrice.toFixed(2).replace(".", ",")}
                                  </>
                                )}
                              </span>
                            )}
                            {isBlocked && (
                              <span
                                className="flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-full"
                                style={{ backgroundColor: "hsl(0 60% 25%)", color: "hsl(0 70% 55%)", border: "1px solid hsl(0 60% 35%)" }}
                              >
                                Seleção inválida
                              </span>
                            )}
                            {isSelected && isRedeemed && (
                              <span
                                className="flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-full"
                                style={{ backgroundColor: `${AMBER}22`, color: AMBER, border: `1px solid ${AMBER}55` }}
                              >
                                ⭐ Pago com pontos
                              </span>
                            )}
                            {isSelected && canRedeemNow && !isRedeemed && (
                              <span
                                className="flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-full"
                                style={{ backgroundColor: `${AMBER}18`, color: AMBER, border: `1px solid ${AMBER}44` }}
                              >
                                Pronto para trocar por pontos
                              </span>
                            )}
                            {isSelected && canRedeemTarget && !hasQualifyingPaidService && !isRedeemed && (
                              <span
                                className="flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-full"
                                style={{ backgroundColor: "hsl(0 0% 14%)", color: "hsl(0 0% 68%)", border: "1px solid hsl(0 0% 22%)" }}
                              >
                                Adicione outro serviço pago acima de R$ {loyaltyAvailableDiscount.toFixed(2).replace(".", ",")}
                              </span>
                            )}
                            {!isSelected && canRedeemTarget && (
                              <span
                                className="flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-full"
                                style={{ backgroundColor: `${AMBER}22`, color: AMBER, border: `1px solid ${AMBER}55` }}
                              >
                                Pode ser pago com pontos
                              </span>
                            )}
                          </div>
                        </div>
                        {!isSelected && (
                          <div
                            className="rounded-full flex items-center justify-center shrink-0 mt-1"
                            style={{
                              width: 22,
                              height: 22,
                              border: "2px solid hsl(0 0% 25%)",
                              backgroundColor: "transparent",
                            }}
                          />
                        )}
                      </div>
                    </button>
                    {isSelected && (
                      <button
                        type="button"
                        data-testid={`button-remove-service-${service.id}`}
                        onClick={() => handleToggleService(service.id)}
                        className="absolute top-3 right-3 rounded-full flex items-center justify-center transition-opacity hover:opacity-70"
                        style={{
                          width: 22,
                          height: 22,
                          backgroundColor: AMBER,
                          color: "hsl(0 0% 10%)",
                          border: "none",
                          cursor: "pointer",
                        }}
                        title="Remover serviço"
                      >
                        <X className="w-3 h-3" strokeWidth={3} />
                      </button>
                    )}
                    {isSelected && canRedeemNow && !isRedeemed && (
                      <button
                        type="button"
                        data-testid={`button-redeem-service-${service.id}`}
                        onClick={() => setPointsModal({
                          open: true,
                          serviceId: service.id,
                          serviceName: service.name,
                          servicePrice: effectivePrice,
                        })}
                        className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-semibold transition-opacity hover:opacity-80"
                        style={{ borderColor: `${AMBER}66`, color: AMBER, backgroundColor: `${AMBER}12` }}
                      >
                        <Star className="h-4 w-4" />
                        Trocar este serviço por até R$ {Math.min(effectivePrice, loyaltyRemainingDiscount).toFixed(2).replace(".", ",")} em pontos
                      </button>
                    )}
                    {isSelected && isRedeemed && (
                      <button
                        type="button"
                        data-testid={`button-remove-points-${service.id}`}
                        onClick={() => setRedeemedServiceIds((previous) => previous.filter((id) => id !== service.id))}
                        className="mt-2 w-full rounded-xl border border-border px-3 py-2 text-sm text-muted-foreground hover:text-foreground"
                      >
                        Remover desconto de pontos
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              data-testid="button-confirm-services"
              disabled={selectedServices.length === 0}
              onClick={handleServicesConfirm}
              className="w-full rounded-xl text-center font-semibold transition-opacity"
              style={{
                height: 52,
                backgroundColor: AMBER_DEEP,
                color: "hsl(0 0% 100%)",
                border: "none",
                cursor: selectedServices.length === 0 ? "not-allowed" : "pointer",
                opacity: selectedServices.length === 0 ? 0.45 : 1,
              }}
            >
              {selectedServices.length === 0
                ? "Selecione ao menos um serviço"
                : `Continuar — ${selectedServices.length} serviço${selectedServices.length > 1 ? "s" : ""} selecionado${selectedServices.length > 1 ? "s" : ""}`}
            </button>
          </div>
        )}

        {(settings as any)?.bookingEnabled !== false && <Card className="border-border bg-card shadow-2xl overflow-hidden" style={{ display: (step === 0 || step === 2 || (step === 1 && pickingBarber)) ? "none" : "block" }}>

          {step === 1 && !pickingBarber && (
            <CardContent className={`space-y-4 p-4 sm:space-y-6 sm:p-6`}>
              <button
                type="button"
                onClick={() => {
                  if (needsBarberStep) setPickingBarber(true);
                  else if (!urlChildName) setStep(0);
                }}
                data-testid="button-back-day"
                className="flex items-center gap-1 text-sm transition-opacity hover:opacity-70"
                style={{ background: "none", border: "none", color: "hsl(0 0% 65%)", cursor: "pointer", padding: 0 }}
              >
                <ChevronLeft className="w-4 h-4" />
                Voltar
              </button>

              <div className="space-y-1">
                <h2 className="text-xl font-bold">Escolha o dia</h2>
                <p className="text-sm text-muted-foreground">
                  Selecione o dia para o seu agendamento.
                </p>
              </div>

              <div className="space-y-3">
                <div
                  className="date-scroller flex snap-x snap-mandatory gap-2 overflow-x-auto pb-1"
                  data-testid="date-scroller"
                >
                  {bookingDayOptions.map((day, index) => {
                    const isSelected = formData.date.toDateString() === day.toDateString();
                    const weekdays = ["DOM", "SEG", "TER", "QUA", "QUI", "SEX", "SÁB"];
                    const months = ["JAN", "FEV", "MAR", "ABR", "MAI", "JUN", "JUL", "AGO", "SET", "OUT", "NOV", "DEZ"];
                    return (
                      <button
                        key={day.toISOString()}
                        type="button"
                        onClick={() => setFormData((previous) => ({ ...previous, date: day, time: "" }))}
                        data-testid={`button-date-${index}`}
                        className="flex snap-start flex-col items-center justify-center rounded-xl flex-shrink-0 transition-colors"
                        aria-pressed={isSelected}
                        aria-label={`${weekdays[day.getDay()]}, ${day.getDate()} de ${months[day.getMonth()]}${index === 0 ? ", hoje" : ""}`}
                        style={{
                          width: 68,
                          paddingTop: 12,
                          paddingBottom: 12,
                          backgroundColor: isSelected ? AMBER : "hsl(0 0% 9%)",
                          border: `1px solid ${isSelected ? AMBER : "hsl(0 0% 14%)"}`,
                          color: isSelected ? "hsl(0 0% 10%)" : "hsl(var(--foreground))",
                          cursor: "pointer",
                        }}
                      >
                        <span style={{ fontSize: "0.7rem", fontWeight: 700, letterSpacing: "0.05em", color: isSelected ? "hsl(0 0% 15%)" : "hsl(0 0% 75%)" }}>
                          {weekdays[day.getDay()]}
                        </span>
                        {index === 0 && (
                          <span style={{ fontSize: "0.6rem", fontWeight: 700, letterSpacing: "0.05em", color: isSelected ? "hsl(0 0% 15%)" : AMBER, marginTop: 2 }}>
                            HOJE
                          </span>
                        )}
                        <span style={{ fontSize: "1.4rem", fontWeight: 700, marginTop: index === 0 ? 2 : 6, lineHeight: 1 }}>
                          {day.getDate()}
                        </span>
                        <span style={{ fontSize: "0.6rem", fontWeight: 600, letterSpacing: "0.05em", color: isSelected ? "hsl(0 0% 20%)" : "hsl(0 0% 55%)", marginTop: 4 }}>
                          {months[day.getMonth()]}
                        </span>
                      </button>
                    );
                  })}
                </div>
                {bookingDayOptions.length === 0 ? (
                  <p className="text-center text-sm py-4" style={{ color: "hsl(0 0% 55%)" }}>
                    Não há dias de atendimento disponíveis neste período.
                  </p>
                ) : (
                  <p className="sr-only">Deslize horizontalmente para ver outras datas.</p>
                )}
              </div>

              <button
                type="button"
                data-testid="button-confirm-day"
                disabled={bookingDayOptions.length === 0}
                onClick={() => setStep(2)}
                className="w-full rounded-xl text-center font-semibold transition-opacity"
                style={{
                  height: 52,
                  backgroundColor: AMBER_DEEP,
                  color: "hsl(0 0% 100%)",
                  border: "none",
                  cursor: bookingDayOptions.length === 0 ? "not-allowed" : "pointer",
                  opacity: bookingDayOptions.length === 0 ? 0.55 : 1,
                }}
              >
                Continuar para escolher serviço
              </button>
            </CardContent>
          )}

          {step === 3 && (
            <CardContent className="p-6 space-y-6">
              <button
                type="button"
                onClick={() => setStep(2)}
                data-testid="button-back-step2"
                className="flex items-center gap-1 text-sm transition-opacity hover:opacity-70"
                style={{ background: "none", border: "none", color: "hsl(0 0% 65%)", cursor: "pointer", padding: 0 }}
              >
                <ChevronLeft className="w-4 h-4" />
                Voltar
              </button>

              <div className="space-y-1">
                <h2 className="text-xl font-bold">Escolha o horário</h2>
                <p className="text-sm text-muted-foreground">
                  Selecione um horário para os serviços escolhidos.
                </p>
              </div>

              {selectedServices.length > 0 && (
                <div
                  className="rounded-xl p-3 space-y-1"
                  style={{ backgroundColor: "hsl(0 0% 9%)", border: "1px solid hsl(0 0% 14%)" }}
                >
                  {selectedServices.map(sv => {
                    const isRedeemed = redeemedServiceIds.includes(sv.id);
                    const effectivePrice = getEffectiveServicePrice(sv, formData.date);
                    const pointsDiscount = isRedeemed ? Math.min(effectivePrice, loyaltyDiscountAmount) : 0;
                    const selectedDayPromotionalPrice = getPromotionalServicePrice(sv, formData.date);
                    return (
                      <div key={sv.id} className="flex items-center justify-between text-xs">
                        <span className="flex items-center gap-1.5">
                          <Scissors className="w-3 h-3" style={{ color: AMBER }} />
                          <span className="font-medium">{sv.name}</span>
                        </span>
                          <span className="text-muted-foreground flex items-center gap-1.5">
                            {sv.durationMinutes} min · {pointsDiscount > 0
                            ? <>
                                <span className="line-through opacity-60">
                                  R$ {effectivePrice.toFixed(2).replace(".", ",")}
                                </span>
                                {(effectivePrice - pointsDiscount) <= 0
                                  ? <span style={{ color: AMBER, fontWeight: 700 }}>Grátis com pontos ⭐</span>
                                  : <span style={{ color: AMBER, fontWeight: 700 }}>
                                      R$ {(effectivePrice - pointsDiscount).toFixed(2).replace(".", ",")} após pontos
                                    </span>}
                              </>
                            : selectedDayPromotionalPrice !== null
                              ? <>
                                  <span className="line-through opacity-60">R$ {sv.price.toFixed(2).replace(".", ",")}</span>
                                  <span style={{ color: "hsl(142 71% 45%)", fontWeight: 700 }}>
                                    R$ {selectedDayPromotionalPrice.toFixed(2).replace(".", ",")}
                                  </span>
                                </>
                              : `R$ ${sv.price.toFixed(2).replace(".", ",")}`}
                        </span>
                      </div>
                    );
                  })}
                  {appliedCombo && discountAmount > 0 && (
                    <div className="flex items-center justify-between text-xs pt-1 border-t" style={{ borderColor: "hsl(0 0% 14%)" }}>
                      <span className="text-muted-foreground">🎉 Desconto combo</span>
                      <span style={{ color: "hsl(142 71% 45%)", fontWeight: 600 }}>
                        {appliedCombo.discountType === "value"
                          ? `- R$ ${Number(appliedCombo.discountPercent).toFixed(2).replace(".", ",")}`
                          : `- ${appliedCombo.discountPercent}%`}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between text-xs pt-1 border-t" style={{ borderColor: "hsl(0 0% 14%)" }}>
                    <span className="text-muted-foreground flex items-center gap-1"><Clock className="w-3 h-3" /> Total</span>
                    <span style={{ color: AMBER, fontWeight: 700 }}>
                      {settings?.smartSlots && scheduledDuration < totalDuration
                        ? `${totalDuration} → ${scheduledDuration} min`
                        : `${scheduledDuration} min`} · R$ {totalPrice.toFixed(2).replace(".", ",")}
                    </span>
                  </div>
                </div>
              )}

              {selectedBarber && (
                <div
                  className="rounded-xl p-3 flex items-center gap-3"
                  style={{ backgroundColor: "hsl(0 0% 9%)", border: "1px solid hsl(0 0% 14%)" }}
                >
                  <div
                    className="w-10 h-10 rounded-full overflow-hidden flex-shrink-0 flex items-center justify-center"
                    style={{ backgroundColor: AMBER_SOFT, color: AMBER, border: `1px solid ${AMBER}`, fontWeight: 700 }}
                  >
                    {selectedBarber.photoUrl ? (
                      <img src={selectedBarber.photoUrl} alt={selectedBarber.name} className="w-full h-full object-cover" />
                    ) : (
                      <span className="text-xs">
                        {selectedBarber.name.split(" ").slice(0, 2).map((n) => n.charAt(0).toUpperCase()).join("")}
                      </span>
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs uppercase tracking-wide text-muted-foreground">Profissional</p>
                    <p className="font-semibold text-sm truncate">{selectedBarber.name}</p>
                  </div>
                  {needsBarberStep && (
                    <button
                      type="button"
                      data-testid="button-change-barber"
                      onClick={() => { setPickingBarber(true); setStep(1); }}
                      className="text-xs underline transition-opacity hover:opacity-70"
                      style={{ background: "none", border: "none", color: AMBER, cursor: "pointer" }}
                    >
                      Trocar
                    </button>
                  )}
                </div>
              )}

              <div className="space-y-3">
                <div
                  className="flex items-center justify-between gap-3 rounded-xl px-4 py-3"
                  style={{ backgroundColor: "hsl(0 0% 9%)", border: "1px solid hsl(0 0% 14%)" }}
                >
                  <div>
                    <p className="text-xs font-semibold" style={{ color: "hsl(0 0% 60%)", letterSpacing: "0.05em" }}>
                      HORÁRIOS PARA
                    </p>
                    <p className="mt-1 text-sm font-semibold">
                      {formData.date.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" })}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    data-testid="button-change-date"
                    className="text-xs underline transition-opacity hover:opacity-70"
                    style={{ background: "none", border: "none", color: AMBER, cursor: "pointer" }}
                  >
                    Alterar dia
                  </button>
                </div>
                {dayDiscountMessage && (
                  <div
                    className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold"
                    style={{
                      backgroundColor: "hsl(0 72% 50% / 0.12)",
                      border: "1px solid hsl(0 72% 50% / 0.35)",
                      color: "hsl(0 78% 68%)",
                    }}
                  >
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>{dayDiscountMessage}</span>
                  </div>
                )}
              </div>

              <div className="space-y-2">
                {(() => {
                  const availableSlots = (availability?.slots ?? []).filter((s) => s.available);
                  if (availability?.dayClosed) {
                    return (
                      <div
                        className="flex items-start gap-3 rounded-xl px-4 py-4"
                        style={{
                          backgroundColor: "hsl(38 88% 55% / 0.10)",
                          border: "1px solid hsl(38 88% 55% / 0.35)",
                        }}
                      >
                        <div
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
                          style={{ backgroundColor: "hsl(38 88% 55% / 0.18)" }}
                        >
                          <AlertTriangle className="h-5 w-5" style={{ color: AMBER }} />
                        </div>
                        <div>
                          <p className="text-base font-bold" style={{ color: "hsl(0 0% 92%)" }}>
                            Dia fechado
                          </p>
                          <p className="mt-1 text-sm leading-relaxed" style={{ color: "hsl(0 0% 65%)" }}>
                            Não há atendimento nesta data. Escolha outro dia para ver os horários disponíveis.
                          </p>
                        </div>
                      </div>
                    );
                  }
                  if (loadingSlots && !availability) {
                    return (
                      <p className="text-center text-sm py-8" style={{ color: "hsl(0 0% 45%)" }}>
                        Carregando horários…
                      </p>
                    );
                  }
                   if (availability && availableSlots.length === 0) {
                     if (activeWaitlistEntry) {
                      return (
                        <div className="rounded-xl px-4 py-4" style={{ backgroundColor: "hsl(142 60% 40% / 0.12)", border: "1px solid hsl(142 60% 40% / 0.35)" }}>
                          <p className="text-base font-bold">Você entrou na fila de espera</p>
                          <p className="mt-1 text-sm leading-relaxed" style={{ color: "hsl(0 0% 65%)" }}>
                            Avisaremos por notificação se surgir um horário compatível nesta data.
                          </p>
                        </div>
                      );
                    }
                    return (
                      <div
                        className="flex items-start gap-3 rounded-xl px-4 py-4"
                        style={{
                          backgroundColor: "hsl(0 72% 50% / 0.10)",
                          border: "1px solid hsl(0 72% 50% / 0.35)",
                        }}
                        data-testid="notice-no-available-slots"
                      >
                        <div
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
                          style={{ backgroundColor: "hsl(0 72% 50% / 0.18)" }}
                        >
                          <AlertTriangle className="h-5 w-5" style={{ color: "hsl(0 78% 65%)" }} />
                        </div>
                        <div>
                          <p className="text-base font-bold" style={{ color: "hsl(0 0% 92%)" }}>
                            Nenhum horário disponível
                          </p>
                          <p className="mt-1 text-sm leading-relaxed" style={{ color: "hsl(0 0% 65%)" }}>
                            {availability.waitlistAvailable
                              ? "Todos os horários deste dia estão ocupados. Você pode escolher outra data ou entrar na fila."
                              : "Não há mais tempo útil para abrir outro horário neste dia. Escolha outra data."}
                          </p>
                           {availability.waitlistAvailable && pushState !== "subscribed" && (
                             <div
                               className="mt-3 rounded-lg p-3"
                               style={{ backgroundColor: "hsl(38 88% 55% / 0.10)", border: `1px solid ${AMBER}55` }}
                               data-testid="waitlist-notification-prompt"
                             >
                               <p className="text-sm font-semibold" style={{ color: "hsl(0 0% 88%)" }}>
                                 Ative as notificações para entrar na fila
                               </p>
                               <p className="mt-1 text-xs leading-relaxed" style={{ color: "hsl(0 0% 65%)" }}>
                                 A autorização vai abrir agora nesta mesma tela. Assim avisaremos rapidamente quando surgir um horário.
                               </p>
                               <button
                                 type="button"
                                 data-testid="button-enable-notifications-waitlist"
                                 onClick={handleJoinWaitlist}
                                 disabled={joiningWaitlist || !formData.name.trim() || !formData.phone.trim()}
                                 className="mt-3 rounded-lg px-4 py-2 text-sm font-semibold"
                                 style={{ backgroundColor: AMBER, color: "hsl(0 0% 8%)", border: "none", cursor: "pointer", opacity: joiningWaitlist ? 0.6 : 1 }}
                               >
                                 {joiningWaitlist ? "Ativando notificações…" : "Ativar notificações e entrar na fila"}
                               </button>
                               {waitlistNeedsPush && (
                                 <p className="mt-2 text-xs" style={{ color: "hsl(0 78% 70%)" }}>
                                   Não foi possível ativar. Verifique a permissão de notificações do navegador e tente novamente.
                                 </p>
                               )}
                             </div>
                           )}
                           {availability.waitlistAvailable && pushState === "subscribed" && (
                             <button
                               type="button"
                               onClick={handleJoinWaitlist}
                               disabled={joiningWaitlist || !formData.name.trim() || !formData.phone.trim()}
                               className="mt-3 rounded-lg px-4 py-2 text-sm font-semibold"
                               style={{ backgroundColor: AMBER, color: "hsl(0 0% 8%)", border: "none", cursor: "pointer", opacity: joiningWaitlist ? 0.6 : 1 }}
                             >
                               {joiningWaitlist ? "Entrando na fila…" : "Avisar-me se abrir um horário"}
                             </button>
                           )}
                        </div>
                      </div>
                    );
                  }
                  return (
                    <div className="grid grid-cols-3 gap-2">
                      {availableSlots.map(({ time: value }) => {
                        const isSelected = formData.time === value;
                        return (
                          <button
                            key={value}
                            type="button"
                            onClick={() => setFormData({ ...formData, time: value })}
                            data-testid={`button-time-${value}`}
                            className="rounded-xl py-3 text-center"
                            style={{
                              backgroundColor: "hsl(0 0% 9%)",
                              border: `1px solid ${isSelected ? AMBER : "hsl(0 0% 14%)"}`,
                              color: "hsl(var(--foreground))",
                              cursor: "pointer",
                              fontFamily: "monospace",
                              fontSize: "0.95rem",
                              fontWeight: 700,
                              letterSpacing: "0.05em",
                            }}
                          >
                            {value}
                          </button>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>

              <button
                type="button"
                data-testid="button-confirm-datetime"
                disabled={!formData.time}
                onClick={() => setStep(4)}
                className="w-full rounded-xl text-center font-semibold transition-opacity"
                style={{
                  height: 52,
                  backgroundColor: AMBER_DEEP,
                  color: "hsl(0 0% 100%)",
                  border: "none",
                  cursor: formData.time ? "pointer" : "not-allowed",
                  opacity: formData.time ? 1 : 0.55,
                }}
              >
                {formData.time
                  ? `Continuar — ${formData.date.toLocaleDateString("pt-BR", { day: "2-digit", month: "short" })} às ${formData.time}`
                  : "Selecione um horário"}
              </button>
            </CardContent>
          )}

          {step === 4 && (
            <>
              <CardHeader className="bg-muted/50 border-b border-border">
                <CardTitle>Revisar agendamento</CardTitle>
                <CardDescription>
                  {selectedServices.map(s => s.name).join(" + ")} · {formData.date.toLocaleDateString("pt-BR", { day: "numeric", month: "long" })} às {formData.time}
                </CardDescription>
              </CardHeader>
              <CardContent className="p-6 space-y-6">
                <div className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="notes" className="text-sm font-semibold">Observações (Opcional)</Label>
                    <Textarea
                      id="notes"
                      data-testid="input-booking-notes"
                      value={formData.notes}
                      onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                      placeholder="Alguma preferência especial?"
                      rows={3}
                    />
                  </div>
                </div>

                {selectedServices.length > 0 && (
                  <div
                    className="rounded-xl p-4 space-y-2"
                    style={{ backgroundColor: "hsl(0 0% 9%)", border: "1px solid hsl(0 0% 14%)" }}
                  >
                    {(() => {
                      return selectedServices.map(sv => {
                        const effectivePrice = getEffectiveServicePrice(sv, formData.date);
                        const promotionalPrice = getPromotionalServicePrice(sv, formData.date);
                        const isRedeemed = useLoyaltyPoints && loyaltyBalance?.enabled && redeemedServiceIds.includes(sv.id) && effectivePrice > 0;
                        const discountHere = isRedeemed ? Math.min(effectivePrice, loyaltyDiscountAmount) : 0;
                        const finalPrice = effectivePrice - discountHere;
                        return (
                          <div key={sv.id} className="flex items-center justify-between text-sm">
                            <span className="text-muted-foreground">{sv.name}</span>
                            <span className="font-semibold">
                              {discountHere > 0 && (
                                <>
                                  <span className="line-through text-muted-foreground mr-1" style={{ opacity: 0.6 }}>
                                    R$ {effectivePrice.toFixed(2).replace(".", ",")}
                                  </span>
                                  {finalPrice <= 0
                                    ? <span style={{ color: AMBER }}>Grátis ⭐</span>
                                    : <span style={{ color: AMBER }}>
                                        R$ {finalPrice.toFixed(2).replace(".", ",")} ⭐
                                      </span>}
                                </>
                              )}
                              {discountHere === 0 && promotionalPrice !== null && (
                                <>
                                  <span className="line-through text-muted-foreground mr-1" style={{ opacity: 0.6 }}>
                                    R$ {sv.price.toFixed(2).replace(".", ",")}
                                  </span>
                                  <span style={{ color: "hsl(142 71% 45%)" }}>
                                    R$ {effectivePrice.toFixed(2).replace(".", ",")}
                                  </span>
                                </>
                              )}
                              {discountHere === 0 && promotionalPrice === null && (
                                <>R$ {effectivePrice.toFixed(2).replace(".", ",")}</>
                              )}
                            </span>
                          </div>
                        );
                      });
                    })()}
                    {appliedCombo && discountAmount > 0 && (
                      <div className="flex items-center justify-between text-sm" style={{ color: "hsl(142 71% 45%)" }}>
                        <span>🎉 Desconto combo{appliedCombo.discountType === "percent" ? ` (${appliedCombo.discountPercent}%)` : ""}</span>
                        <span className="font-semibold">- R$ {discountAmount.toFixed(2).replace(".", ",")}</span>
                      </div>
                    )}
                    <div
                      className="flex items-center justify-between pt-2 mt-1 border-t"
                      style={{ borderColor: "hsl(0 0% 14%)" }}
                    >
                      <span className="font-semibold">Total</span>
                      <span className="font-bold" style={{ color: AMBER }}>
                        R$ {totalPrice.toFixed(2).replace(".", ",")}
                      </span>
                    </div>
                  </div>
                )}

                {redeemedServiceIds.length > 0 && loyaltyBalance?.enabled && (
                  <div
                    className="rounded-xl p-4 space-y-2"
                    style={{ backgroundColor: "hsl(38 88% 55% / 0.08)", border: `1px solid ${AMBER}4D` }}
                  >
                    <p className="font-semibold text-sm">⭐ Serviços pagos com pontos</p>
                    {selectedServices
                      .filter(s => redeemedServiceIds.includes(s.id))
                      .map(sv => (
                        <div key={sv.id} className="flex items-center justify-between text-sm">
                          <span className="text-muted-foreground">{sv.name}</span>
                          <span className="font-semibold" style={{ color: AMBER }}>
                            − R$ {Math.min(getEffectiveServicePrice(sv, formData.date), loyaltyDiscountAmount).toFixed(2).replace(".", ",")}
                          </span>
                        </div>
                      ))}
                    <div className="flex items-center justify-between text-sm pt-1 border-t" style={{ borderColor: `${AMBER}33` }}>
                      <span className="text-muted-foreground">Total de pontos</span>
                      <span className="font-semibold" style={{ color: AMBER }}>
                        {loyaltyPointsToSpend} pts
                      </span>
                    </div>
                  </div>
                )}

                {/* Subscription plan banner */}
                {hasActivePlan && redeemedServiceIds.length === 0 && (
                  <div
                    className="rounded-xl p-4 space-y-2"
                    style={{
                      backgroundColor: usePlan ? "hsl(210 80% 55% / 0.08)" : "hsl(0 0% 9%)",
                      border: `1px solid ${usePlan ? "hsl(210 80% 55% / 0.3)" : "hsl(0 0% 14%)"}`,
                    }}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span style={{ fontSize: "1.1rem" }}>🏅</span>
                        <div className="flex-1 min-w-0">
                          <p className="font-semibold text-sm">Plano {subscriptionCheck?.planName}</p>
                          <p className="text-xs" style={{ color: "hsl(0 0% 65%)" }}>
                            {planCredits}/{planTotal} créditos
                            {subscriptionCheck?.expiresAt && (
                              <> · expira {new Date(subscriptionCheck.expiresAt).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}</>
                            )}
                          </p>
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={planExpired || !planEnoughCredits}
                      onClick={() => { setFormData(prev => ({ ...prev, usePlan: !prev.usePlan })); }}
                      className="w-full rounded-lg py-2.5 text-sm font-semibold transition-all"
                      style={{
                        backgroundColor: usePlan ? "hsl(210 80% 55%)" : "hsl(0 0% 11%)",
                        color: usePlan ? "hsl(0 0% 100%)" : "hsl(0 0% 75%)",
                        border: `1px solid ${usePlan ? "hsl(210 80% 55%)" : "hsl(0 0% 18%)"}`,
                        cursor: planExpired || !planEnoughCredits ? "not-allowed" : "pointer",
                        opacity: planExpired || !planEnoughCredits ? 0.5 : 1,
                      }}
                    >
                      {usePlan
                        ? `✓ Usando plano — ${planCreditCost} créditos`
                        : planExpired
                          ? "Plano expirado"
                          : !planEnoughCredits
                            ? `Créditos insuficientes (${planCredits} < ${planCreditCost})`
                            : `Usar plano (${planCreditCost} créditos)`}
                    </button>
                  </div>
                )}

                <div
                  className="pt-2 border-t"
                  style={{ borderColor: "hsl(0 0% 12%)" }}
                />

                <button
                  type="button"
                  data-testid="button-continue-to-payment"
                  onClick={() => setStep(5)}
                  className="w-full rounded-xl text-center font-semibold transition-opacity"
                  style={{
                    height: 52,
                    backgroundColor: AMBER_DEEP,
                    color: "hsl(0 0% 100%)",
                    border: "none",
                    cursor: "pointer",
                  }}
                >
                  Continuar para Pagamento
                </button>

                <button
                  type="button"
                  onClick={() => setStep(3)}
                  data-testid="button-back-step3"
                  className="w-full text-sm transition-opacity hover:opacity-70"
                  style={{
                    background: "none",
                    border: "none",
                    color: "hsl(0 0% 50%)",
                    cursor: "pointer",
                  }}
                >
                  ← Voltar
                </button>
              </CardContent>
            </>
          )}

          {step === 5 && (
            <CardContent className="p-6 space-y-6">
              <button
                type="button"
                onClick={() => setStep(4)}
                data-testid="button-back-step4"
                className="flex items-center gap-1 text-sm transition-opacity hover:opacity-70"
                style={{
                  background: "none",
                  border: "none",
                  color: "hsl(0 0% 60%)",
                  cursor: "pointer",
                  padding: 0,
                }}
              >
                <ChevronLeft className="w-4 h-4" />
                Voltar
              </button>

              <div className="space-y-1">
                <h2 className="text-xl font-bold">Pagamento</h2>
                <p className="text-sm text-muted-foreground">
                  Como você prefere pagar?
                </p>
              </div>

              <div className="space-y-3">
                {([
                  {
                    value: "now" as const,
                    title: "Pagar agora",
                    desc: "Pague online e garanta seu horário",
                    Icon: CreditCard,
                  },
                  {
                    value: "on_site" as const,
                    title: "Pagar depois",
                    desc: "Pague diretamente na barbearia",
                    Icon: Banknote,
                  },
                ]).filter(opt => enabledPayments.includes(opt.value)).map(({ value, title, desc, Icon }) => {
                  const isSelected = formData.paymentMethod === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      data-testid={`button-payment-${value}`}
                           onClick={() => {
                             setFormData({ ...formData, paymentMethod: value });
                             if (value === "now") setPixCopied(false);
                           }}
                      className="w-full text-left rounded-2xl p-4 transition-all flex items-center gap-4"
                      style={{
                        backgroundColor: isSelected ? AMBER_SOFT : "hsl(0 0% 7%)",
                        border: `2px solid ${isSelected ? AMBER : "hsl(0 0% 14%)"}`,
                        cursor: "pointer",
                      }}
                    >
                      <div
                        className="rounded-xl flex items-center justify-center flex-shrink-0"
                        style={{
                          width: 44,
                          height: 44,
                          backgroundColor: isSelected ? AMBER : "hsl(0 0% 12%)",
                          color: isSelected ? "hsl(0 0% 10%)" : AMBER,
                        }}
                      >
                        <Icon className="w-5 h-5" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="font-semibold text-base">{title}</p>
                        <p className="text-xs text-muted-foreground mt-0.5">{desc}</p>
                        {value === "now" && settings?.loyaltyConfig?.enabled && prepaymentBonusPoints > 0 && (
                          <p className="text-xs font-medium mt-1" style={{ color: AMBER }}>
                            +{prepaymentBonusPoints.toLocaleString("pt-BR")} pontos após concluir o serviço
                          </p>
                        )}
                      </div>
                      <div
                        className="rounded-full flex items-center justify-center flex-shrink-0"
                        style={{
                          width: 22,
                          height: 22,
                          border: `2px solid ${isSelected ? AMBER : "hsl(0 0% 25%)"}`,
                          backgroundColor: isSelected ? AMBER : "transparent",
                          color: "hsl(0 0% 10%)",
                        }}
                      >
                        {isSelected && <Check className="w-3.5 h-3.5" strokeWidth={3} />}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* PIX instructions when "pay now" is selected */}
              {formData.paymentMethod === "now" && pixKey && (
                <div
                  className="rounded-2xl p-4"
                  style={{ backgroundColor: "hsl(0 0% 7%)", border: "1px solid hsl(38 88% 55% / 0.3)" }}
                >
                  <p className="animate-pulse text-sm font-semibold text-center" style={{ color: AMBER }}>
                    Chave Pix — copie e faça o pagamento
                  </p>
                  <div
                    className="mt-3 flex items-center gap-2 rounded-xl px-3 py-2"
                    style={{ backgroundColor: "hsl(0 0% 10%)", border: "1px solid hsl(0 0% 18%)" }}
                  >
                    <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground" title={pixKey}>
                      {pixKey}
                    </span>
                    <button
                      type="button"
                      data-testid="button-copy-pix-key-before-confirm"
                      onClick={async (event) => {
                        event.stopPropagation();
                        try {
                           await navigator.clipboard.writeText(pixKey);
                           setPixCopied(true);
                        } catch {
                          setPixCopied(false);
                        }
                      }}
                      className="flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold transition-opacity hover:opacity-75"
                      style={{ color: AMBER, background: "none", border: "none", cursor: "pointer" }}
                      title="Copiar chave Pix"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      {pixCopied ? "Copiado!" : "Copiar"}
                    </button>
                  </div>
                </div>
              )}

              <button
                type="button"
                data-testid="button-confirm-booking"
                disabled={createAppointment.isPending || (formData.paymentMethod === "now" && !pixCopied)}
                onClick={handleBook}
                className="w-full rounded-xl text-center font-semibold transition-opacity"
                style={{
                  height: 52,
                  backgroundColor: AMBER_DEEP,
                  color: "hsl(0 0% 100%)",
                  border: "none",
                   cursor: createAppointment.isPending || (formData.paymentMethod === "now" && !pixCopied) ? "not-allowed" : "pointer",
                   opacity: createAppointment.isPending || (formData.paymentMethod === "now" && !pixCopied) ? 0.55 : 1,
                }}
              >
                {createAppointment.isPending
                  ? "Confirmando..."
                  : formData.paymentMethod === "now"
                    ? pixCopied
                      ? "Pagar e confirmar agendamento"
                      : "Copie a chave Pix para continuar"
                    : "Confirmar agendamento"}
              </button>
            </CardContent>
          )}
        </Card>}
      </div>

      {confirmed && (
        <div
          className="fixed inset-0 z-50 flex flex-col items-center justify-center px-6 text-center"
          style={{ backgroundColor: "hsl(0 0% 4% / 0.97)", backdropFilter: "blur(4px)" }}
          data-testid="overlay-booking-confirmed"
        >
          <style>{`
            @keyframes bkPop { 0% { transform: scale(0.6); opacity: 0; } 60% { transform: scale(1.06); } 100% { transform: scale(1); opacity: 1; } }
            @keyframes bkDraw { to { stroke-dashoffset: 0; } }
            @keyframes bkRing { 0% { transform: scale(0.65); opacity: 0.55; } 100% { transform: scale(1.9); opacity: 0; } }
            @keyframes bkUp { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: none; } }
            .bk-pop { animation: bkPop 0.55s cubic-bezier(0.22,1,0.36,1) forwards; }
            .bk-circle { stroke-dasharray: 1; stroke-dashoffset: 1; animation: bkDraw 0.55s ease forwards 0.1s; }
            .bk-check { stroke-dasharray: 1; stroke-dashoffset: 1; animation: bkDraw 0.4s ease forwards 0.5s; }
            .bk-ring { position: absolute; inset: 0; border-radius: 9999px; animation: bkRing 1.6s ease-out infinite 0.5s; }
            .bk-ring-2 { animation-delay: 1s; }
            .bk-fade { opacity: 0; animation: bkUp 0.5s ease forwards 0.8s; }
            .bk-fade-2 { opacity: 0; animation: bkUp 0.5s ease forwards 1s; }
          `}</style>

          <div className="relative bk-pop" style={{ width: 128, height: 128 }}>
            <span className="bk-ring" style={{ border: `2px solid ${AMBER}` }} />
            <span className="bk-ring bk-ring-2" style={{ border: `2px solid ${AMBER}` }} />
            <svg width="128" height="128" viewBox="0 0 128 128" style={{ position: "relative" }}>
              <circle
                cx="64"
                cy="64"
                r="58"
                fill={AMBER_SOFT}
                stroke={AMBER}
                strokeWidth="4"
                pathLength={1}
                className="bk-circle"
              />
              <path
                d="M40 66 L57 83 L90 46"
                fill="none"
                stroke={AMBER}
                strokeWidth="8"
                strokeLinecap="round"
                strokeLinejoin="round"
                pathLength={1}
                className="bk-check"
              />
            </svg>
          </div>

          <h2 className="bk-fade text-2xl font-bold mt-6">
            {formData.paymentMethod === "now" ? "Pedido de agendamento enviado!" : "Agendamento confirmado!"}
          </h2>
          <p className="bk-fade-2 text-sm text-muted-foreground mt-2">
            {formData.paymentMethod === "now"
              ? "Seu horário está reservado e aguarda o barbeiro confirmar o pagamento Pix."
              : "Tudo certo! Te esperamos no horário marcado."}
          </p>
          <p className="bk-fade-2 text-base font-semibold mt-4" style={{ color: AMBER }}>
            {formData.date.toLocaleDateString("pt-BR", {
              weekday: "long",
              day: "2-digit",
              month: "long",
              year: "numeric",
            })}{" "}
            às {formData.time}
          </p>
          {settings?.bookingPageMessage && (
            <p className="bk-fade-2 text-sm mt-3 max-w-xs" style={{ color: AMBER }}>
              {settings.bookingPageMessage}
            </p>
          )}
          {confirmedToken && (
            <div className="bk-fade-2 mt-6 w-full max-w-xs space-y-3">
              <button
                type="button"
                data-testid="button-view-confirmed-appointment"
                onClick={() => window.location.assign(getAppointmentPath(confirmedToken, shopId))}
                className="w-full rounded-xl px-4 py-3 text-sm font-semibold"
                style={{
                  backgroundColor: AMBER_DEEP,
                  color: "hsl(0 0% 100%)",
                  border: "none",
                  cursor: "pointer",
                }}
              >
                Ver meu horário do corte
              </button>
              <p className="text-xs text-muted-foreground">
                Guarde este link individual para consultar o horário depois. O link público da barbearia serve para novas reservas.
              </p>
            </div>
          )}

        </div>
      )}

      {/* Points confirmation modal */}
      {pointsModal.open && pointsModal.serviceId !== null && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center px-6"
          style={{ backgroundColor: "hsl(0 0% 4% / 0.85)", backdropFilter: "blur(4px)" }}
          onClick={() => setPointsModal({ open: false, serviceId: null, serviceName: "", servicePrice: 0 })}
        >
          <div
            className="w-full max-w-sm rounded-2xl p-6 space-y-5"
            style={{ backgroundColor: "hsl(0 0% 8%)", border: "1px solid hsl(0 0% 18%)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="text-center space-y-2">
              <span style={{ fontSize: "2rem" }}>⭐</span>
              <h3 className="text-lg font-bold">Trocar pontos por este serviço?</h3>
              <p className="text-sm text-muted-foreground">
                O serviço <strong>{pointsModal.serviceName}</strong> custa{" "}
                <strong>R$ {pointsModal.servicePrice.toFixed(2).replace(".", ",")}</strong>.
                Você usará{" "}
                <strong>R$ {Math.min(pointsModal.servicePrice, loyaltyRemainingDiscount).toFixed(2).replace(".", ",")}</strong>{" "}
                em pontos para pagá-lo. Mantenha também outro serviço pago acima de{" "}
                <strong>R$ {loyaltyAvailableDiscount.toFixed(2).replace(".", ",")}</strong>.
              </p>
            </div>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => {
                  setPointsModal({ open: false, serviceId: null, serviceName: "", servicePrice: 0 });
                }}
                className="flex-1 rounded-lg py-3 text-sm font-semibold transition-opacity"
                style={{
                  backgroundColor: "hsl(0 0% 14%)",
                  color: "hsl(0 0% 65%)",
                  border: "1px solid hsl(0 0% 22%)",
                  cursor: "pointer",
                }}
              >
                Pagar normalmente
              </button>
              <button
                type="button"
                onClick={() => {
                  setPointsModal({ open: false, serviceId: null, serviceName: "", servicePrice: 0 });
                  setRedeemedServiceIds(prev => (
                    prev.includes(pointsModal.serviceId!)
                      ? prev
                      : [...prev, pointsModal.serviceId!]
                  ));
                }}
                className="flex-1 rounded-lg py-3 text-sm font-semibold transition-opacity"
                style={{
                  backgroundColor: AMBER,
                  color: "hsl(0 0% 10%)",
                  border: "none",
                  cursor: "pointer",
                }}
              >
                Trocar por pontos ⭐
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Push notification banner — shown when browser supports push but client hasn't subscribed */}
      {pushState === "idle" && !adminUser && (
        <div
          className="fixed bottom-0 left-0 right-0 z-40"
          style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}
        >
          <div
            className="max-w-md mx-auto mx-4 rounded-2xl p-4 flex items-start gap-3 shadow-2xl"
            style={{ backgroundColor: "hsl(0 0% 10%)", border: `1px solid ${AMBER}33`, margin: "0 1rem 0 1rem" }}
          >
            <span className="text-2xl mt-0.5 shrink-0">🔔</span>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-foreground leading-snug">
                Ative as notificações
              </p>
              <p className="text-xs text-muted-foreground mt-0.5 leading-snug">
                 Receba o lembrete do horário e, se ficar sem agendar, uma mensagem de retorno da barbearia.
              </p>
              <div className="flex gap-2 mt-3">
                <button
                  type="button"
                  onClick={handleEnablePush}
                  className="rounded-lg px-4 py-1.5 text-xs font-semibold transition-opacity hover:opacity-80"
                  style={{ backgroundColor: AMBER, color: "hsl(0 0% 8%)", border: "none", cursor: "pointer" }}
                >
                  Ativar
                </button>
                <button
                  type="button"
                  onClick={() => setPushState("denied")}
                  className="rounded-lg px-4 py-1.5 text-xs font-semibold transition-opacity hover:opacity-80"
                  style={{ backgroundColor: "hsl(0 0% 18%)", color: "hsl(0 0% 65%)", border: "none", cursor: "pointer" }}
                >
                  Agora não
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showNoShowWarning && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 px-4"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="no-show-warning-title"
          aria-describedby="no-show-warning-description"
          data-testid="no-show-warning-dialog"
        >
          <div className="w-full max-w-md rounded-2xl border-2 border-amber-400 bg-zinc-950 p-6 text-center shadow-2xl shadow-amber-500/20">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-amber-500/15 text-amber-400">
              <AlertTriangle className="h-8 w-8" />
            </div>
            <h2 id="no-show-warning-title" className="mb-3 text-xl font-extrabold text-amber-300">
              Atenção: aviso sobre falta
            </h2>
            <p id="no-show-warning-description" className="text-base font-semibold leading-relaxed text-white">
              Na próxima vez que você agendar e não comparecer, seu cadastro será bloqueado.
            </p>
            <p className="mt-3 text-sm text-zinc-300">
              Este é apenas um aviso. Nenhum bloqueio ou alteração será feito no seu cadastro.
            </p>
            <div className="mt-5 rounded-xl bg-amber-500/10 px-4 py-3 text-amber-300">
              A agenda será liberada em{" "}
              <span className="inline-block min-w-6 text-lg font-black" aria-live="polite">
                {noShowWarningSeconds}
              </span>{" "}
              segundo{noShowWarningSeconds === 1 ? "" : "s"}
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
