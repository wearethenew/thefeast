import type { Metadata } from "next";
import Client from "./Client";

export const metadata: Metadata = {
  title: "Merch · The Feast 2026",
  description: "Shop The Feast'26 merch: shirts, tees, jerseys, caps and totes from The New Merchandise.",
};

export default function Page() {
  return <Client />;
}
