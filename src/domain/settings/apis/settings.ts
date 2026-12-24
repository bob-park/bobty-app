import type { LocalePref, NotificationPermission, ThemePref } from '@/domain/settings/apis/settings.dto';
import call from '@/shared/api';
import type { Overrides } from '@/utils/shortcuts';

export async function getTheme() {
  return call<ThemePref>('get_theme');
}

export async function setTheme(theme: ThemePref) {
  return call<ThemePref>('set_theme', { theme });
}

export async function getAutoUpdate() {
  return call<boolean>('get_auto_update');
}

export async function setAutoUpdate(enabled: boolean) {
  return call<boolean>('set_auto_update', { enabled });
}

export async function getPortForwarding() {
  return call<boolean>('get_port_forwarding');
}

export async function setPortForwarding(enabled: boolean) {
  return call<boolean>('set_port_forwarding', { enabled });
}

export async function getLocale() {
  return call<LocalePref>('get_locale');
}

export async function setLocale(locale: LocalePref) {
  return call<LocalePref>('set_locale', { locale });
}

export async function getAutostart() {
  return call<boolean>('get_autostart');
}

export async function setAutostart(enabled: boolean) {
  return call<boolean>('set_autostart', { enabled });
}

/** `null` where the system has no such permission (Windows). */
export async function getNotificationPermission() {
  return call<NotificationPermission | null>('get_notification_permission');
}

/** Lets the system ask or, after a refusal, opens its settings. Ends with the state after it. */
export async function requestNotificationPermission() {
  return call<NotificationPermission | null>('request_notification_permission');
}

export async function getShortcuts() {
  return call<Overrides>('get_shortcuts');
}

export async function setShortcuts(shortcuts: Overrides) {
  return call<Overrides>('set_shortcuts', { shortcuts });
}
