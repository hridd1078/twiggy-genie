// A refusal is a normal, expected answer in this system, so it gets its own type.
// `code` is for programs, `message` is for the model and the person.
export class CommerceError extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 400,
    public details: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

