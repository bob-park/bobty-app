export interface SidebarLimits {
  min: number;
  initial: number;
  max: number;
}

/** A sidebar's width in pixels. `NaN` and 0, e.g. from an empty setting, give the initial one. */
export const sidebarWidth = ({ min, initial, max }: SidebarLimits, width: number) =>
  Math.min(max, Math.max(min, Math.round(width || initial)));
