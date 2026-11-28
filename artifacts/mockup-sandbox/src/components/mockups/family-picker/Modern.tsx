import { useState } from "react";
import { ArrowLeft, Check, ChevronRight, CirclePlus, Phone, Scissors, UserRound, UsersRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import "./_group.css";

type Profile = {
  name: string;
  lastName: string;
  isPrimary: boolean;
};

export function Modern() {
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
    <main className="ap-modern min-h-screen px-5 py-7 sm:px-8 sm:py-10">
      <style>{`
        .ap-modern {
          --ap-ink: #f3efe6;
          --ap-muted: #aaa69c;
          --ap-line: #34332e;
          --ap-paper: #0d0e0d;
          --ap-card: #151614;
          --ap-gold: #d4a441;
          --ap-gold-deep: #b9882c;
          --ap-gold-soft: #272117;
          color: var(--ap-ink);
          background:
            radial-gradient(ellipse at 50% -20%, rgba(212, 164, 65, .11), transparent 48%),
            var(--ap-paper);
          font-family: "DM Sans", "Avenir Next", sans-serif;
        }
        .ap-modern * { box-sizing: border-box; }
        .ap-modern .ap-shell { max-width: 440px; margin: 0 auto; }
        .ap-modern .ap-brand { letter-spacing: .17em; }
        .ap-modern .ap-display { font-family: "DM Sans", "Avenir Next", sans-serif; letter-spacing: -.045em; }
        .ap-modern .ap-card { background: var(--ap-card); border: 1px solid var(--ap-line); box-shadow: 0 16px 36px rgba(0, 0, 0, .18); }
        .ap-modern .ap-profile { transition: transform .18s ease, border-color .18s ease, box-shadow .18s ease; }
        .ap-modern .ap-profile:hover { transform: translateY(-1px); }
        .ap-modern .ap-profile:focus-visible { outline: 3px solid rgba(212, 164, 65, .34); outline-offset: 2px; }
        .ap-modern .ap-pop { animation: ap-rise .35s ease both; }
        @keyframes ap-rise { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }
        .ap-modern input { border-color: var(--ap-line); color: var(--ap-ink); background-color: #10110f; }
        .ap-modern input::placeholder { color: #76736b; }
        .ap-modern input:focus-visible { border-color: var(--ap-gold); box-shadow: 0 0 0 3px rgba(212, 164, 65, .12); }
        @media (prefers-reduced-motion: reduce) { .ap-modern *, .ap-modern *::before, .ap-modern *::after { animation-duration: .01ms !important; transition-duration: .01ms !important; } }
      `}</style>
      <div className="ap-shell ap-pop">
        <header className="mb-8">
          <div className="mb-10 flex items-center">
            <div className="ap-brand flex items-center gap-2 text-[11px] font-extrabold uppercase text-[#d4a441]">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl border border-[#d4a441]/40 bg-[#272117] text-[#e0b957]">
                <Scissors className="h-4 w-4" aria-hidden="true" />
              </span>
              AgendaPlay
            </div>
          </div>
          <p className="mb-2 text-[11px] font-bold uppercase tracking-[.16em] text-[#d4a441]">Para quem é o corte?</p>
          <h1 className="ap-display max-w-[360px] text-[34px] font-bold leading-[1.08] text-[#f3efe6] sm:text-[39px]">
            Quem vai cortar o cabelo?
          </h1>
          <p className="mt-3 max-w-[370px] text-[14px] leading-6 text-[#aaa69c]">
            Escolha você ou um familiar. O telefone continua sendo o contato do agendamento.
          </p>
        </header>

        {addingFamilyMember ? (
          <section className="ap-card ap-pop rounded-[22px] p-5 sm:p-6" aria-label="Adicionar familiar">
            <div className="mb-5 flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[14px] border border-[#d4a441]/20 bg-[#272117] text-[#d4a441]">
                <CirclePlus className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-[17px] font-bold text-[#f3efe6]">Adicionar familiar</h2>
                <p className="mt-1 text-[13px] text-[#aaa69c]">Informe o nome de quem vai receber o corte.</p>
              </div>
            </div>
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="modern-first-name" className="text-[12px] font-semibold text-[#d1cabb]">Nome</Label>
                <Input id="modern-first-name" value={firstName} onChange={(event) => setFirstName(event.target.value)} placeholder="Ex.: Marina" autoFocus className="h-12 rounded-xl border-[#34332e] bg-[#10110f] px-4 text-[#f3efe6]" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="modern-last-name" className="text-[12px] font-semibold text-[#d1cabb]">Sobrenome</Label>
                <Input id="modern-last-name" value={lastName} onChange={(event) => setLastName(event.target.value)} placeholder="Ex.: Carneiro" className="h-12 rounded-xl border-[#34332e] bg-[#10110f] px-4 text-[#f3efe6]" />
              </div>
            </div>
            <div className="my-5 flex items-start gap-3 rounded-xl border border-[#d4a441]/15 bg-[#211d14] px-4 py-3 text-[12px] leading-5 text-[#c1b8a4]">
              <Phone className="mt-0.5 h-4 w-4 shrink-0 text-[#d4a441]" aria-hidden="true" />
              <p>O telefone informado nos dados de contato continua valendo para todos da família.</p>
            </div>
            <div className="grid grid-cols-[.8fr_1.2fr] gap-3">
              <Button type="button" variant="outline" onClick={() => setAddingFamilyMember(false)} className="h-12 rounded-xl border-[#48453c] bg-transparent font-semibold text-[#d1cabb] hover:bg-[#22221f]">
                <ArrowLeft className="mr-2 h-4 w-4" aria-hidden="true" /> Voltar
              </Button>
              <Button type="button" disabled={!firstName.trim() || !lastName.trim()} onClick={addProfile} className="h-12 rounded-xl bg-[#b9882c] font-semibold text-[#17140e] hover:bg-[#d4a441] disabled:cursor-not-allowed disabled:opacity-45">
                Continuar <ChevronRight className="ml-1 h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          </section>
        ) : (
          <section aria-label="Perfis da família">
            <div className="mb-3 flex items-center justify-between px-1">
              <h2 className="text-[12px] font-bold uppercase tracking-[.12em] text-[#c0b9a9]">Perfis disponíveis</h2>
              <span className="text-[11px] font-medium text-[#89857c]">{profiles.length} {profiles.length === 1 ? "perfil" : "perfis"}</span>
            </div>
            <div className="space-y-3">
              {profiles.map((profile, index) => {
                const selected = selectedIndex === index;
                return (
                  <button
                    key={`${profile.name}-${profile.lastName}-${index}`}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setSelectedIndex(index)}
                    className={`ap-profile ap-card flex w-full items-center gap-4 rounded-[20px] p-4 text-left ${selected ? "border-[#c79a3f] ring-1 ring-[#c79a3f] shadow-[0_12px_28px_rgba(212,164,65,.08)]" : "hover:border-[#6c6047]"}`}
                  >
                    <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-[16px] ${selected ? "bg-[#d4a441] text-[#17140e]" : "border border-[#3c3931] bg-[#22211d] text-[#c3a967]"}`}>
                      {profile.isPrimary ? <UserRound className="h-5 w-5" aria-hidden="true" /> : <UsersRound className="h-5 w-5" aria-hidden="true" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[16px] font-bold tracking-[-.02em] text-[#f3efe6]">{profile.name} {profile.lastName}</span>
                      <span className="mt-1 block text-[12px] font-medium text-[#aaa69c]">{profile.isPrimary ? "Você" : "Familiar"}</span>
                    </span>
                    <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ${selected ? "border-[#d4a441] bg-[#d4a441] text-[#17140e]" : "border-[#514c3f] text-transparent"}`}>
                      <Check className="h-3.5 w-3.5" strokeWidth={3} aria-hidden="true" />
                    </span>
                  </button>
                );
              })}
            </div>

            <button type="button" onClick={() => { setReturnedToContact(false); setAddingFamilyMember(true); }} className="mt-4 flex min-h-[58px] w-full items-center justify-center gap-2 rounded-[17px] border border-dashed border-[#77633a] bg-[#211d14] px-4 text-[13px] font-bold text-[#dfb757] transition-colors hover:bg-[#2a2418] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4a441]">
              <CirclePlus className="h-[18px] w-[18px]" aria-hidden="true" />
              Agendar para outra pessoa
            </button>

            <Button type="button" variant="ghost" className="mt-3 h-11 w-full rounded-xl text-[13px] font-semibold text-[#aaa69c] hover:bg-white/5 hover:text-[#e3c26f]" onClick={() => setReturnedToContact(true)}>
              Voltar aos dados de contato
            </Button>
            {returnedToContact && (
              <div className="mt-2 rounded-xl border border-[#d4a441]/20 bg-[#211d14] px-4 py-3 text-center text-[12px] font-medium text-[#dfc77f]" role="status">
                Volta para a etapa dos dados de contato.
              </div>
            )}
            <p className="mt-4 text-center text-[11px] leading-5 text-[#817d74]">
              O telefone de contato é compartilhado por todos os perfis da família.
            </p>
          </section>
        )}
      </div>
    </main>
  );
}
