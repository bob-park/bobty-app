interface SparklineProps {
  /** Both from 0 to 1, oldest first. */
  points: { x: number; y: number }[];
}

/** Decorative: the current value stands next to it as text. */
export default function Sparkline({ points }: SparklineProps) {
  // handle
  const line = points.map(({ x, y }) => `${(x * 100).toFixed(2)} ${(27 - y * 26).toFixed(2)}`).join(' L');

  return (
    <svg viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true" className="mt-1.5 h-8.5 w-full">
      {points.length > 1 && (
        <>
          <path d={`M${points[0].x * 100} 28 L${line} L${points.at(-1)!.x * 100} 28Z`} className="fill-subtle" />
          <path
            d={`M${line}`}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </>
      )}
    </svg>
  );
}
