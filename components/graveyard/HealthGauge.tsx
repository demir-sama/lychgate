const RADIUS = 34;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

const toneOf = (health: number) => (health >= 85 ? "good" : health >= 60 ? "fair" : "poor");

/** A ring for the health score. The same number sets the fog density (see `fogFor`). */
export function HealthGauge({ health, settled }: { health: number; settled: boolean }) {
  return (
    <div className={`gauge g-${toneOf(health)}`} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={health} aria-label="Link health">
      <svg viewBox="0 0 80 80" width="88" height="88" aria-hidden="true">
        <circle cx="40" cy="40" r={RADIUS} className="gauge-track" />
        <circle cx="40" cy="40" r={RADIUS} className="gauge-fill" strokeDasharray={CIRCUMFERENCE} strokeDashoffset={CIRCUMFERENCE * (1 - health / 100)} />
      </svg>
      <div className="gauge-num">
        <strong>{health}</strong>
        <span>{settled ? "health" : "so far"}</span>
      </div>
    </div>
  );
}
