import { useMemo, useState } from "react";
import { Award, Search, Users } from "lucide-react";
import {
  getListClientsQueryKey,
  getListLoyaltyClientsQueryKey,
  useListClients,
  useListLoyaltyClients,
} from "@workspace/api-client-react";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type LoyaltyRow = {
  key: string;
  phone: string;
  names: string[];
  points: number;
};

function normalizePhone(phone: string): string {
  return phone.replace(/\D/g, "");
}

function formatPhone(phone: string): string {
  const digits = normalizePhone(phone);
  if (digits.length === 11) return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
  if (digits.length === 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return phone || "Sem telefone";
}

export default function LoyaltyPoints() {
  const [search, setSearch] = useState("");
  const clientsQuery = useListClients(
    {},
    { query: { queryKey: getListClientsQueryKey({}) } },
  );
  const balancesQuery = useListLoyaltyClients({
    query: { queryKey: getListLoyaltyClientsQueryKey() },
  });

  const rows = useMemo(() => {
    const rowsByPhone = new Map<string, LoyaltyRow>();

    for (const client of clientsQuery.data ?? []) {
      const normalizedPhone = normalizePhone(client.phone);
      const key = normalizedPhone || `client-${client.id}`;
      let row = rowsByPhone.get(key);
      if (!row) {
        row = { key, phone: client.phone, names: [], points: 0 };
        rowsByPhone.set(key, row);
      }
      if (client.name && !row.names.includes(client.name)) row.names.push(client.name);
    }

    for (const balance of balancesQuery.data ?? []) {
      const normalizedPhone = normalizePhone(balance.clientPhone);
      if (!normalizedPhone) continue;

      let row = rowsByPhone.get(normalizedPhone);
      if (!row) {
        row = { key: normalizedPhone, phone: balance.clientPhone, names: [], points: 0 };
        rowsByPhone.set(normalizedPhone, row);
      }
      row.points = balance.points;
      if (
        balance.clientName &&
        balance.clientName !== balance.clientPhone &&
        !row.names.includes(balance.clientName)
      ) {
        row.names.push(balance.clientName);
      }
    }

    return [...rowsByPhone.values()].sort((a, b) => {
      if (a.points !== b.points) return b.points - a.points;
      return (a.names[0] ?? a.phone).localeCompare(b.names[0] ?? b.phone, "pt-BR");
    });
  }, [balancesQuery.data, clientsQuery.data]);

  const normalizedSearch = normalizePhone(search);
  const filteredRows = useMemo(() => {
    const query = search.trim().toLocaleLowerCase("pt-BR");
    if (!query) return rows;
    return rows.filter((row) =>
      row.names.some((name) => name.toLocaleLowerCase("pt-BR").includes(query)) ||
      row.phone.toLocaleLowerCase("pt-BR").includes(query) ||
      (normalizedSearch.length > 0 && normalizePhone(row.phone).includes(normalizedSearch)),
    );
  }, [normalizedSearch, rows, search]);

  const totalPoints = rows.reduce((total, row) => total + row.points, 0);
  const isLoading = clientsQuery.isLoading || balancesQuery.isLoading;
  const hasError = clientsQuery.isError || balancesQuery.isError;

  return (
    <div className="flex-1 space-y-6 overflow-auto bg-background p-4 md:p-8">
      <header>
        <h1 className="text-2xl font-bold tracking-tight md:text-3xl">Pontos dos clientes</h1>
        <p className="mt-1 text-sm text-muted-foreground md:text-base">
          Consulte o saldo de fidelidade de cada cliente.
        </p>
      </header>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardContent className="flex items-center gap-4 pt-6">
            <div className="rounded-xl bg-primary/10 p-3 text-primary">
              <Users className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Clientes com telefone</p>
              <p className="text-2xl font-bold tabular-nums" data-testid="text-loyalty-client-count">
                {isLoading ? "—" : rows.length.toLocaleString("pt-BR")}
              </p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center gap-4 pt-6">
            <div className="rounded-xl bg-amber-500/10 p-3 text-amber-500">
              <Award className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Pontos disponíveis</p>
              <p className="text-2xl font-bold tabular-nums" data-testid="text-loyalty-total-points">
                {isLoading ? "—" : totalPoints.toLocaleString("pt-BR")}
              </p>
            </div>
          </CardContent>
        </Card>
      </div>

      <div
        className="rounded-xl border border-amber-500/20 bg-amber-500/5 px-4 py-3 text-sm text-muted-foreground"
        data-testid="notice-loyalty-phone-balance"
      >
        O saldo atual é controlado por telefone. Familiares que usam o mesmo número compartilham o saldo exibido.
      </div>

      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Buscar por nome ou telefone..."
          className="pl-9"
          data-testid="input-search-loyalty-clients"
        />
      </div>

      <section className="overflow-hidden rounded-xl border border-border bg-card" aria-label="Saldo de pontos por cliente">
        {isLoading ? (
          <div className="space-y-3 p-4" data-testid="status-loading-loyalty-clients">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : hasError ? (
          <div className="p-8 text-center text-sm text-destructive" role="alert" data-testid="status-error-loyalty-clients">
            Não foi possível carregar os pontos dos clientes. Atualize a página e tente novamente.
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="p-10 text-center" data-testid="status-empty-loyalty-clients">
            <Users className="mx-auto mb-3 h-9 w-9 text-muted-foreground/40" aria-hidden="true" />
            <p className="font-medium">
              {rows.length === 0 ? "Nenhum cliente cadastrado" : "Nenhum cliente encontrado"}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              {rows.length === 0
                ? "Os clientes aparecerão aqui quando forem cadastrados."
                : "Tente buscar por outro nome ou telefone."}
            </p>
          </div>
        ) : (
          <>
            <div className="divide-y divide-border md:hidden">
              {filteredRows.map((row) => (
                <article
                  key={row.key}
                  className="flex items-center justify-between gap-4 px-4 py-3"
                  data-testid={`card-loyalty-client-${row.key}`}
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium">{row.names.join(", ") || "Cliente sem nome"}</p>
                    <p className="text-sm text-muted-foreground">{formatPhone(row.phone)}</p>
                  </div>
                  <p className="shrink-0 font-semibold tabular-nums text-amber-500" data-testid={`text-client-points-${row.key}`}>
                    {row.points.toLocaleString("pt-BR")} pts
                  </p>
                </article>
              ))}
            </div>

            <div className="hidden overflow-x-auto md:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Cliente</TableHead>
                    <TableHead>Telefone</TableHead>
                    <TableHead className="text-right">Pontos</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredRows.map((row) => (
                    <TableRow key={row.key} data-testid={`row-loyalty-client-${row.key}`}>
                      <TableCell className="font-medium">{row.names.join(", ") || "Cliente sem nome"}</TableCell>
                      <TableCell>{formatPhone(row.phone)}</TableCell>
                      <TableCell className="text-right font-semibold tabular-nums text-amber-500" data-testid={`text-client-points-${row.key}`}>
                        {row.points.toLocaleString("pt-BR")} pts
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
