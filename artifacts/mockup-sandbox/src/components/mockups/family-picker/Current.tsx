import { useState } from "react";
import { ChevronRight, User, UsersRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import "./_group.css";

const amber = "hsl(38 88% 55%)";
const amberSoft = "hsl(38 88% 55% / 0.15)";
const amberDeep = "hsl(38 80% 45%)";

type Profile = {
  name: string;
  lastName: string;
  isPrimary: boolean;
};

export function Current() {
  const [profiles, setProfiles] = useState<Profile[]>([
    { name: "José", lastName: "Carneiro", isPrimary: true },
  ]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [addingFamilyMember, setAddingFamilyMember] = useState(false);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [returnedToContact, setReturnedToContact] = useState(false);

  const addProfile = () => {
    if (!firstName.trim() || !lastName.trim()) return;
    const nextProfiles = [...profiles, { name: firstName.trim(), lastName: lastName.trim(), isPrimary: false }];
    setProfiles(nextProfiles);
    setSelectedIndex(nextProfiles.length - 1);
    setFirstName("");
    setLastName("");
    setAddingFamilyMember(false);
  };

  return (
    <div className="min-h-screen bg-background px-4 py-10 text-foreground flex items-center justify-center">
      <div className="w-full max-w-md space-y-6">
        <header className="space-y-2 text-center">
          <div
            className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border"
            style={{ borderColor: amber, backgroundColor: amberSoft, color: amber }}
          >
            <UsersRound className="h-8 w-8" aria-hidden="true" />
          </div>
          <h1 className="text-2xl font-bold">Quem vai cortar o cabelo?</h1>
          <p className="text-sm text-muted-foreground">
            Escolha você ou um familiar. O telefone continua sendo o contato do agendamento.
          </p>
        </header>

        {addingFamilyMember ? (
          <div className="space-y-4 rounded-2xl border border-border bg-card p-4">
            <div className="space-y-2">
              <Label htmlFor="current-first-name">Nome</Label>
              <Input
                id="current-first-name"
                value={firstName}
                onChange={(event) => setFirstName(event.target.value)}
                placeholder="Nome"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="current-last-name">Sobrenome</Label>
              <Input
                id="current-last-name"
                value={lastName}
                onChange={(event) => setLastName(event.target.value)}
                placeholder="Sobrenome"
              />
            </div>
            <p className="text-xs text-muted-foreground">O telefone permanece como contato do agendamento.</p>
            <div className="grid grid-cols-2 gap-3">
              <Button type="button" variant="outline" onClick={() => setAddingFamilyMember(false)}>Voltar</Button>
              <Button
                type="button"
                disabled={!firstName.trim() || !lastName.trim()}
                onClick={addProfile}
                style={{ backgroundColor: amberDeep, color: "white" }}
              >
                Continuar
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {profiles.map((profile, index) => (
              <button
                key={`${profile.name}-${profile.lastName}-${index}`}
                type="button"
                aria-pressed={selectedIndex === index}
                onClick={() => setSelectedIndex(index)}
                className="flex w-full items-center gap-3 rounded-xl border border-border bg-card p-4 text-left transition-colors hover:border-amber-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
              >
                <span
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full"
                  style={{ backgroundColor: amberSoft, color: amber }}
                >
                  {profile.isPrimary
                    ? <User className="h-5 w-5" aria-hidden="true" />
                    : <UsersRound className="h-5 w-5" aria-hidden="true" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{profile.name} {profile.lastName}</span>
                  <span className="block text-xs text-muted-foreground">
                    {profile.isPrimary ? "Você" : "Familiar"}
                  </span>
                </span>
                <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
              </button>
            ))}
            <Button
              type="button"
              variant="outline"
              className="h-12 w-full"
              onClick={() => setAddingFamilyMember(true)}
            >
              <UsersRound className="mr-2 h-4 w-4" aria-hidden="true" />
              Agendar para outra pessoa
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="w-full text-muted-foreground"
              onClick={() => setReturnedToContact(true)}
            >
              Voltar aos dados de contato
            </Button>
            {returnedToContact && (
              <p className="text-center text-xs text-muted-foreground" role="status">
                Volta para a etapa dos dados de contato.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
