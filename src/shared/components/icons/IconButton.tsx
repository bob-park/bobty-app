import cx from 'classnames';

import type { IconName } from './Icon';
import Icon from './Icon';

type IconButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & { icon: IconName; label: string };

/** Icon-only button. `label` is its accessible name and tooltip. */
export default function IconButton({ icon, label, className, ...props }: IconButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...props}
      className={cx(
        'enabled:hover:bg-subtle grid size-7.5 flex-none cursor-pointer place-items-center rounded-lg enabled:active:scale-92 disabled:cursor-default disabled:opacity-50',
        className,
      )}
    >
      <Icon name={icon} />
    </button>
  );
}
