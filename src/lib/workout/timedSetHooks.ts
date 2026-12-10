/**
 * Hook points for Task 14 (lock-screen push for timed sets). The runner calls
 * these whenever a timed-set countdown starts (or restarts with a new end time)
 * and when it is stopped before reaching zero. No-ops for now: Task 14 will
 * POST /api/push/schedule and /api/push/cancel here.
 */
export function onTimedSetStarted(setId: string, endsAt: number): void {
  void setId; void endsAt;
}

export function onTimedSetCancelled(setId: string): void {
  void setId;
}
