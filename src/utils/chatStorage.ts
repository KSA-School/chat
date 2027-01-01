import {FIXED_HOST_EMAIL, MAX_MEDIA_DATA_URL_LENGTH} from '../firebase';
import {SupportedImageMimeType} from '../types';

export interface CompressedImageResult {
  dataUrl: string;
  mimeType: SupportedImageMimeType;
}

const MAX_SAFE_DATA_URL_LENGTH = MAX_MEDIA_DATA_URL_LENGTH - 50000;
const MAX_SAFE_AVATAR_LENGTH = 135000;

export function createMessageId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
}

export const FIXED_ACCESS_PIN = '0000';

export async function deriveRoomIdFromPin(pin: string): Promise<string> {
  const normalized = pin.replace(/\D/g, '').slice(0, 4);
  if (normalized.length !== 4) {
    throw new Error('৪ সংখ্যার পাসওয়ার্ড দিন।');
  }
  const input = `chat_pin_room_v1:${normalized}`;
  const data = new TextEncoder().encode(input);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hex = Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `p-${hex.slice(0, 32)}`;
}

export async function deriveHostGuestRoomId(guestUid: string): Promise<string> {
  const input = `host_guest_room_v1:${FIXED_HOST_EMAIL}:${guestUid}`;
  const data = new TextEncoder().encode(input);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hex = Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `dm-${hex.slice(0, 32)}`;
}

export function getSafeDisplayName(name: string | null | undefined, email?: string | null): string {
  const trimmed = (name || '').trim();
  if (trimmed) return trimmed.slice(0, 80);
  if (email) {
    const local = email.split('@')[0]?.trim();
    if (local) return local.slice(0, 80);
  }
  return 'ব্যবহারকারী';
}

export function formatTime(timestamp: number): string {
  return new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(new Date(timestamp));
}

export function getDateKey(timestamp: number): string {
  const date = new Date(timestamp);
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

export function formatDateSeparator(timestamp: number): string {
  const target = new Date(timestamp);
  const now = new Date();

  const startOfTarget = new Date(
    target.getFullYear(),
    target.getMonth(),
    target.getDate()
  ).getTime();
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate()
  ).getTime();
  const diffDays = Math.round((startOfToday - startOfTarget) / (1000 * 60 * 60 * 24));

  if (diffDays === 0) return 'আজ';
  if (diffDays === 1) return 'গতকাল';

  return new Intl.DateTimeFormat('bn-BD', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(target);
}

export function formatLastSeen(timestamp: number): string {
  const target = new Date(timestamp);
  const now = new Date();
  const timeStr = formatTime(timestamp);

  const startOfTarget = new Date(
    target.getFullYear(),
    target.getMonth(),
    target.getDate()
  ).getTime();
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate()
  ).getTime();
  const diffDays = Math.round((startOfToday - startOfTarget) / (1000 * 60 * 60 * 24));

  if (diffDays === 0) return `শেষ দেখা: আজ ${timeStr}`;
  if (diffDays === 1) return `শেষ দেখা: গতকাল ${timeStr}`;

  const dateStr = new Intl.DateTimeFormat('bn-BD', {
    day: 'numeric',
    month: 'short',
  }).format(target);
  return `শেষ দেখা: ${dateStr} ${timeStr}`;
}

export function sanitizeImageName(name: string): string {
  const cleaned = name.trim().replace(/\s+/g, ' ');
  if (!cleaned) return 'image.jpg';
  return cleaned.slice(0, 200);
}

export function readImageFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('ছবিটি পড়া যায়নি।'));
    reader.onload = () => {
      const result = reader.result;
      if (typeof result !== 'string') {
        reject(new Error('ছবিটি পড়া যায়নি।'));
        return;
      }
      resolve(result);
    };
    reader.readAsDataURL(file);
  });
}

export interface AvatarCropRect {
  sx: number;
  sy: number;
  sWidth: number;
  sHeight: number;
}

export function cropAndCompressAvatarDataUrl(
  sourceUrl: string,
  cropRect?: AvatarCropRect
): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onerror = () => reject(new Error('ছবিটি লোড করা যায়নি।'));
    img.onload = () => {
      const sizes = [256, 200, 160];
      const qualities = [0.78, 0.66, 0.54];
      const fallbackSide = Math.min(img.width, img.height);
      const sx = cropRect
        ? Math.max(0, Math.min(img.width - 1, cropRect.sx))
        : (img.width - fallbackSide) / 2;
      const sy = cropRect
        ? Math.max(0, Math.min(img.height - 1, cropRect.sy))
        : (img.height - fallbackSide) / 2;
      const sWidth = cropRect
        ? Math.max(1, Math.min(img.width - sx, cropRect.sWidth))
        : fallbackSide;
      const sHeight = cropRect
        ? Math.max(1, Math.min(img.height - sy, cropRect.sHeight))
        : fallbackSide;

      for (const targetSize of sizes) {
        const canvas = document.createElement('canvas');
        canvas.width = targetSize;
        canvas.height = targetSize;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('ছবিটি প্রসেস করা যায়নি।'));
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, targetSize, targetSize);
        ctx.drawImage(img, sx, sy, sWidth, sHeight, 0, 0, targetSize, targetSize);

        for (const q of qualities) {
          const url = canvas.toDataURL('image/jpeg', q);
          if (url.length <= MAX_SAFE_AVATAR_LENGTH) {
            resolve(url);
            return;
          }
        }
      }
      reject(new Error('প্রোফাইল ছবির সাইজ অনেক বড়, অন্য ছবি দিন।'));
    };
    img.src = sourceUrl;
  });
}

export async function compressAvatarFile(file: File): Promise<string> {
  const result = await readImageFileAsDataUrl(file);
  return cropAndCompressAvatarDataUrl(result);
}

export function compressImageFile(file: File): Promise<CompressedImageResult> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('ছবিটি পড়া যায়নি।'));
    reader.onload = () => {
      const result = reader.result;
      if (typeof result !== 'string') {
        reject(new Error('ছবিটি পড়া যায়নি।'));
        return;
      }

      if (file.type === 'image/gif' && result.length <= MAX_SAFE_DATA_URL_LENGTH) {
        resolve({dataUrl: result, mimeType: 'image/gif'});
        return;
      }

      const img = new Image();
      img.onerror = () => reject(new Error('ছবিটি লোড করা যায়নি।'));
      img.onload = () => {
        const dimensionSteps = [1080, 900, 720, 560];
        const qualitySteps = [0.76, 0.64, 0.52, 0.42];

        for (const maxDim of dimensionSteps) {
          let {width, height} = img;
          if (width > maxDim || height > maxDim) {
            if (width >= height) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            } else {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }
          }

          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, width);
          canvas.height = Math.max(1, height);
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('ছবিটি প্রসেস করা যায়নি।'));
            return;
          }

          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

          for (const quality of qualitySteps) {
            const compressed = canvas.toDataURL('image/jpeg', quality);
            if (compressed.length <= MAX_SAFE_DATA_URL_LENGTH) {
              resolve({dataUrl: compressed, mimeType: 'image/jpeg'});
              return;
            }
          }
        }

        reject(new Error('ছবিটির সাইজ অনেক বড়, অনুগ্রহ করে ছোট ছবি নির্বাচন করুন।'));
      };
      img.src = result;
    };
    reader.readAsDataURL(file);
  });
}

const MAX_SAFE_WALLPAPER_LENGTH = 480000;

export function compressWallpaperFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('ছবিটি পড়া যায়নি।'));
    reader.onload = () => {
      const result = reader.result;
      if (typeof result !== 'string') {
        reject(new Error('ছবিটি পড়া যায়নি।'));
        return;
      }

      const img = new Image();
      img.onerror = () => reject(new Error('ছবিটি লোড করা যায়নি।'));
      img.onload = () => {
        const dimensionSteps = [1280, 1024, 840, 640];
        const qualitySteps = [0.78, 0.66, 0.54, 0.44];

        for (const maxDim of dimensionSteps) {
          let {width, height} = img;
          if (width > maxDim || height > maxDim) {
            if (width >= height) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            } else {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }
          }

          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, width);
          canvas.height = Math.max(1, height);
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('ছবিটি প্রসেস করা যায়নি।'));
            return;
          }

          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

          for (const quality of qualitySteps) {
            const compressed = canvas.toDataURL('image/jpeg', quality);
            if (compressed.length <= MAX_SAFE_WALLPAPER_LENGTH) {
              resolve(compressed);
              return;
            }
          }
        }

        reject(new Error('থিম ছবির সাইজ অনেক বড়, অনুগ্রহ করে অন্য ছবি দিন।'));
      };
      img.src = result;
    };
    reader.readAsDataURL(file);
  });
}
