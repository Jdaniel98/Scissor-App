import { ShortenForm } from "@/components/shorten-form";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";

const points = [
  ["Point it somewhere new", "Edit the destination, pause the link, or set an end date. Printed QR codes keep working."],
  ["See which links people use", "Clicks per day for each link, sorted by what's getting traffic."],
  ["Same features from a script", "A JSON API with one error format and a frozen v1 contract."],
] as const;

const preview = [
  { code: "/launch-day", clicks: 412, status: "Active", tone: "bg-success-bg text-success" },
  { code: "/cv", clicks: 297, status: "Active", tone: "bg-success-bg text-success" },
  { code: "/menu-qr", clicks: 188, status: "Expires 31 Dec", tone: "bg-soft text-neutral" },
];

export default function Home() {
  return (
    <>
      <SiteHeader />
      <main id="main" className="mx-auto max-w-[1120px] px-6 max-sm:px-4">
        <section className="mx-auto max-w-[760px] pt-[88px] pb-10 text-center max-sm:pt-10 max-sm:pb-6 max-sm:text-left">
          <p className="mb-4 text-[13px] font-medium tracking-[0.02em] text-muted max-sm:mb-3">Free and open source URL shortener</p>
          <h1 className="text-[clamp(32px,5vw,56px)] leading-[1.08] font-bold tracking-[-0.03em]">
            Short links you can change after you share them.
          </h1>
          <p className="mx-auto mt-5 max-w-[560px] text-lg leading-relaxed text-muted max-sm:mt-3.5 max-sm:text-base">
            Shorten a URL, see who clicks it, and point it somewhere new without reprinting the QR code.
          </p>
        </section>

        <ShortenForm />

        <section aria-labelledby="how-title" className="flex flex-wrap items-center gap-12 pt-24 pb-[104px] max-sm:gap-8 max-sm:pt-10 max-sm:pb-8">
          <div className="flex min-w-0 flex-[1_1_300px] flex-col gap-7 max-sm:gap-5">
            <h2 id="how-title" className="text-[28px] leading-tight font-bold tracking-[-0.02em] max-sm:text-[22px]">
              Every link stays yours to change.
            </h2>
            {points.map(([title, body]) => (
              <div key={title}>
                <h3 className="text-[15px] font-semibold">{title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-muted">{body}</p>
              </div>
            ))}
          </div>

          <figure aria-label="Preview of the Your links dashboard" className="m-0 min-w-0 flex-[1.4_1_440px] overflow-hidden rounded-xl border border-line bg-wash max-sm:hidden">
            <div aria-hidden="true" className="flex gap-1.5 border-b border-line px-3.5 py-2.5">
              <span className="size-2.5 rounded-full bg-line" />
              <span className="size-2.5 rounded-full bg-line" />
              <span className="size-2.5 rounded-full bg-line" />
            </div>
            <div className="bg-white p-5">
              <p className="mb-3 text-base font-bold">Your links</p>
              <table className="w-full border-collapse text-[13px]">
                <thead>
                  <tr className="text-left text-muted">
                    <th className="border-b border-line px-1.5 py-2 font-medium">Link</th>
                    <th className="border-b border-line px-1.5 py-2 text-right font-medium">Clicks</th>
                    <th className="border-b border-line px-1.5 py-2 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.map((row, i) => (
                    <tr key={row.code} className={i < preview.length - 1 ? "border-b border-soft" : undefined}>
                      <td className="px-1.5 py-2.5 font-mono text-[12.5px] font-medium text-accent">{row.code}</td>
                      <td className="px-1.5 py-2.5 text-right tabular-nums">{row.clicks}</td>
                      <td className="px-1.5 py-2.5">
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${row.tone}`}>{row.status}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </figure>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
