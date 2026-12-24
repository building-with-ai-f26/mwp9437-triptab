import { useState } from "react";
import { personTone } from "../../lib/initials";
import { Link } from "react-router";
import { Check, Copy, Link2, Mail, MessageSquare, Pencil, RefreshCw, Settings2, Trash2, UserCheck, UserPlus, UserX, Wallet } from "lucide-react";
import { PayLine } from "./PayInfo";
import { Button, DarkField, Dialog, Segmented } from "../ui";
import { inviteUrl, sendInviteEmail, type PersonDraft, type TripTaste } from "../../lib/api";
import { tastesSummary } from "../../lib/tastes";
import { venmoLooksRight, ZELLE_FORMAT, zelleLooksRight } from "../../lib/pay";
import { ROLE_LABEL, type GroupLink, type Role, type Traveler, type Trip } from "../../lib/model";
import { track } from "../../lib/analytics";
import { inviteText, useCopy } from "../../lib/invite";
import { confirmFirst } from "../../lib/confirm";

const ROLE_OPTIONS = [
  { value: "owner" as Role, label: "Owner" },
  { value: "viewer" as Role, label: "Viewer" },
];

const ROLE_HELP: Record<Role, string> = {
  owner: "Owners add plans, costs and people, and can change roles.",
  viewer: "Viewers see the trip and opt in or out of plans.",
};

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}

export function PeopleCard({
  trip,
  travelers,
  link,
  meId,
  canEdit,
  onAdd,
  onRole,
  onRemove,
  onEditPerson,
  onReplace,
  onFreeSpot,
  payReady = false,
  zelleReady = false,
  onEditMyPay,
  onVenmoFor,
  linkControls,
  tastes,
}: {
  trip: Trip;
  travelers: Traveler[];
  link: GroupLink | null;
  meId: string | null;
  canEdit: boolean;
  onAdd: () => void;
  onRole: (t: Traveler, role: Role) => Promise<void>;
  onRemove: (t: Traveler) => Promise<void>;
  /** Owners: fix a not-yet-joined person's name, email or phone (12/13). */
  onEditPerson?: (t: Traveler, p: { name: string; email: string; phone: string }) => Promise<void>;
  /** Owners: hand a placeholder's spot (costs, plans, payments) to someone who joined (12/13). */
  onReplace?: (placeholder: Traveler, withPerson: Traveler) => Promise<void>;
  /** Owners: take the account off a spot the wrong person claimed; the spot stays (12/24). */
  onFreeSpot?: (t: Traveler) => Promise<void>;
  /** The database has Venmo names (and maybe Zelle): show how each person is paid. */
  payReady?: boolean;
  /** The database has Zelle too: an Owner's button offers both (C20). */
  zelleReady?: boolean;
  /** Your own row: how people pay you. */
  onEditMyPay?: () => void;
  /** Owners: add or fix someone's Venmo, until they set their own. */
  onVenmoFor?: (t: Traveler) => void;
  /** What people chose to share from their profile's survey (C51). */
  tastes?: TripTaste[];
  /** Owners only: the group link lives inside People (Mike's call, 11/16). Viewers never get it. */
  linkControls?: {
    onChange: (patch: Partial<Pick<GroupLink, "default_role" | "enabled">>) => Promise<void>;
    onReset: () => Promise<void>;
  };
}) {
  const [copied, copy] = useCopy();
  const [error, setError] = useState<string | null>(null);
  // Invite emails: who is being emailed now, who was emailed, and why one didn't go.
  const [emailing, setEmailing] = useState<string | null>(null);
  const [emailed, setEmailed] = useState<Record<string, boolean>>({});
  const [emailNote, setEmailNote] = useState<Record<string, string>>({});
  const emailInvite = async (t: Traveler, url: string) => {
    setEmailing(t.id);
    setEmailNote((n) => ({ ...n, [t.id]: "" }));
    const r = await sendInviteEmail(trip.id, t.id);
    setEmailing(null);
    if (r.ok) {
      setEmailed((e) => ({ ...e, [t.id]: true }));
      track("invite emailed");
    } else if (r.code === "not_set_up") {
      // No email key in this project yet: open the Owner's own mail app, as before.
      window.location.href = `mailto:${t.email}?subject=${encodeURIComponent(`${trip.name} on TripTab`)}&body=${encodeURIComponent(inviteText(trip, url, t.name))}`;
    } else {
      setEmailNote((n) => ({ ...n, [t.id]: r.error }));
    }
  };
  const joined = travelers.filter((t) => t.user_id).length;
  const [editing, setEditing] = useState<Traveler | null>(null);

  const run = async (fn: () => Promise<void>) => {
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <section className="surface rounded-2xl p-4 sm:p-5" aria-labelledby="people-title">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div>
          <h2 id="people-title" className="font-display text-lg font-bold">
            People
          </h2>
          <p className="text-sm text-muted-foreground">
            {travelers.length} on the trip, {joined} joined
          </p>
        </div>
        {canEdit && (
          <Button size="sm" onClick={onAdd}>
            <UserPlus /> Add
          </Button>
        )}
      </div>

      {canEdit && link && linkControls && (
        <GroupLinkSection trip={trip} link={link} onChange={linkControls.onChange} onReset={linkControls.onReset} />
      )}

      <ul className="divide-y divide-foreground/10">
        {travelers.map((t, ti) => {
          const me = t.id === meId;
          const shared = tastes?.find((x) => x.traveler_id === t.id);
          const taste = shared ? tastesSummary(shared.cuisines, shared.activities) : null;
          const url = link?.enabled ? inviteUrl(link.token, t.id) : null;
          return (
            <li key={t.id} className="py-3.5">
              <div className="flex items-center gap-2.5">
                {/* Each person's own color, the same as on the itinerary's cards (12/7); dashed until they join. */}
                <span
                  className={`grid size-9 shrink-0 place-items-center rounded-full text-xs font-bold text-foreground ${
                    t.user_id ? "" : "border-2 border-dashed border-foreground/30"
                  }`}
                  style={{ background: personTone(ti) ?? undefined }}
                  aria-hidden
                >
                  {initials(t.name)}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[15px] font-semibold">
                    {t.name} {me && <span className="font-normal text-muted-foreground">(you)</span>}
                  </p>
                  <p className="text-[13px] text-muted-foreground">
                    {t.user_id ? (
                      <span className="inline-flex items-center gap-1 font-medium text-green-900">
                        <Check className="size-3" /> Joined
                      </span>
                    ) : (
                      "Not joined yet"
                    )}
                    {canEdit && (t.email || t.phone) ? ` · ${t.email ?? t.phone}` : ""}
                  </p>
                  {payReady && <PayLine person={t} isMe={me} />}
                  {/* What they chose to share from their profile's survey (C51); private picks never come here. */}
                  {taste && (
                    <p className="mt-0.5 text-xs text-foreground/80" data-testid="tastes-line">
                      {taste}
                    </p>
                  )}
                </div>
                {canEdit && !me ? (
                  <select
                    aria-label={`${t.name}'s role`}
                    className="h-9 rounded-full border border-foreground/20 bg-white px-2.5 text-[13px] font-medium"
                    value={t.role}
                    onChange={(e) => run(() => onRole(t, e.target.value as Role))}
                  >
                    <option value="owner">Owner</option>
                    <option value="viewer">Viewer</option>
                  </select>
                ) : (
                  <span className="rounded-full bg-tile px-2.5 py-1 text-[13px] font-semibold text-gold-dark">
                    {ROLE_LABEL[t.role]}
                  </span>
                )}
              </div>
              {payReady && me && onEditMyPay && (
                <div className="mt-2 pl-11">
                  <button
                    type="button"
                    className="inline-flex h-9 items-center gap-1.5 rounded-full border border-foreground/20 bg-white px-3 text-[13px] font-medium hover:bg-foreground/5"
                    onClick={onEditMyPay}
                  >
                    <Wallet className="size-3" /> {t.venmo || t.zelle ? "Edit how people pay you" : "Add how people pay you"}
                  </button>
                  {/* Your profile (C50): the same details for every trip, your phone, and the lock. */}
                  <Link to="/you" className="ml-2 inline-flex h-8 items-center text-xs font-semibold text-foreground underline underline-offset-4">
                    Your profile
                  </Link>
                </div>
              )}
              {canEdit && !me && t.user_id && (
                <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1.5 pl-11">
                  {payReady && !t.pay_locked && onVenmoFor && (
                    <button
                      type="button"
                      className="inline-flex h-9 items-center gap-1.5 rounded-full border border-foreground/20 bg-white px-3 text-[13px] font-medium hover:bg-foreground/5"
                      onClick={() => onVenmoFor(t)}
                    >
                      <Wallet className="size-3" /> {payForLabel(t, zelleReady)}
                    </button>
                  )}
                  {onFreeSpot && (
                    <button
                      type="button"
                      className="inline-flex h-9 items-center gap-1.5 rounded-full px-1.5 text-[13px] font-medium text-foreground underline decoration-foreground/30 underline-offset-4 hover:bg-foreground/5"
                      onClick={async () => {
                        const yes = await confirmFirst({
                          title: `Did the wrong person join as ${t.name}?`,
                          body: `Whoever joined as ${t.name} loses this trip right away. The spot keeps its costs and plans, and its Venmo and Zelle are cleared. They can still use the group link, so reset it too if you don't know them.`,
                          action: "Free this spot",
                          danger: true,
                        });
                        if (yes) run(() => onFreeSpot(t));
                      }}
                    >
                      <UserX className="size-3" /> Wrong person?
                    </button>
                  )}
                </div>
              )}
              {canEdit && !t.user_id && (
                <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1.5 pl-11">
                  {url ? (
                    <>
                      <button
                        className="inline-flex h-9 items-center gap-1.5 rounded-full border border-foreground/20 bg-white px-3 text-[13px] font-medium hover:bg-foreground/5"
                        onClick={() => {
                          copy(t.id, url);
                          track("group link copied", { kind: "personal" });
                        }}
                      >
                        {copied === t.id ? <Check className="size-3" /> : <Copy className="size-3" />}
                        {copied === t.id ? "Copied" : "Copy invite"}
                      </button>
                      {/* ph-no-capture: the link's token stays out of PostHog's replays and clicks (analytics.ts). */}
                      <a
                        className="ph-no-capture inline-flex h-9 items-center gap-1.5 rounded-full border border-foreground/20 bg-white px-3 text-[13px] font-medium hover:bg-foreground/5"
                        href={`sms:${t.phone ?? ""}?&body=${encodeURIComponent(inviteText(trip, url, t.name))}`}
                        onClick={() => track("group link texted", { kind: "personal" })}
                      >
                        <MessageSquare className="size-3" /> Text
                      </a>
                      {t.email && (
                        <button
                          className="inline-flex h-9 items-center gap-1.5 rounded-full border border-foreground/20 bg-white px-3 text-[13px] font-medium hover:bg-foreground/5 disabled:opacity-60"
                          disabled={emailing === t.id || emailed[t.id]}
                          onClick={() => emailInvite(t, url)}
                        >
                          {emailed[t.id] ? <Check className="size-3" /> : <Mail className="size-3" />}
                          {emailing === t.id ? "Sending..." : emailed[t.id] ? "Emailed" : "Email"}
                        </button>
                      )}
                    </>
                  ) : (
                    <span className="text-xs text-muted-foreground">Turn the group link on to send invites.</span>
                  )}
                  {payReady && !t.pay_locked && onVenmoFor && (
                    <button
                      className="inline-flex h-9 items-center gap-1.5 rounded-full px-1.5 text-[13px] font-medium text-foreground underline decoration-foreground/30 underline-offset-4 hover:bg-foreground/5"
                      onClick={() => onVenmoFor(t)}
                    >
                      <Wallet className="size-3" /> {payForLabel(t, zelleReady)}
                    </button>
                  )}
                  {/* Placeholders ("8th man", 12/13): fill the spot with whoever is taking it. */}
                  {onEditPerson && (
                    <button
                      className="inline-flex h-9 items-center gap-1.5 rounded-full px-1.5 text-[13px] font-medium text-foreground underline decoration-foreground/30 underline-offset-4 hover:bg-foreground/5"
                      onClick={() => setEditing(t)}
                    >
                      <Pencil className="size-3" /> Fill this spot
                    </button>
                  )}
                  <button
                    className="inline-flex h-9 items-center gap-1.5 rounded-full px-1.5 text-[13px] font-medium text-destructive hover:bg-destructive/10"
                    onClick={async () => {
                      const yes = await confirmFirst({
                        title: `Take ${t.name} off the trip?`,
                        body: "Their votes, free days and own costs go too, and this can't be undone. If they're on a shared cost, change that first.",
                        action: "Take off the trip",
                        danger: true,
                      });
                      if (yes) run(() => onRemove(t));
                    }}
                  >
                    <Trash2 className="size-3" /> Remove
                  </button>
                </div>
              )}
              {canEdit && emailNote[t.id] && (
                <p role="alert" className="mt-1.5 pl-11 text-xs font-medium text-red-900">
                  {emailNote[t.id]}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      {error && (
        <p role="alert" className="mt-2 rounded-xl bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      )}
      <Dialog open={Boolean(editing)} onClose={() => setEditing(null)} title={editing ? `Who's taking ${editing.name}'s spot?` : "Fill this spot"}>
        {editing && onEditPerson && (
          <FillSpotForm
            key={editing.id}
            trip={trip}
            person={editing}
            inviteLink={link?.enabled ? inviteUrl(link.token, editing.id) : null}
            // Only someone who joined after the placeholder was added can have been meant by it.
            laterJoiners={onReplace ? travelers.filter((o) => o.user_id && o.id !== editing.id && o.created_at > editing.created_at) : []}
            onClose={() => setEditing(null)}
            onSave={async (p, sendEmail) => {
              await onEditPerson(editing, p);
              if (!sendEmail) return null;
              const r = await sendInviteEmail(trip.id, editing.id);
              if (r.ok) {
                track("invite emailed");
                return `Invite emailed to ${p.email.trim()}.`;
              }
              return r.code === "not_set_up" ? "Send the invite yourself below." : r.error;
            }}
            onReplace={async (w) => {
              await onReplace!(editing, w);
              setEditing(null);
            }}
          />
        )}
      </Dialog>
    </section>
  );
}

/**
 * Fill a placeholder's spot (Mike's 12/13 review): a placeholder is naturally filled by someone
 * new, so this leads with their name, email or phone and their invite. They keep the spot's place
 * on plans and costs, and join as it. Only if someone joined on their own after the placeholder was
 * added does it offer to hand the spot to them instead.
 */
function FillSpotForm({
  trip,
  person,
  inviteLink,
  laterJoiners,
  onClose,
  onSave,
  onReplace,
}: {
  trip: Trip;
  person: Traveler;
  inviteLink: string | null;
  laterJoiners: Traveler[];
  onClose: () => void;
  /** Saves; with sendEmail, emails their invite too and says how that went. */
  onSave: (p: { name: string; email: string; phone: string }, sendEmail: boolean) => Promise<string | null>;
  onReplace: (withPerson: Traveler) => Promise<void>;
}) {
  const [p, setP] = useState({ name: person.name, email: person.email ?? "", phone: person.phone ?? "" });
  const [sendEmail, setSendEmail] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ name: string; note: string | null } | null>(null);
  const [merging, setMerging] = useState<Traveler | null>(null);
  const [copied, copy] = useCopy();
  const btn = "inline-flex h-10 items-center gap-1.5 rounded-full border border-white/30 bg-white/10 px-3.5 text-sm hover:bg-white/20";

  if (saved) {
    return (
      <div>
        <p className="mb-3 rounded-xl bg-green-500/15 px-3 py-2 text-sm text-green-200" data-testid="spot-filled">
          The spot is {saved.name}'s now.{saved.note ? ` ${saved.note}` : ""}
        </p>
        {inviteLink ? (
          <>
            <p className="mb-2 text-sm text-white/80">Send them their invite. They join as {saved.name}, already on the plans and costs.</p>
            <div className="mb-4 flex flex-wrap gap-2">
              <button type="button" className={btn} onClick={() => copy("fill", inviteLink)}>
                {copied === "fill" ? <Check className="size-4" /> : <Copy className="size-4" />} {copied === "fill" ? "Copied" : "Copy invite"}
              </button>
              <a
                className={`ph-no-capture ${btn}`}
                href={`sms:${p.phone.trim()}?&body=${encodeURIComponent(inviteText(trip, inviteLink, saved.name))}`}
              >
                <MessageSquare className="size-4" /> Text
              </a>
            </div>
          </>
        ) : (
          <p className="mb-4 text-sm text-white/70">Turn the group link on to send their invite.</p>
        )}
        <div className="flex justify-end">
          <Button type="button" onClick={onClose}>
            Done
          </Button>
        </div>
      </div>
    );
  }

  const canEmail = Boolean(inviteLink) && Boolean(p.email.trim());
  return (
    <div>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            const note = await onSave(p, canEmail && sendEmail);
            setSaved({ name: p.name.trim(), note });
          } catch (err) {
            setError((err as Error).message);
          }
          setBusy(false);
        }}
      >
        <p className="mb-4 text-sm text-white/70">
          Put in the person taking this spot. They keep its place on plans and costs, and join as them from their invite.
        </p>
        <DarkField label="Name">
          <input className="field-dark" value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} autoFocus />
        </DarkField>
        <div className="grid gap-x-2 sm:grid-cols-2">
          <div>
            <DarkField label="Email (optional)">
              <input className="field-dark" type="email" inputMode="email" value={p.email} onChange={(e) => setP({ ...p, email: e.target.value })} />
            </DarkField>
            {p.email.trim() && (
              <label className="-mt-2 mb-3 flex items-center gap-2 text-xs text-white/80">
                <input type="checkbox" checked={canEmail && sendEmail} disabled={!inviteLink} onChange={(e) => setSendEmail(e.target.checked)} />
                {inviteLink ? "Email them their invite" : "Turn the group link on to email invites"}
              </label>
            )}
          </div>
          <DarkField label="Phone (optional)">
            <input className="field-dark" type="tel" inputMode="tel" value={p.phone} onChange={(e) => setP({ ...p, phone: e.target.value })} />
          </DarkField>
        </div>
        {error && (
          <p role="alert" className="mb-3 rounded-xl bg-red-500/15 px-3 py-2 text-sm text-red-200">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="light" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy}>
            <Check /> {busy ? "Saving..." : "Save"}
          </Button>
        </div>
      </form>

      {laterJoiners.length > 0 && (
        <div className="mt-5 border-t border-white/15 pt-4" data-testid="later-joiners">
          <p className="mb-2 text-sm font-semibold">Already joined under their own name?</p>
          {merging ? (
            <div className="rounded-xl bg-white/10 p-3">
              <p className="mb-3 text-sm text-white/85">
                {person.name}'s share of costs, payments, plans and votes moves to {merging.name}, and {person.name} comes off the trip.
              </p>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="light" size="sm" onClick={() => setMerging(null)}>
                  Back
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    setError(null);
                    try {
                      await onReplace(merging);
                    } catch (err) {
                      setError((err as Error).message);
                      setMerging(null);
                    }
                    setBusy(false);
                  }}
                >
                  <UserCheck /> {busy ? "Moving..." : `Give the spot to ${merging.name.split(/\s+/)[0]}`}
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {laterJoiners.map((o) => (
                <button key={o.id} type="button" className={btn} onClick={() => setMerging(o)}>
                  <UserCheck className="size-4" /> {o.name}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** The group link, as a section of the People panel: the link and Copy and Text up front, the
 *  role it gives and turning it off or renewing it under Link settings. */
function GroupLinkSection({
  trip,
  link,
  onChange,
  onReset,
}: {
  trip: Trip;
  link: GroupLink;
  onChange: (patch: Partial<Pick<GroupLink, "default_role" | "enabled">>) => Promise<void>;
  onReset: () => Promise<void>;
}) {
  const [copied, copy] = useCopy();
  const [error, setError] = useState<string | null>(null);
  const [settings, setSettings] = useState(false);
  const url = inviteUrl(link.token);

  const run = async (fn: () => Promise<void>) => {
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <section className="mb-3 rounded-2xl bg-tile p-3" aria-labelledby="link-title">
      <div className="flex items-center justify-between gap-2">
        <h3 id="link-title" className="flex items-center gap-1.5 text-sm font-semibold">
          <Link2 className="size-4 text-primary" /> Group link
        </h3>
        <button
          type="button"
          aria-expanded={settings}
          onClick={() => setSettings((v) => !v)}
          className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-xs font-medium text-foreground hover:bg-foreground/5"
        >
          <Settings2 className="size-3.5" /> Link settings
        </button>
      </div>
      <p className="mb-2 text-xs text-muted-foreground">
        Drop it in the group chat. People pick their name and they're on the trip.
      </p>

      {link.enabled ? (
        <>
          <div className="mb-2 flex items-center gap-2">
            {/* ph-no-capture: the link's token stays out of PostHog's replays and clicks (analytics.ts). */}
            <code className="ph-no-capture min-w-0 flex-1 truncate rounded-xl border border-foreground/15 bg-white px-3 py-2 text-xs">{url}</code>
            <Button
              size="sm"
              onClick={() => {
                copy("group", url);
                track("group link copied", { kind: "group" });
              }}
            >
              {copied === "group" ? <Check /> : <Copy />} {copied === "group" ? "Copied" : "Copy"}
            </Button>
          </div>
          <a
            href={`sms:?&body=${encodeURIComponent(inviteText(trip, url))}`}
            className="ph-no-capture inline-flex h-9 items-center gap-1.5 rounded-full border border-foreground/20 bg-white px-3 text-[13px] font-medium hover:bg-foreground/5"
            onClick={() => track("group link texted", { kind: "group" })}
          >
            <MessageSquare className="size-3" /> Text it to the group
          </a>
        </>
      ) : (
        <p className="rounded-xl bg-white px-3 py-2 text-sm">The link is off. Nobody new can join with it.</p>
      )}

      {settings && (
        <div className="mt-3 border-t border-foreground/10 pt-3">
      <p className="label-luxury mb-1.5 text-muted-foreground">People who join with it are</p>
      <Segmented
        dark={false}
        label="Role for people who join with the link"
        value={link.default_role}
        onChange={(role) => run(() => onChange({ default_role: role }))}
        options={ROLE_OPTIONS}
      />
      <p className="mt-1.5 text-xs text-muted-foreground">{ROLE_HELP[link.default_role]}</p>

      <div className="mt-3 flex flex-wrap gap-2 border-t border-foreground/10 pt-3">
        <Button variant="quiet" size="sm" onClick={() => run(() => onChange({ enabled: !link.enabled }))}>
          {link.enabled ? "Turn link off" : "Turn link on"}
        </Button>
        <Button
          variant="quiet"
          size="sm"
          onClick={async () => {
            const yes = await confirmFirst({
              title: "Make a new link?",
              body: "The old one stops working, so anyone who hasn't joined yet needs the new one. People already on the trip stay on it.",
              action: "Make a new link",
              danger: true,
            });
            if (yes) run(onReset);
          }}
        >
          <RefreshCw /> New link
        </Button>
      </div>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-2 rounded-xl bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}

/** Add someone directly by name, with email or phone, picking their role from an "Add as" menu. */
export function AddPersonDialog({
  open,
  defaultRole,
  canInvite,
  zelleReady = false,
  onClose,
  onAdd,
}: {
  open: boolean;
  defaultRole: Role;
  /** The database has Zelle: ask for it next to Venmo (C20). */
  zelleReady?: boolean;
  /** The group link is on, so an invite email has a link to carry. */
  canInvite: boolean;
  onClose: () => void;
  /** Adds them; with `invite`, emails them their invite too and says how that went. */
  onAdd: (p: PersonDraft, invite: boolean) => Promise<string | null>;
}) {
  return (
    <Dialog open={open} onClose={onClose} title="Add a person">
      {open && <AddPersonForm defaultRole={defaultRole} canInvite={canInvite} zelleReady={zelleReady} onClose={onClose} onAdd={onAdd} />}
    </Dialog>
  );
}

function AddPersonForm({
  defaultRole,
  canInvite,
  zelleReady,
  onClose,
  onAdd,
}: {
  defaultRole: Role;
  canInvite: boolean;
  zelleReady: boolean;
  onClose: () => void;
  onAdd: (p: PersonDraft, invite: boolean) => Promise<string | null>;
}) {
  const [p, setP] = useState<PersonDraft>({ name: "", email: "", phone: "", venmo: "", zelle: "", role: defaultRole });
  // Adding someone's email sends their invite unless you untick this (Mike's 11/19 review: Julia
  // was added with her email and got nothing, since invites only went from the People list).
  const [invite, setInvite] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<string[]>([]);
  const [emailNote, setEmailNote] = useState<string | null>(null);

  const submit = async () => {
    if (!p.name.trim()) {
      setError("Add their name.");
      return;
    }
    if (p.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email.trim())) {
      setError("That email doesn't look right.");
      return;
    }
    if (!venmoLooksRight(p.venmo ?? "")) {
      setError("A Venmo username is 5 to 30 letters, numbers, - or _.");
      return;
    }
    if (zelleReady && !zelleLooksRight(p.zelle ?? "")) {
      setError(ZELLE_FORMAT);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const sending = invite && canInvite && Boolean(p.email.trim());
      setEmailNote(await onAdd(p, sending));
      setAdded((a) => [...a, p.name.trim()]);
      setP({ name: "", email: "", phone: "", venmo: "", zelle: "", role: p.role });
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <p className="mb-4 text-sm text-white/70">
        They're on the trip right away, so you can put them on plans and costs before they ever open TripTab. Add their
        email and TripTab sends their invite, or send it later from the People list. Don't know who yet? Add a
        placeholder like "8th person" and swap in the real person later.
      </p>
      {added.length > 0 && (
        <p className="mb-3 rounded-xl bg-green-500/15 px-3 py-2 text-sm text-green-200" data-testid="added-note">
          Added {added.join(", ")}.{emailNote ? ` ${emailNote}` : ""} Add another, or close.
        </p>
      )}
      <DarkField label="Name">
        <input className="field-dark" value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} autoFocus />
      </DarkField>
      <div className="grid gap-x-2 sm:grid-cols-2">
        <div>
          <DarkField label="Email (optional)">
            <input
              className="field-dark"
              type="email"
              inputMode="email"
              value={p.email}
              onChange={(e) => setP({ ...p, email: e.target.value })}
            />
          </DarkField>
          {p.email.trim() && (
            <label className="-mt-2 mb-3 flex items-center gap-2 text-xs text-white/80">
              <input
                type="checkbox"
                checked={invite && canInvite}
                disabled={!canInvite}
                onChange={(e) => setInvite(e.target.checked)}
              />
              {canInvite ? "Email them an invite now" : "Turn the group link on to email invites"}
            </label>
          )}
        </div>
        <DarkField label="Phone (optional)">
          <input
            className="field-dark"
            type="tel"
            inputMode="tel"
            value={p.phone}
            onChange={(e) => setP({ ...p, phone: e.target.value })}
          />
        </DarkField>
      </div>
      <div className={zelleReady ? "grid gap-x-3 sm:grid-cols-2" : undefined}>
        <DarkField label="Venmo (optional)" hint={zelleReady ? undefined : "So the group can pay them from Settle up."}>
          <input
            className="field-dark"
            value={p.venmo ?? ""}
            onChange={(e) => setP({ ...p, venmo: e.target.value })}
            placeholder="@username"
            autoCapitalize="none"
            autoCorrect="off"
          />
        </DarkField>
        {zelleReady && (
          <DarkField label="Zelle (optional)">
            <input
              className="field-dark"
              value={p.zelle ?? ""}
              onChange={(e) => setP({ ...p, zelle: e.target.value })}
              placeholder="Phone or email"
              autoCapitalize="none"
              autoCorrect="off"
            />
          </DarkField>
        )}
      </div>
      {zelleReady && <p className="-mt-1 mb-3 text-xs text-white/70">So the group can pay them from Settle up.</p>}
      <DarkField group label="Add as" hint={ROLE_HELP[p.role]}>
        <Segmented label="Add as" value={p.role} onChange={(role) => setP({ ...p, role })} options={ROLE_OPTIONS} />
      </DarkField>
      {error && (
        <p role="alert" className="mb-3 rounded-xl bg-red-500/15 px-3 py-2 text-sm text-red-200">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2 pt-1">
        <Button type="button" variant="light" onClick={onClose}>
          {added.length ? "Done" : "Cancel"}
        </Button>
        <Button type="submit" disabled={busy}>
          <UserPlus /> {busy ? "Adding..." : "Add to trip"}
        </Button>
      </div>
    </form>
  );
}

/** The Owner's button on someone's row: Add Venmo, or with Zelle, Add Venmo or Zelle (C20). */
function payForLabel(t: Traveler, zelleReady: boolean): string {
  if (!zelleReady) return t.venmo ? "Change Venmo" : "Add Venmo";
  return t.venmo || t.zelle ? "Change Venmo or Zelle" : "Add Venmo or Zelle";
}
