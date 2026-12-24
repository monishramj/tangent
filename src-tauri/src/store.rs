use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use tauri::{AppHandle, Manager};

/// Names become file names (store) or secret file names, so keep them boring.
pub fn valid_name(s: &str) -> Result<&str, String> {
    if !s.is_empty() && s.len() <= 128 && !s.contains("..") && s.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | '-')) { Ok(s) } else { Err(format!("invalid name: {s:?}")) }
}
fn file_of(base: &Path, name: &str) -> Result<PathBuf, String> { Ok(base.join("store").join(format!("{}.json", valid_name(name)?))) }

/// One reader or writer of the library at a time. Quitting takes it too, so no write is cut short.
pub(crate) static DISK: Mutex<()> = Mutex::new(());
pub(crate) fn disk() -> MutexGuard<'static, ()> { DISK.lock().unwrap_or_else(|e| e.into_inner()) }

/// The course list cannot be made again, so its last good version is kept beside it.
const BACKED_UP: &str = "library";

/// None when there is no such document. A damaged one is set aside, never overwritten or trusted.
pub fn read(base: &Path, name: &str) -> Result<Option<Value>, String> {
    let _disk = disk();
    let file = file_of(base, name)?;
    match fs::read(&file) {
        Ok(bytes) => Ok(match serde_json::from_slice(&bytes) {
            Ok(value) => Some(value),
            Err(e) => {
                eprintln!("store: {name} is damaged ({e}); set aside");
                crate::life::set_aside(&file);
                if name != BACKED_UP { return Ok(None); }
                fs::read(file.with_extension("bak")).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok())
            }
        }),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

pub fn write(base: &Path, name: &str, value: &Value) -> Result<(), String> {
    let _disk = disk();
    let file = file_of(base, name)?;
    fs::create_dir_all(file.parent().unwrap()).map_err(|e| e.to_string())?;
    let bytes = serde_json::to_vec(value).map_err(|e| e.to_string())?;
    crate::life::replace(&file, &mut bytes.as_slice())?;
    // Written second: if this is cut short, the document itself is already whole.
    if name == BACKED_UP { let _ = crate::life::replace(&file.with_extension("bak"), &mut bytes.as_slice()); }
    Ok(())
}

pub fn delete(base: &Path, name: &str) -> Result<(), String> {
    let _disk = disk();
    match fs::remove_file(file_of(base, name)?) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
        _ => Ok(()),
    }
}

fn base(app: &AppHandle) -> Result<PathBuf, String> { app.path().app_data_dir().map_err(|e| e.to_string()) }

// Off the main thread: a long book is megabytes. The web side keeps the writes of one document in order.
#[tauri::command(async)]
pub fn store_read(app: AppHandle, name: String) -> Result<Option<Value>, String> { read(&base(&app)?, &name) }
#[tauri::command(async)]
pub fn store_write(app: AppHandle, name: String, value: Value) -> Result<(), String> { write(&base(&app)?, &name, &value) }
#[tauri::command(async)]
pub fn store_delete(app: AppHandle, name: String) -> Result<(), String> { delete(&base(&app)?, &name) }

/// Secrets live in `<appData>/secrets/<name>`, owner-only (0700 dir, 0600 file). The macOS Keychain was dropped:
/// unsigned dev builds changed identity every rebuild and prompted for the login password on each read.
/// ponytail: plaintext at rest, protected by file permissions only; encrypt or move back to the Keychain once builds are signed.
fn secret_file(base: &Path, name: &str) -> Result<PathBuf, String> { Ok(base.join("secrets").join(valid_name(name)?)) }

pub fn secret_get(base: &Path, name: &str) -> Result<Option<String>, String> {
    match fs::read_to_string(secret_file(base, name)?) {
        Ok(v) => Ok(Some(v)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}
/// Empty value deletes the secret. Values are never logged.
pub fn secret_set(base: &Path, name: &str, value: &str) -> Result<(), String> {
    secret_set_with(base, name, value, restrict_secret)
}

fn secret_set_with(base: &Path, name: &str, value: &str, restrict: fn(&Path) -> Result<(), String>) -> Result<(), String> {
    let file = secret_file(base, name)?;
    if value.is_empty() {
        return match fs::remove_file(&file) { Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()), _ => Ok(()) };
    }
    let dir = file.parent().unwrap();
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    restrict_dir(dir)?;
    let tmp = file.with_extension("tmp");
    // A leftover temp keeps its old ACL. Delete it so the new file is born private.
    match fs::remove_file(&tmp) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(e.to_string()),
        _ => {}
    }
    let mut open = fs::OpenOptions::new();
    open.write(true).create(true).truncate(true);
    #[cfg(unix)]
    { use std::os::unix::fs::OpenOptionsExt; open.mode(0o600); }
    let mut f = open.open(&tmp).map_err(|e| e.to_string())?;
    if let Err(error) = restrict(&tmp) {
        drop(f);
        let _ = fs::remove_file(&tmp);
        return Err(error);
    }
    if let Err(error) = std::io::Write::write_all(&mut f, value.as_bytes()) {
        drop(f);
        let _ = fs::remove_file(&tmp);
        return Err(error.to_string());
    }
    drop(f);
    fs::rename(&tmp, &file).map_err(|e| e.to_string())?;
    if let Err(error) = restrict(&file) {
        let _ = fs::remove_file(&file);
        return Err(error);
    }
    Ok(())
}

fn restrict_dir(dir: &Path) -> Result<(), String> {
    #[cfg(unix)]
    { use std::os::unix::fs::PermissionsExt; fs::set_permissions(dir, fs::Permissions::from_mode(0o700)).map_err(|e| e.to_string()) }
    #[cfg(windows)]
    owner_only(dir, true)
}

fn restrict_secret(path: &Path) -> Result<(), String> {
    #[cfg(unix)]
    { use std::os::unix::fs::PermissionsExt; fs::set_permissions(path, fs::Permissions::from_mode(0o600)).map_err(|e| e.to_string()) }
    #[cfg(windows)]
    owner_only(path, false)
}

/// Replace the DACL with one ACE for the current user. Inherited ACEs are blocked.
/// Directory ACEs are inheritable so a new secret file is born private.
#[cfg(windows)]
fn owner_only(path: &Path, inherit: bool) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Foundation::{CloseHandle, LocalFree, GENERIC_ALL};
    use windows_sys::Win32::Security::Authorization::{
        SetEntriesInAclW, SetNamedSecurityInfoW, EXPLICIT_ACCESS_W, SE_FILE_OBJECT, SET_ACCESS, TRUSTEE_IS_SID, TRUSTEE_IS_USER,
    };
    use windows_sys::Win32::Security::{
        GetTokenInformation, TokenUser, CONTAINER_INHERIT_ACE, DACL_SECURITY_INFORMATION, NO_INHERITANCE,
        OBJECT_INHERIT_ACE, PROTECTED_DACL_SECURITY_INFORMATION, TOKEN_QUERY, TOKEN_USER,
    };
    use windows_sys::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};
    unsafe {
        let mut token = std::ptr::null_mut();
        if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) == 0 {
            return Err(std::io::Error::last_os_error().to_string());
        }
        let mut needed = 0u32;
        GetTokenInformation(token, TokenUser, std::ptr::null_mut(), 0, &mut needed);
        let mut buf = vec![0u8; needed as usize];
        if needed == 0 || GetTokenInformation(token, TokenUser, buf.as_mut_ptr().cast(), needed, &mut needed) == 0 {
            CloseHandle(token);
            return Err(std::io::Error::last_os_error().to_string());
        }
        let sid = (*buf.as_ptr().cast::<TOKEN_USER>()).User.Sid;
        let mut entry = EXPLICIT_ACCESS_W::default();
        entry.grfAccessPermissions = GENERIC_ALL;
        entry.grfAccessMode = SET_ACCESS;
        entry.grfInheritance = if inherit { OBJECT_INHERIT_ACE | CONTAINER_INHERIT_ACE } else { NO_INHERITANCE };
        entry.Trustee.TrusteeForm = TRUSTEE_IS_SID;
        entry.Trustee.TrusteeType = TRUSTEE_IS_USER;
        entry.Trustee.ptstrName = sid.cast();
        let mut acl = std::ptr::null_mut();
        let built = SetEntriesInAclW(1, &entry, std::ptr::null(), &mut acl);
        if built != 0 {
            CloseHandle(token);
            return Err(format!("secret ACL: {built}"));
        }
        let wide: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
        let set = SetNamedSecurityInfoW(
            wide.as_ptr(), SE_FILE_OBJECT,
            DACL_SECURITY_INFORMATION | PROTECTED_DACL_SECURITY_INFORMATION,
            std::ptr::null_mut(), std::ptr::null_mut(), acl, std::ptr::null_mut(),
        );
        if !acl.is_null() { LocalFree(acl.cast()); }
        CloseHandle(token);
        if set != 0 { return Err(format!("secret ACL: {set}")); }
        Ok(())
    }
}

/// Count of ACEs, or an error if any ACE is not an allow for the current user.
/// An inheritable directory grant is stored as two ACEs (this folder, plus inherit-only).
#[cfg(windows)]
fn user_ace_count(path: &Path) -> Result<u16, String> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Foundation::{CloseHandle, LocalFree};
    use windows_sys::Win32::Security::Authorization::{GetNamedSecurityInfoW, SE_FILE_OBJECT};
    use windows_sys::Win32::Security::{
        EqualSid, GetAce, GetTokenInformation, TokenUser, ACCESS_ALLOWED_ACE, DACL_SECURITY_INFORMATION, TOKEN_QUERY, TOKEN_USER,
    };
    use windows_sys::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};
    unsafe {
        let mut token = std::ptr::null_mut();
        if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) == 0 {
            return Err(std::io::Error::last_os_error().to_string());
        }
        let mut needed = 0u32;
        GetTokenInformation(token, TokenUser, std::ptr::null_mut(), 0, &mut needed);
        let mut buf = vec![0u8; needed as usize];
        if needed == 0 || GetTokenInformation(token, TokenUser, buf.as_mut_ptr().cast(), needed, &mut needed) == 0 {
            CloseHandle(token);
            return Err(std::io::Error::last_os_error().to_string());
        }
        let user = (*buf.as_ptr().cast::<TOKEN_USER>()).User.Sid;
        let wide: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
        let mut dacl = std::ptr::null_mut();
        let mut sd = std::ptr::null_mut();
        let got = GetNamedSecurityInfoW(wide.as_ptr(), SE_FILE_OBJECT, DACL_SECURITY_INFORMATION,
            std::ptr::null_mut(), std::ptr::null_mut(), &mut dacl, std::ptr::null_mut(), &mut sd);
        if got != 0 || dacl.is_null() {
            CloseHandle(token);
            if !sd.is_null() { LocalFree(sd); }
            return Err(format!("secret ACL read: {got}"));
        }
        let count = (*dacl).AceCount;
        for i in 0..count {
            let mut ace = std::ptr::null_mut();
            if GetAce(dacl, i as u32, &mut ace) == 0 {
                CloseHandle(token);
                LocalFree(sd);
                return Err("secret ACE read".into());
            }
            let allowed = &*(ace as *const ACCESS_ALLOWED_ACE);
            let sid = (ace as *mut u8).add(std::mem::offset_of!(ACCESS_ALLOWED_ACE, SidStart)).cast();
            if allowed.Header.AceType != 0 || EqualSid(user, sid) == 0 {
                CloseHandle(token);
                LocalFree(sd);
                return Err("secret ACE is not an allow for the current user".into());
            }
        }
        CloseHandle(token);
        LocalFree(sd);
        Ok(count)
    }
}

/// Secrets the webview may read back. GIPHY keys are meant for client-side use (GIPHY's docs: call it from the client,
/// never proxy), so JS may fetch with it. Anything else (future paid API keys) is write-only from JS and only read in Rust,
/// so an injected script in the webview can't exfiltrate it.
const WEBVIEW_READABLE: &[&str] = &["giphy"];
fn webview_get(base: &Path, name: &str) -> Result<Option<String>, String> {
    if !WEBVIEW_READABLE.contains(&name) { return Err(format!("secret {name:?} is not readable from the webview")); }
    secret_get(base, name)
}

#[tauri::command]
pub fn get_secret(app: AppHandle, name: String) -> Result<Option<String>, String> { webview_get(&base(&app)?, &name) }
#[tauri::command]
pub fn set_secret(app: AppHandle, name: String, value: String) -> Result<(), String> { secret_set(&base(&app)?, &name, &value) }

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn tmp(name: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("tangent-store-test-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&p);
        fs::create_dir_all(&p).unwrap();
        p
    }

    #[test]
    fn roundtrip_overwrite_delete() {
        let base = tmp("roundtrip");
        assert_eq!(read(&base, "projects").unwrap(), None);
        write(&base, "projects", &json!([{"id": "p1"}])).unwrap();
        assert_eq!(read(&base, "projects").unwrap(), Some(json!([{"id": "p1"}])));
        write(&base, "projects", &json!([])).unwrap();
        assert_eq!(read(&base, "projects").unwrap(), Some(json!([])));
        assert_eq!(fs::read_dir(base.join("store")).unwrap().count(), 1, "no temp file stays");
        delete(&base, "projects").unwrap();
        delete(&base, "projects").unwrap();
        assert_eq!(read(&base, "projects").unwrap(), None);
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn rejects_bad_names() {
        let base = tmp("bad");
        for n in ["", "..", "a/b", "a\\b", "a..b", "a b", "../x", &"x".repeat(129)] {
            assert!(read(&base, n).is_err(), "{n:?}");
            assert!(write(&base, n, &json!(1)).is_err());
            assert!(delete(&base, n).is_err());
        }
        assert!(valid_name("ir-src_1.v2").is_ok());
        assert!(valid_name(&"x".repeat(128)).is_ok());
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn secrets_roundtrip_owner_only_and_reject_bad_names() {
        let base = tmp("secrets");
        for n in ["", "..", "a/b", "a b", "../giphy", &"x".repeat(129)] {
            assert!(secret_get(&base, n).unwrap_err().starts_with("invalid name"), "{n:?}");
            assert!(secret_set(&base, n, "v").unwrap_err().starts_with("invalid name"), "{n:?}");
        }
        assert_eq!(secret_get(&base, "giphy").unwrap(), None);
        secret_set(&base, "giphy", "abc").unwrap();
        assert_eq!(secret_get(&base, "giphy").unwrap(), Some("abc".into()));
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(fs::metadata(base.join("secrets/giphy")).unwrap().permissions().mode() & 0o777, 0o600);
            assert_eq!(fs::metadata(base.join("secrets")).unwrap().permissions().mode() & 0o777, 0o700);
        }
        secret_set(&base, "giphy", "").unwrap();
        secret_set(&base, "giphy", "").unwrap();
        assert_eq!(secret_get(&base, "giphy").unwrap(), None);
        let _ = fs::remove_dir_all(&base);
    }

    #[cfg(windows)]
    #[test]
    fn windows_secret_dacl_is_current_user_only() {
        let base = tmp("winacl");
        secret_set(&base, "giphy", "abc").unwrap();
        let dir = user_ace_count(&base.join("secrets")).unwrap();
        assert!((1..=2).contains(&dir), "{dir}");
        assert_eq!(user_ace_count(&base.join("secrets/giphy")).unwrap(), 1);
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn webview_reads_only_allowlisted_secrets() {
        let base = tmp("webview");
        secret_set(&base, "giphy", "g").unwrap();
        secret_set(&base, "anthropic", "a").unwrap();
        assert_eq!(webview_get(&base, "giphy").unwrap(), Some("g".into()));
        assert!(webview_get(&base, "anthropic").is_err());
        assert_eq!(secret_get(&base, "anthropic").unwrap(), Some("a".into())); // Rust side still reads it
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn restriction_failure_removes_the_secret_file() {
        let base = tmp("restrict");
        let err = secret_set_with(&base, "giphy", "abc", |_| Err("acl".into())).unwrap_err();
        assert_eq!(err, "acl");
        assert!(!base.join("secrets/giphy.tmp").exists());
        assert!(!base.join("secrets/giphy").exists());
        assert_eq!(secret_get(&base, "giphy").unwrap(), None);
        let _ = fs::remove_dir_all(&base);
    }

    #[cfg(unix)]
    #[test]
    fn stale_world_readable_tmp_is_tightened() {
        use std::os::unix::fs::PermissionsExt;
        let base = tmp("staletmp");
        fs::create_dir_all(base.join("secrets")).unwrap();
        let stale = base.join("secrets/giphy.tmp");
        fs::write(&stale, b"old").unwrap();
        fs::set_permissions(&stale, fs::Permissions::from_mode(0o644)).unwrap();
        secret_set(&base, "giphy", "new").unwrap();
        assert_eq!(fs::metadata(base.join("secrets/giphy")).unwrap().permissions().mode() & 0o777, 0o600);
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn a_damaged_file_is_set_aside_and_the_library_comes_back_from_its_backup() {
        let base = tmp("corrupt");
        write(&base, "library", &json!({"folders": ["f"]})).unwrap();
        for name in ["x", "library"] { fs::write(base.join(format!("store/{name}.json")), b"{nope").unwrap(); }
        assert_eq!(read(&base, "x").unwrap(), None);
        assert_eq!(read(&base, "library").unwrap(), Some(json!({"folders": ["f"]})));
        let kept = fs::read_dir(base.join("store")).unwrap().flatten().filter(|e| e.file_name().to_string_lossy().contains(".broken-")).count();
        assert_eq!(kept, 2);
        let _ = fs::remove_dir_all(&base);
    }
}
