import { useState } from 'react';

/** `useState` for a view choice kept in this window's localStorage. */
export default function useStoredState<T extends string>(key: string, options: readonly T[]) {
  // state
  const [value, setValue] = useState<T>(() => options.find((o) => o === localStorage.getItem(key)) ?? options[0]);

  // handle
  const handleChange = (next: T) => {
    localStorage.setItem(key, next);
    setValue(next);
  };

  return [value, handleChange] as const;
}
