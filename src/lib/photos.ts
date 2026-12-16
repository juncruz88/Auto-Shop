import type { Job } from '../types';

/** How many photos one work order can hold. */
export const MAX_JOB_PHOTOS = 6;
/** Longest total data kept for all photos, so phone storage does not fill up. */
export const MAX_TOTAL_PHOTO_CHARS = 1_500_000;

/** Longest data URL kept for one photo, about 300 KB of image. */
const MAX_PHOTO_CHARS = 400_000;
/** The longest side of a saved photo, in pixels. */
const PHOTO_MAX_SIDE = 800;
/** JPEG quality used when a picked photo is made smaller. */
const PHOTO_QUALITY = 0.6;
const READ_ERROR = 'Could not read that photo. Choose a JPG or PNG.';

const PHOTO_DATA = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

/** True when the value is a small image data URL the app can keep. */
export function photoDataOk(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= MAX_PHOTO_CHARS &&
    PHOTO_DATA.test(value)
  );
}

/** Total characters of photo data held across all work orders. */
export function photoTotalChars(jobs: Pick<Job, 'photos'>[]): number {
  return jobs.reduce(
    (sum, job) => sum + (job.photos ?? []).reduce((count, photo) => count + photo.dataUrl.length, 0),
    0,
  );
}

/**
 * Why one more photo cannot be kept, or an empty string when it fits. `count`
 * is how many photos the work order holds now, and `totalChars` is the photo
 * data held across all work orders. Leave `dataUrl` out to check only the count.
 */
export function photoLimitReason(count: number, totalChars: number, dataUrl?: string): string {
  if (count >= MAX_JOB_PHOTOS) {
    return `A work order can hold ${MAX_JOB_PHOTOS} photos. Remove one before you add another.`;
  }
  if (dataUrl === undefined) return '';
  if (!photoDataOk(dataUrl)) return 'That file is not a photo the app can keep.';
  if (totalChars + dataUrl.length > MAX_TOTAL_PHOTO_CHARS) {
    return 'Photo storage is full. Remove a photo before you add another.';
  }
  return '';
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(READ_ERROR));
    image.src = url;
  });
}

/** Reads a picked photo and shrinks it to a small JPEG that fits the work order. */
export async function photoFromFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('That file is not a photo. Choose a JPG or PNG.');
  }
  const url = URL.createObjectURL(file);
  try {
    const image = await loadImage(url);
    const sourceWidth = image.naturalWidth || image.width;
    const sourceHeight = image.naturalHeight || image.height;
    if (sourceWidth <= 0 || sourceHeight <= 0) throw new Error(READ_ERROR);
    const scale = Math.min(1, PHOTO_MAX_SIDE / Math.max(sourceWidth, sourceHeight));
    const width = Math.max(1, Math.round(sourceWidth * scale));
    const height = Math.max(1, Math.round(sourceHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('This phone could not prepare the photo.');
    context.drawImage(image, 0, 0, width, height);
    const dataUrl = canvas.toDataURL('image/jpeg', PHOTO_QUALITY);
    if (!photoDataOk(dataUrl)) {
      throw new Error('This photo is too large to keep. Choose a smaller one.');
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(url);
  }
}
