const SAFE_SVG_IMAGE_HREF =
  /^(?:data:image\/(?:png|jpeg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+|\/(?![/\\])[^\s"'<>\\]+|\.\/[^\s"'<>\\]+|blob:[^\s"'<>\\]+)$/i;

export function isSafeSvgImageHref(
  href: string | null | undefined,
): href is string {
  return Boolean(href && SAFE_SVG_IMAGE_HREF.test(href.trim()));
}
