import type { IconName } from '@/shared/components/icons/Icon';
import Icon from '@/shared/components/icons/Icon';

import cx from 'classnames';

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'default' | 'primary' | 'danger' | 'ghost';
  icon?: IconName;
};

const VARIANTS = {
  default: 'bg-accent-subtle text-primary enabled:hover:bg-accent-subtle/70',
  primary: 'bg-primary text-primary-content enabled:hover:bg-primary/85',
  danger: 'bg-error/12 text-error enabled:hover:bg-error/20',
  ghost: 'enabled:hover:bg-subtle',
};

/** vee-app `.btn`: tinted background, accent text. */
export default function Button({ variant = 'default', icon, className, children, ...props }: ButtonProps) {
  return (
    <button
      type="button"
      {...props}
      className={cx(
        'cursor-pointer rounded-xl px-3.5 py-2 font-semibold whitespace-nowrap enabled:active:scale-97 disabled:cursor-default disabled:opacity-50',
        icon && 'inline-flex items-center gap-1.5',
        VARIANTS[variant],
        className,
      )}
    >
      {icon && <Icon name={icon} />}
      {children}
    </button>
  );
}
