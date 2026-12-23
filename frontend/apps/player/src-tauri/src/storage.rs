use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::{AppHandle, Manager};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
pub const CREATE_NO_WINDOW: u32 = 0x08000000;

pub fn new_hidden_cmd(program: &str) -> Command {
    let mut cmd = Command::new(program);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);
    cmd
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct StoredPathOverrides {
    pub local_library_dir: Option<String>,
    pub tools_dir: Option<String>,
    pub audio_cache_dir: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StoragePathsInfo {
    pub local_library_dir: String,
    pub default_local_library_dir: String,
    pub tools_dir: String,
    pub default_tools_dir: String,
    pub audio_cache_dir: String,
    pub default_audio_cache_dir: String,
}

fn config_file_path(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_local_data_dir()
        .map_err(|e| format!("无法获取应用数据目录: {e}"))?;
    fs::create_dir_all(&base).map_err(|e| format!("创建应用数据目录失败: {e}"))?;
    Ok(base.join("storage_paths.json"))
}

pub fn default_tools_dir(app: &AppHandle) -> PathBuf {
    if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
        if !local_app_data.trim().is_empty() {
            return PathBuf::from(local_app_data)
                .join("Honey & Starlight")
                .join("tools");
        }
    }
    app.path()
        .app_local_data_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("honey-starlight"))
        .join("tools")
}

pub fn default_local_library_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_local_data_dir()
        .map_err(|e| format!("无法获取本机曲库目录: {e}"))?;
    Ok(base.join("local_library"))
}

pub fn default_audio_cache_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_cache_dir()
        .map_err(|e| format!("无法获取音频缓存目录: {e}"))?;
    Ok(base.join("audio_cache"))
}

fn load_overrides(app: &AppHandle) -> StoredPathOverrides {
    let Ok(cfg_path) = config_file_path(app) else {
        return StoredPathOverrides::default();
    };
    let Ok(raw) = fs::read_to_string(cfg_path) else {
        return StoredPathOverrides::default();
    };
    serde_json::from_str(&raw).unwrap_or_default()
}

fn save_overrides(app: &AppHandle, overrides: &StoredPathOverrides) -> Result<(), String> {
    let cfg_path = config_file_path(app)?;
    let text = serde_json::to_string_pretty(overrides)
        .map_err(|e| format!("序列化目录配置失败: {e}"))?;
    fs::write(&cfg_path, text).map_err(|e| format!("保存目录配置失败: {e}"))
}

fn clean_opt(raw: Option<String>) -> Option<String> {
    raw.map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
}

pub fn resolve_storage_paths(app: &AppHandle) -> Result<StoragePathsInfo, String> {
    let def_lib = default_local_library_dir(app)?;
    let def_tools = default_tools_dir(app);
    let def_cache = default_audio_cache_dir(app)?;
    let ov = load_overrides(app);

    let local_library_dir = clean_opt(ov.local_library_dir)
        .unwrap_or_else(|| def_lib.to_string_lossy().to_string());
    let tools_dir =
        clean_opt(ov.tools_dir).unwrap_or_else(|| def_tools.to_string_lossy().to_string());
    let audio_cache_dir = clean_opt(ov.audio_cache_dir)
        .unwrap_or_else(|| def_cache.to_string_lossy().to_string());

    Ok(StoragePathsInfo {
        local_library_dir,
        default_local_library_dir: def_lib.to_string_lossy().to_string(),
        tools_dir,
        default_tools_dir: def_tools.to_string_lossy().to_string(),
        audio_cache_dir,
        default_audio_cache_dir: def_cache.to_string_lossy().to_string(),
    })
}

pub fn ensure_and_allow_storage_dirs(app: &AppHandle) -> Result<StoragePathsInfo, String> {
    let info = resolve_storage_paths(app)?;
    for dir in [
        &info.local_library_dir,
        &info.tools_dir,
        &info.audio_cache_dir,
    ] {
        fs::create_dir_all(dir).map_err(|e| format!("无法创建目录 {dir}: {e}"))?;
    }
    let scope = app.asset_protocol_scope();
    let _ = scope.allow_directory(Path::new(&info.local_library_dir), true);
    let _ = scope.allow_directory(Path::new(&info.audio_cache_dir), true);
    Ok(info)
}

pub fn update_storage_paths(
    app: &AppHandle,
    local_library_dir: Option<String>,
    tools_dir: Option<String>,
    audio_cache_dir: Option<String>,
) -> Result<StoragePathsInfo, String> {
    let mut ov = load_overrides(app);
    if let Some(v) = local_library_dir {
        ov.local_library_dir = clean_opt(Some(v));
    }
    if let Some(v) = tools_dir {
        ov.tools_dir = clean_opt(Some(v));
    }
    if let Some(v) = audio_cache_dir {
        ov.audio_cache_dir = clean_opt(Some(v));
    }
    save_overrides(app, &ov)?;
    ensure_and_allow_storage_dirs(app)
}

pub fn reset_storage_path(app: &AppHandle, key: &str) -> Result<StoragePathsInfo, String> {
    let mut ov = load_overrides(app);
    match key {
        "local_library_dir" => ov.local_library_dir = None,
        "tools_dir" => ov.tools_dir = None,
        "audio_cache_dir" => ov.audio_cache_dir = None,
        "all" => ov = StoredPathOverrides::default(),
        _ => return Err(format!("未知目录配置项: {key}")),
    }
    save_overrides(app, &ov)?;
    ensure_and_allow_storage_dirs(app)
}

pub fn open_directory(path: &str) -> Result<(), String> {
    let p = PathBuf::from(path);
    fs::create_dir_all(&p).map_err(|e| format!("无法创建并打开目录: {e}"))?;
    #[cfg(target_os = "windows")]
    {
        Command::new("explorer.exe")
            .arg(&p)
            .spawn()
            .map_err(|e| format!("打开资源管理器失败: {e}"))?;
        return Ok(());
    }
    #[cfg(not(target_os = "windows"))]
    {
        Err("当前仅支持 Windows 资源管理器打开目录".into())
    }
}

#[cfg(target_os = "windows")]
fn run_powershell_utf8(script: &str) -> Result<String, String> {
    let wrapped = format!(
        "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; $OutputEncoding = [System.Text.Encoding]::UTF8; {script}"
    );
    let out = new_hidden_cmd("powershell.exe")
        .args(["-NoProfile", "-STA", "-Command", &wrapped])
        .output()
        .map_err(|e| format!("调用系统文件对话框失败: {e}"))?;
    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        if !stderr.is_empty() {
            return Err(stderr);
        }
    }
    Ok(String::from_utf8_lossy(&out.stdout).to_string())
}

pub fn pick_directory_native(title: &str, initial_dir: Option<&str>) -> Result<Option<String>, String> {
    #[cfg(target_os = "windows")]
    {
        let safe_title = title.replace('\'', "''");
        let init_line = initial_dir
            .filter(|s| !s.trim().is_empty())
            .map(|s| format!("$dlg.SelectedPath = '{}';", s.replace('\'', "''")))
            .unwrap_or_default();
        let script = format!(
            "Add-Type -AssemblyName System.Windows.Forms; \
             $dlg = New-Object System.Windows.Forms.FolderBrowserDialog; \
             $dlg.Description = '{safe_title}'; \
             $dlg.ShowNewFolderButton = $true; \
             {init_line} \
             if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {{ Write-Output $dlg.SelectedPath }}"
        );
        let out = run_powershell_utf8(&script)?;
        let path = out.trim().to_string();
        return Ok(if path.is_empty() { None } else { Some(path) });
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (title, initial_dir);
        Err("当前平台暂不支持原生目录选择弹窗".into())
    }
}

pub fn pick_files_native(filter: &str, multiselect: bool) -> Result<Vec<String>, String> {
    #[cfg(target_os = "windows")]
    {
        let safe_filter = filter.replace('\'', "''");
        let multi = if multiselect { "$true" } else { "$false" };
        let script = format!(
            "Add-Type -AssemblyName System.Windows.Forms; \
             $dlg = New-Object System.Windows.Forms.OpenFileDialog; \
             $dlg.Filter = '{safe_filter}'; \
             $dlg.Multiselect = {multi}; \
             if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {{ $dlg.FileNames | ForEach-Object {{ Write-Output $_ }} }}"
        );
        let out = run_powershell_utf8(&script)?;
        let files = out
            .lines()
            .map(|l| l.trim().to_string())
            .filter(|l| !l.is_empty())
            .collect();
        return Ok(files);
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (filter, multiselect);
        Err("当前平台暂不支持原生文件选择弹窗".into())
    }
}

pub fn save_file_native(default_name: &str, filter: &str) -> Result<Option<String>, String> {
    #[cfg(target_os = "windows")]
    {
        let safe_name = default_name.replace('\'', "''");
        let safe_filter = filter.replace('\'', "''");
        let script = format!(
            "Add-Type -AssemblyName System.Windows.Forms; \
             $dlg = New-Object System.Windows.Forms.SaveFileDialog; \
             $dlg.FileName = '{safe_name}'; \
             $dlg.Filter = '{safe_filter}'; \
             $dlg.OverwritePrompt = $true; \
             if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {{ Write-Output $dlg.FileName }}"
        );
        let out = run_powershell_utf8(&script)?;
        let path = out.trim().to_string();
        return Ok(if path.is_empty() { None } else { Some(path) });
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (default_name, filter);
        Err("当前平台暂不支持原生文件保存弹窗".into())
    }
}
