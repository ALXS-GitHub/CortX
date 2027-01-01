fn main() {
    println!("cargo:rustc-check-cfg=cfg(window_test)");
  // The GGML models on Vulkan (`voice-vulkan`, Windows): vulkan-1.dll comes with the
  // graphics driver, and a machine without one must still start CortX. The
  // DLL is loaded when a GGML model first needs it (`voice_local.rs` checks it is
  // there before), not when the app starts.
  if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") && std::env::var("CARGO_FEATURE_VOICE_VULKAN").is_ok() {
    println!("cargo:rustc-link-arg=/DELAYLOAD:vulkan-1.dll");
    println!("cargo:rustc-link-arg=delayimp.lib");
    // transcribe.cpp links vulkan-1.lib, the SDK's: where it is.
    if let Ok(sdk) = std::env::var("VULKAN_SDK") {
      println!("cargo:rustc-link-search=native={}", std::path::Path::new(&sdk).join("Lib").display());
    }
    println!("cargo:rerun-if-env-changed=VULKAN_SDK");
  }
  tauri_build::build()
}
