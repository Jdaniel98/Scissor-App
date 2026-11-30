export function SiteFooter({ wide = false }: { wide?: boolean }) {
  return (
    <footer className="border-t border-line">
      <div className={`mx-auto flex ${wide ? "max-w-[1200px]" : "max-w-[1120px]"} flex-wrap justify-between gap-3 px-6 py-6 text-[13px] text-muted max-sm:px-4`}>
        <span>Scissor · MIT licensed</span>
        <span className="flex gap-4">
          <a href="https://github.com/Jdaniel98/Scissor-App" className="hover:text-ink">GitHub</a>
          <a href="/docs" className="hover:text-ink">API docs</a>
        </span>
      </div>
    </footer>
  );
}
