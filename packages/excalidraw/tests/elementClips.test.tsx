import React from "react";
import { rough } from "@excalidraw/sloppy";

import * as Element from "@excalidraw/element";

import { Excalidraw } from "../index";
import { getDefaultAppState } from "../appState";
import * as StaticScene from "../renderer/staticScene";
import { Renderer } from "../scene/Renderer";
import {
  copyElementClips,
  getElementClip,
  isPointInElementClip,
} from "../elementClips";

import { API } from "./helpers/api";
import { act, render } from "./test-utils";

import type { AppState, ElementClips } from "../types";
import type { StaticCanvasRenderConfig } from "../scene/types";

const { h } = window;

afterEach(() => {
  vi.restoreAllMocks();
});

describe("copyElementClips", () => {
  it("copies every area and drops a zero radius", () => {
    const area = { x: 1, y: 2, width: 30, height: 40, radius: 0 };
    const input = new Map([["a", area]]);
    const copy = copyElementClips(input);
    area.x = 99;
    expect(copy.get("a")).toEqual({ x: 1, y: 2, width: 30, height: 40 });
  });

  it("rejects non-finite numbers and negative sizes", () => {
    expect(() =>
      copyElementClips(new Map([["a", { x: NaN, y: 0, width: 1, height: 1 }]])),
    ).toThrow(TypeError);
    expect(() =>
      copyElementClips(new Map([["a", { x: 0, y: 0, width: -1, height: 1 }]])),
    ).toThrow(TypeError);
    expect(() =>
      copyElementClips(
        new Map([["a", { x: 0, y: 0, width: 1, height: 1, radius: -2 }]]),
      ),
    ).toThrow(TypeError);
  });
});

describe("isPointInElementClip", () => {
  const area = { x: 0, y: 0, width: 100, height: 50, radius: 10 };

  it("contains points inside, including the edges", () => {
    expect(isPointInElementClip(50, 25, area)).toBe(true);
    expect(isPointInElementClip(100, 25, area)).toBe(true);
  });

  it("excludes points outside and in a rounded corner", () => {
    expect(isPointInElementClip(101, 25, area)).toBe(false);
    expect(isPointInElementClip(1, 1, area)).toBe(false);
    expect(isPointInElementClip(1, 1, { ...area, radius: undefined })).toBe(
      true,
    );
  });
});

describe("getElementClip", () => {
  it("gives a bound label its container's area", () => {
    const container = API.createElement({ type: "rectangle" });
    const label = API.createElement({
      type: "text",
      containerId: container.id,
    });
    const area = { x: 0, y: 0, width: 10, height: 10 };
    expect(getElementClip(label, new Map([[container.id, area]]))).toBe(area);
  });
});

describe("setElementClips", () => {
  const setup = async () => {
    const element = API.createElement({
      type: "rectangle",
      x: 0,
      y: 0,
      width: 200,
      height: 100,
      backgroundColor: "#ff0000",
      fillStyle: "solid",
    });
    const onChange = vi.fn();
    await render(
      <Excalidraw initialData={{ elements: [element] }} onChange={onChange} />,
    );
    const submit = (clips: ElementClips | null) => {
      act(() => h.app.api.setElementClips(clips));
      // eslint-disable-next-line dot-notation -- inspect private state without triggering a render
      return h.app["elementClips"] as ElementClips;
    };
    onChange.mockClear();
    return { element: h.elements[0], onChange, submit };
  };

  it("publishes a copy without changing the document", async () => {
    const { element, onChange, submit } = await setup();
    const published = submit(
      new Map([[element.id, { x: 0, y: 0, width: 100, height: 100 }]]),
    );
    expect(published.get(element.id)?.width).toBe(100);
    expect(onChange).not.toHaveBeenCalled();
    expect(h.elements[0]).toBe(element);
  });

  it("leaves the published snapshot untouched when the input is rejected", async () => {
    const { element, submit } = await setup();
    const area = { x: 0, y: 0, width: 100, height: 100 };
    submit(new Map([[element.id, area]]));
    expect(() =>
      h.app.api.setElementClips(
        new Map([[element.id, { ...area, width: Infinity }]]),
      ),
    ).toThrow(TypeError);
    // eslint-disable-next-line dot-notation -- inspect private state without triggering a render
    expect(h.app["elementClips"].get(element.id)).toEqual(area);
  });

  it("only hits the element inside its area", async () => {
    const { element, submit } = await setup();
    expect(h.app.getElementsAtPosition(150, 50)).toContain(element);

    submit(new Map([[element.id, { x: 0, y: 0, width: 100, height: 100 }]]));
    expect(h.app.getElementsAtPosition(50, 50)).toContain(element);
    expect(h.app.getElementsAtPosition(150, 50)).not.toContain(element);

    submit(null);
    expect(h.app.getElementsAtPosition(150, 50)).toContain(element);
  });

  it("hands the areas to the static canvas", async () => {
    const rendering = vi.spyOn(StaticScene, "renderStaticScene");
    const { element, submit } = await setup();
    const published = submit(
      new Map([[element.id, { x: 0, y: 0, width: 100, height: 100 }]]),
    );
    const configs = rendering.mock.calls.map(([config]) => config);
    expect(configs.at(-1)?.renderConfig.elementClips).toBe(published);
  });
});

describe("renderStaticScene with element clips", () => {
  it("clips an element, and only that element, to its area", () => {
    const clipped = API.createElement({
      type: "rectangle",
      x: 0,
      y: 0,
      width: 200,
      height: 100,
    });
    const free = API.createElement({
      type: "rectangle",
      x: 0,
      y: 150,
      width: 200,
      height: 100,
    });
    const scene = new Element.Scene([clipped, free], { skipValidation: true });
    const renderer = new Renderer(scene);
    const appState: AppState = {
      ...getDefaultAppState(),
      width: 500,
      height: 500,
      offsetLeft: 0,
      offsetTop: 0,
      scrollX: 10,
      scrollY: 20,
    };
    const { elementsMap, visibleElements } = renderer.getRenderableElements({
      ...appState,
      selectedElements: [],
    });
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 500;
    const context = canvas.getContext("2d")!;
    const roundRect = vi.spyOn(context, "roundRect");
    const clip = vi.spyOn(context, "clip");
    const renderConfig: StaticCanvasRenderConfig = {
      imageCache: new Map(),
      renderGrid: false,
      isExporting: false,
      scale: 1,
      canvasBackgroundColor: "#fff",
      embedsValidationStatus: new Map(),
      elementsPendingErasure: new Set(),
      pendingFlowchartNodes: null,
      theme: "light",
      elementClips: new Map([
        [clipped.id, { x: 0, y: 0, width: 100, height: 50, radius: 8 }],
      ]),
    };

    StaticScene.renderStaticScene({
      canvas,
      rc: rough.canvas(canvas),
      scale: 1,
      elementsMap,
      allElementsMap: scene.getNonDeletedElementsMap(),
      visibleElements,
      appState,
      renderConfig,
    });

    expect(roundRect).toHaveBeenCalledWith(10, 20, 100, 50, 8);
    expect(clip).toHaveBeenCalledTimes(1);
  });
});
