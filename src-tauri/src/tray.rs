//! The little icon in the notification area. It is the only way in and out of an
//! app that deliberately has no titlebar and no taskbar button.

use std::sync::Mutex;
use tauri::menu::{MenuBuilder, MenuItemBuilder};
use tauri::tray::{TrayIcon, TrayIconBuilder};
use tauri::{AppHandle, Emitter, Manager};

/// Keeps the tray icon alive: Tauri removes it when the last handle drops.
#[allow(dead_code)]
pub struct Tray(pub Mutex<Option<TrayIcon>>);

pub fn build(app: &AppHandle) -> tauri::Result<()> {
    let feed_i = MenuItemBuilder::with_id("feed", "Feed a cookie").build(app)?;
    let play_i = MenuItemBuilder::with_id("play", "Play with the butterfly").build(app)?;
    let call_i = MenuItemBuilder::with_id("call", "Call them here").build(app)?;
    let kiss_i = MenuItemBuilder::with_id("kiss", "Nini kisses Nemo").build(app)?;
    let ride_i = MenuItemBuilder::with_id("ride", "Nini rides on Nemo").build(app)?;
    let sleep_i = MenuItemBuilder::with_id("sleep", "Nap / wake up").build(app)?;
    let update_i = MenuItemBuilder::with_id("update", "Check for updates…").build(app)?;
    let quit_i = MenuItemBuilder::with_id("quit", "Quit Nemo & Nini").build(app)?;

    let menu = MenuBuilder::new(app)
        .item(&feed_i)
        .item(&play_i)
        .item(&call_i)
        .item(&kiss_i)
        .item(&ride_i)
        .item(&sleep_i)
        .separator()
        .item(&update_i)
        .separator()
        .item(&quit_i)
        .build()?;

    let mut builder = TrayIconBuilder::with_id("nemo-nini")
        .tooltip("Nemo & Nini")
        .menu(&menu)
        .show_menu_on_left_click(true);

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }

    let tray = builder
        .on_menu_event(|app, event| match event.id().as_ref() {
            "feed" => {
                let _ = app.emit_to("main", "pets:feed", ());
            }
            "play" => {
                let _ = app.emit_to("main", "pets:play", ());
            }
            "call" => {
                let _ = app.emit_to("main", "pets:call", ());
            }
            "kiss" => {
                let _ = app.emit_to("main", "pets:kiss", ());
            }
            "ride" => {
                let _ = app.emit_to("main", "pets:ride", ());
            }
            "sleep" => {
                let _ = app.emit_to("main", "pets:sleep", ());
            }
            "update" => {
                let _ = app.emit_to("main", "pets:update", ());
            }
            "quit" => crate::quit(app),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            use tauri::tray::{MouseButton, TrayIconEvent};
            if let TrayIconEvent::DoubleClick {
                button: MouseButton::Left,
                ..
            } = event
            {
                let _ = tray.app_handle().emit_to("main", "pets:call", ());
            }
        })
        .build(app)?;

    app.manage(Tray(Mutex::new(Some(tray))));
    Ok(())
}
