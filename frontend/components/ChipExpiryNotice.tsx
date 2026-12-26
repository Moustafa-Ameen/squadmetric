import { Hourglass } from "lucide-react";
import Link from "next/link";
import { chipExpiryText, chipExpiryTitle } from "@/lib/chipExpiry";
import { formatDeadline } from "@/lib/format";
import type { ChipExpiry } from "@/lib/types";

export function ChipExpiryNotice({
  expiry,
  note,
  linkToGuide = false,
}: {
  expiry?: ChipExpiry | null;
  note?: string;
  linkToGuide?: boolean;
}) {
  if (!expiry?.chips.length) return null;
  return (
    <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-950">
      <Hourglass className="mt-1 h-4 w-4 shrink-0 text-amber-700" />
      <div>
        <strong className="font-extrabold">{chipExpiryTitle(expiry)}</strong>
        <p>
          {chipExpiryText(expiry, formatDeadline(expiry.deadline))}
          {note ? ` ${note}` : ""}
        </p>
        {linkToGuide ? (
          <Link href="/chips" className="font-extrabold text-amber-950 underline underline-offset-2">
            Compare chip windows
          </Link>
        ) : null}
      </div>
    </div>
  );
}
