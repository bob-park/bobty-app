import cx from 'classnames';

import type { IconName } from './Icon';
import Icon from './Icon';

type IconButtonProps = Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'title'> & {
  icon: IconName;
  label: string;
  /** Says more than the label, e.g. why the button is off. */
  tip?: string;
};

/**
 * Icon-only button. `label` is its accessible name and tooltip. A disabled one stays focusable
 * (`aria-disabled`), because a real `disabled` button shows no tooltip.
 */
export default function IconButton({ icon, label, tip, disabled, className, onClick, ...props }: IconButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-description={tip}
      data-tip={tip ?? label}
      aria-disabled={disabled}
      {...props}
      className={cx(
        'not-aria-disabled:hover:bg-subtle grid size-7.5 flex-none cursor-pointer place-items-center rounded-lg not-aria-disabled:active:scale-92 aria-disabled:cursor-default aria-disabled:opacity-50',
        className,
      )}
      // Also keeps a submit button from sending its form.
      onClick={disabled ? (e) => e.preventDefault() : onClick}
    >
      <Icon name={icon} />
    </button>
  );
}
