/** App mark: a tender document with a priority tick inside a lava rounded square. */
export function LogoMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="hsl(var(--db-lava) / 0.12)" />
      <path d="M10 6h9l5 5v15H10Z" fill="none" stroke="hsl(var(--db-lava))" strokeWidth="2.2" strokeLinejoin="round" />
      <path d="M19 6v5h5" fill="none" stroke="hsl(var(--db-lava))" strokeWidth="2.2" strokeLinejoin="round" />
      <path d="m13 18 2.6 2.6L21 15" stroke="hsl(var(--primary-strong))" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </svg>
  );
}
