"use client";

import { useContext, useEffect, useState } from "react";
import { create } from "zustand";
import { naira } from "../data/merch";
import { STORE, STORE_URL, options, productUrl, type StoreItem } from "../data/store";
import { useGame } from "../store";
import { BoardContext, Shell } from "./Shell";

// ---------- Merch: The Feast'26 store ----------
// Every item in the range, with its photo and price; tap one and the store itself (The New
// Merchandise's Paystack shop) opens right there, on that item, to pick a size and colour and pay.
// The old pre-order form (MerchPanel) is kept but no longer shown.

/** The item the store opens on next: a photo tapped on the booth's walls. */
const usePick = create<{ slug: string | null }>(() => ({ slug: null }));

/** Opens the Merch board on one item (the photos on the store's walls). */
export function openMerch(slug: string) {
  usePick.setState({ slug });
  useGame.getState().set({ panel: "merch" });
}

export function MerchStorePanel({ onClose }: { onClose: () => void }) {
  const onBoard = useContext(BoardContext);
  const [shop, setShop] = useState<StoreItem | "all" | null>(() => STORE.find((p) => p.slug === usePick.getState().slug) ?? null);
  // taken: the next time the board opens, it starts at the range again
  useEffect(() => usePick.setState({ slug: null }), []);
  const url = shop === "all" ? STORE_URL : shop ? productUrl(shop) : "";
  return (
    <Shell
      kicker="Feast Merch · The Feast'26 collection"
      title={shop === "all" ? "The Feast'26 Merch" : shop ? shop.name : "Shop the Feast merch"}
      onClose={onClose}
      wide
    >
      {shop ? (
        <div>
          <div className="mb-2 flex items-center justify-between gap-3 text-[13px]">
            <button className="text-white/80 underline-offset-4 hover:text-white hover:underline" onClick={() => setShop(null)}>
              ← All merch
            </button>
            <a href={url} target="_blank" rel="noopener noreferrer" className="text-gold underline-offset-4 hover:underline">
              Open in a new tab ↗
            </a>
          </div>
          {/* the store itself: choose, add to bag and pay with Paystack, here */}
          <iframe
            key={url}
            src={url}
            title="The Feast'26 Merch store"
            allow="payment *; clipboard-write"
            className={`w-full rounded-lg border border-white/10 bg-white ${onBoard ? "h-[440px]" : "h-[68dvh] min-h-[420px]"}`}
          />
          <p className="mt-2 text-[11px] leading-snug text-white/55">
            Sold by The New Merchandise; payment is by Paystack. If paying here doesn&apos;t go through, use Open in a new tab.
          </p>
        </div>
      ) : (
        <div>
          <p className="text-white/80">The Feast&apos;26 collection by The New Merchandise. Tap an item to shop it right here: pick your size and colour, and pay securely with Paystack.</p>
          <div className={`mt-3 grid gap-2.5 ${onBoard ? "grid-cols-4" : "grid-cols-2 sm:grid-cols-4"}`}>
            {STORE.map((p) => (
              <button key={p.slug} onClick={() => setShop(p)} className="group rounded-xl border border-white/15 bg-white/5 p-1.5 text-left transition hover:border-gold hover:bg-gold/10">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.photos[0]} alt={p.name} loading="lazy" className="aspect-[3/4] w-full rounded-lg object-cover" />
                <div className="px-1 pb-1 pt-2">
                  <div className="text-[13px] font-bold leading-tight">{p.name}</div>
                  <div className="mt-0.5 text-[13px] font-semibold text-gold">{naira(p.price)}</div>
                  {options(p) && <div className="mt-0.5 text-[11px] text-white/55">{options(p)}</div>}
                </div>
              </button>
            ))}
            <button onClick={() => setShop("all")} className="flex flex-col items-center justify-center rounded-xl border border-dashed border-gold/60 bg-gold/10 p-3 text-center transition hover:bg-gold/20">
              <div className="text-2xl">🛍️</div>
              <div className="mt-2 text-[13px] font-bold leading-tight">The whole store</div>
              <div className="mt-1 text-[11px] text-white/60">Everything in one place →</div>
            </button>
          </div>
        </div>
      )}
    </Shell>
  );
}
