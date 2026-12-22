export interface CompressImageOptions {
  maxWidth?: number;
  maxHeight?: number;
  squareCrop?: boolean;
  maxDataUrlLength?: number;
}

/**
 * Resizes and compresses a user-selected image file to a lightweight WebP/JPEG data URL.
 */
export async function compressImageFile(
  file: File,
  options: CompressImageOptions = {}
): Promise<string> {
  if (!/^image\/(jpeg|jpg|png|webp)$/i.test(file.type)) {
    throw new Error("Please select a JPG, PNG, or WebP image.");
  }

  const {
    maxWidth = 1280,
    maxHeight = 800,
    squareCrop = false,
    maxDataUrlLength = 440_000,
  } = options;

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not read selected image file."));
      el.src = objectUrl;
    });

    const natW = img.naturalWidth || maxWidth;
    const natH = img.naturalHeight || maxHeight;

    let sx = 0;
    let sy = 0;
    let sw = natW;
    let sh = natH;
    let destW = maxWidth;
    let destH = maxHeight;

    if (squareCrop) {
      const minSide = Math.min(natW, natH);
      sx = Math.max(0, Math.floor((natW - minSide) / 2));
      sy = Math.max(0, Math.floor((natH - minSide) / 2));
      sw = minSide;
      sh = minSide;
      destW = maxWidth;
      destH = maxWidth;
    } else {
      const scale = Math.min(1, maxWidth / natW, maxHeight / natH);
      destW = Math.max(1, Math.round(natW * scale));
      destH = Math.max(1, Math.round(natH * scale));
    }

    const canvas = document.createElement("canvas");
    canvas.width = destW;
    canvas.height = destH;

    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Image processing is unavailable in this browser.");

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, destW, destH);
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, destW, destH);

    let dataUrl = canvas.toDataURL("image/webp", 0.84);
    if (!dataUrl.startsWith("data:image/webp")) {
      dataUrl = canvas.toDataURL("image/jpeg", 0.84);
    }
    if (dataUrl.length > maxDataUrlLength) {
      dataUrl = canvas.toDataURL("image/jpeg", 0.72);
    }
    if (dataUrl.length > maxDataUrlLength) {
      throw new Error("Image is still too large after compression. Please use a smaller file or URL.");
    }

    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
