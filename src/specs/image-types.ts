const extensionToContentType: Record<string, "image/png" | "image/jpeg" | "image/webp"> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
};

export const supportedImageExtensions = Object.keys(
  extensionToContentType,
) as readonly string[];

export function rasterImageContentType(key: string): (typeof extensionToContentType)[string] | null {
  const filename = key.split("/").pop() ?? "";
  const dot = filename.lastIndexOf(".");
  if (dot <= 0) return null;
  const ext = filename.slice(dot + 1).toLowerCase();
  return Object.hasOwn(extensionToContentType, ext)
    ? (extensionToContentType[ext] ?? null)
    : null;
}
