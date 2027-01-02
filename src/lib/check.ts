/** Something a player can't do. They are shown the message, while any other error is a bug and is only logged. */
export class Refusal extends Error {}

export function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Refusal(message);
}
