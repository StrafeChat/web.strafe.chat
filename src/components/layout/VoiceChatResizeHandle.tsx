import type { Component } from 'solid-js';
import { t } from '../../i18n';
import { createPanelWidth, PanelResizeHandle } from './PanelResizeHandle';

const panel = createPanelWidth({ key: 'voiceChatWidth', cssProperty: '--voice-chat-width', default: 416, min: 280, max: 720 });
export const VoiceChatResizeHandle: Component = () => <PanelResizeHandle panel={panel} label={t('voice.resizeChat')} side="start" />;
