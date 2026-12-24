import { useState, type FormEvent, type ReactNode } from "react";
import { Backpack, Car, Check, CloudSun, HandCoins, Info, Languages, Lightbulb, Megaphone, Plus, Sparkles, Trash2, Users, X } from "lucide-react";
import { Button, Dialog } from "../ui";
import type { Traveler } from "../../lib/model";
import {
  CATEGORY_LABEL, CATEGORY_ORDER, kindOf, normText, type Category, type GuideResult, type NewLine, type PackingBundle, type PackingIdea, type PackingItem,
} from "../../lib/packing";

/**
 * Local tips and packing (the vision's "Help along the way"; built 12/6), in the To do section.
 * Tips: an Owner taps Get tips and packing ideas once; the tips for each place are saved on the
 * trip for everyone. Packing is each person's own list (Mike's call, 12/6 evening): only you see and
 * tick yours. Group things (a speaker) are apart, and anyone ticks "I'm bringing it". A line of your
 * own can be suggested to everyone; each person adds it to their list or says no thanks. The AI's
 * packing ideas go out as suggestions too, once an Owner keeps them.
 */
export function PackingCards({
  bundle,
  travelers,
  meId,
  canEdit,
  sample = false,
  onSuggest,
  onAdd,
  onRemove,
  onPacked,
}: {
  bundle: PackingBundle;
  travelers: Traveler[];
  /** Whose list this is: you, or on the sample trip, the made-up person shown. */
  meId: string | null;
  canEdit: boolean;
  sample?: boolean;
  onSuggest: () => Promise<GuideResult>;
  onAdd: (lines: NewLine[]) => Promise<void>;
  onRemove: (item: PackingItem) => Promise<void>;
  onPacked: (item: PackingItem, packed: boolean) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [review, setReview] = useState<PackingIdea[] | null>(null);
  const [keep, setKeep] = useState<Set<number>>(new Set());
  const [text, setText] = useState("");
  const [category, setCategory] = useState<Category>("other");
  const [forGroup, setForGroup] = useState(false);
  const [tellAll, setTellAll] = useState(false);
  const [showAll, setShowAll] = useState(false);
  // A tick shows at once, before the save and reload come back.
  const [tick, setTick] = useState<Record<string, boolean>>({});

  const run = async (fn: () => Promise<void>) => {
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const suggest = async () => {
    setBusy(true);
    await run(async () => {
      const g = await onSuggest();
      if (g.packing.length) {
        setReview(g.packing);
        setKeep(new Set(g.packing.map((_, i) => i)));
      }
    });
    setBusy(false);
  };

  const readOnly = sample || !meId;
  const name = (id: string | null) => (id === meId && !sample ? "you" : (travelers.find((t) => t.id === id)?.name ?? "?"));
  const marksOf = (id: string) => bundle.marks.filter((m) => m.item_id === id).map((m) => m.traveler_id);
  const ticked = (id: string) => tick[id] ?? (Boolean(meId) && marksOf(id).includes(meId!));

  const mine = bundle.items.filter((i) => kindOf(i) === "personal" && i.traveler_id === meId);
  const group = bundle.items.filter((i) => kindOf(i) === "group");
  const myTexts = new Set(mine.map((i) => normText(i.text)));
  const suggestions = bundle.items.filter((i) => kindOf(i) === "suggestion");
  // Suggestions you haven't answered: not yours, not already on your list, and no "no thanks" from you.
  const open = suggestions.filter((i) => i.suggested_by !== meId && !myTexts.has(normText(i.text)) && !ticked(i.id));
  const suggestedByMe = new Set(suggestions.filter((i) => i.suggested_by === meId).map((i) => normText(i.text)));
  const packedCount = mine.filter((i) => ticked(i.id)).length;
  const tips = bundle.tips?.tips ?? [];
  const who = sample ? name(meId) : "you";

  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    await run(async () => {
      const lines: NewLine[] = forGroup ? [{ text, category, kind: "group" }] : [{ text, category, kind: "personal" }];
      if (!forGroup && tellAll && !suggestedByMe.has(normText(text))) lines.push({ text, category, kind: "suggestion" });
      await onAdd(lines);
      setText("");
      setForGroup(false);
      setTellAll(false);
    });
    setBusy(false);
  };

  const toggle = async (i: PackingItem) => {
    const now = ticked(i.id);
    setTick((t) => ({ ...t, [i.id]: !now }));
    await run(() => onPacked(i, !now));
    setTick((t) => {
      const next = { ...t };
      delete next[i.id];
      return next;
    });
  };

  const aiButton = (label: string) =>
    canEdit && !sample ? (
      <Button type="button" variant="glass" size="sm" onClick={suggest} disabled={busy} data-testid="guide-ai">
        <Sparkles /> {busy ? "Working on it..." : label}
      </Button>
    ) : null;

  const removeButton = (i: PackingItem) => (
    <button
      type="button"
      onClick={() => run(() => onRemove(i))}
      className="grid size-9 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
      aria-label={`Remove ${i.text}`}
    >
      <Trash2 className="size-4" />
    </button>
  );

  return (
    <div className="space-y-4">
      <section className="glass-card-solid rounded-2xl p-4" aria-labelledby="tips-title" data-testid="tips-card">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="tips-title" className="flex items-center gap-2 font-display text-lg font-bold">
            <Lightbulb className="size-4 text-primary" /> Local tips
          </h2>
          {tips.length > 0 && aiButton("Refresh with AI")}
        </div>
        {tips.length === 0 ? (
          <div className="mt-1 space-y-2">
            <p className="text-sm text-muted-foreground">
              Getting around, tipping, hello and thank you, and the usual weather for each place you stay.
              {canEdit && !sample ? " One tap makes them, with packing ideas to go with them." : " An owner can add them."}
            </p>
            {aiButton("Get tips and packing ideas")}
          </div>
        ) : (
          <div className="mt-2 space-y-3">
            {tips.map((p) => (
              <article key={p.place} className="rounded-2xl bg-white/40 p-3" data-testid="tips-place">
                <h3 className="font-display text-base font-bold">{p.place}</h3>
                <dl className="mt-1 space-y-1.5 text-sm">
                  <Tip icon={<Car />} label="Getting around">{p.getting_around}</Tip>
                  <Tip icon={<HandCoins />} label="Tipping">{p.tipping}</Tip>
                  {p.phrases && (
                    <Tip icon={<Languages />} label={`Say it in ${p.phrases.language}`}>
                      <span className="block">Hello: {p.phrases.hello}</span>
                      <span className="block">Goodbye: {p.phrases.goodbye}</span>
                      <span className="block">Thank you: {p.phrases.thank_you}</span>
                    </Tip>
                  )}
                  <Tip icon={<CloudSun />} label="Weather">{p.weather}</Tip>
                  {p.good_to_know && <Tip icon={<Info />} label="Good to know">{p.good_to_know}</Tip>}
                </dl>
              </article>
            ))}
            <p className="text-xs text-muted-foreground">Written by AI from general knowledge. Check anything that matters before you rely on it.</p>
          </div>
        )}
      </section>

      <section className="glass-card-solid rounded-2xl p-4" aria-labelledby="packing-title" data-testid="packing-card">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="packing-title" className="flex items-center gap-2 font-display text-lg font-bold">
            <Backpack className="size-4 text-primary" /> {sample && meId ? `${who}'s packing list` : "Your packing list"}
          </h2>
          {tips.length > 0 && aiButton("Packing ideas with AI")}
        </div>
        <p className="mb-2 text-xs text-muted-foreground">
          {!meId
            ? "Each person on the trip has their own list."
            : `${mine.length ? `${sample ? `${who} has` : "You've"} packed ${packedCount} of ${mine.length}. ` : ""}Only ${who} can see this list.`}
        </p>

        {open.length > 0 && (
          <div className="mb-3 rounded-2xl bg-white/40 p-3" data-testid="packing-suggested">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">Suggested for everyone ({open.length})</h3>
              {!readOnly && open.length > 1 && (
                <Button
                  type="button"
                  size="sm"
                  variant="glass"
                  disabled={busy}
                  onClick={() => run(() => onAdd(open.map((i) => ({ text: i.text, category: i.category, kind: "personal" as const }))))}
                >
                  <Check /> Add all {open.length}
                </Button>
              )}
            </div>
            <ul className="divide-y divide-foreground/10">
              {(showAll ? open : open.slice(0, 5)).map((i) => (
                <li key={i.id} className="py-2">
                  <p className="text-sm font-medium">{i.text}</p>
                  <p className="text-xs text-muted-foreground">
                    {CATEGORY_LABEL[i.category]}, suggested by {i.suggested_by ? name(i.suggested_by) : "TripTab AI"}
                  </p>
                  {!readOnly && (
                    <div className="mt-1 flex items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="glass"
                        className="!h-11"
                        disabled={busy}
                        onClick={() => run(() => onAdd([{ text: i.text, category: i.category, kind: "personal" }]))}
                        aria-label={`Add ${i.text} to my list`}
                      >
                        <Check /> Add
                      </Button>
                      <Button type="button" size="sm" variant="ghost" className="!h-11" disabled={busy} onClick={() => toggle(i)} aria-label={`No thanks: ${i.text}`}>
                        <X /> No thanks
                      </Button>
                      <span className="flex-1" />
                      {canEdit && !sample && removeButton(i)}
                    </div>
                  )}
                </li>
              ))}
            </ul>
            {open.length > 5 && (
              <button type="button" className="min-h-11 text-sm font-semibold text-foreground underline" onClick={() => setShowAll((v) => !v)}>
                {showAll ? "Show fewer" : `Show ${open.length - 5} more`}
              </button>
            )}
          </div>
        )}

        {!readOnly && (
          <form onSubmit={add} className="mb-2 space-y-2 rounded-2xl bg-white/30 p-2.5">
            <div className="flex gap-2">
              <input
                className="field min-w-0 flex-1"
                value={text}
                maxLength={80}
                onChange={(e) => setText(e.target.value)}
                placeholder={forGroup ? "A group thing, like a speaker" : "Add to your list, like a rain jacket"}
                aria-label="New packing item"
              />
              <Button type="submit" className="!h-11 shrink-0" disabled={busy || !text.trim()}>
                <Plus /> Add
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              <select className="field !w-auto min-w-32" value={category} onChange={(e) => setCategory(e.target.value as Category)} aria-label="Kind of thing">
                {CATEGORY_ORDER.map((c) => (
                  <option key={c} value={c}>
                    {CATEGORY_LABEL[c]}
                  </option>
                ))}
              </select>
              {!forGroup && (
                <label className="flex min-h-11 items-center gap-2 font-semibold text-foreground">
                  <input type="checkbox" className="size-5 accent-[#8c7054]" checked={tellAll} onChange={(e) => setTellAll(e.target.checked)} />
                  Suggest to everyone
                </label>
              )}
              {canEdit && (
                <label className="flex min-h-11 items-center gap-2 font-semibold text-foreground">
                  <input type="checkbox" className="size-5 accent-[#8c7054]" checked={forGroup} onChange={(e) => setForGroup(e.target.checked)} />
                  One for the group
                </label>
              )}
            </div>
          </form>
        )}

        {CATEGORY_ORDER.map((c) => {
          const lines = mine.filter((i) => i.category === c);
          if (!lines.length) return null;
          return (
            <div key={c} className="mt-2" data-testid={`packing-${c}`}>
              <h3 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">{CATEGORY_LABEL[c]}</h3>
              <ul className="divide-y divide-foreground/10">
                {lines.map((i) => {
                  const done = ticked(i.id);
                  const told = suggestedByMe.has(normText(i.text));
                  return (
                    <li key={i.id} className="flex items-start gap-2.5 py-2">
                      <input
                        type="checkbox"
                        className="mt-0.5 size-5 shrink-0 accent-[#8c7054]"
                        checked={done}
                        disabled={readOnly}
                        onChange={() => toggle(i)}
                        aria-label={`${done ? "Not packed" : "Packed"}: ${i.text}`}
                      />
                      <div className="min-w-0 flex-1">
                        <p className={`text-sm ${done ? "text-muted-foreground line-through" : "font-medium"}`}>{i.text}</p>
                        {told && <p className="text-xs text-muted-foreground">Suggested to everyone</p>}
                      </div>
                      {!readOnly && !told && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => run(() => onAdd([{ text: i.text, category: i.category, kind: "suggestion" }]))}
                          className="grid size-9 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-white/50 hover:text-foreground"
                          aria-label={`Suggest ${i.text} to everyone`}
                          title="Suggest to everyone"
                        >
                          <Megaphone className="size-4" />
                        </button>
                      )}
                      {!readOnly && removeButton(i)}
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}

        {group.length > 0 && (
          <div className="mt-3 border-t border-foreground/10 pt-2" data-testid="packing-group">
            <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-muted-foreground">
              <Users className="size-3.5" /> For the group
            </h3>
            <ul className="divide-y divide-foreground/10">
              {group.map((i) => {
                const bringing = ticked(i.id);
                const stored = marksOf(i.id).filter((t) => t !== meId);
                const people = bringing && meId ? [meId, ...stored] : stored;
                return (
                  <li key={i.id} className="flex items-start gap-2.5 py-2">
                    <input
                      type="checkbox"
                      className="mt-0.5 size-5 shrink-0 accent-[#8c7054]"
                      checked={bringing}
                      disabled={readOnly}
                      onChange={() => toggle(i)}
                      aria-label={`${bringing ? "I'm not bringing" : "I'm bringing"}: ${i.text}`}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">{i.text}</p>
                      <p className="text-xs text-muted-foreground">{people.length ? `Bringing it: ${people.map(name).join(", ")}` : "Nobody's bringing it yet."}</p>
                    </div>
                    {canEdit && !sample && removeButton(i)}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        {error && (
          <p role="alert" className="mt-2 rounded-xl bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </p>
        )}
      </section>

      <Dialog
        open={review !== null}
        onClose={() => setReview(null)}
        title="Packing ideas"
        footer={
          <>
            <Button variant="light" onClick={() => setReview(null)}>
              Cancel
            </Button>
            <Button
              data-testid="packing-keep"
              disabled={busy || keep.size === 0}
              onClick={async () => {
                const kept = (review ?? []).filter((_, n) => keep.has(n));
                setBusy(true);
                await run(async () => {
                  // Group things go on the group list; the rest go to everyone as suggestions, and on your own list.
                  const lines: NewLine[] = kept.flatMap((i): NewLine[] =>
                    i.shared
                      ? [{ text: i.text, category: i.category, kind: "group", ai: true }]
                      : [
                          { text: i.text, category: i.category, kind: "suggestion", ai: true },
                          ...(myTexts.has(normText(i.text)) ? [] : [{ text: i.text, category: i.category, kind: "personal" as const, ai: true }]),
                        ],
                  );
                  await onAdd(lines);
                  setReview(null);
                });
                setBusy(false);
              }}
            >
              Add {keep.size}
            </Button>
          </>
        }
      >
        <p className="mb-2 text-sm text-white/80">
          What you keep goes on your list and is suggested to everyone on the trip; group things go under For the group. Untick anything you
          don't want.
        </p>
        <ul className="divide-y divide-white/10">
          {(review ?? []).map((i, n) => (
            <li key={n}>
              <label className="flex items-start gap-3 py-2 text-white">
                <input
                  type="checkbox"
                  className="mt-0.5 size-5 shrink-0 accent-[#c9a77c]"
                  checked={keep.has(n)}
                  onChange={() =>
                    setKeep((k) => {
                      const next = new Set(k);
                      if (next.has(n)) next.delete(n);
                      else next.add(n);
                      return next;
                    })
                  }
                />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold">
                    {i.text}
                    {i.shared && <span className="ml-2 rounded-full bg-white/15 px-2 py-0.5 text-2xs font-semibold">One for the group</span>}
                  </span>
                  <span className="block text-xs text-white/70">
                    {CATEGORY_LABEL[i.category]}
                    {i.why ? `: ${i.why}` : ""}
                  </span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      </Dialog>
    </div>
  );
}

function Tip({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    // Only dt and dd sit in a dl's row, or a screen reader drops the list: the icon rides in the dt.
    <div className="relative pl-6">
      <dt className="text-xs font-bold text-foreground">
        <span className="absolute left-0 top-0.5 text-primary [&_svg]:size-4" aria-hidden>
          {icon}
        </span>
        {label}
      </dt>
      <dd className="text-foreground">{children}</dd>
    </div>
  );
}
