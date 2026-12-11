"use client";

import dynamic from "next/dynamic";

// the ticket on this phone (from registering here) is read from this browser
export default dynamic(() => import("@/game/ui/SelfCheckinPage"), { ssr: false, loading: () => <main className="min-h-dvh bg-royal-deep" /> });
