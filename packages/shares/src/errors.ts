export class SharesError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "SharesError";
    this.code = code;
  }
}
