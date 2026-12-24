export type ThemePref = 'light' | 'dark' | 'system';

export type LocalePref = 'system' | 'en' | 'ko';

/** `unknown`: not started from an app bundle, like a dev run. */
export type NotificationPermission = 'granted' | 'denied' | 'notAsked' | 'unknown';
