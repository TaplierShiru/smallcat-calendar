import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";

export type PopoverPlacement = "right" | "left" | "bottom" | "top";

export interface PopoverPosition {
  left: number;
  top: number;
  placement: PopoverPlacement;
  arrowOffset: number;
}

export interface PopoverAnchor {
  getBoundingClientRect(): DOMRect;
  isConnected?: boolean;
}

const VIEWPORT_MARGIN = 12;
const ANCHOR_GAP = 14;
const ARROW_SIZE = 12;
const ARROW_INSET = 14;

export function computePopoverPosition(
  anchorRect: DOMRect,
  width: number,
  height: number,
): PopoverPosition {
  const viewportWidth = document.documentElement.clientWidth;
  const viewportHeight = document.documentElement.clientHeight;
  const maxLeft = Math.max(VIEWPORT_MARGIN, viewportWidth - VIEWPORT_MARGIN - width);
  const maxTop = Math.max(VIEWPORT_MARGIN, viewportHeight - VIEWPORT_MARGIN - height);

  const spaces: Record<PopoverPlacement, number> = {
    right: viewportWidth - anchorRect.right - ANCHOR_GAP - VIEWPORT_MARGIN,
    left: anchorRect.left - ANCHOR_GAP - VIEWPORT_MARGIN,
    bottom: viewportHeight - anchorRect.bottom - ANCHOR_GAP - VIEWPORT_MARGIN,
    top: anchorRect.top - ANCHOR_GAP - VIEWPORT_MARGIN,
  };

  let placement: PopoverPlacement;
  if (spaces.right >= width) {
    placement = "right";
  } else if (spaces.left >= width) {
    placement = "left";
  } else if (spaces.bottom >= height) {
    placement = "bottom";
  } else if (spaces.top >= height) {
    placement = "top";
  } else {
    placement = (Object.keys(spaces) as PopoverPlacement[]).sort(
      (a, b) => spaces[b] - spaces[a],
    )[0];
  }

  let left: number;
  let top: number;

  if (placement === "right" || placement === "left") {
    const preferredLeft =
      placement === "right"
        ? anchorRect.right + ANCHOR_GAP
        : anchorRect.left - ANCHOR_GAP - width;
    left = clamp(preferredLeft, VIEWPORT_MARGIN, maxLeft);
    top = clamp(
      anchorRect.top + anchorRect.height / 2 - height / 2,
      VIEWPORT_MARGIN,
      maxTop,
    );
  } else {
    const preferredTop =
      placement === "bottom"
        ? anchorRect.bottom + ANCHOR_GAP
        : anchorRect.top - ANCHOR_GAP - height;
    top = clamp(preferredTop, VIEWPORT_MARGIN, maxTop);
    left = clamp(
      anchorRect.left + anchorRect.width / 2 - width / 2,
      VIEWPORT_MARGIN,
      maxLeft,
    );
  }

  const anchorCenterX = anchorRect.left + anchorRect.width / 2;
  const anchorCenterY = anchorRect.top + anchorRect.height / 2;
  const arrowOffset =
    placement === "right" || placement === "left"
      ? clamp(
          anchorCenterY - top - ARROW_SIZE / 2,
          ARROW_INSET,
          Math.max(ARROW_INSET, height - ARROW_INSET - ARROW_SIZE),
        )
      : clamp(
          anchorCenterX - left - ARROW_SIZE / 2,
          ARROW_INSET,
          Math.max(ARROW_INSET, width - ARROW_INSET - ARROW_SIZE),
        );

  return { left, top, placement, arrowOffset };
}

export function useAnchoredPopover(anchor: PopoverAnchor) {
  const popoverRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<PopoverPosition | null>(null);

  useLayoutEffect(() => {
    const popover = popoverRef.current;
    if (!popover) {
      return;
    }

    const updatePosition = () => {
      if (anchor.isConnected === false) {
        return;
      }

      const next = computePopoverPosition(
        anchor.getBoundingClientRect(),
        popover.offsetWidth,
        popover.offsetHeight,
      );
      setPosition((current) =>
        current &&
        current.left === next.left &&
        current.top === next.top &&
        current.placement === next.placement &&
        current.arrowOffset === next.arrowOffset
          ? current
          : next,
      );
    };

    updatePosition();
    const resizeObserver = new ResizeObserver(updatePosition);
    resizeObserver.observe(popover);
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      resizeObserver.disconnect();
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [anchor]);

  const popoverStyle: CSSProperties = position
    ? { left: position.left, top: position.top }
    : { left: 0, top: 0, visibility: "hidden" };
  const arrowStyle: CSSProperties | undefined = position
    ? position.placement === "left" || position.placement === "right"
      ? { top: position.arrowOffset }
      : { left: position.arrowOffset }
    : undefined;

  return { popoverRef, position, popoverStyle, arrowStyle };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
