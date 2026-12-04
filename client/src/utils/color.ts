/** A color at a given opacity. Works for hex and for "rgb(var(--x))" tokens alike. */
export const tint = (color: string, percent: number) => `color-mix(in srgb, ${color} ${percent}%, transparent)`;

/** A theme token as a CSS color, e.g. token("st-todo") -> rgb(var(--st-todo)). */
export const token = (name: string) => `rgb(var(--${name}))`;
