fn main() {
  // The GGML models on Vulkan (`voice-vulkan`, Windows): vulkan-1.dll comes with the
  // graphics driver, and a machine without one must still start CortX. The
  // DLL is loaded when Whisper first needs it (`voice_local.rs` checks it is
  // there before), not when the app starts.
  if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") && std::env::var("CARGO_FEATURE_VOICE_VULKAN").is_ok() {
    println!("cargo:rustc-link-arg=/DELAYLOAD:vulkan-1.dll");
    println!("cargo:rustc-link-arg=delayimp.lib");
  }
  tauri_build::build()
}
