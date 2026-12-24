use serde::{de::DeserializeOwned, Serialize};
use tauri::{
    plugin::{Builder, TauriPlugin},
    Manager, Runtime,
};

#[cfg(target_os = "android")]
use tauri::plugin::PluginHandle;

#[cfg(target_os = "android")]
const PLUGIN_IDENTIFIER: &str = "com.honeystarlight.mobilebridge";

pub struct MobileBridge<R: Runtime> {
    #[cfg(target_os = "android")]
    handle: PluginHandle<R>,
    #[cfg(not(target_os = "android"))]
    _marker: std::marker::PhantomData<R>,
}

impl<R: Runtime> MobileBridge<R> {
    pub fn invoke<T: DeserializeOwned, P: Serialize>(
        &self,
        command: &str,
        payload: P,
    ) -> Result<T, String> {
        #[cfg(target_os = "android")]
        {
            self.handle
                .run_mobile_plugin(command, payload)
                .map_err(|e| format!("Android 原生插件调用失败 ({command}): {e}"))
        }
        #[cfg(not(target_os = "android"))]
        {
            let _ = (command, payload);
            Err("当前为非 Android 预览环境，原生插件未启用".to_string())
        }
    }
}

pub trait MobileBridgeExt<R: Runtime> {
    fn mobile_bridge(&self) -> &MobileBridge<R>;
}

impl<R: Runtime, T: Manager<R>> MobileBridgeExt<R> for T {
    fn mobile_bridge(&self) -> &MobileBridge<R> {
        self.state::<MobileBridge<R>>().inner()
    }
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("mobile-bridge")
        .setup(|app, api| {
            #[cfg(target_os = "android")]
            {
                let handle = api.register_android_plugin(PLUGIN_IDENTIFIER, "MobileBridgePlugin")?;
                app.manage(MobileBridge { handle });
            }
            #[cfg(not(target_os = "android"))]
            {
                let _ = api;
                app.manage(MobileBridge::<R> {
                    _marker: std::marker::PhantomData,
                });
            }
            Ok(())
        })
        .build()
}
