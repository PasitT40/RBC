import { deleteObject, getBlob, getDownloadURL, listAll, ref as storageRef, uploadBytes, type FirebaseStorage } from "firebase/storage";

export type WebPConversionOptions = {
  maxWidth?: number;
  maxHeight?: number;
  quality?: number;
};

export const IMAGE_UPLOAD_PROFILES = {
  categoryOrBrandBanner: {
    maxWidth: 1200,
    maxHeight: 1200,
    quality: 0.8,
  },
  productGallery: {
    maxWidth: 1600,
    maxHeight: 1600,
    quality: 0.82,
  },
  siteBanner: {
    maxWidth: 1600,
    maxHeight: 900,
    quality: 0.8,
  },
  siteCredit: {
    maxWidth: 800,
    maxHeight: 800,
    quality: 0.8,
  },
  paymentSlip: {
    maxWidth: 1600,
    maxHeight: 2400,
    quality: 0.85,
  },
} as const satisfies Record<string, WebPConversionOptions>;

const getResizedDimensions = (
  width: number,
  height: number,
  maxWidth?: number,
  maxHeight?: number,
) => {
  if (!maxWidth && !maxHeight) {
    return { width, height };
  }

  const widthRatio = maxWidth ? maxWidth / width : Number.POSITIVE_INFINITY;
  const heightRatio = maxHeight ? maxHeight / height : Number.POSITIVE_INFINITY;
  const scale = Math.min(widthRatio, heightRatio, 1);

  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
};

const convertImage = (file: File, options: WebPConversionOptions, type: "image/webp" | "image/jpeg"): Promise<File> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const { width, height } = getResizedDimensions(
          img.width,
          img.height,
          options.maxWidth,
          options.maxHeight,
        );
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");

        if (!ctx) {
          resolve(file);
          return;
        }

        if (type === "image/jpeg") {
          // JPEG has no transparency: a transparent area would turn black.
          ctx.fillStyle = "#fff";
          ctx.fillRect(0, 0, width, height);
        }
        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob((blob) => {
          if (!blob) {
            resolve(file);
            return;
          }

          const newName = file.name.replace(/\.[^/.]+$/, type === "image/jpeg" ? ".jpg" : ".webp");
          resolve(new File([blob], newName, { type }));
        }, type, options.quality ?? 0.8);
      };
      img.onerror = (err) => reject(err);
      img.src = e.target?.result as string;
    };
    reader.onerror = (err) => reject(err);
    reader.readAsDataURL(file);
  });
};

export const convertToWebP = (file: File, options: WebPConversionOptions = {}): Promise<File> =>
  convertImage(file, options, "image/webp");

export const uploadImageAsWebP = async (
  storage: FirebaseStorage,
  rawFile: File,
  folderPath: string,
  options: WebPConversionOptions = {},
): Promise<string | null> => {
  if (!rawFile) return null;

  try {
    const file = await convertToWebP(rawFile, options);
    const fileName = `${Date.now()}_${Math.random().toString(36).slice(2, 10)}_${file.name}`;
    const fileRef = storageRef(storage, `${folderPath}/${fileName}`);
    const snapshot = await uploadBytes(fileRef, file);
    try {
      return await getDownloadURL(snapshot.ref);
    } catch (error) {
      // Without a URL nobody can reference or clean up this file later.
      await deleteObject(snapshot.ref).catch(() => undefined);
      throw error;
    }
  } catch (error) {
    console.error("Error uploading image:", error);
    return null;
  }
};

export const deleteStorageUrl = async (
  storage: FirebaseStorage,
  url: string | null | undefined
): Promise<void> => {
  if (!url) return;

  try {
    if (url.includes("firebasestorage.googleapis.com")) {
      const pathStartIndex = url.indexOf("/o/") + 3;
      const pathEndIndex = url.indexOf("?");
      if (pathStartIndex > 2 && pathEndIndex > -1) {
        const filePath = decodeURIComponent(url.substring(pathStartIndex, pathEndIndex));
        await deleteObject(storageRef(storage, filePath));
        return;
      }
    }

    await deleteObject(storageRef(storage, url));
  } catch (error) {
    console.warn("Could not delete image:", error);
  }
};

export const deleteStorageUrls = async (storage: FirebaseStorage, urls: string[]) => {
  const uniqueUrls = [...new Set(urls.filter(Boolean))];
  await Promise.all(uniqueUrls.map((url) => deleteStorageUrl(storage, url)));
};

export const deleteStorageFolder = async (storage: FirebaseStorage, folderPath: string): Promise<void> => {
  try {
    const folderRef = storageRef(storage, folderPath);
    const list = await listAll(folderRef);
    await Promise.all(list.items.map((item) => deleteObject(item)));
  } catch (error) {
    console.warn("Could not delete folder:", error);
  }
};

/* ---------- Payment slips: customers' personal data, owner only ---------- */

// Keep the folder and the size limit in step with storage.rules.
const SLIP_FOLDER = "payment_slips";
const MAX_SLIP_BYTES = 5 * 1024 * 1024;
/** Long enough for an upload in another tab to reach its order. */
const SLIP_LEFTOVER_AGE_MS = 24 * 60 * 60 * 1000;

const slipRef = (storage: FirebaseStorage, path: string) => {
  if (!path.startsWith(`${SLIP_FOLDER}/`)) throw new Error("Slip not found");
  return storageRef(storage, path);
};

/**
 * Returns the Storage path. Never call getDownloadURL here: its link works without login.
 * JPEG because Safari cannot write WebP. Redrawing the image also drops its location data,
 * and the new name hides the original one, which may contain the customer's name.
 */
export const uploadPaymentSlip = async (storage: FirebaseStorage, orderId: string, rawFile: File, uploadKey: string = crypto.randomUUID()): Promise<string> => {
  const file = await convertImage(rawFile, IMAGE_UPLOAD_PROFILES.paymentSlip, "image/jpeg").catch(() => null);
  if (!file || file === rawFile) throw new Error("Slip image cannot be read");
  if (file.size > MAX_SLIP_BYTES) throw new Error("Slip image is too large");
  const path = `${SLIP_FOLDER}/${orderId}/${Date.now()}_${uploadKey}.jpg`;
  await uploadBytes(slipRef(storage, path), file, { contentType: "image/jpeg", cacheControl: "private, no-store" });
  return path;
};

/** Goes through the signed-in SDK. The page must revoke any object URL it makes from the result. */
export const readPaymentSlip = (storage: FirebaseStorage, path: string): Promise<Blob> => getBlob(slipRef(storage, path), MAX_SLIP_BYTES);

/** Throws when the file may still be there. A file that is already gone counts as deleted. */
export const deletePaymentSlip = async (storage: FirebaseStorage, path: string): Promise<void> => {
  try {
    await deleteObject(slipRef(storage, path));
  } catch (error) {
    if ((error as { code?: unknown }).code !== "storage/object-not-found") throw error;
  }
};

/** Runs after the order is saved, so it must never throw. */
export const deletePaymentSlips = async (storage: FirebaseStorage, paths: string[]): Promise<void> => {
  await Promise.all(paths.map(async (path) => {
    try {
      await deletePaymentSlip(storage, path);
    } catch (error) {
      console.warn("Could not delete payment slip:", error);
    }
  }));
};

/** Removes old files of this order that no payment uses, left by a closed tab or a failed delete. Never throws. */
export const cleanupPaymentSlips = async (storage: FirebaseStorage, orderId: string, usedPaths: string[]): Promise<void> => {
  try {
    const { items } = await listAll(storageRef(storage, `${SLIP_FOLDER}/${orderId}`));
    const isLeftover = ({ name, fullPath }: { name: string; fullPath: string }) =>
      !usedPaths.includes(fullPath) && Date.now() - Number(name.split("_")[0]) > SLIP_LEFTOVER_AGE_MS;
    await deletePaymentSlips(storage, items.filter(isLeftover).map((item) => item.fullPath));
  } catch (error) {
    console.warn("Could not check for unused payment slips:", error);
  }
};
