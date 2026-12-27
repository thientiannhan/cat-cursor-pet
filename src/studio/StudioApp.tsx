import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { PET_CATALOG, type PetCategory, type PetColor, type PetMode, type PetSettings } from "../types";
import { Act, CatAnimator, RigBuilder, type MouseSample } from "../pet/catRig3d";
import { PetFollower } from "../pet/catRig3d";
import { style3DFor, usesSpriteSheet } from "../pet/catStyles";
import { CatWebGLRenderer } from "../pet/catWebgl";
import {
  CUSTOM_SPRITE_STORAGE_KEY,
  DogSpriteRenderer,
  sliceUploaded2x2Sheet,
} from "../pet/dogSpriteRenderer";
import "./studio.css";

const DEFAULT_SETTINGS: PetSettings = {
  petColor: "capybara",
  petMode: "follow",
  petScale: 1.0,
  petEnabled: true,
  dogRenderMode: "3d",
  shading: true,
};

const CATEGORIES: { key: PetCategory; label: string }[] = [
  { key: "cats", label: "Cats" },
  { key: "dogs", label: "Dogs" },
  { key: "wild", label: "Wild" },
  { key: "custom", label: "2D / Custom" },
];

const STATES: { key: string; label: string; action: string }[] = [
  { key: "move", label: "Move", action: "walk" },
  { key: "click", label: "Click", action: "wave" },
  { key: "scroll", label: "Scroll", action: "roll" },
  { key: "shake", label: "Shake", action: "dizzy" },
  { key: "rest", label: "Rest", action: "rest" },
  { key: "volume", label: "Volume keys", action: "meow" },
];

function usePetThumbnails(shading: boolean): Record<string, string> {
  const [thumbs, setThumbs] = useState<Record<string, string>>({});

  useEffect(() => {
    const renderer = new CatWebGLRenderer(1);
    if (!renderer.available) return;
    const rb = new RigBuilder();
    const anim = new CatAnimator();
    anim.heading = -2.25;
    anim.play(Act.sit, true);
    for (let i = 0; i < 40; i++) anim.step(0.025);

    const out: Record<string, string> = {};
    const c = document.createElement("canvas");
    c.width = 160;
    c.height = 160;
    const g = c.getContext("2d");
    if (!g) return;

    for (const pet of PET_CATALOG) {
      if (pet.key === "custom_dog") continue;
      const st = style3DFor(pet.key);
      const rig = rb.build(anim.pose, st, anim.heading, anim.eyes, -1, 0.5, shading ? 1 : 0);
      g.clearRect(0, 0, 160, 160);
      const fake = {
        x: 80,
        y: 132,
        scale: 1.0,
        anim,
        ball: null,
        dragBall: null,
      } as unknown as PetFollower;
      renderer.drawTo(g, rig, fake, st, shading);
      out[pet.key] = c.toDataURL("image/png");
    }
    setThumbs(out);
  }, [shading]);

  return thumbs;
}

export function StudioApp() {
  const [settings, setSettings] = useState<PetSettings>(DEFAULT_SETTINGS);
  const [category, setCategory] = useState<PetCategory>("wild");
  const [showDrawer, setShowDrawer] = useState(true);
  const [previewState, setPreviewState] = useState<string>("rest");
  const [importing, setImporting] = useState(false);

  const stageCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const settingsRef = useRef<PetSettings>(settings);
  settingsRef.current = settings;

  const thumbs = usePetThumbnails(settings.shading);
  const activeMeta = useMemo(
    () => PET_CATALOG.find((p) => p.key === settings.petColor) ?? PET_CATALOG[0],
    [settings.petColor]
  );

  useEffect(() => {
    let disposed = false;
    const unlisteners: UnlistenFn[] = [];
    invoke<PetSettings>("get_settings")
      .then((s) => {
        if (disposed) return;
        setSettings(s);
        const found = PET_CATALOG.find((p) => p.key === s.petColor);
        if (found) setCategory(found.category);
      })
      .catch(() => {});

    listen<PetSettings>("settings-changed", (e) => {
      if (!disposed) setSettings(e.payload);
    })
      .then((u) => (disposed ? u() : unlisteners.push(u)))
      .catch(() => {});

    return () => {
      disposed = true;
      unlisteners.forEach((u) => u());
    };
  }, []);

  // Interactive Live Stage Canvas
  useEffect(() => {
    const canvas = stageCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const w = 360;
    const h = 290;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const follower = new PetFollower(w, h);
    follower.x = w * 0.5;
    follower.y = h * 0.66;
    follower.scale = 1.48;
    const rb = new RigBuilder();
    const gl = new CatWebGLRenderer(2);
    const sprites = new DogSpriteRenderer();
    sprites.preloadBuiltin();

    const sample: MouseSample = {
      x: w * 0.5,
      y: h * 0.62,
      left: false,
      right: false,
      middle: false,
      busy: false,
      screenW: w,
      screenH: h,
      leftClicks: 0,
      rightClicks: 0,
      middleClicks: 0,
      scroll: 0,
      inUi: false,
    };

    const onMove = (e: MouseEvent) => {
      const r = canvas.getBoundingClientRect();
      sample.x = e.clientX - r.left;
      sample.y = e.clientY - r.top;
    };
    const onClick = (e: MouseEvent) => {
      if (e.button === 2) sample.rightClicks++;
      else if (e.button === 1) sample.middleClicks++;
      else sample.leftClicks++;
    };
    const onWheel = (e: WheelEvent) => {
      sample.scroll += (-e.deltaY / 120) * 6;
    };
    canvas.addEventListener("mousemove", onMove);
    canvas.addEventListener("mousedown", onClick);
    canvas.addEventListener("wheel", onWheel, { passive: true });

    let unAction: UnlistenFn | undefined;
    listen<string>("pet-action", (ev) => {
      if (ev.payload === "rest") {
        follower.setMode("sleep");
      } else {
        follower.setMode("follow");
        follower.triggerAction(ev.payload);
      }
    }).then((u) => (unAction = u));

    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      const cur = settingsRef.current;

      follower.scale = 1.48;
      follower.step(dt, sample);
      sample.leftClicks = 0;
      sample.rightClicks = 0;
      sample.middleClicks = 0;
      sample.scroll = 0;

      // Keep preview centered smoothly inside stage
      follower.x += (w * 0.5 - follower.x) * Math.min(1, dt * 3.5);
      follower.y += (h * 0.67 - follower.y) * Math.min(1, dt * 3.5);

      ctx.clearRect(0, 0, w, h);

      // Warm golden mat (just like the reference Cat Cursor Studio UI)
      ctx.save();
      ctx.fillStyle = "#F0BA34";
      ctx.beginPath();
      ctx.ellipse(w * 0.5, h * 0.69, 108, 36, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      const use2d =
        usesSpriteSheet(cur.petColor, cur.dogRenderMode === "2d") &&
        (cur.petColor !== "corgi" || sprites.hasPack("corgi"));
      if (use2d) {
        sprites.drawTo(ctx, follower, cur.petColor);
      } else if (gl.available) {
        const st = style3DFor(cur.petColor);
        const rig = rb.build(
          follower.anim.pose,
          st,
          follower.anim.heading + follower.anim.spin,
          follower.anim.eyes,
          follower.anim.act === Act.loading ? (follower.anim.time * 1.1) % 1 : -1,
          follower.anim.time,
          cur.shading ? 1 : 0
        );
        gl.drawTo(ctx, rig, follower, st, cur.shading);
      }

      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      canvas.removeEventListener("mousemove", onMove);
      canvas.removeEventListener("mousedown", onClick);
      canvas.removeEventListener("wheel", onWheel);
      unAction?.();
    };
  }, []);

  const call = (cmd: string, args?: Record<string, unknown>) => {
    invoke(cmd, args).catch((e) => console.error(cmd, e));
  };

  const handleStateClick = (s: { key: string; action: string }) => {
    setPreviewState(s.key);
    call("pet_action", { action: s.action });
  };

  const handleUpload2x2 = async (file: File) => {
    setImporting(true);
    try {
      const sliced = await sliceUploaded2x2Sheet(file);
      localStorage.setItem(CUSTOM_SPRITE_STORAGE_KEY, JSON.stringify(sliced));
      await invoke("notify_custom_sprites");
      call("set_pet_color", { color: "custom_dog" });
    } catch (e) {
      console.error("Upload 2x2 failed", e);
    } finally {
      setImporting(false);
    }
  };

  const visiblePets = PET_CATALOG.filter((p) => p.category === category);

  return (
    <div className="st-root">
      {/* Top Bar */}
      <header className="st-topbar">
        <div className="st-brand">
          <span className="st-logo">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="#181715">
              <path d="M5 10V3l4.2 3.2h5.6L19 3v7a7 7 0 0 1-14 0Z" />
              <circle cx="9.2" cy="11.5" r="2.2" fill="#F0BA34" />
              <circle cx="14.8" cy="11.5" r="2.2" fill="#F0BA34" />
              <circle cx="9.2" cy="11.5" r="1.1" fill="#181715" />
              <circle cx="14.8" cy="11.5" r="1.1" fill="#181715" />
            </svg>
          </span>
          <span className="st-title">Cat cursor</span>
        </div>

        <div className="st-top-actions">
          <button
            type="button"
            className="st-pill-btn"
            onClick={() => setShowDrawer((v) => !v)}
          >
            Browse more pets
          </button>
          <button
            type="button"
            className="st-pill-btn"
            onClick={() => call("toss_yarn")}
          >
            Ném cuộn len
          </button>
          <button
            type="button"
            className="st-avatar-btn"
            title={activeMeta.name}
            onClick={() => setShowDrawer(true)}
          >
            {thumbs[activeMeta.key] ? (
              <img src={thumbs[activeMeta.key]} alt={activeMeta.name} />
            ) : (
              <span className="st-avatar-dot" style={{ background: activeMeta.swatch }} />
            )}
          </button>
        </div>
      </header>

      {/* Main Content */}
      <div className="st-main">
        {/* Left Live Stage + All States */}
        <section className="st-stage-col">
          <div className="st-stage-card">
            <canvas
              ref={stageCanvasRef}
              className="st-stage-canvas"
              onContextMenu={(e) => e.preventDefault()}
            />
            <div className="st-stage-badge">
              {activeMeta.name} · <span>{activeMeta.subtitle}</span>
            </div>
          </div>

          <div className="st-states-grid">
            {STATES.map((s) => (
              <button
                key={s.key}
                type="button"
                className={`st-state-card ${previewState === s.key ? "active" : ""}`}
                onClick={() => handleStateClick(s)}
              >
                <span className="st-state-thumb">
                  {thumbs[activeMeta.key] && (
                    <img src={thumbs[activeMeta.key]} alt="" />
                  )}
                </span>
                <span className="st-state-label">{s.label}</span>
              </button>
            ))}
          </div>
        </section>

        {/* Right Choose Your Animal Panel */}
        {showDrawer && (
          <aside className="st-drawer">
            <div className="st-drawer-head">
              <h2>Choose your animal</h2>
              <button
                type="button"
                className="st-close-btn"
                onClick={() => setShowDrawer(false)}
                aria-label="Đóng bảng"
              >
                ×
              </button>
            </div>

            <div className="st-cat-tabs">
              {CATEGORIES.map((c) => (
                <button
                  key={c.key}
                  type="button"
                  className={`st-cat-tab ${category === c.key ? "active" : ""}`}
                  onClick={() => setCategory(c.key)}
                >
                  {c.label}
                </button>
              ))}
            </div>

            <div className="st-pet-grid">
              {visiblePets.map((pet) => (
                <button
                  key={pet.key}
                  type="button"
                  className={`st-pet-card ${settings.petColor === pet.key ? "active" : ""}`}
                  onClick={() => call("set_pet_color", { color: pet.key as PetColor })}
                  title={`${pet.name} — ${pet.subtitle}`}
                >
                  <div className="st-pet-img-wrap">
                    {thumbs[pet.key] ? (
                      <img src={thumbs[pet.key]} alt={pet.name} />
                    ) : (
                      <span className="st-pet-swatch" style={{ background: pet.swatch }} />
                    )}
                  </div>
                  <span className="st-pet-name">{pet.name}</span>
                </button>
              ))}
            </div>

            {/* Drop 2x2 sprite file */}
            <div
              className="st-dropzone"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const f = e.dataTransfer.files?.[0];
                if (f) void handleUpload2x2(f);
              }}
            >
              <span>Thả ảnh sprite 2×2 vào đây</span>
              <button
                type="button"
                className="st-add-file-btn"
                disabled={importing}
                onClick={() => fileRef.current?.click()}
              >
                {importing ? "Đang cắt…" : "Add file"}
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                style={{ display: "none" }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleUpload2x2(f);
                  e.target.value = "";
                }}
              />
            </div>

            {/* Display & Shading Toggles */}
            <div className="st-toggle-card">
              <div>
                <div className="st-toggle-title">Hiển thị trên màn hình</div>
                <div className="st-toggle-sub">Bật/tắt thú cưng chạy theo chuột</div>
              </div>
              <button
                type="button"
                className={`st-switch ${settings.petEnabled ? "on" : ""}`}
                onClick={() => call("set_pet_enabled", { enabled: !settings.petEnabled })}
                aria-label="Bật tắt thú cưng"
              >
                <span />
              </button>
            </div>

            <div className="st-toggle-card">
              <div>
                <div className="st-toggle-title">Shading</div>
                <div className="st-toggle-sub">Soft light and shadow</div>
              </div>
              <button
                type="button"
                className={`st-switch ${settings.shading ? "on" : ""}`}
                onClick={() => call("set_shading", { shading: !settings.shading })}
                aria-label="Bật tắt đổ bóng"
              >
                <span />
              </button>
            </div>

            {/* Mode & Size Controls */}
            <div className="st-bottom-row">
              <div className="st-mini-seg">
                {(["follow", "roam", "sleep"] as PetMode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={settings.petMode === m ? "active" : ""}
                    onClick={() => call("set_pet_mode", { mode: m })}
                  >
                    {m === "follow" ? "Theo chuột" : m === "roam" ? "Đi dạo" : "Ngủ"}
                  </button>
                ))}
              </div>

              {activeMeta.has2dSprite && activeMeta.key !== "custom_dog" && (
                <div className="st-mini-seg">
                  <button
                    type="button"
                    className={settings.dogRenderMode === "3d" ? "active" : ""}
                    onClick={() => call("set_dog_render_mode", { mode: "3d" })}
                  >
                    3D
                  </button>
                  <button
                    type="button"
                    className={settings.dogRenderMode === "2d" ? "active" : ""}
                    onClick={() => call("set_dog_render_mode", { mode: "2d" })}
                  >
                    2D
                  </button>
                </div>
              )}
            </div>

            <div className="st-size-row">
              <span>Kích thước</span>
              <input
                type="range"
                min={0.65}
                max={1.6}
                step={0.05}
                value={settings.petScale}
                onChange={(e) => call("set_pet_scale", { scale: Number(e.target.value) })}
              />
              <b>{Math.round(settings.petScale * 100)}%</b>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
