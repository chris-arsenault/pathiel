/** The size a visual states for itself, and whether it stays sharp at any size. */
export type Natural = { width: number; height: number; vector: boolean };

/** How wide the enlarged visual is drawn, and how far the reader can take it either way. */
export type Zoom = { width: number; min: number; max: number };

const STEP = 1.5;

/** The room a visual has in the viewer, and how wide it was on the page it came from. */
export type Room = { width: number; height: number; shown: number };

/**
 * The width a visual opens at, with the limits of zooming. The reader opened it to see more than
 * the page showed, so it opens to fill the window, or larger than the window when filling it
 * would leave the detail too small to read.
 *
 * A drawing or diagram is readable at the size it was drawn. It opens there on a phone, and in a
 * window near that size or larger it fills the window instead. A picture fills the window when
 * that is half as large again as it was on the page, and opens at twice its size on the page
 * when it is not. A picture stays within its own pixels until the reader zooms past them.
 * Zooming out stops where the whole visual shows.
 */
export function zoomFor(natural: Natural, room: Room): Zoom {
  const reach = natural.width * (natural.vector ? 4 : 2);
  if (room.width <= 0 || room.height <= 0) {
    return { width: natural.width, min: natural.width, max: reach };
  }
  const whole = Math.min(room.width, (room.height * natural.width) / natural.height);
  const width = natural.vector
    ? drawingWidth(natural.width, whole)
    : pictureWidth(natural.width, whole, room.shown);
  return { width, min: Math.min(whole, width), max: Math.max(reach, width) };
}

function drawingWidth(drawn: number, whole: number): number {
  return whole >= drawn * 0.75 ? Math.min(whole, drawn * 3) : drawn;
}

function pictureWidth(pixels: number, whole: number, shown: number): number {
  const fills = Math.min(whole, pixels);
  return fills >= shown * 1.5 ? fills : Math.min(pixels, Math.max(fills, shown * 2));
}

/** One step larger or smaller, kept inside the limits. */
export function zoomStep(zoom: Zoom, direction: 1 | -1): Zoom {
  const next = direction > 0 ? zoom.width * STEP : zoom.width / STEP;
  return { ...zoom, width: Math.min(zoom.max, Math.max(zoom.min, next)) };
}

/** A plain number of pixels from an attribute such as `width="320"`, or nothing. */
function pixels(value: string | null): number {
  return value && /^\d+(\.\d+)?(px)?$/.test(value.trim()) ? parseFloat(value) : 0;
}

/**
 * The size a drawing or diagram states. A stated width wins over the viewBox. One with a size
 * and no viewBox is given the viewBox that makes it scale.
 */
function drawingSize(svg: Element): Natural | null {
  const width = pixels(svg.getAttribute("width"));
  const height = pixels(svg.getAttribute("height"));
  const box = (svg.getAttribute("viewBox") ?? "")
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  if (box.length === 4 && box[2] > 0 && box[3] > 0) {
    const shown = width || box[2];
    return { width: shown, height: (shown * box[3]) / box[2], vector: true };
  }
  if (width > 0 && height > 0) {
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
    return { width, height, vector: true };
  }
  const drawn = svg.getBoundingClientRect();
  return drawn.width > 0 && drawn.height > 0
    ? { width: drawn.width, height: drawn.height, vector: true }
    : null;
}

/** The natural size of the picture, drawing or diagram inside `stage`, once it is known. */
export function naturalSize(stage: Element): Natural | null {
  const img = stage.querySelector("img");
  if (img) {
    return img.naturalWidth > 0
      ? { width: img.naturalWidth, height: img.naturalHeight, vector: false }
      : null;
  }
  const svg = stage.querySelector("svg");
  return svg ? drawingSize(svg) : null;
}
