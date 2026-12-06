// Packing list and local tips (the vision's "Help along the way"; built 12/6): reads and writes for
// the trip page, and the call to the trip-guide Edge Function. Tables: packing_items, packing_marks
// and trip_tips (supabase/migrations/20261206210000_packing_tips.sql).
import { supabase } from "./supabase";
import { friendly } from "./api";
import type { Category, PackingIdea, PlaceTips } from "../../../supabase/functions/trip-guide/rules.ts";

export type { Category, PackingIdea, PlaceTips };

export interface PackingItem {
  id: string;
  trip_id: string;
  text: string;
  category: Category;
  /** One for the group: somebody brings it. Otherwise each person packs their own. */
  shared: boolean;
  ai: boolean;
  created_at: string;
}

/** Your tick on a line: you packed it, or (on a group line) you're bringing it. */
export interface PackingMark {
  item_id: string;
  traveler_id: string;
}

export interface TripTips {
  tips: PlaceTips[];
  made_at: string;
}

export interface PackingBundle {
  items: PackingItem[];
  marks: PackingMark[];
  tips: TripTips | null;
}

export const CATEGORY_LABEL: Record<Category, string> = {
  clothes: "Clothes",
  gear: "Gear",
  documents: "Documents",
  toiletries: "Toiletries",
  other: "Other",
};
export const CATEGORY_ORDER: Category[] = ["documents", "clothes", "gear", "toiletries", "other"];

/** The trip's list, ticks and tips. Null when this database doesn't have them yet: the app hides the card. */
export async function loadPacking(tripId: string): Promise<PackingBundle | null> {
  const [items, marks, tips] = await Promise.all([
    supabase.from("packing_items").select("*").eq("trip_id", tripId).order("created_at"),
    supabase.from("packing_marks").select("item_id, traveler_id, packing_items!inner(trip_id)").eq("packing_items.trip_id", tripId),
    supabase.from("trip_tips").select("tips, made_at").eq("trip_id", tripId).maybeSingle(),
  ]);
  if (items.error || marks.error) return null;
  return {
    items: items.data as PackingItem[],
    marks: (marks.data as (PackingMark & { packing_items: unknown })[]).map(({ item_id, traveler_id }) => ({ item_id, traveler_id })),
    tips: tips.error || !tips.data ? null : (tips.data as TripTips),
  };
}

export async function addPackingItems(tripId: string, lines: { text: string; category: Category; shared: boolean; ai?: boolean }[]): Promise<void> {
  if (lines.length === 0) return;
  const { error } = await supabase
    .from("packing_items")
    .insert(lines.map((l) => ({ trip_id: tripId, text: l.text.trim().slice(0, 80), category: l.category, shared: l.shared, ai: l.ai ?? false })));
  if (error) throw new Error(error.message.includes("150 things") ? "A packing list holds 150 things at most. Remove some first." : friendly(error));
}

export async function removePackingItem(id: string): Promise<void> {
  const { data, error } = await supabase.from("packing_items").delete().eq("id", id).select("id");
  if (error) throw new Error(friendly(error));
  if (!data?.length) throw new Error("Only the trip's owners can do that.");
}

export async function setPacked(itemId: string, travelerId: string, packed: boolean): Promise<void> {
  const { error } = packed
    ? await supabase.from("packing_marks").upsert({ item_id: itemId, traveler_id: travelerId }, { ignoreDuplicates: true })
    : await supabase.from("packing_marks").delete().eq("item_id", itemId).eq("traveler_id", travelerId);
  if (error) throw new Error(friendly(error));
}

export interface GuideResult {
  places: PlaceTips[];
  packing: PackingIdea[];
  note: string | null;
  call_id: string | null;
  usage: { cost_usd: number; latency_ms: number; model: string; effort: string };
}

/** Ask the AI for local tips (saved on the trip) and packing ideas (for the Owner to review). */
export async function makeGuide(tripId: string): Promise<GuideResult> {
  let testRun = false;
  try {
    testRun = localStorage.getItem("triptab.test_run") === "1";
  } catch {
    // storage can be unavailable
  }
  const { data, error } = await supabase.functions.invoke("trip-guide", { body: { trip_id: tripId, test_run: testRun } });
  if (error) {
    let message = "Can't reach the AI right now. Check your connection and try again.";
    const response = (error as { context?: unknown }).context;
    if (response instanceof Response) {
      try {
        const body = (await response.json()) as { error?: string };
        if (body?.error) message = body.error;
      } catch {
        // not JSON; keep the general message
      }
    }
    throw new Error(message);
  }
  return data as GuideResult;
}
