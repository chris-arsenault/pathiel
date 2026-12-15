import {
  useCallback,
  useContext,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Maximize2, X, ZoomIn, ZoomOut } from "lucide-react";
import { FigureContext, type FigureName } from "./blockContext";
import { naturalSize, zoomFor, zoomStep, type Zoom } from "./zoom";

/** The viewer's padding round the visual, matching `.viewer-area` in the stylesheet. */
const PAD = 16;

/** A visual as sanitised markup, or as elements. */
type Visual = { html?: string; children?: ReactNode };

function visualProps({ html, children }: Visual) {
  return html === undefined ? { children } : { dangerouslySetInnerHTML: { __html: html } };
}

/** The text settings a drawing's labels take from the page around it. */
const TYPE = [
  "fontFamily",
  "fontSize",
  "fontStyle",
  "fontWeight",
  "letterSpacing",
  "color",
] as const;
type Type = Partial<Record<(typeof TYPE)[number], string>>;

/** What the visual brings from the page: its text settings, and how wide it was there. */
type Held = { type: Type; shown: number };

type Point = { x: number; y: number };

/** Dresses the stage in the page's type and sizes the visual for the room the viewer has. */
function fitted(stage: HTMLElement, area: HTMLElement, held: Held): Zoom | null {
  Object.assign(stage.style, held.type);
  const natural = naturalSize(stage);
  const room = {
    width: area.clientWidth - 2 * PAD,
    height: area.clientHeight - 2 * PAD,
    shown: held.shown,
  };
  return natural ? zoomFor(natural, room) : null;
}

/** Where the middle of the view will be once the visual is `ratio` times as wide. */
function centreAfter(area: HTMLElement, ratio: number): Point {
  return {
    x: (area.scrollLeft + area.clientWidth / 2) * ratio,
    y: (area.scrollTop + area.clientHeight / 2) * ratio,
  };
}

function scrollToCentre(area: HTMLElement, at: Point): void {
  area.scrollLeft = at.x - area.clientWidth / 2;
  area.scrollTop = at.y - area.clientHeight / 2;
}

/**
 * Where a visual larger than the window is first seen from: its top, and the left of a wide
 * one, which reads across, or the middle of a tall one, which reads down from a centred start.
 */
function scrollToStart(area: HTMLElement, stage: HTMLElement): void {
  const tall = stage.offsetHeight > stage.offsetWidth;
  area.scrollTop = 0;
  area.scrollLeft = tall ? (area.scrollWidth - area.clientWidth) / 2 : 0;
}

function setWidth(stage: HTMLElement, zoom: Zoom): void {
  stage.style.width = `${zoom.width}px`;
}

/**
 * The viewer's working parts: it opens itself, sizes the visual for the window, and steps the
 * visual larger and smaller with the middle of the view kept in place.
 */
function useStage(held: Held) {
  const dialog = useRef<HTMLDialogElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const place = useRef<Point | "start" | null>(null);
  const [zoom, setZoom] = useState<Zoom | null>(null);

  useLayoutEffect(() => {
    const el = dialog.current;
    // Opened once: a second run of this effect must find it open and leave it so.
    if (el && !el.open) {
      el.showModal();
    }
    const measure = () => {
      if (area.current && stage.current) {
        place.current = "start";
        setZoom(fitted(stage.current, area.current, held));
      }
    };
    measure();
    // A picture states its size once it has loaded; a turned phone changes the room.
    const img = stage.current?.querySelector("img");
    img?.addEventListener("load", measure);
    window.addEventListener("resize", measure);
    return () => {
      img?.removeEventListener("load", measure);
      window.removeEventListener("resize", measure);
    };
  }, [held]);

  useLayoutEffect(() => {
    // Nothing is placed until the visual has its size.
    if (!area.current || !stage.current || !zoom) {
      return;
    }
    setWidth(stage.current, zoom);
    if (place.current === "start") {
      scrollToStart(area.current, stage.current);
    } else if (place.current) {
      scrollToCentre(area.current, place.current);
    }
    place.current = null;
  }, [zoom]);

  const step = useCallback(
    (direction: 1 | -1) => {
      if (zoom && area.current) {
        const next = zoomStep(zoom, direction);
        place.current = centreAfter(area.current, next.width / zoom.width);
        setZoom(next);
      }
    },
    [zoom]
  );
  const zoomOut = useCallback(() => step(-1), [step]);
  const zoomIn = useCallback(() => step(1), [step]);
  const close = useCallback(() => dialog.current?.close(), []);
  return {
    dialog,
    area,
    stage,
    close,
    zoomOut: zoom && zoom.width > zoom.min + 0.5 ? zoomOut : undefined,
    zoomIn: zoom && zoom.width < zoom.max - 0.5 ? zoomIn : undefined,
  };
}

/**
 * The visual on its own, as large as the window allows: opened at a readable size, moved by
 * scrolling, and made larger or smaller with the buttons. Escape and Close leave it.
 */
function Viewer({
  caption,
  visual,
  held,
  onClose,
}: {
  caption: ReactNode;
  visual: Visual;
  held: Held;
  onClose: () => void;
}) {
  const { dialog, area, stage, close, zoomOut, zoomIn } = useStage(held);
  const titleId = useId();

  return (
    <dialog ref={dialog} className="viewer" aria-labelledby={titleId} onClose={onClose}>
      <header className="viewer-bar">
        <span className="viewer-title" id={titleId}>
          {caption}
        </span>
        <button
          type="button"
          className="icon-button"
          aria-label="Zoom out"
          disabled={!zoomOut}
          onClick={zoomOut}
        >
          <ZoomOut size={18} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label="Zoom in"
          disabled={!zoomIn}
          onClick={zoomIn}
        >
          <ZoomIn size={18} aria-hidden="true" />
        </button>
        {/* eslint-disable-next-line jsx-a11y/no-autofocus -- a dialog puts focus on its way out */}
        <button type="button" className="icon-button" aria-label="Close" autoFocus onClick={close}>
          <X size={18} aria-hidden="true" />
        </button>
      </header>
      <div className="viewer-area" ref={area}>
        <div className="viewer-stage" ref={stage} {...visualProps(visual)} />
      </div>
    </dialog>
  );
}

/** The controls that give a press on anything inside them a meaning of their own. */
const CLAIMS_PRESS = "a, button, label, summary";

/**
 * A click that means "open this": the main button, no modifier, no text just selected, and no
 * control around the visual, such as an answer choice, that the press belongs to. There the
 * button in the visual's corner is the way in.
 */
function plainPress(e: MouseEvent): boolean {
  const modified = e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey;
  const claimed = e.currentTarget.closest(CLAIMS_PRESS) !== null;
  return !modified && !claimed && !window.getSelection()?.toString();
}

/**
 * Keeps the visual's space on the page, and reads what it takes to the viewer: the text settings
 * its labels are set in, and its width.
 */
function hold(frame: HTMLElement): Held {
  const box = frame.getBoundingClientRect();
  const visual = frame.querySelector(".zoom-content :is(svg, img)");
  const shown = visual?.getBoundingClientRect().width ?? box.width;
  const style = getComputedStyle(frame);
  frame.style.minWidth = `${box.width}px`;
  frame.style.minHeight = `${box.height}px`;
  return { type: Object.fromEntries(TYPE.map((name) => [name, style[name]])), shown };
}

function release(frame: HTMLElement): void {
  frame.style.minWidth = "";
  frame.style.minHeight = "";
}

/**
 * Whether the viewer has the visual, and what the visual took along. While it does, the page
 * keeps the visual's space, so nothing moves under the viewer.
 */
function useViewer() {
  const frame = useRef<HTMLDivElement & HTMLSpanElement>(null);
  const [held, setHeld] = useState<Held | null>(null);
  const open = useCallback(() => {
    if (frame.current) {
      setHeld(hold(frame.current));
    }
  }, []);
  const close = useCallback(() => {
    if (frame.current) {
      release(frame.current);
    }
    setHeld(null);
  }, []);
  return { frame, held, open, close };
}

/** What the button and the viewer call the visual: its figure's name, or its own. */
function naming(figure: FigureName | null, kind: string, title?: string) {
  return figure
    ? { label: figure.label, caption: figure.caption }
    : { label: kind, caption: title || kind.charAt(0).toUpperCase() + kind.slice(1) };
}

/**
 * An image, drawing or diagram the reader can enlarge. A tap or click on it opens it in the
 * viewer; the button in its corner does the same for the keyboard and for screen readers.
 */
export function Enlargeable({
  kind,
  title,
  className = "",
  inline = false,
  ready = true,
  html,
  children,
}: Visual & {
  /** What the visual is, in a word: "diagram", "drawing" or "image". */
  kind: string;
  /** What the viewer calls a visual no figure names: a picture's description. */
  title?: string;
  className?: string;
  /** Inside a line of text, as a picture is. */
  inline?: boolean;
  /** Whether there is anything to enlarge yet. A picture has nothing until it has loaded. */
  ready?: boolean;
}) {
  const { label, caption } = naming(useContext(FigureContext), kind, title);
  const { frame, held, open, close } = useViewer();
  const visual = useMemo(() => ({ html, children }), [html, children]);
  // A pointer shortcut for the button beside the visual, which is the control itself.
  const onPress = useCallback(
    (e: MouseEvent) => {
      if (ready && plainPress(e)) {
        open();
      }
    },
    [ready, open]
  );

  const Tag = inline ? "span" : "div";
  const waiting = ready ? "" : " zoom-waiting";
  return (
    <Tag ref={frame} className={`zoomable${waiting} ${className}`.trim()}>
      {!held && <Tag className="zoom-content" onClick={onPress} {...visualProps(visual)} />}
      {ready && (
        <button type="button" className="zoom-open" aria-label={`Enlarge ${label}`} onClick={open}>
          <Maximize2 size={13} aria-hidden="true" />
        </button>
      )}
      {held &&
        createPortal(
          <Viewer caption={caption} visual={visual} held={held} onClose={close} />,
          document.body
        )}
    </Tag>
  );
}
