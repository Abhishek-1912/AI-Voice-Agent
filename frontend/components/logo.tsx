import { cn } from '@/lib/utils'

export function Waveform({ className, bars = 5, animated = false }: { className?: string; bars?: number; animated?: boolean }) {
  const heights = [0.45, 0.85, 1, 0.65, 0.35, 0.75, 0.5]
  return (
    <span aria-hidden="true" className={cn('inline-flex items-center gap-[3px]', className)}>
      {Array.from({ length: bars }).map((_, i) => (
        <span
          key={i}
          className={cn('w-[3px] rounded-full bg-current', animated && 'wave-bar')}
          style={{
            height: `${heights[i % heights.length] * 100}%`,
            animationDelay: animated ? `${i * 0.12}s` : undefined,
          }}
        />
      ))}
    </span>
  )
}

export function Logo({ inverted = false }: { inverted?: boolean }) {
  return (
    <span className={cn('flex items-center gap-2 font-semibold tracking-tight', inverted ? 'text-sidebar-accent-foreground' : 'text-foreground')}>
      <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-signal">
        <Waveform className="h-4" />
      </span>
      <span className="text-lg">Vaani</span>
    </span>
  )
}
