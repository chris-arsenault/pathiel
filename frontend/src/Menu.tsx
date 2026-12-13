import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from "react";
import { ChevronDown, MoreHorizontal } from "lucide-react";

export type MenuItem = {
  label: string;
  onSelect: () => void;
  disabled?: boolean;
  danger?: boolean;
};

function focusItem(menu: HTMLElement | null, delta: number) {
  const items = Array.from(
    menu?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? []
  );
  if (items.length === 0) {
    return;
  }
  const current = items.indexOf(document.activeElement as HTMLButtonElement);
  const next = current < 0 ? 0 : (current + delta + items.length) % items.length;
  items[next].focus();
}

function useDismiss(open: boolean, root: RefObject<HTMLElement | null>, close: () => void) {
  useEffect(() => {
    if (!open) {
      return undefined;
    }
    const onPointer = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) {
        close();
      }
    };
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [open, root, close]);
}

function TriggerContent({ text }: { text?: string }) {
  return text ? (
    <>
      {text} <ChevronDown size={14} />
    </>
  ) : (
    <MoreHorizontal size={16} />
  );
}

/** Arrow keys move between items; Escape closes and returns focus to the trigger; Tab closes. */
function handleMenuKey(
  e: KeyboardEvent<HTMLDivElement>,
  menu: HTMLElement | null,
  close: () => HTMLElement | null
) {
  if (e.key === "Escape") {
    e.stopPropagation();
    close()?.focus();
  } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    focusItem(menu, e.key === "ArrowDown" ? 1 : -1);
  } else if (e.key === "Tab") {
    close();
  }
}

/** An overflow menu anchored to its button. Owns the keyboard while open; Escape returns focus. */
export function Menu({
  label,
  items,
  align = "end",
  text,
}: {
  label: string;
  items: MenuItem[];
  align?: "start" | "end";
  /** Visible button text; without it the trigger is a compact "more" icon. */
  text?: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const id = useId();
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, rootRef, close);

  useEffect(() => {
    if (open) {
      focusItem(menuRef.current, 0);
    }
  }, [open]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) =>
    handleMenuKey(e, menuRef.current, () => {
      setOpen(false);
      return triggerRef.current;
    });

  return (
    <div className="menu-root" ref={rootRef}>
      <button
        type="button"
        ref={triggerRef}
        className={text ? "btn btn-primary" : "icon-button"}
        aria-label={text ? undefined : label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((v) => !v)}
      >
        <TriggerContent text={text} />
      </button>
      {open && (
        // eslint-disable-next-line jsx-a11y/interactive-supports-focus -- focus moves to the first item
        <div
          id={id}
          ref={menuRef}
          role="menu"
          className={`menu menu-${align}`}
          onKeyDown={onKeyDown}
        >
          {items.map((item) => (
            <button
              type="button"
              role="menuitem"
              key={item.label}
              disabled={item.disabled}
              className={item.danger ? "danger" : ""}
              onClick={() => {
                setOpen(false);
                triggerRef.current?.focus();
                item.onSelect();
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
