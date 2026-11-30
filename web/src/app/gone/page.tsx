import type { Metadata } from "next";
import { Notice } from "@/components/notice";

// FastAPI serves this with status 410 when a link is disabled or has expired.
export const metadata: Metadata = { title: "Link no longer available", robots: { index: false } };

export default function Gone() {
  return <Notice title="This link is no longer available" body="Its owner turned it off, or it reached its end date." />;
}
