import type { Metadata } from "next";
import { LinkDetail } from "@/components/link-detail";

// A static export needs every path up front. One page is built at /links/_ and FastAPI
// serves it for every /links/<code>; the component reads the code from the URL.
export const dynamicParams = false;

export function generateStaticParams() {
  return [{ code: "_" }];
}

export const metadata: Metadata = { title: "Link", robots: { index: false } };

export default function LinkPage() {
  return <LinkDetail />;
}
