"use client";

import { MerchStorePanel } from "./MerchStorePanel";
import { PageFrame } from "./PageFrame";

/** thefeast.wearethenew.org/merch: the Feast'26 merch store, without going into the game. */
export default function MerchPage() {
  return (
    <PageFrame>
      <MerchStorePanel onClose={() => (window.location.href = "/")} />
    </PageFrame>
  );
}
