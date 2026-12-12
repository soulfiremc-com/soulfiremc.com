import { pickTile } from "@/components/home/voxel-picking";
import assert from "node:assert/strict";
import test from "node:test";
import { defined } from "./support/defined";
import { createVoxelRenderer } from "@/components/home/voxel-renderer";
import { INITIAL_SIMULATION_SEED } from "@/components/home/voxel-simulation";
import type {
  SimulationSummary,
  SimulationTile,
} from "@/components/home/voxel-simulation-types";

let intersection: (entries: { isIntersecting: boolean }[]) => void = () => {};

function rendererHarness() {
  const frames = new Map<number, FrameRequestCallback>();
  const saved = new Map<string, PropertyDescriptor | undefined>();
  const document = Object.assign(new EventTarget(), { hidden: false });
  const canvas = Object.assign(new EventTarget(), {
    width: 600,
    height: 500,
    getBoundingClientRect: () => ({ width: 600, height: 500 }),
    getContext: () => gl,
  });
  let observersDisconnected = 0;
  let deletedBuffers = 0;
  let unavailable = 0;
  let pointer = [0, 0];
  let id = 0;
  let now = 100;
  let summary: SimulationSummary;
  const uniforms = new Map<string, number | number[]>();
  const gl = {
    VERTEX_SHADER: 1,
    FRAGMENT_SHADER: 2,
    COMPILE_STATUS: 3,
    LINK_STATUS: 4,
    DEPTH_TEST: 5,
    ARRAY_BUFFER: 6,
    STATIC_DRAW: 7,
    DYNAMIC_DRAW: 8,
    FLOAT: 9,
    TRIANGLES: 10,
    COLOR_BUFFER_BIT: 16,
    DEPTH_BUFFER_BIT: 32,
    createProgram: () => ({}),
    createBuffer: () => ({}),
    createShader: () => ({}),
    deleteBuffer: () => {
      deletedBuffers++;
    },
    deleteProgram: () => {},
    deleteShader: () => {},
    shaderSource: () => {},
    compileShader: () => {},
    getShaderParameter: () => true,
    attachShader: () => {},
    linkProgram: () => {},
    getProgramParameter: () => true,
    getAttribLocation: () => 0,
    getUniformLocation: (_program: unknown, name: string) => ({ name }),
    enable: () => {},
    clearColor: () => {},
    bindBuffer: () => {},
    enableVertexAttribArray: () => {},
    vertexAttribPointer: () => {},
    useProgram: () => {},
    uniform1f: (location: { name: string }, value: number) => {
      uniforms.set(location.name, value);
    },
    uniform3fv: () => {},
    uniform4fv: () => {},
    uniform4f: () => {},
    blendFunc: () => {},
    depthMask: () => {},
    disable: () => {},
    uniform2f: (location: { name: string }, x: number, y: number) => {
      uniforms.set(location.name, [x, y]);
      if (location.name === "u_pointer") pointer = [x, y];
    },
    clear: () => {},
    bufferData: () => {},
    drawArrays: () => {},
    viewport: () => {},
  };
  function install(name: string, value: unknown) {
    saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, {
      value,
      configurable: true,
      writable: true,
    });
  }
  install("document", document);
  install("window", { devicePixelRatio: 1 });
  install("requestAnimationFrame", (callback: FrameRequestCallback) => {
    frames.set(++id, callback);
    return id;
  });
  install("cancelAnimationFrame", (frame: number) => frames.delete(frame));
  install(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {
        observersDisconnected++;
      }
    },
  );
  install(
    "IntersectionObserver",
    class {
      constructor(callback: typeof intersection) {
        intersection = callback;
      }
      observe() {}
      disconnect() {
        observersDisconnected++;
      }
    },
  );
  const renderer = createVoxelRenderer(
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- test double implements only the members this test uses
    canvas as unknown as HTMLCanvasElement,
    () => {
      unavailable++;
    },
    (value) => {
      summary = value;
    },
    INITIAL_SIMULATION_SEED,
  );
  assert.ok(renderer);
  function advance(count: number, milliseconds = 100) {
    for (let frame = 0; frame < count; frame++) {
      now += milliseconds;
      const callbacks = [...frames.values()];
      frames.clear();
      for (const callback of callbacks) callback(now);
    }
  }
  return {
    renderer,
    canvas,
    document,
    advance,
    intersect: (entries: boolean[]) => {
      intersection(entries.map((isIntersecting) => ({ isIntersecting })));
    },
    get pendingFrames() {
      return frames.size;
    },
    get pointer() {
      return [...pointer];
    },
    uniform: (name: string) => uniforms.get(name),
    get unavailable() {
      return unavailable;
    },
    get deletedBuffers() {
      return deletedBuffers;
    },
    get observersDisconnected() {
      return observersDisconnected;
    },
    summary() {
      renderer.setPressure(summary.pressure);
      return summary;
    },
    cleanup() {
      renderer.destroy();
      for (const [name, descriptor] of saved) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else Reflect.deleteProperty(globalThis, name);
      }
    },
  };
}

void test("the scene advances without pointer events and supports pause, step and speed", () => {
  const h = rendererHarness();
  try {
    h.renderer.setMotion(false, false);
    h.advance(1);
    const start = h.summary().remaining;
    h.advance(20);
    assert.ok(h.summary().remaining < start - 1);
    h.renderer.setMotion(true, false);
    h.advance(1);
    const paused = h.summary().remaining;
    h.advance(20);
    assert.equal(h.summary().remaining, paused);
    h.advance(1);
    assert.equal(h.pendingFrames, 0);
    h.renderer.step();
    assert.ok(Math.abs(h.summary().remaining - (paused - 1)) < 1e-8);
    h.renderer.setSpeed(3);
    h.renderer.setMotion(false, false);
    h.advance(1);
    const fast = h.summary().remaining;
    h.advance(10);
    assert.ok(Math.abs(h.summary().remaining - (fast - 3)) < 1e-8);
  } finally {
    h.cleanup();
  }
});

void test("the latest visibility entry wins and hidden time is not simulated", () => {
  const h = rendererHarness();
  try {
    h.renderer.setMotion(false, false);
    h.advance(1);
    h.intersect([false, true]);
    const before = h.summary().remaining;
    h.advance(20);
    assert.ok(h.summary().remaining < before - 1);
    h.intersect([true, false]);
    h.advance(1);
    assert.equal(h.pendingFrames, 0);
    const offscreen = h.summary().remaining;
    h.advance(10, 30_000);
    assert.equal(h.summary().remaining, offscreen);
    h.intersect([true]);
    h.advance(1);
    h.document.hidden = true;
    h.document.dispatchEvent(new Event("visibilitychange"));
    h.advance(10, 30_000);
    assert.equal(h.pendingFrames, 0);
    h.document.hidden = false;
    h.document.dispatchEvent(new Event("visibilitychange"));
    h.advance(1);
    assert.equal(h.summary().remaining, offscreen);
    h.advance(5);
    assert.ok(Math.abs(h.summary().remaining - (offscreen - 0.5)) < 1e-8);
  } finally {
    h.cleanup();
  }
});

void test("pause preserves the camera and reduced motion keeps playback without pointer motion", () => {
  const h = rendererHarness();
  try {
    h.renderer.setMotion(false, false);
    h.renderer.setPointer(1, -1);
    h.advance(10);
    const pointer = h.pointer;
    assert.ok(defined(pointer[0]) > 0 && defined(pointer[1]) < 0);
    h.renderer.setMotion(true, false);
    h.advance(1);
    assert.deepEqual(h.pointer, pointer);
    h.renderer.setMotion(false, true);
    h.advance(1);
    assert.deepEqual(h.pointer, [0, 0]);
    h.renderer.setPointer(1, 1);
    const playing = h.summary().remaining;
    h.advance(10);
    assert.deepEqual(h.pointer, [0, 0]);
    assert.ok(h.summary().remaining < playing);
    h.renderer.setMotion(true, true);
    h.advance(1);
    assert.equal(h.pendingFrames, 0);
    const before = h.summary().remaining;
    h.renderer.step();
    h.advance(1);
    assert.ok(Math.abs(h.summary().remaining - (before - 1)) < 1e-8);
    h.advance(1);
    assert.equal(h.pendingFrames, 0);
  } finally {
    h.cleanup();
  }
});

void test("manual chaos inputs obey pause and reduced motion disables active flashes and shake", () => {
  const h = rendererHarness();
  try {
    assert.equal(h.renderer.breach(), true);
    assert.equal(h.renderer.breach(), false);
    assert.equal(h.renderer.storm(), true);
    const before = h.summary().remaining;
    h.advance(20);
    assert.equal(h.summary().remaining, before);
    h.renderer.setMotion(false, false);
    h.advance(2);
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- test double implements only the members this test uses
    assert.ok((h.uniform("u_flash") as number) > 0);
    h.renderer.setMotion(false, true);
    h.advance(1);
    assert.equal(h.uniform("u_flash"), 0);
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- test double implements only the members this test uses
    assert.ok((h.uniform("u_shake") as number[]).every((value) => value === 0));
    h.renderer.setMotion(true, true);
    h.advance(1);
    const stopped = h.summary().remaining;
    h.advance(20);
    assert.equal(h.summary().remaining, stopped);
    h.renderer.step();
    h.advance(1);
    assert.ok(Math.abs(h.summary().remaining - (stopped - 1)) < 1e-8);
  } finally {
    h.cleanup();
  }
});

void test("context loss disposes resources and publishes unavailable only once", () => {
  const h = rendererHarness();
  try {
    const lost = new Event("webglcontextlost", { cancelable: true });
    h.canvas.dispatchEvent(lost);
    assert.equal(lost.defaultPrevented, true);
    assert.equal(h.unavailable, 1);
    assert.equal(h.deletedBuffers, 4);
    assert.equal(h.observersDisconnected, 2);
    assert.equal(h.pendingFrames, 0);
    h.canvas.dispatchEvent(new Event("webglcontextlost"));
    assert.equal(h.unavailable, 1);
  } finally {
    h.cleanup();
  }
});

void test("direct camera changes redraw a paused world without advancing it", () => {
  const h = rendererHarness();
  try {
    h.renderer.setMotion(true, true);
    h.advance(1);
    const before = h.summary().remaining;
    h.renderer.setView([0.4, -0.06]);
    h.advance(1);
    assert.deepEqual(h.pointer, [0.4, -0.06]);
    assert.equal(h.pendingFrames, 0);
    h.renderer.setView([0, 0]);
    h.advance(1);
    assert.deepEqual(h.pointer, [0, 0]);
    assert.equal(h.summary().remaining, before);
  } finally {
    h.cleanup();
  }
});

void test("picking follows the rotated camera, selects the front surface and ignores sky", () => {
  const tile: SimulationTile = {
    id: "2:2",
    x: 2,
    z: 2,
    height: 1,
    material: "grass",
    resource: null,
    quantity: 0,
    structure: null,
  };
  const closer = { ...tile, id: "3:3", x: 3, z: 3, height: 2 };
  const trees = new Map<string, number>();
  assert.equal(pickTile([tile, closer], [0, -0.1386], [0, 0], trees), closer);
  assert.equal(pickTile([tile], [0.142, -0.133], [0.5, 0.04], trees), tile);
  assert.equal(pickTile([tile], [0.142, -0.133], [0, 0], trees), undefined);
  assert.equal(pickTile([tile], [0, 0.9], [0, 0], trees), undefined);
});
