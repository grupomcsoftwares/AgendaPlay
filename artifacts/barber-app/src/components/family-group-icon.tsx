import { UsersRound } from "lucide-react";
import { familyGroupColor, familyGroupTooltip } from "@/lib/familyGroupIndicator";

export function FamilyGroupIcon({
  phone,
  bookedByName,
  size = 15,
}: {
  phone: string;
  bookedByName?: string | null;
  size?: number;
}) {
  const color = familyGroupColor(phone);
  const tooltip = familyGroupTooltip(bookedByName);
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center"
      role="img"
      aria-label={tooltip}
      title={tooltip}
      style={{ color }}
    >
      <UsersRound size={size} aria-hidden="true" />
    </span>
  );
}
