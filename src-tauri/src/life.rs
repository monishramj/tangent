//! What must not outlive the app (the processes it started), time limits that ignore sleep, and one running copy.
use std::fs::{self, File, OpenOptions, TryLockError};
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::Path;
use std::process::Child;
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime};

/// The web side drops this error silently: the app is going away, nothing failed.
pub const CLOSING: &str = "Tangent is closing";

struct Family { closing: bool, pids: Vec<u32> }
pub struct Children(Mutex<Family>);
pub static CHILDREN: Children = Children(Mutex::new(Family { closing: false, pids: Vec::new() }));

/// A running child. Dropping this only forgets it; whoever started it still ends it.
pub struct Tracked(&'static Children, u32);
impl Drop for Tracked {
    fn drop(&mut self) { self.0.family().pids.retain(|pid| *pid != self.1); }
}

impl Children {
    fn family(&self) -> std::sync::MutexGuard<'_, Family> { self.0.lock().unwrap_or_else(|e| e.into_inner()) }
    pub fn closing(&self) -> bool { self.family().closing }

    /// Refused (and the child ended) once the app is quitting, so nothing new slips past `kill_all`.
    pub fn track(&'static self, child: &mut Child) -> Result<Tracked, String> {
        let mut family = self.family();
        if family.closing {
            drop(family);
            crate::checks::kill_tree(child);
            return Err(CLOSING.into());
        }
        family.pids.push(child.id());
        Ok(Tracked(self, child.id()))
    }

    /// Quit: end every child and everything it started, now, however busy it is.
    pub fn kill_all(&self) {
        let mut family = self.family();
        family.closing = true;
        for pid in family.pids.drain(..) { crate::checks::kill_group(pid); }
    }
}

/// A time limit that counts only time the computer was awake: a gap between two looks counts as one second at most.
pub struct Limit { left: Duration, seen: Instant }
impl Limit {
    pub fn new(left: Duration) -> Self { Self { left, seen: Instant::now() } }
    pub fn left(&mut self) -> Duration {
        let now = Instant::now();
        self.left = self.left.saturating_sub((now - self.seen).min(Duration::from_secs(1)));
        self.seen = now;
        self.left
    }
}

static RUNNING: Mutex<Option<File>> = Mutex::new(None);

/// Let the next copy start, for example after an update.
pub fn step_aside() { RUNNING.lock().unwrap_or_else(|e| e.into_inner()).take(); }

/// True when this is the only copy using `dir`. Otherwise the running copy is asked to come forward.
pub fn only_copy(dir: &Path, come_forward: impl Fn() + Send + 'static) -> std::io::Result<bool> {
    let Some(lock) = claim(dir, Duration::from_millis(1500), come_forward)? else { return Ok(false) };
    *RUNNING.lock().unwrap_or_else(|e| e.into_inner()) = Some(lock);
    Ok(true)
}

fn claim(dir: &Path, patience: Duration, come_forward: impl Fn() + Send + 'static) -> std::io::Result<Option<File>> {
    fs::create_dir_all(dir)?;
    // The port sits in its own file: Windows does not let others read a locked one.
    let port = dir.join("running.port");
    let lock = OpenOptions::new().create(true).truncate(false).write(true).open(dir.join("running.lock"))?;
    let start = Instant::now();
    loop {
        match lock.try_lock() {
            Ok(()) => break,
            Err(TryLockError::Error(e)) => return Err(e),
            // The copy we replace after an update may still be closing.
            Err(TryLockError::WouldBlock) if start.elapsed() < patience => std::thread::sleep(Duration::from_millis(100)),
            Err(TryLockError::WouldBlock) => {
                let at = fs::read_to_string(&port).ok().and_then(|p| p.trim().parse::<u16>().ok());
                if let Some(at) = at { let _ = TcpStream::connect_timeout(&SocketAddr::from(([127, 0, 0, 1], at)), Duration::from_secs(1)); }
                return Ok(None);
            }
        }
    }
    // Without the listener a second launch still closes itself; it just cannot bring this window forward.
    if let Ok(listener) = TcpListener::bind(("127.0.0.1", 0)) {
        let _ = listener.local_addr().and_then(|a| fs::write(&port, a.port().to_string()));
        std::thread::spawn(move || for caller in listener.incoming() {
            if caller.is_ok() { come_forward(); } else { std::thread::sleep(Duration::from_secs(1)); }
        });
    }
    Ok(Some(lock))
}

/// Write beside the target, flush to the disk, then rename over it: a crash leaves the old file or the new one.
pub fn replace(path: &Path, from: &mut impl Read) -> Result<(), String> {
    crate::pages::atomic_write(path, |file| std::io::copy(from, file).map(|_| ()).and_then(|()| file.flush()).map_err(|e| e.to_string()))
}

/// Keep a file that cannot be read, under another name, so it is neither trusted nor lost.
pub fn set_aside(path: &Path) {
    let now = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).map_or(0, |d| d.as_secs());
    let mut name = path.file_name().unwrap_or_default().to_os_string();
    name.push(format!(".broken-{now}"));
    let _ = fs::rename(path, path.with_file_name(name));
}

/// Leftovers of a crash: half-written files in the library, and day-old narration and AI scratch folders in `temp`.
pub fn sweep(base: &Path, temp: &Path) {
    let entries = |dir: &Path| fs::read_dir(dir).into_iter().flatten().flatten().map(|e| e.path()).collect::<Vec<_>>();
    let name = |p: &Path| p.file_name().unwrap_or_default().to_string_lossy().into_owned();
    let videos = entries(&base.join("videos")).into_iter().flat_map(|dir| entries(&dir));
    for path in entries(&base.join("store")).into_iter().chain(videos) {
        if name(&path).ends_with(".tmp") { let _ = fs::remove_file(path); }
    }
    for path in entries(temp) {
        let (name, meta) = (name(&path), fs::symlink_metadata(&path));
        let old = meta.as_ref().ok().and_then(|m| m.modified().ok()).and_then(|t| t.elapsed().ok()).is_some_and(|age| age > Duration::from_secs(86_400));
        if !old { continue; }
        if name.starts_with("tangent-") && name.ends_with(".wav") { let _ = fs::remove_file(path); }
        else if name.starts_with("tangent-llm-") && meta.is_ok_and(|m| m.is_dir()) { let _ = fs::remove_dir_all(path); }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;

    fn tmp(name: &str) -> std::path::PathBuf {
        let p = std::env::temp_dir().join(format!("tangent-life-test-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&p);
        fs::create_dir_all(&p).unwrap();
        p
    }

    #[cfg(unix)]
    #[test]
    fn quitting_ends_busy_children_and_refuses_new_ones() {
        use std::os::unix::process::CommandExt;
        static OWN: Children = Children(Mutex::new(Family { closing: false, pids: Vec::new() }));
        let start = || std::process::Command::new("/bin/sleep").arg("30").process_group(0).spawn().unwrap();
        let (mut busy, mut finished) = (start(), start());
        let _busy = OWN.track(&mut busy).unwrap();
        drop(OWN.track(&mut finished).unwrap());
        OWN.kill_all();
        assert!(!busy.wait().unwrap().success());
        assert!(finished.try_wait().unwrap().is_none(), "a forgotten child is not ours to end");
        finished.kill().unwrap();
        finished.wait().unwrap();
        let mut late = start();
        assert_eq!(OWN.track(&mut late).err().unwrap(), CLOSING);
        assert!(late.try_wait().unwrap().is_some());
    }

    #[test]
    fn a_limit_ignores_the_time_asleep() {
        let mut limit = Limit::new(Duration::from_secs(10));
        limit.seen = Instant::now().checked_sub(Duration::from_secs(3600)).unwrap_or_else(Instant::now); // woke after an hour
        assert!(limit.left() >= Duration::from_secs(9));
    }

    #[test]
    fn a_second_copy_steps_back_and_wakes_the_first() {
        let dir = tmp("copy");
        let (tx, rx) = mpsc::channel();
        let first = claim(&dir, Duration::ZERO, move || tx.send(()).unwrap()).unwrap();
        assert!(first.is_some());
        assert!(claim(&dir, Duration::ZERO, || panic!("the second copy never listens")).unwrap().is_none());
        rx.recv_timeout(Duration::from_secs(3)).unwrap();
        drop(first);
        // As in the app: a child process being started shares the lock for a moment.
        assert!(claim(&dir, Duration::from_millis(1500), || {}).unwrap().is_some());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn sweep_removes_only_leftovers() {
        let (base, temp) = (tmp("sweep"), tmp("sweep-temp"));
        fs::create_dir_all(base.join("store")).unwrap();
        fs::create_dir_all(base.join("videos/v1")).unwrap();
        for f in ["store/a.json", "store/a.1.2.tmp", "videos/v1/bundle.json", "videos/v1/scene-1.3.4.tmp"] { fs::write(base.join(f), "x").unwrap(); }
        for f in ["tangent-new.wav", "tangent-old.wav", "someone-else.wav"] { fs::write(temp.join(f), "x").unwrap(); }
        let old = SystemTime::now() - Duration::from_secs(200_000);
        for f in ["tangent-old.wav", "someone-else.wav"] { File::options().write(true).open(temp.join(f)).unwrap().set_modified(old).unwrap(); }
        sweep(&base, &temp);
        assert!(base.join("store/a.json").exists() && base.join("videos/v1/bundle.json").exists());
        assert!(!base.join("store/a.1.2.tmp").exists() && !base.join("videos/v1/scene-1.3.4.tmp").exists());
        assert!(temp.join("tangent-new.wav").exists() && temp.join("someone-else.wav").exists() && !temp.join("tangent-old.wav").exists());
        let _ = (fs::remove_dir_all(&base), fs::remove_dir_all(&temp));
    }
}
