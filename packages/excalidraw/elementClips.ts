import type { ExcalidrawElement } from "@excalidraw/element/types";

import type { ElementClip, ElementClips } from "./types";

/** Validate and copy before publishing, so a rejected snapshot changes nothing. */
export const copyElementClips = (clips: ElementClips | null): ElementClips => {
  const copy = new Map<string, ElementClip>();
  for (const [id, clip] of clips ?? []) {
    const { x, y, width, height, radius } = clip;
    if (
      ![x, y, width, height].every(Number.isFinite) ||
      width < 0 ||
      height < 0 ||
      (radius !== undefined && (!Number.isFinite(radius) || radius < 0))
    ) {
      throw new TypeError(
        `Clip area for ${id} must be finite, with no negative size or radius`,
      );
    }
    copy.set(id, {
      x,
      y,
      width,
      height,
      ...(radius ? { radius } : {}),
    });
  }
  return copy;
};

/** A bound label is clipped with its container. */
export const getElementClip = (
  element: ExcalidrawElement,
  clips: ElementClips | undefined,
): ElementClip | undefined => {
  if (!clips?.size) {
    return undefined;
  }
  return (
    clips.get(element.id) ??
    ("containerId" in element && element.containerId
      ? clips.get(element.containerId)
      : undefined)
  );
};

export const isPointInElementClip = (
  x: number,
  y: number,
  clip: ElementClip,
) => {
  const right = clip.x + clip.width;
  const bottom = clip.y + clip.height;
  if (x < clip.x || x > right || y < clip.y || y > bottom) {
    return false;
  }
  const radius = Math.min(clip.radius ?? 0, clip.width / 2, clip.height / 2);
  if (!radius) {
    return true;
  }
  const cornerX =
    x < clip.x + radius
      ? clip.x + radius
      : x > right - radius
      ? right - radius
      : x;
  const cornerY =
    y < clip.y + radius
      ? clip.y + radius
      : y > bottom - radius
      ? bottom - radius
      : y;
  return Math.hypot(x - cornerX, y - cornerY) <= radius;
};
