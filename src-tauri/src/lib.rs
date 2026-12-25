use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{mpsc, Arc, Mutex};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
mod bootstrap;
mod checks;
mod devmode;
mod life;
mod llm;
mod menu;
mod pages;
mod store;
mod videos;
use tauri::{Emitter, Manager, RunEvent, State};

struct Process {
    child: Child,
    input: Option<mpsc::Sender<String>>,
    lines: mpsc::Receiver<Result<String, String>>,
    _tracked: Option<life::Tracked>,
    // Dropping the job kills uv and the python grandchild if the graceful close did not.
    #[cfg(windows)]
    job: Option<WindowsJob>,
}

const SIDECAR_EXITED: &str = "sidecar exited";
const ABORTED: &str = "Request aborted";

impl Process {
    fn new(mut child: Child) -> Self {
        let mut stdin = child.stdin.take().unwrap();
        let stdout = child.stdout.take().unwrap();
        let (tx, lines) = mpsc::channel();
        let (input, writes) = mpsc::channel::<String>();
        let errors = tx.clone();
        // Writing a large IR to a stalled child must stay inside the same timeout as reading its response.
        std::thread::spawn(move || {
            for line in writes {
                if let Err(e) = writeln!(stdin, "{line}").and_then(|()| stdin.flush()) {
                    let _ = errors.send(Err(e.to_string()));
                    break;
                }
            }
        });
        std::thread::spawn(move || {
            for line in BufReader::new(stdout).lines() {
                if tx.send(line.map_err(|e| e.to_string())).is_err() { return; }
            }
            let _ = tx.send(Err(SIDECAR_EXITED.into()));
        });
        Self { child, input: Some(input), lines, _tracked: None, #[cfg(windows)] job: None }
    }
}

impl Drop for Process {
    fn drop(&mut self) {
        // Closing stdin lets the RPC loop finish. The job/process group covers a stuck grandchild.
        self.input.take();
        let deadline = std::time::Instant::now() + Duration::from_millis(300);
        loop {
            match self.child.try_wait() {
                Ok(Some(_)) => break,
                Ok(None) if std::time::Instant::now() < deadline => std::thread::sleep(Duration::from_millis(20)),
                _ => {
                    let _ = self.child.kill();
                    let _ = self.child.wait();
                    break;
                }
            }
        }
        // A graceful exit still leaves grandchildren in the process group. Non-leaders make killpg fail.
        #[cfg(unix)]
        unsafe { libc::killpg(self.child.id() as i32, libc::SIGKILL); }
    }
}

// The handle is a pointer. Store it as an integer so the sidecar mutex can move across threads.
#[cfg(windows)]
struct WindowsJob(usize);
#[cfg(windows)]
unsafe impl Send for WindowsJob {}
#[cfg(windows)]
impl WindowsJob {
    fn attach(child: &Child) -> Result<Self, String> {
        use std::os::windows::io::AsRawHandle;
        use windows_sys::Win32::Foundation::HANDLE;
        use windows_sys::Win32::System::JobObjects::*;
        unsafe {
            let raw = CreateJobObjectW(std::ptr::null(), std::ptr::null());
            if raw.is_null() { return Err(std::io::Error::last_os_error().to_string()); }
            let job = Self(raw as usize);
            let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
            info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            if SetInformationJobObject(job.0 as HANDLE, JobObjectExtendedLimitInformation, (&info as *const JOBOBJECT_EXTENDED_LIMIT_INFORMATION).cast(), std::mem::size_of_val(&info) as u32) == 0
                || AssignProcessToJobObject(job.0 as HANDLE, child.as_raw_handle()) == 0 {
                return Err(std::io::Error::last_os_error().to_string());
            }
            Ok(job)
        }
    }
}
#[cfg(windows)]
impl Drop for WindowsJob {
    fn drop(&mut self) {
        if self.0 != 0 { unsafe { windows_sys::Win32::Foundation::CloseHandle(self.0 as windows_sys::Win32::Foundation::HANDLE); } }
    }
}

#[cfg(windows)]
fn resume(child: &Child) -> Result<(), String> {
    use std::os::windows::io::AsRawHandle;
    #[link(name = "ntdll")]
    unsafe extern "system" { fn NtResumeProcess(process: windows_sys::Win32::Foundation::HANDLE) -> i32; }
    if unsafe { NtResumeProcess(child.as_raw_handle()) } < 0 { Err("Could not resume the sidecar".into()) } else { Ok(()) }
}

#[derive(Default)]
struct Sidecar {
    proc: Option<Process>,
    next_id: u64,
}

/// Python processes, each doing one request at a time:
/// `voice` speaks (gigabytes; only for the video being made), `reader` reads a new file at background priority and
/// waits while a video is being made, `quick` does short text work (sections, page counts, formulas) for the screen.
/// `files` lists, downloads and deletes voices for Settings, and goes after every request.
#[derive(Default)]
struct State_ {
    voice: Arc<Mutex<Sidecar>>,
    reader: Arc<Mutex<Sidecar>>,
    quick: Arc<Mutex<Sidecar>>,
    files: Arc<Mutex<Sidecar>>,
    requests: Mutex<Requests>,
}

#[derive(Default)]
struct Requests {
    next_id: u32,
    active: HashMap<u32, Arc<AtomicBool>>,
}

impl Requests {
    fn begin(&mut self) -> Result<u32, String> {
        self.next_id = self.next_id.checked_add(1).ok_or("Request IDs exhausted")?;
        self.active.insert(self.next_id, Arc::new(AtomicBool::new(false)));
        Ok(self.next_id)
    }

    fn cancel(&mut self, id: u32) {
        if let Some(request) = self.active.remove(&id) { request.store(true, Ordering::Release); }
    }
}

impl State_ {
    fn request(&self, id: Option<u32>) -> Result<Option<Arc<AtomicBool>>, String> {
        id.map(|id| self.requests.lock().map_err(|e| e.to_string())?.active.get(&id).cloned().ok_or_else(|| ABORTED.into())).transpose()
    }

    fn cancel_all(&self) {
        if let Ok(mut requests) = self.requests.lock() {
            for (_, request) in requests.active.drain() { request.store(true, Ordering::Release); }
        }
    }

    fn connection(&self, method: &str) -> Arc<Mutex<Sidecar>> {
        Arc::clone(match method { "tts_align" | "tts_warm" => &self.voice, "ingest_pdf" => &self.reader, m if m.starts_with("voice_") => &self.files, _ => &self.quick })
    }
}

/// Exists while a video is being made; the reader looks for it between pieces of a book.
fn making_file() -> PathBuf { std::env::temp_dir().join(format!("tangent-making-{}", std::process::id())) }

/// The end of the app, from quit, window close or a signal: nothing started here outlives it, and no write is cut short.
fn close(app: &tauri::AppHandle) {
    app.state::<bootstrap::Setup>().cancel();
    app.state::<State_>().cancel_all();
    life::CHILDREN.kill_all();
    let _ = std::fs::remove_file(making_file());
    std::mem::forget(store::disk());
    life::step_aside();
}

/// After quit starts, every failure is only the closing itself.
pub(crate) fn unless_closing(error: String) -> String { if life::CHILDREN.closing() { life::CLOSING.into() } else { error } }

pub(crate) fn sidecar_dir(override_dir: Option<PathBuf>, manifest: &Path, dev: bool) -> Result<PathBuf, String> {
    if let Some(dir) = override_dir {
        if dir.as_os_str().is_empty() { return Err("TANGENT_SIDECAR_DIR must not be empty".into()); }
        return Ok(dir);
    }
    if dev { return Ok(manifest.join("../sidecar")); }
    // Same directory the packaged spawn uses: <resources>/runtime/sidecar, recorded at startup.
    bootstrap::recorded_sidecar().ok_or_else(|| "Packaged sidecar is <resources>/runtime/sidecar; startup has not recorded the app resources".into())
}

/// Shared heavy-work thread budget: ~30% of cores, max 6, at least 1.
fn sidecar_threads() -> usize {
    std::env::var("TANGENT_SIDECAR_THREADS").ok().and_then(|v| v.parse().ok()).filter(|&n| n > 0)
        .unwrap_or_else(|| (std::thread::available_parallelism().map_or(4, |n| n.get()) * 3 / 10).max(1)).min(6)
}

fn spawn(background: bool) -> Result<Process, String> {
    let mut cmd = if cfg!(debug_assertions) {
        let dir = sidecar_dir(std::env::var_os("TANGENT_SIDECAR_DIR").map(PathBuf::from), Path::new(env!("CARGO_MANIFEST_DIR")), true)?
            .canonicalize().map_err(|e| format!("sidecar directory: {e}"))?;
        let dirs = llm::search_dirs(&std::env::var("PATH").unwrap_or_default(), &llm::home_dir());
        let uv = llm::resolve("uv", &dirs).ok_or("uv not found in PATH, ~/.local/bin or /opt/homebrew/bin")?;
        let mut cmd = Command::new(uv);
        cmd.arg("run").arg("--project").arg(&dir).args(["python", "-m", "tangent_sidecar"])
            .current_dir(&dir).env("PATH", std::env::join_paths(&dirs).map_err(|e| e.to_string())?);
        cmd
    } else {
        let runtime = bootstrap::runtime()?;
        let mut cmd = Command::new(runtime.python());
        cmd.args(["-m", "tangent_sidecar"]).current_dir(runtime.project())
            .env("HF_HOME", runtime.data.join("models")).env("PYTHONNOUSERSITE", "1")
            .env("PYTHONDONTWRITEBYTECODE", "1");
        cmd
    };
    cmd
        .env("TANGENT_PARENT_PID", std::process::id().to_string()) // the sidecar's watchdog exits when we do
        .env("TANGENT_SIDECAR_THREADS", sidecar_threads().to_string())
        .env("TANGENT_MAKING_FILE", making_file())
        .env("TANGENT_WORK_CLASS", if background { "background" } else { "foreground" })
        .stdin(Stdio::piped())
        .stdout(Stdio::piped());
    if let Some(log) = devmode::file() { cmd.stderr(log); } // dev mode: Python tracebacks land in dev.log
    #[cfg(unix)]
    std::os::unix::process::CommandExt::process_group(&mut cmd, 0);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000 | 0x00000004); // CREATE_NO_WINDOW | CREATE_SUSPENDED, so it joins the job before spawning python
    }
    let (child, tracked) = life::CHILDREN.spawn(&mut cmd)?;
    let mut proc = Process::new(child);
    proc._tracked = Some(tracked);
    #[cfg(windows)]
    {
        proc.job = Some(WindowsJob::attach(&proc.child)?);
        if let Err(error) = resume(&proc.child) {
            drop(proc);
            return Err(error);
        }
    }
    Ok(proc)
}

/// One request, answered in turn. A sidecar that died or went quiet is replaced once and asked again.
/// `timeout` is the longest silence allowed: every progress line starts it anew.
struct Ask<'a> {
    method: &'a str,
    params: &'a Value,
    timeout: Duration,
    request: Option<&'a AtomicBool>,
    /// Heavy work is ended when it is cancelled; short work just finishes.
    stoppable: bool,
}

fn ask(s: &mut Sidecar, a: &Ask, start: impl Fn() -> Result<Process, String>, mut progress: impl FnMut(Value)) -> Result<Value, String> {
    check_request(a.request)?;
    let mut failure = String::new();
    for _ in 0..2 {
        if s.proc.is_none() {
            match start() {
                Ok(process) => s.proc = Some(process),
                Err(e) if failure.is_empty() => return Err(format!("sidecar did not start: {e}")),
                Err(_) => break,
            }
        }
        match exchange(s, a, &mut progress) {
            Ok(mut answer) => return match answer["error"].as_str() {
                Some(e) => Err(e.to_string()),
                None => Ok(answer["result"].take()),
            },
            Err(e) => {
                s.proc = None; // Kill after a transport failure; never read a stale response.
                if e == ABORTED { return Err(e); }
                eprintln!("sidecar: {} failed: {e}", a.method);
                failure = e;
            }
        }
        check_request(a.request)?;
    }
    Err(format!("sidecar stopped working: {failure}"))
}

fn exchange(s: &mut Sidecar, a: &Ask, progress: &mut impl FnMut(Value)) -> Result<Value, String> {
    let id = s.next_id + 1;
    let line = json!({"id": id, "method": a.method, "params": a.params}).to_string();
    check_request(a.request)?;
    s.next_id = id;
    let process = s.proc.as_mut().unwrap();
    process.input.as_ref().ok_or("sidecar stdin is closed")?.send(line).map_err(|_| SIDECAR_EXITED.to_string())?;
    let mut limit = life::Limit::new(a.timeout);
    loop {
        if a.stoppable { check_request(a.request)?; }
        let left = limit.left();
        if left.is_zero() { return Err("sidecar timed out".into()); }
        let line = match process.lines.recv_timeout(left.min(Duration::from_millis(100))) {
            Ok(line) => line?,
            Err(mpsc::RecvTimeoutError::Timeout) => continue,
            Err(mpsc::RecvTimeoutError::Disconnected) => return Err(SIDECAR_EXITED.into()),
        };
        let r: Value = serde_json::from_str(&line).map_err(|e| e.to_string())?;
        if r["id"] != id { return Err(format!("id mismatch: {}", r["id"])); }
        match r.get("progress") {
            Some(value) => { progress(value.clone()); limit = life::Limit::new(a.timeout); }
            None => return Ok(r),
        }
    }
}

fn check_request(request: Option<&AtomicBool>) -> Result<(), String> {
    if request.is_some_and(|request| request.load(Ordering::Acquire)) { Err(ABORTED.into()) } else { Ok(()) }
}

#[tauri::command]
fn begin_request(state: State<'_, State_>) -> Result<u32, String> {
    state.requests.lock().map_err(|e| e.to_string())?.begin()
}

#[tauri::command]
fn cancel_request(state: State<'_, State_>, request_id: u32) -> Result<(), String> {
    state.requests.lock().map_err(|e| e.to_string())?.cancel(request_id);
    Ok(())
}

/// Wait for a sidecar's turn, giving up as soon as the request is cancelled.
fn take_turn<'a, T>(sidecar: &'a Mutex<T>, request: Option<&AtomicBool>) -> Result<std::sync::MutexGuard<'a, T>, String> {
    loop {
        check_request(request)?;
        match sidecar.try_lock() {
            Ok(guard) => return Ok(guard),
            Err(std::sync::TryLockError::WouldBlock) => std::thread::sleep(Duration::from_millis(20)),
            Err(std::sync::TryLockError::Poisoned(e)) => return Ok(e.into_inner()),
        }
    }
}

#[tauri::command]
async fn sidecar_call(app: tauri::AppHandle, state: State<'_, State_>, method: String, mut params: Value, timeout_ms: Option<u64>, request_id: Option<u32>) -> Result<Value, String> {
    let request = state.request(request_id)?;
    let connection = state.connection(&method);
    let stoppable = !Arc::ptr_eq(&connection, &state.quick);
    tauri::async_runtime::spawn_blocking(move || {
        let mut sidecar = take_turn(&connection, request.as_deref())?;
        let ingest = method == "ingest_pdf";
        let original = params["path"].clone();
        if matches!(method.as_str(), "ingest_pdf" | "repair_sections") || (method == "pdf_info" && params["original"] != true) {
            if let Some(path) = original.as_str() {
                let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
                let resolved = pages::source_path(&base, std::path::Path::new(path))?;
                params["path"] = json!(resolved);
            }
        }
        let a = Ask { method: &method, params: &params, timeout: Duration::from_millis(timeout_ms.unwrap_or(300_000)), request: request.as_deref(), stoppable };
        let voice_file = method.starts_with("voice_");
        let answer = ask(&mut sidecar, &a, || spawn(ingest), |value| {
            if ingest { let _ = app.emit("ingest-progress", json!({"path": original, "progress": value})); }
            else if voice_file { let _ = app.emit("voice-progress", value); }
        });
        if voice_file { sidecar.proc = None; }
        answer
    }).await.map_err(|e| e.to_string())?.map_err(unless_closing)
}

/// The order of heavy work: the video first. While one is being made a book being read waits between its pieces;
/// afterwards the narrator goes, so the two never hold their gigabytes together for long.
#[tauri::command]
async fn video_making(state: State<'_, State_>, on: bool) -> Result<(), String> {
    if on { return std::fs::write(making_file(), b"").map_err(|e| e.to_string()); }
    let _ = std::fs::remove_file(making_file());
    let voice = Arc::clone(&state.voice);
    tauri::async_runtime::spawn_blocking(move || {
        let mut voice = take_turn(&voice, None)?;
        if !making_file().exists() { voice.proc = None; } // unless the next video started meanwhile
        Ok(())
    }).await.map_err(|e| e.to_string())?
}

/// SIGTERM/SIGINT (pkill, Ctrl-C) skip the normal exit path, which would orphan the sidecar.
/// The handler only writes to a pipe (async-signal-safe); a thread then runs the same cleanup as quit.
#[cfg(unix)]
fn exit_on_signal(app: tauri::AppHandle) {
    static WRITE_FD: std::sync::atomic::AtomicI32 = std::sync::atomic::AtomicI32::new(-1);
    extern "C" fn on_signal(_: i32) {
        let fd = WRITE_FD.load(std::sync::atomic::Ordering::Relaxed);
        unsafe { libc::write(fd, [0u8].as_ptr().cast(), 1); }
    }
    let mut fds = [0i32; 2];
    if unsafe { libc::pipe(fds.as_mut_ptr()) } != 0 { return; }
    WRITE_FD.store(fds[1], std::sync::atomic::Ordering::Relaxed);
    unsafe {
        libc::signal(libc::SIGTERM, on_signal as extern "C" fn(i32) as libc::sighandler_t);
        libc::signal(libc::SIGINT, on_signal as extern "C" fn(i32) as libc::sighandler_t);
    }
    std::thread::spawn(move || {
        let mut byte = [0u8];
        while unsafe { libc::read(fds[0], byte.as_mut_ptr().cast(), 1) } < 0 {} // retry on EINTR
        close(&app);
        app.exit(0);
        // The event loop may be wedged; the sidecar is already gone, so do not linger.
        std::thread::sleep(Duration::from_secs(3));
        std::process::exit(0);
    });
}


/// Message shown when Linux cannot composite the window. `None` means rendering looks available.
#[cfg(any(test, target_os = "linux"))]
fn graphics_fix(webkit: bool, gpu: bool) -> Option<&'static str> {
    if !webkit {
        Some("WebKitGTK is not installed, so Tangent cannot draw its window. Install libwebkit2gtk-4.1. If the window is blank, quit and relaunch with WEBKIT_DISABLE_COMPOSITING_MODE=1.")
    } else if !gpu {
        Some("WebKitGTK cannot use the GPU, so the window may stay blank. Quit and relaunch with WEBKIT_DISABLE_COMPOSITING_MODE=1.")
    } else {
        None
    }
}

#[cfg(target_os = "linux")]
fn library_loads(name: &str) -> bool {
    let Ok(c) = std::ffi::CString::new(name) else { return false };
    unsafe {
        let handle = libc::dlopen(c.as_ptr(), libc::RTLD_LAZY);
        if handle.is_null() { return false; }
        libc::dlclose(handle);
        true
    }
}

#[cfg(target_os = "linux")]
fn webkit_present() -> bool {
    ["libwebkit2gtk-4.1.so.0", "libwebkit2gtk-4.1.so", "libwebkit2gtk-4.0.so.37", "libwebkit2gtk-4.0.so"]
        .into_iter().any(library_loads)
}

#[cfg(target_os = "linux")]
fn gpu_rendering_available() -> bool {
    if std::env::var_os("WEBKIT_DISABLE_COMPOSITING_MODE").is_some() { return true; }
    let Ok(name) = std::ffi::CString::new("libEGL.so.1") else { return false };
    unsafe {
        let handle = libc::dlopen(name.as_ptr(), libc::RTLD_LAZY);
        if handle.is_null() { return false; }
        let get = libc::dlsym(handle, c"eglGetDisplay".as_ptr());
        let init = libc::dlsym(handle, c"eglInitialize".as_ptr());
        let ok = if get.is_null() || init.is_null() { false } else {
            let get: unsafe extern "C" fn(isize) -> *mut std::ffi::c_void = std::mem::transmute(get);
            let init: unsafe extern "C" fn(*mut std::ffi::c_void, *mut i32, *mut i32) -> i32 = std::mem::transmute(init);
            let display = get(0);
            if display.is_null() { false } else {
                let (mut major, mut minor) = (0, 0);
                init(display, &mut major, &mut minor) == 1
            }
        };
        libc::dlclose(handle);
        ok
    }
}

#[cfg(target_os = "linux")]
fn warn_graphics(app: &tauri::AppHandle) {
    let Some(msg) = graphics_fix(webkit_present(), gpu_rendering_available()) else { return };
    eprintln!("Tangent: {msg}");
    use tauri_plugin_dialog::{DialogExt, MessageDialogKind};
    app.dialog().message(msg).title("Tangent").kind(MessageDialogKind::Warning).show(|_| {});
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .manage(State_::default())
        .manage(bootstrap::Setup::default())
        .register_uri_scheme_protocol("setup", |_, request| bootstrap::response(request))
        .on_menu_event(|app, event| menu::on_click(app, event.id().0.as_str()))
        .setup(|app| {
            let data = app.path().app_data_dir()?;
            let handle = app.handle().clone();
            let alone = life::only_copy(&data, move || {
                let Some(window) = handle.get_webview_window("main").or_else(|| handle.get_webview_window("bootstrap")) else { return };
                let _ = (window.unminimize(), window.show(), window.set_focus());
            });
            match alone {
                Ok(true) => {}
                Ok(false) => std::process::exit(0), // the copy already open comes forward
                Err(e) => eprintln!("Tangent: cannot tell whether another copy is open ({e})"),
            }
            std::thread::spawn(move || life::sweep(&data, &std::env::temp_dir()));
            devmode::setup(app.handle());
            menu::install(app.handle())?;
            #[cfg(target_os = "linux")]
            warn_graphics(app.handle());
            bootstrap::setup(app.handle())?;
            #[cfg(unix)]
            exit_on_signal(app.handle().clone());
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == "bootstrap" && matches!(event, tauri::WindowEvent::CloseRequested { .. }) {
                // A successful setup shows main before closing the setup window.
                if bootstrap::runtime().is_err() { window.app_handle().exit(0); }
            }
        })
        .invoke_handler(tauri::generate_handler![bootstrap::bootstrap_status, bootstrap::bootstrap_start, bootstrap::bootstrap_cancel, checks::launch_checks, pages::pdf_page, sidecar_call, video_making, llm::llm_complete, begin_request, cancel_request, devmode::dev_log, devmode::dev_mode, devmode::dev_log_tail, devmode::set_dev_mode, videos::save_video_bundle, videos::list_video_bundles, videos::load_video_bundle, videos::delete_video_bundle, store::store_read, store::store_write, store::store_delete, store::get_secret, store::set_secret, menu::sync_menu, menu::open_link])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, e| {
            // Exit covers window close and quit; ExitRequested fires first, so kill there too.
            if matches!(e, RunEvent::Exit | RunEvent::ExitRequested { .. }) {
                static CLOSED: std::sync::Once = std::sync::Once::new();
                CLOSED.call_once(|| close(app)); // the disk lock is taken for good
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A request with no way to start a second sidecar.
    fn call(s: &mut Sidecar, method: &str, params: Value, timeout: Duration) -> Result<Value, String> {
        ask(s, &Ask { method, params: &params, timeout, request: None, stoppable: true }, || Err("no second one".into()), |_| {})
    }
    fn sh(script: &str) -> Process {
        Process::new(Command::new("sh").args(["-c", script]).stdin(Stdio::piped()).stdout(Stdio::piped()).spawn().unwrap())
    }

    fn fake_sidecar() -> Sidecar {
        let child = Command::new("sh")
            .args(["-c", r#"i=0; while IFS= read -r line; do
                i=$((i+1))
                case "$line" in *slow*) sleep 0.5;; esac
                printf '{"id":%s,"result":"pong"}\n' "$i"
            done"#])
            .stdin(Stdio::piped()).stdout(Stdio::piped()).spawn().unwrap();
        Sidecar { proc: Some(Process::new(child)), next_id: 0 }
    }

    #[test]
    fn narration_reading_and_quick_work_never_wait_for_each_other() {
        let state = State_::default();
        let lanes = ["tts_align", "ingest_pdf", "section_text"].map(|m| state.connection(m));
        assert!(!Arc::ptr_eq(&lanes[0], &lanes[1]) && !Arc::ptr_eq(&lanes[1], &lanes[2]) && !Arc::ptr_eq(&lanes[0], &lanes[2]));
        assert!(Arc::ptr_eq(&lanes[0], &state.connection("tts_warm")));
        let files = state.connection("voice_download");
        assert!(lanes.iter().all(|lane| !Arc::ptr_eq(lane, &files)) && Arc::ptr_eq(&files, &state.connection("voice_status")));
        for m in ["ping", "pdf_info", "list_sections", "enrich_formulas"] { assert!(Arc::ptr_eq(&lanes[2], &state.connection(m)), "{m}"); }
    }

    #[test]
    fn a_canceled_request_leaves_the_queue_without_its_turn() {
        let state = State_::default();
        let id = state.requests.lock().unwrap().begin().unwrap();
        let request = state.request(Some(id)).unwrap().unwrap();
        let held = state.voice.lock().unwrap();
        let voice = Arc::clone(&state.voice);
        let (tx, rx) = mpsc::channel();
        let waiter = std::thread::spawn(move || {
            tx.send(take_turn(&voice, Some(&request)).map(|_| ())).unwrap();
        });
        state.requests.lock().unwrap().cancel(id);
        assert_eq!(rx.recv_timeout(Duration::from_secs(1)).unwrap().unwrap_err(), ABORTED);
        assert!(state.request(Some(id)).is_err(), "a delayed work command must also be rejected");
        drop(held);
        waiter.join().unwrap();
        assert!(take_turn(&state.voice, None).is_ok(), "the next request can use the queue");
    }

    #[test]
    fn a_dead_or_silent_sidecar_is_replaced_once_and_asked_again() {
        let good = r#"read line; printf '{"id":%s,"result":"spoken"}\n' "$(echo "$line" | sed 's/.*"id":\([0-9]*\).*/\1/')""#;
        let params = json!({});
        let a = Ask { method: "tts_align", params: &params, timeout: Duration::from_millis(400), request: None, stoppable: true };
        for broken in ["exit 0", "sleep 5", "read line; echo garbage; sleep 5"] {
            let mut s = Sidecar { proc: Some(sh(broken)), next_id: 0 };
            let starts = std::cell::Cell::new(0);
            let start = |script: &'static str| { starts.set(starts.get() + 1); Ok(sh(script)) };
            assert_eq!(ask(&mut s, &a, || start(good), |_| {}).unwrap(), "spoken", "{broken}");
            assert_eq!(starts.get(), 1);
            s.proc = Some(sh(broken));
            assert!(ask(&mut s, &a, || start("exit 0"), |_| {}).unwrap_err().starts_with("sidecar stopped working"));
            assert_eq!(starts.get(), 2, "one replacement, not a loop");
            assert!(s.proc.is_none());
        }
    }

    #[test]
    fn cancelling_ends_heavy_work_but_lets_short_work_finish() {
        let params = json!({});
        for (stoppable, expected) in [(true, Err(ABORTED.to_string())), (false, Ok(json!("done")))] {
            let request = AtomicBool::new(false);
            let mut s = Sidecar { proc: Some(sh(r#"read line; sleep 0.4; echo '{"id":1,"result":"done"}'; read line"#)), next_id: 0 };
            let a = Ask { method: "m", params: &params, timeout: Duration::from_secs(5), request: Some(&request), stoppable };
            let result = std::thread::scope(|scope| {
                scope.spawn(|| { std::thread::sleep(Duration::from_millis(50)); request.store(true, Ordering::Release); });
                ask(&mut s, &a, || panic!("no restart"), |_| {})
            });
            assert_eq!(result, expected);
            assert_eq!(s.proc.is_none(), stoppable);
        }
    }

    #[cfg(unix)]
    #[test]
    fn sigterm_pipe_wakes_reader() {
        // The handler's only job is one pipe write; prove the write/read contract it relies on.
        let mut fds = [0i32; 2];
        assert_eq!(unsafe { libc::pipe(fds.as_mut_ptr()) }, 0);
        unsafe { libc::write(fds[1], [0u8].as_ptr().cast(), 1); }
        let mut b = [1u8];
        assert_eq!(unsafe { libc::read(fds[0], b.as_mut_ptr().cast(), 1) }, 1);
    }

    #[test]
    fn resolver_override_dev_and_bundle() {
        let manifest = Path::new(env!("CARGO_MANIFEST_DIR"));
        assert_eq!(sidecar_dir(Some("/custom/sidecar".into()), manifest, false).unwrap(), PathBuf::from("/custom/sidecar"));
        assert_eq!(sidecar_dir(None, manifest, true).unwrap(), manifest.join("../sidecar"));
        assert!(sidecar_dir(None, manifest, false).is_err());
        assert!(sidecar_dir(Some("".into()), manifest, true).is_err());
        let resources = Path::new("/Applications/Tangent.app/Contents/Resources");
        assert_eq!(bootstrap::bundled_sidecar(resources), resources.join("runtime").join("sidecar"));
        let data = Path::new("/tmp/tangent-runtime");
        assert_eq!(bootstrap::python_at(data, false), data.join("env/bin/python"));
        assert_eq!(bootstrap::python_at(data, true), data.join("env/Scripts/python.exe"));
    }

    #[test]
    fn linux_graphics_message_names_the_fix() {
        assert!(graphics_fix(true, true).is_none());
        let missing = graphics_fix(false, false).unwrap();
        assert!(missing.contains("libwebkit2gtk-4.1") && missing.contains("WEBKIT_DISABLE_COMPOSITING_MODE=1"));
        let gpu = graphics_fix(true, false).unwrap();
        assert!(gpu.contains("WEBKIT_DISABLE_COMPOSITING_MODE=1"));
    }

    #[test]
    fn slow_work_does_not_block_ping() {
        let state = State_::default();
        *state.connection("ingest_pdf").lock().unwrap() = fake_sidecar();
        *state.connection("ping").lock().unwrap() = fake_sidecar();
        let work = state.connection("ingest_pdf");
        assert!(!Arc::ptr_eq(&work, &state.connection("tts_align")));
        let (started, waiting) = mpsc::channel();
        let job = std::thread::spawn(move || {
            let mut sidecar = work.lock().unwrap();
            started.send(()).unwrap();
            call(&mut sidecar, "slow", json!({}), Duration::from_secs(3))
        });
        waiting.recv().unwrap();
        let ping = state.connection("ping");
        let (tx, rx) = mpsc::channel();
        let ping_job = std::thread::spawn(move || {
            tx.send(call(&mut ping.lock().unwrap(), "ping", json!({}), Duration::from_secs(3))).unwrap();
        });
        assert_eq!(rx.recv_timeout(Duration::from_millis(300)).unwrap().unwrap(), "pong");
        assert!(!job.is_finished());
        assert_eq!(job.join().unwrap().unwrap(), "pong");
        ping_job.join().unwrap();
    }

    #[test]
    fn timeout_kills_connection_and_discards_stale_responses() {
        let mut sidecar = fake_sidecar();
        assert!(call(&mut sidecar, "slow", json!({}), Duration::from_millis(20)).unwrap_err().contains("timed out"));
        assert!(sidecar.proc.is_none());
        sidecar = fake_sidecar();
        assert_eq!(call(&mut sidecar, "ping", json!({}), Duration::from_secs(3)).unwrap(), "pong");
    }

    #[cfg(unix)]
    #[test]
    fn sidecar_timeout_covers_a_blocked_request_write() {
        let child = Command::new("/bin/sleep").arg("3").stdin(Stdio::piped()).stdout(Stdio::piped()).spawn().unwrap();
        let mut sidecar = Sidecar { proc: Some(Process::new(child)), next_id: 0 };
        let large_request = json!({"markdown": "x".repeat(1024 * 1024)});
        let error = call(&mut sidecar, "section_text", large_request, Duration::from_millis(100)).unwrap_err();
        assert_eq!(error, "sidecar stopped working: sidecar timed out");
        assert!(sidecar.proc.is_none());
    }

    #[cfg(unix)]
    #[test]
    fn drop_kills_grandchild_and_dead_child_fails_without_respawn() {
        use std::os::unix::process::CommandExt;
        // sh -> background sleep (grandchild); after Drop both must be gone.
        let child = Command::new("sh").args(["-c", "sleep 30 & echo $!; wait"])
            .stdin(Stdio::piped()).stdout(Stdio::piped())
            .process_group(0).spawn().unwrap();
        let p = Process::new(child);
        let pid: i32 = p.lines.recv_timeout(Duration::from_secs(3)).unwrap().unwrap().parse().unwrap();
        assert_eq!(unsafe { libc::kill(pid, 0) }, 0);
        drop(p);
        std::thread::sleep(Duration::from_millis(200));
        assert_ne!(unsafe { libc::kill(pid, 0) }, 0, "grandchild outlived the drop");

        // The shell exits on its own and leaves the grandchild. Drop must still kill the group.
        let child = Command::new("sh").args(["-c", "sleep 30 & echo $!; exit 0"])
            .stdin(Stdio::piped()).stdout(Stdio::piped())
            .process_group(0).spawn().unwrap();
        let p = Process::new(child);
        let pid: i32 = p.lines.recv_timeout(Duration::from_secs(3)).unwrap().unwrap().parse().unwrap();
        std::thread::sleep(Duration::from_millis(100));
        assert_eq!(unsafe { libc::kill(pid, 0) }, 0, "grandchild should outlive the shell");
        drop(p);
        std::thread::sleep(Duration::from_millis(200));
        assert_ne!(unsafe { libc::kill(pid, 0) }, 0, "grandchild outlived a graceful child exit");

        let dead = Command::new("sh").args(["-c", "exit 0"]).stdin(Stdio::piped()).stdout(Stdio::piped()).spawn().unwrap();
        let mut s = Sidecar { proc: Some(Process::new(dead)), next_id: 0 };
        std::thread::sleep(Duration::from_millis(100));
        let err = call(&mut s, "ingest_pdf", json!({}), Duration::from_secs(1)).unwrap_err();
        assert!(s.proc.is_none(), "{err}");
    }

    #[test]
    fn chunk_progress_is_forwarded_before_the_final_response() {
        let child = Command::new("sh").args(["-c", r#"read line; printf '%s\n' '{"id":1,"progress":{"completed":20,"total":41,"paused":false}}' '{"id":1,"result":"done"}'"#])
            .stdin(Stdio::piped()).stdout(Stdio::piped()).spawn().unwrap();
        let mut sidecar = Sidecar { proc: Some(Process::new(child)), next_id: 0 };
        let mut events = vec![];
        let result = ask(&mut sidecar, &Ask { method: "ingest_pdf", params: &json!({}), timeout: Duration::from_secs(3), request: None, stoppable: true },
            || panic!("no restart"), |p| events.push(p)).unwrap();
        assert_eq!(result, "done");
        assert_eq!(events, vec![json!({"completed":20,"total":41,"paused":false})]);
    }

    #[test]
    fn thread_budget_defaults_and_overrides() {
        assert!((1..=6).contains(&sidecar_threads()));
    }
}
