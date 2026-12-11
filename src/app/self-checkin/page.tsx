import type { Metadata } from "next";
import Client from "./Client";

export const metadata: Metadata = {
  title: "Self check-in · The Feast 2026",
  robots: { index: false, follow: false },
};

export default function Page() {
  return <Client />;
}
