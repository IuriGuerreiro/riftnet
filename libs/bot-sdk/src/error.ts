export class RiftnetError extends Error {
  override name = "RiftnetError";

  constructor(
    public readonly code: string,
    message: string,
    public readonly retryAfterMs = 0,
  ) {
    super(message);
  }
}
