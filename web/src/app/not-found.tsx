import type { Metadata } from "next";
import { Notice } from "@/components/notice";

export const metadata: Metadata = { title: "Not found", robots: { index: false } };

export default function NotFound() {
  return <Notice title="No link here" body="This short link doesn't exist. Check the address for a typo, or ask whoever shared it." />;
}
