import { UsersRound } from "lucide-react";
import { familyGroupColor, familyGroupTooltip } from "@/lib/familyGroupIndicator";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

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
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="inline-flex shrink-0 items-center justify-center rounded-sm border-0 bg-transparent p-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          aria-label={tooltip}
          title={tooltip}
          style={{ color }}
        >
          <UsersRound size={size} aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent side="top" className="w-auto max-w-[calc(100vw-2rem)] px-3 py-2 text-center text-xs">
        {tooltip}
      </PopoverContent>
    </Popover>
  );
}
