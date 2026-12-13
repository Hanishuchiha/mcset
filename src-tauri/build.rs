fn main() {
    #[cfg(target_os = "windows")]
    if std::env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc") {
        // Note: `tauri_build::build()` passes `resource.lib` only to bins (`rustc-link-arg-bins`),
        // so unit-test runners (`mcset_lib-*.exe`) also need ComCtl32 v6 in side-by-side manifest.
        println!(
            "cargo:rustc-link-arg=/MANIFESTDEPENDENCY:type='win32' name='Microsoft.Windows.Common-Controls' version='6.0.0.0' processorArchitecture='*' publicKeyToken='6595b64144ccf1df' language='*'"
        );
    }
    tauri_build::build()
}
