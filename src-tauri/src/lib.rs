mod app;
mod domain;
mod shared;

use app::state::AppState;
use domain::{files, settings, ssh, sync, tools, vault};
use shared::local_key::{LOCAL_KEY, OsKeyStore, SYNC};
use std::sync::Mutex;
use tauri::{Emitter, Manager};

pub fn run() {
    let mut context = tauri::generate_context!();
    // Development gets its own data folder: its migrations would lock the installed app out of the
    // real `app.db`. An identifier passed with `--config` stays.
    if cfg!(debug_assertions) && context.config().identifier == "com.bobpark.bobty" {
        context.config_mut().identifier += ".dev";
    }
    tauri::Builder::default()
        // Must be first: a second launch focuses the existing window.
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            app::window::show_main(app)
        }))
        .plugin(
            tauri_plugin_log::Builder::new()
                .level(log::LevelFilter::Info)
                .build(),
        )
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_notification::init())
        .manage(app::updater::UpdateState::default())
        .manage(app::quit::Asking::default())
        .manage(app::notify::Notifier::default())
        .setup(|app| {
            // ponytail: a DB open failure aborts setup; add an error dialog (tauri-plugin-dialog,
            // as in vee-app) once real user data is at stake.
            let conn = shared::db::open(&app.path().app_data_dir()?.join("app.db"))?;
            app.manage(AppState {
                db: Mutex::new(conn),
                key_store: Box::new(OsKeyStore(LOCAL_KEY)),
                sync_store: Box::new(OsKeyStore(SYNC)),
                changed: Default::default(),
            });
            let forwards = settings::port_forwarding(&app.state::<AppState>().db.lock().unwrap())?;
            let handle = app.handle().clone();
            let look_every = std::time::Duration::from_secs(5);
            let ports = ssh::Ports::new(forwards, look_every, move |ports| {
                let _ = handle.emit(ssh::commands::PORTS, ports);
            });
            let handle = app.handle().clone();
            let sessions = ssh::Sessions::new(ports, move |connections| {
                let _ = handle.emit(ssh::commands::CONNECTIONS, connections);
            });
            let idle = std::time::Duration::from_secs(60);
            let links = ssh::FileLinks::new(idle, sessions.clone());
            let handle = app.handle().clone();
            let on_change = move |transfers: Vec<files::Transfer>| {
                app::notify::hear(&handle, &transfers);
                let _ = handle.emit(files::commands::TRANSFERS, transfers);
            };
            let handle = app.handle().clone();
            // Not through `state.vault`: the history isn't synced.
            let on_end = move |ended| {
                let added =
                    files::history::add(&handle.state::<AppState>().db.lock().unwrap(), &ended);
                match added {
                    Ok(()) => drop(handle.emit(files::commands::HISTORY, ())),
                    Err(e) => log::error!("a transfer is missing from the history: {e}"),
                }
            };
            app.manage(files::Queue::new(links.clone(), on_change, on_end));
            app.manage(links);
            app.manage(sessions);
            app.manage(ssh::commands::Prompts::default());
            let handle = app.handle().clone();
            app.manage(sync::Engine::new(gists()?, move |notice| {
                sync::commands::tell(&handle, notice)
            }));
            // After manage(): menu labels read the stored language.
            #[cfg(target_os = "macos")]
            {
                app.set_menu(app::menu::build(app.handle())?)?;
                app.on_menu_event(app::menu::on_event);
            }
            app::window::build_all(app)?;
            app::tray::create(app.handle())?;
            app::updater::spawn_periodic(app.handle().clone());
            tauri::async_runtime::spawn(sync::commands::run(app.handle().clone()));
            Ok(())
        })
        .on_window_event(app::window::hide_on_close)
        .invoke_handler(tauri::generate_handler![
            app::window::open_settings,
            app::window::hide_window,
            app::quit::answer_quit,
            app::autostart::get_autostart,
            app::autostart::set_autostart,
            app::notify_permission::get_notification_permission,
            app::notify_permission::request_notification_permission,
            app::updater::check_update,
            app::updater::get_update_status,
            app::updater::install_update_and_restart,
            files::commands::list_local,
            files::commands::find_local_folder,
            files::commands::find_remote_folder,
            files::commands::create_local_folder,
            files::commands::rename_local,
            files::commands::list_remote,
            files::commands::create_remote_folder,
            files::commands::create_remote_file,
            files::commands::pick_upload_files,
            files::commands::get_downloads_folder,
            files::commands::rename_remote,
            files::commands::delete_remote,
            files::commands::start_transfer,
            files::commands::answer_transfer,
            files::commands::cancel_transfer,
            files::commands::retry_transfer,
            files::commands::clear_transfers,
            files::commands::get_transfers,
            files::commands::show_in_finder,
            files::commands::get_transfer_history,
            files::commands::clear_transfer_history,
            files::commands::show_history_in_finder,
            settings::commands::get_theme,
            settings::commands::set_theme,
            settings::commands::get_locale,
            settings::commands::set_locale,
            settings::commands::get_auto_update,
            settings::commands::set_auto_update,
            settings::commands::get_port_forwarding,
            settings::commands::set_port_forwarding,
            settings::commands::get_shortcuts,
            settings::commands::set_shortcuts,
            ssh::commands::open_terminal,
            ssh::commands::answer_prompt,
            ssh::commands::write_terminal,
            ssh::commands::resize_terminal,
            ssh::commands::ack_terminal,
            ssh::commands::close_terminal,
            ssh::commands::close_all_terminals,
            ssh::commands::get_connections,
            ssh::commands::get_ports,
            ssh::commands::add_port,
            ssh::commands::remove_port,
            ssh::commands::open_port,
            ssh::commands::open_files,
            sync::commands::get_sync_status,
            sync::commands::look_for_vault,
            sync::commands::unlock_vault,
            sync::commands::import_vault,
            sync::commands::start_sync,
            sync::commands::sync_now,
            sync::commands::set_sync_enabled,
            sync::commands::change_sync_token,
            sync::commands::change_sync_passphrase,
            sync::commands::disconnect_sync,
            sync::commands::open_token_page,
            sync::commands::open_gist_page,
            tools::commands::get_stats,
            tools::commands::get_processes,
            tools::commands::get_docker,
            tools::commands::run_docker,
            ssh::commands::close_files,
            vault::commands::get_hosts,
            vault::commands::save_host,
            vault::commands::reveal_password,
            vault::commands::delete_host,
            vault::commands::get_groups,
            vault::commands::save_group,
            vault::commands::duplicate_group,
            vault::commands::delete_group,
            vault::commands::reset_secrets,
            vault::commands::get_keys,
            vault::commands::import_key,
            vault::commands::pick_key_file,
            vault::commands::import_key_file,
            vault::commands::generate_key,
            vault::commands::update_key,
            vault::commands::check_key_update,
            vault::commands::reveal_key_secret,
            vault::commands::export_key,
            vault::commands::delete_key,
            vault::commands::copy_text,
            vault::commands::read_clipboard,
            vault::commands::get_snippets,
            vault::commands::save_snippet,
            vault::commands::delete_snippet,
            vault::commands::get_known_hosts,
            vault::commands::delete_known_host,
        ])
        .build(context)
        .expect("error while building tauri application")
        .run(|_app, _event| {
            // Dock icon click with no visible window.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen {
                has_visible_windows: false,
                ..
            } = _event
            {
                app::window::show_main(_app);
            }
        });
}

/// Development can use another server than GitHub, such as `scripts/fake-gist.mjs`.
fn gists() -> shared::error::AppResult<sync::Gists> {
    #[cfg(debug_assertions)]
    if let Ok(api) = std::env::var("BOBTY_GIST_API") {
        return sync::Gists::at(&api);
    }
    sync::Gists::new()
}
