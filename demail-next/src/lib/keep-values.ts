import { startTransition, type FormEvent } from "react";

// React empties a form after its action ran, also when the action refused it. Submitting this way keeps what was typed; `action` stays on the form for browsers without scripts.
export const keepValues = (action: (data: FormData) => void) => (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  const data = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
  startTransition(() => action(data));
};
