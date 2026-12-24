import type { ReactNode } from "react";
import { Check, CircleDollarSign, ExternalLink, Pencil, Shuffle } from "lucide-react";
import { Button } from "../ui";
import { linkHost, PAY_MODE_LABEL, STATUS_LABEL, type Item } from "../../lib/model";
import { mapsLink } from "../../lib/maps";
import { whenText } from "../../lib/timeline";
import { BookTable } from "./BookTable";
import { KIND_ICON } from "./Timeline";

/**
 * A plan, to read (design pass, 12/22): what a tap on its card opens, for everyone. When, where,
 * what it costs, who's in and what you can do about it; an Owner's Edit opens the form. It used to
 * open on the form itself, where friends who came to look something up landed in fields.
 */
export function PlanView({
  item,
  paid,
  by,
  price,
  near,
  going,
  cost,
  saved,
  onEdit,
  onConfirmCost,
  onSeeAlternatives,
}: {
  item: Item;
  /** Its cost is in: the card says Paid, and so does this. */
  paid: boolean;
  /** "Suggested by Sam", when it's known. */
  by: string | null;
  /** The price as on its card: "~$95 pp est.", or "$556". */
  price: string | null;
  /** The day's stop, for a restaurant's booking sites. */
  near: string | null;
  /** Your vote or your in and out, and who's in. */
  going: ReactNode;
  /** Its bill, everyone's own costs and its payment schedule. */
  cost: ReactNode;
  /** A copy saved on this device, shown with no connection: nobody can change it. */
  saved: boolean;
  /** Owners only. */
  onEdit?: () => void;
  onConfirmCost?: () => void;
  onSeeAlternatives?: () => void;
}) {
  const Icon = KIND_ICON[item.kind];
  const billed = item.pay_mode === "split" && paid;
  const travel = item.kind === "flight" || item.kind === "transport";
  return (
    <div data-testid="plan-view">
      <div className="flex items-center gap-2.5">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/10" aria-hidden>
          <Icon className="size-4 text-gold-dark" />
        </span>
        <PlanStatus item={item} paid={paid} by={by} />
      </div>

      <dl className="mt-3 divide-y divide-foreground/10 border-y border-foreground/10 text-sm">
        <Row label="When">{whenText(item)}</Row>
        {item.location && (
          <Row label="Where">
            {travel ? (
              item.location
            ) : (
              <a
                href={mapsLink(item.kind === "stay" ? "" : item.title, item.location)}
                target="_blank"
                rel="noopener noreferrer"
                className="underline decoration-foreground/40 underline-offset-4"
              >
                {item.location}
                <span className="sr-only"> (opens Google Maps)</span>
              </a>
            )}
          </Row>
        )}
        {/* Once the bill is in, the green line below says who paid and your share. */}
        {!billed && (
          <Row label="Cost">
            {price && <span className="font-semibold">{price}</span>}
            {price && " · "}
            {PAY_MODE_LABEL[item.pay_mode]}
          </Row>
        )}
        {item.link && (
          <Row label="Link">
            <a
              href={item.link}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold underline underline-offset-4"
            >
              {linkHost(item.link)} <ExternalLink className="mb-0.5 inline size-3.5" aria-hidden />
            </a>
          </Row>
        )}
        {item.notes && (
          <Row label="Notes">
            <span className="whitespace-pre-line break-words">{item.notes}</span>
          </Row>
        )}
      </dl>
      {item.kind === "meal" && <BookTable name={item.title} location={item.location} near={near} className="mt-3" />}

      <div className="mt-4 space-y-4">
        {cost}
        {going}
      </div>

      {onEdit ? (
        <div className="sheet-actions !mt-5 flex flex-wrap items-center gap-2">
          <Button type="button" variant="quiet" onClick={onEdit} data-testid="plan-edit">
            <Pencil /> Edit
          </Button>
          {onSeeAlternatives && !travel && item.status !== "confirmed" && (
            <Button type="button" variant="quiet" onClick={onSeeAlternatives}>
              <Shuffle /> Alternatives
            </Button>
          )}
          {onConfirmCost && item.pay_mode === "split" && !paid && item.status !== "suggested" && (
            <Button type="button" className="flex-1" onClick={onConfirmCost}>
              <CircleDollarSign /> {item.status === "confirmed" ? "Add the real cost" : "Confirm and log the cost"}
            </Button>
          )}
        </div>
      ) : (
        <p className="mt-4 text-xs text-muted-foreground">{saved ? "Changes wait until you're back online." : "Only the trip's owners can change plans."}</p>
      )}
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-3 py-2.5">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium text-foreground">{children}</dd>
    </div>
  );
}

/** Where the plan stands, in the same words and marks as its card. */
function PlanStatus({ item, paid, by }: { item: Item; paid: boolean; by: string | null }) {
  if (item.status === "confirmed")
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-green-500/15 px-3 py-1 text-sm font-semibold text-green-800" data-testid="plan-status">
        <Check className="size-3.5" strokeWidth={3} aria-hidden /> {paid ? "Paid" : "Confirmed"}
      </span>
    );
  return (
    <span className="inline-flex items-center gap-2 text-sm font-semibold text-foreground" data-testid="plan-status">
      <span
        aria-hidden
        className={`inline-block h-3 w-4 rounded-[4px] border-2 ${item.status === "suggested" ? "border-dotted border-foreground/60" : "border-foreground/55"}`}
      />
      {by || STATUS_LABEL[item.status]}
    </span>
  );
}
