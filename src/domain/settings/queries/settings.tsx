import { useEffect } from 'react';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  getAutoUpdate,
  getAutostart,
  getLocale,
  getNotificationPermission,
  getPortForwarding,
  getShortcuts,
  getTheme,
  requestNotificationPermission,
  setAutoUpdate,
  setAutostart,
  setLocale,
  setPortForwarding,
  setShortcuts,
  setTheme,
} from '@/domain/settings/apis/settings';
import type { LocalePref, NotificationPermission, ThemePref } from '@/domain/settings/apis/settings.dto';
import type { AppError } from '@/shared/api/common.dto';
import type { QueryMutationHandle } from '@/shared/queries';
import { platform } from '@/utils/platform';
import type { Overrides } from '@/utils/shortcuts';
import { resolveShortcuts } from '@/utils/shortcuts';

import { listen } from '@tauri-apps/api/event';

export const THEME_QUERY_KEY = ['settings', 'theme'];
export const LOCALE_QUERY_KEY = ['settings', 'locale'];
export const SHORTCUTS_QUERY_KEY = ['settings', 'shortcuts'];

const NO_OVERRIDES: Overrides = {};

export function useThemePref() {
  const { data, isLoading } = useQuery<ThemePref>({
    queryKey: THEME_QUERY_KEY,
    queryFn: getTheme,
  });

  return { theme: data ?? 'system', isLoading };
}

export function useThemeUpdate({ onSuccess, onError }: QueryMutationHandle<ThemePref> = {}) {
  const queryClient = useQueryClient();

  const { mutate, isPending } = useMutation<ThemePref, AppError, ThemePref>({
    mutationKey: ['settings', 'theme', 'update'],
    mutationFn: setTheme,
    onSuccess: (data) => {
      queryClient.setQueryData(THEME_QUERY_KEY, data);

      onSuccess?.(data);
    },
    onError: (err) => {
      onError?.(err);
    },
  });

  return { updateTheme: mutate, isLoading: isPending };
}

export function useAutoUpdate() {
  const { data, isLoading } = useQuery<boolean>({
    queryKey: ['settings', 'autoUpdate'],
    queryFn: getAutoUpdate,
  });

  return { autoUpdate: data ?? true, isLoading };
}

export function useAutoUpdateUpdate({ onSuccess, onError }: QueryMutationHandle<boolean> = {}) {
  const queryClient = useQueryClient();

  const { mutate, isPending } = useMutation<boolean, AppError, boolean>({
    mutationKey: ['settings', 'autoUpdate', 'update'],
    mutationFn: setAutoUpdate,
    onSuccess: (data) => {
      queryClient.setQueryData(['settings', 'autoUpdate'], data);

      onSuccess?.(data);
    },
    onError: (err) => {
      onError?.(err);
    },
  });

  return { updateAutoUpdate: mutate, isLoading: isPending };
}

const PORT_FORWARDING_QUERY_KEY = ['settings', 'portForwarding'];

export function usePortForwarding() {
  const { data } = useQuery<boolean>({
    queryKey: PORT_FORWARDING_QUERY_KEY,
    queryFn: getPortForwarding,
  });

  return { portForwarding: data ?? true };
}

/** Follows the switch in the other window. Mount once. */
export function usePortForwardingListener() {
  const queryClient = useQueryClient();

  useEffect(() => {
    const unlisten = listen<boolean>('settings://port-forwarding-changed', ({ payload }) =>
      queryClient.setQueryData(PORT_FORWARDING_QUERY_KEY, payload),
    );

    return () => {
      void unlisten.then((fn) => fn());
    };
  }, [queryClient]);
}

export function usePortForwardingUpdate() {
  const queryClient = useQueryClient();

  const { mutate, isPending } = useMutation<boolean, AppError, boolean>({
    mutationKey: ['settings', 'portForwarding', 'update'],
    mutationFn: setPortForwarding,
    onSuccess: (data) => {
      queryClient.setQueryData(PORT_FORWARDING_QUERY_KEY, data);
    },
  });

  return { updatePortForwarding: mutate, isLoading: isPending };
}

export function useLocalePref() {
  const { data, isLoading } = useQuery<LocalePref>({
    queryKey: LOCALE_QUERY_KEY,
    queryFn: getLocale,
  });

  return { locale: data ?? 'system', isLoading };
}

export function useLocaleUpdate({ onSuccess, onError }: QueryMutationHandle<LocalePref> = {}) {
  const queryClient = useQueryClient();

  const { mutate, isPending } = useMutation<LocalePref, AppError, LocalePref>({
    mutationKey: ['settings', 'locale', 'update'],
    mutationFn: setLocale,
    onSuccess: (data) => {
      queryClient.setQueryData(LOCALE_QUERY_KEY, data);

      onSuccess?.(data);
    },
    onError: (err) => {
      onError?.(err);
    },
  });

  return { updateLocale: mutate, isLoading: isPending };
}

export function useAutostart() {
  const { data, isLoading } = useQuery<boolean>({
    queryKey: ['settings', 'autostart'],
    queryFn: getAutostart,
  });

  return { autostart: data ?? false, isLoading };
}

export function useAutostartUpdate({ onSuccess, onError }: QueryMutationHandle<boolean> = {}) {
  const queryClient = useQueryClient();

  const { mutate, isPending } = useMutation<boolean, AppError, boolean>({
    mutationKey: ['settings', 'autostart', 'update'],
    mutationFn: setAutostart,
    onSuccess: (data) => {
      queryClient.setQueryData(['settings', 'autostart'], data);

      onSuccess?.(data);
    },
    onError: (err) => {
      onError?.(err);
    },
  });

  return { updateAutostart: mutate, isLoading: isPending };
}

const NOTIFICATION_PERMISSION_QUERY_KEY = ['settings', 'notificationPermission'];

export function useNotificationPermission() {
  const { data, refetch } = useQuery<NotificationPermission | null>({
    queryKey: NOTIFICATION_PERMISSION_QUERY_KEY,
    queryFn: getNotificationPermission,
    staleTime: 0,
  });

  // It changes in the system's settings, so look again when the user comes back from there.
  useEffect(() => {
    const handleFocus = () => {
      void refetch();
    };

    window.addEventListener('focus', handleFocus);

    return () => window.removeEventListener('focus', handleFocus);
  }, [refetch]);

  return { permission: data ?? undefined };
}

export function useNotificationPermissionRequest() {
  const queryClient = useQueryClient();

  const { mutate, isPending } = useMutation<NotificationPermission | null, AppError>({
    mutationKey: ['settings', 'notificationPermission', 'request'],
    mutationFn: requestNotificationPermission,
    onSuccess: (data) => {
      queryClient.setQueryData(NOTIFICATION_PERMISSION_QUERY_KEY, data);
    },
  });

  return { requestPermission: mutate, isLoading: isPending };
}

export function useShortcutPrefs() {
  const { data, isLoading } = useQuery<Overrides>({
    queryKey: SHORTCUTS_QUERY_KEY,
    queryFn: getShortcuts,
  });
  const overrides = data ?? NO_OVERRIDES;

  return { overrides, shortcuts: resolveShortcuts(platform, overrides), isLoading };
}

export function useShortcutsUpdate({ onSuccess, onError }: QueryMutationHandle<Overrides> = {}) {
  const queryClient = useQueryClient();

  const { mutate, isPending } = useMutation<Overrides, AppError, Overrides>({
    mutationKey: ['settings', 'shortcuts', 'update'],
    mutationFn: setShortcuts,
    onSuccess: (data) => {
      queryClient.setQueryData(SHORTCUTS_QUERY_KEY, data);

      onSuccess?.(data);
    },
    onError: (err) => {
      onError?.(err);
    },
  });

  return { updateShortcuts: mutate, isLoading: isPending };
}
