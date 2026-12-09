import type { Metadata } from "next";
import Register2027 from "./Register2027";

export const metadata: Metadata = {
  title: "Register · The Feast 2027",
  description: "The Feast 2027, 10th to 12th December, 2027. The table is set. Register to save your seat.",
};

export default function Page() {
  return <Register2027 />;
}
