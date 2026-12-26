//! Packaged-only Python setup. uv's cache and incomplete env survive cancellation.
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{fs, io::{BufRead, BufReader}, path::{Path, PathBuf}, process::{Command, Stdio}, sync::{Arc, Mutex, OnceLock, atomic::{AtomicBool, Ordering}}, time::Duration};
use tauri::{AppHandle, LogicalSize, Manager, PhysicalPosition, State, UserAttentionType, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

static RUNTIME: OnceLock<Runtime> = OnceLock::new();

#[derive(Clone)]
pub(crate) struct Runtime {
    pub resource: PathBuf,
    pub data: PathBuf,
    fingerprint: String,
}

impl Runtime {
    fn new(resource: PathBuf, data: PathBuf) -> Result<Self, String> {
        let mut hash = Sha256::new();
        for name in ["pyproject.toml", "uv.lock"] {
            hash.update(fs::read(resource.join("sidecar").join(name)).map_err(|e| format!("Bundled {name}: {e}"))?);
        }
        hash.update(b"bootstrap-v2-python-");
        hash.update(PYTHON.as_bytes());
        Ok(Self { resource, data, fingerprint: format!("{:x}", hash.finalize()) })
    }
    pub fn python(&self) -> PathBuf { python_at(&self.data, cfg!(windows)) }
    pub fn project(&self) -> PathBuf { self.resource.join("sidecar") }
    fn marker(&self) -> PathBuf { self.data.join("complete") }
    pub fn ready(&self) -> bool {
        self.python().is_file() && fs::read_to_string(self.marker()).is_ok_and(|v| v == self.fingerprint)
    }
}

// Exact CPython, so installs are reproducible; bump with the lock. Changing it invalidates the setup marker.
const PYTHON: &str = "3.12.14";

pub(crate) fn python_at(data: &Path, windows: bool) -> PathBuf {
    data.join(if windows { "env/Scripts/python.exe" } else { "env/bin/python" })
}

/// `<resource dir>/runtime/sidecar`, the bundled project from step 20.
#[cfg_attr(not(test), allow(dead_code))]
pub(crate) fn bundled_sidecar(resource_dir: &Path) -> PathBuf {
    resource_dir.join("runtime").join("sidecar")
}

pub(crate) fn recorded_sidecar() -> Option<PathBuf> {
    RUNTIME.get().map(|runtime| runtime.project())
}

pub(crate) fn runtime() -> Result<&'static Runtime, String> {
    let runtime = RUNTIME.get().ok_or("Python setup has not started")?;
    if !runtime.ready() { return Err("Python setup is incomplete; finish setup before opening a document".into()); }
    Ok(runtime)
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    status: String,
    phase: String,
    attempt: u8,
    message: String,
    /// Bytes so far and in all, for the drawing that fills in.
    done: u64,
    total: u64,
}
impl Progress {
    fn new(status: &str, phase: &str, attempt: u8, message: &str) -> Self {
        Self { status: status.into(), phase: phase.into(), attempt, message: message.into(), done: 0, total: 0 }
    }
}

pub struct Setup {
    cancel: Arc<AtomicBool>,
    running: AtomicBool,
    progress: Mutex<Progress>,
}
impl Default for Setup {
    fn default() -> Self {
        Self { cancel: Arc::new(AtomicBool::new(false)), running: AtomicBool::new(false),
            progress: Mutex::new(Progress::new("needed", "python", 0, "")) }
    }
}
impl Setup {
    pub fn cancel(&self) { self.cancel.store(true, Ordering::SeqCst); }
}

const PHASES: [&str; 3] = ["python", "packages", "voice"];

fn phase_message(phase: &str) -> &'static str {
    match phase {
        "python" => "Preparing Python",
        "packages" => "Downloading and installing document and voice tools",
        _ => "Downloading the narrator's voice",
    }
}

/// What uv downloads, unpacked: Python, the PDF reader and what runs the voices. Measured on a Mac.
const TOOLS: u64 = 1_500_000_000;

/// The same list the sidecar downloads from.
fn assets() -> &'static serde_json::Value {
    static ASSETS: OnceLock<serde_json::Value> = OnceLock::new();
    ASSETS.get_or_init(|| serde_json::from_str(include_str!("../../sidecar/tangent_sidecar/voice-assets.json")).expect("voice-assets.json"))
}
fn caramel_files() -> u64 { assets()["caramel"]["files"].as_object().into_iter().flatten().filter_map(|(_, file)| file[0].as_u64()).sum() }
fn voice_size(voice: &str) -> u64 {
    if voice == "caramel" { caramel_files() + assets()["aligner"]["size"].as_u64().unwrap_or(0) } else { assets()["neutts"]["size"].as_u64().unwrap_or(0) }
}

/// The voice for this computer, by the sidecar's own rule (`voices.recommend`): Caramel needs Apple Silicon and 12 GB.
fn best_voice() -> &'static str {
    #[cfg(all(target_os = "macos", target_arch = "aarch64"))]
    {
        let (mut memory, mut size) = (0u64, std::mem::size_of::<u64>());
        let read = unsafe { libc::sysctlbyname(c"hw.memsize".as_ptr(), (&mut memory as *mut u64).cast(), &mut size, std::ptr::null_mut(), 0) };
        if read == 0 && memory >= 12 << 30 { return "caramel"; }
    }
    "neutts"
}

/// Where `voices.pick` keeps the choice.
fn choice(runtime: &Runtime) -> PathBuf { runtime.data.join("models/tangent-voices/choice.json") }
/// `speaker`: who speaks in it; the voice code goes by its own list and ignores a name it doesn't know.
fn set_voice(runtime: &Runtime, voice: &str, speaker: Option<&str>) -> Result<(), String> {
    if !["caramel", "neutts"].contains(&voice) { return Err(format!("No voice called {voice}")); }
    let file = choice(runtime);
    fs::create_dir_all(file.parent().unwrap()).and_then(|_| fs::write(file, serde_json::json!({ "narrator": voice, "speakers": { voice: speaker } }).to_string())).map_err(|e| e.to_string())
}
fn voice_of(runtime: &Runtime) -> String {
    let picked = fs::read_to_string(choice(runtime)).ok().and_then(|text| serde_json::from_str::<serde_json::Value>(&text).ok()?["narrator"].as_str().map(str::to_string));
    picked.unwrap_or_else(|| best_voice().into())
}

/// `voice 123 456` from `python -m tangent_sidecar.voices`: bytes of the whole setup that are here now.
fn voice_progress(line: &str) -> Option<u64> {
    let mut parts = line.split(' ');
    let before = match parts.next()? { "voice" => 0, "timing" => caramel_files(), _ => return None };
    let done: u64 = parts.next()?.parse().ok()?;
    parts.next()?.parse::<u64>().ok()?;
    Some(TOOLS + before + done)
}

/// uv says nothing about how far it is, so its folders are measured.
fn folder_size(folder: &Path) -> u64 {
    fs::read_dir(folder).into_iter().flatten().flatten().map(|entry| match entry.metadata() {
        Ok(meta) if meta.is_dir() => folder_size(&entry.path()),
        Ok(meta) => meta.len(),
        Err(_) => 0,
    }).sum()
}

// Only successful uv sync followed by a real interpreter gets a completion marker.
fn install(runtime: &Runtime, cancel: &AtomicBool, mut emit: impl FnMut(Progress),
    mut uv: impl FnMut(&str, u8) -> Result<(), String>) -> Result<(), String> {
    if runtime.ready() { emit(Progress::new("complete", "packages", 0, "Ready")); return Ok(()); }
    fs::create_dir_all(&runtime.data).map_err(|e| e.to_string())?;
    if runtime.marker().exists() { fs::remove_file(runtime.marker()).map_err(|e| e.to_string())?; }
    let mut current_phase = "python";
    let result = (|| {
        for phase in PHASES {
            current_phase = phase;
            for attempt in 1..=3 {
                if cancel.load(Ordering::SeqCst) { return Err("Setup cancelled. You can resume anytime.".into()); }
                emit(Progress::new("installing", phase, attempt, phase_message(phase)));
                match uv(phase, attempt) {
                    Ok(()) => break,
                    Err(error) => {
                        if cancel.load(Ordering::SeqCst) { return Err("Setup cancelled. You can resume anytime.".into()); }
                        if attempt == 3 && phase == "voice" {
                            // Reading works without a voice, and the first video downloads what is still missing.
                            eprintln!("setup: voice not downloaded yet: {error}");
                            break;
                        }
                        if attempt == 3 { return Err(error); }
                        emit(Progress::new("retrying", phase, attempt, "Download interrupted. Retrying with cached downloads…"));
                    }
                }
            }
        }
        if cancel.load(Ordering::SeqCst) { return Err("Setup cancelled. You can resume anytime.".into()); }
        if !runtime.python().is_file() { return Err("Setup finished without a Python interpreter".into()); }
        let temp = runtime.data.join("complete.tmp");
        fs::write(&temp, &runtime.fingerprint).map_err(|e| e.to_string())?;
        fs::rename(temp, runtime.marker()).map_err(|e| e.to_string())?;
        Ok(())
    })();
    match &result {
        Ok(()) => emit(Progress::new("complete", "packages", 0, "Ready")),
        Err(error) => emit(Progress::new(if cancel.load(Ordering::SeqCst) { "cancelled" } else { "failed" }, current_phase, 0, error)),
    }
    result
}

fn run_uv(runtime: &Runtime, phase: &str, cancel: &AtomicBool, line: impl Fn(&str) + Send + 'static) -> Result<(), String> {
    // The voice phase runs the environment uv just made; everything else about the child is the same.
    let voice = phase == "voice";
    let uv = if voice { runtime.python() } else { runtime.resource.join(if cfg!(windows) { "uv.exe" } else { "uv" }) };
    #[cfg(unix)]
    let mut cmd = {
        // The shell watchdog survives an app crash and kills uv's entire group.
        let mut cmd = Command::new("/bin/sh");
        cmd.args(["-c", r#"parent=$1; shift; "$@" & child=$!; (while kill -0 "$parent" 2>/dev/null; do sleep 1; done; kill -KILL -$$) & watcher=$!; wait "$child"; result=$?; kill "$watcher" 2>/dev/null; wait "$watcher" 2>/dev/null; exit "$result""#, "tangent-setup"])
            .arg(std::process::id().to_string()).arg(&uv);
        use std::os::unix::process::CommandExt;
        cmd.process_group(0);
        unsafe { cmd.pre_exec(|| { libc::setpriority(libc::PRIO_PROCESS, 0, 10); Ok(()) }); }
        cmd
    };
    #[cfg(windows)]
    let mut cmd = {
        use std::os::windows::process::CommandExt;
        let mut cmd = Command::new(uv);
        cmd.creation_flags(0x08000000 | 0x00000004); // CREATE_NO_WINDOW | CREATE_SUSPENDED: joins the job before it can spawn
        cmd
    };
    if voice {
        cmd.args(["-m", "tangent_sidecar.voices"]).current_dir(runtime.project())
            .env("HF_HOME", runtime.data.join("models")).env("PYTHONNOUSERSITE", "1").env("PYTHONDONTWRITEBYTECODE", "1");
    } else if phase == "python" {
        cmd.args(["python", "install", PYTHON]);
    } else {
        cmd.args(["sync", "--frozen", "--no-dev", "--python", PYTHON, "--managed-python", "--project"])
            .arg(runtime.resource.join("sidecar"));
    }
    cmd.env("UV_PROJECT_ENVIRONMENT", runtime.data.join("env"))
        .env("UV_PYTHON_INSTALL_DIR", runtime.data.join("python"))
        .env("UV_CACHE_DIR", runtime.data.join("cache"))
        .env("UV_HTTP_RETRIES", "3")
        .env("UV_CONCURRENT_DOWNLOADS", "2").env("UV_CONCURRENT_BUILDS", "1").env("UV_CONCURRENT_INSTALLS", "2")
        .stdin(Stdio::null()).stdout(if voice { Stdio::piped() } else { Stdio::null() });
    let log = fs::File::create(runtime.data.join("setup.log")).map_err(|e| e.to_string())?;
    cmd.stderr(log);
    let mut child = cmd.spawn().map_err(|e| format!("Could not start bundled uv: {e}"))?;
    #[cfg(windows)]
    let _job = match WindowsJob::attach(&child) {
        Ok(job) => job,
        Err(error) => { let _ = child.kill(); let _ = child.wait(); return Err(error); }
    };
    #[cfg(windows)]
    {
        // Unverified on real Windows (not compilable here). Resumes the suspended uv now that it is in the job.
        use std::os::windows::io::AsRawHandle;
        #[link(name = "ntdll")]
        unsafe extern "system" { fn NtResumeProcess(process: windows_sys::Win32::Foundation::HANDLE) -> i32; }
        if unsafe { NtResumeProcess(child.as_raw_handle()) } < 0 {
            let _ = child.kill(); let _ = child.wait();
            return Err("Could not start bundled uv".into());
        }
    }
    if let Some(out) = child.stdout.take() {
        std::thread::spawn(move || for text in BufReader::new(out).lines().map_while(Result::ok) { line(&text) });
    }
    loop {
        if cancel.load(Ordering::SeqCst) {
            #[cfg(unix)]
            unsafe { libc::killpg(child.id() as i32, libc::SIGKILL); }
            #[cfg(windows)]
            let _ = Command::new("taskkill").args(["/T", "/F", "/PID", &child.id().to_string()]).status();
            let _ = child.kill();
            let _ = child.wait();
            return Err("Setup cancelled".into());
        }
        match child.try_wait().map_err(|e| e.to_string())? {
            Some(status) if status.success() => return Ok(()),
            Some(status) => {
                eprintln!("setup: {phase} ended with {status}, see {}", runtime.data.join("setup.log").display());
                return Err("The download didn’t finish. Check your connection, then try again.".into());
            }
            None => std::thread::sleep(Duration::from_millis(100)),
        }
    }
}

// Closing this handle (including app crashes) terminates uv and every child on Windows.
#[cfg(windows)]
struct WindowsJob(windows_sys::Win32::Foundation::HANDLE);
#[cfg(windows)]
impl WindowsJob {
    fn attach(child: &std::process::Child) -> Result<Self, String> {
        use std::os::windows::io::AsRawHandle;
        use windows_sys::Win32::System::JobObjects::*;
        unsafe {
            let job = Self(CreateJobObjectW(std::ptr::null(), std::ptr::null()));
            if job.0.is_null() { return Err(std::io::Error::last_os_error().to_string()); }
            let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
            info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            info.BasicLimitInformation.PriorityClass = windows_sys::Win32::System::Threading::BELOW_NORMAL_PRIORITY_CLASS;
            info.BasicLimitInformation.LimitFlags |= JOB_OBJECT_LIMIT_PRIORITY_CLASS;
            if SetInformationJobObject(job.0, JobObjectExtendedLimitInformation, (&info as *const JOBOBJECT_EXTENDED_LIMIT_INFORMATION).cast(), std::mem::size_of_val(&info) as u32) == 0
                || AssignProcessToJobObject(job.0, child.as_raw_handle()) == 0 {
                return Err(std::io::Error::last_os_error().to_string());
            }
            Ok(job)
        }
    }
}
#[cfg(windows)]
impl Drop for WindowsJob {
    fn drop(&mut self) { unsafe { windows_sys::Win32::Foundation::CloseHandle(self.0); } }
}

impl Setup {
    /// A new state keeps the bytes; they only ever grow.
    fn show(&self, mut next: Progress) {
        let mut now = self.progress.lock().unwrap();
        next.total = now.total;
        next.done = if next.status == "complete" { now.total } else { now.done };
        *now = next;
    }
    fn reached(&self, done: u64) {
        let mut now = self.progress.lock().unwrap();
        now.done = now.done.max(done.min(now.total));
    }
}

#[derive(Serialize)]
pub struct Info { best: &'static str, fits: serde_json::Value, sizes: serde_json::Value, tools: u64, tuck: bool }

/// What the setup page needs to know about this computer.
#[tauri::command]
pub fn bootstrap_info() -> Info {
    let best = best_voice();
    // Linux lets no window place itself, so there the board stays where it is.
    Info { best, fits: serde_json::json!({ "caramel": best == "caramel", "neutts": true }), sizes: serde_json::json!({ "caramel": voice_size("caramel"), "neutts": voice_size("neutts") }), tools: TOOLS, tuck: cfg!(not(target_os = "linux")) }
}

#[tauri::command]
pub fn bootstrap_status(state: State<'_, Setup>) -> Progress { state.progress.lock().unwrap().clone() }

#[tauri::command]
pub fn bootstrap_quit(app: AppHandle) { app.exit(0); }

/// Starts or resumes. Without a voice the one used before stays.
#[tauri::command]
pub fn bootstrap_start(app: AppHandle, state: State<'_, Setup>, voice: Option<String>, speaker: Option<String>) -> Result<(), String> {
    if state.running.load(Ordering::SeqCst) { return Ok(()); }
    let Some(runtime) = RUNTIME.get().cloned() else {
        if cfg!(debug_assertions) { rehearse(app, voice.as_deref().unwrap_or(best_voice())); return Ok(()); }
        return Err("No packaged runtime".into());
    };
    if let Some(voice) = &voice { set_voice(&runtime, voice, speaker.as_deref())?; }
    if state.running.swap(true, Ordering::SeqCst) { return Ok(()); }
    state.cancel.store(false, Ordering::SeqCst);
    { let mut now = state.progress.lock().unwrap(); *now = Progress { total: TOOLS + voice_size(&voice_of(&runtime)), ..Progress::new("installing", "python", 1, "") }; }
    let (measured, watcher) = (runtime.clone(), app.clone());
    std::thread::spawn(move || {
        let state = watcher.state::<Setup>();
        while state.running.load(Ordering::SeqCst) && state.progress.lock().unwrap().phase != "voice" {
            let start = std::time::Instant::now();
            // The last bit is the installing itself.
            state.reached((folder_size(&measured.data.join("cache")) + folder_size(&measured.data.join("python"))).min(TOOLS / 100 * 98));
            // A slow disk is left alone nine tenths of the time.
            std::thread::sleep(Duration::from_secs(2).max(start.elapsed() * 9));
        }
    });
    std::thread::spawn(move || {
        let state = app.state::<Setup>();
        let _ = install(&runtime, &state.cancel, |progress| state.show(progress), |phase, _| {
            if phase == "voice" { state.reached(TOOLS); }
            let app = app.clone();
            run_uv(&runtime, phase, &state.cancel, move |text| if let Some(done) = voice_progress(text) { app.state::<Setup>().reached(done) })
        });
        state.running.store(false, Ordering::SeqCst);
    });
    Ok(())
}

/// `TANGENT_SETUP=1` in a debug build shows the setup; its download is only played, in twenty seconds.
fn rehearse(app: AppHandle, voice: &str) {
    let total = TOOLS + voice_size(voice);
    std::thread::spawn(move || {
        let state = app.state::<Setup>();
        for step in 0..=200u64 {
            let done = total / 200 * step;
            *state.progress.lock().unwrap() = Progress { done, total, ..Progress::new("installing", if done < TOOLS { "packages" } else { "voice" }, 1, "") };
            std::thread::sleep(Duration::from_millis(100));
        }
        state.show(Progress::new("complete", "voice", 0, ""));
    });
}

/// Async, so that a window can be made from it on every system. The setup stays if the app cannot open: it is the only way to try again.
#[tauri::command]
pub async fn bootstrap_open(app: AppHandle) -> Result<(), String> {
    if !cfg!(debug_assertions) { runtime()?; }
    hand_off(|| open_main(&app).map_err(|e| format!("Tangent could not open its window: {e}")), || {
        if let Some(window) = app.get_webview_window("bootstrap") { let _ = window.destroy(); }
    })
}

/// Shrinks the setup to a pill in the corner of the screen, or brings the board back.
#[tauri::command]
pub fn bootstrap_tuck(window: WebviewWindow, on: bool) -> Result<(), String> { tuck(&window, on).map_err(|e| e.to_string()) }

/// Makes the window `height` tall from its top edge, for a menu that opens under the buttons, or as tall as the screen allows.
/// Returns how tall that is. Never shorter than the board, so 0 puts it back. Only while needed: the clear part catches clicks.
#[tauri::command]
pub fn bootstrap_stretch(window: WebviewWindow, height: f64) -> Result<f64, String> {
    // Linux tells no window where it is.
    if cfg!(target_os = "linux") { return Ok(BOARD.height); }
    stretch(&window, height).map_err(|e| e.to_string())
}
fn stretch(window: &WebviewWindow, height: f64) -> tauri::Result<f64> {
    let Some(screen) = window.current_monitor()? else { return Ok(BOARD.height) };
    let (area, scale) = (screen.work_area(), screen.scale_factor());
    let room = room_under(area.position.y as f64, area.size.height as f64, window.outer_position()?.y as f64, scale);
    resize_down(window, LogicalSize::new(BOARD.width, height.clamp(BOARD.height, room)))?;
    Ok(room)
}
/// From the window's top to the bottom of the screen's free area, in points.
fn room_under(area_top: f64, area_height: f64, top: f64, scale: f64) -> f64 { ((area_top + area_height - top) / scale).max(BOARD.height) }

#[cfg(not(target_os = "macos"))]
fn resize_down(window: &WebviewWindow, size: LogicalSize<f64>) -> tauri::Result<()> { window.set_size(size) }
/// The Mac keeps a window's bottom edge where it is, so `set_size` would throw the board up. One step for size and place.
#[cfg(target_os = "macos")]
fn resize_down(window: &WebviewWindow, size: LogicalSize<f64>) -> tauri::Result<()> {
    let target = window.clone();
    window.run_on_main_thread(move || {
        let Ok(raw) = target.ns_window() else { return };
        let native = unsafe { &*raw.cast::<objc2_app_kit::NSWindow>() };
        let mut frame = native.frame();
        frame.origin.y += frame.size.height - size.height;
        frame.size.height = size.height;
        native.setFrame_display(frame, true);
    })
}

const BOARD: LogicalSize<f64> = LogicalSize::new(720.0, 620.0);
const PILL: LogicalSize<f64> = LogicalSize::new(290.0, 130.0);

fn tuck(window: &WebviewWindow, on: bool) -> tauri::Result<()> {
    let screen = window.current_monitor()?;
    window.set_size(if on { PILL } else { BOARD })?;
    window.set_always_on_top(on)?;
    if let Some(screen) = screen {
        let (area, scale) = (screen.work_area(), screen.scale_factor());
        let size = (if on { PILL } else { BOARD }).to_physical::<i32>(scale);
        let (x, y) = (area.size.width as i32 - size.width, area.size.height as i32 - size.height);
        window.set_position(PhysicalPosition::new(area.position.x + if on { x } else { x / 2 }, area.position.y + if on { 0 } else { y / 2 }))?;
    }
    // Back by itself because it is done: the Dock says so, and whatever is being typed elsewhere goes on.
    if !on && !window.is_focused()? { window.request_user_attention(Some(UserAttentionType::Informational))?; }
    Ok(())
}

/// The main window is created (config `create: false`) only once setup is not needed, so the frontend
/// can never call the sidecar before the runtime is ready.
fn needs_setup(dev: bool, ready: bool) -> bool { if dev { std::env::var_os("TANGENT_SETUP").is_some() } else { !ready } }

/// Closes the setup window only after the main window exists.
fn hand_off(open: impl FnOnce() -> Result<(), String>, close: impl FnOnce()) -> Result<(), String> {
    open()?;
    close();
    Ok(())
}

/// The `traffic_light_position` y that puts the centre of the Mac's buttons `centre` points from the top.
/// Apps built with the macOS 26 SDK or later get smaller buttons in a taller bar than apps built with an older one
/// (GitHub's), so the same number lands 4 points apart. A window that is never shown tells which kind this is.
#[cfg(target_os = "macos")]
fn lights_y(centre: f64) -> f64 {
    use objc2::{MainThreadMarker, MainThreadOnly};
    use objc2_app_kit::{NSBackingStoreType, NSWindow, NSWindowButton, NSWindowStyleMask};
    use objc2_foundation::{NSPoint, NSRect, NSSize};
    // Worked out once by `setup`, on the main thread; the setup opens the app from another one.
    static MOVE: OnceLock<f64> = OnceLock::new();
    if let Some(up) = MOVE.get() { return centre + up; }
    let Some(main) = MainThreadMarker::new() else { return centre };
    let size = NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(200.0, 200.0));
    let style = NSWindowStyleMask::Titled | NSWindowStyleMask::Closable | NSWindowStyleMask::FullSizeContentView;
    let window = unsafe { NSWindow::initWithContentRect_styleMask_backing_defer(NSWindow::alloc(main), size, style, NSBackingStoreType::Buffered, true) };
    unsafe { window.setReleasedWhenClosed(false) };
    let Some(close) = window.standardWindowButton(NSWindowButton::CloseButton) else { return centre };
    let button = close.frame();
    // tao makes the bar (button height + y) tall and leaves the button's distance from the bar's bottom alone.
    centre + MOVE.get_or_init(|| button.origin.y - button.size.height / 2.0)
}

fn open_main(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    if app.get_webview_window("main").is_none() {
        // Label pinned to the one the `default` capability targets; a mismatch would leave the IPC-less page blank.
        let config = app.config().app.windows[0].clone();
        let builder = WebviewWindowBuilder::from_config(app, &config)?;
        // The page reaches the window's top edge: the Mac keeps its three buttons, elsewhere the page draws them.
        #[cfg(target_os = "macos")]
        let builder = builder.title_bar_style(tauri::TitleBarStyle::Overlay).hidden_title(true)
            .traffic_light_position(tauri::LogicalPosition::new(20.0, lights_y(28.0)));
        #[cfg(not(target_os = "macos"))]
        let builder = builder.decorations(false);
        let window = builder.build()?;
        // Its shortcuts still work; a menu bar would bring the old top bar back.
        #[cfg(not(target_os = "macos"))]
        let _ = window.hide_menu();
        // The setup window closes right after this; without an explicit focus the new window can stay unpainted on macOS.
        let _ = window.set_focus();
    }
    Ok(())
}

pub fn setup(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let dev = cfg!(debug_assertions);
    let mut ready = true;
    if !dev {
        let runtime = Runtime::new(app.path().resource_dir()?.join("runtime"), app.path().app_data_dir()?.join("runtime"))?;
        ready = runtime.ready();
        RUNTIME.set(runtime).map_err(|_| "Runtime already configured")?;
    }
    #[cfg(target_os = "macos")]
    lights_y(0.0);
    if needs_setup(dev, ready) {
        // Only the board and its buttons are seen; the page leaves the rest of the window clear.
        let _window = WebviewWindowBuilder::new(app, "bootstrap", WebviewUrl::App("setup.html".into())).title("Set up Tangent")
            .inner_size(BOARD.width, BOARD.height).center().resizable(false).maximizable(false)
            .decorations(false).transparent(true).shadow(false).accept_first_mouse(true)
            // It has to notice the end of the download under other windows too.
            .background_throttling(tauri::utils::config::BackgroundThrottlingPolicy::Disabled).build()?;
        #[cfg(not(target_os = "macos"))]
        let _ = _window.hide_menu();
    } else {
        open_main(app)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn main_window_waits_for_setup() {
        assert!(!needs_setup(true, false)); // dev keeps its existing launch path
        assert!(!needs_setup(false, true));
        assert!(needs_setup(false, false));
        let config: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        assert_eq!(config["app"]["windows"][0]["create"], false, "main must be created by setup()");
        // No label in the config means "main"; if one is ever added it must still match the default capability.
        let label = config["app"]["windows"][0].get("label").and_then(|l| l.as_str()).unwrap_or("main");
        let capability: serde_json::Value = serde_json::from_str(include_str!("../capabilities/default.json")).unwrap();
        assert_eq!(capability["windows"], serde_json::json!([label]));
    }

    #[test]
    fn setup_window_survives_main_window_failure() {
        let closed = std::cell::Cell::new(false);
        assert_eq!(hand_off(|| Err("no webview".into()), || closed.set(true)), Err("no webview".into()));
        assert!(!closed.get());
        assert!(hand_off(|| Ok(()), || closed.set(true)).is_ok());
        assert!(closed.get());
    }

    #[test]
    fn bootstrap_capability_is_minimal_and_main_has_no_bootstrap_commands() {
        let cap = |s: &str| serde_json::from_str::<serde_json::Value>(s).unwrap();
        let strings = |v: &serde_json::Value| v.as_array().unwrap().iter().map(|x| x.as_str().unwrap().to_string()).collect::<Vec<_>>();
        let boot = cap(include_str!("../capabilities/bootstrap.json"));
        assert_eq!(strings(&boot["windows"]), ["bootstrap"]);
        assert!(boot.get("remote").is_none());
        // Every command the page calls is granted, and nothing else but moving the window.
        let page = [include_str!("../../src/setup/Setup.tsx"), include_str!("../../src/setup/main.tsx")].concat();
        let granted = strings(&boot["permissions"]);
        for permission in granted.iter().filter(|p| *p != "core:window:allow-start-dragging") {
            let command = permission.strip_prefix("allow-").unwrap().replace('-', "_");
            assert!(page.contains(&format!("'{command}'")), "{command} is granted and not used");
        }
        for call in page.split("invoke").skip(1).filter_map(|rest| rest.split_once("('").filter(|(kind, _)| kind.is_empty() || kind.starts_with('<')).map(|(_, name)| name.split('\'').next().unwrap())) {
            assert!(granted.contains(&format!("allow-{}", call.replace('_', "-"))), "{call} is used and not granted");
        }
        let main = cap(include_str!("../capabilities/default.json"));
        assert_eq!(strings(&main["windows"]), ["main"]);
        assert!(!strings(&main["permissions"]).iter().any(|p| p.contains("bootstrap")));
    }
    static ID: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
    struct FakeUv(Runtime);
    impl FakeUv {
        fn new() -> Self {
            let root = std::env::temp_dir().join(format!("tangent setup test-{}-{}", std::process::id(), ID.fetch_add(1, Ordering::SeqCst)));
            fs::create_dir_all(root.join("resource/sidecar")).unwrap();
            for name in ["pyproject.toml", "uv.lock"] { fs::write(root.join("resource/sidecar").join(name), "fixture").unwrap(); }
            Self(Runtime::new(root.join("resource"), root.join("data")).unwrap())
        }
        fn run(&self, phase: &str) -> Result<(), String> {
            if phase == "packages" {
                fs::create_dir_all(self.0.python().parent().unwrap()).unwrap();
                fs::write(self.0.python(), "fake python").unwrap();
            }
            Ok(())
        }
    }
    impl Drop for FakeUv { fn drop(&mut self) { let _ = fs::remove_dir_all(self.0.resource.parent().unwrap()); } }
    #[cfg(unix)]
    #[test]
    fn fake_uv_executable_uses_bundled_paths_and_cancels() {
        use std::os::unix::fs::PermissionsExt;
        let uv = FakeUv::new();
        let path = uv.0.resource.join("uv");
        fs::write(&path, r#"#!/bin/sh
mkdir -p "$UV_PYTHON_INSTALL_DIR"
printf '%s\n' "$@" >> "$UV_PYTHON_INSTALL_DIR/../args"
if [ "$1" = python ]; then exit 0; fi
mkdir -p "$UV_PROJECT_ENVIRONMENT/bin"
: > "$UV_PROJECT_ENVIRONMENT/bin/python"
printf '#!/bin/sh\necho "$HF_HOME" "$@" >> "%s"\necho voice 5 10\n' "$UV_PYTHON_INSTALL_DIR/../args" > "$UV_PROJECT_ENVIRONMENT/bin/python"
chmod +x "$UV_PROJECT_ENVIRONMENT/bin/python"
"#).unwrap();
        fs::set_permissions(&path, fs::Permissions::from_mode(0o755)).unwrap();
        let cancel = AtomicBool::new(false);
        let seen = Arc::new(Mutex::new(Vec::<String>::new()));
        install(&uv.0, &cancel, |_| {}, |phase, _| {
            let seen = seen.clone();
            run_uv(&uv.0, phase, &cancel, move |text| seen.lock().unwrap().push(text.to_string()))
        }).unwrap();
        assert!(uv.0.ready());
        let args = fs::read_to_string(uv.0.data.join("args")).unwrap();
        assert!(args.contains("--frozen\n--no-dev"));
        assert!(args.contains(&format!("{} -m tangent_sidecar.voices", uv.0.data.join("models").display())));
        for _ in 0..50 { if !seen.lock().unwrap().is_empty() { break; } std::thread::sleep(Duration::from_millis(20)); }
        assert_eq!(*seen.lock().unwrap(), ["voice 5 10"]);
        assert!(args.contains(uv.0.resource.join("sidecar").to_str().unwrap()));
        fs::write(&path, "#!/bin/sh\nsleep 30\n").unwrap();
        let cancel = Arc::new(AtomicBool::new(false)); let flag = cancel.clone();
        let thread = std::thread::spawn(move || { std::thread::sleep(Duration::from_millis(150)); flag.store(true, Ordering::SeqCst); });
        assert!(run_uv(&uv.0, "python", &cancel, |_| {}).is_err());
        thread.join().unwrap();
    }
    #[test]
    fn fresh_partial_complete_and_changed_lock() {
        let uv = FakeUv::new(); let cancel = AtomicBool::new(false); let mut events = vec![];
        // An incomplete prior install is reused but never treated as complete.
        uv.run("packages").unwrap(); assert!(!uv.0.ready());
        install(&uv.0, &cancel, |p| events.push(p), |phase, _| uv.run(phase)).unwrap();
        assert!(uv.0.ready()); assert_eq!(events.first().unwrap().phase, "python");
        assert_eq!(events.last().unwrap().status, "complete");
        install(&uv.0, &cancel, |_| {}, |_, _| panic!("complete setup must not run uv")).unwrap();
        fs::write(uv.0.resource.join("sidecar/uv.lock"), "new lock").unwrap();
        let updated = Runtime::new(uv.0.resource.clone(), uv.0.data.clone()).unwrap();
        assert!(!updated.ready());
    }
    #[test]
    fn missing_interpreter_invalidates_marker_and_success_without_python_is_rejected() {
        let uv = FakeUv::new();
        fs::create_dir_all(&uv.0.data).unwrap();
        fs::write(uv.0.marker(), &uv.0.fingerprint).unwrap();
        assert!(!uv.0.ready());
        assert!(install(&uv.0, &AtomicBool::new(false), |_| {}, |_, _| Ok(())).is_err());
        assert!(!uv.0.marker().exists());
    }
    #[test]
    fn fresh_install_and_network_retry() {
        let uv = FakeUv::new(); let mut calls = 0; let mut retry = false;
        assert!(!uv.0.data.exists());
        install(&uv.0, &AtomicBool::new(false), |p| retry |= p.status == "retrying", |phase, attempt| {
            calls += 1;
            if attempt == 1 { Err("network".into()) } else { uv.run(phase) }
        }).unwrap();
        assert_eq!(calls, 6); assert!(retry); assert!(uv.0.ready());
    }
    #[test]
    fn voice_progress_counts_on_and_a_missing_voice_does_not_block_the_app() {
        assert_eq!(voice_progress("voice 512000000 2390171130"), Some(TOOLS + 512_000_000));
        assert_eq!(voice_progress("timing 1000000 2000000"), Some(TOOLS + caramel_files() + 1_000_000));
        // A menu under the buttons gets what is left of the screen, also on a second one and at 2x.
        assert_eq!(room_under(66.0, 1898.0, 232.0, 2.0), 866.0);
        assert_eq!(room_under(-1080.0, 1080.0, -900.0, 1.0), 900.0);
        assert_eq!(room_under(0.0, 700.0, 300.0, 1.0), BOARD.height);
        assert_eq!((voice_size("caramel"), voice_size("neutts")), (3_652_218_544, 79_509_807));
        for junk in ["", "voice", "voice x y", "Loading 1 2"] { assert!(voice_progress(junk).is_none()); }
        let uv = FakeUv::new(); let mut tries = 0;
        install(&uv.0, &AtomicBool::new(false), |_| {}, |phase, _| if phase == "voice" { tries += 1; Err("404".into()) } else { uv.run(phase) }).unwrap();
        assert_eq!(tries, 3); assert!(uv.0.ready());
    }
    #[test]
    fn the_picked_voice_is_kept_and_progress_never_goes_back() {
        let uv = FakeUv::new();
        assert_eq!(voice_of(&uv.0), best_voice());
        set_voice(&uv.0, "neutts", Some("oscar")).unwrap(); assert_eq!(voice_of(&uv.0), "neutts");
        assert!(fs::read_to_string(choice(&uv.0)).unwrap().contains(r#""speakers":{"neutts":"oscar"}"#));
        assert!(set_voice(&uv.0, "../x", None).is_err());
        fs::create_dir_all(uv.0.data.join("cache/a")).unwrap();
        fs::write(uv.0.data.join("cache/a/b"), [0; 70]).unwrap(); fs::write(uv.0.data.join("cache/c"), [0; 30]).unwrap();
        assert_eq!(folder_size(&uv.0.data.join("cache")), 100); assert_eq!(folder_size(&uv.0.data.join("none")), 0);
        let state = Setup::default(); state.progress.lock().unwrap().total = 100;
        for done in [40, 20, 900] { state.reached(done); }
        state.show(Progress::new("retrying", "voice", 1, ""));
        assert_eq!(state.progress.lock().unwrap().done, 100);
    }
    #[test]
    fn failed_network_and_cancel_never_mark_complete_and_can_resume() {
        let uv = FakeUv::new(); let cancel = AtomicBool::new(false); let mut calls = 0; let mut last = String::new();
        assert!(install(&uv.0, &cancel, |p| last = p.status, |_, _| { calls += 1; Err("network".into()) }).is_err());
        assert_eq!(calls, 3); assert_eq!(last, "failed"); assert!(!uv.0.marker().exists());
        assert!(install(&uv.0, &cancel, |p| last = p.status, |phase, _| { cancel.store(true, Ordering::SeqCst); uv.run(phase) }).is_err());
        assert_eq!(last, "cancelled"); assert!(!uv.0.ready()); assert!(!uv.0.marker().exists());
        cancel.store(false, Ordering::SeqCst);
        install(&uv.0, &cancel, |_| {}, |phase, _| uv.run(phase)).unwrap(); assert!(uv.0.ready());
    }
}
