// A picture's bytes as the server takes them: what is stored (long edge 1600, JPEG 0.82) and what
// JEV looks at when it suggests where a clip goes (core/photos.ts `lookSize`, base64 JPEG).
import { LOOK_QUALITY, lookSize, QUALITY, storedSize } from "@/core/photos";

async function jpeg(file: Blob, size: (w: number, h: number) => { width: number; height: number }, quality: number): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  try {
    const { width, height } = size(bmp.width, bmp.height), canvas = new OffscreenCanvas(width, height);
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, width, height);
    return await canvas.convertToBlob({ type: "image/jpeg", quality });
  } finally { bmp.close(); }
}

/** The picture as a note stores it. */
export const downscale = (file: Blob): Promise<Blob> => jpeg(file, storedSize, QUALITY);

/** The picture as JEV looks at it, base64 without the data-URL prefix. */
export async function look(file: Blob): Promise<string> {
  const bytes = new Uint8Array(await (await jpeg(file, lookSize, LOOK_QUALITY)).arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** A profile's picture (core/profiles.ts): the middle square, FACE pixels a side, as a JPEG data: URL small enough for the
 *  profile record (server/pb_hooks/lib/profiles.js `pictureOf`). */
const FACE = 256;
export async function face(file: Blob): Promise<string> {
  const bmp = await createImageBitmap(file);
  try {
    const side = Math.min(bmp.width, bmp.height), canvas = new OffscreenCanvas(FACE, FACE);
    canvas.getContext("2d")!.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, FACE, FACE);
    const blob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.85 });
    return await new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => no(r.error); r.readAsDataURL(blob); });
  } finally { bmp.close(); }
}
