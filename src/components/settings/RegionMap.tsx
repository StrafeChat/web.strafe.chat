import type { Component } from 'solid-js';
import { createEffect, onCleanup, onMount } from 'solid-js';
import { appearance } from '../../stores/appearance';
import type { InstanceRegion } from '../../stores/instance';
import { RegionScene } from '../../lib/regionMap/scene';

interface RegionMapProps {
  regions: InstanceRegion[];
  /** Where the turtle is, or should head for. */
  region: string | null;
  label: string;
}

/** Loaded on its own (it carries the world's outlines), so it is the module's default. */
const RegionMap: Component<RegionMapProps> = (props) => {
  let canvas!: HTMLCanvasElement;

  onMount(() => {
    const scene = new RegionScene(canvas);
    const observer = new ResizeObserver(([entry]) => {
      if (entry) scene.resize(entry.contentRect.width, entry.contentRect.height);
    });
    observer.observe(canvas);
    createEffect(() => scene.setRegions(props.regions));
    createEffect(() => scene.goTo(props.region, !appearance.reduceMotion));
    onCleanup(() => {
      observer.disconnect();
      scene.destroy();
    });
  });

  return <canvas ref={canvas} role="img" aria-label={props.label} class="block size-full" />;
};

export default RegionMap;
