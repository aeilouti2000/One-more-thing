import sharp from "sharp";
import { rgbaToThumbHash } from "thumbhash";
import { inPhotoQueue } from "./photo-queue";

export { inPhotoQueue, PhotoQueueFullError, photosBusy } from "./photo-queue";

/**
 * Memory on the server is small (512 MB on the free plan) and a decoded photo
 * is large (a 50 MP photo is about 150 MB of pixels). So:
 *
 * - libvips (the library under sharp) uses one worker thread and keeps no cache
 *   of decoded images between requests;
 * - one photo is processed at a time (`inPhotoQueue`), a few more may wait, and
 *   beyond that the upload is answered "busy" so the app tries again;
 * - each photo is decoded once, straight to 1280 px (for JPEG the decoder
 *   itself shrinks while reading), and the smaller sizes come from that copy.
 *
 * See https://sharp.pixelplumbing.com/api-utility#concurrency and #cache.
 */
sharp.concurrency(1);
sharp.cache(false);

/**
 * Refuse decompression bombs. The app sends photos as the camera took them
 * (only JPEG-compressed), so this stays above any phone camera's default size.
 */
export const MAX_INPUT_PIXELS = 50_000_000;
const PHOTO_FORMATS = new Set(["jpeg", "png", "webp", "heif", "avif"]);

export class NotAPhotoError extends Error {}

/** A sharp pipeline for an uploaded photo, after checking it really is one. */
export async function openPhoto(buffer: Buffer) {
  const source = sharp(buffer, { limitInputPixels: MAX_INPUT_PIXELS });
  const { format } = await source.metadata().catch(() => ({ format: undefined }));
  // Photos only: no SVG (it can pull in fonts and huge canvases), GIF or PDF.
  if (!format || !PHOTO_FORMATS.has(format)) throw new NotAPhotoError();
  // rotate() applies the camera's EXIF orientation; outputs carry no metadata,
  // so location and device details are dropped.
  return source.rotate();
}

type RawImage = { data: Buffer; info: { width: number; height: number; channels: 1 | 2 | 3 | 4 } };

function fromRaw(image: RawImage) {
  const { width, height, channels } = image.info;
  return sharp(image.data, { raw: { width, height, channels } });
}

/**
 * A tiny blurred preview of an image (~30 bytes, base64). The app shows it
 * while the real file loads. See https://evanw.github.io/thumbhash/
 */
export async function thumbHashOf(image: sharp.Sharp) {
  const { data, info } = await image
    .clone()
    .resize({ width: 100, height: 100, fit: "inside" })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return Buffer.from(rgbaToThumbHash(info.width, info.height, data)).toString("base64");
}

/** The two sizes stored for an item photo, and its placeholder. */
export function photoVariants(buffer: Buffer) {
  return inPhotoQueue(async () => {
    // Decoded once, to the largest size kept; everything else comes from it.
    const sized = (await (await openPhoto(buffer))
      .resize({ width: 1280, height: 1280, fit: "inside", withoutEnlargement: true })
      .raw()
      .toBuffer({ resolveWithObject: true })) as RawImage;
    const full = await fromRaw(sized).jpeg({ quality: 78, mozjpeg: true }).toBuffer();
    const thumb = await fromRaw(sized)
      .resize({ width: 256, height: 256, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 72, mozjpeg: true })
      .toBuffer();
    return {
      full,
      width: sized.info.width,
      height: sized.info.height,
      thumb,
      thumbhash: await thumbHashOf(fromRaw(sized)),
    };
  });
}
