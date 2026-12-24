import { useEffect, useRef, useState } from 'react';

import type { SecretInput } from '@/domain/vault/apis/hosts.dto';
import type { AppError } from '@/shared/api/common.dto';
import TextArea from '@/shared/components/form/TextArea';
import TextField from '@/shared/components/form/TextField';
import { useStore } from '@/shared/store/rootStore';
import { secretInput } from '@/utils/passwordInput';

/** A fixed count, so the dots don't tell the length. */
const DOTS = '••••••••';

interface SavedSecretFieldProps {
  label: string;
  hint?: string;
  error?: string;
  multiline?: boolean;
  /** Something is stored. Without it the field is a plain secret input. */
  hasSaved: boolean;
  load: () => Promise<string | null>;
  value: SecretInput;
  onChange: (value: SecretInput) => void;
  ref?: React.Ref<HTMLInputElement>;
}

/** A secret input that loads the stored value when the user enters it or shows it, and holds it only while mounted. */
export default function SavedSecretField({
  label,
  hint,
  error,
  multiline,
  hasSaved,
  load,
  value,
  onChange,
  ref,
}: SavedSecretFieldProps) {
  // ref
  const isMounted = useRef(true);
  const isLoading = useRef(false);

  // state
  const [loaded, setLoaded] = useState<string>();
  // A new key per failure: the remounted field is hidden again, and its show button loads again.
  const [failures, setFailures] = useState(0);

  // store
  const showError = useStore((s) => s.showError);

  // useEffect
  useEffect(() => {
    isMounted.current = true;

    return () => {
      isMounted.current = false;
    };
  }, []);

  // handle
  const isHidden = hasSaved && value.action === 'keep' && loaded === undefined;
  const text = isHidden ? DOTS : value.action === 'set' ? value.value : (loaded ?? '');
  const handleLoad = () => {
    if (!isHidden || isLoading.current) {
      return;
    }

    isLoading.current = true;
    load().then(
      (saved) => {
        isLoading.current = false;

        if (isMounted.current) {
          setLoaded(saved ?? '');
        }
      },
      (failure: AppError) => {
        isLoading.current = false;

        if (isMounted.current) {
          showError(failure);
          setFailures((count) => count + 1);
        }
      },
    );
  };
  const handleChange = (typed: string) => onChange(secretInput(hasSaved ? loaded : undefined, typed));
  const shared = {
    secret: true,
    label,
    hint,
    error,
    value: text,
    readOnly: isHidden,
    onFocus: handleLoad,
    onShow: handleLoad,
    onChange: handleChange,
  };

  return multiline ? <TextArea key={failures} {...shared} /> : <TextField key={failures} {...shared} ref={ref} />;
}
