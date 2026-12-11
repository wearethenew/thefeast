"use client";

import dynamic from "next/dynamic";

// the day is today's in Lagos, read on this screen
export default dynamic(() => import("@/game/ui/SelfCheckinQR"), { ssr: false, loading: () => <main className="min-h-dvh bg-royal-deep" /> });
