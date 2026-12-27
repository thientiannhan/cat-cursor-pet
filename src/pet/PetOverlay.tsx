import { useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { CursorPayload, PetColor, PetSettings } from "../types";
import { Act, PetFollower, RigBuilder, type MouseSample } from "./catRig3d";
import { style3DFor, usesSpriteSheet } from "./catStyles";
import { CatWebGLRenderer } from "./catWebgl";
import { DogSpriteRenderer } from "./dogSpriteRenderer";

const BASE_SCALE = 0.88;

export function PetOverlay() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const follower = new PetFollower(window.innerWidth, window.innerHeight);
    follower.scale = BASE_SCALE;
    const rigBuilder = new RigBuilder();
    const webgl = new CatWebGLRenderer(2);
    const dogSprites = new DogSpriteRenderer();
    dogSprites.preloadBuiltin();

    let color: PetColor = "capybara";
    let prefer2dDogs = false;
    let shading = true;

    const sample: MouseSample = {
      x: window.innerWidth * 0.55,
      y: window.innerHeight * 0.55,
      left: false,
      right: false,
      middle: false,
      busy: false,
      screenW: window.innerWidth,
      screenH: window.innerHeight,
      leftClicks: 0,
      rightClicks: 0,
      middleClicks: 0,
      scroll: 0,
      inUi: false,
    };

    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      const w = window.innerWidth;
      const h = window.innerHeight;
      canvas.width = Math.max(1, Math.floor(w * dpr));
      canvas.height = Math.max(1, Math.floor(h * dpr));
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      follower.resize(w, h);
      sample.screenW = w;
      sample.screenH = h;
    };
    resize();
    window.addEventListener("resize", resize);

    let disposed = false;
    const unlisten: UnlistenFn[] = [];
    const on = <T,>(name: string, cb: (p: T) => void) => {
      listen<T>(name, (e) => !disposed && cb(e.payload))
        .then((u) => (disposed ? u() : unlisten.push(u)))
        .catch(() => {});
    };

    const applySettings = (s: PetSettings) => {
      color = s.petColor;
      follower.setMode(s.petMode);
      follower.scale = BASE_SCALE * (s.petScale || 1);
      prefer2dDogs = s.dogRenderMode === "2d";
      shading = s.shading !== false;
    };

    invoke<PetSettings>("get_settings")
      .then((s) => !disposed && applySettings(s))
      .catch(() => {});

    on<PetSettings>("settings-changed", applySettings);
    on<CursorPayload>("cursor-position", (p) => {
      sample.x = p.x;
      sample.y = p.y;
      sample.screenW = p.screenW || window.innerWidth;
      sample.screenH = p.screenH || window.innerHeight;
      sample.left = Boolean(p.left);
      sample.right = Boolean(p.right);
      sample.middle = Boolean(p.middle);
      sample.busy = Boolean(p.busy);
      sample.leftClicks += p.leftClicks || 0;
      sample.rightClicks += p.rightClicks || 0;
      sample.middleClicks += p.middleClicks || 0;
      sample.scroll += p.scroll || 0;
      sample.inUi = Boolean(p.inUi);
    });
    on<null>("pet-wake", () => {
      last = performance.now();
      follower.wake();
    });
    on<null>("pet-toss", () => follower.tossYarn());
    on<string>("pet-action", (a) => follower.triggerAction(a));
    on("custom-sprites-updated", () => dogSprites.reloadCustom());

    let raf = 0;
    let last = performance.now();
    let lastDraw = 0;
    let prevX = follower.x;
    let prevY = follower.y;

    const frame = (now: number) => {
      // Adaptive frame pacing: 60fps active, 18fps idle, 10fps sleep -> very low CPU!
      const act = follower.anim.act;
      const moved = Math.hypot(follower.x - prevX, follower.y - prevY) > 0.3;
      const hasInput =
        sample.leftClicks > 0 ||
        sample.rightClicks > 0 ||
        sample.middleClicks > 0 ||
        Math.abs(sample.scroll) > 0.001 ||
        sample.left;
      const busy =
        moved ||
        hasInput ||
        Boolean(follower.ball) ||
        Boolean(follower.dragBall) ||
        act === Act.walk ||
        act === Act.run ||
        act === Act.drag ||
        act === Act.roll ||
        act === Act.leftPaw ||
        act === Act.rightPaw ||
        act === Act.bothPaws ||
        act === Act.meow ||
        act === Act.purr ||
        act === Act.fall;
      const minGap = act === Act.sleep ? 100 : busy ? 0 : 55;

      if (minGap > 0 && now - lastDraw < minGap) {
        raf = requestAnimationFrame(frame);
        return;
      }

      const dt = (now - last) / 1000;
      last = now;
      lastDraw = now;
      prevX = follower.x;
      prevY = follower.y;

      follower.step(dt, sample);
      sample.leftClicks = 0;
      sample.rightClicks = 0;
      sample.middleClicks = 0;
      sample.scroll = 0;
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

      if (usesSpriteSheet(color, prefer2dDogs) && (color !== "corgi" || dogSprites.hasPack("corgi"))) {
        dogSprites.drawTo(ctx, follower, color);
      } else if (webgl.available) {
        const style = style3DFor(color);
        const spinner = follower.anim.act === Act.loading ? (follower.anim.time * 1.1) % 1 : -1;
        const rig = rigBuilder.build(
          follower.anim.pose,
          style,
          follower.anim.heading + follower.anim.spin,
          follower.anim.eyes,
          spinner,
          follower.anim.time,
          shading ? 1.0 : 0.0
        );
        webgl.drawTo(ctx, rig, follower, style, shading);
      }

      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      unlisten.forEach((u) => u());
    };
  }, []);

  return <canvas ref={canvasRef} className="pet-overlay-canvas" />;
}
