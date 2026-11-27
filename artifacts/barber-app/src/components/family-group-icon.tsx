import { UsersRound } from "lucide-react";
import { familyGroupColor } from "@/lib/familyGroupIndicator";

export function FamilyGroupIcon({
  phone,
  size = 15,
}: {
  phone: string;
  size?: number;
}) {
  const color = familyGroupColor(phone);
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center"
      role="img"
      aria-label="Agendamento do mesmo grupo familiar"
      title="Agendamento do mesmo grupo familiar"
      style={{ color }}
    >
      <UsersRound size={size} aria-hidden="true" />
    </span>
  );
}
