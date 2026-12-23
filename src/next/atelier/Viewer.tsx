import { useEffect, useRef, useState } from 'react';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Blueprint } from '../furniture/blueprint.ts';
import type { Strings } from './strings.ts';
import { buildForView } from './view/render.ts';
import { createStage, FRONT, type Stage, type View } from './view/stage.ts';

interface Props { blueprint: Blueprint; view: View; t: Strings }

/** The model, to turn around. */
export function Viewer({ blueprint, view, t }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<{ stage: Stage; controls: OrbitControls; look(v: View): void; draw(): void } | null>(null);
  const [state, setState] = useState<'building' | 'ready' | 'failed'>('building');
  const wanted = useRef(view);
  wanted.current = view;

  useEffect(() => {
    const element = canvas.current!;
    let stage: Stage;
    try { stage = createStage(element); } catch { setState('failed'); return; }
    const controls = new OrbitControls(stage.camera, element);
    controls.enablePan = false;
    const draw = () => stage.render();
    controls.addEventListener('change', draw);
    let touched = false;
    controls.addEventListener('start', () => { touched = true; });
    const look = (v: View) => {
      stage.frame(v);
      controls.target.copy(stage.centre);
      const reach = stage.camera.position.distanceTo(stage.centre);
      controls.minDistance = reach * .35;
      controls.maxDistance = reach * 2.2;
      controls.update();
      draw();
    };
    const fit = () => {
      const { clientWidth: w, clientHeight: h } = element;
      if (!w || !h) return;
      stage.resize(w, h, Math.min(2, devicePixelRatio));
      if (touched) draw(); else look(wanted.current);
    };
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    scene.current = { stage, controls, draw, look: v => { touched = false; look(v); } };
    return () => {
      observer.disconnect();
      controls.dispose();
      stage.dispose();
      scene.current = null;
    };
  }, []);

  useEffect(() => {
    let stale = false;
    setState(s => s === 'failed' ? s : 'building');
    buildForView(blueprint).then(group => {
      const current = scene.current;
      if (stale || !current) return;
      current.stage.setModel(group, blueprint.mount);
      current.look(wanted.current);
      setState('ready');
    }).catch(() => { if (!stale) setState('failed'); });
    return () => { stale = true; };
  }, [blueprint]);

  const turn = (event: React.KeyboardEvent) => {
    const step = { ArrowLeft: [-15, 0], ArrowRight: [15, 0], ArrowUp: [0, 10], ArrowDown: [0, -10] }[event.key];
    const current = scene.current;
    if (!step || !current) return;
    event.preventDefault();
    const { camera } = current.stage, offset = camera.position.clone().sub(current.stage.centre), length = offset.length();
    const azimuth = Math.atan2(offset.x, offset.z) * 180 / Math.PI + step[0];
    const elevation = Math.max(-30, Math.min(80, Math.asin(offset.y / length) * 180 / Math.PI + step[1]));
    const az = azimuth * Math.PI / 180, el = elevation * Math.PI / 180;
    camera.position.copy(current.stage.centre).add(offset.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).multiplyScalar(length));
    current.controls.update();
    current.draw();
  };

  return (
    <div className="atelier-viewer">
      <div className="atelier-stage">
        <canvas ref={canvas} className="atelier-canvas" tabIndex={0} onKeyDown={turn} role="img"
          aria-label={`${t.yourModel}: ${blueprint.name}. ${t.viewerHelp}`} data-state={state} />
        {state !== 'ready' && <p className="atelier-stage-note">{state === 'building' ? t.building : t.noWebgl}</p>}
      </div>
      <div className="atelier-row">
        <button type="button" className="atelier-chip" onClick={() => scene.current?.look(view)}>{t.photoView}</button>
        <button type="button" className="atelier-chip" onClick={() => scene.current?.look(FRONT)}>{t.frontView}</button>
      </div>
      <p className="atelier-hint">{t.viewerHelp}</p>
    </div>
  );
}
