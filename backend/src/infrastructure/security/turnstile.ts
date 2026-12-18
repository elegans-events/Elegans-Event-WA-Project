import { ERROR_CODES } from "@elegans/shared";
import { AppError } from "../../application/common/errors.js";

/** Verifies a Cloudflare Turnstile response token against the siteverify API. */
export async function verifyTurnstileToken(
  secretKey: string,
  token: string | undefined,
  remoteIp: string,
): Promise<void> {
  if (!token || token.trim().length === 0) {
    throw new AppError({
      code: ERROR_CODES.VALIDATION_ERROR,
      status: 422,
      message: "Security verification token is required.",
    });
  }

  let body: { success?: boolean };
  try {
    const formBody = new URLSearchParams({
      secret: secretKey,
      response: token,
      remoteip: remoteIp,
    });
    const response = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        body: formBody,
        signal: AbortSignal.timeout(5000),
      },
    );
    if (!response.ok) {
      throw new AppError({
        code: ERROR_CODES.VALIDATION_ERROR,
        status: 422,
        message: "Security verification failed. Please try again.",
      });
    }
    body = (await response.json()) as { success?: boolean };
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError({
      code: ERROR_CODES.VALIDATION_ERROR,
      status: 422,
      message: "Security verification failed. Please try again.",
      cause: err,
    });
  }

  if (!body.success) {
    throw new AppError({
      code: ERROR_CODES.VALIDATION_ERROR,
      status: 422,
      message: "Security verification failed. Please try again.",
    });
  }
}
