import type { Component } from 'solid-js';
import { t } from '../../i18n';
import { createPanelWidth, PanelResizeHandle } from './PanelResizeHandle';

/**
 * The room list's width (the PM list and a space's rooms bar share it), dragged from the bar's
 * inner edge as on Discord. Kept per device, like the window it fits: the same account on a
 * phone and a wide monitor wants different widths.
 */
export const ROOMS_BAR_DEFAULT = 240;
export const ROOMS_BAR_MIN = 200;
export const ROOMS_BAR_MAX = 420;
const panel = createPanelWidth({ key: 'roomsBarWidth', cssProperty: '--rooms-bar-width', default: ROOMS_BAR_DEFAULT, min: ROOMS_BAR_MIN, max: ROOMS_BAR_MAX });
export const roomsBarWidth = panel.width;

/** The grip on the room list's inner edge. Render inside the bar (which must be `relative`). */
export const RoomsBarResizeHandle: Component = () => <PanelResizeHandle panel={panel} label={t('nav.resizeRooms')} side="end" roomsBar />;
