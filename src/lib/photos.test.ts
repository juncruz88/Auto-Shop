import { describe, expect, it } from 'vitest';
import type { Job } from '../types';
import {
  MAX_JOB_PHOTOS,
  MAX_TOTAL_PHOTO_CHARS,
  photoDataOk,
  photoLimitReason,
  photoTotalChars,
} from './photos';

const PHOTO = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';

describe('photoDataOk', () => {
  it('accepts a small JPEG, PNG or WebP data URL', () => {
    expect(photoDataOk(PHOTO)).toBe(true);
    expect(photoDataOk('data:image/png;base64,iVBORw0KGgo=')).toBe(true);
    expect(photoDataOk('data:image/webp;base64,UklGRg==')).toBe(true);
  });

  it('rejects links, other data types and broken base64', () => {
    expect(photoDataOk('')).toBe(false);
    expect(photoDataOk('https://example.com/car.jpg')).toBe(false);
    expect(photoDataOk('data:text/plain;base64,aGVsbG8=')).toBe(false);
    expect(photoDataOk('data:image/jpeg;base64,not base64!')).toBe(false);
    expect(photoDataOk(null)).toBe(false);
  });

  it('rejects a data URL longer than the per-photo limit', () => {
    expect(photoDataOk(`data:image/jpeg;base64,${'A'.repeat(400_000)}`)).toBe(false);
  });
});

describe('photoTotalChars', () => {
  it('adds the photo data held by every work order', () => {
    const jobs = [
      { photos: [{ dataUrl: PHOTO }] },
      {},
      { photos: [{ dataUrl: PHOTO }, { dataUrl: PHOTO }] },
    ] as unknown as Pick<Job, 'photos'>[];

    expect(photoTotalChars(jobs)).toBe(PHOTO.length * 3);
  });

  it('returns zero when no work order holds a photo', () => {
    expect(photoTotalChars([{}, { photos: [] }])).toBe(0);
  });
});

describe('photoLimitReason', () => {
  it('allows a photo while the work order has room and storage is free', () => {
    expect(photoLimitReason(0, 0, PHOTO)).toBe('');
  });

  it('names the limit when the work order is full', () => {
    expect(photoLimitReason(MAX_JOB_PHOTOS, 0, PHOTO)).toBe(
      `A work order can hold ${MAX_JOB_PHOTOS} photos. Remove one before you add another.`,
    );
  });

  it('rejects a value that is not photo data', () => {
    expect(photoLimitReason(0, 0, 'not-a-photo')).toBe(
      'That file is not a photo the app can keep.',
    );
  });

  it('says when phone photo storage is full', () => {
    expect(photoLimitReason(0, MAX_TOTAL_PHOTO_CHARS, PHOTO)).toBe(
      'Photo storage is full. Remove a photo before you add another.',
    );
  });
});
