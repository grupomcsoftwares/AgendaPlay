import React, { useEffect, useState } from "react";
import {
  getFindClientsByPhoneQueryKey,
  getGetClientDeleteImpactQueryKey,
  getGetClientProfileQueryKey,
  getListAppointmentsQueryKey,
  getListClientsQueryKey,
  getListLoyaltyClientsQueryKey,
  useCreateClient,
  useDeleteClient,
  useFindClientsByPhone,
  useGetClientDeleteImpact,
  useGetClientProfile,
  useListClients,
  useListLoyaltyClients,
  useUpdateClient,
} from "@workspace/api-client-react";
import { ApiError } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { CalendarDays, CircleDollarSign, Clock3, Mail, Pencil, Phone, Plus, RefreshCw, Trash2, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import {
  duplicatePhoneConfirmationKey,
  getPointsForPhone,
  normalizeClientPhone,
  splitClientAppointments,
} from "./clientProfileUtils";

function getFamilyBookingResponsibleName(source?: string, registeredByName?: string | null): string {
  return source === "family_booking" ? registeredByName?.trim() ?? "" : "";
}

function formatAppointmentDate(value: string): string {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(value));
}

function getAppointmentStatusLabel(status: string): string {
  const labels: Record<string, string> = {
    pending: "Pendente",
    pending_payment: "Pix pendente",
    in_progress: "Em andamento",
    completed: "Concluído",
    cancelled: "Cancelado",
    no_show: "Não compareceu",
    payment_rejected: "Pix recusado",
  };
  return labels[status] ?? status;
}

export default function Clients() {
  const [search, setSearch] = useState("");
  const { data: clients, isLoading } = useListClients({ search: search || undefined }, { query: { queryKey: getListClientsQueryKey({ search: search || undefined }) } });
  
  const createClient = useCreateClient();
  const updateClient = useUpdateClient();
  const deleteClient = useDeleteClient();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [profileClientId, setProfileClientId] = useState<number | null>(null);
  const [editProfileClientId, setEditProfileClientId] = useState<number | null>(null);
  const [deletingClientId, setDeletingClientId] = useState<number | null>(null);
  const [deleteConflictMessage, setDeleteConflictMessage] = useState("");
  const [duplicateSearchPhone, setDuplicateSearchPhone] = useState("");
  const [confirmedDuplicateKey, setConfirmedDuplicateKey] = useState("");
  const [duplicateConflictMessage, setDuplicateConflictMessage] = useState("");
  const profileQuery = useGetClientProfile(profileClientId ?? 0, {
    query: {
      queryKey: getGetClientProfileQueryKey(profileClientId ?? 0),
      enabled: profileClientId !== null,
    },
  });
  const deleteImpactQuery = useGetClientDeleteImpact(deletingClientId ?? 0, {
    query: {
      queryKey: getGetClientDeleteImpactQueryKey(deletingClientId ?? 0),
      enabled: deletingClientId !== null,
    },
  });
  const loyaltyQuery = useListLoyaltyClients({
    query: {
      queryKey: getListLoyaltyClientsQueryKey(),
      enabled: profileClientId !== null,
    },
  });
  const profile = profileQuery.data;
  const appointmentGroups = splitClientAppointments(profile?.appointments ?? []);
  const profilePoints = profile
    ? getPointsForPhone(loyaltyQuery.data, profile.client.phone)
    : 0;

  const [formData, setFormData] = useState({
    firstName: "",
    lastName: "",
    phone: "",
    email: "",
    notes: ""
  });
  const normalizedCreatePhone = normalizeClientPhone(formData.phone);
  const isCreateClientFlow = isCreateOpen && editingId === null;

  useEffect(() => {
    if (!isCreateClientFlow) {
      setDuplicateSearchPhone("");
      return;
    }
    const timeout = window.setTimeout(() => setDuplicateSearchPhone(normalizedCreatePhone), 350);
    return () => window.clearTimeout(timeout);
  }, [isCreateClientFlow, normalizedCreatePhone]);

  const duplicatePhoneQuery = useFindClientsByPhone(
    { phone: duplicateSearchPhone },
    {
      query: {
        queryKey: getFindClientsByPhoneQueryKey({ phone: duplicateSearchPhone }),
        enabled: isCreateClientFlow &&
          normalizedCreatePhone.length > 0 &&
          duplicateSearchPhone === normalizedCreatePhone,
      },
    },
  );
  const duplicateCandidates = duplicatePhoneQuery.data ?? [];
  const duplicateCandidateIds = duplicateCandidates.map((candidate) => candidate.id).sort((a, b) => a - b);
  const currentDuplicateConfirmationKey = duplicatePhoneConfirmationKey(
    duplicateSearchPhone,
    duplicateCandidateIds,
  );
  const duplicatePhoneConfirmed = duplicateCandidateIds.length === 0 ||
    confirmedDuplicateKey === currentDuplicateConfirmationKey;
  const phoneCheckPending = isCreateClientFlow &&
    normalizedCreatePhone.length > 0 &&
    (duplicateSearchPhone !== normalizedCreatePhone ||
      duplicatePhoneQuery.isLoading ||
      duplicatePhoneQuery.isFetching ||
      !duplicatePhoneQuery.data);
  const phoneCheckFailed = isCreateClientFlow &&
    normalizedCreatePhone.length > 0 &&
    duplicateSearchPhone === normalizedCreatePhone &&
    duplicatePhoneQuery.isError;
  const duplicateConfirmationRequired = isCreateClientFlow &&
    duplicateCandidateIds.length > 0 &&
    !duplicatePhoneConfirmed;

  const resetForm = () => {
    setFormData({ firstName: "", lastName: "", phone: "", email: "", notes: "" });
    setEditingId(null);
  };

  const startEditingClient = (client: NonNullable<typeof clients>[number], fromProfile = false) => {
    setEditingId(client.id);
    const [first = "", ...rest] = client.name.split(" ");
    setFormData({
      firstName: first,
      lastName: rest.join(" "),
      phone: client.phone,
      email: client.email || "",
      notes: client.notes || "",
    });
    if (fromProfile) {
      setEditProfileClientId(client.id);
      setProfileClientId(null);
    } else {
      setEditProfileClientId(null);
    }
    setIsCreateOpen(true);
  };

  const handleSave = () => {
    const fullName = `${formData.firstName.trim()} ${formData.lastName.trim()}`.trim();
    const profileToReopen = editProfileClientId;
    const payload = {
      name: fullName,
      phone: formData.phone,
      email: formData.email || undefined,
      notes: formData.notes || undefined
    };

    if (editingId) {
      updateClient.mutate(
        { id: editingId, data: payload },
        {
          onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: getListClientsQueryKey() });
            queryClient.invalidateQueries({ queryKey: getListAppointmentsQueryKey() });
            queryClient.invalidateQueries({ queryKey: getListLoyaltyClientsQueryKey() });
            if (profileToReopen !== null) {
              queryClient.invalidateQueries({ queryKey: getGetClientProfileQueryKey(profileToReopen) });
            }
            setIsCreateOpen(false);
            resetForm();
            setEditProfileClientId(null);
            if (profileToReopen !== null) setProfileClientId(profileToReopen);
            toast({ title: "Cliente atualizado" });
          }
        }
      );
    } else {
      createClient.mutate(
        {
          data: {
            ...payload,
            confirmedDuplicateClientIds: duplicatePhoneConfirmed ? duplicateCandidateIds : [],
          },
        },
        {
          onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: getListClientsQueryKey() });
            queryClient.invalidateQueries({ queryKey: getListLoyaltyClientsQueryKey() });
            setDuplicateConflictMessage("");
            setConfirmedDuplicateKey("");
            setIsCreateOpen(false);
            resetForm();
            toast({ title: "Cliente criado" });
          },
          onError: (error) => {
            if (error instanceof ApiError && error.status === 409) {
              setDuplicateConflictMessage(
                "Outro cadastro com esse telefone apareceu enquanto você preenchia. Confira os resultados e confirme novamente.",
              );
              setConfirmedDuplicateKey("");
              void queryClient.invalidateQueries({
                queryKey: getFindClientsByPhoneQueryKey({ phone: normalizedCreatePhone }),
              });
              toast({
                title: "Telefone já cadastrado",
                description: "Confira o cadastro existente antes de continuar.",
                variant: "destructive",
              });
              return;
            }
            toast({
              title: "Não foi possível criar o cliente",
              description: error instanceof Error ? error.message : "Tente novamente.",
              variant: "destructive",
            });
          },
        }
      );
    }
  };

  const handleDelete = (id: number) => {
    setDeleteConflictMessage("");
    setDeletingClientId(id);
  };

  const confirmDeleteClient = () => {
    if (deletingClientId === null || !deleteImpactQuery.data || deleteImpactQuery.isFetching) return;

    deleteClient.mutate(
      {
        id: deletingClientId,
        data: { snapshotToken: deleteImpactQuery.data.snapshotToken },
      },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListClientsQueryKey() });
          queryClient.invalidateQueries({ queryKey: getListLoyaltyClientsQueryKey() });
          setDeletingClientId(null);
          setDeleteConflictMessage("");
          toast({ title: "Cadastro do cliente excluído" });
        },
        onError: (error) => {
          if (error instanceof ApiError && error.status === 409) {
            setDeleteConflictMessage(
              "Os dados associados mudaram desde a última consulta. Atualizamos o resumo; confira novamente antes de excluir.",
            );
            void queryClient.invalidateQueries({
              queryKey: getGetClientDeleteImpactQueryKey(deletingClientId),
            });
            return;
          }

          if (error instanceof ApiError && error.status === 404) {
            queryClient.invalidateQueries({ queryKey: getListClientsQueryKey() });
          }
          toast({
            title: "Não foi possível excluir o cadastro",
            description: error instanceof Error ? error.message : "Nenhum dado foi confirmado como excluído. Tente novamente.",
            variant: "destructive",
          });
        },
      },
    );
  };

  const openExistingClient = (client: NonNullable<typeof clients>[number]) => {
    setIsCreateOpen(false);
    resetForm();
    setDuplicateConflictMessage("");
    setConfirmedDuplicateKey("");
    setProfileClientId(client.id);
  };

  return (
    <div className="flex-1 p-4 md:p-8 bg-background overflow-auto space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight">Clientes</h1>
          <p className="text-muted-foreground mt-1 text-sm md:text-base">Gerencie a base de clientes da barbearia.</p>
        </div>
        <Dialog open={isCreateOpen} onOpenChange={(open) => {
          setIsCreateOpen(open);
          if (!open) {
            resetForm();
            setEditProfileClientId(null);
          }
        }}>
          <DialogTrigger asChild>
            <Button className="gap-2">
              <Plus className="h-4 w-4" /> Novo Cliente
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{editingId ? "Editar Cliente" : "Novo Cliente"}</DialogTitle>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label htmlFor="firstName">Nome</Label>
                  <Input
                    id="firstName"
                    value={formData.firstName}
                    onChange={e => setFormData({...formData, firstName: e.target.value})}
                    placeholder="Ex: João"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="lastName">Sobrenome</Label>
                  <Input
                    id="lastName"
                    value={formData.lastName}
                    onChange={e => setFormData({...formData, lastName: e.target.value})}
                    placeholder="Ex: Silva"
                  />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="phone">Telefone</Label>
                <Input 
                  id="phone" 
                  value={formData.phone} 
                  onChange={e => {
                    setFormData({ ...formData, phone: e.target.value });
                    setConfirmedDuplicateKey("");
                    setDuplicateConflictMessage("");
                  }}
                  placeholder="(00) 00000-0000"
                />
              </div>
              {isCreateClientFlow && normalizedCreatePhone.length > 0 && (
                <div className="space-y-3 rounded-lg border border-border bg-muted/20 p-3" aria-live="polite">
                  {duplicateConflictMessage && (
                    <p className="text-sm text-destructive" role="alert">{duplicateConflictMessage}</p>
                  )}
                  {phoneCheckPending && (
                    <p className="text-sm text-muted-foreground">Verificando cadastros com esse telefone…</p>
                  )}
                  {phoneCheckFailed && (
                    <div className="space-y-2">
                      <p className="text-sm text-destructive" role="alert">
                        Não foi possível verificar se o telefone já está cadastrado. Para evitar duplicidade, tente novamente antes de salvar.
                      </p>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => void duplicatePhoneQuery.refetch()}
                      >
                        <RefreshCw className="mr-2 h-4 w-4" /> Tentar novamente
                      </Button>
                    </div>
                  )}
                  {!phoneCheckPending && !phoneCheckFailed && duplicateCandidates.length > 0 && (
                    <div className="space-y-3">
                      <p className="text-sm font-medium">
                        Já existem cadastros com esse telefone. Abra um cadastro existente ou confirme que deseja criar outro.
                      </p>
                      <div className="space-y-2">
                        {duplicateCandidates.map((candidate) => (
                          <div
                            key={candidate.id}
                            className="flex flex-col gap-2 rounded-md border border-border bg-background p-3 sm:flex-row sm:items-center sm:justify-between"
                          >
                            <div className="min-w-0">
                              <p className="truncate font-medium">{candidate.name}</p>
                              <p className="text-xs text-muted-foreground">{candidate.phone}</p>
                            </div>
                            <div className="flex shrink-0 items-center gap-2">
                              {candidate.registrationSource === "family_booking" && (
                                <Badge variant="secondary">Familiar</Badge>
                              )}
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={duplicatePhoneQuery.isFetching}
                                onClick={() => openExistingClient(candidate)}
                              >
                                Abrir cadastro
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Os cadastros não serão mesclados. Se o telefone for compartilhado pela família, você pode continuar com um novo perfil.
                      </p>
                      <Button
                        type="button"
                        variant={duplicatePhoneConfirmed ? "secondary" : "outline"}
                        size="sm"
                        disabled={duplicatePhoneQuery.isFetching}
                        onClick={() => setConfirmedDuplicateKey(
                          duplicatePhoneConfirmed ? "" : currentDuplicateConfirmationKey,
                        )}
                      >
                        {duplicatePhoneConfirmed ? "Cancelar confirmação" : "Continuar com novo cadastro"}
                      </Button>
                    </div>
                  )}
                </div>
              )}
              <div className="space-y-2">
                <Label htmlFor="email">Email</Label>
                <Input 
                  id="email" 
                  type="email"
                  value={formData.email} 
                  onChange={e => setFormData({...formData, email: e.target.value})} 
                  placeholder="Opcional"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="notes">Notas</Label>
                <Input 
                  id="notes" 
                  value={formData.notes} 
                  onChange={e => setFormData({...formData, notes: e.target.value})} 
                  placeholder="Opcional"
                />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setIsCreateOpen(false)}>Cancelar</Button>
              <Button
                onClick={handleSave}
                disabled={
                  !formData.firstName.trim() ||
                  !normalizedCreatePhone ||
                  createClient.isPending ||
                  updateClient.isPending ||
                  phoneCheckPending ||
                  phoneCheckFailed ||
                  duplicateConfirmationRequired
                }
              >
                {editingId ? "Salvar" : "Criar Cliente"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      <div className="flex max-w-sm">
        <Input 
          placeholder="Buscar por nome ou telefone..." 
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <div className="border border-border rounded-lg bg-card">
        {isLoading ? (
          <div className="p-4 space-y-4">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : !clients || clients.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-12 text-center">
            <Users className="h-12 w-12 text-muted-foreground/30 mb-4" />
            <h3 className="text-lg font-medium">Nenhum cliente encontrado</h3>
          </div>
        ) : (
          <>
            {/* Mobile cards */}
            <div className="md:hidden divide-y divide-border">
              {clients.map((client) => (
                <div key={client.id} className="flex items-center justify-between px-4 py-3 gap-3">
                  <div className="min-w-0">
                      <button
                        type="button"
                        className="font-medium truncate text-left hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
                        onClick={() => setProfileClientId(client.id)}
                      >
                        {client.name}
                      </button>
                    <p className="text-sm text-muted-foreground">{client.phone || "—"}</p>
                    {getFamilyBookingResponsibleName(client.registrationSource, client.registeredByName) && (
                      <p className="text-xs text-muted-foreground">
                        {getFamilyBookingResponsibleName(client.registrationSource, client.registeredByName)}
                      </p>
                    )}
                    <p className="text-xs text-muted-foreground">{new Date(client.createdAt).toLocaleDateString('pt-BR')}</p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <Button variant="ghost" size="icon" aria-label={`Editar ${client.name}`} onClick={() => startEditingClient(client)}><Pencil className="h-4 w-4" /></Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="text-destructive hover:text-destructive hover:bg-destructive/10"
                      aria-label={`Excluir ${client.name}`}
                      data-testid={`button-delete-client-${client.id}`}
                      onClick={() => handleDelete(client.id)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
            {/* Desktop table */}
            <div className="hidden md:block overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Nome</TableHead>
                    <TableHead>Telefone</TableHead>
                    <TableHead>Agendado por</TableHead>
                    <TableHead>Email</TableHead>
                    <TableHead>Cadastrado em</TableHead>
                    <TableHead className="text-right">Ações</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {clients.map((client) => (
                    <TableRow key={client.id}>
                      <TableCell className="font-medium">
                        <button
                          type="button"
                          className="text-left hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
                          onClick={() => setProfileClientId(client.id)}
                        >
                          {client.name}
                        </button>
                      </TableCell>
                      <TableCell>{client.phone}</TableCell>
                      <TableCell>{getFamilyBookingResponsibleName(client.registrationSource, client.registeredByName)}</TableCell>
                      <TableCell>{client.email || "-"}</TableCell>
                      <TableCell>{new Date(client.createdAt).toLocaleDateString('pt-BR')}</TableCell>
                      <TableCell className="text-right">
                        <Button variant="ghost" size="icon" aria-label={`Editar ${client.name}`} onClick={() => startEditingClient(client)}><Pencil className="h-4 w-4" /></Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="text-destructive hover:text-destructive hover:bg-destructive/10"
                          aria-label={`Excluir ${client.name}`}
                          data-testid={`button-delete-client-${client.id}`}
                          onClick={() => handleDelete(client.id)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </div>

      <Dialog
        open={deletingClientId !== null}
        onOpenChange={(open) => {
          if (!open && !deleteClient.isPending) {
            setDeletingClientId(null);
            setDeleteConflictMessage("");
          }
        }}
      >
        <DialogContent
          className="w-[calc(100vw-1rem)] max-h-[90dvh] overflow-y-auto sm:max-w-lg"
          data-testid="dialog-delete-client-impact"
        >
          <DialogHeader>
            <DialogTitle>
              Excluir {deleteImpactQuery.data?.clientName ?? "cadastro do cliente"}?
            </DialogTitle>
            <DialogDescription>
              Confira o que será removido e o que continuará preservado.
            </DialogDescription>
          </DialogHeader>

          {deleteConflictMessage && (
            <p className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm" role="alert" data-testid="status-delete-client-conflict">
              {deleteConflictMessage}
            </p>
          )}

          {deleteImpactQuery.isLoading && !deleteImpactQuery.data ? (
            <div className="space-y-3" aria-label="Carregando resumo da exclusão">
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-20 w-full" />
            </div>
          ) : deleteImpactQuery.isError && !deleteImpactQuery.data ? (
            <div className="space-y-3 rounded-md border border-destructive/40 p-4">
              <p className="text-sm text-destructive" role="alert">
                Não foi possível carregar o resumo. Nenhum dado foi alterado.
              </p>
              <Button
                type="button"
                variant="outline"
                data-testid="button-retry-delete-impact"
                onClick={() => void deleteImpactQuery.refetch()}
              >
                <RefreshCw className="mr-2 h-4 w-4" /> Tentar novamente
              </Button>
            </div>
          ) : deleteImpactQuery.data ? (
            <div className="space-y-3">
              {deleteImpactQuery.isError && (
                <div className="rounded-md border border-destructive/40 p-3">
                  <p className="text-sm text-destructive" role="alert">
                    Não foi possível atualizar o resumo. Recarregue antes de excluir.
                  </p>
                  <Button
                    type="button"
                    variant="link"
                    className="h-auto px-0"
                    data-testid="button-retry-delete-impact-refresh"
                    onClick={() => void deleteImpactQuery.refetch()}
                  >
                    Tentar novamente
                  </Button>
                </div>
              )}
              <p className="text-sm text-muted-foreground">
                Telefone: <span className="font-medium text-foreground">{deleteImpactQuery.data.phone}</span>
              </p>
              <section className="rounded-lg border border-border p-3" data-testid="summary-delete-client-appointments">
                <h3 className="font-medium">Agendamentos</h3>
                <p className="mt-1 text-sm text-muted-foreground">
                  {deleteImpactQuery.data.upcomingAppointments} futuros e {deleteImpactQuery.data.historicalAppointments} anteriores ou finalizados.
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Os agendamentos serão mantidos; nenhum será excluído.
                </p>
              </section>
              <section className="rounded-lg border border-border p-3" data-testid="summary-delete-client-points">
                <h3 className="font-medium">Pontos compartilhados</h3>
                {deleteImpactQuery.data.loyaltyBalances.length === 0 ? (
                  <p className="mt-1 text-sm text-muted-foreground">Nenhum saldo de pontos encontrado para este telefone.</p>
                ) : (
                  <div className="mt-2 space-y-2">
                    {deleteImpactQuery.data.loyaltyBalances.map((balance) => (
                        <div
                          key={balance.clientPhone}
                          className="rounded-md bg-muted/40 p-2"
                          data-testid={`summary-delete-client-points-${balance.clientPhone.replace(/\D/g, "")}`}
                        >
                        <p className="text-sm">
                          {balance.points.toLocaleString("pt-BR")} pts · telefone {balance.clientPhone}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {balance.willBeDeleted
                            ? "Este saldo será removido, pois nenhum outro cadastro compartilha o telefone."
                            : deleteImpactQuery.data.otherProfilesWithPhone > 0
                              ? `Este saldo será preservado e continuará compartilhado com outros ${deleteImpactQuery.data.otherProfilesWithPhone} cadastro(s).`
                              : "Este saldo será mantido conforme a regra atual de vínculo do telefone."}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </section>
              <section className="rounded-lg border border-border p-3" data-testid="summary-delete-client-subscriptions">
                <h3 className="font-medium">Assinaturas</h3>
                {deleteImpactQuery.data.activeSubscriptions.length === 0 ? (
                  <p className="mt-1 text-sm text-muted-foreground">
                    Nenhuma assinatura ativa identificada. A exclusão não remove nem cancela assinaturas.
                  </p>
                ) : (
                  <>
                    <div className="mt-2 space-y-2">
                      {deleteImpactQuery.data.activeSubscriptions.map((subscription) => (
                        <div
                          key={subscription.id}
                          className="rounded-md bg-muted/40 p-2 text-sm"
                          data-testid={`summary-delete-client-subscription-${subscription.id}`}
                        >
                          <p className="font-medium">{subscription.planName ?? "Plano sem nome"}</p>
                          <p className="text-xs text-muted-foreground">
                            {subscription.creditsRemaining ?? 0} crédito(s) restante(s)
                            {subscription.expiresAt
                              ? ` · vence em ${new Date(subscription.expiresAt).toLocaleDateString("pt-BR")}`
                              : ""}
                          </p>
                        </div>
                      ))}
                    </div>
                    <p className="mt-2 text-xs text-muted-foreground">
                      As assinaturas continuarão ativas; a exclusão não as cancela.
                    </p>
                  </>
                )}
              </section>
              <p className="text-sm">
                O cadastro de <strong>{deleteImpactQuery.data.clientName}</strong> será removido. Agendamentos e assinaturas permanecem; confira acima se algum saldo será removido.
              </p>
            </div>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              data-testid="button-cancel-delete-client"
              disabled={deleteClient.isPending}
              onClick={() => {
                setDeletingClientId(null);
                setDeleteConflictMessage("");
              }}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="destructive"
              data-testid="button-confirm-delete-client"
              disabled={
                !deleteImpactQuery.data ||
                deleteImpactQuery.isLoading ||
                deleteImpactQuery.isFetching ||
                deleteImpactQuery.isError ||
                deleteClient.isPending
              }
              onClick={confirmDeleteClient}
            >
              {deleteClient.isPending ? "Excluindo…" : "Excluir cadastro"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={profileClientId !== null} onOpenChange={(open) => {
        if (!open) setProfileClientId(null);
      }}>
        <DialogContent className="w-[calc(100vw-1rem)] max-w-3xl max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{profile?.client.name ?? "Ficha do cliente"}</DialogTitle>
          </DialogHeader>

          {profileQuery.isLoading && !profile ? (
            <div className="space-y-3 py-2" aria-label="Carregando ficha do cliente">
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-40 w-full" />
            </div>
          ) : profileQuery.isError && !profile ? (
            <div className="space-y-3 py-6 text-center">
              <p className="text-sm text-destructive" role="alert">
                Não foi possível carregar os dados deste cliente.
              </p>
              <Button variant="outline" onClick={() => void profileQuery.refetch()}>
                <RefreshCw className="mr-2 h-4 w-4" /> Tentar novamente
              </Button>
            </div>
          ) : profile ? (
            <div className="space-y-5">
              {profileQuery.isError && (
                <p className="text-sm text-destructive" role="alert">
                  Não foi possível atualizar a ficha. Os dados carregados anteriormente continuam visíveis.
                  <Button variant="link" className="h-auto px-1" onClick={() => void profileQuery.refetch()}>
                    Tentar novamente
                  </Button>
                </p>
              )}
              <section className="rounded-lg border border-border p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 space-y-2">
                    <h2 className="text-xl font-semibold break-words">{profile.client.name}</h2>
                    <p className="flex items-center gap-2 text-sm text-muted-foreground">
                      <Phone className="h-4 w-4 shrink-0" />
                      <span>{profile.client.phone || "Telefone não informado"}</span>
                    </p>
                    {profile.client.email && (
                      <p className="flex items-center gap-2 text-sm text-muted-foreground break-all">
                        <Mail className="h-4 w-4 shrink-0" />
                        <span>{profile.client.email}</span>
                      </p>
                    )}
                    <p className="text-xs text-muted-foreground">
                      Cliente desde {new Date(profile.client.createdAt).toLocaleDateString("pt-BR")}
                    </p>
                    {profile.client.notes && (
                      <p className="text-sm whitespace-pre-wrap break-words">{profile.client.notes}</p>
                    )}
                  </div>
                  <Button
                    variant="outline"
                    className="shrink-0"
                    onClick={() => startEditingClient(profile.client, true)}
                  >
                    <Pencil className="mr-2 h-4 w-4" /> Editar cadastro
                  </Button>
                </div>
              </section>

              <section className="rounded-lg border border-border p-4">
                <div className="flex items-start gap-3">
                  <CircleDollarSign className="mt-0.5 h-5 w-5 text-primary" />
                  <div>
                    <p className="text-sm text-muted-foreground">Saldo de pontos vinculado ao telefone</p>
                    {loyaltyQuery.isLoading && !loyaltyQuery.data ? (
                      <Skeleton className="mt-2 h-7 w-20" />
                    ) : loyaltyQuery.isError && !loyaltyQuery.data ? (
                      <p className="mt-1 text-sm text-destructive" role="alert">Não foi possível carregar os pontos.</p>
                    ) : (
                      <p className="mt-1 text-2xl font-bold">{profilePoints.toLocaleString("pt-BR")} pts</p>
                    )}
                    {(profile.client.registrationSource === "family_booking" || profile.familyMembers.length > 0) && (
                      <p className="mt-1 text-xs text-muted-foreground">
                        Compartilhado entre cadastros que usam este telefone.
                      </p>
                    )}
                  </div>
                </div>
              </section>

              {profile.familyMembers.length > 0 && (
                <section className="space-y-2">
                  <h3 className="flex items-center gap-2 text-sm font-semibold">
                    <Users className="h-4 w-4" /> Pessoas deste grupo familiar
                  </h3>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {profile.familyMembers.map((familyMember) => (
                      <button
                        key={familyMember.id}
                        type="button"
                        className="flex min-w-0 items-center justify-between gap-3 rounded-lg border border-border p-3 text-left hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        onClick={() => setProfileClientId(familyMember.id)}
                      >
                        <span className="truncate font-medium">{familyMember.name}</span>
                        <span className="shrink-0 text-xs text-muted-foreground">Ver ficha</span>
                      </button>
                    ))}
                  </div>
                </section>
              )}

              <section className="space-y-3">
                <h3 className="flex items-center gap-2 text-sm font-semibold">
                  <CalendarDays className="h-4 w-4" /> Agendamentos
                </h3>
                <Tabs defaultValue="upcoming">
                  <TabsList className="grid w-full grid-cols-2">
                    <TabsTrigger value="upcoming">Próximos ({appointmentGroups.upcoming.length})</TabsTrigger>
                    <TabsTrigger value="history">Histórico ({appointmentGroups.history.length})</TabsTrigger>
                  </TabsList>
                  <TabsContent value="upcoming" className="mt-3 space-y-2">
                    {appointmentGroups.upcoming.length === 0 ? (
                      <p className="rounded-lg border border-dashed border-border p-5 text-center text-sm text-muted-foreground">
                        Este cliente não tem próximos agendamentos.
                      </p>
                    ) : appointmentGroups.upcoming.map((appointment) => (
                      <div key={appointment.id} className="flex flex-col gap-2 rounded-lg border border-border p-3 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0">
                          <p className="font-medium break-words">
                            {appointment.bookedForAnotherPerson ? appointment.clientName : appointment.serviceName}
                          </p>
                          <p className="text-sm text-muted-foreground">
                            {appointment.bookedForAnotherPerson ? `${appointment.serviceName} · ` : ""}
                            {formatAppointmentDate(appointment.scheduledAt)}
                          </p>
                          {appointment.barberName && (
                            <p className="text-xs text-muted-foreground">Profissional: {appointment.barberName}</p>
                          )}
                        </div>
                        <div className="flex shrink-0 items-center justify-between gap-3 sm:flex-col sm:items-end">
                          <Badge variant="outline">{getAppointmentStatusLabel(appointment.status)}</Badge>
                          <span className="text-sm font-semibold">
                            {appointment.servicePrice.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
                          </span>
                        </div>
                      </div>
                    ))}
                  </TabsContent>
                  <TabsContent value="history" className="mt-3 space-y-2">
                    {appointmentGroups.history.length === 0 ? (
                      <p className="rounded-lg border border-dashed border-border p-5 text-center text-sm text-muted-foreground">
                        Ainda não há agendamentos anteriores.
                      </p>
                    ) : appointmentGroups.history.map((appointment) => (
                      <div key={appointment.id} className="flex flex-col gap-2 rounded-lg border border-border p-3 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0">
                          <p className="font-medium break-words">
                            {appointment.bookedForAnotherPerson ? appointment.clientName : appointment.serviceName}
                          </p>
                          <p className="flex items-center gap-1 text-sm text-muted-foreground">
                            <Clock3 className="h-3.5 w-3.5" />
                            {appointment.bookedForAnotherPerson ? `${appointment.serviceName} · ` : ""}
                            {formatAppointmentDate(appointment.scheduledAt)}
                          </p>
                          {appointment.barberName && (
                            <p className="text-xs text-muted-foreground">Profissional: {appointment.barberName}</p>
                          )}
                        </div>
                        <div className="flex shrink-0 items-center justify-between gap-3 sm:flex-col sm:items-end">
                          <Badge variant="outline">{getAppointmentStatusLabel(appointment.status)}</Badge>
                          <span className="text-sm font-semibold">
                            {appointment.servicePrice.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
                          </span>
                        </div>
                      </div>
                    ))}
                  </TabsContent>
                </Tabs>
              </section>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
