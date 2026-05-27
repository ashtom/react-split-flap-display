/**
 * Rasterizes the SVG inside `host` into an `<img>` so the canvas/webgl renderers
 * can draw the same icon the DOM renderer shows. `currentColor` is resolved by
 * inlining the requested color on the serialized SVG. Returns null when there is
 * no SVG to rasterize (non-SVG icons are skipped by the imperative renderers).
 */
export function rasterizeSvgIcon(host: HTMLElement | null, color: string): Promise<HTMLImageElement> | null {
  if (!host || typeof window === "undefined") return null;
  const svg = host.querySelector("svg");
  if (!svg) return null;

  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  if (!clone.getAttribute("width")) clone.setAttribute("width", "256");
  if (!clone.getAttribute("height")) clone.setAttribute("height", "256");
  clone.style.color = color;

  const xml = new XMLSerializer().serializeToString(clone);
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`;

  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });
}
