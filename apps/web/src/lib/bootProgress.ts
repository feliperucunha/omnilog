export type BootStep =
  | "start"
  | "storage_read"
  | "session_known"
  | "session_check"
  | "auth_ready"
  | "first_api";

const STEP_PROGRESS: Record<BootStep, number> = {
  start: 10,
  storage_read: 30,
  session_known: 55,
  session_check: 70,
  auth_ready: 90,
  first_api: 100,
};

let current: BootStep = "start";
let listeners = new Set<(value: number, step: BootStep) => void>();

export function getBootProgress(): number {
  return STEP_PROGRESS[current];
}

export function getBootStep(): BootStep {
  return current;
}

export function setBootStep(step: BootStep): void {
  if (STEP_PROGRESS[step] <= STEP_PROGRESS[current] && step !== "start") return;
  current = step;
  const value = STEP_PROGRESS[step];
  for (const l of listeners) l(value, step);
}

export function subscribeBootProgress(
  listener: (value: number, step: BootStep) => void
): () => void {
  listeners.add(listener);
  listener(STEP_PROGRESS[current], current);
  return () => {
    listeners.delete(listener);
  };
}

export function resetBootProgressForTests(): void {
  current = "start";
  listeners = new Set();
}
