import type { Metadata } from "next";
import Client from "./Client";

export const metadata: Metadata = {
  title: "Self check-in QR · The Feast 2026",
  robots: { index: false, follow: false },
};

export default function Page() {
  return <Client />;
}
