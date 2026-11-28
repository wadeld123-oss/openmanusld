/** The desktop app serves its own page on the first of these that is free; each has its own page storage. */
export declare const DESKTOP_PORTS: readonly number[];
/** A developer's build serves on a port clear of the shipping app's, so a bare launch never fights it for a page. */
export declare const DEV_DESKTOP_PORTS: readonly number[];
/** The ports main tries, in order: OMB_DESKTOP_PORT alone when set, else DEV_DESKTOP_PORTS when `dev`, else DESKTOP_PORTS. */
export declare function desktopPorts(env?: Record<string, string | undefined>, options?: { dev?: boolean }): readonly number[];
