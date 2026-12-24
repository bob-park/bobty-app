export const isMac = navigator.userAgent.includes('Mac');

export const platform = isMac ? 'mac' : 'windows';
