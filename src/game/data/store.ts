// The Feast'26 merch store (by The New Merchandise, on Paystack: bit.ly/Feast26Merch). The range as
// the store had it on 30 Nov 2026: names, prices in naira, sizes and colours. The photos are the
// store's own, cropped to 3:4 (public/merch). Buying happens on the store itself, opened on the Merch
// booth's board or on /merch; if the store's range or prices change, update this list to match.

export const STORE_URL = "https://paystack.shop/the-feast26-merch";

export type StoreItem = { slug: string; name: string; price: number; sizes?: string[]; colors?: string[]; photos: string[] };

const photos = (base: string, n: number) => Array.from({ length: n }, (_, i) => `/merch/${base}-${i + 1}.jpg`);

export const STORE: StoreItem[] = [
  { slug: "get-lit-shirt-uofefe", name: "Get Lit Shirt", price: 60000, sizes: ["L", "XL"], colors: ["Burgundy", "Green"], photos: photos("get-lit-shirt", 3) },
  { slug: "get-lit-totes-hsoeku", name: "Get Lit Tote", price: 30000, photos: photos("get-lit-totes", 2) },
  { slug: "mvmnt-tee-eowstp", name: "MVMNT Tee", price: 30000, sizes: ["M", "L", "XL", "2XL"], colors: ["Teal green", "Black", "White", "Black stone wash"], photos: photos("mvmnt-tee", 4) },
  { slug: "burn-burn-burn-usajcs", name: "Burn Burn Burn Tee", price: 30000, sizes: ["M", "L", "XL", "2XL"], colors: ["Black", "Orange", "Red", "Black stone wash"], photos: photos("burn-burn-burn", 3) },
  { slug: "mvmnt-face-cap-pwoena", name: "MVMNT Face Cap", price: 30000, colors: ["Navy blue", "Light grey"], photos: photos("mvmnt-face-cap", 2) },
  { slug: "get-lit-face-caps-deemcq", name: "Get Lit Face Cap", price: 30000, colors: ["Burgundy", "Red", "Pink", "Navy blue", "Light grey"], photos: photos("get-lit-face-caps", 4) },
  { slug: "burn-jersey-dvmhvv", name: "Burn Jersey", price: 60000, sizes: ["M", "L", "XL", "2XL"], colors: ["Blue", "Orange"], photos: photos("burn-jersey", 2) },
];

/** The store opened on one product. */
export const productUrl = (p: StoreItem) => `${STORE_URL}?product=${p.slug}`;

/** "M–2XL · 4 colours" */
export const options = (p: StoreItem) =>
  [p.sizes && (p.sizes.length > 1 ? `${p.sizes[0]}–${p.sizes[p.sizes.length - 1]}` : p.sizes[0]), p.colors && `${p.colors.length} colour${p.colors.length > 1 ? "s" : ""}`].filter(Boolean).join(" · ");
