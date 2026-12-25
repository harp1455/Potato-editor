// 감자 편집기 앱 껍데기: 편집기 화면(dist/app)을 띄우고, 파일 저장·팩 받기·업데이트에 필요한 기능만 켜요
mod vault;

use std::sync::atomic::{AtomicBool, Ordering};
use tauri::Emitter;

// 닫기 전에 다 적기 (검수 122): 창을 닫으려 하면 편집기에 'pote-before-close'를 보내고, 편집기가 설정·기록·작업을 다 적은 뒤
// close_ready를 부르면 닫아요. 편집기가 close_guard로 '닫기 전에 알려 주세요'라고 한 때만 멈춰요 (그런 편집기가 아니면 예전처럼 바로 닫혀요).
// 편집기가 멈춰서 답이 없어도 5초 뒤에는 닫히고, 기다리는 동안 한 번 더 닫으면 바로 닫혀요
static GUARD: AtomicBool = AtomicBool::new(false);
static CLOSING: AtomicBool = AtomicBool::new(false);

#[tauri::command]
fn close_guard() {
    GUARD.store(true, Ordering::SeqCst);
}

#[tauri::command]
fn close_ready(window: tauri::Window) {
    let _ = window.destroy();
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_upload::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_http::init())   // 이 PC 안의 IOPaint, 그리고 Cloudflare R2(그림 가져오기·배포)에 써요
        .invoke_handler(tauri::generate_handler![vault::r2_secret_set, vault::r2_secret_get, vault::r2_secret_del, close_guard, close_ready])   // R2 키를 이 PC의 보안 저장소에 두기, 닫기 전에 다 적기
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if GUARD.load(Ordering::SeqCst) && !CLOSING.swap(true, Ordering::SeqCst) {
                    api.prevent_close();
                    let _ = window.emit("pote-before-close", ());
                    let w = window.clone();
                    std::thread::spawn(move || {
                        std::thread::sleep(std::time::Duration::from_secs(5));
                        let _ = w.destroy();
                    });
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("감자 편집기를 시작하지 못했어요");
}
