//! May Bobty show system notifications? macOS only: Windows asks nobody. The notification plugin
//! always answers "granted" on a desktop, so this asks the system itself.

use serde::Serialize;

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
pub enum Permission {
    Granted,
    Denied,
    NotAsked,
    /// Not started from an app bundle, so the system doesn't know the app.
    Unknown,
}

/// `None`: this system has no such permission.
#[tauri::command]
pub async fn get_notification_permission() -> Option<Permission> {
    #[cfg(target_os = "macos")]
    return Some(macos::get().await);
    #[cfg(not(target_os = "macos"))]
    None
}

/// The system asks only once. After a refusal its settings open instead.
#[tauri::command]
pub async fn request_notification_permission(app: tauri::AppHandle) -> Option<Permission> {
    #[cfg(target_os = "macos")]
    return Some(macos::request(&app).await);
    #[cfg(not(target_os = "macos"))]
    {
        let _ = app;
        None
    }
}

#[cfg(target_os = "macos")]
mod macos {
    use super::Permission;
    use block2::RcBlock;
    use objc2::runtime::Bool;
    use objc2_user_notifications::{
        UNAuthorizationOptions, UNAuthorizationStatus, UNUserNotificationCenter,
    };
    use std::sync::Mutex;
    use tokio::sync::oneshot;

    /// Without a bundle `currentNotificationCenter` throws, which would end the app.
    fn is_bundled() -> bool {
        std::env::current_exe().is_ok_and(|exe| exe.to_string_lossy().contains(".app/Contents/"))
    }

    pub async fn get() -> Permission {
        if !is_bundled() {
            return Permission::Unknown;
        }
        status().await.unwrap_or(Permission::Unknown)
    }

    pub async fn request(app: &tauri::AppHandle) -> Permission {
        let before = get().await;
        match before {
            Permission::NotAsked => {
                let _ = ask().await;
                get().await
            }
            Permission::Denied => {
                open_settings(&app.config().identifier);
                before
            }
            _ => before,
        }
    }

    /// The app's own page. The opener plugin forks, which hung here and opened nothing.
    fn open_settings(id: &str) {
        let page = "x-apple.systempreferences:com.apple.Notifications-Settings.extension";
        let opened = std::process::Command::new("/usr/bin/open")
            .arg(format!("{page}?id={id}"))
            .status();
        if !opened.as_ref().is_ok_and(|s| s.success()) {
            log::warn!("no notification settings: {opened:?}");
        }
    }

    // Not async: the blocks can't be held across an await.
    fn status() -> oneshot::Receiver<Permission> {
        let (tell, told) = oneshot::channel();
        let tell = Mutex::new(Some(tell));
        let block = RcBlock::new(
            move |settings: std::ptr::NonNull<objc2_user_notifications::UNNotificationSettings>| {
                // SAFETY: the system passes a valid object for the length of this call.
                let permission = match unsafe { settings.as_ref() }.authorizationStatus() {
                    UNAuthorizationStatus::NotDetermined => Permission::NotAsked,
                    UNAuthorizationStatus::Denied => Permission::Denied,
                    _ => Permission::Granted,
                };
                if let Some(tell) = tell.lock().unwrap().take() {
                    let _ = tell.send(permission);
                }
            },
        );
        UNUserNotificationCenter::currentNotificationCenter()
            .getNotificationSettingsWithCompletionHandler(&block);
        told
    }

    fn describe<T: std::fmt::Debug>(error: *mut T) -> Option<String> {
        // SAFETY: null, or a valid object for the length of the call.
        unsafe { error.as_ref() }.map(|e| format!("{e:?}"))
    }

    /// Ends when the user has answered.
    fn ask() -> oneshot::Receiver<()> {
        let (tell, told) = oneshot::channel();
        let tell = Mutex::new(Some(tell));
        let block = RcBlock::new(move |_: Bool, error| {
            if let Some(error) = describe(error) {
                log::warn!("no question about notifications: {error}");
            }
            if let Some(tell) = tell.lock().unwrap().take() {
                let _ = tell.send(());
            }
        });
        UNUserNotificationCenter::currentNotificationCenter()
            .requestAuthorizationWithOptions_completionHandler(
                UNAuthorizationOptions::Alert | UNAuthorizationOptions::Sound,
                &block,
            );
        told
    }
}
