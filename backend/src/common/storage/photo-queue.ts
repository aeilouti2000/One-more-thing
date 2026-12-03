import { HttpStatus } from "@nestjs/common";
import { DomainError } from "../domain.error";

/** Uploads allowed to wait while another photo is processed. */
export const PHOTO_QUEUE_LIMIT = 6;

/** Too many photos waiting: the upload is answered "busy" (503). */
export class PhotoQueueFullError extends Error {}

/** The answer for PhotoQueueFullError: 503, which the app treats as "try again shortly". */
export function photosBusy() {
  return new DomainError(
    "SERVER_BUSY",
    "Too many photos are being sent right now. Try again in a moment.",
    HttpStatus.SERVICE_UNAVAILABLE,
  );
}

let running = false;
const waiting: (() => void)[] = [];

/**
 * Runs `work` when no other photo is being processed (a decoded photo can take
 * well over 100 MB, and the server has 512 MB). Rejects at once with
 * PhotoQueueFullError when PHOTO_QUEUE_LIMIT uploads are already waiting.
 */
export async function inPhotoQueue<T>(work: () => Promise<T>): Promise<T> {
  if (running) {
    if (waiting.length >= PHOTO_QUEUE_LIMIT) throw new PhotoQueueFullError();
    await new Promise<void>((resolve) => waiting.push(resolve));
  }
  running = true;
  try {
    return await work();
  } finally {
    const next = waiting.shift();
    // Hand the turn straight to the next upload (`running` stays true), or free it.
    if (next) next();
    else running = false;
  }
}
