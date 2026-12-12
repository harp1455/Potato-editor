// R2 열쇠 금고: Cloudflare R2 연결의 키(Access Key ID·Secret)를 이 PC의 보안 저장소에만 둬요.
// (윈도우: 자격 증명 관리자, 맥: 키체인). 설정 파일·작업 파일·백업·오류 기록에는 들어가지 않아요.
// 화면 쪽(v2/src/core/r2vault.js)에서만 불러요. 값 자체는 기록(로그)에 남기지 않아요.
#[cfg(any(windows, target_os = "macos"))]
mod imp {
    const SERVICE: &str = "com.harp1455.potestudio.r2";
    fn entry(id: &str) -> Result<keyring::Entry, String> {
        if id.is_empty() || id.len() > 64 || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
            return Err("bad id".into());
        }
        keyring::Entry::new(SERVICE, id).map_err(|_| "store".to_string())
    }
    pub fn set(id: &str, value: &str) -> Result<(), String> {
        entry(id)?.set_password(value).map_err(|_| "store".to_string())
    }
    pub fn get(id: &str) -> Result<Option<String>, String> {
        match entry(id)?.get_password() {
            Ok(v) => Ok(Some(v)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(_) => Err("store".into()),
        }
    }
    pub fn del(id: &str) -> Result<(), String> {
        match entry(id)?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(_) => Err("store".into()),
        }
    }
}
#[cfg(not(any(windows, target_os = "macos")))]
mod imp {
    pub fn set(_: &str, _: &str) -> Result<(), String> { Err("none".into()) }
    pub fn get(_: &str) -> Result<Option<String>, String> { Err("none".into()) }
    pub fn del(_: &str) -> Result<(), String> { Err("none".into()) }
}

#[tauri::command]
pub fn r2_secret_set(id: String, value: String) -> Result<(), String> { imp::set(&id, &value) }
#[tauri::command]
pub fn r2_secret_get(id: String) -> Result<Option<String>, String> { imp::get(&id) }
#[tauri::command]
pub fn r2_secret_del(id: String) -> Result<(), String> { imp::del(&id) }
