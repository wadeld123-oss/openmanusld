/** The desktop app serves its own page on the first of these that is free; each has its own page storage. */
export const DESKTOP_PORTS = Object.freeze([8799, 18799, 28799]);
/** A developer's build serves on a port clear of the shipping app's, so a bare launch never fights it for a page. */
export const DEV_DESKTOP_PORTS = Object.freeze([28799]);

/**
 * The ports `main.mjs` tries, in order. A developer's build that must stay clear of the shipping app's installs sets
 * OMB_DESKTOP_PORT to one spare port and tries that alone; without it, its own dev port when `dev` is set, else the
 * desktop ports above, unchanged.
 */
export function desktopPorts(env = process.env, { dev = false } = {}) {
  const override = env?.OMB_DESKTOP_PORT;
  return override ? [Number(override)] : dev ? DEV_DESKTOP_PORTS : DESKTOP_PORTS;
}
