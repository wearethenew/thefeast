"use client";

import dynamic from "next/dynamic";

// the hall's main screen: the 3D Main Hall, everyone checked in at the door walking in
const Game = dynamic(() => import("@/game/Game"), { ssr: false, loading: () => <main className="min-h-dvh bg-royal-deep" /> });

export default function Client() {
  return <Game display />;
}
