/** Small stroke icons (20×20). */
import type { JSX } from "preact";
import type { ToolId } from "../app/editor";

const paths: Record<string, JSX.Element> = {
  move: (
    <>
      <path d="M10 2v16M2 10h16" />
      <path d="M10 2l-2.5 2.5M10 2l2.5 2.5M10 18l-2.5-2.5M10 18l2.5-2.5M2 10l2.5-2.5M2 10l2.5 2.5M18 10l-2.5-2.5M18 10l-2.5 2.5" />
    </>
  ),
  scissors: (
    <>
      <circle cx="5.5" cy="14.5" r="2.5" />
      <circle cx="14.5" cy="14.5" r="2.5" />
      <path d="M7.3 12.7L15 3M12.7 12.7L5 3" />
    </>
  ),
  brush: (
    <>
      <path d="M17 3l-7.5 7.5" />
      <path d="M9.5 10.5c-2 0-3.5 1.5-3.5 3.5 0 1.2-.8 2.2-2 2.5 1.2.8 2.6 1 4 1 2.5 0 3.5-1.8 3.5-3.5 0-1.5-.8-2.6-2-3.5z" />
    </>
  ),
  eraser: (
    <>
      <path d="M3 13l7.5-7.5 6 6L12 16H6z" />
      <path d="M7.5 8.5l6 6M6 16h11" />
    </>
  ),
  text: <path d="M4 4h12M10 4v13M7.5 17h5" />,
  crop: <path d="M5 2v13h13M2 5h13v13" />,
  eyedropper: (
    <>
      <path d="M13 3.5l3.5 3.5-2 2-3.5-3.5z" />
      <path d="M11.5 7L4 14.5V16h1.5L13 8.5" />
    </>
  ),
  eye: (
    <>
      <path d="M2 10s3-5.5 8-5.5S18 10 18 10s-3 5.5-8 5.5S2 10 2 10z" />
      <circle cx="10" cy="10" r="2.5" />
    </>
  ),
  eyeOff: (
    <>
      <path d="M2 10s3-5.5 8-5.5S18 10 18 10s-3 5.5-8 5.5S2 10 2 10z" opacity="0.35" />
      <path d="M3 17L17 3" />
    </>
  ),
  duplicate: (
    <>
      <rect x="6.5" y="6.5" width="10" height="10" rx="1.5" />
      <path d="M13.5 6.5V4.5a1 1 0 00-1-1h-8a1 1 0 00-1 1v8a1 1 0 001 1h2" />
    </>
  ),
  trash: <path d="M4 5.5h12M8 5.5V3.5h4v2M5.5 5.5l.8 11h7.4l.8-11M8.5 8.5v5.5M11.5 8.5v5.5" />,
  flipH: <path d="M10 2v16M7.5 5L3 15h4.5zM12.5 5L17 15h-4.5z" />,
  flipV: <path d="M2 10h16M5 7.5L15 3v4.5zM5 12.5L15 17v-4.5z" />,
  grid: <path d="M3 3h14v14H3zM7.7 3v14M12.3 3v14M3 7.7h14M3 12.3h14" />,
  reset: <path d="M4 10a6 6 0 106-6H6.5M6.5 1.5L4 4l2.5 2.5" />,
  plus: <path d="M10 4v12M4 10h12" />,
  newCanvas: <path d="M4 3h8l4 4v10H4zM12 3v4h4M10 9.5v5M7.5 12h5" />,
  alignLeft: <path d="M3 5h14M3 9h9M3 13h14M3 17h9" />,
  alignCenter: <path d="M3 5h14M5.5 9h9M3 13h14M5.5 17h9" />,
  alignRight: <path d="M3 5h14M8 9h9M3 13h14M8 17h9" />,
  refresh: <path d="M16 10a6 6 0 11-1.8-4.3M16 3v3.5h-3.5" />,
};

export function Icon({ name, title }: { name: ToolId | keyof typeof paths; title?: string }) {
  return (
    <svg
      class="icon"
      viewBox="0 0 20 20"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      stroke-width="1.6"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden={title ? undefined : "true"}
    >
      {title && <title>{title}</title>}
      {paths[name]}
    </svg>
  );
}
