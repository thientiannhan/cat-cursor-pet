mod win32;

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::menu::{CheckMenuItem, MenuBuilder, MenuItem, PredefinedMenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, State, WindowEvent};

pub const PET_COLORS: [&str; 22] = [
    // Cats
    "black",
    "orange",
    "white",
    "calico",
    "ragdoll",
    "mochi",
    "galaxy",
    "shorthair",
    "tuxedo",
    "gray",
    "cream",
    // Dogs
    "samoyed",
    "shiba",
    "corgi",
    "shiba_black",
    "golden",
    "puppy3d",
    // Wild
    "kitsune",
    "panda",
    "capybara",
    "otter",
    // Custom 2D
    "custom_dog",
];

pub const PET_MODES: [&str; 3] = ["follow", "roam", "sleep"];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PetSettings {
    pub pet_color: String,
    pub pet_mode: String,
    pub pet_scale: f64,
    pub pet_enabled: bool,
    pub dog_render_mode: String,
    pub shading: bool,
}

impl Default for PetSettings {
    fn default() -> Self {
        Self {
            pet_color: "capybara".into(),
            pet_mode: "follow".into(),
            pet_scale: 1.0,
            pet_enabled: true,
            dog_render_mode: "3d".into(),
            shading: true,
        }
    }
}

struct AppState {
    settings: Mutex<PetSettings>,
    config_dir: PathBuf,
    pet_enabled: AtomicBool,
    toggle_item: Mutex<Option<CheckMenuItem<tauri::Wry>>>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct CursorPayload {
    x: f64,
    y: f64,
    screen_w: f64,
    screen_h: f64,
    left: bool,
    right: bool,
    middle: bool,
    busy: bool,
    left_clicks: u32,
    right_clicks: u32,
    middle_clicks: u32,
    scroll: f64,
    in_ui: bool,
}

fn settings_path(dir: &PathBuf) -> PathBuf {
    dir.join("settings.json")
}

fn load_settings(dir: &PathBuf) -> PetSettings {
    let mut s: PetSettings = std::fs::read_to_string(settings_path(dir))
        .ok()
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_default();
    if !PET_COLORS.contains(&s.pet_color.as_str()) {
        s.pet_color = "capybara".into();
    }
    if !PET_MODES.contains(&s.pet_mode.as_str()) || s.pet_mode == "sleep" {
        s.pet_mode = "follow".into();
    }
    if !matches!(s.dog_render_mode.as_str(), "3d" | "2d") {
        s.dog_render_mode = "3d".into();
    }
    s.pet_scale = s.pet_scale.clamp(0.6, 1.7);
    s
}

fn save_and_broadcast(app: &AppHandle) {
    let state = app.state::<AppState>();
    let snapshot = state.settings.lock().map(|s| s.clone()).ok();
    if let Some(s) = snapshot {
        if let Ok(json) = serde_json::to_string_pretty(&s) {
            let _ = std::fs::write(settings_path(&state.config_dir), json);
        }
        for label in ["studio", "pet-overlay"] {
            if let Some(w) = app.get_webview_window(label) {
                let _ = w.emit("settings-changed", &s);
            }
        }
    }
}

fn sync_overlay_visibility(app: &AppHandle) {
    let on = app.state::<AppState>().pet_enabled.load(Ordering::Relaxed);
    if let Some(w) = app.get_webview_window("pet-overlay") {
        if on {
            let _ = w.show();
            win32::apply_cat_click_through(&w);
            let _ = w.set_always_on_top(true);
            let _ = w.emit("pet-wake", ());
        } else {
            let _ = w.hide();
        }
    }
    if let Ok(g) = app.state::<AppState>().toggle_item.lock() {
        if let Some(item) = g.as_ref() {
            let _ = item.set_checked(on);
        }
    }
}

fn position_overlay(app: &AppHandle) -> (i32, i32, u32, u32, f64) {
    let mon = app
        .primary_monitor()
        .ok()
        .flatten()
        .or_else(|| app.available_monitors().ok().and_then(|m| m.into_iter().next()));
    let (x, y, w, h, scale) = if let Some(m) = mon {
        let p = m.position();
        let sz = m.size();
        (p.x, p.y, sz.width, sz.height, m.scale_factor())
    } else {
        (0, 0, 1920, 1080, 1.0)
    };
    if let Some(win) = app.get_webview_window("pet-overlay") {
        let _ = win.set_position(PhysicalPosition::new(x, y));
        let _ = win.set_size(PhysicalSize::new(w, h.saturating_sub(1).max(200)));
        let _ = win.set_always_on_top(true);
        win32::apply_cat_click_through(&win);
    }
    (x, y, w, h, scale)
}

#[tauri::command]
fn get_settings(state: State<'_, AppState>) -> PetSettings {
    state.settings.lock().map(|s| s.clone()).unwrap_or_default()
}

#[tauri::command]
fn set_pet_color(app: AppHandle, color: String) {
    if !PET_COLORS.contains(&color.as_str()) {
        return;
    }
    if let Ok(mut s) = app.state::<AppState>().settings.lock() {
        s.pet_color = color.clone();
        if s.pet_mode == "sleep" {
            s.pet_mode = "follow".into();
        }
    }
    save_and_broadcast(&app);
    if let Some(w) = app.get_webview_window("pet-overlay") {
        let _ = w.emit("pet-wake", ());
    }
}

#[tauri::command]
fn set_pet_mode(app: AppHandle, mode: String) {
    if !PET_MODES.contains(&mode.as_str()) {
        return;
    }
    if let Ok(mut s) = app.state::<AppState>().settings.lock() {
        s.pet_mode = mode;
    }
    save_and_broadcast(&app);
}

#[tauri::command]
fn set_pet_scale(app: AppHandle, scale: f64) {
    if let Ok(mut s) = app.state::<AppState>().settings.lock() {
        s.pet_scale = scale.clamp(0.6, 1.7);
    }
    save_and_broadcast(&app);
}

#[tauri::command]
fn set_pet_enabled(app: AppHandle, enabled: bool) {
    let state = app.state::<AppState>();
    state.pet_enabled.store(enabled, Ordering::Relaxed);
    if let Ok(mut s) = state.settings.lock() {
        s.pet_enabled = enabled;
        if enabled && s.pet_mode == "sleep" {
            s.pet_mode = "follow".into();
        }
    }
    save_and_broadcast(&app);
    sync_overlay_visibility(&app);
}

#[tauri::command]
fn set_dog_render_mode(app: AppHandle, mode: String) {
    let clean = if mode == "2d" { "2d" } else { "3d" };
    if let Ok(mut s) = app.state::<AppState>().settings.lock() {
        s.dog_render_mode = clean.into();
    }
    save_and_broadcast(&app);
}

#[tauri::command]
fn set_shading(app: AppHandle, shading: bool) {
    if let Ok(mut s) = app.state::<AppState>().settings.lock() {
        s.shading = shading;
    }
    save_and_broadcast(&app);
}

#[tauri::command]
fn toss_yarn(app: AppHandle) {
    for label in ["pet-overlay", "studio"] {
        if let Some(w) = app.get_webview_window(label) {
            let _ = w.emit("pet-toss", ());
        }
    }
}

#[tauri::command]
fn pet_action(app: AppHandle, action: String) {
    for label in ["pet-overlay", "studio"] {
        if let Some(w) = app.get_webview_window(label) {
            let _ = w.emit("pet-action", &action);
        }
    }
}

#[tauri::command]
fn show_studio(app: AppHandle) {
    if let Some(w) = app.get_webview_window("studio") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

#[tauri::command]
fn notify_custom_sprites(app: AppHandle) {
    for label in ["pet-overlay", "studio"] {
        if let Some(w) = app.get_webview_window(label) {
            let _ = w.emit("custom-sprites-updated", ());
        }
    }
}

fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let on = app.state::<AppState>().pet_enabled.load(Ordering::Relaxed);
    let open = MenuItem::with_id(app, "open", "Mở Cat Cursor Studio", true, None::<&str>)?;
    let toggle = CheckMenuItem::with_id(app, "toggle", "Bật thú cưng trên màn hình", true, on, None::<&str>)?;
    let yarn = MenuItem::with_id(app, "yarn", "Ném cuộn len", true, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(app, "quit", "Thoát Cat Cursor Pet", true, None::<&str>)?;

    if let Ok(mut g) = app.state::<AppState>().toggle_item.lock() {
        *g = Some(toggle.clone());
    }

    let menu = MenuBuilder::new(app)
        .items(&[&open, &toggle, &yarn, &sep, &quit])
        .build()?;

    let mut builder = TrayIconBuilder::with_id("cat-cursor-pet-tray")
        .tooltip("Cat Cursor Pet")
        .menu(&menu)
        .show_menu_on_left_click(false);
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }

    builder
        .on_menu_event(|app, ev| match ev.id().as_ref() {
            "open" => show_studio(app.clone()),
            "toggle" => {
                let cur = app.state::<AppState>().pet_enabled.load(Ordering::Relaxed);
                set_pet_enabled(app.clone(), !cur);
            }
            "yarn" => toss_yarn(app.clone()),
            "quit" => app.exit(0),
            _ => {}
        })
        .build(app)?;
    Ok(())
}

fn start_cursor_thread(app: AppHandle) {
    std::thread::spawn(move || {
        let (mut gx, mut gy, mut gw, mut gh, mut scale) = position_overlay(&app);
        let mut tick: u64 = 0;
        let mut last_sample = (i32::MIN, i32::MIN, false, false, false, false);
        let mut was_on = false;

        loop {
            std::thread::sleep(Duration::from_millis(16));
            tick = tick.wrapping_add(1);
            if tick % 180 == 0 {
                let next = position_overlay(&app);
                gx = next.0;
                gy = next.1;
                gw = next.2;
                gh = next.3;
                scale = next.4;
            }
            let Some((px, py, left, right, middle, busy)) = win32::get_cursor_and_buttons() else {
                continue;
            };
            let (lc, rc, mc, scroll) = win32::drain_raw_mouse();
            let on = app.state::<AppState>().pet_enabled.load(Ordering::Relaxed);
            if on {
                let sample = (px, py, left, right, middle, busy);
                let has_raw = lc > 0 || rc > 0 || mc > 0 || scroll.abs() > 0.001;
                if !was_on || sample != last_sample || has_raw || tick % 30 == 0 {
                    last_sample = sample;
                    if let Some(w) = app.get_webview_window("pet-overlay") {
                        let _ = w.emit(
                            "cursor-position",
                            CursorPayload {
                                x: (px - gx) as f64 / scale,
                                y: (py - gy) as f64 / scale,
                                screen_w: gw as f64 / scale,
                                screen_h: gh as f64 / scale,
                                left,
                                right,
                                middle,
                                busy,
                                left_clicks: lc,
                                right_clicks: rc,
                                middle_clicks: mc,
                                scroll,
                                in_ui: false,
                            },
                        );
                    }
                }
            }
            was_on = on;
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let handle = app.handle().clone();
            let config_dir = app
                .path()
                .app_config_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("cat-cursor-pet"));
            let _ = std::fs::create_dir_all(&config_dir);
            let settings = load_settings(&config_dir);
            let pet_on = settings.pet_enabled;

            app.manage(AppState {
                settings: Mutex::new(settings),
                config_dir,
                pet_enabled: AtomicBool::new(pet_on),
                toggle_item: Mutex::new(None),
            });

            setup_tray(&handle)?;
            position_overlay(&handle);
            sync_overlay_visibility(&handle);
            win32::start_raw_mouse_listener();
            start_cursor_thread(handle);
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == "studio" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    let on = window
                        .app_handle()
                        .state::<AppState>()
                        .pet_enabled
                        .load(Ordering::Relaxed);
                    if on {
                        api.prevent_close();
                        let _ = window.hide();
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_settings,
            set_pet_color,
            set_pet_mode,
            set_pet_scale,
            set_pet_enabled,
            set_dog_render_mode,
            set_shading,
            toss_yarn,
            pet_action,
            show_studio,
            notify_custom_sprites,
        ])
        .run(tauri::generate_context!())
        .expect("error while running cat-cursor-pet");
}
