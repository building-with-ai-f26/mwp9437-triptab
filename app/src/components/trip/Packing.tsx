import { useState, type FormEvent, type ReactNode } from "react";
import { Backpack, Car, CloudSun, HandCoins, Info, Languages, Lightbulb, Plus, Sparkles, Trash2, Users } from "lucide-react";
import { Button, Dialog } from "../ui";
import type { Traveler } from "../../lib/model";
import {
  CATEGORY_LABEL, CATEGORY_ORDER, type Category, type GuideResult, type PackingBundle, type PackingIdea, type PackingItem,
} from "../../lib/packing";

/**
 * Local tips and the packing list (the vision's "Help along the way"; built 12/6), in the To do
 * section. Owners tap Suggest with AI once: the tips for each place are saved on the trip, and the
 * packing ideas open for review, so nothing lands on the list until an Owner keeps it. Owners also
 * add and remove lines by hand. Everyone ticks their own: packed, or on a group line, bringing it.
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
  meId: string | null;
  canEdit: boolean;
  sample?: boolean;
  onSuggest: () => Promise<GuideResult>;
  onAdd: (lines: { text: string; category: Category; shared: boolean; ai?: boolean }[]) => Promise<void>;
  onRemove: (item: PackingItem) => Promise<void>;
  onPacked: (item: PackingItem, packed: boolean) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [review, setReview] = useState<PackingIdea[] | null>(null);
  const [keep, setKeep] = useState<Set<number>>(new Set());
  const [text, setText] = useState("");
  const [category, setCategory] = useState<Category>("other");
  const [shared, setShared] = useState(false);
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

  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    await run(async () => {
      await onAdd([{ text, category, shared }]);
      setText("");
      setShared(false);
    });
    setBusy(false);
  };

  const name = (id: string) => (id === meId ? "you" : (travelers.find((t) => t.id === id)?.name ?? "?"));
  const marksOf = (id: string) => bundle.marks.filter((m) => m.item_id === id).map((m) => m.traveler_id);
  const mine = (id: string) => tick[id] ?? (Boolean(meId) && marksOf(id).includes(meId!));
  const myLines = bundle.items.filter((i) => !i.shared);
  const myPacked = myLines.filter((i) => mine(i.id)).length;
  const tips = bundle.tips?.tips ?? [];

  const aiButton = (label: string) =>
    canEdit && !sample ? (
      <Button type="button" variant="glass" size="sm" onClick={suggest} disabled={busy} data-testid="guide-ai">
        <Sparkles /> {busy ? "Working on it..." : label}
      </Button>
    ) : null;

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
              {canEdit && !sample ? " One tap makes them, with a packing list to go with them." : " An owner can add them."}
            </p>
            {aiButton("Get tips and a packing list")}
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
            <Backpack className="size-4 text-primary" /> Packing list
          </h2>
          {bundle.items.length > 0 && aiButton("Suggest more with AI")}
        </div>
        <p className="mb-2 text-xs text-muted-foreground">
          {bundle.items.length === 0
            ? "Nothing on the list yet."
            : meId
              ? `You've packed ${myPacked} of ${myLines.length}. Tick what you've packed; on a group thing, tick if you're bringing it.`
              : `${bundle.items.length} things. Each person ticks what they've packed; group things show who's bringing them.`}
        </p>
        {bundle.items.length === 0 && tips.length > 0 && aiButton("Suggest a packing list with AI")}

        {canEdit && !sample && (
          <form onSubmit={add} className="mb-2 mt-2 space-y-2 rounded-2xl bg-white/30 p-2.5">
            <div className="flex gap-2">
              <input
                className="field min-w-0 flex-1"
                value={text}
                maxLength={80}
                onChange={(e) => setText(e.target.value)}
                placeholder="Add to the list, like ski gloves"
                aria-label="New packing item"
              />
              <Button type="submit" className="!h-11 shrink-0" disabled={busy || !text.trim()}>
                <Plus /> Add
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select className="field !w-auto min-w-32" value={category} onChange={(e) => setCategory(e.target.value as Category)} aria-label="Kind of thing">
                {CATEGORY_ORDER.map((c) => (
                  <option key={c} value={c}>
                    {CATEGORY_LABEL[c]}
                  </option>
                ))}
              </select>
              <label className="flex min-h-11 items-center gap-2 font-semibold text-foreground">
                <input type="checkbox" className="size-5 accent-[#8c7054]" checked={shared} onChange={(e) => setShared(e.target.checked)} />
                One for the group
              </label>
            </div>
          </form>
        )}

        {CATEGORY_ORDER.map((c) => {
          const lines = bundle.items.filter((i) => i.category === c);
          if (!lines.length) return null;
          return (
            <div key={c} className="mt-2" data-testid={`packing-${c}`}>
              <h3 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">{CATEGORY_LABEL[c]}</h3>
              <ul className="divide-y divide-foreground/10">
                {lines.map((i) => {
                  const ticked = mine(i.id);
                  const stored = marksOf(i.id).filter((t) => t !== meId);
                  const who = ticked && meId ? [meId, ...stored] : stored;
                  return (
                    <li key={i.id} className="flex items-start gap-2.5 py-2">
                      <input
                        type="checkbox"
                        className="mt-0.5 size-5 shrink-0 accent-[#8c7054]"
                        checked={ticked}
                        disabled={!meId || sample}
                        onChange={async () => {
                          setTick((t) => ({ ...t, [i.id]: !ticked }));
                          await run(() => onPacked(i, !ticked));
                          setTick((t) => {
                            const next = { ...t };
                            delete next[i.id];
                            return next;
                          });
                        }}
                        aria-label={`${i.shared ? (ticked ? "I'm not bringing" : "I'm bringing") : ticked ? "Not packed" : "Packed"}: ${i.text}`}
                      />
                      <div className="min-w-0 flex-1">
                        <p className={`text-sm ${ticked && !i.shared ? "text-muted-foreground line-through" : "font-medium"}`}>{i.text}</p>
                        {i.shared ? (
                          <p className="flex items-center gap-1 text-xs text-muted-foreground">
                            <Users className="size-3" />
                            {who.length ? `Bringing it: ${who.map(name).join(", ")}` : "One for the group. Nobody's bringing it yet."}
                          </p>
                        ) : (
                          who.length > 0 && <p className="text-xs text-muted-foreground">Packed: {who.map(name).join(", ")}</p>
                        )}
                      </div>
                      {canEdit && !sample && (
                        <button
                          type="button"
                          onClick={() => run(() => onRemove(i))}
                          className="grid size-9 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                          aria-label={`Remove ${i.text}`}
                        >
                          <Trash2 className="size-4" />
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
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
                const ideas = review ?? [];
                setBusy(true);
                await run(async () => {
                  await onAdd(ideas.filter((_, n) => keep.has(n)).map((i) => ({ text: i.text, category: i.category, shared: i.shared, ai: true })));
                  setReview(null);
                });
                setBusy(false);
              }}
            >
              Add {keep.size} to the list
            </Button>
          </>
        }
      >
        <p className="mb-2 text-sm text-white/80">Untick anything you don't need. Nothing is added until you tap Add.</p>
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
                    {i.shared && <span className="ml-2 rounded-full bg-white/15 px-2 py-0.5 text-[11px] font-semibold">One for the group</span>}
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
    <div className="flex gap-2">
      <span className="mt-0.5 shrink-0 text-primary [&_svg]:size-4" aria-hidden>
        {icon}
      </span>
      <div className="min-w-0">
        <dt className="text-xs font-bold text-foreground">{label}</dt>
        <dd className="text-foreground">{children}</dd>
      </div>
    </div>
  );
}
