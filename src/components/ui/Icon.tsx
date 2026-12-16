import type { Component, JSX } from 'solid-js';
import { createMemo, splitProps } from 'solid-js';
import sprite from '../../icons/strafe-solid.svg?url';
import { resolveIconName } from '../../icons/resolve';
import type { IconName } from '../../icons/catalog';
export type { IconName } from '../../icons/catalog';

interface IconProps extends JSX.SvgSVGAttributes<SVGSVGElement> {
  /** Semantic pack name. Shared/saved icon strings remain compatible through class. */
  name?: IconName;
  /** Existing class-based callers are supported while their stored names stay compatible. */
  class?: string;
  title?: string;
}

/** One filled SVG pack, on one square grid. Size follows text or explicit size-* classes. */
export const Icon: Component<IconProps> = (props) => {
  const [local, rest] = splitProps(props, ['name', 'class', 'title', 'aria-label', 'aria-hidden']);
  const name = createMemo(() => resolveIconName(local.name ?? local.class ?? ''));
  return (
    <svg
      viewBox="0 0 24 24"
      class={`strafe-icon ${local.class ?? ''}`}
      aria-label={local['aria-label']}
      aria-hidden={local['aria-hidden'] ?? (local['aria-label'] ? undefined : true)}
      role={local['aria-label'] ? 'img' : undefined}
      data-icon={name()}
      {...{ title: local.title }}
      {...rest}
    >
      <use href={`${sprite}#${name()}`} />
    </svg>
  );
};
