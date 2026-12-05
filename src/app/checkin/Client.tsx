"use client";

import dynamic from "next/dynamic";

// camera and PIN live on this device only
export default dynamic(() => import("@/game/ui/CheckinPage"), { ssr: false, loading: () => <main className="min-h-dvh bg-royal-deep" /> });
