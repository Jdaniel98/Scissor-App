import type { Metadata } from "next";
import { Dashboard } from "@/components/dashboard";

export const metadata: Metadata = { title: "Your links" };

export default function LinksPage() {
  return <Dashboard />;
}
