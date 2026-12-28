/** Preserve elapsed time at low FPS while limiting jumps after a stalled frame. */
export function animationStepSeconds(deltaSeconds: number): number {
  if (!Number.isFinite(deltaSeconds) || deltaSeconds <= 0) return 0;
  return deltaSeconds <= .25 ? deltaSeconds : .05;
}
