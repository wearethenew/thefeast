import type { Metadata } from "next";
import Register2027 from "./Register2027";

export const metadata: Metadata = {
  title: "Register · The Feast 2027",
  description: "The table is set for The Feast 2027, 10–12 December 2027. Register to save your seat.",
};

export default function Page() {
  return <Register2027 />;
}
