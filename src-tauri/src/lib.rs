// 감자 편집기 앱 껍데기: 편집기 화면(dist/app)을 띄우고, 파일 저장·팩 받기·업데이트에 필요한 기능만 켜요
mod vault;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_upload::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_http::init())   // 이 PC 안의 IOPaint, 그리고 Cloudflare R2(그림 가져오기·배포)에 써요
        .invoke_handler(tauri::generate_handler![vault::r2_secret_set, vault::r2_secret_get, vault::r2_secret_del])   // R2 키를 이 PC의 보안 저장소에 두기
        .run(tauri::generate_context!())
        .expect("감자 편집기를 시작하지 못했어요");
}
