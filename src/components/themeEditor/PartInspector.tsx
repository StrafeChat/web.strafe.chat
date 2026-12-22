import type { Component } from 'solid-js';
import { createEffect, createMemo, createSignal, For, on, Show } from 'solid-js';
import {
  IMAGE_POSITIONS,
  declarationsText,
  fillCss,
  filterArg,
  parseDeclarations,
  parseFill,
  parsePaint,
  parseShadow,
  parseSides,
  paintCss,
  shadowCss,
  sidesCss,
  withFilterArg,
  type Declarations,
  type Fill,
  type Paint,
  type Shadow,
} from '../../theme/partStyles';
import type { PartState, ThemePart } from '../../theme/parts';
import { themeImageUrl } from '../../lib/themeImage';
import { t } from '../../i18n';
import {
  EdButton,
  EdNumber,
  EdRow,
  EdSection,
  EdSegment,
  EdSelect,
  EdSides,
  PaintEditor,
  PaintField,
  edTextArea,
} from './editorUi';

interface InspectorProps {
  part: ThemePart;
  state: PartState;
  decls: Declarations;
  /** The real element's computed style, when the part is on screen. */
  live: CSSStyleDeclaration | null;
  /** Characters a picture may still take before the theme is too big. */
  imageBudget: () => number;
  /** `key` groups quick changes to one control into one undo step. */
  onChange: (change: Record<string, string | null>, key: string) => void;
}

const p = (id: string) => t(`themeEditor.props.${id}`);
const px = (v: string | undefined): number | null => {
  const n = parseFloat(v ?? '');
  return Number.isNaN(n) ? null : Math.round(n * 100) / 100;
};

/** Everything a control here writes; what is left over belongs in the "more CSS" box. */
const CONTROLLED: Record<string, readonly string[]> = {
  fill: ['background'],
  text: ['color', 'font-size', 'font-weight', 'font-family', 'font-style', 'text-transform', 'letter-spacing', 'line-height'],
  border: ['border-width', 'border-style', 'border-color', 'border-radius'],
  spacing: ['padding', 'margin', 'gap'],
  effects: ['opacity', 'box-shadow', 'backdrop-filter', 'filter', 'scale', 'transition', 'display'],
};
const FONTS = [
  { id: 'var(--font-sans)', key: 'sans' },
  { id: 'var(--font-brand)', key: 'brand' },
  { id: "Georgia, 'Times New Roman', serif", key: 'serif' },
  { id: 'var(--font-mono)', key: 'mono' },
  { id: "'Comic Sans MS', 'Comic Neue', cursive", key: 'comic' },
];
const WEIGHTS = ['300', '400', '500', '600', '700', '800'];
const BLACK: Paint = { token: '', hex: '#000000', alpha: 40 };
const brand = (alpha: number): Paint => ({ token: '--color-primary', hex: '#000000', alpha });

const SHADOWS: { id: string; css: string }[] = [
  { id: 'none', css: 'none' },
  { id: 'soft', css: shadowCss({ x: 0, y: 4, blur: 14, spread: -4, inset: false, paint: { ...BLACK, alpha: 35 } }) },
  { id: 'deep', css: shadowCss({ x: 0, y: 14, blur: 40, spread: -8, inset: false, paint: { ...BLACK, alpha: 60 } }) },
  { id: 'glow', css: shadowCss({ x: 0, y: 0, blur: 18, spread: 0, inset: false, paint: brand(55) }) },
  { id: 'inset', css: shadowCss({ x: 0, y: 2, blur: 8, spread: 0, inset: true, paint: { ...BLACK, alpha: 45 } }) },
];

const FillEditor: Component<InspectorProps> = (props) => {
  const fill = createMemo(() => parseFill(props.decls.background));
  const set = (f: Fill) => props.onChange({ background: fillCss(f) || null }, 'background');
  const [error, setError] = createSignal('');
  let file: HTMLInputElement | undefined;

  const firstPaint = (): Paint => {
    const f = fill();
    return f.kind === 'color' ? f.paint : f.kind === 'gradient' ? f.stops[0]!.paint : { token: '--color-card', hex: '#000000', alpha: 100 };
  };
  function pickKind(kind: string) {
    setError('');
    if (kind === 'none') set({ kind: 'none' });
    else if (kind === 'color') set({ kind: 'color', paint: firstPaint() });
    else if (kind === 'gradient') {
      set({ kind: 'gradient', shape: 'linear', angle: 160, stops: [{ paint: brand(100), at: 0 }, { paint: firstPaint(), at: 100 }] });
    } else file?.click();
  }
  async function onFile(f: File | undefined) {
    if (!f) return;
    const was = fill();
    const spare = props.imageBudget() + (was.kind === 'image' ? was.url.length : 0);
    const url = await themeImageUrl(f, spare);
    if (!url) {
      setError(t('themeEditor.imageFailed'));
      return;
    }
    setError('');
    const keep = was.kind === 'image' ? was : { kind: 'image' as const, fit: 'cover' as const, position: 'center', dim: { ...BLACK, alpha: 30 } };
    set({ ...keep, url });
  }
  const gradient = () => {
    const f = fill();
    return f.kind === 'gradient' ? f : null;
  };
  const image = () => {
    const f = fill();
    return f.kind === 'image' ? f : null;
  };
  const color = () => {
    const f = fill();
    return f.kind === 'color' ? f : null;
  };
  return (
    <>
      <EdSegment
        label={p('background')}
        value={fill().kind === 'custom' ? undefined : fill().kind}
        onChange={pickKind}
        options={[
          { id: 'none', label: t('themeEditor.unchanged') },
          { id: 'color', label: t('themeEditor.fill.color') },
          { id: 'gradient', label: t('themeEditor.fill.gradient') },
          { id: 'image', label: t('themeEditor.fill.image') },
        ]}
      />
      <input
        ref={file}
        type="file"
        accept="image/*"
        class="hidden"
        onChange={(e) => {
          void onFile(e.currentTarget.files?.[0]);
          e.currentTarget.value = '';
        }}
      />
      <Show when={error()}>
        <p class="text-xs text-status-dnd" role="alert">{error()}</p>
      </Show>
      <Show when={fill().kind === 'custom'}>
        <p class="text-xs text-muted-foreground">{t('themeEditor.fill.custom')}</p>
      </Show>
      <Show when={color()}>{(f) => <PaintEditor label={p('background')} value={f().paint} onChange={(paint) => set({ kind: 'color', paint })} />}</Show>
      <Show when={gradient()}>
        {(g) => (
          <>
            <EdSegment
              label={t('themeEditor.fill.shape')}
              value={g().shape}
              onChange={(shape) => set({ ...g(), shape })}
              options={[
                { id: 'linear', label: t('themeEditor.fill.linear') },
                { id: 'radial', label: t('themeEditor.fill.radial') },
              ]}
            />
            <Show when={g().shape === 'linear'}>
              <EdNumber label={t('themeEditor.fill.angle')} value={g().angle} min={0} max={360} unit="°" onChange={(n) => set({ ...g(), angle: n ?? 180 })} />
            </Show>
            {/* Index-keyed on purpose: the stops are plain values, replaced on every change. */}
            <For each={g().stops.map((_, i) => i)}>
              {(i) => {
                const stop = () => g().stops[i] ?? g().stops[0]!;
                const put = (next: Partial<{ paint: Paint; at: number }>) =>
                  set({ ...g(), stops: g().stops.map((s, j) => (j === i ? { ...s, ...next } : s)) });
                return (
                  <div class="space-y-1.5 border-s-2 border-border ps-2">
                    <PaintField
                      label={t('themeEditor.fill.stop', { n: i + 1 })}
                      value={stop().paint}
                      onChange={(paint) => {
                        if (paint) put({ paint });
                        else if (g().stops.length > 2) set({ ...g(), stops: g().stops.filter((_, j) => j !== i) });
                      }}
                    />
                    <EdNumber label={t('themeEditor.fill.at')} value={stop().at} min={0} max={100} unit="%" onChange={(n) => put({ at: Math.min(100, n ?? 0) })} />
                  </div>
                );
              }}
            </For>
            <Show when={g().stops.length < 5}>
              <EdButton icon="fa-plus" onClick={() => set({ ...g(), stops: [...g().stops, { paint: brand(100), at: 100 }] })}>
                {t('themeEditor.fill.addStop')}
              </EdButton>
            </Show>
          </>
        )}
      </Show>
      <Show when={image()}>
        {(im) => (
          <>
            <EdButton icon="fa-image" onClick={() => file?.click()}>{t('themeEditor.fill.replaceImage')}</EdButton>
            <EdSegment
              label={t('themeEditor.fill.fit')}
              value={im().fit}
              onChange={(fit) => set({ ...im(), fit })}
              options={(['cover', 'contain', 'tile'] as const).map((id) => ({ id, label: t(`themeEditor.fill.${id}`) }))}
            />
            <EdSegment
              label={t('themeEditor.fill.position')}
              value={im().position}
              onChange={(position) => set({ ...im(), position })}
              options={IMAGE_POSITIONS.map((id) => ({ id: id as string, label: t(`themeEditor.sides.${id}`) }))}
            />
            <PaintField label={t('themeEditor.fill.tint')} value={im().dim} onChange={(dim) => set({ ...im(), dim: dim ?? { ...BLACK, alpha: 0 } })} />
            <p class="text-[11px] leading-snug text-muted-foreground">{t('themeEditor.fill.imageHint')}</p>
          </>
        )}
      </Show>
    </>
  );
};

const ShadowEditor: Component<{ value: string | undefined; onChange: (v: string | null) => void }> = (props) => {
  const shadow = () => parseShadow(props.value);
  const put = (next: Partial<Shadow>) => {
    const s = shadow();
    if (s) props.onChange(shadowCss({ ...s, ...next }));
  };
  const num = (key: 'x' | 'y' | 'blur' | 'spread', min: number, max: number) => (
    <EdNumber label={t(`themeEditor.shadow.${key}`)} value={shadow()?.[key] ?? 0} min={min} max={max} onChange={(n) => put({ [key]: key === 'blur' ? Math.max(0, Math.round(n ?? 0)) : Math.round(n ?? 0) })} />
  );
  return (
    <>
      <EdSelect
        label={p('box-shadow')}
        value={props.value === undefined ? '' : (SHADOWS.find((s) => s.css === props.value)?.id ?? 'custom')}
        options={[...SHADOWS.map((s) => s.id), ...(props.value && !SHADOWS.some((s) => s.css === props.value) ? ['custom'] : [])].map((id) => ({
          id,
          label: t(`themeEditor.shadow.${id}`),
        }))}
        onChange={(id) => {
          if (id !== 'custom') props.onChange(SHADOWS.find((s) => s.id === id)?.css ?? null);
        }}
      />
      <Show when={shadow()}>
        {(s) => (
          <div class="space-y-1.5 border-s-2 border-border ps-2">
            <PaintField label={p('color')} value={s().paint} onChange={(paint) => put({ paint: paint ?? BLACK })} />
            {num('x', -40, 40)}
            {num('y', -40, 40)}
            {num('blur', 0, 80)}
            {num('spread', -30, 30)}
          </div>
        )}
      </Show>
    </>
  );
};

/** All the controls for one part in one state. */
export const PartInspector: Component<InspectorProps> = (props) => {
  const d = () => props.decls;
  const has = (group: keyof typeof CONTROLLED) => props.part.controls.includes(group as never);
  const changed = (group: keyof typeof CONTROLLED) => CONTROLLED[group]!.some((k) => d()[k] !== undefined);
  const set = (prop: string, v: string | null) => props.onChange({ [prop]: v }, prop);
  const setNumber = (prop: string, n: number | null, unit = 'px') => set(prop, n === null ? null : `${n}${unit}`);

  /** The properties no control above shows, for this part. */
  const extra = createMemo(() => {
    const shown = new Set(props.part.controls.flatMap((g) => CONTROLLED[g]!));
    return Object.fromEntries(Object.entries(d()).filter(([k]) => !shown.has(k)));
  });
  const [extraText, setExtraText] = createSignal('');
  const [extraBad, setExtraBad] = createSignal(false);
  createEffect(
    on(
      () => declarationsText(extra()),
      (text) => {
        setExtraText(text);
        setExtraBad(false);
      }
    )
  );
  function applyExtra(text: string) {
    setExtraText(text);
    const { ok, decls } = parseDeclarations(text);
    setExtraBad(!ok);
    if (!ok) return;
    const change: Record<string, string | null> = Object.fromEntries(Object.keys(extra()).map((k) => [k, null]));
    props.onChange({ ...change, ...decls }, 'extra');
  }

  const effect = (prop: 'filter' | 'backdrop-filter', fn: string, min: number, max: number, rest: number, unit: string, label: string) => (
    <EdNumber
      label={p(label)}
      value={filterArg(d()[prop], fn)}
      current={rest}
      min={min}
      max={max}
      unit={unit}
      onChange={(n) => set(prop, withFilterArg(d()[prop], fn, n === null ? null : Math.max(0, n)) || null)}
    />
  );
  const corners = (): [string, string, string, string] => [
    t('themeEditor.sides.topLeft'),
    t('themeEditor.sides.topRight'),
    t('themeEditor.sides.bottomRight'),
    t('themeEditor.sides.bottomLeft'),
  ];
  const sides = (): [string, string, string, string] => [
    t('themeEditor.sides.top'),
    t('themeEditor.sides.right'),
    t('themeEditor.sides.bottom'),
    t('themeEditor.sides.left'),
  ];

  return (
    <div>
      <Show when={has('fill')}>
        <EdSection title={p('background')} changed={changed('fill')} open>
          <FillEditor {...props} />
        </EdSection>
      </Show>

      <Show when={has('text')}>
        <EdSection title={t('themeEditor.sectionText')} changed={changed('text')} open={!has('fill') || changed('text')}>
          <PaintField label={p('color')} value={parsePaint(d().color)} current={props.live?.color} onChange={(v) => set('color', v && paintCss(v))} />
          <EdNumber label={p('font-size')} value={px(d()['font-size'])} current={px(props.live?.fontSize)} min={8} max={40} step={0.5} onChange={(n) => setNumber('font-size', n)} />
          <EdSelect
            label={p('font-weight')}
            value={d()['font-weight'] ?? ''}
            options={WEIGHTS.map((id) => ({ id, label: t(`themeEditor.weights.w${id}`) }))}
            onChange={(v) => set('font-weight', v || null)}
          />
          <EdSelect
            label={p('font-family')}
            value={d()['font-family'] ?? ''}
            options={FONTS.map((f) => ({ id: f.id, label: t(`themeEditor.fonts.${f.key}`) }))}
            onChange={(v) => set('font-family', v || null)}
          />
          <EdSelect
            label={p('text-transform')}
            value={d()['text-transform'] ?? ''}
            options={['none', 'uppercase', 'lowercase', 'capitalize'].map((id) => ({ id, label: t(`themeEditor.cases.${id}`) }))}
            onChange={(v) => set('text-transform', v || null)}
          />
          <EdSelect
            label={p('font-style')}
            value={d()['font-style'] ?? ''}
            options={['normal', 'italic'].map((id) => ({ id, label: t(`themeEditor.slants.${id}`) }))}
            onChange={(v) => set('font-style', v || null)}
          />
          <EdNumber label={p('letter-spacing')} value={px(d()['letter-spacing'])} current={px(props.live?.letterSpacing) ?? 0} min={-2} max={8} step={0.1} onChange={(n) => setNumber('letter-spacing', n)} />
          <EdNumber label={p('line-height')} value={px(d()['line-height'])} current={px(props.live?.lineHeight)} min={8} max={60} onChange={(n) => setNumber('line-height', n)} />
        </EdSection>
      </Show>

      <Show when={has('border')}>
        <EdSection title={t('themeEditor.sectionBorder')} changed={changed('border')}>
          <EdSides
            label={p('border-radius')}
            names={corners()}
            value={parseSides(d()['border-radius'])}
            current={parseSides(props.live?.borderRadius)}
            min={0}
            max={48}
            onChange={(v) => set('border-radius', v && sidesCss(v))}
          />
          <EdSides
            label={p('border-width')}
            names={sides()}
            value={parseSides(d()['border-width'])}
            current={parseSides(props.live?.borderWidth)}
            min={0}
            max={12}
            onChange={(v) => set('border-width', v && sidesCss(v.map((x) => Math.max(0, x))))}
          />
          <PaintField label={p('border-color')} value={parsePaint(d()['border-color'])} current={props.live?.borderTopColor} onChange={(v) => set('border-color', v && paintCss(v))} />
          <EdSelect
            label={p('border-style')}
            value={d()['border-style'] ?? ''}
            options={['solid', 'dashed', 'dotted', 'double'].map((id) => ({ id, label: t(`themeEditor.lines.${id}`) }))}
            onChange={(v) => set('border-style', v || null)}
          />
        </EdSection>
      </Show>

      <Show when={has('spacing')}>
        <EdSection title={t('themeEditor.sectionSpacing')} changed={changed('spacing')}>
          <EdSides
            label={p('padding')}
            names={sides()}
            value={parseSides(d().padding)}
            current={parseSides(props.live?.padding)}
            min={0}
            max={48}
            onChange={(v) => set('padding', v && sidesCss(v.map((x) => Math.max(0, x))))}
          />
          <EdSides
            label={p('margin')}
            names={sides()}
            value={parseSides(d().margin)}
            current={parseSides(props.live?.margin)}
            min={-24}
            max={48}
            onChange={(v) => set('margin', v && sidesCss(v))}
          />
          <EdNumber label={p('gap')} value={px(d().gap)} current={px(props.live?.columnGap) ?? 0} min={0} max={48} onChange={(n) => setNumber('gap', n)} />
        </EdSection>
      </Show>

      <Show when={has('effects')}>
        <EdSection title={t('themeEditor.sectionEffects')} changed={changed('effects')}>
          <EdNumber
            label={p('opacity')}
            value={d().opacity === undefined ? null : Math.round(Number(d().opacity) * 100)}
            current={100}
            min={0}
            max={100}
            unit="%"
            onChange={(n) => set('opacity', n === null ? null : String(Math.min(100, n) / 100))}
          />
          <ShadowEditor value={d()['box-shadow']} onChange={(v) => set('box-shadow', v)} />
          {effect('backdrop-filter', 'blur', 0, 60, 0, 'px', 'backdropBlur')}
          {effect('filter', 'blur', 0, 20, 0, 'px', 'blur')}
          {effect('filter', 'brightness', 0, 200, 100, '%', 'brightness')}
          {effect('filter', 'saturate', 0, 300, 100, '%', 'saturate')}
          {effect('filter', 'hue-rotate', 0, 360, 0, '°', 'hue')}
          <EdNumber
            label={p('scale')}
            value={d().scale === undefined ? null : Math.round(Number(d().scale) * 100)}
            current={100}
            min={50}
            max={150}
            unit="%"
            onChange={(n) => set('scale', n === null ? null : String(n / 100))}
          />
          <EdNumber
            label={p('transition')}
            value={px(/^all (\d+)ms ease$/.exec(d().transition ?? '')?.[1])}
            current={150}
            min={0}
            max={1000}
            step={10}
            unit="ms"
            onChange={(n) => set('transition', n === null ? null : `all ${Math.round(n)}ms ease`)}
          />
          <Show when={props.part.hide && props.state === 'base'}>
            <EdRow label={t('themeEditor.hide')} set={d().display === 'none'} onReset={() => set('display', null)}>
              <EdSegment
                class="w-full"
                label={t('themeEditor.hide')}
                value={d().display === 'none' ? 'hidden' : 'shown'}
                onChange={(v) => set('display', v === 'hidden' ? 'none' : null)}
                options={[
                  { id: 'shown', label: t('themeEditor.shown') },
                  { id: 'hidden', label: t('themeEditor.hidden') },
                ]}
              />
            </EdRow>
          </Show>
        </EdSection>
      </Show>

      <EdSection title={t('themeEditor.sectionExtra')} changed={Object.keys(extra()).length > 0}>
        <p class="text-[11px] leading-snug text-muted-foreground">{t('themeEditor.extraHint')}</p>
        <textarea
          rows={4}
          dir="ltr"
          spellcheck={false}
          aria-label={t('themeEditor.sectionExtra')}
          class={edTextArea}
          value={extraText()}
          placeholder={'text-shadow: 0 1px 2px #0008;\nrotate: 1deg;'}
          onChange={(e) => applyExtra(e.currentTarget.value)}
        />
        <Show when={extraBad()}>
          <p class="text-xs text-status-dnd" role="alert">{t('themeEditor.extraBad')}</p>
        </Show>
      </EdSection>
    </div>
  );
};
