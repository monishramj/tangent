use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

fn safe(s: &str) -> Result<&str, String> {
    if !s.is_empty() && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') { Ok(s) } else { Err(format!("invalid id: {s:?}")) }
}
fn dir_of(base: &Path, id: &str) -> Result<PathBuf, String> { Ok(base.join("videos").join(safe(id)?)) }

/// Replace each scene's stored file name with its absolute path (what the webview needs).
fn resolve(dir: &Path, bundle: &mut Value) {
    for s in scenes_mut(bundle) {
        if let Some(f) = s["audioFile"].as_str() { s["audioFile"] = json!(dir.join(f).to_string_lossy()); }
    }
}

/// Scenes shown in order, then the ones finished before an earlier scene (`ahead`, only while a video is being made).
fn scenes_mut(bundle: &mut Value) -> impl Iterator<Item = &mut Value> {
    bundle.as_object_mut().into_iter().flat_map(|b| b.iter_mut())
        .filter(|(key, _)| *key == "scenes" || *key == "ahead").flat_map(|(_, list)| list.as_array_mut()).flatten()
}

/// The narrator's own output, safe to remove once a bundle holds a copy.
fn is_narration(path: &Path) -> bool {
    path.parent().is_some_and(|dir| dir == std::env::temp_dir())
        && path.file_name().and_then(|n| n.to_str()).is_some_and(|n| n.starts_with("tangent-") && n.ends_with(".wav"))
}

/// Copy scene WAVs into <base>/videos/<id>/ and write bundle.json. Idempotent, so it can run after every scene.
pub fn save(base: &Path, mut bundle: Value) -> Result<Value, String> {
    let _disk = crate::store::disk();
    let id = bundle["id"].as_str().ok_or("bundle.id missing")?.to_string();
    let dir = dir_of(base, &id)?;
    // Saves only ever grow a bundle. A restarted generation reusing this id would otherwise replace a
    // longer or complete saved video with its first scene; refuse and leave the stored one intact.
    let file = dir.join("bundle.json");
    let old = fs::read(&file).ok().map(|b| serde_json::from_slice::<Value>(&b));
    if matches!(old, Some(Err(_))) { crate::life::set_aside(&file); }
    if let Some(Ok(old)) = old {
        let (old_n, new_n) = (old["scenes"].as_array().map_or(0, |a| a.len()), bundle["scenes"].as_array().map_or(0, |a| a.len()));
        if new_n < old_n || (old["complete"] == true && bundle["complete"] != true) {
            return Err(format!("refusing to overwrite saved video {id} ({old_n} scenes) with a shorter one ({new_n})"));
        }
    }
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    if !bundle["scenes"].is_array() { return Err("bundle.scenes missing".into()); }
    let (mut kept, mut copied) = (Vec::new(), Vec::new());
    for s in scenes_mut(&mut bundle) {
        let name = format!("{}.wav", safe(s["sceneId"].as_str().ok_or("sceneId missing")?)?);
        let src = PathBuf::from(s["audioFile"].as_str().ok_or("audioFile missing")?);
        let dest = dir.join(&name);
        if src != dest && src.is_absolute() {
            if let Ok(mut audio) = fs::File::open(&src) {
                crate::life::replace(&dest, &mut audio).map_err(|e| format!("copy {}: {e}", src.display()))?;
                copied.push(src);
            }
            else if !dest.exists() { return Err(format!("audio not found: {}", src.display())); }
        }
        s["audioFile"] = json!(name);
        kept.push(name);
    }
    crate::life::replace(&file, &mut serde_json::to_vec(&bundle).map_err(|e| e.to_string())?.as_slice())?;
    // Only now is the bundle whole without them: the narrator's temp files, and scenes dropped with `ahead`.
    for audio in copied.iter().filter(|p| is_narration(p)) { let _ = fs::remove_file(audio); }
    if bundle.get("ahead").is_none() {
        for path in fs::read_dir(&dir).into_iter().flatten().flatten().map(|e| e.path()) {
            let name = path.file_name().unwrap_or_default().to_string_lossy().into_owned();
            if name.ends_with(".wav") && !kept.contains(&name) { let _ = fs::remove_file(path); }
        }
    }
    resolve(&dir, &mut bundle);
    Ok(bundle)
}

pub fn load(base: &Path, id: &str) -> Result<Value, String> {
    let dir = dir_of(base, id)?;
    let mut b: Value = serde_json::from_slice(&fs::read(dir.join("bundle.json")).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    resolve(&dir, &mut b);
    Ok(b)
}

/// Newest first; unreadable bundles are skipped rather than failing the list.
pub fn list(base: &Path) -> Vec<Value> {
    let mut out: Vec<Value> = fs::read_dir(base.join("videos")).into_iter().flatten().flatten()
        .filter_map(|e| load(base, e.file_name().to_str()?).ok()).collect();
    out.sort_by(|a, b| b["createdAt"].as_f64().partial_cmp(&a["createdAt"].as_f64()).unwrap());
    out
}

pub fn delete(base: &Path, id: &str) -> Result<(), String> {
    let dir = dir_of(base, id)?;
    let _disk = crate::store::disk();
    // The index goes first, so a deletion cut short never leaves a video that cannot play.
    let _ = fs::remove_file(dir.join("bundle.json"));
    if dir.exists() { fs::remove_dir_all(dir).map_err(|e| e.to_string())?; }
    Ok(())
}

fn base(app: &AppHandle) -> Result<PathBuf, String> { app.path().app_data_dir().map_err(|e| e.to_string()) }

#[tauri::command(async)]
pub fn save_video_bundle(app: AppHandle, bundle: Value) -> Result<Value, String> { save(&base(&app)?, bundle) }
#[tauri::command(async)]
pub fn list_video_bundles(app: AppHandle) -> Result<Vec<Value>, String> { Ok(list(&base(&app)?)) }
#[tauri::command(async)]
pub fn load_video_bundle(app: AppHandle, id: String) -> Result<Value, String> { load(&base(&app)?, &id) }
#[tauri::command(async)]
pub fn delete_video_bundle(app: AppHandle, id: String) -> Result<(), String> { delete(&base(&app)?, &id) }

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(name: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("tangent-videos-test-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&p);
        fs::create_dir_all(&p).unwrap();
        p
    }
    fn bundle(id: &str, at: u64, wav: &Path) -> Value {
        json!({"id": id, "title": "T", "createdAt": at, "complete": false,
               "scenes": [{"sceneId": "scene-1", "scene": {}, "timeline": {}, "audioFile": wav.to_string_lossy(), "durationSec": 2.0}]})
    }

    #[test]
    fn save_copies_wav_then_load_list_delete() {
        let base = tmp("roundtrip");
        let wav = base.join("tangent-x.wav");
        fs::write(&wav, b"RIFF").unwrap();
        let saved = save(&base, bundle("a", 1, &wav)).unwrap();
        let audio = saved["scenes"][0]["audioFile"].as_str().unwrap();
        assert_eq!(Path::new(audio), base.join("videos/a/scene-1.wav"));
        assert_eq!(fs::read(audio).unwrap(), b"RIFF");
        // temp file may vanish; an incremental re-save with the stored file keeps working
        fs::remove_file(&wav).unwrap();
        let mut again = bundle("a", 1, &wav);
        again["complete"] = json!(true);
        save(&base, again).unwrap();
        assert_eq!(load(&base, "a").unwrap()["complete"], true);
        save(&base, bundle("b", 5, &base.join("videos/a/scene-1.wav"))).unwrap();
        let ids: Vec<_> = list(&base).iter().map(|b| b["id"].as_str().unwrap().to_string()).collect();
        assert_eq!(ids, ["b", "a"]);
        delete(&base, "a").unwrap();
        assert!(load(&base, "a").is_err());
        assert_eq!(list(&base).len(), 1);
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn save_never_shrinks_or_uncompletes_an_existing_bundle() {
        let base = tmp("shrink");
        let wav = base.join("w.wav");
        fs::write(&wav, b"RIFF").unwrap();
        let mut two = bundle("a", 1, &wav);
        two["scenes"].as_array_mut().unwrap().push(json!({"sceneId": "scene-2", "scene": {}, "timeline": {}, "audioFile": wav.to_string_lossy(), "durationSec": 2.0}));
        two["complete"] = json!(true);
        save(&base, two).unwrap();
        // A restarted generation with the same id starts from one scene, incomplete.
        assert!(save(&base, bundle("a", 9, &wav)).unwrap_err().contains("refusing to overwrite"));
        assert_eq!(load(&base, "a").unwrap()["scenes"].as_array().unwrap().len(), 2);
        assert_eq!(load(&base, "a").unwrap()["complete"], true);
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn scenes_finished_early_are_kept_beside_the_playable_ones_until_dropped() {
        let base = tmp("ahead");
        let narration = std::env::temp_dir().join(format!("tangent-ahead-{}.wav", std::process::id()));
        fs::write(&narration, b"RIFF").unwrap();
        let mut making = bundle("a", 1, &narration);
        making["ahead"] = json!([{"sceneId": "scene-3", "scene": {}, "timeline": {}, "audioFile": narration.to_string_lossy(), "durationSec": 2.0}]);
        let saved = save(&base, making).unwrap();
        assert!(!narration.exists(), "the temp file is not left behind");
        assert_eq!(Path::new(saved["ahead"][0]["audioFile"].as_str().unwrap()), base.join("videos/a/scene-3.wav"));
        let mut dropped = load(&base, "a").unwrap();
        dropped.as_object_mut().unwrap().remove("ahead");
        save(&base, dropped).unwrap();
        assert!(base.join("videos/a/scene-1.wav").exists() && !base.join("videos/a/scene-3.wav").exists());
        fs::write(base.join("videos/a/bundle.json"), b"{half").unwrap();
        assert!(list(&base).is_empty());
        save(&base, bundle("a", 1, &base.join("videos/a/scene-1.wav"))).unwrap();
        assert!(fs::read_dir(base.join("videos/a")).unwrap().flatten().any(|e| e.file_name().to_string_lossy().contains(".broken-")));
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn rejects_path_traversal_and_missing_audio() {
        let base = tmp("bad");
        assert!(save(&base, bundle("../evil", 1, &base.join("x.wav"))).is_err());
        assert!(delete(&base, "..").is_err());
        assert!(save(&base, bundle("ok", 1, &base.join("missing.wav"))).unwrap_err().contains("audio not found"));
        let _ = fs::remove_dir_all(&base);
    }
}
